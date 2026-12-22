import type { ImageBuffer } from './types.ts';
import { releaseCanvas } from '../lib/memoryQueue.ts';

/**
 * Decodes a Blob into an ImageBitmap (honoring EXIF orientation in modern Safari/Chrome/Edge).
 */
export async function decodeBlobToBitmap(blob: Blob): Promise<ImageBitmap> {
  try {
    return await createImageBitmap(blob, { imageOrientation: 'from-image' });
  } catch {
    return await createImageBitmap(blob);
  }
}

/**
 * Reads an image Blob into a pure RGBA ImageBuffer bounded by maxDim to protect iOS Safari RAM.
 */
export async function blobToImageBuffer(blob: Blob, maxDim = 2200): Promise<{ buffer: ImageBuffer; naturalWidth: number; naturalHeight: number }> {
  const bitmap = await decodeBlobToBitmap(blob);
  const naturalWidth = bitmap.width;
  const naturalHeight = bitmap.height;
  const scale = maxDim > 0 ? Math.min(1, maxDim / Math.max(naturalWidth, naturalHeight)) : 1;
  const w = Math.max(1, Math.round(naturalWidth * scale));
  const h = Math.max(1, Math.round(naturalHeight * scale));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    bitmap.close();
    releaseCanvas(canvas);
    throw new Error('Canvas 2D bağlamı oluşturulamadı.');
  }
  ctx.drawImage(bitmap, 0, 0, w, h);
  bitmap.close();
  const imgData = ctx.getImageData(0, 0, w, h);
  releaseCanvas(canvas);

  return {
    buffer: { width: w, height: h, data: new Uint8ClampedArray(imgData.data) },
    naturalWidth,
    naturalHeight,
  };
}

/**
 * Encodes a pure RGBA ImageBuffer back to a compressed JPEG or PNG Blob and frees canvas memory immediately.
 */
export async function imageBufferToBlob(
  buf: ImageBuffer,
  mimeType: 'image/jpeg' | 'image/png' = 'image/jpeg',
  quality = 0.88,
): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = buf.width;
  canvas.height = buf.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    releaseCanvas(canvas);
    throw new Error('Canvas 2D bağlamı oluşturulamadı.');
  }
  const imgData = ctx.createImageData(buf.width, buf.height);
  imgData.data.set(buf.data);
  ctx.putImageData(imgData, 0, 0);

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('Görüntü sıkıştırılamadı.'))),
      mimeType,
      mimeType === 'image/jpeg' ? quality : undefined,
    );
  });
  releaseCanvas(canvas);
  return blob;
}

/** Generates a lightweight thumbnail (<= maxDim px) for fast grid rendering. */
export async function createThumbnailBlob(srcBlob: Blob, maxDim = 340, quality = 0.72): Promise<Blob> {
  const bitmap = await decodeBlobToBitmap(srcBlob);
  const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
  const w = Math.max(1, Math.round(bitmap.width * scale));
  const h = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    bitmap.close();
    releaseCanvas(canvas);
    throw new Error('Küçük önizleme oluşturulamadı.');
  }
  ctx.drawImage(bitmap, 0, 0, w, h);
  bitmap.close();
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('Küçük önizleme kaydedilemedi.'))),
      'image/jpeg',
      quality,
    );
  });
  releaseCanvas(canvas);
  return blob;
}

/** Scales an encoded image Blob sequentially for memory-safe PDF embedding. */
export async function reencodeBlobForExport(
  srcBlob: Blob,
  format: 'jpeg' | 'png',
  maxDim: number,
  quality: number,
): Promise<{ bytes: Uint8Array; width: number; height: number }> {
  const bitmap = await decodeBlobToBitmap(srcBlob);
  const scale = maxDim > 0 ? Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height)) : 1;
  const w = Math.max(1, Math.round(bitmap.width * scale));
  const h = Math.max(1, Math.round(bitmap.height * scale));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    bitmap.close();
    releaseCanvas(canvas);
    throw new Error('Dışa aktarma canvası oluşturulamadı.');
  }
  if (format === 'jpeg') {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);
  }
  ctx.drawImage(bitmap, 0, 0, w, h);
  bitmap.close();

  const mime = format === 'png' ? 'image/png' : 'image/jpeg';
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('Görsel dönüştürülemedi.'))),
      mime,
      format === 'jpeg' ? quality : undefined,
    );
  });
  releaseCanvas(canvas);

  const bytes = new Uint8Array(await blob.arrayBuffer());
  return { bytes, width: w, height: h };
}

/** Downscales a live video frame into a small RGBA buffer for blur/stability analysis. */
export function grabVideoFrame(video: HTMLVideoElement, maxDim = 180): ImageBuffer | null {
  if (!video.videoWidth || !video.videoHeight) return null;
  const scale = Math.min(1, maxDim / Math.max(video.videoWidth, video.videoHeight));
  const w = Math.max(16, Math.round(video.videoWidth * scale));
  const h = Math.max(16, Math.round(video.videoHeight * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    releaseCanvas(canvas);
    return null;
  }
  ctx.drawImage(video, 0, 0, w, h);
  const img = ctx.getImageData(0, 0, w, h);
  releaseCanvas(canvas);
  return { width: w, height: h, data: new Uint8ClampedArray(img.data) };
}

/** Captures a full-resolution JPEG Blob from a live video stream element. */
export async function captureVideoPhotoBlob(video: HTMLVideoElement, quality = 0.92): Promise<{ blob: Blob; width: number; height: number }> {
  const w = video.videoWidth;
  const h = video.videoHeight;
  if (!w || !h) throw new Error('Kamera görüntüsü henüz hazır değil.');

  // Keep mobile captures reasonable to prevent iOS tab RAM spikes on 50+ page sessions
  const maxDim = 2400;
  const scale = Math.min(1, maxDim / Math.max(w, h));
  const dw = Math.round(w * scale);
  const dh = Math.round(h * scale);

  const canvas = document.createElement('canvas');
  canvas.width = dw;
  canvas.height = dh;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    releaseCanvas(canvas);
    throw new Error('Çekim canvası oluşturulamadı.');
  }
  ctx.drawImage(video, 0, 0, dw, dh);
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('Fotoğraf oluşturulamadı.'))),
      'image/jpeg',
      quality,
    );
  });
  releaseCanvas(canvas);
  return { blob, width: dw, height: dh };
}
