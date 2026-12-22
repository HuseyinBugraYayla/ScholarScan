import { PDFDocument, rgb, StandardFonts, type PDFFont } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import type { ExportProgress, OcrResult, PdfExportOptions, PdfQuality } from '../types/models.ts';
import { yieldToMainThread } from '../lib/memoryQueue.ts';

export const A4_WIDTH_PT = 595.28;
export const A4_HEIGHT_PT = 841.89;

export interface QualityProfile {
  maxDim: number;
  jpegQuality: number;
  label: string;
}

export const PDF_QUALITY_PROFILES: Record<PdfQuality, QualityProfile> = {
  high: { maxDim: 2400, jpegQuality: 0.9, label: 'Yüksek Kalite' },
  balanced: { maxDim: 1800, jpegQuality: 0.8, label: 'Dengeli' },
  compact: { maxDim: 1400, jpegQuality: 0.64, label: 'Kompakt' },
};

export interface PdfPageInput {
  /** Pre-encoded JPEG bytes (preferred for memory) or PNG bytes */
  bytes: Uint8Array;
  format: 'jpeg' | 'png';
  width: number;
  height: number;
  ocr?: OcrResult;
}

export interface PdfBuildMeta {
  title: string;
  subject?: string;
  creator?: string;
  /** Optional raw TTF font bytes (e.g. DejaVuSans.ttf) for Turkish Unicode OCR text layer */
  unicodeFontBytes?: Uint8Array;
}

function foldTurkishToAscii(input: string): string {
  const map: Record<string, string> = {
    ç: 'c', Ç: 'C', ğ: 'g', Ğ: 'G', ı: 'i', İ: 'I',
    ö: 'o', Ö: 'O', ş: 's', Ş: 'S', ü: 'u', Ü: 'U',
  };
  return input
    .split('')
    .map((ch) => map[ch] ?? (ch.charCodeAt(0) <= 126 ? ch : ' '))
    .join('');
}

/**
 * Pure, sequential PDF builder using pdf-lib.
 * Works identically in browser (iPhone Safari, Windows) and Node/Vitest stress tests.
 * Processes ONE page at a time to keep peak memory flat even for 50+ page notebooks.
 */
export async function buildPdfFromSequentialProvider(
  pageCount: number,
  getPage: (index: number) => Promise<PdfPageInput>,
  options: PdfExportOptions,
  meta: PdfBuildMeta,
  onProgress?: (progress: ExportProgress) => void,
): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.create();
  pdfDoc.setTitle(meta.title);
  pdfDoc.setSubject(meta.subject ?? 'ScholarScan Akademik Belge Taraması');
  pdfDoc.setCreator(meta.creator ?? 'ScholarScan (Ücretsiz & Çevrimdışı PWA)');
  pdfDoc.setProducer('ScholarScan + pdf-lib');
  pdfDoc.setCreationDate(new Date());
  pdfDoc.setModificationDate(new Date());

  let ocrFont: PDFFont | null = null;
  let hasUnicodeFont = false;
  if (options.includeOcrLayer) {
    if (meta.unicodeFontBytes && meta.unicodeFontBytes.byteLength > 0) {
      pdfDoc.registerFontkit(fontkit);
      ocrFont = await pdfDoc.embedFont(meta.unicodeFontBytes, { subset: true });
      hasUnicodeFont = true;
    } else {
      ocrFont = await pdfDoc.embedFont(StandardFonts.Helvetica);
      hasUnicodeFont = false;
    }
  }

  for (let i = 0; i < pageCount; i++) {
    onProgress?.({
      current: i + 1,
      total: pageCount,
      stage: 'embedding',
      message: `PDF sayfası ekleniyor (${i + 1} / ${pageCount})...`,
    });

    const input = await getPage(i);
    const embeddedImage =
      input.format === 'png'
        ? await pdfDoc.embedPng(input.bytes)
        : await pdfDoc.embedJpg(input.bytes);

    const imgW = input.width || embeddedImage.width;
    const imgH = input.height || embeddedImage.height;
    const isLandscape = imgW > imgH;

    let pageW: number;
    let pageH: number;
    let drawX: number;
    let drawY: number;
    let drawW: number;
    let drawH: number;

    if (options.pageSize === 'a4') {
      pageW = isLandscape ? A4_HEIGHT_PT : A4_WIDTH_PT;
      pageH = isLandscape ? A4_WIDTH_PT : A4_HEIGHT_PT;
      const margin = options.addMargin ? 16 : 0;
      const availW = pageW - margin * 2;
      const availH = pageH - margin * 2;
      const scale = Math.min(availW / imgW, availH / imgH);
      drawW = imgW * scale;
      drawH = imgH * scale;
      drawX = (pageW - drawW) * 0.5;
      drawY = (pageH - drawH) * 0.5;
    } else {
      // Original aspect ratio scaled cleanly around ~150-200 DPI logical pt size
      const maxPt = 842;
      const scale = maxPt / Math.max(imgW, imgH);
      pageW = Math.max(72, imgW * scale);
      pageH = Math.max(72, imgH * scale);
      drawX = 0;
      drawY = 0;
      drawW = pageW;
      drawH = pageH;
    }

    const page = pdfDoc.addPage([pageW, pageH]);
    page.drawRectangle({
      x: 0,
      y: 0,
      width: pageW,
      height: pageH,
      color: rgb(1, 1, 1),
    });
    page.drawImage(embeddedImage, {
      x: drawX,
      y: drawY,
      width: drawW,
      height: drawH,
    });

    // Optional invisible searchable OCR text layer (only math-safe prose lines!)
    if (options.includeOcrLayer && ocrFont && input.ocr && input.ocr.acceptedLines.length > 0) {
      const sx = drawW / Math.max(1, input.ocr.sourceWidth);
      const sy = drawH / Math.max(1, input.ocr.sourceHeight);

      for (const line of input.ocr.acceptedLines) {
        const text = hasUnicodeFont ? line.text : foldTurkishToAscii(line.text);
        if (!text.trim()) continue;
        const boxH = Math.max(6, (line.bbox.y1 - line.bbox.y0) * sy);
        const fontSize = Math.max(6, Math.min(36, boxH * 0.85));
        const x = drawX + line.bbox.x0 * sx;
        const y = drawY + drawH - line.bbox.y1 * sy;
        try {
          page.drawText(text, {
            x,
            y,
            size: fontSize,
            font: ocrFont,
            color: rgb(0, 0, 0),
            opacity: 0,
          });
        } catch {
          // Skip individual glyph edge cases rather than breaking entire PDF export
        }
      }
    }

    // Yield periodically during large exports so iOS Safari stays responsive
    if (i % 2 === 1 && i + 1 < pageCount) {
      await yieldToMainThread();
    }
  }

  onProgress?.({
    current: pageCount,
    total: pageCount,
    stage: 'finalizing',
    message: 'PDF dosyası paketleniyor...',
  });

  return pdfDoc.save({ useObjectStreams: true });
}

/** Loads the locally bundled DejaVuSans.ttf font bytes without any network/CDN call. */
export async function loadLocalUnicodeFontBytes(): Promise<Uint8Array | undefined> {
  try {
    const resp = await fetch('./fonts/DejaVuSans.ttf');
    if (!resp.ok) return undefined;
    return new Uint8Array(await resp.arrayBuffer());
  } catch {
    return undefined;
  }
}

/** High-level browser PDF exporter that reads pages sequentially from IndexedDB/Blobs. */
export async function exportDocumentToPdf(
  pages: Array<{
    processedBlob: Blob;
    processedWidth: number;
    processedHeight: number;
    ocr?: OcrResult;
  }>,
  options: PdfExportOptions,
  title: string,
  subject: string,
  onProgress?: (progress: ExportProgress) => void,
): Promise<{ blob: Blob; bytes: Uint8Array; fileName: string }> {
  const { reencodeBlobForExport } = await import('../cv/imageIO.ts');
  const profile = PDF_QUALITY_PROFILES[options.quality];
  const unicodeFontBytes = options.includeOcrLayer ? await loadLocalUnicodeFontBytes() : undefined;

  const bytes = await buildPdfFromSequentialProvider(
    pages.length,
    async (i) => {
      const p = pages[i];
      const encoded = await reencodeBlobForExport(
        p.processedBlob,
        'jpeg',
        profile.maxDim,
        profile.jpegQuality,
      );
      return {
        bytes: encoded.bytes,
        format: 'jpeg',
        width: encoded.width,
        height: encoded.height,
        ocr: p.ocr,
      };
    },
    options,
    { title, subject, unicodeFontBytes },
    onProgress,
  );

  const fileName = options.fileName ?? `${title || 'ScholarScan'}.pdf`;
  const pdfCopy = new Uint8Array(bytes.byteLength);
  pdfCopy.set(bytes);
  return {
    blob: new Blob([pdfCopy.buffer], { type: 'application/pdf' }),
    bytes: pdfCopy,
    fileName,
  };
}
