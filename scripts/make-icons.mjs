// Writes the PWA icons as PNG files using only Node built-ins (zlib), so no
// image dependency is needed. Deterministic: re-running gives identical files.
// Design: a 3×3 grid of rounded tiles on the app background, centre tile in
// the accent colour. The maskable icon keeps everything inside the 80 % safe zone.
import { mkdirSync, writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';

const BG = [0x0f, 0x11, 0x17];
const TILE = [0x2a, 0x30, 0x40];
const ACCENT = [0x7c, 0x9c, 0xff];

const CRC = new Int32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});
function crc32(buf) {
  let c = -1;
  for (const b of buf) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function png(size, pixel) {
  const raw = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0; // filter: none
    for (let x = 0; x < size; x++) {
      const [r, g, b, a] = pixel(x + 0.5, y + 0.5);
      const o = y * (size * 4 + 1) + 1 + x * 4;
      raw[o] = r;
      raw[o + 1] = g;
      raw[o + 2] = b;
      raw[o + 3] = a;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

/** Inside a rounded rectangle? */
const inRounded = (x, y, x0, y0, w, h, r) => {
  const cx = Math.min(Math.max(x, x0 + r), x0 + w - r);
  const cy = Math.min(Math.max(y, y0 + r), y0 + h - r);
  return (x - cx) ** 2 + (y - cy) ** 2 <= r * r && x >= x0 && x <= x0 + w && y >= y0 && y <= y0 + h;
};

/** `content` = fraction of the icon the tile grid spans; `rounded` = rounded background (non-maskable). */
function icon(size, { content, rounded }) {
  const grid = size * content;
  const start = (size - grid) / 2;
  const gap = grid * 0.08;
  const tile = (grid - 2 * gap) / 3;
  return png(size, (x, y) => {
    if (rounded && !inRounded(x, y, 0, 0, size, size, size * 0.22)) return [0, 0, 0, 0];
    for (let i = 0; i < 3; i++) {
      for (let j = 0; j < 3; j++) {
        const tx = start + j * (tile + gap);
        const ty = start + i * (tile + gap);
        if (inRounded(x, y, tx, ty, tile, tile, tile * 0.22)) return [...(i === 1 && j === 1 ? ACCENT : TILE), 255];
      }
    }
    return [...BG, 255];
  });
}

mkdirSync('public/icons', { recursive: true });
const files = {
  'public/icons/icon-192.png': icon(192, { content: 0.62, rounded: true }),
  'public/icons/icon-512.png': icon(512, { content: 0.62, rounded: true }),
  'public/icons/maskable-512.png': icon(512, { content: 0.5, rounded: false }),
  'public/icons/apple-touch-icon.png': icon(180, { content: 0.62, rounded: false }),
};
for (const [f, b] of Object.entries(files)) {
  writeFileSync(f, b);
  console.log(`${f}: ${b.length} bytes`);
}
