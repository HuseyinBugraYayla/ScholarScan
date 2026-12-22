import type { Point2D, Quad } from '../types/models.ts';

/**
 * Pure TypeScript RGBA image buffer so CV algorithms run identically
 * in iOS Safari, Windows browsers, and Node/Vitest without native addons.
 */
export interface ImageBuffer {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

export interface GrayBuffer {
  width: number;
  height: number;
  data: Uint8Array;
}

export interface EdgeDetectResult {
  quad: Quad;
  /** 0..1 heuristic confidence score */
  confidence: number;
  /** Detection method that won */
  method: 'bright-mask' | 'edge-hull' | 'fallback';
  /** Area fraction of image covered by quad */
  areaRatio: number;
}

export interface GutterSplitResult {
  detected: boolean;
  /** Normalized x at top (y=0) */
  topX: number;
  /** Normalized x at bottom (y=1) */
  bottomX: number;
  /** 0..1 confidence score */
  confidence: number;
  leftQuad: Quad;
  rightQuad: Quad;
}

export interface CurvatureEstimate {
  topBow: number;
  bottomBow: number;
  spineSide: 'none' | 'left' | 'right' | 'both';
  confidence: number;
}

export interface PixelPoint {
  x: number;
  y: number;
}

export type PixelQuad = [PixelPoint, PixelPoint, PixelPoint, PixelPoint];

export function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

export function cloneBuffer(src: ImageBuffer): ImageBuffer {
  return {
    width: src.width,
    height: src.height,
    data: new Uint8ClampedArray(src.data),
  };
}

export function toGrayscale(img: ImageBuffer): GrayBuffer {
  const n = img.width * img.height;
  const out = new Uint8Array(n);
  const d = img.data;
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    // Rec. 601 luminance using integer math for speed
    out[i] = (d[p] * 77 + d[p + 1] * 150 + d[p + 2] * 29) >> 8;
  }
  return { width: img.width, height: img.height, data: out };
}

export function resizeBufferBilinear(src: ImageBuffer, dstW: number, dstH: number): ImageBuffer {
  const w = Math.max(1, Math.round(dstW));
  const h = Math.max(1, Math.round(dstH));
  const out = new Uint8ClampedArray(w * h * 4);
  const sd = src.data;
  const sw = src.width;
  const sh = src.height;
  const sxScale = sw > 1 && w > 1 ? (sw - 1) / (w - 1) : 0;
  const syScale = sh > 1 && h > 1 ? (sh - 1) / (h - 1) : 0;

  for (let y = 0; y < h; y++) {
    const sy = y * syScale;
    const y0 = Math.floor(sy);
    const y1 = Math.min(sh - 1, y0 + 1);
    const fy = sy - y0;
    const iy0 = 1 - fy;

    for (let x = 0; x < w; x++) {
      const sx = x * sxScale;
      const x0 = Math.floor(sx);
      const x1 = Math.min(sw - 1, x0 + 1);
      const fx = sx - x0;
      const ix0 = 1 - fx;

      const i00 = (y0 * sw + x0) * 4;
      const i10 = (y0 * sw + x1) * 4;
      const i01 = (y1 * sw + x0) * 4;
      const i11 = (y1 * sw + x1) * 4;

      const w00 = ix0 * iy0;
      const w10 = fx * iy0;
      const w01 = ix0 * fy;
      const w11 = fx * fy;

      const o = (y * w + x) * 4;
      out[o] = sd[i00] * w00 + sd[i10] * w10 + sd[i01] * w01 + sd[i11] * w11;
      out[o + 1] = sd[i00 + 1] * w00 + sd[i10 + 1] * w10 + sd[i01 + 1] * w01 + sd[i11 + 1] * w11;
      out[o + 2] = sd[i00 + 2] * w00 + sd[i10 + 2] * w10 + sd[i01 + 2] * w01 + sd[i11 + 2] * w11;
      out[o + 3] = 255;
    }
  }
  return { width: w, height: h, data: out };
}

export function resizeGrayBilinear(src: GrayBuffer, dstW: number, dstH: number): GrayBuffer {
  const w = Math.max(1, Math.round(dstW));
  const h = Math.max(1, Math.round(dstH));
  const out = new Uint8Array(w * h);
  const sd = src.data;
  const sw = src.width;
  const sh = src.height;
  const sxScale = sw > 1 && w > 1 ? (sw - 1) / (w - 1) : 0;
  const syScale = sh > 1 && h > 1 ? (sh - 1) / (h - 1) : 0;

  for (let y = 0; y < h; y++) {
    const sy = y * syScale;
    const y0 = Math.floor(sy);
    const y1 = Math.min(sh - 1, y0 + 1);
    const fy = sy - y0;
    const iy0 = 1 - fy;

    for (let x = 0; x < w; x++) {
      const sx = x * sxScale;
      const x0 = Math.floor(sx);
      const x1 = Math.min(sw - 1, x0 + 1);
      const fx = sx - x0;
      const ix0 = 1 - fx;

      const v =
        sd[y0 * sw + x0] * ix0 * iy0 +
        sd[y0 * sw + x1] * fx * iy0 +
        sd[y1 * sw + x0] * ix0 * fy +
        sd[y1 * sw + x1] * fx * fy;
      out[y * w + x] = v;
    }
  }
  return { width: w, height: h, data: out };
}

export function orderQuadCorners(pts: Point2D[]): Quad {
  // Sort using centroid-free sum/diff heuristics, then refine via polar angle check
  const bySum = [...pts].sort((a, b) => a.x + a.y - (b.x + b.y));
  const tl = bySum[0];
  const br = bySum[3];
  const rest = [bySum[1], bySum[2]].sort((a, b) => a.x - a.y - (b.x - b.y));
  const bl = rest[0];
  const tr = rest[1];
  return [tl, tr, br, bl];
}

export function quadPolygonArea(q: readonly Point2D[]): number {
  let sum = 0;
  for (let i = 0; i < 4; i++) {
    const a = q[i];
    const b = q[(i + 1) % 4];
    sum += a.x * b.y - b.x * a.y;
  }
  return Math.abs(sum) * 0.5;
}

export function isConvexQuad(q: readonly Point2D[]): boolean {
  let sign = 0;
  for (let i = 0; i < 4; i++) {
    const a = q[i];
    const b = q[(i + 1) % 4];
    const c = q[(i + 2) % 4];
    const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
    if (Math.abs(cross) < 1e-9) return false;
    const s = cross > 0 ? 1 : -1;
    if (sign === 0) sign = s;
    else if (sign !== s) return false;
  }
  return true;
}

export function isIdentityQuad(q: Quad, eps = 0.002): boolean {
  return (
    Math.abs(q[0].x) < eps &&
    Math.abs(q[0].y) < eps &&
    Math.abs(q[1].x - 1) < eps &&
    Math.abs(q[1].y) < eps &&
    Math.abs(q[2].x - 1) < eps &&
    Math.abs(q[2].y - 1) < eps &&
    Math.abs(q[3].x) < eps &&
    Math.abs(q[3].y - 1) < eps
  );
}
