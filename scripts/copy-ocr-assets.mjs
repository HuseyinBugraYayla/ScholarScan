import { copyFileSync, existsSync, mkdirSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const ocrDir = join(root, 'public', 'ocr');
const langDir = join(ocrDir, 'lang');
const coreDir = join(ocrDir, 'core');
const fontDir = join(root, 'public', 'fonts');

mkdirSync(langDir, { recursive: true });
mkdirSync(coreDir, { recursive: true });
mkdirSync(fontDir, { recursive: true });

function copySafe(src, dst) {
  if (!existsSync(src)) {
    throw new Error(`Eksik yerel dosya: ${src}`);
  }
  if (existsSync(dst) && statSync(dst).size === statSync(src).size) {
    return;
  }
  copyFileSync(src, dst);
}

// Tesseract.js v7 local worker (zero CDN)
copySafe(join(root, 'node_modules', 'tesseract.js', 'dist', 'worker.min.js'), join(ocrDir, 'worker.min.js'));

// Tesseract.js WASM core variants (LSTM standard + SIMD for fast Windows/iOS execution)
const coreFiles = [
  'tesseract-core-lstm.js',
  'tesseract-core-lstm.wasm',
  'tesseract-core-lstm.wasm.js',
  'tesseract-core-simd-lstm.js',
  'tesseract-core-simd-lstm.wasm',
  'tesseract-core-simd-lstm.wasm.js',
  'tesseract-core-relaxedsimd-lstm.js',
  'tesseract-core-relaxedsimd-lstm.wasm',
  'tesseract-core-relaxedsimd-lstm.wasm.js',
];
for (const file of coreFiles) {
  const src = join(root, 'node_modules', 'tesseract.js-core', file);
  if (existsSync(src)) {
    copySafe(src, join(coreDir, file));
  }
}

// Local Turkish & English language data (zero CDN)
copySafe(
  join(root, 'node_modules', '@tesseract.js-data', 'tur', '4.0.0', 'tur.traineddata.gz'),
  join(langDir, 'tur.traineddata.gz'),
);
copySafe(
  join(root, 'node_modules', '@tesseract.js-data', 'eng', '4.0.0', 'eng.traineddata.gz'),
  join(langDir, 'eng.traineddata.gz'),
);

// Local Unicode TTF font for Turkish PDF searchable OCR text layer (ğüşiöçĞÜŞİÖÇ)
copySafe(
  join(root, 'node_modules', 'dejavu-fonts-ttf', 'ttf', 'DejaVuSans.ttf'),
  join(fontDir, 'DejaVuSans.ttf'),
);

console.log('[ScholarScan] Yerel OCR (tur+eng) ve DejaVuSans.ttf font varliklari kopyalandi.');
