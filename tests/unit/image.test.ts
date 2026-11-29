import { afterEach, describe, expect, it, vi } from 'vitest';
import { compressImage, fitWithin, isSupportedImageFile } from '../../src/lib/image';

describe('fitWithin', () => {
  it('scales a landscape image so the long side equals maxDim', () => {
    expect(fitWithin(4000, 3000, 1100)).toEqual({ width: 1100, height: 825 });
  });

  it('scales a portrait image by its height', () => {
    expect(fitWithin(3000, 4000, 1100)).toEqual({ width: 825, height: 1100 });
  });

  it('never upscales a small image', () => {
    expect(fitWithin(640, 480, 1100)).toEqual({ width: 640, height: 480 });
  });

  it('keeps at least 1px on the short side of an extreme panorama', () => {
    expect(fitWithin(100000, 10, 1100)).toEqual({ width: 1100, height: 1 });
  });

  it('returns 0x0 for zero, negative, NaN or infinite sizes', () => {
    expect(fitWithin(0, 300, 1100)).toEqual({ width: 0, height: 0 });
    expect(fitWithin(300, -1, 1100)).toEqual({ width: 0, height: 0 });
    expect(fitWithin(Number.NaN, 300, 1100)).toEqual({ width: 0, height: 0 });
    expect(fitWithin(Number.POSITIVE_INFINITY, 300, 1100)).toEqual({ width: 0, height: 0 });
    expect(fitWithin(300, 300, Number.NaN)).toEqual({ width: 0, height: 0 });
  });
});

describe('compressImage', () => {
  it('rejects a file that is not an image', async () => {
    await expect(compressImage(new File(['x'], 'a.pdf', { type: 'application/pdf' }))).rejects.toThrow(
      'Formato non supportato',
    );
  });

  it('rejects an image it cannot decode', async () => {
    // No createImageBitmap under Node: decoding must fail closed, not crash.
    await expect(compressImage(new File(['x'], 'a.png', { type: 'image/png' }))).rejects.toThrow(
      'Formato non supportato',
    );
  });
});

describe('isSupportedImageFile', () => {
  it('accepts any image/* type', () => {
    expect(isSupportedImageFile(new File(['x'], 'a', { type: 'image/gif' }))).toBe(true);
  });

  it('falls back to the extension when the browser gives no type (iOS HEIC)', () => {
    for (const name of ['IMG_1.HEIC', 'a.heif', 'b.JPG', 'c.jpeg', 'd.png', 'e.WebP']) {
      expect(isSupportedImageFile(new File(['x'], name, { type: '' }))).toBe(true);
    }
  });

  it('rejects untyped files with other extensions and typed non-images', () => {
    expect(isSupportedImageFile(new File(['x'], 'a.txt', { type: '' }))).toBe(false);
    expect(isSupportedImageFile(new File(['x'], 'heic', { type: '' }))).toBe(false);
    expect(isSupportedImageFile(new File(['x'], 'a.png', { type: 'application/pdf' }))).toBe(false);
  });
});

describe('compressImage with an untyped file', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('attempts the decode for an untyped .heic and rejects cleanly when it fails', async () => {
    const decode = vi.fn().mockRejectedValue(new Error('cannot decode'));
    vi.stubGlobal('createImageBitmap', decode);
    await expect(compressImage(new File(['x'], 'IMG_1.HEIC', { type: '' }))).rejects.toThrow('Formato non supportato');
    expect(decode).toHaveBeenCalledOnce();
  });

  it('never decodes an untyped file with an unknown extension', async () => {
    const decode = vi.fn();
    vi.stubGlobal('createImageBitmap', decode);
    await expect(compressImage(new File(['x'], 'a.txt', { type: '' }))).rejects.toThrow('Formato non supportato');
    expect(decode).not.toHaveBeenCalled();
  });
});
