import type { OcrResult } from '../types/models.ts';
import { filterMathSafeLines, type RawOcrLineInput } from './mathFilter.ts';

function resolveAssetBaseUrl(): string {
  const base = new URL('./ocr/', window.location.href);
  return base.toString().replace(/\/$/, '');
}

/**
 * Runs 100% local, offline Turkish + English OCR using bundled Tesseract.js v7 assets.
 * Never contacts any external CDN or cloud API.
 * Math formulas and low-confidence handwritten lines are safely excluded instead of corrupted.
 */
export async function runLocalOcrOnBlob(
  blob: Blob,
  sourceWidth: number,
  sourceHeight: number,
  lang: 'tur+eng' | 'tur' | 'eng' = 'tur+eng',
  onProgress?: (progress: number, status: string) => void,
): Promise<OcrResult> {
  onProgress?.(0.05, 'Yerel OCR motoru başlatılıyor...');
  const { createWorker } = await import('tesseract.js');
  const ocrBase = resolveAssetBaseUrl();

  const worker = await createWorker(lang, undefined, {
    workerPath: `${ocrBase}/worker.min.js`,
    corePath: `${ocrBase}/core`,
    langPath: `${ocrBase}/lang`,
    workerBlobURL: false,
    cacheMethod: 'none',
    logger: (m: { status?: string; progress?: number }) => {
      if (typeof m.progress === 'number') {
        const label =
          m.status === 'recognizing text'
            ? 'Metin tanınıyor...'
            : m.status === 'loading language traineddata'
              ? 'Yerel TR/EN dil paketi yükleniyor...'
              : 'Yerel OCR hazırlanıyor...';
        onProgress?.(m.progress, label);
      }
    },
  });

  try {
    const result = await worker.recognize(blob, {}, { blocks: true });
    const rawLines: RawOcrLineInput[] = [];

    const blocks = result.data.blocks ?? [];
    for (const block of blocks) {
      for (const para of block.paragraphs ?? []) {
        for (const line of para.lines ?? []) {
          rawLines.push({
            text: line.text ?? '',
            confidence: typeof line.confidence === 'number' ? line.confidence : 0,
            bbox: {
              x0: line.bbox?.x0 ?? 0,
              y0: line.bbox?.y0 ?? 0,
              x1: line.bbox?.x1 ?? sourceWidth,
              y1: line.bbox?.y1 ?? sourceHeight,
            },
          });
        }
      }
    }

    onProgress?.(1, 'Tamamlandı');
    return filterMathSafeLines(rawLines, sourceWidth, sourceHeight, lang, 65);
  } finally {
    await worker.terminate();
  }
}
