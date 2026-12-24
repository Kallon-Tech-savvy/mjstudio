import { createHash } from 'node:crypto';
import sharp from 'sharp';

const MAX_IMAGE_PIXELS = 60_000_000;

export function sha256Hex(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex');
}

/**
 * The copy a client downloads: same pixels, orientation applied, colour profile
 * kept, and every other metadata block (including GPS location) left out.
 * The untouched original stays in private storage.
 */
export async function buildDownloadCopy(bytes: Buffer): Promise<{ data: Buffer; mimeType: string; width: number; height: number }> {
  const source = sharp(bytes, { limitInputPixels: MAX_IMAGE_PIXELS });
  const { format } = await source.metadata();
  const pipeline = source.rotate().keepIccProfile();
  const output = format === 'png'
    ? { mimeType: 'image/png', run: () => pipeline.png({ compressionLevel: 6 }) }
    : format === 'webp'
      ? { mimeType: 'image/webp', run: () => pipeline.webp({ quality: 95 }) }
      : { mimeType: 'image/jpeg', run: () => pipeline.jpeg({ quality: 95, chromaSubsampling: '4:4:4' }) };
  const { data, info } = await output.run().toBuffer({ resolveWithObject: true });
  return { data, mimeType: output.mimeType, width: info.width, height: info.height };
}

/** Average colour of the whole photo as "#rrggbb", for a placeholder while it loads. */
export async function averageColor(bytes: Buffer): Promise<string> {
  const { data } = await sharp(bytes, { limitInputPixels: MAX_IMAGE_PIXELS })
    .rotate().removeAlpha().resize(1, 1, { fit: 'cover' }).raw().toBuffer({ resolveWithObject: true });
  return `#${[data[0], data[1], data[2]].map((value) => (value ?? 0).toString(16).padStart(2, '0')).join('')}`;
}
