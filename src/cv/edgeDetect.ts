import type { Point2D, Quad } from '../types/models.ts';
import type { EdgeDetectResult, GrayBuffer, ImageBuffer } from './types.ts';
import {
  clamp,
  isConvexQuad,
  orderQuadCorners,
  quadPolygonArea,
  resizeBufferBilinear,
  toGrayscale,
} from './types.ts';

function gaussianBlur5x5(gray: GrayBuffer): GrayBuffer {
  const { width: w, height: h, data: src } = gray;
  const tmp = new Float32Array(w * h);
  const out = new Uint8Array(w * h);
  // Separable [1, 4, 6, 4, 1] / 16
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      const x_2 = x >= 2 ? x - 2 : 0;
      const x_1 = x >= 1 ? x - 1 : 0;
      const x1 = x + 1 < w ? x + 1 : w - 1;
      const x2 = x + 2 < w ? x + 2 : w - 1;
      tmp[row + x] =
        (src[row + x_2] +
          4 * src[row + x_1] +
          6 * src[row + x] +
          4 * src[row + x1] +
          src[row + x2]) *
        0.0625;
    }
  }
  for (let y = 0; y < h; y++) {
    const y_2 = (y >= 2 ? y - 2 : 0) * w;
    const y_1 = (y >= 1 ? y - 1 : 0) * w;
    const y0 = y * w;
    const y1 = (y + 1 < h ? y + 1 : h - 1) * w;
    const y2 = (y + 2 < h ? y + 2 : h - 1) * w;
    for (let x = 0; x < w; x++) {
      out[y0 + x] =
        (tmp[y_2 + x] + 4 * tmp[y_1 + x] + 6 * tmp[y0 + x] + 4 * tmp[y1 + x] + tmp[y2 + x]) *
        0.0625;
    }
  }
  return { width: w, height: h, data: out };
}

function otsuThreshold(data: Uint8Array): number {
  const hist = new Uint32Array(256);
  for (let i = 0; i < data.length; i++) hist[data[i]]++;
  const total = data.length;
  let sum = 0;
  for (let i = 0; i < 256; i++) sum += i * hist[i];
  let sumB = 0;
  let wB = 0;
  let maxVar = -1;
  let threshold = 128;
  for (let t = 0; t < 256; t++) {
    wB += hist[t];
    if (wB === 0) continue;
    const wF = total - wB;
    if (wF === 0) break;
    sumB += t * hist[t];
    const mB = sumB / wB;
    const mF = (sum - sumB) / wF;
    const between = wB * wF * (mB - mF) * (mB - mF);
    if (between > maxVar) {
      maxVar = between;
      threshold = t;
    }
  }
  return threshold;
}

/** Andrew's monotone chain convex hull. Returns hull points in CCW order. */
function convexHull(points: Point2D[]): Point2D[] {
  if (points.length <= 3) return points;
  const sorted = [...points].sort((a, b) => (a.x === b.x ? a.y - b.y : a.x - b.x));
  const cross = (o: Point2D, a: Point2D, b: Point2D) =>
    (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);

  const lower: Point2D[] = [];
  for (const p of sorted) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) {
      lower.pop();
    }
    lower.push(p);
  }
  const upper: Point2D[] = [];
  for (let i = sorted.length - 1; i >= 0; i--) {
    const p = sorted[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) {
      upper.pop();
    }
    upper.push(p);
  }
  lower.pop();
  upper.pop();
  return lower.concat(upper);
}

/** Simplifies a closed convex polygon down to its maximum-area inscribed 4-gon. */
function largestQuadInHull(hull: Point2D[]): Quad | null {
  const n = hull.length;
  if (n < 4) return null;
  if (n === 4) return orderQuadCorners(hull);

  // First downsample very dense hulls deterministically to <= 48 evenly spaced vertices
  let pts = hull;
  if (pts.length > 48) {
    const step = pts.length / 48;
    const sampled: Point2D[] = [];
    for (let i = 0; i < 48; i++) {
      sampled.push(pts[Math.floor(i * step)]);
    }
    pts = sampled;
  }

  // Greedy area maximization via rotating/iterative vertex refinement (fast and robust)
  // Start with the 4 extreme corners along diagonals
  let idx0 = 0, idx1 = 0, idx2 = 0, idx3 = 0;
  let minSum = Infinity, maxSum = -Infinity, minDiff = Infinity, maxDiff = -Infinity;
  for (let i = 0; i < pts.length; i++) {
    const s = pts[i].x + pts[i].y;
    const d = pts[i].x - pts[i].y;
    if (s < minSum) { minSum = s; idx0 = i; }
    if (s > maxSum) { maxSum = s; idx2 = i; }
    if (d > maxDiff) { maxDiff = d; idx1 = i; }
    if (d < minDiff) { minDiff = d; idx3 = i; }
  }

  const unique = Array.from(new Set([idx0, idx1, idx2, idx3]));
  while (unique.length < 4) {
    const next = Math.floor((unique.length * pts.length) / 4);
    if (!unique.includes(next)) unique.push(next);
    else unique.push((next + 1) % pts.length);
  }
  unique.sort((a, b) => a - b);

  // Coordinate ascent: maximize quad area over hull vertices
  let best = unique;
  let bestArea = quadPolygonArea(best.map((i) => pts[i]));
  for (let iter = 0; iter < 4; iter++) {
    let improved = false;
    for (let k = 0; k < 4; k++) {
      let localBestIdx = best[k];
      for (let i = 0; i < pts.length; i++) {
        if (i === best[(k + 1) % 4] || i === best[(k + 2) % 4] || i === best[(k + 3) % 4]) continue;
        const cand = [...best];
        cand[k] = i;
        const a = quadPolygonArea(cand.map((idx) => pts[idx]));
        if (a > bestArea + 1e-6) {
          bestArea = a;
          localBestIdx = i;
          improved = true;
        }
      }
      best[k] = localBestIdx;
    }
    if (!improved) break;
  }

  const ordered = orderQuadCorners(best.map((i) => pts[i]));
  if (!isConvexQuad(ordered)) return null;
  return ordered;
}

function minInteriorAngleDeg(q: Quad): number {
  let minDeg = 180;
  for (let i = 0; i < 4; i++) {
    const prev = q[(i + 3) % 4];
    const curr = q[i];
    const next = q[(i + 1) % 4];
    const v1x = prev.x - curr.x, v1y = prev.y - curr.y;
    const v2x = next.x - curr.x, v2y = next.y - curr.y;
    const m1 = Math.hypot(v1x, v1y);
    const m2 = Math.hypot(v2x, v2y);
    if (m1 < 1e-6 || m2 < 1e-6) return 0;
    const cos = clamp((v1x * v2x + v1y * v2y) / (m1 * m2), -1, 1);
    const deg = (Math.acos(cos) * 180) / Math.PI;
    if (deg < minDeg) minDeg = deg;
  }
  return minDeg;
}

function maxInteriorAngleDeg(q: Quad): number {
  let maxDeg = 0;
  for (let i = 0; i < 4; i++) {
    const prev = q[(i + 3) % 4];
    const curr = q[i];
    const next = q[(i + 1) % 4];
    const v1x = prev.x - curr.x, v1y = prev.y - curr.y;
    const v2x = next.x - curr.x, v2y = next.y - curr.y;
    const m1 = Math.hypot(v1x, v1y);
    const m2 = Math.hypot(v2x, v2y);
    if (m1 < 1e-6 || m2 < 1e-6) return 180;
    const cos = clamp((v1x * v2x + v1y * v2y) / (m1 * m2), -1, 1);
    const deg = (Math.acos(cos) * 180) / Math.PI;
    if (deg > maxDeg) maxDeg = deg;
  }
  return maxDeg;
}

/** Measures average Sobel gradient magnitude along the 4 edges of a quad. */
function edgeAlignmentScore(grad: Float32Array, w: number, h: number, q: Quad): number {
  const samplesPerEdge = 36;
  let strong = 0;
  let total = 0;
  for (let e = 0; e < 4; e++) {
    const a = q[e];
    const b = q[(e + 1) % 4];
    for (let s = 1; s < samplesPerEdge; s++) {
      const t = s / samplesPerEdge;
      const cx = (a.x + (b.x - a.x) * t) * (w - 1);
      const cy = (a.y + (b.y - a.y) * t) * (h - 1);
      const ix = Math.round(cx);
      const iy = Math.round(cy);
      let localMax = 0;
      for (let dy = -3; dy <= 3; dy++) {
        const ny = iy + dy;
        if (ny < 0 || ny >= h) continue;
        for (let dx = -3; dx <= 3; dx++) {
          const nx = ix + dx;
          if (nx < 0 || nx >= w) continue;
          const v = grad[ny * w + nx];
          if (v > localMax) localMax = v;
        }
      }
      if (localMax > 38) strong++;
      total++;
    }
  }
  return total > 0 ? strong / total : 0;
}

function computeSobelMagnitude(gray: GrayBuffer): Float32Array {
  const { width: w, height: h, data } = gray;
  const mag = new Float32Array(w * h);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const tl = data[(y - 1) * w + (x - 1)];
      const t = data[(y - 1) * w + x];
      const tr = data[(y - 1) * w + (x + 1)];
      const l = data[y * w + (x - 1)];
      const r = data[y * w + (x + 1)];
      const bl = data[(y + 1) * w + (x - 1)];
      const b = data[(y + 1) * w + x];
      const br = data[(y + 1) * w + (x + 1)];
      const gx = -tl + tr - 2 * l + 2 * r - bl + br;
      const gy = -tl - 2 * t - tr + bl + 2 * b + br;
      mag[y * w + x] = Math.hypot(gx, gy);
    }
  }
  return mag;
}

/** Extracts the largest 4-connected foreground component points from a binary mask. */
function largestComponentBoundary(mask: Uint8Array, w: number, h: number): Point2D[] {
  const visited = new Uint8Array(w * h);
  const stack: number[] = [];
  let bestCount = 0;
  let bestBoundary: Point2D[] = [];

  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const idx = y * w + x;
      if (mask[idx] === 0 || visited[idx]) continue;
      stack.length = 0;
      stack.push(idx);
      visited[idx] = 1;
      let count = 0;
      const boundary: Point2D[] = [];

      while (stack.length > 0) {
        const cur = stack.pop()!;
        count++;
        const cx = cur % w;
        const cy = (cur / w) | 0;
        let isBoundary = cx === 0 || cy === 0 || cx === w - 1 || cy === h - 1;

        const neighbors = [cur - 1, cur + 1, cur - w, cur + w];
        for (const ni of neighbors) {
          if (ni < 0 || ni >= w * h) {
            isBoundary = true;
            continue;
          }
          if (mask[ni] === 0) {
            isBoundary = true;
          } else if (!visited[ni]) {
            visited[ni] = 1;
            stack.push(ni);
          }
        }
        if (isBoundary) {
          boundary.push({ x: cx / (w - 1), y: cy / (h - 1) });
        }
      }

      if (count > bestCount) {
        bestCount = count;
        bestBoundary = boundary;
      }
    }
  }

  return bestBoundary;
}

function validateAndScoreQuad(q: Quad | null, grad: Float32Array, w: number, h: number): { quad: Quad; score: number; area: number } | null {
  if (!q) return null;
  if (!isConvexQuad(q)) return null;
  const area = quadPolygonArea(q);
  if (area < 0.12 || area > 0.96) return null;
  const minA = minInteriorAngleDeg(q);
  const maxA = maxInteriorAngleDeg(q);
  if (minA < 42 || maxA > 138) return null;

  const align = edgeAlignmentScore(grad, w, h, q);
  const angleScore = 1 - Math.abs(90 - minA) / 90 * 0.35;
  const areaScore = Math.min(1, area / 0.65);
  const score = clamp(align * 0.62 + angleScore * 0.18 + areaScore * 0.2, 0, 1);

  return {
    quad: q.map((p) => ({ x: clamp(p.x, 0, 1), y: clamp(p.y, 0, 1) })) as Quad,
    score,
    area,
  };
}

/**
 * Automatically detects the 4 corners of an academic document/notebook page
 * using a hybrid strategy:
 *   (A) Bright-page Otsu segmentation -> largest connected component -> convex hull quad
 *   (B) Sobel gradient contour points -> convex hull quad
 * Falls back safely to a slight-margin full-frame quad when confidence is low.
 */
export function detectDocumentQuad(src: ImageBuffer): EdgeDetectResult {
  const maxSide = 420;
  const scale = Math.min(1, maxSide / Math.max(src.width, src.height));
  const dw = Math.max(32, Math.round(src.width * scale));
  const dh = Math.max(32, Math.round(src.height * scale));
  const small = scale < 1 ? resizeBufferBilinear(src, dw, dh) : src;
  const gray = gaussianBlur5x5(toGrayscale(small));
  const grad = computeSobelMagnitude(gray);

  // Strategy A: Bright paper mask via Otsu threshold
  const thr = otsuThreshold(gray.data);
  const mask = new Uint8Array(dw * dh);
  for (let i = 0; i < mask.length; i++) {
    mask[i] = gray.data[i] >= thr ? 1 : 0;
  }

  let best: { quad: Quad; score: number; area: number; method: 'bright-mask' | 'edge-hull' } | null = null;

  const brightBoundary = largestComponentBoundary(mask, dw, dh);
  if (brightBoundary.length >= 20) {
    const hull = convexHull(brightBoundary);
    const quad = largestQuadInHull(hull);
    const scored = validateAndScoreQuad(quad, grad, dw, dh);
    if (scored) {
      best = { ...scored, method: 'bright-mask' };
    }
  }

  // Strategy B: High-percentile strong Sobel edge hull (works even on similar-brightness wood desks)
  let sumG = 0;
  for (let i = 0; i < grad.length; i++) sumG += grad[i];
  const meanG = sumG / grad.length;
  const edgeThr = Math.max(42, meanG * 2.8);
  const edgePts: Point2D[] = [];
  const step = Math.max(1, Math.floor(Math.min(dw, dh) / 140));
  for (let y = 2; y < dh - 2; y += step) {
    for (let x = 2; x < dw - 2; x += step) {
      if (grad[y * dw + x] >= edgeThr) {
        edgePts.push({ x: x / (dw - 1), y: y / (dh - 1) });
      }
    }
  }
  if (edgePts.length >= 24) {
    const hull = convexHull(edgePts);
    const quad = largestQuadInHull(hull);
    const scored = validateAndScoreQuad(quad, grad, dw, dh);
    if (scored && (!best || scored.score > best.score + 0.03)) {
      best = { ...scored, method: 'edge-hull' };
    }
  }

  if (best && best.score >= 0.34) {
    return {
      quad: best.quad,
      confidence: Number(best.score.toFixed(3)),
      method: best.method,
      areaRatio: Number(best.area.toFixed(3)),
    };
  }

  // Safe fallback: slight margin so user immediately sees draggable corner handles
  const fallback: Quad = [
    { x: 0.03, y: 0.03 },
    { x: 0.97, y: 0.03 },
    { x: 0.97, y: 0.97 },
    { x: 0.03, y: 0.97 },
  ];
  return {
    quad: fallback,
    confidence: best ? Number(best.score.toFixed(3)) : 0,
    method: 'fallback',
    areaRatio: 0.884,
  };
}
