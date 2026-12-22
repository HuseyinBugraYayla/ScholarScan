import { describe, expect, it } from 'vitest';
import { computeLoupeTransform } from '../src/lib/loupeMath.ts';

describe('Büyüteç (Loupe) Piksel Hizalama Matematiği', () => {
  const aspectCases: Array<{ label: string; w: number; h: number }> = [
    { label: 'Dikey 3:4 (iPhone fotoğraf)', w: 300, h: 400 },
    { label: 'Yatay 16:9 (Açık defter)', w: 640, h: 360 },
    { label: 'Kare 1:1', w: 350, h: 350 },
  ];

  const corners: Array<[number, number]> = [
    [0, 0],
    [1, 0],
    [1, 1],
    [0, 1],
    [0.5, 0.5],
    [0.13, 0.87],
    [0.92, 0.07],
  ];

  for (const ac of aspectCases) {
    it(`${ac.label} için her köşe ve noktayı büyüteç merkezine 0.001 px altı hatayla oturtur`, () => {
      const loupeSize = 124;
      const zoom = 3.2;
      const half = loupeSize / 2;

      for (const [nx, ny] of corners) {
        const tx = computeLoupeTransform(nx, ny, ac.w, ac.h, loupeSize, zoom, nx * ac.w, ny * ac.h, 390, 844);

        // Where does image coordinate (nx, ny) actually land inside the loupe?
        const landedX = tx.bgPosX + nx * tx.bgWidth;
        const landedY = tx.bgPosY + ny * tx.bgHeight;

        expect(Math.abs(landedX - half)).toBeLessThan(0.001);
        expect(Math.abs(landedY - half)).toBeLessThan(0.001);

        // Aspect ratio of zoomed background must match image aspect ratio exactly
        expect(Math.abs(tx.bgWidth / tx.bgHeight - ac.w / ac.h)).toBeLessThan(0.0001);

        // Loupe stays fully inside viewport bounds
        expect(tx.screenLeft).toBeGreaterThanOrEqual(10);
        expect(tx.screenTop).toBeGreaterThanOrEqual(12);
      }
    });
  }
});
