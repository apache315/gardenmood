// Browser-only: shrinks a photo before upload so phone pictures fit the
// bucket's 5 MB limit and the feed stays light.

const MAX_BYTES = 5242880;

/**
 * Size that fits inside a `maxDim` square keeping the aspect ratio.
 * Never upscales; any invalid input yields 0x0 (the caller rejects it).
 */
export function fitWithin(w: number, h: number, maxDim: number): { width: number; height: number } {
  const valid = (n: number) => Number.isFinite(n) && n > 0;
  if (!valid(w) || !valid(h) || !valid(maxDim)) return { width: 0, height: 0 };
  const scale = Math.min(1, maxDim / Math.max(w, h));
  return {
    width: Math.max(1, Math.round(w * scale)),
    height: Math.max(1, Math.round(h * scale)),
  };
}

// iOS may hand over a HEIC photo with an empty MIME type: trust the extension then.
const UNTYPED_IMAGE = /\.(heic|heif|jpe?g|png|webp)$/i;

export function isSupportedImageFile(file: File): boolean {
  return file.type ? file.type.startsWith('image/') : UNTYPED_IMAGE.test(file.name);
}

function toBlob(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}

async function decode(file: File): Promise<ImageBitmap> {
  try {
    // 'from-image' applies the EXIF orientation of phone photos.
    return await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    throw new Error('Formato non supportato');
  }
}

export async function compressImage(file: File, maxDim = 1100, quality = 0.85): Promise<Blob> {
  if (!isSupportedImageFile(file)) throw new Error('Formato non supportato');

  const bitmap = await decode(file);
  try {
    const { width, height } = fitWithin(bitmap.width, bitmap.height, maxDim);
    if (!width || !height) throw new Error('Formato non supportato');

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    let blob: Blob | null;
    try {
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Formato non supportato');
      ctx.drawImage(bitmap, 0, 0, width, height);
      blob = await toBlob(canvas, 'image/webp', quality);
      // Older Safari cannot encode WebP and silently returns PNG: use JPEG instead.
      if (!blob || blob.type !== 'image/webp') blob = await toBlob(canvas, 'image/jpeg', quality);
    } finally {
      // Frees the bitmap memory right away (iOS Safari caps total canvas memory).
      canvas.width = 0;
      canvas.height = 0;
    }
    if (!blob) throw new Error('Formato non supportato');
    if (blob.size > MAX_BYTES) throw new Error('Immagine troppo grande');
    return blob;
  } finally {
    bitmap.close();
  }
}
