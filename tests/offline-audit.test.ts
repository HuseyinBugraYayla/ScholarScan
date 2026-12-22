import { describe, expect, it } from 'vitest';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

const distDir = resolve(process.cwd(), 'dist');

function walkFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) results.push(...walkFiles(full));
    else results.push(full);
  }
  return results;
}

describe('Çevrimdışı PWA & Sıfır-CDN Denetimi', () => {
  it('dist/ içinde manifest.webmanifest, sw.js, ikonlar, DejaVuSans.ttf ve yerel OCR varlıklarını içerir', () => {
    expect(existsSync(join(distDir, 'manifest.webmanifest'))).toBe(true);
    expect(existsSync(join(distDir, 'sw.js'))).toBe(true);
    expect(existsSync(join(distDir, 'icons', 'icon-192.png'))).toBe(true);
    expect(existsSync(join(distDir, 'icons', 'icon-512.png'))).toBe(true);
    expect(existsSync(join(distDir, 'icons', 'apple-touch-icon.png'))).toBe(true);
    expect(existsSync(join(distDir, 'fonts', 'DejaVuSans.ttf'))).toBe(true);
    expect(existsSync(join(distDir, 'ocr', 'worker.min.js'))).toBe(true);
    expect(existsSync(join(distDir, 'ocr', 'lang', 'tur.traineddata.gz'))).toBe(true);
    expect(existsSync(join(distDir, 'ocr', 'lang', 'eng.traineddata.gz'))).toBe(true);
  });

  it('index.html ve uygulama kaynaklarında harici CDN veya ücretli servis bağlantısı yoktur', () => {
    const html = readFileSync(join(distDir, 'index.html'), 'utf8');
    expect(html).not.toMatch(/https?:\/\/(cdn|unpkg|jsdelivr|fonts\.googleapis|fonts\.gstatic)/i);

    const srcFiles = walkFiles(resolve(process.cwd(), 'src'));
    for (const f of srcFiles) {
      if (!f.endsWith('.ts') && !f.endsWith('.tsx') && !f.endsWith('.css')) continue;
      const content = readFileSync(f, 'utf8');
      expect(content).not.toMatch(/https?:\/\/(cdn\.jsdelivr\.net|unpkg\.com|fonts\.googleapis\.com|tessdata\.projectnaptha\.com)/i);
    }
  });
});
