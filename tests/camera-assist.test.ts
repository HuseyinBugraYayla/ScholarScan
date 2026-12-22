import { describe, expect, it } from 'vitest';
import { AutoCaptureTracker, computeLaplacianVariance } from '../src/cv/cameraAssist.ts';
import type { GrayBuffer } from '../src/cv/types.ts';

function createSharpChecker(w: number, h: number, block = 8): GrayBuffer {
  const data = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dark = (((x / block) | 0) + ((y / block) | 0)) % 2 === 0;
      data[y * w + x] = dark ? 25 : 235;
    }
  }
  return { width: w, height: h, data };
}

function boxBlur(src: GrayBuffer, radius = 3): GrayBuffer {
  const { width: w, height: h, data } = src;
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let s = 0, c = 0;
      for (let dy = -radius; dy <= radius; dy++) {
        const ny = Math.min(h - 1, Math.max(0, y + dy));
        for (let dx = -radius; dx <= radius; dx++) {
          const nx = Math.min(w - 1, Math.max(0, x + dx));
          s += data[ny * w + nx];
          c++;
        }
      }
      out[y * w + x] = s / c;
    }
  }
  return { width: w, height: h, data: out };
}

describe('Bulanıklık Kontrolü ve Otomatik Çekim Takipçisi', () => {
  it('net görüntü ile bulanık görüntüyü Laplacian varyansıyla güvenilir biçimde ayırır', () => {
    const sharp = createSharpChecker(160, 120, 6);
    const blurry = boxBlur(sharp, 4);

    const sharpScore = computeLaplacianVariance(sharp);
    const blurryScore = computeLaplacianVariance(blurry);

    expect(sharpScore).toBeGreaterThan(200);
    expect(blurryScore).toBeLessThan(sharpScore * 0.1);
  });

  it('görüntü net ve yeterince sabit tutulduğunda otomatik çekimi tetikler ve bekleme süresine girer', () => {
    const frame = createSharpChecker(120, 90, 6);
    const tracker = new AutoCaptureTracker({
      sharpnessThreshold: 60,
      motionThreshold: 5,
      holdDurationMs: 800,
      cooldownMs: 1500,
    });

    const s0 = tracker.update(frame, 0);
    expect(s0.shouldTrigger).toBe(false); // first frame has no prev frame

    const s1 = tracker.update(frame, 200);
    expect(s1.isSharp).toBe(true);
    expect(s1.isSteady).toBe(true);
    expect(s1.shouldTrigger).toBe(false);

    const s2 = tracker.update(frame, 1050);
    expect(s2.shouldTrigger).toBe(true);

    // Immediately after trigger -> cooldown prevents duplicate capture
    const s3 = tracker.update(frame, 1200);
    expect(s3.shouldTrigger).toBe(false);
    expect(s3.progress).toBe(0);
  });
});
