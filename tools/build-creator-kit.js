#!/usr/bin/env node
'use strict';
// Builds the generated parts of the creator kit (creator-kit/, downloaded by creators from their dashboard) with a
// local Chrome (headless, over the DevTools protocol). No npm packages, like the rest of Tree Host.
//   - cards/end-card-1920x1080.png and cards/end-card-vertical-1080x1920.png from tools/kit-end-card.html
//   - cards/qr-end-screen-1920x1080 and -vertical-1080x1920 (.png, and a 6-second .mp4 with ffmpeg) from
//     tools/kit-qr-end-card.html: the last seconds of an ad, a QR code to the launch fund (/contribute)
//   - screenshots/website-*.png of the live site (SITE=https://... overrides the address)
//   - broll 05-website-scroll and 06-pricing clips (16x9 and 9x16): a scroll down the live site, needs ffmpeg;
//     NO_VIDEO=1 skips them
// Usage: node tools/build-creator-kit.js        CHROME=/path/to/chrome overrides where Chrome is looked for.

const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const KIT = path.join(__dirname, '..', 'creator-kit');
const SITE = (process.env.SITE || 'https://demo.treehost.online').replace(/\/$/, '');
const CARD = `file:///${path.join(__dirname, 'kit-end-card.html').replace(/\\/g, '/')}`;
const QR_CARD = `file:///${path.join(__dirname, 'kit-qr-end-card.html').replace(/\\/g, '/')}`;
const SHOTS = [
  ['website-home.png', '/'],
  ['website-pricing.png', '/pricing'],
  ['website-features.png', '/features'],
];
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

const port = 9400 + Math.floor(Math.random() * 400);
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'th-kit-'));
const proc = spawn(chrome, ['--headless=new', '--disable-gpu', '--hide-scrollbars', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, 'about:blank']);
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
  const shot = async (url, file, width, height, wait) => {
    await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
    await send('Page.navigate', { url });
    await sleep(wait);
    // Scroll-in animations: show everything, as a visitor who scrolled would see it.
    await send('Runtime.evaluate', { expression: "document.querySelectorAll('.reveal').forEach((e) => e.classList.add('in', 'visible', 'shown')); window.scrollTo(0, 0)" });
    await sleep(600);
    const r = await send('Page.captureScreenshot', { format: 'png' });
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, Buffer.from(r.data, 'base64'));
    console.log(`Wrote ${path.relative(process.cwd(), file)}`);
  };
  await send('Page.enable');
  await shot(`${CARD}?v=h`, path.join(KIT, 'cards', 'end-card-1920x1080.png'), 1920, 1080, 1200);
  await shot(`${CARD}?v=v`, path.join(KIT, 'cards', 'end-card-vertical-1080x1920.png'), 1080, 1920, 1200);
  // The QR end screen (launch fund), as images and 6-second videos (fade in, silent audio track for editors).
  for (const [v, name, w, h] of [['h', 'qr-end-screen-1920x1080', 1920, 1080], ['v', 'qr-end-screen-vertical-1080x1920', 1080, 1920]]) {
    const png = path.join(KIT, 'cards', `${name}.png`);
    await shot(`${QR_CARD}?v=${v}`, png, w, h, 1200);
    if (process.env.NO_VIDEO) continue;
    const mp4 = png.replace(/\.png$/, '.mp4');
    require('child_process').execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-loop', '1', '-framerate', '30', '-i', png, '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo',
      '-t', '6', '-vf', 'fade=t=in:st=0:d=0.5,format=yuv420p', '-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-c:a', 'aac', '-shortest', '-movflags', '+faststart', mp4]);
    console.log(`Wrote ${path.relative(process.cwd(), mp4)}`);
  }
  for (const [name, p] of SHOTS) await shot(SITE + p, path.join(KIT, 'screenshots', name), 1440, 900, 3500);

  // B-roll of the website: a smooth scroll down the live page, one screenshot per frame, encoded with ffmpeg.
  const scrollClip = async (url, file, width, height, seconds) => {
    const frames = fs.mkdtempSync(path.join(os.tmpdir(), 'th-kit-frames-'));
    await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < height });
    await send('Page.navigate', { url });
    await sleep(3500);
    await send('Runtime.evaluate', { expression: "document.querySelectorAll('.reveal').forEach((e) => e.classList.add('in', 'visible', 'shown'))" });
    const { result } = await send('Runtime.evaluate', { expression: 'document.documentElement.scrollHeight - innerHeight', returnByValue: true });
    const total = 30 * seconds;
    for (let i = 0; i < total; i++) {
      const t = i / (total - 1);
      const eased = t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2; // ease in and out
      await send('Runtime.evaluate', { expression: `window.scrollTo(0, ${Math.round(eased * result.value)})` });
      const r = await send('Page.captureScreenshot', { format: 'jpeg', quality: 92 });
      fs.writeFileSync(path.join(frames, `f${String(i).padStart(4, '0')}.jpg`), Buffer.from(r.data, 'base64'));
    }
    await new Promise((resolve, reject) => {
      const ff = spawn('ffmpeg', ['-loglevel', 'error', '-y', '-framerate', '30', '-i', path.join(frames, 'f%04d.jpg'), '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '20', '-movflags', '+faststart', file]);
      ff.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`ffmpeg failed for ${file}`))));
      ff.on('error', reject);
    });
    fs.rmSync(frames, { recursive: true, force: true });
    console.log(`Wrote ${path.relative(process.cwd(), file)}`);
  };
  if (process.env.NO_VIDEO !== '1') {
    await scrollClip(`${SITE}/`, path.join(KIT, 'broll', '16x9', '05-website-scroll.mp4'), 1920, 1080, 14);
    await scrollClip(`${SITE}/pricing`, path.join(KIT, 'broll', '16x9', '06-pricing.mp4'), 1920, 1080, 8);
    await scrollClip(`${SITE}/`, path.join(KIT, 'broll', '9x16', '05-website-scroll-vertical.mp4'), 1080, 1920, 14);
    await scrollClip(`${SITE}/pricing`, path.join(KIT, 'broll', '9x16', '06-pricing-vertical.mp4'), 1080, 1920, 8);
  }
  ws.close();
  proc.kill();
  setTimeout(() => { try { fs.rmSync(profile, { recursive: true, force: true }); } catch {} }, 500);
})().catch((e) => {
  console.error(e.message);
  proc.kill();
  process.exit(1);
});
