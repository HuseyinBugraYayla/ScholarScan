import { zipSync } from 'fflate';
import type { ExportProgress, ImageExportFormat } from '../types/models.ts';
import { reencodeBlobForExport } from '../cv/imageIO.ts';
import { sanitizeFileNameSegment } from '../lib/format.ts';

/**
 * Exports a single page directly as JPG/PNG or multiple pages as a local ZIP archive (zero server).
 */
export async function exportPagesAsImages(
  pages: Array<{ processedBlob: Blob }>,
  baseName: string,
  format: ImageExportFormat,
  quality = 0.92,
  onProgress?: (progress: ExportProgress) => void,
): Promise<{ blob: Blob; fileName: string; isZip: boolean }> {
  const safeBase = sanitizeFileNameSegment(baseName);
  const ext = format === 'png' ? 'png' : 'jpg';
  const mime = format === 'png' ? 'image/png' : 'image/jpeg';

  if (pages.length === 1) {
    onProgress?.({ current: 1, total: 1, stage: 'rendering', message: 'Görsel hazırlanıyor...' });
    const enc = await reencodeBlobForExport(pages[0].processedBlob, format, 2400, quality);
    const copy = new Uint8Array(enc.bytes.byteLength);
    copy.set(enc.bytes);
    return {
      blob: new Blob([copy.buffer], { type: mime }),
      fileName: `${safeBase}.${ext}`,
      isZip: false,
    };
  }

  const files: Record<string, Uint8Array> = {};
  for (let i = 0; i < pages.length; i++) {
    onProgress?.({
      current: i + 1,
      total: pages.length,
      stage: 'rendering',
      message: `Görsel hazırlanıyor (${i + 1} / ${pages.length})...`,
    });
    const enc = await reencodeBlobForExport(pages[i].processedBlob, format, 2200, quality);
    const num = String(i + 1).padStart(3, '0');
    files[`${safeBase}_s${num}.${ext}`] = enc.bytes;
  }

  onProgress?.({
    current: pages.length,
    total: pages.length,
    stage: 'finalizing',
    message: 'ZIP paketi oluşturuluyor...',
  });
  const zipped = zipSync(files, { level: 0 }); // JPEG/PNG are already compressed
  const zipCopy = new Uint8Array(zipped.byteLength);
  zipCopy.set(zipped);
  return {
    blob: new Blob([zipCopy.buffer], { type: 'application/zip' }),
    fileName: `${safeBase}_${pages.length}_sayfa.zip`,
    isZip: true,
  };
}
