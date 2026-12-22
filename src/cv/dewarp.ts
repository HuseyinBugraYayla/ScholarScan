import type { CurveConfig, Quad } from '../types/models.ts';
import type { CurvatureEstimate, ImageBuffer } from './types.ts';
import { clamp, resizeBufferBilinear, toGrayscale } from './types.ts';

/**
 * Evaluates a quadratic Bézier curve between P0 and P2 with perpendicular bow offset
 * (positive bow bends downward in image coordinates).
 */
function quadEdgePoint(
  p0x: number,
  p0y: number,
  p2x: number,
  p2y: number,
  bowPx: number,
  u: number,
): { x: number; y: number } {
  const mx = (p0x + p2x) * 0.5;
  const my = (p0y + p2y) * 0.5 + bowPx * 2; // At u=0.5, quadratic Bézier peaks at bowPx
  const inv = 1 - u;
  return {
    x: inv * inv * p0x + 2 * inv * u * mx + u * u * p2x,
    y: inv * inv * p0y + 2 * inv * u * my + u * u * p2y,
  };
}

/**
 * Horizontal arc-length unfolding near the notebook spine.
 * Pages curl steeply into the binding, compressing characters horizontally near the spine.
 */
function unfoldSpineU(u: number, stretch: number, side: CurveConfig['spineSide']): number {
  if (stretch <= 0.001 || side === 'none') return u;
  const s = clamp(stretch, 0, 1) * 0.42;
  if (side === 'left') {
    return Math.pow(u, 1 + s);
  }
  if (side === 'right') {
    return 1 - Math.pow(1 - u, 1 + s);
  }
  const t = u * 2 - 1;
  const sign = t < 0 ? -1 : 1;
  const stretched = sign * Math.pow(Math.abs(t), 1 - s * 0.55);
  return (stretched + 1) * 0.5;
}

/**
 * True parametric curved-mesh dewarping (Coons-style ruled surface between quadratic
 * top and bottom page boundary curves + horizontal spine arc-length unfolding).
 */
export function dewarpCurvedPage(
  src: ImageBuffer,
  quadNorm: Quad,
  curve: CurveConfig,
  dstW: number,
  dstH: number,
): ImageBuffer {
  const w = Math.max(16, Math.round(dstW));
  const h = Math.max(16, Math.round(dstH));
  const sw = src.width;
  const sh = src.height;
  const sd = src.data;
  const maxX = sw - 1;
  const maxY = sh - 1;

  const tlx = quadNorm[0].x * maxX, tly = quadNorm[0].y * maxY;
  const trx = quadNorm[1].x * maxX, try_ = quadNorm[1].y * maxY;
  const brx = quadNorm[2].x * maxX, bry = quadNorm[2].y * maxY;
  const blx = quadNorm[3].x * maxX, bly = quadNorm[3].y * maxY;

  const avgH = (Math.hypot(blx - tlx, bly - tly) + Math.hypot(brx - trx, bry - try_)) * 0.5;
  const topBowPx = clamp(curve.topBow, -0.22, 0.22) * avgH;
  const botBowPx = clamp(curve.bottomBow, -0.22, 0.22) * avgH;

  const topX = new Float32Array(w);
  const topY = new Float32Array(w);
  const botX = new Float32Array(w);
  const botY = new Float32Array(w);

  for (let x = 0; x < w; x++) {
    const rawU = w > 1 ? x / (w - 1) : 0;
    const u = unfoldSpineU(rawU, curve.spineStretch, curve.spineSide);
    const tp = quadEdgePoint(tlx, tly, trx, try_, topBowPx, u);
    const bp = quadEdgePoint(blx, bly, brx, bry, botBowPx, u);
    topX[x] = tp.x;
    topY[x] = tp.y;
    botX[x] = bp.x;
    botY[x] = bp.y;
  }

  const out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    const v = h > 1 ? y / (h - 1) : 0;
    const iv = 1 - v;
    const rowOff = y * w * 4;

    for (let x = 0; x < w; x++) {
      const sx = clamp(topX[x] * iv + botX[x] * v, 0, maxX);
      const sy = clamp(topY[x] * iv + botY[x] * v, 0, maxY);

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

      const o = rowOff + x * 4;
      out[o] = sd[i00] * w00 + sd[i10] * w10 + sd[i01] * w01 + sd[i11] * w11;
      out[o + 1] = sd[i00 + 1] * w00 + sd[i10 + 1] * w10 + sd[i01 + 1] * w01 + sd[i11 + 1] * w11;
      out[o + 2] = sd[i00 + 2] * w00 + sd[i10 + 2] * w10 + sd[i01 + 2] * w01 + sd[i11 + 2] * w11;
      out[o + 3] = 255;
    }
  }

  return { width: w, height: h, data: out };
}

/**
 * vFlat-style spine shadow compensation.
 * Gently balances the smooth 3D darkening along a curved book binding edge
 * using upper-percentile horizontal column brightness while keeping ink crisp.
 */
export function compensateSpineShadow(
  src: ImageBuffer,
  spineSide: CurveConfig['spineSide'],
  strength = 0.85,
): ImageBuffer {
  if (spineSide === 'none' || strength <= 0.01) {
    return { width: src.width, height: src.height, data: new Uint8ClampedArray(src.data) };
  }
  const w = src.width;
  const h = src.height;
  const sd = src.data;

  // Compute 85th-percentile luminance per column (represents paper brightness, ignores ink)
  const colBright = new Float32Array(w);
  const sampleStep = Math.max(1, Math.floor(h / 96));
  const vals: number[] = [];

  for (let x = 0; x < w; x++) {
    vals.length = 0;
    for (let y = 0; y < h; y += sampleStep) {
      const p = (y * w + x) * 4;
      vals.push(sd[p] * 0.299 + sd[p + 1] * 0.587 + sd[p + 2] * 0.114);
    }
    vals.sort((a, b) => a - b);
    colBright[x] = vals[Math.min(vals.length - 1, Math.floor(vals.length * 0.85))] || 240;
  }

  // Smooth column brightness profile to avoid vertical banding
  const rad = Math.max(4, Math.round(w / 45));
  const smooth = new Float32Array(w);
  for (let x = 0; x < w; x++) {
    let s = 0, c = 0;
    for (let k = Math.max(0, x - rad); k <= Math.min(w - 1, x + rad); k++) {
      s += colBright[k];
      c++;
    }
    smooth[x] = s / c;
  }

  // Reference bright flat-paper level from the clean middle third
  let refSum = 0, refCnt = 0;
  for (let x = Math.floor(w * 0.35); x < Math.ceil(w * 0.65); x++) {
    refSum += smooth[x];
    refCnt++;
  }
  const refPaper = Math.max(160, refCnt > 0 ? refSum / refCnt : 235);

  const out = new Uint8ClampedArray(sd);
  const gain = new Float32Array(w);
  for (let x = 0; x < w; x++) {
    const u = x / Math.max(1, w - 1);
    let sideWeight = 0;
    if (spineSide === 'left') sideWeight = clamp(1 - u / 0.38, 0, 1);
    else if (spineSide === 'right') sideWeight = clamp((u - 0.62) / 0.38, 0, 1);
    else sideWeight = Math.max(clamp(1 - u / 0.3, 0, 1), clamp((u - 0.7) / 0.3, 0, 1));

    const ratio = clamp(refPaper / Math.max(60, smooth[x]), 1.0, 2.6);
    gain[x] = 1 + (ratio - 1) * sideWeight * clamp(strength, 0, 1);
  }

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const g = gain[x];
      const p = (y * w + x) * 4;
      if (g > 1.005) {
        out[p] = clamp(sd[p] * g, 0, 255);
        out[p + 1] = clamp(sd[p + 1] * g, 0, 255);
        out[p + 2] = clamp(sd[p + 2] * g, 0, 255);
      }
    }
  }

  return { width: w, height: h, data: out };
}

/**
 * vFlat-style automatic curvature estimator combining:
 *   1. Top/bottom text-line envelope tracking across 14 vertical slices
 *   2. Adjacent-slice horizontal projection cross-correlation (robust even with sparse titles)
 *   3. Spine-side illumination gradient detection for binding shadow & stretch estimation
 */
export function estimatePageCurvature(src: ImageBuffer): CurvatureEstimate {
  const maxSide = 320;
  const scale = Math.min(1, maxSide / Math.max(src.width, src.height));
  const dw = Math.max(48, Math.round(src.width * scale));
  const dh = Math.max(48, Math.round(src.height * scale));
  const small = scale < 1 ? resizeBufferBilinear(src, dw, dh) : src;
  const gray = toGrayscale(small);
  const d = gray.data;

  const numSlices = 14;
  const startX = Math.floor(dw * 0.06);
  const sliceW = Math.max(4, Math.floor((dw * 0.88) / numSlices));

  // Build envelope points (top & bottom ink boundaries) and projection profiles
  const topY: number[] = [];
  const botY: number[] = [];
  const profiles: Float32Array[] = [];

  for (let s = 0; s < numSlices; s++) {
    const x0 = startX + s * sliceW;
    const x1 = Math.min(dw, x0 + sliceW);
    let firstInk = -1;
    let lastInk = -1;
    const prof = new Float32Array(dh);

    for (let y = 0; y < dh; y++) {
      let dark = 0;
      for (let x = x0; x < x1; x++) {
        const lum = d[y * dw + x];
        prof[y] += Math.max(0, 220 - lum);
        if (lum < 175) dark++;
      }
      if (firstInk < 0 && y >= Math.floor(dh * 0.05) && y <= Math.floor(dh * 0.48) && dark >= Math.max(2, sliceW * 0.08)) {
        firstInk = y / dh;
      }
      if (y >= Math.floor(dh * 0.52) && y <= Math.floor(dh * 0.95) && dark >= Math.max(2, sliceW * 0.08)) {
        lastInk = y / dh;
      }
    }

    profiles.push(prof);
    if (firstInk >= 0) topY.push(firstInk);
    if (lastInk >= 0) botY.push(lastInk);
  }

  // Method 1: Envelope bow estimate
  const envelopeBow = (ys: number[]): number => {
    if (ys.length < 6) return 0;
    const left = (ys[0] + ys[1]) * 0.5;
    const right = (ys[ys.length - 1] + ys[ys.length - 2]) * 0.5;
    const midIdx = Math.floor(ys.length / 2);
    const mid = (ys[midIdx - 1] + ys[midIdx] + ys[Math.min(ys.length - 1, midIdx + 1)]) / 3;
    return clamp(mid - (left + right) * 0.5, -0.15, 0.15);
  };

  // Method 2: Cross-correlation vertical drift curve across slices
  const cumY = new Float32Array(numSlices);
  const maxLag = Math.max(4, Math.min(12, Math.round(dh * 0.045)));
  for (let s = 1; s < numSlices; s++) {
    const a = profiles[s - 1];
    const b = profiles[s];
    let bestLag = 0;
    let bestScore = -1;
    for (let lag = -maxLag; lag <= maxLag; lag++) {
      let score = 0;
      const y0 = Math.max(0, -lag);
      const y1 = Math.min(dh, dh - lag);
      for (let y = y0; y < y1; y++) {
        score += a[y] * b[y + lag];
      }
      if (score > bestScore) {
        bestScore = score;
        bestLag = lag;
      }
    }
    cumY[s] = cumY[s - 1] + (bestScore > 100 ? bestLag : 0);
  }
  const corrLeft = (cumY[0] + cumY[1]) * 0.5;
  const corrRight = (cumY[numSlices - 1] + cumY[numSlices - 2]) * 0.5;
  const corrMid = cumY[Math.floor(numSlices / 2)];
  const corrBow = clamp((corrMid - (corrLeft + corrRight) * 0.5) / dh, -0.15, 0.15);

  const envTop = envelopeBow(topY);
  const envBot = envelopeBow(botY);
  const useEnvTop = topY.length >= 6;
  const useEnvBot = botY.length >= 6;

  const topBow = Number((useEnvTop ? envTop * 0.78 + corrBow * 0.22 : corrBow).toFixed(3));
  const bottomBow = Number((useEnvBot ? envBot * 0.78 + corrBow * 0.22 : corrBow).toFixed(3));
  const mag = Math.max(Math.abs(topBow), Math.abs(bottomBow));

  // Decide likely spine side from border illumination drop
  let leftSum = 0, rightSum = 0;
  const band = Math.max(4, Math.floor(dw * 0.14));
  for (let y = 0; y < dh; y++) {
    for (let x = 0; x < band; x++) leftSum += d[y * dw + x];
    for (let x = dw - band; x < dw; x++) rightSum += d[y * dw + x];
  }
  const diff = (rightSum - leftSum) / (dh * band);
  let spineSide: CurvatureEstimate['spineSide'] = 'none';
  if (mag > 0.015 || Math.abs(diff) > 16) {
    if (diff > 10) spineSide = 'left';
    else if (diff < -10) spineSide = 'right';
    else if (mag > 0.02) spineSide = 'both';
  }

  return {
    topBow,
    bottomBow,
    spineSide,
    confidence: Number(
      clamp(((topY.length + botY.length) / (numSlices * 2)) * (mag > 0.015 ? 0.9 : 0.45), 0, 1).toFixed(2),
    ),
  };
}
