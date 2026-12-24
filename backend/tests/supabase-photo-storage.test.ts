import { StorageClient } from '@supabase/storage-js';
import sharp from 'sharp';
import { describe, it, expect, vi } from 'vitest';
import { SupabasePhotoStorage, configuredSupabaseStorage } from '../src/infrastructure/supabase-photo-storage.js';

const origin = 'https://storage.example.test';
const key = 'studios/studio/galleries/gallery/photos/photo/original';
const bucket = { public: false, file_size_limit: 25 * 1024 * 1024, allowed_mime_types: ['image/jpeg', 'image/png', 'image/webp'] };
function fixture(options: { policy?: object; infoStatus?: number; bytes?: Buffer; signedOrigin?: string; signedKey?: string; providerFailure?: boolean } = {}) {
  const calls: { url: URL; init?: RequestInit }[] = [];
  const fetcher = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input)); calls.push({ url, init });
    const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });
    if (options.providerFailure) return json({ message: 'private-provider-detail', statusCode: '403', error: 'Forbidden' }, 403);
    if (url.pathname === '/storage/v1/bucket/photos') return json(options.policy ?? bucket);
    if (url.pathname.includes('/object/upload/sign/')) return json({ url: `/object/upload/sign/photos/${key}?token=upload-fixture` });
    if (url.pathname.includes('/object/info/')) return options.infoStatus ? json({ message: 'Object not found', statusCode: String(options.infoStatus), error: 'not_found' }, options.infoStatus) : json({ size: options.bytes?.length ?? 100 });
    if (url.pathname.includes('/object/sign/')) return json({ signedURL: `${options.signedOrigin ?? ''}/object/sign/photos/${options.signedKey ?? key}?token=view-fixture` });
    if (url.pathname.startsWith('/storage/v1/object/photos/') && init?.method === 'GET') return new Response(options.bytes ?? Buffer.alloc(100));
    if (init?.method === 'DELETE') return json([]);
    if (init?.method === 'POST') return json({ Key: 'photos/derivative', Id: 'fixture' });
    throw new Error('Unexpected storage request');
  });
  const client = new StorageClient(`${origin}/storage/v1`, { Authorization: 'Bearer server-only-fixture' }, fetcher);
  return { storage: new SupabasePhotoStorage(client, 'photos', origin), calls, fetcher };
}

describe('Private Supabase photo storage contract', () => {
  it('returns an upload-only capability with truthful two-hour expiry and no server credential', async () => {
    const f = fixture(); const started = Date.now();
    const capability = await f.storage.createUploadCapability(key, 600, 'image/jpeg');
    expect(capability.expiresAt.getTime() - started).toBeGreaterThanOrEqual(7_200_000);
    expect(capability.method).toBe('PUT');
    expect(capability.url).toContain('/object/upload/sign/photos/');
    expect(JSON.stringify(capability)).not.toContain('server-only-fixture');
    const signing = f.calls.find(call => call.url.pathname.includes('/upload/sign/'))!;
    expect(new Headers(signing.init?.headers).get('x-upsert')).not.toBe('true');
    expect(capability.headers).not.toHaveProperty('Content-Type');
  });

  it.each([
    { ...bucket, public: true }, { ...bucket, file_size_limit: undefined },
    { ...bucket, file_size_limit: 51 * 1024 * 1024 }, { ...bucket, allowed_mime_types: ['image/*'] },
    { ...bucket, allowed_mime_types: ['image/jpeg'] },
  ])('rejects an unsafe bucket before issuing capabilities', async policy => {
    const f = fixture({ policy });
    await expect(f.storage.createUploadCapability(key, 600, 'image/jpeg')).rejects.toThrow('Private photo storage is unavailable');
    expect(f.calls).toHaveLength(1);
  });

  it('checks bytes rather than trusting the declared MIME and creates a real WebP derivative', async () => {
    const bytes = await sharp({ create: { width: 900, height: 600, channels: 3, background: '#f5f5f5' } }).png().toBuffer();
    const f = fixture({ bytes });
    expect(await f.storage.verifyObject(key)).toMatchObject({ mimeType: 'image/png', fileSize: bytes.length, width: 900, height: 600 });
    const destination = 'studios/assets/photo/thumbnail-version';
    const derivative = await f.storage.createThumbnail(key, destination);
    expect(derivative).toMatchObject({ mimeType: 'image/webp', width: 480, height: 320 });
    const upload = f.calls.find(call => call.url.pathname.endsWith(destination))!;
    expect((await sharp(upload.init?.body as Buffer).metadata()).format).toBe('webp');
    expect(new Headers(upload.init?.headers).get('x-upsert')).toBe('true');
    await expect(f.storage.createThumbnail(key, key)).rejects.toThrow();
  });

  it('recognizes AVIF bytes reported by Sharp as HEIF with AV1 compression', async () => {
    const bytes = await sharp({ create: { width: 8, height: 8, channels: 3, background: 'white' } }).avif().toBuffer();
    expect(await fixture({ bytes }).storage.verifyObject(key)).toMatchObject({ mimeType: 'image/avif', width: 8, height: 8 });
  });

  it('returns null for corrupt images and missing objects but preserves provider failures', async () => {
    expect(await fixture({ bytes: Buffer.from('not an image') }).storage.verifyObject(key)).toBeNull();
    expect(await fixture({ infoStatus: 404 }).storage.verifyObject(key)).toBeNull();
    await expect(fixture({ providerFailure: true }).storage.verifyObject(key)).rejects.toThrow('Private photo storage is unavailable');
    await expect(fixture({ infoStatus: 403 }).storage.verifyObject(key)).rejects.toThrow('Private photo storage is unavailable');
  });

  it('uses expiring attachment links with the photo filename and no ZIP', async () => {
    const f = fixture();
    const capability = await f.storage.createDownloadCapability(key, 120, 'First portrait.jpg');
    expect(capability.url).toContain('download=First+portrait.jpg');
    const sign = f.calls.find(call => call.url.pathname.includes('/object/sign/'))!;
    expect(JSON.parse(String(sign.init?.body))).toEqual({ expiresIn: 120 });
    await expect(f.storage.createViewCapability(key, 601)).rejects.toThrow();
    await expect(f.storage.createViewCapability('../private', 120)).rejects.toThrow();
  });

  it('rejects a provider response for a different photo', async () => {
    await expect(fixture({ signedKey: 'studios/another-photo/original' }).storage.createViewCapability(key, 120)).rejects.toThrow('Private photo storage is unavailable');
  });

  it('fails closed on incomplete configuration and rejects non-HTTPS endpoints', () => {
    expect(configuredSupabaseStorage({ SUPABASE_URL: origin })).toBeNull();
    expect(() => new SupabasePhotoStorage(new StorageClient(`${origin}/storage/v1`), 'photos', 'http://storage.example.test')).toThrow();
  });
});

describe('Safe storage readiness diagnosis', () => {
  it.each([
    [{ ...bucket, public: true }, 'bucket_public', 'make the photo bucket private'],
    [{ ...bucket, file_size_limit: null }, 'file_limit_invalid', '50 MB or less'],
    [{ ...bucket, allowed_mime_types: ['image/jpeg'] }, 'mime_policy_invalid', 'allow image/webp'],
  ])('identifies a bucket policy problem without issuing capabilities', async (policy, reason, message) => {
    const f = fixture({ policy: policy as object });
    await expect(f.storage.assertReady()).rejects.toMatchObject({ reason, message: expect.stringContaining(message as string) });
    expect(f.calls).toHaveLength(1);
  });
  it.each([25, 50])('accepts a %i MB bucket limit', async megabytes => {
    const f = fixture({ policy: { ...bucket, file_size_limit: megabytes * 1024 * 1024 } });
    await expect(f.storage.assertReady()).resolves.toBeUndefined();
  });
  it('can force a readiness recheck after a successful cached check', async () => {
    const policy = { ...bucket };
    const f = fixture({ policy });
    await f.storage.assertReady();
    policy.public = true;
    await expect(f.storage.assertReady(true)).rejects.toMatchObject({ reason: 'bucket_public' });
    expect(f.calls).toHaveLength(2);
  });
  it('refuses a bucket limit above 50 MB', async () => {
    const f = fixture({ policy: { ...bucket, file_size_limit: 51 * 1024 * 1024 } });
    await expect(f.storage.assertReady()).rejects.toMatchObject({ reason: 'file_limit_invalid' });
  });
  it('classifies rejected credentials without exposing the provider response', async () => {
    await expect(fixture({ providerFailure: true }).storage.assertReady()).rejects.toMatchObject({ reason: 'credentials_rejected' });
    await expect(fixture({ providerFailure: true }).storage.assertReady()).rejects.not.toThrow('private-provider-detail');
  });
});


describe('Storage API key compatibility', () => {
  it.each(['sb_secret_fixture', 'legacy.jwt.fixture'])('uses the correct server headers for %s', async apiKey => {
    const calls: Headers[] = [];
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      calls.push(new Headers(init?.headers));
      const path = new URL(String(input)).pathname;
      const body = path.includes('/bucket/') ? bucket : { url: `/object/upload/sign/photos/${key}?token=synthetic-upload` };
      return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
    }));
    try {
      const storage = configuredSupabaseStorage({ SUPABASE_URL: origin, SUPABASE_SERVICE_ROLE_KEY: apiKey, SUPABASE_STORAGE_BUCKET: 'photos' })!;
      const capability = await storage.createUploadCapability(key, 600, 'image/jpeg');
      expect(calls.length).toBe(2);
      for (const headers of calls) {
        expect(headers.get('apikey')).toBe(apiKey);
        expect(headers.get('authorization')).toBe(apiKey.startsWith('sb_secret_') ? null : `Bearer ${apiKey}`);
      }
      expect(JSON.stringify(capability)).not.toContain(apiKey);
    } finally { vi.unstubAllGlobals(); }
  });
});
