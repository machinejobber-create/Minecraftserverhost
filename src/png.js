'use strict';
// Reading and writing PNG images without dependencies, for the creator link cards (src/creator-card.js).
// decode: 8-bit greyscale, RGB, RGBA, grey+alpha and palette images (1/2/4/8-bit), not interlaced. encode: RGBA.
const zlib = require('zlib');
const { crc32 } = require('./zip');

const SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** { width, height, data: RGBA Buffer } or null when the image isn't one this reader handles. */
function decode(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 33 || !buf.subarray(0, 8).equals(SIG)) return null;
  let pos = 8;
  let width = 0, height = 0, depth = 0, type = 0, interlace = 0, palette = null, trns = null;
  const idat = [];
  while (pos + 8 <= buf.length) {
    const len = buf.readUInt32BE(pos);
    const kind = buf.toString('latin1', pos + 4, pos + 8);
    const body = buf.subarray(pos + 8, pos + 8 + len);
    pos += 12 + len;
    if (kind === 'IHDR') {
      width = body.readUInt32BE(0); height = body.readUInt32BE(4);
      depth = body[8]; type = body[9]; interlace = body[12];
    } else if (kind === 'PLTE') palette = body;
    else if (kind === 'tRNS') trns = body;
    else if (kind === 'IDAT') idat.push(body);
    else if (kind === 'IEND') break;
  }
  if (!width || !height || width * height > 4096 * 4096 || interlace) return null;
  const channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[type];
  if (!channels || (type !== 3 && depth !== 8) || (type === 3 && ![1, 2, 4, 8].includes(depth))) return null;
  let raw;
  try { raw = zlib.inflateSync(Buffer.concat(idat)); } catch { return null; }
  const bpp = Math.max(1, (channels * depth) >> 3); // bytes per pixel, for the filters
  const stride = Math.ceil((width * channels * depth) / 8);
  if (raw.length < height * (stride + 1)) return null;
  const px = Buffer.alloc(height * stride);
  for (let y = 0; y < height; y++) {
    const f = raw[y * (stride + 1)];
    const src = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    const row = px.subarray(y * stride, (y + 1) * stride);
    const prev = y ? px.subarray((y - 1) * stride, y * stride) : null;
    for (let i = 0; i < stride; i++) {
      const a = i >= bpp ? row[i - bpp] : 0;
      const b = prev ? prev[i] : 0;
      const c = prev && i >= bpp ? prev[i - bpp] : 0;
      let v = src[i];
      if (f === 1) v += a;
      else if (f === 2) v += b;
      else if (f === 3) v += (a + b) >> 1;
      else if (f === 4) {
        const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
        v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      row[i] = v & 255;
    }
  }
  const out = Buffer.alloc(width * height * 4);
  for (let y = 0; y < height; y++) {
    const row = px.subarray(y * stride, (y + 1) * stride);
    for (let x = 0; x < width; x++) {
      const o = (y * width + x) * 4;
      if (type === 3) {
        const i = depth === 8 ? row[x] : (row[(x * depth) >> 3] >> (8 - depth - ((x * depth) & 7))) & ((1 << depth) - 1);
        out[o] = palette ? palette[i * 3] : 0; out[o + 1] = palette ? palette[i * 3 + 1] : 0; out[o + 2] = palette ? palette[i * 3 + 2] : 0;
        out[o + 3] = trns && i < trns.length ? trns[i] : 255;
      } else if (type === 0 || type === 4) {
        const g = row[x * channels];
        out[o] = out[o + 1] = out[o + 2] = g;
        out[o + 3] = type === 4 ? row[x * 2 + 1] : 255;
      } else {
        out[o] = row[x * channels]; out[o + 1] = row[x * channels + 1]; out[o + 2] = row[x * channels + 2];
        out[o + 3] = type === 6 ? row[x * 4 + 3] : 255;
      }
    }
  }
  return { width, height, data: out };
}

function chunk(kind, body) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(body.length);
  const kb = Buffer.from(kind, 'latin1');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([kb, body])));
  return Buffer.concat([len, kb, body, crc]);
}

/** An RGBA image as an opaque RGB PNG (the cards have no transparency). Each row gets the Sub or Up filter, whichever packs smaller. */
function encode({ width, height, data }) {
  const stride = width * 3;
  const raw = Buffer.alloc(height * (stride + 1));
  const cur = Buffer.alloc(stride), prev = Buffer.alloc(stride), sub = Buffer.alloc(stride), up = Buffer.alloc(stride);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const s = (y * width + x) * 4;
      cur[x * 3] = data[s]; cur[x * 3 + 1] = data[s + 1]; cur[x * 3 + 2] = data[s + 2];
    }
    let sumSub = 0, sumUp = 0;
    for (let i = 0; i < stride; i++) {
      sub[i] = (cur[i] - (i >= 3 ? cur[i - 3] : 0)) & 255;
      up[i] = (cur[i] - prev[i]) & 255;
      sumSub += sub[i] < 128 ? sub[i] : 256 - sub[i];
      sumUp += up[i] < 128 ? up[i] : 256 - up[i];
    }
    const o = y * (stride + 1);
    raw[o] = sumUp < sumSub ? 2 : 1;
    (sumUp < sumSub ? up : sub).copy(raw, o + 1);
    cur.copy(prev);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; ihdr[9] = 2; // 8-bit RGB
  return Buffer.concat([SIG, chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 6 })), chunk('IEND', Buffer.alloc(0))]);
}

module.exports = { decode, encode };
