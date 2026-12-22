import { describe, expect, it } from 'vitest';
import { removeVisibleFingers } from '../src/cv/fingerRemoval.ts';
import { compensateSpineShadow, dewarpCurvedPage, estimatePageCurvature } from '../src/cv/dewarp.ts';
import { DEFAULT_QUAD } from '../src/types/models.ts';
import type { ImageBuffer } from '../src/cv/types.ts';

function createPaper(w: number, h: number, r = 244, g = 243, b = 240): ImageBuffer {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    const p = i * 4;
    data[p] = r;
    data[p + 1] = g;
    data[p + 2] = b;
    data[p + 3] = 255;
  }
  return { width: w, height: h, data };
}

function fillRect(buf: ImageBuffer, x0: number, y0: number, x1: number, y1: number, r: number, g: number, b: number) {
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

describe('vFlat Scan Özellikleri: Parmak Temizleme, Otomatik Düzleştirme ve Sırt Gölgesi', () => {
  it('kenara basan parmakları temizlerken sayfa ortasındaki kırmızı, mavi ve siyah çizimleri korur', () => {
    const w = 320;
    const h = 400;
    const page = createPaper(w, h, 245, 244, 241);

    // Realistic skin-toned thumb pressing on the LEFT edge & finger on RIGHT edge
    fillRect(page, 0, 170, 38, 225, 206, 162, 134);       // Left thumb
    fillRect(page, w - 34, 240, w - 1, 290, 198, 152, 122); // Right finger

    // Interior colored pen notes & formulas (must NEVER be erased!)
    fillRect(page, 110, 120, 190, 132, 220, 30, 30);   // bright red pen stroke
    fillRect(page, 110, 165, 195, 177, 25, 85, 210);   // blue pen stroke
    fillRect(page, 110, 210, 205, 222, 25, 25, 30);    // black ink formula
    // Skin-like brown/orange highlighter patch floating strictly in the interior (must stay!)
    fillRect(page, 140, 270, 175, 295, 206, 162, 134);

    const res = removeVisibleFingers(page);
    expect(res.fingersRemoved).toBeGreaterThanOrEqual(2);

    // Verify left thumb & right finger core pixels became clean paper (~244)
    const leftCore = res.buffer.data[(198 * w + 18) * 4];
    const rightCore = res.buffer.data[(265 * w + (w - 15)) * 4];
    expect(leftCore).toBeGreaterThan(230);
    expect(rightCore).toBeGreaterThan(230);

    // Verify interior ink & floating patch are 100% UNTOUCHED
    const redP = (126 * w + 150) * 4;
    expect(res.buffer.data[redP]).toBe(220);
    expect(res.buffer.data[redP + 1]).toBe(30);
    expect(res.buffer.data[redP + 2]).toBe(30);

    const blueP = (171 * w + 150) * 4;
    expect(res.buffer.data[blueP]).toBe(25);
    expect(res.buffer.data[blueP + 2]).toBe(210);

    const blackP = (216 * w + 150) * 4;
    expect(res.buffer.data[blackP]).toBe(25);

    const interiorWarmP = (282 * w + 155) * 4;
    expect(res.buffer.data[interiorWarmP]).toBe(206);
    expect(res.buffer.data[interiorWarmP + 1]).toBe(162);
  });

  it('eğri sayfayı ve sol sırt gölgesini vFlat tarzında otomatik algılayıp düzleştirir', () => {
    const w = 360;
    const h = 300;
    const curved = createPaper(w, h, 245, 244, 240);

    // Apply soft 3D spine shadow on the left 25% of the open notebook page
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < Math.floor(w * 0.28); x++) {
        const t = x / (w * 0.28);
        const shade = 0.56 + 0.44 * t;
        const p = (y * w + x) * 4;
        curved.data[p] = Math.round(curved.data[p] * shade);
        curved.data[p + 1] = Math.round(curved.data[p + 1] * shade);
        curved.data[p + 2] = Math.round(curved.data[p + 2] * shade);
      }
    }

    // Draw bowed lines simulating curved book text lines
    const bow = 0.08;
    for (const baseY of [55, 110, 165, 220, 245]) {
      for (let x = 28; x < w - 28; x++) {
        const u = x / (w - 1);
        const y = Math.round(baseY + 4 * bow * h * u * (1 - u));
        fillRect(curved, x, y - 2, x, y + 2, 24, 24, 30);
      }
    }

    const est = estimatePageCurvature(curved);
    expect(est.topBow).toBeGreaterThan(0.035);
    expect(est.spineSide).toBe('left');

    const flat = dewarpCurvedPage(
      curved,
      DEFAULT_QUAD,
      { enabled: true, topBow: est.topBow, bottomBow: est.bottomBow, spineStretch: 0, spineSide: est.spineSide },
      w,
      h,
    );
    const deshadowed = compensateSpineShadow(flat, est.spineSide, 0.9);

    // Check left spine paper brightness lifted dramatically from shadow (~138 -> > 210)
    const beforeSpineLum = curved.data[(20 * w + 8) * 4];
    const afterSpineLum = deshadowed.data[(20 * w + 8) * 4];
    expect(beforeSpineLum).toBeLessThan(155);
    expect(afterSpineLum).toBeGreaterThan(205);

    // Verify top curved line became much flatter after auto dewarp
    const centroidY = (x: number) => {
      let sy = 0, c = 0;
      for (let y = 10; y < 100; y++) {
        if (flat.data[(y * w + x) * 4] < 120) {
          sy += y;
          c++;
        }
      }
      return c > 0 ? sy / c : -1;
    };
    const yL = centroidY(70);
    const yC = centroidY(180);
    const yR = centroidY(290);
    expect(Math.abs(yC - (yL + yR) * 0.5)).toBeLessThan(8);
  });
});
