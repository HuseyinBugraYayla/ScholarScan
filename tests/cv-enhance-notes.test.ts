import { describe, expect, it } from 'vitest';
import { enhanceDocumentImage } from '../src/cv/enhance.ts';
import { detectBookGutter } from '../src/cv/doublePageSplit.ts';
import { dewarpCurvedPage, estimatePageCurvature } from '../src/cv/dewarp.ts';
import { DEFAULT_ENHANCE, DEFAULT_QUAD } from '../src/types/models.ts';
import type { ImageBuffer } from '../src/cv/types.ts';

function makePaperBuffer(w: number, h: number, baseLuma = 238): ImageBuffer {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    const p = i * 4;
    data[p] = baseLuma;
    data[p + 1] = baseLuma - 2;
    data[p + 2] = baseLuma - 6;
    data[p + 3] = 255;
  }
  return { width: w, height: h, data };
}

function drawRect(buf: ImageBuffer, x0: number, y0: number, x1: number, y1: number, r: number, g: number, b: number) {
  for (let y = Math.max(0, y0); y <= Math.min(buf.height - 1, y1); y++) {
    for (let x = Math.max(0, x0); x <= Math.min(buf.width - 1, x1); x++) {
      const p = (y * buf.width + x) * 4;
      buf.data[p] = r;
      buf.data[p + 1] = g;
      buf.data[p + 2] = b;
      buf.data[p + 3] = 255;
    }
  }
}

describe('Görüntü İyileştirme, Gölge Azaltma, Çift Sayfa ve Eğrilik Düzeltme', () => {
  it('ince kurşun kalem çizgilerini, indisleri ve eksi işaretlerini Siyah-Beyaz modda korur', () => {
    const w = 360;
    const h = 360;
    const note = makePaperBuffer(w, h, 240);

    // Faint graphite pencil strokes (only ~40-50 gray levels darker than paper!)
    const pencilCoords: Array<[number, number, number, number]> = [
      [60, 80, 120, 82],   // thin horizontal line
      [80, 140, 108, 141], // minus sign (-)
      [130, 154, 146, 155],// tiny subscript (_)
      [190, 60, 191, 240], // thin graph y-axis
      [190, 240, 310, 241],// thin graph x-axis
    ];

    const pencilMask = new Uint8Array(w * h);
    for (const [x0, y0, x1, y1] of pencilCoords) {
      drawRect(note, x0, y0, x1, y1, 182, 182, 180);
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) pencilMask[y * w + x] = 1;
      }
    }

    const enhanced = enhanceDocumentImage(note, 'bw', {
      ...DEFAULT_ENHANCE,
      shadowRemoval: 75,
      pencilProtection: true,
    });

    // Measure retention of faint pencil pixels (must be clearly darker than pure white)
    let totalPencil = 0;
    let retainedPencil = 0;
    for (let i = 0; i < w * h; i++) {
      if (pencilMask[i]) {
        totalPencil++;
        const lum = enhanced.data[i * 4];
        if (lum < 210) retainedPencil++;
      }
    }
    const retentionRate = retainedPencil / totalPencil;
    expect(retentionRate).toBeGreaterThanOrEqual(0.95);

    // Paper background should remain crisp white
    const bgLum = enhanced.data[(20 * w + 20) * 4];
    expect(bgLum).toBeGreaterThanOrEqual(245);
  });

  it('renkli kalemle çizilmiş grafik ve notlarda renk bilgisini korur', () => {
    const w = 240;
    const h = 240;
    const note = makePaperBuffer(w, h, 232);
    drawRect(note, 40, 80, 110, 96, 200, 38, 38);   // red pen
    drawRect(note, 130, 80, 200, 96, 28, 86, 210);  // blue pen
    drawRect(note, 80, 140, 160, 156, 24, 150, 72); // green pen

    const enhanced = enhanceDocumentImage(note, 'color', DEFAULT_ENHANCE);

    const redIdx = (88 * w + 75) * 4;
    expect(enhanced.data[redIdx]).toBeGreaterThan(enhanced.data[redIdx + 1] + 80);
    expect(enhanced.data[redIdx]).toBeGreaterThan(enhanced.data[redIdx + 2] + 80);

    const blueIdx = (88 * w + 165) * 4;
    expect(enhanced.data[blueIdx + 2]).toBeGreaterThan(enhanced.data[blueIdx] + 80);

    const greenIdx = (148 * w + 120) * 4;
    expect(enhanced.data[greenIdx + 1]).toBeGreaterThan(enhanced.data[greenIdx] + 50);
  });

  it('güçlü çapraz gölgeli defter sayfasında aydınlatma varyansını belirgin biçimde azaltır', () => {
    const w = 320;
    const h = 240;
    const shadowed = makePaperBuffer(w, h, 240);

    // Apply strong diagonal shadow gradient from bright (242) to dark cast shadow (98)
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const shade = x > w * 0.45 ? 0.42 : 1.0;
        const p = (y * w + x) * 4;
        shadowed.data[p] = Math.round(shadowed.data[p] * shade);
        shadowed.data[p + 1] = Math.round(shadowed.data[p + 1] * shade);
        shadowed.data[p + 2] = Math.round(shadowed.data[p + 2] * shade);
      }
    }
    // Add dark ink strokes in both lit and shadowed zones
    drawRect(shadowed, 40, 110, 100, 118, 25, 25, 25);
    drawRect(shadowed, 200, 110, 260, 118, 12, 12, 12);

    const beforeDiff = Math.abs(
      shadowed.data[(40 * w + 60) * 4] - shadowed.data[(40 * w + 240) * 4],
    );
    const cleaned = enhanceDocumentImage(shadowed, 'grayscale', {
      ...DEFAULT_ENHANCE,
      shadowRemoval: 95,
      pencilProtection: true,
    });
    const afterDiff = Math.abs(
      cleaned.data[(40 * w + 60) * 4] - cleaned.data[(40 * w + 240) * 4],
    );

    expect(beforeDiff).toBeGreaterThan(110);
    expect(afterDiff).toBeLessThan(25); // Shadow gradient almost completely gone!

    // Ink in shadowed region must remain readable (dark)
    const shadowInkLum = cleaned.data[(114 * w + 230) * 4];
    expect(shadowInkLum).toBeLessThan(110);
  });

  it('açık defterin iki sayfası arasındaki sırt (gutter) çizgisini otomatik tespit edip böler', () => {
    const w = 640;
    const h = 400; // Landscape open spread (aspect = 1.6 > 1.15)
    const spread = makePaperBuffer(w, h, 240);

    // Dark vertical spine crease slightly right of center (x = 0.52)
    const spineCenter = Math.round(w * 0.52);
    for (let y = 0; y < h; y++) {
      for (let dx = -14; dx <= 14; dx++) {
        const x = spineCenter + dx;
        const factor = 0.45 + Math.abs(dx) * 0.038;
        const p = (y * w + x) * 4;
        spread.data[p] = Math.round(240 * Math.min(1, factor));
        spread.data[p + 1] = Math.round(238 * Math.min(1, factor));
        spread.data[p + 2] = Math.round(232 * Math.min(1, factor));
      }
    }

    const res = detectBookGutter(spread, false);
    expect(res.detected).toBe(true);
    expect(res.confidence).toBeGreaterThan(0.5);
    expect(Math.abs(res.topX - 0.52)).toBeLessThan(0.04);
    expect(Math.abs(res.bottomX - 0.52)).toBeLessThan(0.04);
    expect(res.leftQuad[1].x).toBeGreaterThan(res.rightQuad[0].x); // slight safe overlap
  });

  it('gerçek eğrilik düzeltme (dewarp) bükülmüş defter satırını düzleştirir', () => {
    const w = 400;
    const h = 300;
    const curved = makePaperBuffer(w, h, 248);

    // Draw a curved text/formula line bowing downward by +0.08 * h at center
    const bow = 0.08;
    for (let x = 30; x < w - 30; x++) {
      const u = x / (w - 1);
      const yTop = Math.round(50 + 4 * bow * h * u * (1 - u));
      const yBot = Math.round(250 + 4 * bow * h * u * (1 - u));
      drawRect(curved, x, yTop - 2, x, yTop + 2, 20, 20, 30);
      drawRect(curved, x, yBot - 2, x, yBot + 2, 20, 20, 30);
    }

    const est = estimatePageCurvature(curved);
    expect(est.topBow).toBeGreaterThan(0.04);

    const flat = dewarpCurvedPage(
      curved,
      DEFAULT_QUAD,
      { enabled: true, topBow: bow, bottomBow: bow, spineStretch: 0, spineSide: 'none' },
      w,
      h,
    );

    // Measure vertical centroid of top line at left (x=80), center (x=200), right (x=320)
    const measureY = (x: number): number => {
      let sumY = 0;
      let count = 0;
      for (let y = 10; y < 120; y++) {
        if (flat.data[(y * w + x) * 4] < 120) {
          sumY += y;
          count++;
        }
      }
      return count > 0 ? sumY / count : -1;
    };

    const yL = measureY(80);
    const yC = measureY(200);
    const yR = measureY(320);
    expect(yL).toBeGreaterThan(0);
    expect(yC).toBeGreaterThan(0);
    expect(yR).toBeGreaterThan(0);
    // After dewarping, vertical deviation should be < 3 px (originally 24 px!)
    expect(Math.abs(yC - (yL + yR) * 0.5)).toBeLessThan(3.5);
  });
});
