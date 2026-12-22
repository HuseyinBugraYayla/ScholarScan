import type { EnhanceParams, FilterMode } from '../types/models.ts';
import type { GrayBuffer, ImageBuffer } from './types.ts';
import { clamp, resizeGrayBilinear, toGrayscale } from './types.ts';

/**
 * Computes a smooth local paper illumination map L(x,y) on a coarse grid (~1/8 scale).
 * Uses morphological dilation (local max — removes dark ink strokes from background estimate)
 * followed by separable box/Gaussian smoothing so cast shadows and lamp gradients cancel out
 * while fine graphite pencil lines retain full local contrast.
 */
function estimateIlluminationMap(gray: GrayBuffer): GrayBuffer {
  const sw = Math.max(16, Math.round(gray.width / 8));
  const sh = Math.max(16, Math.round(gray.height / 8));
  const small = resizeGrayBilinear(gray, sw, sh);

  // Morphological max filter (radius 2 on coarse grid ~= 16px in full image)
  const rad = 2;
  const dilated = new Uint8Array(sw * sh);
  const sData = small.data;
  for (let y = 0; y < sh; y++) {
    const y0 = Math.max(0, y - rad);
    const y1 = Math.min(sh - 1, y + rad);
    for (let x = 0; x < sw; x++) {
      const x0 = Math.max(0, x - rad);
      const x1 = Math.min(sw - 1, x + rad);
      let maxV = 0;
      for (let ny = y0; ny <= y1; ny++) {
        const row = ny * sw;
        for (let nx = x0; nx <= x1; nx++) {
          const v = sData[row + nx];
          if (v > maxV) maxV = v;
        }
      }
      dilated[y * sw + x] = maxV;
    }
  }

  // Two-pass separable box blur to get a smooth lighting surface without ringing
  const tmp = new Float32Array(sw * sh);
  const out = new Uint8Array(sw * sh);
  const bRad = 3;
  for (let y = 0; y < sh; y++) {
    const row = y * sw;
    for (let x = 0; x < sw; x++) {
      const x0 = Math.max(0, x - bRad);
      const x1 = Math.min(sw - 1, x + bRad);
      let sum = 0;
      for (let nx = x0; nx <= x1; nx++) sum += dilated[row + nx];
      tmp[row + x] = sum / (x1 - x0 + 1);
    }
  }
  for (let y = 0; y < sh; y++) {
    const y0 = Math.max(0, y - bRad);
    const y1 = Math.min(sh - 1, y + bRad);
    for (let x = 0; x < sw; x++) {
      let sum = 0;
      for (let ny = y0; ny <= y1; ny++) sum += tmp[ny * sw + x];
      out[y * sw + x] = Math.max(24, Math.round(sum / (y1 - y0 + 1)));
    }
  }

  return resizeGrayBilinear({ width: sw, height: sh, data: out }, gray.width, gray.height);
}

/**
 * Applies gentle unsharp masking on grayscale or luminance values so fine
 * subscripts, minus signs, and thin plot grid lines remain crisp.
 */
function applyUnsharpMask(data: Uint8ClampedArray, width: number, height: number, amount: number): void {
  if (amount <= 0.01) return;
  const copy = new Uint8ClampedArray(data);
  const a = amount;
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = (y * width + x) * 4;
      for (let c = 0; c < 3; c++) {
        const center = copy[i + c];
        const blur =
          (copy[i - 4 + c] +
            copy[i + 4 + c] +
            copy[i - width * 4 + c] +
            copy[i + width * 4 + c] +
            center * 4) *
          0.125;
        data[i + c] = clamp(center + (center - blur) * a, 0, 255);
      }
    }
  }
}

/**
 * Computes a soft-knee paper background white point from normalized pixel histogram
 * so paper turns crisp white while faint pencil strokes stay clearly visible.
 */
function percentile(values: Uint8Array, p: number): number {
  const hist = new Uint32Array(256);
  for (let i = 0; i < values.length; i++) hist[values[i]]++;
  const target = values.length * p;
  let acc = 0;
  for (let i = 0; i < 256; i++) {
    acc += hist[i];
    if (acc >= target) return i;
  }
  return 255;
}

/**
 * Main academic document enhancement engine.
 * Designed specifically for university notebooks with faint pencil lines,
 * subscripts (x_i), minus signs (-), colored pen diagrams, and lamp shadows.
 */
export function enhanceDocumentImage(
  src: ImageBuffer,
  filter: FilterMode,
  params: EnhanceParams,
): ImageBuffer {
  const w = src.width;
  const h = src.height;
  const n = w * h;
  const out = new Uint8ClampedArray(src.data);

  if (filter === 'original') {
    return { width: w, height: h, data: out };
  }

  const shadowAlpha = clamp(params.shadowRemoval / 100, 0, 1);
  const brightnessShift = clamp(params.brightness, -50, 50) * 1.4;
  const contrastGain = 1 + clamp(params.contrast, -50, 50) / 80;
  const gray = toGrayscale(src);
  const illum = shadowAlpha > 0.01 ? estimateIlluminationMap(gray) : null;

  // Build normalized luminance buffer for accurate tone mapping
  const normLuma = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const g = gray.data[i];
    let v = g;
    if (illum) {
      const L = Math.max(24, illum.data[i]);
      const divided = clamp((g / L) * 246, 0, 255);
      v = g * (1 - shadowAlpha) + divided * shadowAlpha;
    }
    normLuma[i] = clamp(Math.round(v), 0, 255);
  }

  const paperWhite = Math.max(195, percentile(normLuma, 0.88));
  const inkBlack = params.pencilProtection
    ? Math.min(80, percentile(normLuma, 0.02))
    : Math.min(120, percentile(normLuma, 0.05));

  if (filter === 'color') {
    for (let i = 0, p = 0; i < n; i++, p += 4) {
      const r0 = out[p];
      const g0 = out[p + 1];
      const b0 = out[p + 2];

      let ratio = 1;
      if (illum) {
        const L = Math.max(24, illum.data[i]);
        const targetRatio = Math.min(3.5, 246 / L);
        ratio = 1 + (targetRatio - 1) * shadowAlpha;
      }

      // Preserve hue and saturation for colored pens/plots while lifting shadows
      let r = clamp(r0 * ratio, 0, 255);
      let g = clamp(g0 * ratio, 0, 255);
      let b = clamp(b0 * ratio, 0, 255);

      // Gentle highlight roll-off toward clean white paper
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      const sat = Math.max(r, g, b) - Math.min(r, g, b);
      if (lum > paperWhite - 14 && sat < 26) {
        const t = clamp((lum - (paperWhite - 14)) / 24, 0, 1);
        r = r + (255 - r) * t * 0.85;
        g = g + (255 - g) * t * 0.85;
        b = b + (255 - b) * t * 0.85;
      }

      // Apply contrast and brightness around mid-paper anchor
      const anchor = 185;
      r = clamp((r - anchor) * contrastGain + anchor + brightnessShift, 0, 255);
      g = clamp((g - anchor) * contrastGain + anchor + brightnessShift, 0, 255);
      b = clamp((b - anchor) * contrastGain + anchor + brightnessShift, 0, 255);

      out[p] = r;
      out[p + 1] = g;
      out[p + 2] = b;
      out[p + 3] = 255;
    }
    if (params.sharpness > 0) {
      applyUnsharpMask(out, w, h, (params.sharpness / 100) * 0.55);
    }
    return { width: w, height: h, data: out };
  }

  if (filter === 'grayscale') {
    const whiteCeiling = Math.max(205, paperWhite - 6);
    const blackFloor = params.pencilProtection ? inkBlack * 0.65 : inkBlack;
    const span = Math.max(40, whiteCeiling - blackFloor);
    for (let i = 0, p = 0; i < n; i++, p += 4) {
      let v = (normLuma[i] - blackFloor) / span;
      v = clamp(v, 0, 1);
      // Pencil protection lifts mid-light gray strokes slightly darker so they never wash out
      if (params.pencilProtection && v < 0.90) {
        v = Math.pow(v, 1.18);
      }
      let px = v * 255;
      px = clamp((px - 190) * contrastGain + 190 + brightnessShift, 0, 255);
      out[p] = px;
      out[p + 1] = px;
      out[p + 2] = px;
      out[p + 3] = 255;
    }
    if (params.sharpness > 0) {
      applyUnsharpMask(out, w, h, (params.sharpness / 100) * 0.6);
    }
    return { width: w, height: h, data: out };
  }

  // Academic B&W ('bw'): Non-destructive soft-knee binarization with pencil protection.
  // Unlike harsh 1-bit Otsu which destroys faint subscripts, minus signs, and gridlines,
  // this pushes clean paper to pure white (255) while preserving and deepening faint graphite.
  const whiteClip = params.pencilProtection ? Math.max(222, paperWhite - 6) : Math.max(200, paperWhite - 16);
  const darkAnchor = params.pencilProtection ? 115 : 155;
  const kneeWidth = params.pencilProtection ? 42 : 20;

  // Compute local mean (tiny radius 4) via fast integral image for faint-stroke boost
  const stride = w + 1;
  const integral = new Float64Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) {
    let rowSum = 0;
    const prevRow = y * stride;
    const curRow = (y + 1) * stride;
    const srcRow = y * w;
    for (let x = 0; x < w; x++) {
      rowSum += normLuma[srcRow + x];
      integral[curRow + x + 1] = integral[prevRow + x + 1] + rowSum;
    }
  }
  const winR = Math.max(5, Math.min(18, Math.round(Math.min(w, h) / 60)));

  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - winR);
    const y1 = Math.min(h - 1, y + winR);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - winR);
      const x1 = Math.min(w - 1, x + winR);
      const area = (x1 - x0 + 1) * (y1 - y0 + 1);
      const localMean =
        (integral[(y1 + 1) * stride + (x1 + 1)] -
          integral[y0 * stride + (x1 + 1)] -
          integral[(y1 + 1) * stride + x0] +
          integral[y0 * stride + x0]) /
        area;

      const idx = y * w + x;
      const v = normLuma[idx];
      const delta = localMean - v; // Positive when pixel is darker than surrounding paper

      let outPx: number;
      if (params.pencilProtection) {
        // Faint graphite detection: even a 10-level drop below local paper mean is preserved!
        if (delta > 8 || v < whiteClip - kneeWidth) {
          // Strong deepening proportional to darkness relative to paper
          const t = clamp((whiteClip - v) / Math.max(32, whiteClip - darkAnchor), 0, 1);
          const strokeBoost = delta > 8 ? clamp((delta - 8) / 38, 0, 0.72) : 0;
          const inkStrength = clamp(Math.max(Math.pow(t, 0.85), strokeBoost), 0, 1);
          outPx = Math.round((1 - inkStrength) * 255);
        } else if (v >= whiteClip) {
          outPx = 255;
        } else {
          // Soft knee transition to avoid noisy speckles on paper texture
          const t = clamp((v - (whiteClip - kneeWidth)) / kneeWidth, 0, 1);
          outPx = Math.round(200 + t * 55);
        }
      } else {
        // Crisper high-contrast B&W mode when user turns pencil protection off
        if (delta > 16 || v < darkAnchor) {
          outPx = Math.round(clamp((v / Math.max(1, whiteClip)) * 120, 0, 90));
        } else if (v >= whiteClip - 10) {
          outPx = 255;
        } else {
          const t = clamp((v - darkAnchor) / Math.max(16, whiteClip - 10 - darkAnchor), 0, 1);
          outPx = Math.round(t * t * 255);
        }
      }

      outPx = clamp((outPx - 180) * contrastGain + 180 + brightnessShift, 0, 255);
      const p = idx * 4;
      out[p] = outPx;
      out[p + 1] = outPx;
      out[p + 2] = outPx;
      out[p + 3] = 255;
    }
  }

  return { width: w, height: h, data: out };
}
