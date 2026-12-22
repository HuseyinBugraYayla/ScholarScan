import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const iconsDir = join(root, 'public', 'icons');
mkdirSync(iconsDir, { recursive: true });

// CRC32 table for valid PNG chunks
const crcTable = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  crcTable[n] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  const crc = crc32(Buffer.concat([typeBuf, data]));
  crcBuf.writeUInt32BE(crc, 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodePng(width, height, rgba) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (width * 4 + 1);
    raw[rowStart] = 0; // filter type None
    Buffer.from(rgba.buffer, rgba.byteOffset + y * width * 4, width * 4).copy(raw, rowStart + 1);
  }
  const idat = deflateSync(raw, { level: 9 });
  return Buffer.concat([signature, pngChunk('IHDR', ihdr), pngChunk('IDAT', idat), pngChunk('IEND', Buffer.alloc(0))]);
}

function renderIcon(size, maskable = false) {
  const rgba = new Uint8Array(size * size * 4);
  const setPx = (x, y, r, g, b, a = 255) => {
    if (x < 0 || y < 0 || x >= size || y >= size) return;
    const i = (y * size + x) * 4;
    const alpha = a / 255;
    rgba[i] = Math.round(r * alpha + rgba[i] * (1 - alpha));
    rgba[i + 1] = Math.round(g * alpha + rgba[i + 1] * (1 - alpha));
    rgba[i + 2] = Math.round(b * alpha + rgba[i + 2] * (1 - alpha));
    rgba[i + 3] = 255;
  };

  const inRoundedRect = (px, py, x0, y0, x1, y1, rad) => {
    const cx = Math.max(x0 + rad, Math.min(px, x1 - rad));
    const cy = Math.max(y0 + rad, Math.min(py, y1 - rad));
    return Math.hypot(px - cx, py - cy) <= rad;
  };

  const bgRadius = maskable ? 0 : size * 0.22;
  // Background gradient: deep academic navy to slate teal
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (maskable || inRoundedRect(x, y, 0, 0, size - 1, size - 1, bgRadius)) {
        const t = (x * 0.35 + y * 0.65) / size;
        const r = Math.round(24 + t * 18);
        const g = Math.round(52 + t * 34);
        const b = Math.round(92 + t * 38);
        setPx(x, y, r, g, b, 255);
      } else {
        const i = (y * size + x) * 4;
        rgba[i + 3] = 0;
      }
    }
  }

  // White academic page card in center
  const pad = maskable ? 0.23 : 0.2;
  const px0 = Math.round(size * pad);
  const px1 = Math.round(size * (1 - pad));
  const py0 = Math.round(size * (pad - 0.03));
  const py1 = Math.round(size * (1 - pad + 0.03));
  const pageRad = size * 0.04;
  for (let y = py0; y <= py1; y++) {
    for (let x = px0; x <= px1; x++) {
      if (inRoundedRect(x, y, px0, py0, px1, py1, pageRad)) {
        setPx(x, y, 248, 250, 252, 255);
      }
    }
  }

  // Subtle corner scan brackets in sky-blue/teal
  const stroke = Math.max(2, Math.round(size * 0.032));
  const bLen = Math.round(size * 0.14);
  const bOff = Math.round(size * (maskable ? 0.16 : 0.12));
  const drawRect = (x0, y0, x1, y1, r, g, b, a = 255) => {
    for (let y = Math.round(y0); y <= Math.round(y1); y++) {
      for (let x = Math.round(x0); x <= Math.round(x1); x++) {
        setPx(x, y, r, g, b, a);
      }
    }
  };
  const ar = 56, ag = 189, ab = 248;
  // TL
  drawRect(bOff, bOff, bOff + bLen, bOff + stroke, ar, ag, ab);
  drawRect(bOff, bOff, bOff + stroke, bOff + bLen, ar, ag, ab);
  // TR
  drawRect(size - bOff - bLen, bOff, size - bOff, bOff + stroke, ar, ag, ab);
  drawRect(size - bOff - stroke, bOff, size - bOff, bOff + bLen, ar, ag, ab);
  // BL
  drawRect(bOff, size - bOff - stroke, bOff + bLen, size - bOff, ar, ag, ab);
  drawRect(bOff, size - bOff - bLen, bOff + stroke, size - bOff, ar, ag, ab);
  // BR
  drawRect(size - bOff - bLen, size - bOff - stroke, size - bOff, size - bOff, ar, ag, ab);
  drawRect(size - bOff - stroke, size - bOff - bLen, size - bOff, size - bOff, ar, ag, ab);

  // Simulated handwritten/equation lines inside the page
  const lx0 = px0 + Math.round(size * 0.08);
  const lx1 = px1 - Math.round(size * 0.08);
  const lineH = Math.max(2, Math.round(size * 0.025));
  const lineYs = [0.34, 0.43, 0.57, 0.66];
  const lineEndFactors = [0.95, 0.72, 0.9, 0.58];
  lineYs.forEach((fy, idx) => {
    const ly = Math.round(size * fy);
    const endX = Math.round(lx0 + (lx1 - lx0) * lineEndFactors[idx]);
    drawRect(lx0, ly, endX, ly + lineH, 30, 58, 95, 220);
  });

  // Active scan beam across the middle
  const beamY = Math.round(size * 0.505);
  for (let dy = -Math.round(size * 0.05); dy <= Math.round(size * 0.015); dy++) {
    const alpha = dy >= 0 ? 225 : Math.max(0, Math.round((1 + dy / (size * 0.05)) * 75));
    drawRect(px0 - Math.round(size * 0.04), beamY + dy, px1 + Math.round(size * 0.04), beamY + dy, 14, 165, 233, alpha);
  }

  return encodePng(size, size, rgba);
}

writeFileSync(join(iconsDir, 'icon-192.png'), renderIcon(192, false));
writeFileSync(join(iconsDir, 'icon-512.png'), renderIcon(512, false));
writeFileSync(join(iconsDir, 'apple-touch-icon.png'), renderIcon(180, true));

const faviconSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#18345c"/>
      <stop offset="100%" stop-color="#2a5682"/>
    </linearGradient>
  </defs>
  <rect width="64" height="64" rx="14" fill="url(#bg)"/>
  <path d="M10 18V12a2 2 0 0 1 2-2h6M46 10h6a2 2 0 0 1 2 2v6M54 46v6a2 2 0 0 1-2 2h-6M18 54h-6a2 2 0 0 1-2-2v-6" fill="none" stroke="#38bdf8" stroke-width="3" stroke-linecap="round"/>
  <rect x="16" y="13" width="32" height="38" rx="3" fill="#f8fafc"/>
  <line x1="21" y1="22" x2="43" y2="22" stroke="#1e3a5f" stroke-width="2.5" stroke-linecap="round"/>
  <line x1="21" y1="28" x2="36" y2="28" stroke="#1e3a5f" stroke-width="2.5" stroke-linecap="round"/>
  <line x1="12" y1="33" x2="52" y2="33" stroke="#0ea5e9" stroke-width="3" stroke-linecap="round"/>
  <line x1="21" y1="39" x2="41" y2="39" stroke="#1e3a5f" stroke-width="2.5" stroke-linecap="round"/>
  <line x1="21" y1="45" x2="33" y2="45" stroke="#1e3a5f" stroke-width="2.5" stroke-linecap="round"/>
</svg>
`;
writeFileSync(join(iconsDir, 'favicon.svg'), faviconSvg, 'utf8');
console.log('[ScholarScan] PWA ikonlari (192, 512, apple-touch-icon, favicon.svg) olusturuldu.');
