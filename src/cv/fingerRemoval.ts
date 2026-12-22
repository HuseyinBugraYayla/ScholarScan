import type { ImageBuffer } from './types.ts';
import { clamp } from './types.ts';

export interface FingerRemovalResult {
  buffer: ImageBuffer;
  /** Number of detected boundary-touching finger regions removed */
  fingersRemoved: number;
  /** Fraction of total image pixels cleaned */
  removedPixelRatio: number;
}

/**
 * Dual color-space (YCbCr + HSV) skin-tone classifier tailored for fingers holding
 * notebook/book margins while rejecting white paper and highly saturated red/orange pen ink.
 */
function isSkinCandidate(r: number, g: number, b: number): boolean {
  // Fast reject near-white paper or very dark shadows/black ink
  const maxC = Math.max(r, g, b);
  const minC = Math.min(r, g, b);
  if (maxC < 65) return false;
  const delta = maxC - minC;
  const s = maxC > 0 ? delta / maxC : 0;
  // Reject neutral paper/pencil grays and overly saturated highlighter/red pen ink
  if (s < 0.13 || s > 0.72) return false;
  if (r - g > 95) return false;
  // Skin always has R >= G >= B (or very close G/B for warm lighting)
  if (r < g + 8 || r < b + 12) return false;

  // YCbCr check (classic robust illumination-invariant skin locus)
  const y = 0.299 * r + 0.587 * g + 0.114 * b;
  const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
  const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
  if (y <= 55 || cb < 74 || cb > 130 || cr < 131 || cr > 180) {
    return false;
  }

  // HSV Hue check: warm skin tones [0..50] or [338..360]
  let h = 0;
  if (delta > 0) {
    if (maxC === r) h = 60 * (((g - b) / delta) % 6);
    else if (maxC === g) h = 60 * ((b - r) / delta + 2);
    else h = 60 * ((r - g) / delta + 4);
    if (h < 0) h += 360;
  }
  const v = maxC / 255;
  if (v <= 0.22) return false;
  return h <= 50 || h >= 338;
}

function erode3x3(src: Uint8Array, w: number, h: number): Uint8Array {
  const out = new Uint8Array(w * h);
  for (let y = 1; y < h - 1; y++) {
    const r0 = (y - 1) * w;
    const r1 = y * w;
    const r2 = (y + 1) * w;
    for (let x = 1; x < w - 1; x++) {
      if (
        src[r1 + x] &&
        src[r1 + x - 1] &&
        src[r1 + x + 1] &&
        src[r0 + x] &&
        src[r2 + x]
      ) {
        out[r1 + x] = 1;
      }
    }
  }
  // Preserve 1px outer border seed if strongly supported inward so boundary check succeeds
  for (let x = 1; x < w - 1; x++) {
    if (src[x] && out[w + x]) out[x] = 1;
    const bi = (h - 1) * w + x;
    if (src[bi] && out[(h - 2) * w + x]) out[bi] = 1;
  }
  for (let y = 1; y < h - 1; y++) {
    const li = y * w;
    if (src[li] && out[li + 1]) out[li] = 1;
    const ri = y * w + (w - 1);
    if (src[ri] && out[ri - 1]) out[ri] = 1;
  }
  return out;
}

function dilateMask(src: Uint8Array, w: number, h: number, radius: number): Uint8Array {
  if (radius <= 0) return new Uint8Array(src);
  const tmp = new Uint8Array(w * h);
  const out = new Uint8Array(w * h);
  // Separable square dilation (fast even on 2000px images)
  for (let y = 0; y < h; y++) {
    const row = y * w;
    let count = 0;
    for (let x = 0; x < Math.min(w, radius); x++) count += src[row + x];
    for (let x = 0; x < w; x++) {
      if (x + radius < w) count += src[row + x + radius];
      if (x - radius - 1 >= 0) count -= src[row + x - radius - 1];
      tmp[row + x] = count > 0 ? 1 : 0;
    }
  }
  for (let x = 0; x < w; x++) {
    let count = 0;
    for (let y = 0; y < Math.min(h, radius); y++) count += tmp[y * w + x];
    for (let y = 0; y < h; y++) {
      if (y + radius < h) count += tmp[(y + radius) * w + x];
      if (y - radius - 1 >= 0) count -= tmp[(y - radius - 1) * w + x];
      out[y * w + x] = count > 0 ? 1 : 0;
    }
  }
  return out;
}

/**
 * vFlat-style visible finger removal for scanned book/notebook margins.
 * Strictly removes only boundary-touching skin-toned blobs inside the outer margin band,
 * leaving interior red/orange/brown pen diagrams, formulas, and graphs untouched.
 * Replaces removed regions seamlessly with the surrounding clean paper tone.
 */
export function removeVisibleFingers(src: ImageBuffer): FingerRemovalResult {
  const w = src.width;
  const h = src.height;
  const n = w * h;
  const sd = src.data;

  // Step 1: Raw skin candidate mask
  const rawMask = new Uint8Array(n);
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    if (isSkinCandidate(sd[p], sd[p + 1], sd[p + 2])) {
      rawMask[i] = 1;
    }
  }

  // Step 2: Morphological opening (eliminates thin strokes & isolated noise)
  const opened = dilateMask(erode3x3(rawMask, w, h), w, h, 1);

  // Step 3: Filter connected components strictly to boundary-touching margin blobs
  const visited = new Uint8Array(n);
  const stack: number[] = [];
  const confirmedMask = new Uint8Array(n);
  const minArea = Math.max(40, Math.round(n * 0.0018));
  const maxArea = Math.round(n * 0.16);
  const maxReachX = Math.round(w * 0.26);
  const maxReachY = Math.round(h * 0.26);

  let fingersRemoved = 0;

  for (let i = 0; i < n; i++) {
    if (!opened[i] || visited[i]) continue;
    stack.length = 0;
    stack.push(i);
    visited[i] = 1;

    const component: number[] = [];
    let touchesLeft = false;
    let touchesRight = false;
    let touchesTop = false;
    let touchesBottom = false;
    let minX = w, maxX = 0, minY = h, maxY = 0;

    while (stack.length > 0) {
      const idx = stack.pop()!;
      component.push(idx);
      const x = idx % w;
      const y = (idx / w) | 0;
      if (x === 0) touchesLeft = true;
      if (x === w - 1) touchesRight = true;
      if (y === 0) touchesTop = true;
      if (y === h - 1) touchesBottom = true;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;

      if (x > 0 && opened[idx - 1] && !visited[idx - 1]) { visited[idx - 1] = 1; stack.push(idx - 1); }
      if (x + 1 < w && opened[idx + 1] && !visited[idx + 1]) { visited[idx + 1] = 1; stack.push(idx + 1); }
      if (y > 0 && opened[idx - w] && !visited[idx - w]) { visited[idx - w] = 1; stack.push(idx - w); }
      if (y + 1 < h && opened[idx + w] && !visited[idx + w]) { visited[idx + w] = 1; stack.push(idx + w); }
    }

    const touchesEdge = touchesLeft || touchesRight || touchesTop || touchesBottom;
    if (!touchesEdge) continue;
    if (component.length < minArea || component.length > maxArea) continue;

    // Ensure finger stays reasonably within outer margin (does not swallow page center)
    const bboxW = maxX - minX + 1;
    const bboxH = maxY - minY + 1;
    const validMarginReach =
      ((touchesLeft || touchesRight) && bboxW <= maxReachX) ||
      ((touchesTop || touchesBottom) && bboxH <= maxReachY);
    if (!validMarginReach) continue;

    // Require compact/thick shape (fingers have solid fill ratio, thin pen lines do not)
    const fillRatio = component.length / Math.max(1, bboxW * bboxH);
    if (fillRatio < 0.22) continue;

    for (const idx of component) confirmedMask[idx] = 1;
    fingersRemoved++;
  }

  if (fingersRemoved === 0) {
    return {
      buffer: { width: w, height: h, data: new Uint8ClampedArray(sd) },
      fingersRemoved: 0,
      removedPixelRatio: 0,
    };
  }

  // Step 4: Dilate confirmed mask slightly to also cover the faint contact shadow rim
  const padRadius = Math.max(3, Math.min(7, Math.round(Math.min(w, h) / 140)));
  const cleanMask = dilateMask(confirmedMask, w, h, padRadius);
  const sampleRing = dilateMask(cleanMask, w, h, padRadius + 10);

  // Step 5: Estimate local clean paper color (upper 75th percentile luminance of ring pixels)
  const ringSamples: Array<{ r: number; g: number; b: number; lum: number }> = [];
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    if (sampleRing[i] && !cleanMask[i]) {
      const r = sd[p];
      const g = sd[p + 1];
      const b = sd[p + 2];
      const lum = r * 0.299 + g * 0.587 + b * 0.114;
      if (lum > 120) {
        ringSamples.push({ r, g, b, lum });
      }
    }
  }

  let paperR = 244;
  let paperG = 244;
  let paperB = 242;
  if (ringSamples.length >= 12) {
    ringSamples.sort((a, b) => a.lum - b.lum);
    const start = Math.floor(ringSamples.length * 0.55);
    const end = Math.floor(ringSamples.length * 0.92);
    let sr = 0, sg = 0, sb = 0, cnt = 0;
    for (let k = start; k < Math.max(start + 1, end); k++) {
      sr += ringSamples[k].r;
      sg += ringSamples[k].g;
      sb += ringSamples[k].b;
      cnt++;
    }
    paperR = Math.round(sr / cnt);
    paperG = Math.round(sg / cnt);
    paperB = Math.round(sb / cnt);
  }

  // Step 6: Paper-aware seamless feathered fill (zero harsh border seams!)
  const out = new Uint8ClampedArray(sd);
  const innerCore = dilateMask(confirmedMask, w, h, Math.max(1, padRadius - 2));
  let removedCount = 0;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (!cleanMask[i]) continue;
      removedCount++;
      const p = i * 4;
      // Subtle deterministic paper grain (±1.5 luma) prevents flat plastic look
      const grain = ((x * 37 + y * 17) & 3) - 1.5;
      const targetR = clamp(paperR + grain, 0, 255);
      const targetG = clamp(paperG + grain, 0, 255);
      const targetB = clamp(paperB + grain, 0, 255);

      if (innerCore[i]) {
        out[p] = targetR;
        out[p + 1] = targetG;
        out[p + 2] = targetB;
        out[p + 3] = 255;
      } else {
        // Soft rim blend: only replace dark shadow / skin tint, preserve crisp dark ink near rim
        const alpha = 0.72;
        out[p] = Math.round(sd[p] * (1 - alpha) + targetR * alpha);
        out[p + 1] = Math.round(sd[p + 1] * (1 - alpha) + targetG * alpha);
        out[p + 2] = Math.round(sd[p + 2] * (1 - alpha) + targetB * alpha);
        out[p + 3] = 255;
      }
    }
  }

  return {
    buffer: { width: w, height: h, data: out },
    fingersRemoved,
    removedPixelRatio: Number((removedCount / Math.max(1, n)).toFixed(4)),
  };
}
