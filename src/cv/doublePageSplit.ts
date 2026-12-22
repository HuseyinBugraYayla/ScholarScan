import type { Quad } from '../types/models.ts';
import type { GutterSplitResult, ImageBuffer } from './types.ts';
import { clamp, resizeBufferBilinear, toGrayscale } from './types.ts';

/**
 * Detects the central binding spine/gutter of an open two-page notebook spread.
 * Works by locating a persistent vertical luminance valley combined with low horizontal
 * text density across upper, middle, and lower strips (handles slight tilt).
 */
export function detectBookGutter(src: ImageBuffer, force = false): GutterSplitResult {
  const aspect = src.width / Math.max(1, src.height);
  const fullLeft: Quad = [
    { x: 0, y: 0 },
    { x: 0.5, y: 0 },
    { x: 0.5, y: 1 },
    { x: 0, y: 1 },
  ];
  const fullRight: Quad = [
    { x: 0.5, y: 0 },
    { x: 1, y: 0 },
    { x: 1, y: 1 },
    { x: 0.5, y: 1 },
  ];

  if (!force && aspect < 1.15) {
    return {
      detected: false,
      topX: 0.5,
      bottomX: 0.5,
      confidence: 0,
      leftQuad: fullLeft,
      rightQuad: fullRight,
    };
  }

  const maxSide = 400;
  const scale = Math.min(1, maxSide / Math.max(src.width, src.height));
  const dw = Math.max(40, Math.round(src.width * scale));
  const dh = Math.max(40, Math.round(src.height * scale));
  const small = scale < 1 ? resizeBufferBilinear(src, dw, dh) : src;
  const gray = toGrayscale(small);
  const d = gray.data;

  const xMin = Math.floor(dw * 0.35);
  const xMax = Math.ceil(dw * 0.65);

  const computeBandValley = (yStartFrac: number, yEndFrac: number): { x: number; strength: number } => {
    const y0 = Math.floor(dh * yStartFrac);
    const y1 = Math.ceil(dh * yEndFrac);
    const colMean = new Float32Array(dw);
    let bandSum = 0;
    let bandCount = 0;

    for (let x = xMin; x <= xMax; x++) {
      let s = 0;
      for (let y = y0; y < y1; y++) s += d[y * dw + x];
      const m = s / Math.max(1, y1 - y0);
      colMean[x] = m;
      bandSum += m;
      bandCount++;
    }
    const overallMean = bandSum / Math.max(1, bandCount);

    // Smooth column profile with radius 3 to resist single-character strokes
    let bestX = Math.round(dw * 0.5);
    let minSmoothed = Infinity;
    for (let x = xMin + 3; x <= xMax - 3; x++) {
      let s = 0;
      for (let k = -3; k <= 3; k++) s += colMean[x + k];
      const sm = s / 7;
      // Gentle center bias prevents drifting onto margin shadows
      const centerDist = Math.abs(x / dw - 0.5);
      const score = sm + centerDist * 28;
      if (score < minSmoothed) {
        minSmoothed = score;
        bestX = x;
      }
    }

    const localDrop = Math.max(0, overallMean - minSmoothed);
    const strength = clamp(localDrop / 36, 0, 1);
    return { x: bestX / (dw - 1), strength };
  };

  const upper = computeBandValley(0.08, 0.45);
  const middle = computeBandValley(0.32, 0.68);
  const lower = computeBandValley(0.55, 0.92);

  // Robustly extrapolate top/bottom spine endpoints from upper and lower band valleys
  const avgStrength = upper.strength * 0.3 + middle.strength * 0.4 + lower.strength * 0.3;
  const consistency = 1 - clamp(Math.abs(upper.x - lower.x) / 0.14, 0, 1);
  const confidence = clamp(avgStrength * 0.68 + consistency * 0.32, 0, 1);

  const detected = force ? true : avgStrength >= 0.22 && consistency >= 0.45;
  const slope = (lower.x - upper.x) / 0.52;
  const midX = (upper.x + middle.x + lower.x) / 3;
  const topX = detected ? clamp(midX - slope * 0.5, 0.32, 0.68) : 0.5;
  const bottomX = detected ? clamp(midX + slope * 0.5, 0.32, 0.68) : 0.5;

  // Small overlap prevents clipping the innermost characters near the binding
  const pad = 0.008;
  const leftQuad: Quad = [
    { x: 0, y: 0 },
    { x: clamp(topX + pad, 0.3, 0.72), y: 0 },
    { x: clamp(bottomX + pad, 0.3, 0.72), y: 1 },
    { x: 0, y: 1 },
  ];
  const rightQuad: Quad = [
    { x: clamp(topX - pad, 0.28, 0.7), y: 0 },
    { x: 1, y: 0 },
    { x: 1, y: 1 },
    { x: clamp(bottomX - pad, 0.28, 0.7), y: 1 },
  ];

  return {
    detected,
    topX: Number(topX.toFixed(4)),
    bottomX: Number(bottomX.toFixed(4)),
    confidence: Number(confidence.toFixed(3)),
    leftQuad,
    rightQuad,
  };
}
