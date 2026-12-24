import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { averageColor, buildDownloadCopy, sha256Hex } from '../src/infrastructure/image-copies.js';

const gpsExif = { IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '8/1 30/1 0/1', GPSLongitudeRef: 'W', GPSLongitude: '13/1 14/1 0/1' }, IFD0: { Copyright: 'Studio' } };

async function jpegWithLocation(orientation?: number) {
  return sharp({ create: { width: 300, height: 200, channels: 3, background: '#aa5522' } })
    .withIccProfile('p3')
    .withExif(gpsExif)
    .withMetadata(orientation ? { orientation } : {})
    .jpeg({ quality: 90 }).toBuffer();
}

describe('download copy without location data', () => {
  it('the test photo really carries location data', async () => {
    const exif = (await sharp(await jpegWithLocation()).metadata()).exif;
    expect(exif).toBeDefined();
    expect(exif!.includes(Buffer.from('GPS'))).toBe(false); // GPS is a tag block, not text
    // A GPS IFD pointer (tag 0x8825) is present in the original's EXIF block.
    expect(exif!.includes(Buffer.from([0x25, 0x88])) || exif!.includes(Buffer.from([0x88, 0x25]))).toBe(true);
  });

  it('removes all EXIF (including GPS) but keeps colour profile and pixels', async () => {
    const source = await jpegWithLocation();
    const copy = await buildDownloadCopy(source);
    expect(copy.mimeType).toBe('image/jpeg');
    const metadata = await sharp(copy.data).metadata();
    expect(metadata.exif).toBeUndefined();
    expect(metadata.icc).toBeDefined();
    expect(metadata).toMatchObject({ width: 300, height: 200, format: 'jpeg' });
    const { channels } = await sharp(copy.data).stats();
    expect(Math.abs((channels[0]?.mean ?? 0) - 0xaa)).toBeLessThan(4);
    expect(Math.abs((channels[1]?.mean ?? 0) - 0x55)).toBeLessThan(4);
  });

  it('applies orientation instead of dropping it, so the photo is not turned sideways', async () => {
    const copy = await buildDownloadCopy(await jpegWithLocation(6));
    expect(copy).toMatchObject({ width: 200, height: 300 });
    expect((await sharp(copy.data).metadata()).orientation).toBeUndefined();
  });

  it.each([['png', 'image/png'], ['webp', 'image/webp']] as const)('keeps %s as %s', async (format, mimeType) => {
    const source = await sharp({ create: { width: 64, height: 48, channels: 3, background: '#112233' } })
      .withExif(gpsExif)[format]().toBuffer();
    const copy = await buildDownloadCopy(source);
    expect(copy.mimeType).toBe(mimeType);
    expect((await sharp(copy.data).metadata()).exif).toBeUndefined();
  });
});

describe('placeholder colour and fingerprint', () => {
  it('reports the average colour as #rrggbb', async () => {
    const image = await sharp({ create: { width: 50, height: 50, channels: 3, background: '#345846' } }).png().toBuffer();
    expect(await averageColor(image)).toBe('#345846');
  });
  it('fingerprints bytes with SHA-256', () => {
    expect(sha256Hex(Buffer.from('abc'))).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });
});
