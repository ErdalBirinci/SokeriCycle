/**
 * Generates the PWA icons without a native image dependency.
 * Run: node scripts/make-icons.mjs   (or: bun scripts/make-icons.mjs)
 */
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';

const CREAM = [246, 231, 236];
const GOLD = [232, 199, 122];
const PINK = [251, 250, 246];
const PLUM = [122, 46, 74];
const PLUM_DEEP = [91, 31, 53];

const table = (() => {
  const values = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    values[n] = c >>> 0;
  }
  return values;
})();

function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) crc = table[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const name = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([name, data])));
  return Buffer.concat([length, name, data, crc]);
}

function mix(a, b, t) {
  return [
    Math.round(a[0] + (b[0] - a[0]) * t),
    Math.round(a[1] + (b[1] - a[1]) * t),
    Math.round(a[2] + (b[2] - a[2]) * t),
  ];
}

function sample(u, v, rounded) {
  // Rounded-square mask.
  if (rounded) {
    const r = 0.22;
    const dx = Math.abs(u - 0.5) - (0.5 - r);
    const dy = Math.abs(v - 0.5) - (0.5 - r);
    const outside = Math.hypot(Math.max(dx, 0), Math.max(dy, 0));
    if (outside > r) return [0, 0, 0, 0];
  }

  let color = mix(PLUM, PLUM_DEEP, Math.min(1, Math.max(0, v * 0.7 + u * 0.15)));
  const dx = u - 0.5;
  const dy = v - 0.5;
  const radius = Math.hypot(dx, dy);
  const angle = (Math.atan2(dy, dx) * 180) / Math.PI;

  if (radius > 0.175 && radius < 0.223) {
    const inCream = angle >= -88 && angle <= -6;
    const inGold = angle >= 92 && angle <= 174;
    if (inCream) color = CREAM;
    if (inGold) color = GOLD;
  }
  if (radius > 0.105 && radius < 0.118) color = mix(color, CREAM, 0.35);
  if (radius < 0.042) color = PINK;
  return [color[0], color[1], color[2], 255];
}

function render(size, rounded) {
  const raw = Buffer.alloc(size * (size * 4 + 1));
  let offset = 0;
  for (let y = 0; y < size; y += 1) {
    raw[offset] = 0;
    offset += 1;
    for (let x = 0; x < size; x += 1) {
      const [r, g, b, a] = sample((x + 0.5) / size, (y + 0.5) / size, rounded);
      raw[offset] = r;
      raw[offset + 1] = g;
      raw[offset + 2] = b;
      raw[offset + 3] = a;
      offset += 4;
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;

  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

mkdirSync(new URL('../public/icons', import.meta.url), { recursive: true });
const targets = [
  ['icons/icon-192.png', 192, true],
  ['icons/icon-512.png', 512, true],
  ['icons/icon-maskable-512.png', 512, false],
  ['apple-touch-icon.png', 180, false],
];

for (const [name, size, rounded] of targets) {
  writeFileSync(new URL(`../public/${name}`, import.meta.url), render(size, rounded));
  console.log(`wrote public/${name} (${size}px)`);
}
