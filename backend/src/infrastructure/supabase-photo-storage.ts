import { StorageClient } from '@supabase/storage-js';
import sharp from 'sharp';
import { ServiceUnavailableError, ValidationError } from '../errors.js';
import type { PhotoStorage } from '../services/photo-service.js';
import type { AssetStorage, ImageProcessor } from '../services/job-handlers.js';
import { createWatermarkSvg } from '../utils/watermark.js';
import { averageColor, buildDownloadCopy, sha256Hex } from './image-copies.js';

const MAX_BYTES = 50 * 1024 * 1024;
const FORMATS: Record<string, string> = { jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', avif: 'image/avif', tiff: 'image/tiff', gif: 'image/gif' };
const unavailable = () => new ServiceUnavailableError('Private photo storage is unavailable. Please try again later.');
export type PhotoStorageIssue = 'bucket_not_found' | 'credentials_rejected' | 'provider_unavailable' | 'bucket_public' | 'file_limit_invalid' | 'mime_policy_invalid';
export class PhotoStorageReadinessError extends ServiceUnavailableError {
  constructor(readonly reason: PhotoStorageIssue, message: string) {
    super(`Private photo storage is unavailable. ${message}`);
  }
}


/** Server-only credentials; clients receive object-scoped capabilities only. */
export class SupabasePhotoStorage implements PhotoStorage, AssetStorage, ImageProcessor {
  private readonly bucket;
  private readyUntil = 0;
  private readyCheck: Promise<void> | null = null;
  constructor(private readonly client: StorageClient, private readonly bucketName: string, private readonly origin: string) {
    if (!/^[a-z0-9][a-z0-9_-]{0,62}$/.test(bucketName)) throw unavailable();
    const url = new URL(origin);
    if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash) throw unavailable();
    this.bucket = client.from(bucketName);
  }

  async assertReady(force = false) {
    if (!force && Date.now() < this.readyUntil) return;
    if (this.readyCheck) return this.readyCheck;
    this.readyCheck = (async () => {
      let result;
      try { result = await this.client.getBucket(this.bucketName); }
      catch { throw new PhotoStorageReadinessError('provider_unavailable', 'The studio must check its storage connection and retry.'); }
      const { data, error } = result;
      if (error || !data) {
        const status = error && 'status' in error ? Number(error.status) : 0;
        if (status === 401 || status === 403) throw new PhotoStorageReadinessError('credentials_rejected', 'The studio must check the server storage credential and Supabase project.');
        if (status === 404) throw new PhotoStorageReadinessError('bucket_not_found', 'The studio must create its configured private photo bucket in the intended Supabase project.');
        throw new PhotoStorageReadinessError('provider_unavailable', 'The studio must check that its private bucket exists and that the server storage credential belongs to the same Supabase project.');
      }
      if (data.public !== false) throw new PhotoStorageReadinessError('bucket_public', 'The studio must make the photo bucket private before uploading.');
      if (!data.file_size_limit || data.file_size_limit > MAX_BYTES || data.file_size_limit < 1) throw new PhotoStorageReadinessError('file_limit_invalid', 'The studio must set the bucket file-size limit to 50 MB or less in Supabase Storage.');
      if (!data.allowed_mime_types?.includes('image/webp') || data.allowed_mime_types.some(type => !Object.values(FORMATS).includes(type))) throw new PhotoStorageReadinessError('mime_policy_invalid', 'The studio must allow image/webp and restrict the bucket to supported image MIME types.');
      this.readyUntil = Date.now() + 60_000;
    })().finally(() => {
      this.readyCheck = null;
    });
    return this.readyCheck;
  }

  private key(key: string) {
    if (!/^studios\/[a-zA-Z0-9_/-]+$/.test(key) || key.split('/').some(part => !part) || key.length > 512) throw new ValidationError('INVALID_STORAGE_KEY', 'Invalid photo reference.');
    return key;
  }

  private signedUrl(value: string, purpose: 'upload/sign' | 'sign', key: string) {
    const url = new URL(value);
    if (url.origin !== new URL(this.origin).origin || url.pathname !== `/storage/v1/object/${purpose}/${this.bucketName}/${key}` || !url.searchParams.get('token')) throw unavailable();
    return url.toString();
  }

  async createUploadCapability(key: string, _preferredTtl: number, contentType: string) {
    this.key(key);
    if (!Object.values(FORMATS).includes(contentType)) throw new ValidationError('INVALID_UPLOAD_TYPE', 'Choose a supported raster image format.');
    await this.assertReady();
    try {
      const { data, error } = await this.bucket.createSignedUploadUrl(key, { upsert: false });
      if (error || !data) throw unavailable();
      // Supabase fixes this capability lifetime at two hours, not the preferred TTL.
      return { method: 'PUT' as const, url: this.signedUrl(data.signedUrl, 'upload/sign', key), headers: { 'Cache-Control': 'max-age=0' }, expiresAt: new Date(Date.now() + 7200_000) };
    } catch { throw unavailable(); }
  }

  private async bytes(key: string): Promise<Buffer | null> {
    this.key(key);
    await this.assertReady();
    try {
      const info = await this.bucket.info(key);
      if (info.error) {
        if ('statusCode' in info.error && String(info.error.statusCode) === '404') return null;
        throw unavailable();
      }
      if (!info.data || typeof info.data.size !== 'number' || !Number.isSafeInteger(info.data.size) || info.data.size < 1 || info.data.size > MAX_BYTES) throw new ValidationError('INVALID_PHOTO_DATA', 'Photo must be between 1 byte and 50 MB.');
      const { data, error } = await this.bucket.download(key);
      if (error || !data) throw unavailable();
      if (data.size !== info.data.size || data.size > MAX_BYTES) throw unavailable();
      return Buffer.from(await data.arrayBuffer());
    } catch (error) { if (error instanceof ValidationError) throw error; throw unavailable(); }
  }

  async readObject(key: string): Promise<Buffer | null> {
    return this.bytes(key);
  }

  async verifyObject(key: string) {
    const bytes = await this.bytes(key);
    if (!bytes) return null;
    try {
      const metadata = await sharp(bytes, { limitInputPixels: 60_000_000 }).metadata();
      const mimeType = metadata.format === 'heif' && metadata.compression === 'av1'
        ? 'image/avif' : metadata.format && FORMATS[metadata.format];
      if (!mimeType || !metadata.width || !metadata.height) return null;
      return { storageKey: key, mimeType, fileSize: bytes.length, width: metadata.width, height: metadata.height, sha256: sha256Hex(bytes) };
    } catch { return null; }
  }

  private async sign(key: string, seconds: number, download?: string | boolean) {
    this.key(key);
    if (!Number.isInteger(seconds) || seconds < 1 || seconds > 600) throw unavailable();
    await this.assertReady();
    try {
      const { data, error } = await this.bucket.createSignedUrl(key, seconds, download ? { download } : undefined);
      if (error || !data) throw unavailable();
      return { url: this.signedUrl(data.signedUrl, 'sign', key), expiresAt: new Date(Date.now() + seconds * 1000) };
    } catch { throw unavailable(); }
  }
  createViewCapability(key: string, seconds: number) { return this.sign(key, seconds); }
  createDownloadCapability(key: string, seconds: number, filename?: string) { return this.sign(key, seconds, filename ? filename.replace(/[\x00-\x1f\x7f/\\"]/g, '_').slice(0, 255) : true); }

  async deleteObject(key: string) {
    this.key(key);
    await this.assertReady();
    try { const { error } = await this.bucket.remove([key]); if (error) throw unavailable(); }
    catch { throw unavailable(); }
  }

  private async derivative(source: string, destination: string, size: number, quality: number, options?: { watermark?: boolean }) {
    this.key(destination);
    if (!/^studios\/assets\/[a-zA-Z0-9_-]+\/(preview|thumbnail|download)-[a-zA-Z0-9_-]+$/.test(destination)) throw unavailable();
    const bytes = await this.bytes(source);
    if (!bytes) throw unavailable();
    try {
      const resized = await sharp(bytes, { limitInputPixels: 60_000_000 }).rotate().resize(size, size, { fit: 'inside', withoutEnlargement: true }).toBuffer({ resolveWithObject: true });
      let pipeline = sharp(resized.data);
      if (options?.watermark) {
        pipeline = pipeline.composite([{ input: createWatermarkSvg(resized.info.width, resized.info.height), gravity: 'center' }]);
      }
      const { data, info } = await pipeline.webp({ quality }).toBuffer({ resolveWithObject: true });
      const result = await this.bucket.upload(destination, data, { contentType: 'image/webp', upsert: true, cacheControl: '0' });
      if (result.error) throw unavailable();
      return { mimeType: 'image/webp', fileSize: data.length, width: info.width, height: info.height, averageColor: await averageColor(data) };
    } catch { throw unavailable(); }
  }
  createPreview(source: string, destination: string, options?: { watermark?: boolean }) { return this.derivative(source, destination, 2048, 84, options); }
  createThumbnail(source: string, destination: string, options?: { watermark?: boolean }) { return this.derivative(source, destination, 960, 80, options); }

  async createDownloadCopy(source: string, destination: string) {
    this.key(destination);
    if (!/^studios\/assets\/[a-zA-Z0-9_-]+\/download-[a-zA-Z0-9_-]+$/.test(destination)) throw unavailable();
    const bytes = await this.bytes(source);
    if (!bytes) throw unavailable();
    try {
      const copy = await buildDownloadCopy(bytes);
      const result = await this.bucket.upload(destination, copy.data, { contentType: copy.mimeType, upsert: true, cacheControl: '0' });
      if (result.error) throw unavailable();
      return { mimeType: copy.mimeType, fileSize: copy.data.length, width: copy.width, height: copy.height };
    } catch { throw unavailable(); }
  }
}

export function configuredSupabaseStorage(config: { SUPABASE_URL?: string; SUPABASE_SERVICE_ROLE_KEY?: string; SUPABASE_STORAGE_BUCKET?: string }) {
  if (!config.SUPABASE_URL || !config.SUPABASE_SERVICE_ROLE_KEY || !config.SUPABASE_STORAGE_BUCKET) return null;
  const origin = new URL(config.SUPABASE_URL).origin;
  // Modern secret API keys are not JWTs. Keep them in apikey only; legacy
  // JWT service-role keys retain their Bearer header for compatibility.
  const headers: Record<string, string> = { apikey: config.SUPABASE_SERVICE_ROLE_KEY };
  if (!config.SUPABASE_SERVICE_ROLE_KEY.startsWith('sb_secret_')) headers.Authorization = `Bearer ${config.SUPABASE_SERVICE_ROLE_KEY}`;
  return new SupabasePhotoStorage(new StorageClient(`${origin}/storage/v1`, headers, (input, init) => fetch(input, { ...init, signal: AbortSignal.timeout(15_000) })), config.SUPABASE_STORAGE_BUCKET, config.SUPABASE_URL);
}
