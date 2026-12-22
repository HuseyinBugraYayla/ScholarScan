import type { Quad } from '../types/models.ts';
import type { ImageBuffer, PixelPoint, PixelQuad } from './types.ts';
import { clamp, isIdentityQuad } from './types.ts';

/** 3x3 row-major matrix */
export type Mat3 = [
  number, number, number,
  number, number, number,
  number, number, number,
];

/** Solves an 8x8 linear system Ax = b via Gaussian elimination with partial pivoting. */
function solveLinear8(A: number[][], b: number[]): number[] | null {
  const n = 8;
  const M = A.map((row, i) => [...row, b[i]]);

  for (let col = 0; col < n; col++) {
    let pivotRow = col;
    let pivotAbs = Math.abs(M[col][col]);
    for (let r = col + 1; r < n; r++) {
      const v = Math.abs(M[r][col]);
      if (v > pivotAbs) {
        pivotAbs = v;
        pivotRow = r;
      }
    }
    if (pivotAbs < 1e-12) return null;
    if (pivotRow !== col) {
      const tmp = M[col];
      M[col] = M[pivotRow];
      M[pivotRow] = tmp;
    }
    const diag = M[col][col];
    for (let c = col; c <= n; c++) {
      M[col][c] /= diag;
    }
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const factor = M[r][col];
      if (Math.abs(factor) < 1e-15) continue;
      for (let c = col; c <= n; c++) {
        M[r][c] -= factor * M[col][c];
      }
    }
  }
  return M.map((row) => row[n]);
}

/**
 * Computes projective homography H mapping srcQuad[i] -> dstQuad[i] via DLT.
 * Returns H such that [x', y', w']^T = H * [x, y, 1]^T with H[8] = 1.
 */
export function solveHomography(src: PixelQuad, dst: PixelQuad): Mat3 | null {
  const A: number[][] = [];
  const b: number[] = [];

  for (let i = 0; i < 4; i++) {
    const x = src[i].x;
    const y = src[i].y;
    const u = dst[i].x;
    const v = dst[i].y;
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]);
    b.push(u);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]);
    b.push(v);
  }

  const h = solveLinear8(A, b);
  if (!h) return null;
  return [h[0], h[1], h[2], h[3], h[4], h[5], h[6], h[7], 1];
}

export function applyHomography(H: Mat3, x: number, y: number): PixelPoint {
  const w = H[6] * x + H[7] * y + H[8];
  if (Math.abs(w) < 1e-12) return { x: 0, y: 0 };
  return {
    x: (H[0] * x + H[1] * y + H[2]) / w,
    y: (H[3] * x + H[4] * y + H[5]) / w,
  };
}

/**
 * Estimates the true rectified width and height of a photographed quadrilateral.
 * Uses foreshortening-aware edge metrics (Zhang / Hartley 3D aspect ratio correction
 * when principal point is centered, gracefully falling back to edge average).
 * Preserves proportions of mathematical formulas, circles, and plotted graphs.
 */
export function estimateRectifiedSize(
  quadNorm: Quad,
  srcW: number,
  srcH: number,
  maxDim?: number,
): { width: number; height: number } {
  const p: PixelQuad = [
    { x: quadNorm[0].x * srcW, y: quadNorm[0].y * srcH },
    { x: quadNorm[1].x * srcW, y: quadNorm[1].y * srcH },
    { x: quadNorm[2].x * srcW, y: quadNorm[2].y * srcH },
    { x: quadNorm[3].x * srcW, y: quadNorm[3].y * srcH },
  ];

  const topLen = Math.hypot(p[1].x - p[0].x, p[1].y - p[0].y);
  const botLen = Math.hypot(p[2].x - p[3].x, p[2].y - p[3].y);
  const leftLen = Math.hypot(p[3].x - p[0].x, p[3].y - p[0].y);
  const rightLen = Math.hypot(p[2].x - p[1].x, p[2].y - p[1].y);

  let width = Math.max(topLen, botLen);
  let height = Math.max(leftLen, rightLen);

  // Attempt projective aspect-ratio recovery (Zhang's method for planar rectangle)
  const cx = srcW * 0.5;
  const cy = srcH * 0.5;
  const m1x = p[0].x - cx, m1y = p[0].y - cy;
  const m2x = p[1].x - cx, m2y = p[1].y - cy;
  const m4x = p[3].x - cx, m4y = p[3].y - cy;
  const m3x = p[2].x - cx, m3y = p[2].y - cy;

  const cross = (ax: number, ay: number, az: number, bx: number, by: number, bz: number): [number, number, number] => [
    ay * bz - az * by,
    az * bx - ax * bz,
    ax * by - ay * bx,
  ];
  const dot = (a: [number, number, number], b: [number, number, number]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

  const l1 = cross(m1x, m1y, 1, m4x, m4y, 1);
  const l2 = cross(m2x, m2y, 1, m3x, m3y, 1);
  const l3 = cross(m1x, m1y, 1, m2x, m2y, 1);
  const l4 = cross(m4x, m4y, 1, m3x, m3y, 1);

  const n12 = cross(l1[0], l1[1], l1[2], l2[0], l2[1], l2[2]);
  const n34 = cross(l3[0], l3[1], l3[2], l4[0], l4[1], l4[2]);

  if (Math.abs(n12[2]) > 1e-6 && Math.abs(n34[2]) > 1e-6) {
    // Only apply when the image exhibits meaningful perspective convergence
    const k2 = dot(cross(m1x, m1y, 1, m4x, m4y, 1), [m3x, m3y, 1]) / (dot(cross(m2x, m2y, 1, m4x, m4y, 1), [m3x, m3y, 1]) || 1e-12);
    const k3 = dot(cross(m1x, m1y, 1, m4x, m4y, 1), [m2x, m2y, 1]) / (dot(cross(m3x, m3y, 1, m4x, m4y, 1), [m2x, m2y, 1]) || 1e-12);
    const n2: [number, number, number] = [k2 * m2x - m1x, k2 * m2y - m1y, k2 - 1];
    const n3: [number, number, number] = [k3 * m3x - m1x, k3 * m3y - m1y, k3 - 1];

    if (Math.abs(n2[2]) > 0.05 && Math.abs(n3[2]) > 0.05 && Math.abs(n2[2] * n3[2]) > 1e-4) {
      const f2 = -((n2[0] * n3[0] + n2[1] * n3[1]) / (n2[2] * n3[2]));
      if (Number.isFinite(f2) && f2 > (srcW * 0.25) ** 2 && f2 < (srcW * 6) ** 2) {
        const wSq = n2[0] ** 2 + n2[1] ** 2 + f2 * n2[2] ** 2;
        const hSq = n3[0] ** 2 + n3[1] ** 2 + f2 * n3[2] ** 2;
        if (wSq > 0 && hSq > 0) {
          const recoveredRatio = Math.sqrt(wSq / hSq);
          const naiveRatio = width / Math.max(height, 1);
          // Guard against degenerate extreme ratios
          if (recoveredRatio > 0.25 && recoveredRatio < 4.0 && Math.abs(recoveredRatio - naiveRatio) / naiveRatio < 0.75) {
            const area = Math.max(1, width * height);
            height = Math.sqrt(area / recoveredRatio);
            width = height * recoveredRatio;
          }
        }
      }
    }
  }

  width = Math.max(16, Math.round(width));
  height = Math.max(16, Math.round(height));

  if (maxDim && (width > maxDim || height > maxDim)) {
    const scale = maxDim / Math.max(width, height);
    width = Math.max(16, Math.round(width * scale));
    height = Math.max(16, Math.round(height * scale));
  }

  return { width, height };
}

/**
 * Performs inverse perspective warp (bilinear sampling) from src using normalized quad.
 * Preserves sharp lines and thin graph strokes without holes or aliasing artifacts.
 */
export function warpPerspective(
  src: ImageBuffer,
  quadNorm: Quad,
  dstW?: number,
  dstH?: number,
): ImageBuffer {
  if (isIdentityQuad(quadNorm) && (!dstW || dstW === src.width) && (!dstH || dstH === src.height)) {
    return {
      width: src.width,
      height: src.height,
      data: new Uint8ClampedArray(src.data),
    };
  }

  const estimated = estimateRectifiedSize(quadNorm, src.width, src.height);
  const w = Math.max(16, Math.round(dstW ?? estimated.width));
  const h = Math.max(16, Math.round(dstH ?? estimated.height));

  const srcQuad: PixelQuad = [
    { x: quadNorm[0].x * (src.width - 1), y: quadNorm[0].y * (src.height - 1) },
    { x: quadNorm[1].x * (src.width - 1), y: quadNorm[1].y * (src.height - 1) },
    { x: quadNorm[2].x * (src.width - 1), y: quadNorm[2].y * (src.height - 1) },
    { x: quadNorm[3].x * (src.width - 1), y: quadNorm[3].y * (src.height - 1) },
  ];
  const dstQuad: PixelQuad = [
    { x: 0, y: 0 },
    { x: w - 1, y: 0 },
    { x: w - 1, y: h - 1 },
    { x: 0, y: h - 1 },
  ];

  // Map destination pixel -> source pixel
  const Hinv = solveHomography(dstQuad, srcQuad);
  if (!Hinv) {
    return {
      width: src.width,
      height: src.height,
      data: new Uint8ClampedArray(src.data),
    };
  }

  const out = new Uint8ClampedArray(w * h * 4);
  const sd = src.data;
  const sw = src.width;
  const sh = src.height;
  const maxX = sw - 1;
  const maxY = sh - 1;

  const h0 = Hinv[0], h1 = Hinv[1], h2 = Hinv[2];
  const h3 = Hinv[3], h4 = Hinv[4], h5 = Hinv[5];
  const h6 = Hinv[6], h7 = Hinv[7], h8 = Hinv[8];

  for (let y = 0; y < h; y++) {
    const rowX = h1 * y + h2;
    const rowY = h4 * y + h5;
    const rowW = h7 * y + h8;
    const dstRow = y * w * 4;

    for (let x = 0; x < w; x++) {
      const denom = h6 * x + rowW;
      const sx = clamp((h0 * x + rowX) / denom, 0, maxX);
      const sy = clamp((h3 * x + rowY) / denom, 0, maxY);

      const x0 = sx | 0;
      const y0 = sy | 0;
      const x1 = x0 < maxX ? x0 + 1 : maxX;
      const y1 = y0 < maxY ? y0 + 1 : maxY;
      const fx = sx - x0;
      const fy = sy - y0;
      const ix = 1 - fx;
      const iy = 1 - fy;

      const w00 = ix * iy;
      const w10 = fx * iy;
      const w01 = ix * fy;
      const w11 = fx * fy;

      const i00 = (y0 * sw + x0) * 4;
      const i10 = (y0 * sw + x1) * 4;
      const i01 = (y1 * sw + x0) * 4;
      const i11 = (y1 * sw + x1) * 4;

      const o = dstRow + x * 4;
      out[o] = sd[i00] * w00 + sd[i10] * w10 + sd[i01] * w01 + sd[i11] * w11;
      out[o + 1] = sd[i00 + 1] * w00 + sd[i10 + 1] * w10 + sd[i01 + 1] * w01 + sd[i11 + 1] * w11;
      out[o + 2] = sd[i00 + 2] * w00 + sd[i10 + 2] * w10 + sd[i01 + 2] * w01 + sd[i11 + 2] * w11;
      out[o + 3] = 255;
    }
  }

  return { width: w, height: h, data: out };
}

/** Rotates an RGBA image buffer by 0, 90, 180, or 270 degrees clockwise. */
export function rotateBuffer(src: ImageBuffer, rotation: 0 | 90 | 180 | 270): ImageBuffer {
  if (rotation === 0) {
    return {
      width: src.width,
      height: src.height,
      data: new Uint8ClampedArray(src.data),
    };
  }
  const sw = src.width;
  const sh = src.height;
  const sd = src.data;

  if (rotation === 180) {
    const out = new Uint8ClampedArray(sw * sh * 4);
    for (let y = 0; y < sh; y++) {
      const dy = sh - 1 - y;
      for (let x = 0; x < sw; x++) {
        const dx = sw - 1 - x;
        const si = (y * sw + x) * 4;
        const di = (dy * sw + dx) * 4;
        out[di] = sd[si];
        out[di + 1] = sd[si + 1];
        out[di + 2] = sd[si + 2];
        out[di + 3] = sd[si + 3];
      }
    }
    return { width: sw, height: sh, data: out };
  }

  const dw = sh;
  const dh = sw;
  const out = new Uint8ClampedArray(dw * dh * 4);
  for (let y = 0; y < sh; y++) {
    for (let x = 0; x < sw; x++) {
      const si = (y * sw + x) * 4;
      const dx = rotation === 90 ? sh - 1 - y : y;
      const dy = rotation === 90 ? x : sw - 1 - x;
      const di = (dy * dw + dx) * 4;
      out[di] = sd[si];
      out[di + 1] = sd[si + 1];
      out[di + 2] = sd[si + 2];
      out[di + 3] = sd[si + 3];
    }
  }
  return { width: dw, height: dh, data: out };
}
