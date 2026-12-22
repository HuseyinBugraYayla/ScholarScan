import { describe, expect, it } from 'vitest';
import { detectDocumentQuad } from '../src/cv/edgeDetect.ts';
import { estimateRectifiedSize, solveHomography, applyHomography, warpPerspective } from '../src/cv/perspective.ts';
import { isConvexQuad, quadPolygonArea, type ImageBuffer } from '../src/cv/types.ts';
import type { Quad } from '../src/types/models.ts';

function createBuffer(w: number, h: number, r = 35, g = 38, b = 45): ImageBuffer {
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

function setPixel(buf: ImageBuffer, x: number, y: number, r: number, g: number, b: number) {
  const ix = Math.round(x);
  const iy = Math.round(y);
  if (ix < 0 || iy < 0 || ix >= buf.width || iy >= buf.height) return;
  const p = (iy * buf.width + ix) * 4;
  buf.data[p] = r;
  buf.data[p + 1] = g;
  buf.data[p + 2] = b;
  buf.data[p + 3] = 255;
}

function drawLine(buf: ImageBuffer, x0: number, y0: number, x1: number, y1: number, color: [number, number, number], thickness = 2) {
  const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1) * 2;
  const rad = Math.floor(thickness / 2);
  for (let s = 0; s <= steps; s++) {
    const t = s / steps;
    const x = x0 + (x1 - x0) * t;
    const y = y0 + (y1 - y0) * t;
    for (let dy = -rad; dy <= rad; dy++) {
      for (let dx = -rad; dx <= rad; dx++) {
        setPixel(buf, x + dx, y + dy, color[0], color[1], color[2]);
      }
    }
  }
}

describe('Otomatik Kenar Algılama ve Perspektif Düzeltme', () => {
  it('perspektif açılı koyu masa üstündeki beyaz defter sayfasının 4 köşesini algılar', () => {
    const w = 640;
    const h = 480;
    const desk = createBuffer(w, h, 42, 34, 28);

    // Known trapezoid page corners (normalized)
    const trueQuad: Quad = [
      { x: 0.22, y: 0.14 },
      { x: 0.78, y: 0.12 },
      { x: 0.87, y: 0.89 },
      { x: 0.13, y: 0.86 },
    ];

    const pagePx = trueQuad.map((p) => ({ x: p.x * w, y: p.y * h }));
    // Fill white page via point-in-convex-quad test
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        let inside = true;
        for (let i = 0; i < 4; i++) {
          const a = pagePx[i];
          const b = pagePx[(i + 1) % 4];
          if ((b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x) < 0) {
            inside = false;
            break;
          }
        }
        if (inside) {
          setPixel(desk, x, y, 242, 241, 236);
        }
      }
    }

    // Add notebook grid/writing lines inside page to simulate realistic clutter
    for (let row = 0; row < 8; row++) {
      const f = 0.22 + row * 0.08;
      drawLine(desk, w * 0.28, h * f, w * 0.72, h * f, [80, 90, 110], 2);
    }

    const res = detectDocumentQuad(desk);
    expect(isConvexQuad(res.quad)).toBe(true);
    expect(res.method).not.toBe('fallback');
    expect(res.confidence).toBeGreaterThan(0.5);
    expect(quadPolygonArea(res.quad)).toBeCloseTo(quadPolygonArea(trueQuad), 1);

    // Every detected corner should lie within 4% of the ground-truth corner
    for (let i = 0; i < 4; i++) {
      const err = Math.hypot(res.quad[i].x - trueQuad[i].x, res.quad[i].y - trueQuad[i].y);
      expect(err).toBeLessThan(0.045);
    }
  });

  it('perspektif düzeltme kare grafik ızgarasını, eksenleri ve ince formül işaretlerini bozmadan düzleştirir', () => {
    // Construct a canonical 600x800 page containing:
    // - A centered square graph frame (200x200)
    // - Horizontal minus sign and subscript dashes (2px thin strokes)
    const cw = 600;
    const ch = 800;
    const canonical = createBuffer(cw, ch, 250, 250, 248);

    // Square graph box (200x200 centered)
    drawLine(canonical, 200, 260, 400, 260, [20, 40, 80], 3);
    drawLine(canonical, 400, 260, 400, 460, [20, 40, 80], 3);
    drawLine(canonical, 400, 460, 200, 460, [20, 40, 80], 3);
    drawLine(canonical, 200, 460, 200, 260, [20, 40, 80], 3);

    // Thin minus sign & subscript marker (representing y = -x_1 + a_2)
    drawLine(canonical, 180, 560, 220, 560, [65, 65, 70], 2); // minus sign
    drawLine(canonical, 240, 578, 256, 578, [70, 70, 75], 2); // subscript stroke

    // Forward-warp canonical page into a skewed camera photo of size 800x900
    const sw = 800;
    const sh = 900;
    const photo = createBuffer(sw, sh, 30, 30, 34);
    const dstQuad: Quad = [
      { x: 0.16, y: 0.11 },
      { x: 0.84, y: 0.08 },
      { x: 0.90, y: 0.91 },
      { x: 0.10, y: 0.88 },
    ];
    const HphotoToCanon = solveHomography(
      [
        { x: dstQuad[0].x * (sw - 1), y: dstQuad[0].y * (sh - 1) },
        { x: dstQuad[1].x * (sw - 1), y: dstQuad[1].y * (sh - 1) },
        { x: dstQuad[2].x * (sw - 1), y: dstQuad[2].y * (sh - 1) },
        { x: dstQuad[3].x * (sw - 1), y: dstQuad[3].y * (sh - 1) },
      ],
      [
        { x: 0, y: 0 },
        { x: cw - 1, y: 0 },
        { x: cw - 1, y: ch - 1 },
        { x: 0, y: ch - 1 },
      ],
    )!;

    for (let y = 0; y < sh; y++) {
      for (let x = 0; x < sw; x++) {
        const pt = applyHomography(HphotoToCanon, x, y);
        if (pt.x >= 0 && pt.x <= cw - 1 && pt.y >= 0 && pt.y <= ch - 1) {
          const sx = Math.round(pt.x);
          const sy = Math.round(pt.y);
          const si = (sy * cw + sx) * 4;
          setPixel(photo, x, y, canonical.data[si], canonical.data[si + 1], canonical.data[si + 2]);
        }
      }
    }

    // Rectify back to canonical dimensions
    const rectified = warpPerspective(photo, dstQuad, cw, ch);

    // Measure bounding box of the blue graph box after rectification
    let minX = cw, maxX = 0, minY = ch, maxY = 0;
    for (let y = 220; y < 500; y++) {
      for (let x = 160; x < 440; x++) {
        const p = (y * cw + x) * 4;
        if (rectified.data[p] < 100 && rectified.data[p + 2] > 40) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }
    const boxW = maxX - minX;
    const boxH = maxY - minY;
    const aspectError = Math.abs(boxW - boxH) / Math.max(boxW, boxH);
    expect(aspectError).toBeLessThan(0.03); // < 3% distortion!

    // Confirm thin minus sign & subscript strokes survived rectification
    let minusDark = 0;
    for (let x = 182; x <= 218; x++) {
      const p = (560 * cw + x) * 4;
      if (rectified.data[p] < 160) minusDark++;
    }
    expect(minusDark).toBeGreaterThanOrEqual(30);

    let subDark = 0;
    for (let x = 242; x <= 254; x++) {
      const p = (578 * cw + x) * 4;
      if (rectified.data[p] < 160) subDark++;
    }
    expect(subDark).toBeGreaterThanOrEqual(10);

    // Also verify estimated aspect ratio preserves portrait orientation
    const est = estimateRectifiedSize(dstQuad, sw, sh);
    expect(est.height).toBeGreaterThan(est.width);
  });
});
