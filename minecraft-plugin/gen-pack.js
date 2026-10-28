'use strict';
// Generates public/res/staff-pack.zip — the Tree Host custom staff menu resource pack.
// Run automatically by build.js, or manually: node minecraft-plugin/gen-pack.js
// Outputs the SHA-1 of the ZIP; put that hash (and the hosted URL) in staff.txt as:
//   #packurl=https://treehost.online/res/staff-pack.zip
//   #packhash=<sha1>
// The plugin reads these and applies the pack to staff on join.

const fs     = require('fs');
const path   = require('path');
const zlib   = require('zlib');
const crypto = require('crypto');

// ── CRC-32 (used by both PNG and ZIP) ─────────────────────────────────────────
const CRC_TAB = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c;
  }
  return t;
})();
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TAB[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

// ── Minimal PNG encoder ───────────────────────────────────────────────────────
function pngChunk(type, data) {
  const t   = Buffer.from(type, 'ascii');
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(Buffer.concat([t, data])));
  return Buffer.concat([len, t, data, crc]);
}
function buildPNG(w, h, pixBuf) {
  const rows = [];
  for (let y = 0; y < h; y++) {
    const row = Buffer.alloc(1 + w * 4);
    row[0] = 0; // filter: None
    pixBuf.copy(row, 1, y * w * 4, (y + 1) * w * 4);
    rows.push(row);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 6; // 8-bit RGBA
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', zlib.deflateSync(Buffer.concat(rows), { level: 9 })),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

// ── Minimal ZIP builder (STORED entries, no compression) ─────────────────────
function buildZip(entries) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const { name, data } of entries) {
    const n   = Buffer.from(name, 'utf8');
    const crc = crc32(data);
    // Local file header
    const lh = Buffer.alloc(30 + n.length);
    lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4);
    lh.writeUInt16LE(0, 6); lh.writeUInt16LE(0, 8); // flags, STORED
    lh.writeUInt32LE(crc, 14);
    lh.writeUInt32LE(data.length, 18); lh.writeUInt32LE(data.length, 22);
    lh.writeUInt16LE(n.length, 26); n.copy(lh, 30);
    // Central directory entry
    const cd = Buffer.alloc(46 + n.length);
    cd.writeUInt32LE(0x02014b50, 0); cd.writeUInt16LE(20, 4); cd.writeUInt16LE(20, 6);
    cd.writeUInt16LE(0, 8); cd.writeUInt16LE(0, 10);
    cd.writeUInt32LE(crc, 16);
    cd.writeUInt32LE(data.length, 20); cd.writeUInt32LE(data.length, 24);
    cd.writeUInt16LE(n.length, 28);
    cd.writeUInt32LE(offset, 42); n.copy(cd, 46);
    locals.push(Buffer.concat([lh, data]));
    centrals.push(cd);
    offset += lh.length + data.length;
  }
  const cdBuf = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8); eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cdBuf.length, 12); eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cdBuf, eocd]);
}

// ── Pixel canvas (256×256 RGBA) ───────────────────────────────────────────────
const IW = 256, IH = 256;
const pix = Buffer.alloc(IW * IH * 4, 0); // transparent

function rgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [n >> 16 & 0xff, n >> 8 & 0xff, n & 0xff];
}
function fill(x, y, w, h, hex, a = 255) {
  const [r, g, b] = rgb(hex);
  for (let dy = 0; dy < h; dy++) for (let dx = 0; dx < w; dx++) {
    const xi = x + dx, yi = y + dy;
    if (xi < 0 || xi >= IW || yi < 0 || yi >= IH) continue;
    const i = (yi * IW + xi) * 4;
    pix[i] = r; pix[i+1] = g; pix[i+2] = b; pix[i+3] = a;
  }
}

// ── Draw the generic_54.png texture ──────────────────────────────────────────
// Visible area: 176 × 222 (for 6-row chest — all our menus are 54-slot)
// Slot positions (slot background, 18×18):
//   Container: (7 + col*18,  17 + row*18)  rows 0-5, cols 0-8
//   Player inv: (7 + col*18, 139 + row*18) rows 0-2
//   Hotbar:     (7 + col*18, 197)

// Background
fill(0, 0, 176, 222, '#0d1810');

// Outer border — Tree Host green, 2px
fill(0,   0,   176, 2,   '#46c37b');
fill(0,   220, 176, 2,   '#46c37b');
fill(0,   0,   2,   222, '#46c37b');
fill(174, 0,   2,   222, '#46c37b');

// Inner border ring — dim green, 1px
fill(2,   2,   172, 1,   '#1f3a28');
fill(2,   219, 172, 1,   '#1f3a28');
fill(2,   2,   1,   218, '#1f3a28');
fill(173, 2,   1,   218, '#1f3a28');

// Top accent bar — 3px, fades right from #7beaa6 → transparent
for (let x = 3; x < 173; x++) {
  const t = (x - 3) / 170;
  const a = Math.max(0, Math.round(240 * (1 - t)));
  const r = Math.round(0x7b + (0x46 - 0x7b) * t);
  const g = Math.round(0xea + (0xc3 - 0xea) * t);
  const b = Math.round(0xa6 + (0x7b - 0xa6) * t);
  for (let dy = 0; dy < 3; dy++) {
    const i = ((3 + dy) * IW + x) * 4;
    pix[i] = r; pix[i+1] = g; pix[i+2] = b; pix[i+3] = a;
  }
}

// Panel inner bevel — subtle depth
fill(3, 6, 170, 1, '#1a3020'); // top bright
fill(3, 6, 1, 214, '#1a3020'); // left bright
fill(3, 218, 170, 1, '#070f09'); // bottom dark
fill(172, 6, 1, 213, '#070f09'); // right dark

// Header area — slightly lighter strip for the title row (y=3 to y=16)
fill(3, 6, 170, 11, '#0f1e13');

// Chest slot area background (y=17 to y=124)
fill(3, 17, 170, 108, '#0c1810');

// Inventory section background — distinct shade (y=132 to y=221)
fill(3, 132, 170, 87, '#0b1a0e');

// Divider — chest / inventory separator
fill(7, 129, 162, 1, '#070f09');
fill(7, 130, 162, 1, '#060d09');
fill(7, 131, 162, 1, '#1a3020');

// Hotbar separator
fill(7, 194, 162, 1, '#070f09');
fill(7, 195, 162, 1, '#1a3020');

// ── Slot recess helper ────────────────────────────────────────────────────────
function slot(sx, sy) {
  fill(sx,    sy,    18, 18, '#070e08');        // fill
  fill(sx,    sy,    18,  1, '#030604');        // top shadow
  fill(sx,    sy,     1, 18, '#030604');        // left shadow
  fill(sx,    sy+17, 18,  1, '#121e13');        // bottom highlight
  fill(sx+17, sy,     1, 18, '#121e13');        // right highlight
}

// Container slots — 9 cols × 6 rows
for (let row = 0; row < 6; row++)
  for (let col = 0; col < 9; col++)
    slot(7 + col * 18, 17 + row * 18);

// Player inventory — 9 cols × 3 rows
for (let row = 0; row < 3; row++)
  for (let col = 0; col < 9; col++)
    slot(7 + col * 18, 139 + row * 18);

// Hotbar — 9 cols
for (let col = 0; col < 9; col++)
  slot(7 + col * 18, 197);

// ── Pack files ────────────────────────────────────────────────────────────────
// pack_format alone makes every newer client flag the pack as outdated; the ranges declare it works on all of them
// (supported_formats: 1.20.2-1.21.8, min_format/max_format: 1.21.9+). Older clients ignore fields they don't know.
const meta = Buffer.from(JSON.stringify({
  pack: {
    pack_format: 15,
    supported_formats: { min_inclusive: 4, max_inclusive: 1000 },
    min_format: 4,
    max_format: 1000,
    description: 'Tree Host Staff — custom staff menu',
  },
}));

const png = buildPNG(IW, IH, pix);

const zip = buildZip([
  { name: 'pack.mcmeta', data: meta },
  { name: 'assets/minecraft/textures/gui/container/generic_54.png', data: png },
]);

// ── Write output ─────────────────────────────────────────────────────────────
const outDir = path.join(__dirname, '..', 'public', 'res');
fs.mkdirSync(outDir, { recursive: true });

fs.writeFileSync(path.join(outDir, 'staff-pack.zip'), zip);

const sha1 = crypto.createHash('sha1').update(zip).digest('hex');
fs.writeFileSync(path.join(outDir, 'staff-pack.sha1'), sha1);

console.log(`Pack: staff-pack.zip (${zip.length} bytes, SHA-1 ${sha1})`);
module.exports = { sha1 };
