// Renders every graphic in studio.html to a 1920x1080 MP4 (frame by frame, so motion is perfectly smooth), plus the
// transparent PNG overlays.   node render.js [scene-id ...]
const { spawn, execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const FPS = 30;
const DIR = __dirname;
const OUT = path.join(DIR, '..', 'clips');
const TMP = path.join(DIR, 'tmp');
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const only = process.argv.slice(2);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
fs.mkdirSync(OUT, { recursive: true });
fs.mkdirSync(path.join(OUT, 'overlays'), { recursive: true });

(async () => {
  const chrome = spawn(CHROME, ['--headless=new', '--remote-debugging-port=9361', '--hide-scrollbars', '--allow-file-access-from-files',
    `--user-data-dir=${path.join(TMP, 'chrome')}`, '--window-size=1920,1080', 'about:blank'], { stdio: 'ignore' });
  let ws;
  for (let i = 0; i < 60 && !ws; i++) {
    await sleep(250);
    try {
      const page = (await (await fetch('http://127.0.0.1:9361/json')).json()).find((t) => t.type === 'page');
      if (page) ws = new WebSocket(page.webSocketDebuggerUrl);
    } catch {}
  }
  await new Promise((r) => (ws.onopen = r));
  let id = 0;
  const pending = new Map();
  ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); } };
  const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
  const js = async (expr) => {
    const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
    if (r.result.exceptionDetails) throw new Error(`${expr}: ${JSON.stringify(r.result.exceptionDetails).slice(0, 400)}`);
    return r.result.result.value;
  };
  await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: 'file:///' + path.join(DIR, 'studio.html').replace(/\\/g, '/') });
  await sleep(1500);
  // Scene lengths from the narration (build.py writes durs.json); PREVIEW="sid@t,sid@t" saves single stills instead.
  const dursFile = path.join(DIR, 'durs.json');
  if (fs.existsSync(dursFile)) await js(`window.DURS = ${fs.readFileSync(dursFile, 'utf8')}; true`);
  if (process.env.PREVIEW) {
    const pv = path.join(TMP, 'preview');
    fs.mkdirSync(pv, { recursive: true });
    for (const item of process.env.PREVIEW.split(',')) {
      const [sid, at] = item.split('@');
      await js(`loadScene(${JSON.stringify(sid)})`);
      await sleep(300);
      await js(`renderAt(${Number(at)})`);
      const shot = await send('Page.captureScreenshot', { format: 'jpeg', quality: 85 });
      fs.writeFileSync(path.join(pv, `${sid}@${at}.jpg`), Buffer.from(shot.result.data, 'base64'));
      console.log(`  preview ${sid}@${at}`);
    }
    chrome.kill();
    process.exit(0);
  }
  // The timed specs card: SPEC='{"times":[...],"dur":N}' reveals each spec when the narration reaches it.
  if (process.env.SPEC) {
    const spec = JSON.parse(process.env.SPEC);
    await js(`window.SPEC_TIMES = ${JSON.stringify(spec.times)}; window.SPEC_DUR = ${spec.dur}; true`);
  }

  const ids = (await js('SCENE_IDS')).filter((s) => !only.length || only.some((o) => s.startsWith(o)));
  for (const sid of ids) {
    const { dur, anim, vertical } = await js(`loadScene(${JSON.stringify(sid)})`);
    if (!dur) throw new Error(`${sid}: no length`);
    // Vertical scenes (the Short) render at 1080x1920.
    await send('Emulation.setDeviceMetricsOverride', vertical ? { width: 1080, height: 1920, deviceScaleFactor: 1, mobile: false } : { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false });
    await sleep(400); // images and fonts
    const frames = path.join(TMP, sid);
    fs.rmSync(frames, { recursive: true, force: true });
    fs.mkdirSync(frames, { recursive: true });
    const n = Math.round(anim * FPS);
    for (let i = 0; i <= n; i++) {
      await js(`renderAt(${(i / FPS).toFixed(4)})`);
      const shot = await send('Page.captureScreenshot', { format: 'jpeg', quality: 94 });
      fs.writeFileSync(path.join(frames, `${String(i).padStart(5, '0')}.jpg`), Buffer.from(shot.result.data, 'base64'));
    }
    const hold = Math.max(0, dur - (n + 1) / FPS);
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-framerate', String(FPS), '-i', path.join(frames, '%05d.jpg'),
      '-vf', `tpad=stop_mode=clone:stop_duration=${hold.toFixed(3)},format=yuv420p`, '-c:v', 'libx264', '-preset', 'slow', '-crf', '17',
      '-r', String(FPS), '-movflags', '+faststart', path.join(OUT, `${sid}.mp4`)]);
    fs.rmSync(frames, { recursive: true, force: true });
    console.log(`  ${sid}.mp4  ${dur}s`);
  }

  if (!only.length || only.includes('overlays')) {
    await send('Emulation.setDefaultBackgroundColorOverride', { color: { r: 0, g: 0, b: 0, a: 0 } });
    for (const oid of await js('OVERLAY_IDS')) {
      await js(`loadOverlay(${JSON.stringify(oid)})`);
      await sleep(300);
      const shot = await send('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(path.join(OUT, 'overlays', `${oid}.png`), Buffer.from(shot.result.data, 'base64'));
      console.log(`  overlays/${oid}.png`);
    }
  }
  chrome.kill();
  process.exit(0);
})().catch((e) => { console.error(e.message); process.exit(1); });
