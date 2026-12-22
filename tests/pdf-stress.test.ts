import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { PDFDocument } from 'pdf-lib';
import { A4_HEIGHT_PT, A4_WIDTH_PT, buildPdfFromSequentialProvider } from '../src/export/pdfExporter.ts';
import { filterMathSafeLines } from '../src/ocr/mathFilter.ts';

// Helper: creates a tiny valid 200x280 JPEG in pure JS via pdf-lib-compatible minimal JPEG bytes?
// Better yet: use a valid PNG generated with Node zlib so tests require zero native canvas addons!
import { deflateSync } from 'node:zlib';

const crcTable = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  crcTable[n] = c >>> 0;
}
function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const t = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
  return Buffer.concat([len, t, data, crc]);
}
function createTestPng(width: number, height: number, tint = 0): Uint8Array {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 2; // RGB
  const raw = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y++) {
    const start = y * (width * 3 + 1);
    raw[start] = 0;
    for (let x = 0; x < width; x++) {
      const i = start + 1 + x * 3;
      const isLine = y % 22 === 0 && x > 20 && x < width - 20;
      raw[i] = isLine ? 30 : 250 - (tint % 15);
      raw[i + 1] = isLine ? 45 : 250;
      raw[i + 2] = isLine ? 80 : 248;
    }
  }
  const idat = deflateSync(raw);
  return new Uint8Array(Buffer.concat([sig, chunk('IHDR', ihdr), chunk('IDAT', idat), chunk('IEND', Buffer.alloc(0))]));
}

describe('PDF Stres Testleri (1, 10 ve 50 Sayfa) ve OCR Matematik Güvenliği', () => {
  const fontBytes = new Uint8Array(
    readFileSync(resolve(process.cwd(), 'public', 'fonts', 'DejaVuSans.ttf')),
  );

  for (const count of [1, 10, 50]) {
    it(`${count} sayfalı A4 PDF dosyasını sırayla bellek-güvenli üretir ve doğrular`, async () => {
      const t0 = performance.now();
      const pngBytes = createTestPng(420, 594, count);
      const pdfBytes = await buildPdfFromSequentialProvider(
        count,
        async (i) => ({
          bytes: pngBytes,
          format: 'png',
          width: 420,
          height: 594,
          ocr:
            i === 0
              ? filterMathSafeLines(
                  [
                    {
                      text: 'İstanbul Üniversitesi yüksek lisans ders notları — çözüm özeti',
                      confidence: 91,
                      bbox: { x0: 30, y0: 40, x1: 390, y1: 66 },
                    },
                    {
                      text: '∫ e^(-st) f(t) dt = F(s) + ∑ x_i^2',
                      confidence: 48,
                      bbox: { x0: 30, y0: 120, x1: 360, y1: 160 },
                    },
                  ],
                  420,
                  594,
                  'tur+eng',
                )
              : undefined,
        }),
        {
          pageSize: 'a4',
          quality: count === 50 ? 'compact' : 'high',
          includeOcrLayer: true,
          addMargin: true,
        },
        {
          title: `ScholarScan_${count}_Sayfa`,
          subject: 'Otomatik Test',
          unicodeFontBytes: fontBytes,
        },
      );
      const elapsedMs = Math.round(performance.now() - t0);

      // Re-parse produced PDF to confirm structural validity
      const parsed = await PDFDocument.load(pdfBytes);
      expect(parsed.getPageCount()).toBe(count);
      const first = parsed.getPage(0).getSize();
      expect(first.width).toBeCloseTo(A4_WIDTH_PT, 1);
      expect(first.height).toBeCloseTo(A4_HEIGHT_PT, 1);
      expect(pdfBytes.byteLength).toBeGreaterThan(2000);

      // Log concise metrics for test report
      console.log(
        `[PDF-TEST] ${count} sayfa | ${(pdfBytes.byteLength / 1024).toFixed(1)} KB | ${elapsedMs} ms`,
      );
    });
  }

  it('Orijinal en-boy oranı seçildiğinde yatay/dikey oranları korur', async () => {
    const landscape = createTestPng(800, 400, 3);
    const pdfBytes = await buildPdfFromSequentialProvider(
      1,
      async () => ({ bytes: landscape, format: 'png', width: 800, height: 400 }),
      { pageSize: 'original', quality: 'balanced', includeOcrLayer: false, addMargin: false },
      { title: 'OranTest' },
    );
    const parsed = await PDFDocument.load(pdfBytes);
    const sz = parsed.getPage(0).getSize();
    expect(sz.width / sz.height).toBeCloseTo(2.0, 2);
  });

  it('matematiksel denklem ve düşük güvenli el yazısı satırlarını bozmak yerine güvenle atlar', () => {
    const result = filterMathSafeLines(
      [
        {
          text: 'Kontrol sistemlerinde kararlılık analizi ve kök yer eğrisi yöntemi',
          confidence: 88,
          bbox: { x0: 10, y0: 10, x1: 500, y1: 35 },
        },
        {
          text: 'd²x/dt² + 2ζω_n dx/dt + ω_n² x = 0',
          confidence: 72,
          bbox: { x0: 10, y0: 50, x1: 420, y1: 80 },
        },
        {
          text: 'G(s) = K / (s(s+2)(s+4))',
          confidence: 80,
          bbox: { x0: 10, y0: 100, x1: 380, y1: 130 },
        },
        {
          text: 'kararsız el yazısı tahmini',
          confidence: 42,
          bbox: { x0: 10, y0: 150, x1: 280, y1: 175 },
        },
        {
          text: 'x 1 - a',
          confidence: 75,
          bbox: { x0: 10, y0: 190, x1: 120, y1: 210 },
        },
      ],
      600,
      400,
    );

    expect(result.acceptedLines).toHaveLength(1);
    expect(result.acceptedLines[0].text).toContain('kararlılık analizi');
    expect(result.skippedLines).toHaveLength(4);
    expect(result.skippedLines.some((s) => s.reason === 'math_suspected')).toBe(true);
    expect(result.skippedLines.some((s) => s.reason === 'low_confidence')).toBe(true);
    expect(join('a', 'b')).toBeTruthy();
  });
});
