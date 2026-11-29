import { describe, expect, it } from 'vitest';
import { compressImage, fitWithin } from '../../src/lib/image';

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
