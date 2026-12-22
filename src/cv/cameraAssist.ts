import type { GrayBuffer, ImageBuffer } from './types.ts';
import { clamp, resizeBufferBilinear, toGrayscale } from './types.ts';

/**
 * Computes Laplacian variance on the central 70% of the image.
 * Higher score = sharper focus; low score = motion blur or out-of-focus shot.
 */
export function computeSharpnessScore(src: ImageBuffer): number {
  const maxSide = 260;
  const scale = Math.min(1, maxSide / Math.max(src.width, src.height));
  const small =
    scale < 1
      ? resizeBufferBilinear(src, Math.round(src.width * scale), Math.round(src.height * scale))
      : src;
  const gray = toGrayscale(small);
  return computeLaplacianVariance(gray);
}

export function computeLaplacianVariance(gray: GrayBuffer): number {
  const w = gray.width;
  const h = gray.height;
  const d = gray.data;
  const x0 = Math.max(1, Math.floor(w * 0.15));
  const x1 = Math.min(w - 2, Math.ceil(w * 0.85));
  const y0 = Math.max(1, Math.floor(h * 0.15));
  const y1 = Math.min(h - 2, Math.ceil(h * 0.85));

  let sum = 0;
  let sumSq = 0;
  let count = 0;

  for (let y = y0; y <= y1; y++) {
    const row = y * w;
    for (let x = x0; x <= x1; x++) {
      const i = row + x;
      const lap = d[i - w] + d[i + w] + d[i - 1] + d[i + 1] - 4 * d[i];
      sum += lap;
      sumSq += lap * lap;
      count++;
    }
  }

  if (count === 0) return 0;
  const mean = sum / count;
  const variance = Math.max(0, sumSq / count - mean * mean);
  return Number(variance.toFixed(2));
}

/**
 * Measures mean absolute pixel difference between two equal-sized grayscale frames.
 * Used to detect when the user holds their phone steady before auto-capture.
 */
export function computeFrameMotion(prev: GrayBuffer | null, curr: GrayBuffer): number {
  if (!prev || prev.width !== curr.width || prev.height !== curr.height) {
    return 100;
  }
  const a = prev.data;
  const b = curr.data;
  let diff = 0;
  const step = Math.max(1, Math.floor(a.length / 4000));
  let count = 0;
  for (let i = 0; i < a.length; i += step) {
    diff += Math.abs(a[i] - b[i]);
    count++;
  }
  return count > 0 ? Number((diff / count).toFixed(2)) : 100;
}

export interface AutoCaptureConfig {
  sharpnessThreshold: number;
  motionThreshold: number;
  holdDurationMs: number;
  cooldownMs: number;
}

export const DEFAULT_AUTO_CAPTURE: AutoCaptureConfig = {
  sharpnessThreshold: 65,
  motionThreshold: 6.5,
  holdDurationMs: 900,
  cooldownMs: 1600,
};

export interface AutoCaptureStatus {
  sharpness: number;
  motion: number;
  isSharp: boolean;
  isSteady: boolean;
  /** 0..1 circular ring progress */
  progress: number;
  shouldTrigger: boolean;
  message: string;
}

/**
 * Stateful stability tracker for hands-free automatic document capture.
 */
export class AutoCaptureTracker {
  private stableSinceMs: number | null = null;
  private lastTriggerMs = -Infinity;
  private prevGray: GrayBuffer | null = null;
  private readonly cfg: AutoCaptureConfig;

  constructor(cfg: Partial<AutoCaptureConfig> = {}) {
    this.cfg = { ...DEFAULT_AUTO_CAPTURE, ...cfg };
  }

  reset(): void {
    this.stableSinceMs = null;
    this.prevGray = null;
  }

  update(gray: GrayBuffer, nowMs: number): AutoCaptureStatus {
    const sharpness = computeLaplacianVariance(gray);
    const motion = computeFrameMotion(this.prevGray, gray);
    this.prevGray = gray;

    const isSharp = sharpness >= this.cfg.sharpnessThreshold;
    const isSteady = motion <= this.cfg.motionThreshold;
    const inCooldown = nowMs - this.lastTriggerMs < this.cfg.cooldownMs;

    if (inCooldown) {
      this.stableSinceMs = null;
      return {
        sharpness,
        motion,
        isSharp,
        isSteady,
        progress: 0,
        shouldTrigger: false,
        message: 'Sayfa kaydedildi, sıradakini gösterin',
      };
    }

    if (!isSharp) {
      this.stableSinceMs = null;
      return {
        sharpness,
        motion,
        isSharp,
        isSteady,
        progress: 0,
        shouldTrigger: false,
        message: 'Görüntü bulanık — odaklanmasını bekleyin',
      };
    }

    if (!isSteady) {
      this.stableSinceMs = null;
      return {
        sharpness,
        motion,
        isSharp,
        isSteady,
        progress: 0,
        shouldTrigger: false,
        message: 'Kamerayı sabit tutun',
      };
    }

    if (this.stableSinceMs === null) {
      this.stableSinceMs = nowMs;
    }

    const held = nowMs - this.stableSinceMs;
    const progress = clamp(held / this.cfg.holdDurationMs, 0, 1);
    const shouldTrigger = held >= this.cfg.holdDurationMs;

    if (shouldTrigger) {
      this.lastTriggerMs = nowMs;
      this.stableSinceMs = null;
    }

    return {
      sharpness,
      motion,
      isSharp,
      isSteady,
      progress,
      shouldTrigger,
      message: shouldTrigger ? 'Çekiliyor!' : 'Sabit — otomatik çekim hazırlanıyor',
    };
  }
}
