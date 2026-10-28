#!/usr/bin/env node
'use strict';
// Builds what the server needs to draw creator link cards (src/creator-card.js) without any image packages:
//   src/card-assets/creator-card-base.png  the card's background (tools/creator-card.html), 1200 x 630
//   src/card-assets/card-font.json         the font, drawn once per size by Chrome: each glyph's alpha, deflated
// Run it again after changing tools/creator-card.html or the sizes below. Usage: node tools/build-creator-card.js
// CHROME=/path/to/chrome overrides where Chrome is looked for.

const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');

const SRC = path.join(__dirname, 'creator-card.html');
const OUT = path.join(__dirname, '..', 'src', 'card-assets');
const SIZES = [96, 84, 72, 62, 52, 34, 30, 28, 26, 24, 22];
// Printable ASCII and Latin-1 (accents), plus the ellipsis for names that don't fit and the arrow before the link.
const CHARS = [...Array.from({ length: 95 }, (_, i) => 32 + i), ...Array.from({ length: 96 }, (_, i) => 160 + i), 0x2026, 0x2192];

const CHROMES = [
  process.env.CHROME,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
].filter(Boolean);
const chrome = CHROMES.find((c) => fs.existsSync(c));
if (!chrome) {
  console.error('Chrome not found. Set CHROME=/path/to/chrome.');
  process.exit(1);
}

// Runs in the page: draws every glyph of every size into one alpha sheet per size.
const ATLAS = `(() => {
  const SIZES = ${JSON.stringify(SIZES)}, CHARS = ${JSON.stringify(CHARS)};
  const out = {};
  for (const size of SIZES) {
    const c = document.createElement('canvas');
    const ctx = c.getContext('2d');
    const font = '700 ' + size + 'px "Segoe UI", system-ui, sans-serif';
    ctx.font = font;
    const m = ctx.measureText('Hgjy');
    const ascent = Math.ceil(m.fontBoundingBoxAscent), descent = Math.ceil(m.fontBoundingBoxDescent);
    const pad = Math.ceil(size * 0.2), cellH = ascent + descent + pad * 2, W = 2048;
    const glyphs = {};
    let x = 0, y = 0;
    for (const cp of CHARS) {
      const ch = String.fromCodePoint(cp);
      const adv = ctx.measureText(ch).width;
      const cw = Math.ceil(adv) + pad * 2;
      if (x + cw > W) { x = 0; y += cellH; }
      glyphs[cp] = [x, y, cw, Math.round(adv * 100) / 100];
      x += cw;
    }
    c.width = W; c.height = y + cellH;
    ctx.font = font; ctx.fillStyle = '#fff'; ctx.textBaseline = 'alphabetic';
    for (const cp of CHARS) { const g = glyphs[cp]; ctx.fillText(String.fromCodePoint(cp), g[0] + pad, g[1] + pad + ascent); }
    const px = ctx.getImageData(0, 0, c.width, c.height).data;
    let bin = '';
    for (let i = 3; i < px.length; i += 4) bin += String.fromCharCode(px[i]);
    out[size] = { ascent, descent, pad, cellH, width: c.width, height: c.height, glyphs, alpha: btoa(bin) };
  }
  return JSON.stringify(out);
})()`;

const port = 9400 + Math.floor(Math.random() * 400);
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'th-card-'));
const proc = spawn(chrome, ['--headless=new', '--disable-gpu', '--force-color-profile=srgb', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, 'about:blank']);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  let target;
  for (let i = 0; i < 100 && !target; i++) {
    await sleep(200);
    try { target = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === 'page'); } catch {}
  }
  if (!target) throw new Error('Chrome did not start');
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let id = 0;
  const pending = {};
  ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pending[d.id]) { pending[d.id](d.result); delete pending[d.id]; } };
  const send = (method, params = {}) => new Promise((r) => { pending[++id] = r; ws.send(JSON.stringify({ id, method, params })); });
  await send('Emulation.setDeviceMetricsOverride', { width: 1200, height: 630, deviceScaleFactor: 1, mobile: false });
  await send('Page.enable');
  await send('Page.navigate', { url: `file:///${SRC.replace(/\\/g, '/')}` });
  await sleep(1500);
  fs.mkdirSync(OUT, { recursive: true });
  const shot = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(OUT, 'creator-card-base.png'), Buffer.from(shot.data, 'base64'));

  const r = await send('Runtime.evaluate', { expression: ATLAS, returnByValue: true });
  if (!r.result || typeof r.result.value !== 'string') throw new Error(`font sheet failed: ${JSON.stringify(r.exceptionDetails || r).slice(0, 300)}`);
  const atlas = JSON.parse(r.result.value);
  for (const size of Object.keys(atlas)) {
    atlas[size].alpha = zlib.deflateSync(Buffer.from(atlas[size].alpha, 'base64'), { level: 9 }).toString('base64');
  }
  fs.writeFileSync(path.join(OUT, 'card-font.json'), JSON.stringify({ font: 'Segoe UI Bold', sizes: atlas }));
  for (const f of ['creator-card-base.png', 'card-font.json']) console.log(`Wrote src/card-assets/${f} (${Math.round(fs.statSync(path.join(OUT, f)).size / 1024)} KB)`);
  ws.close();
  proc.kill();
  await sleep(1000);
  try { fs.rmSync(profile, { recursive: true, force: true }); } catch {}
})().catch((e) => {
  console.error(e.message);
  proc.kill();
  process.exit(1);
});
