'use strict';
// The image in a creator link's preview (1200 x 630): "<name> × Tree Host", Official Tree Host Creator, their role,
// channel picture (or Minecraft head), handle, subscribers, link and viewer discount. Drawn without image packages:
// the background and the font come from tools/build-creator-card.js (src/card-assets), the rest is plain pixel work
// here, written out by src/png.js.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const png = require('./png');

const ASSETS = path.join(__dirname, 'card-assets');
// Where things go: matches the empty spaces in tools/creator-card.html.
const LAYOUT = {
  name: { x: 70, baseline: 212, maxWidth: 640, sizes: [96, 84, 72, 62, 52] },
  role: { x: 70, y: 340, h: 48, size: 24, statSize: 26 },
  cta: { x: 70, y: 418, w: 640, h: 104, r: 20, link: 34, deal: 24 },
  avatar: { cx: 960, cy: 248, r: 148, ring: 7, gap: 5 },
  badge: { size: 100, r: 22 },
  handle: { cx: 960, baseline: 468, size: 28, maxWidth: 380 },
  platform: { cx: 960, baseline: 502, size: 22 },
};

let base = null, font = null;
function load() {
  if (base) return;
  base = png.decode(fs.readFileSync(path.join(ASSETS, 'creator-card-base.png')));
  const f = JSON.parse(fs.readFileSync(path.join(ASSETS, 'card-font.json'), 'utf8'));
  font = {};
  for (const [size, s] of Object.entries(f.sizes)) font[size] = { ...s, alpha: zlib.inflateSync(Buffer.from(s.alpha, 'base64')) };
}

const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];

function blend(img, x, y, [r, g, b], a) {
  if (a <= 0 || x < 0 || y < 0 || x >= img.width || y >= img.height) return;
  const o = (y * img.width + x) * 4;
  const k = Math.min(1, a);
  img.data[o] += (r - img.data[o]) * k;
  img.data[o + 1] += (g - img.data[o + 1]) * k;
  img.data[o + 2] += (b - img.data[o + 2]) * k;
}

const glyphOf = (f, ch) => f.glyphs[ch.codePointAt(0)] || f.glyphs[63]; // unknown characters print as ?
/** Text width in pixels, with extra letter spacing. */
function measure(text, size, spacing = 0) {
  const f = font[size];
  let w = 0;
  for (const ch of text) w += glyphOf(f, ch)[3] + spacing;
  return w - (text ? spacing : 0);
}
/** The text cut to fit maxWidth, ending in "…" when it was cut. */
function fit(text, size, maxWidth, spacing = 0) {
  if (measure(text, size, spacing) <= maxWidth) return text;
  const chars = [...text];
  while (chars.length && measure(`${chars.join('').trimEnd()}…`, size, spacing) > maxWidth) chars.pop();
  return `${chars.join('').trimEnd()}…`;
}
function drawText(img, text, size, x, baseline, color, spacing = 0) {
  const f = font[size];
  const rgb = hex(color);
  let pen = x;
  for (const ch of text) {
    const [gx, gy, cw, adv] = glyphOf(f, ch);
    const left = Math.round(pen) - f.pad;
    const top = baseline - f.ascent - f.pad;
    for (let yy = 0; yy < f.cellH; yy++) {
      for (let xx = 0; xx < cw; xx++) {
        const a = f.alpha[(gy + yy) * f.width + gx + xx];
        if (a) blend(img, left + xx, top + yy, rgb, a / 255);
      }
    }
    pen += adv + spacing;
  }
  return pen;
}
const drawCentered = (img, text, size, cx, baseline, color) => drawText(img, text, size, cx - measure(text, size) / 2, baseline, color);

/** How much of pixel (px, py) is inside a rounded rectangle (0 to 1, smoothed at the edge). */
function coverage(px, py, x, y, w, h, r) {
  const cx = Math.min(Math.max(px, x + r), x + w - r);
  const cy = Math.min(Math.max(py, y + r), y + h - r);
  const d = Math.hypot(px - cx, py - cy) - r;
  return Math.max(0, Math.min(1, 0.5 - d));
}
const circle = (px, py, cx, cy, r) => Math.max(0, Math.min(1, r + 0.5 - Math.hypot(px - cx, py - cy)));
function fillRound(img, x, y, w, h, r, color, alpha) {
  const rgb = hex(color);
  for (let py = Math.floor(y) - 1; py <= y + h + 1; py++) {
    for (let px = Math.floor(x) - 1; px <= x + w + 1; px++) blend(img, px, py, rgb, coverage(px + 0.5, py + 0.5, x, y, w, h, r) * alpha);
  }
}
function ringRound(img, x, y, w, h, r, t, color, alpha) {
  const rgb = hex(color);
  for (let py = Math.floor(y) - 1; py <= y + h + 1; py++) {
    for (let px = Math.floor(x) - 1; px <= x + w + 1; px++) {
      const c = coverage(px + 0.5, py + 0.5, x, y, w, h, r) - coverage(px + 0.5, py + 0.5, x + t, y + t, w - 2 * t, h - 2 * t, Math.max(0, r - t));
      blend(img, px, py, rgb, c * alpha);
    }
  }
}
function fillCircle(img, cx, cy, r, color, alpha) {
  const rgb = hex(color);
  for (let py = Math.floor(cy - r - 1); py <= cy + r + 1; py++) {
    for (let px = Math.floor(cx - r - 1); px <= cx + r + 1; px++) blend(img, px, py, rgb, circle(px + 0.5, py + 0.5, cx, cy, r) * alpha);
  }
}
/** A soft light in the role's color behind the picture. */
function glow(img, cx, cy, r, color, alpha) {
  const rgb = hex(color);
  for (let py = Math.max(0, Math.floor(cy - r)); py < Math.min(img.height, cy + r); py++) {
    for (let px = Math.max(0, Math.floor(cx - r)); px < Math.min(img.width, cx + r); px++) {
      const t = 1 - Math.hypot(px - cx, py - cy) / r;
      if (t > 0) blend(img, px, py, rgb, t * t * alpha);
    }
  }
}
/** Bilinear sample of a decoded image at (x, y): [r, g, b, a]. */
function sample(src, x, y) {
  const x0 = Math.max(0, Math.min(src.width - 1, Math.floor(x))), y0 = Math.max(0, Math.min(src.height - 1, Math.floor(y)));
  const x1 = Math.min(src.width - 1, x0 + 1), y1 = Math.min(src.height - 1, y0 + 1);
  const fx = Math.max(0, Math.min(1, x - x0)), fy = Math.max(0, Math.min(1, y - y0));
  const out = [0, 0, 0, 0];
  for (let k = 0; k < 4; k++) {
    const a = src.data[(y0 * src.width + x0) * 4 + k], b = src.data[(y0 * src.width + x1) * 4 + k];
    const c = src.data[(y1 * src.width + x0) * 4 + k], d = src.data[(y1 * src.width + x1) * 4 + k];
    out[k] = (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy;
  }
  return out;
}
/** A photo cropped to a circle (center crop, smooth scaling). */
function drawCircleImage(img, src, cx, cy, r) {
  const side = Math.min(src.width, src.height);
  const sx = (src.width - side) / 2, sy = (src.height - side) / 2, s = side / (2 * r);
  for (let py = Math.floor(cy - r - 1); py <= cy + r + 1; py++) {
    for (let px = Math.floor(cx - r - 1); px <= cx + r + 1; px++) {
      const cov = circle(px + 0.5, py + 0.5, cx, cy, r);
      if (!cov) continue;
      // 2 x 2 samples per pixel: a downscaled photo stays smooth.
      const acc = [0, 0, 0, 0];
      for (const [ox, oy] of [[0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75]]) {
        const v = sample(src, sx + (px - (cx - r) + ox) * s - 0.5, sy + (py - (cy - r) + oy) * s - 0.5);
        for (let k = 0; k < 4; k++) acc[k] += v[k] / 4;
      }
      blend(img, px, py, [acc[0], acc[1], acc[2]], cov * (acc[3] / 255));
    }
  }
}
/** A Minecraft head (pixel art) scaled into a box with nearest-pixel scaling, keeping its proportions. */
function drawPixelImage(img, src, x, y, w, h) {
  const s = Math.min(w / src.width, h / src.height);
  const dw = Math.round(src.width * s), dh = Math.round(src.height * s);
  const ox = Math.round(x + (w - dw) / 2), oy = Math.round(y + (h - dh) / 2); // whole pixels
  for (let yy = 0; yy < dh; yy++) {
    for (let xx = 0; xx < dw; xx++) {
      const sx = Math.min(src.width - 1, Math.floor(xx / s)), sy = Math.min(src.height - 1, Math.floor(yy / s));
      const o = (sy * src.width + sx) * 4;
      blend(img, ox + xx, oy + yy, [src.data[o], src.data[o + 1], src.data[o + 2]], src.data[o + 3] / 255);
    }
  }
}

/**
 * The card as a PNG. d: { name, role, color, link, deal, handle, platform, stat, avatar, head } — color is the
 * role's hex color; avatar (their channel picture) and head (Minecraft head) are decoded images or null.
 */
function render(d) {
  load();
  const img = { width: base.width, height: base.height, data: Buffer.from(base.data) };
  const L = LAYOUT;
  // Name: as big as fits on one line, cut with "…" at the smallest size.
  const size = L.name.sizes.find((s) => measure(d.name, s) <= L.name.maxWidth) || L.name.sizes[L.name.sizes.length - 1];
  drawText(img, fit(d.name, size, L.name.maxWidth), size, L.name.x, L.name.baseline, '#ffffff');
  // Role pill in the platform's color, and their audience next to it.
  const roleText = String(d.role).toUpperCase();
  const pw = measure(roleText, L.role.size, 2) + 40;
  fillRound(img, L.role.x, L.role.y, pw, L.role.h, L.role.h / 2, d.color, 0.18);
  ringRound(img, L.role.x, L.role.y, pw, L.role.h, L.role.h / 2, 2, d.color, 0.8);
  drawText(img, roleText, L.role.size, L.role.x + 20, L.role.y + 33, d.color, 2);
  if (d.stat) drawText(img, fit(d.stat, L.role.statSize, L.name.maxWidth - pw - 20), L.role.statSize, L.role.x + pw + 18, L.role.y + 34, '#b9c9bf');
  // The link and discount in a box: the thing to do.
  const C = L.cta;
  fillRound(img, C.x, C.y, C.w, C.h, C.r, '#46c37b', 0.12);
  ringRound(img, C.x, C.y, C.w, C.h, C.r, 2, '#7beaa6', 0.55);
  const linkBase = d.deal ? C.y + 48 : C.y + 64;
  // A long link gets a smaller size before it's cut.
  const room = (sz) => C.w - 52 - measure('→', sz) - 12;
  const ls = [C.link, 30, 28, 26].find((sz) => measure(d.link, sz) <= room(sz)) || 26;
  const arrowEnd = drawText(img, '→', ls, C.x + 26, linkBase, '#7beaa6');
  drawText(img, fit(d.link, ls, room(ls)), ls, arrowEnd + 12, linkBase, '#ffffff');
  if (d.deal) drawText(img, fit(d.deal, C.deal, C.w - 52), C.deal, C.x + 26, C.y + 84, '#8ff0b5');
  // Their picture in a circle with a ring and glow of their role's color.
  const A = L.avatar;
  glow(img, A.cx, A.cy, A.r * 1.9, d.color, 0.32);
  fillCircle(img, A.cx, A.cy, A.r + A.gap + A.ring, d.color, 1);
  fillCircle(img, A.cx, A.cy, A.r + A.gap, '#07100b', 1);
  if (d.avatar) drawCircleImage(img, d.avatar, A.cx, A.cy, A.r);
  else {
    fillCircle(img, A.cx, A.cy, A.r, '#12261a', 1);
    if (d.head) drawPixelImage(img, d.head, A.cx - A.r * 0.68, A.cy - A.r * 0.7, A.r * 1.36, A.r * 1.36);
    else {
      fillCircle(img, A.cx, A.cy, A.r, d.color, 0.22);
      const initial = ([...d.name.trim()][0] || '?').toUpperCase();
      drawCentered(img, initial, 96, A.cx, A.cy + 34, '#ffffff');
    }
  }
  // With both a channel picture and a Minecraft name, the head sits on the picture's corner like a badge.
  if (d.avatar && d.head) {
    const B = L.badge, bx = A.cx + A.r * 0.62, by = A.cy + A.r * 0.5;
    fillRound(img, bx - 5, by - 5, B.size + 10, B.size + 10, B.r + 4, '#07100b', 1);
    fillRound(img, bx, by, B.size, B.size, B.r, '#12261a', 1);
    ringRound(img, bx, by, B.size, B.size, B.r, 3, d.color, 0.95);
    drawPixelImage(img, d.head, bx + 12, by + 10, B.size - 24, B.size - 24);
  }
  if (d.handle) drawCentered(img, fit(d.handle, L.handle.size, L.handle.maxWidth), L.handle.size, L.handle.cx, L.handle.baseline, '#ffffff');
  if (d.platform) drawCentered(img, d.platform, L.platform.size, L.platform.cx, L.platform.baseline, '#9fb6a8');
  return png.encode(img);
}

module.exports = { render, decodeImage: png.decode };
