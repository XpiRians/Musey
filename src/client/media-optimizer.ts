'use client';

export interface MediaCompressionOptions {
  maxDimension?: number;
  quality?: number;
  preserveOriginal?: boolean;
}

export interface OptimizedImageResult {
  file: File;
  compressed: boolean;
  originalBytes: number;
  finalBytes: number;
  width: number;
  height: number;
}

/**
 * Normalizes EXIF orientation cleanly via createImageBitmap({ imageOrientation: 'from-image' })
 * and compresses large photos asynchronously into WebP/JPEG without freezing the UI thread.
 */
export async function optimizePhotoBeforeUpload(
  file: File,
  options: MediaCompressionOptions = {},
): Promise<OptimizedImageResult> {
  const originalBytes = file.size;
  const maxDim = options.maxDimension ?? 1920;
  const quality = options.quality ?? 0.84;

  // Keep GIFs (may be animated) or explicit originals untouched, still reading dimensions
  const isGif = file.type === 'image/gif';

  let width = 0;
  let height = 0;
  let bitmap: ImageBitmap | null = null;

  try {
    if (typeof createImageBitmap === 'function') {
      bitmap = await createImageBitmap(file, {
        imageOrientation: 'from-image',
      });
      width = bitmap.width;
      height = bitmap.height;
    }
  } catch {
    bitmap = null;
  }

  if (!bitmap) {
    const objectUrl = URL.createObjectURL(file);
    try {
      const dims = await new Promise<{ w: number; h: number }>((resolve) => {
        const img = new Image();
        img.onload = () => resolve({ w: img.naturalWidth, h: img.naturalHeight });
        img.onerror = () => resolve({ w: 0, h: 0 });
        img.src = objectUrl;
      });
      width = dims.w;
      height = dims.h;
    } finally {
      URL.revokeObjectURL(objectUrl);
    }

    return {
      file,
      compressed: false,
      originalBytes,
      finalBytes: originalBytes,
      width,
      height,
    };
  }

  try {
    if (options.preserveOriginal || isGif || width <= 0 || height <= 0) {
      return {
        file,
        compressed: false,
        originalBytes,
        finalBytes: originalBytes,
        width,
        height,
      };
    }

    // Small images already <= 180 KB and fitting maxDim stay original
    const needsResize = width > maxDim || height > maxDim;
    if (!needsResize && originalBytes <= 180 * 1024) {
      return {
        file,
        compressed: false,
        originalBytes,
        finalBytes: originalBytes,
        width,
        height,
      };
    }

    const scale = needsResize ? Math.min(maxDim / width, maxDim / height) : 1;
    const targetW = Math.max(1, Math.round(width * scale));
    const targetH = Math.max(1, Math.round(height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return {
        file,
        compressed: false,
        originalBytes,
        finalBytes: originalBytes,
        width,
        height,
      };
    }

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bitmap, 0, 0, targetW, targetH);

    const toBlobAsync = (mime: string, q?: number) =>
      new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, mime, q));

    // Preserve alpha as WebP/PNG if PNG/WebP, else WebP then JPEG
    let blob = await toBlobAsync('image/webp', quality);
    let ext = 'webp';
    if (!blob || blob.size === 0) {
      blob = await toBlobAsync('image/jpeg', quality);
      ext = 'jpg';
    }

    if (!blob || blob.size >= originalBytes) {
      return {
        file,
        compressed: false,
        originalBytes,
        finalBytes: originalBytes,
        width,
        height,
      };
    }

    const baseName = file.name.replace(/\.[^/.]+$/, '') || 'photo';
    const optimizedFile = new File([blob], `${baseName}.${ext}`, {
      type: blob.type || (ext === 'webp' ? 'image/webp' : 'image/jpeg'),
    });

    return {
      file: optimizedFile,
      compressed: true,
      originalBytes,
      finalBytes: optimizedFile.size,
      width: targetW,
      height: targetH,
    };
  } finally {
    bitmap.close();
  }
}
