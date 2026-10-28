#!/usr/bin/env node
'use strict';
// Takes the dashboard screenshots used on the website (public/media/shot-*.jpg) and in the guides
// (public/media/docs-*.jpg) from a real Tree Host: a private copy on port 8790 with its own data folder, a customer
// ("Steve") on an Oak plan and a real Paper server ("Steve's SMP") with a plugin, a backup, a scheduled restart and
// its stats page on. Run it again after the dashboard changes, so the pictures never go out of date.
//   node tools/build-site-shots.js
// Needs Chrome and network access (Paper and a plugin are downloaded). Java and downloaded jars are reused from
// share-data/ (SHOTS_REUSE=<folder> picks another data folder) through directory links, so nothing big is copied.
// CHROME=/path/to/chrome overrides where Chrome is looked for.

const { spawn, execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const MEDIA = path.join(ROOT, 'public', 'media');
const PORT = 8790;
const B = `http://localhost:${PORT}`;
const W = 1280;
const H = 800;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log('  ', ...a);

// ---------- a private Tree Host ----------
const data = fs.mkdtempSync(path.join(os.tmpdir(), 'th-shots-'));
const reuse = path.resolve(process.env.SHOTS_REUSE || path.join(ROOT, 'share-data'));
for (const dir of ['java', 'cache']) {
  const from = path.join(reuse, dir);
  if (!fs.existsSync(from)) continue;
  try {
    if (process.platform === 'win32') execFileSync('cmd', ['/c', 'mklink', '/J', path.join(data, dir), from], { stdio: 'ignore' });
    else fs.symlinkSync(from, path.join(data, dir));
  } catch {}
}
const server = spawn(process.execPath, ['src/server.js', '--no-open'], {
  cwd: ROOT,
  env: {
    ...Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(TREEHOST_|MCPT_|FIREBASE|STRIPE|RESEND|MAIL_)/.test(k))),
    TREEHOST_TEAM: '1',
    TREEHOST_PUBLIC_URL: B,
    TREEHOST_PORT: String(PORT),
    TREEHOST_HOST: '127.0.0.1',
    TREEHOST_DATA: data,
    TREEHOST_GAME_HOST: 'demo.treehost.online', // what customer servers show on the website today
    TREEHOST_ALLOW_UNSAFE: '1',
    TREEHOST_ISOLATION: 'off',
    BILLING_DEMO: '1',
  },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let serverLog = '';
server.stdout.on('data', (d) => (serverLog += d));
server.stderr.on('data', (d) => (serverLog += d));

// ---------- API (a cookie jar per account) ----------
function account() {
  let cookie = '';
  const call = async (method, p, body) => {
    const r = await fetch(B + p, { method, headers: { 'Content-Type': 'application/json', Origin: B, Cookie: cookie }, body: body && JSON.stringify(body) });
    const set = r.headers.getSetCookie().find((c) => c.startsWith('th_session='));
    if (set) cookie = set.split(';')[0];
    const text = await r.text();
    let json = null;
    try { json = JSON.parse(text); } catch {}
    if (!r.ok) throw new Error(`${method} ${p}: ${r.status} ${(json && json.error) || text.slice(0, 200)}`);
    return json;
  };
  call.cookie = () => cookie;
  return call;
}

// ---------- Chrome ----------
const chromePath = [process.env.CHROME, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium'].filter(Boolean).find((c) => fs.existsSync(c));
let chrome;
async function browser() {
  const port = 9400 + Math.floor(Math.random() * 400);
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'th-shots-chrome-'));
  chrome = spawn(chromePath, ['--headless=new', '--disable-gpu', '--hide-scrollbars', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, 'about:blank']);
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
  ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pending[d.id]) { pending[d.id](d.result || {}); delete pending[d.id]; } };
  const send = (method, params = {}) => new Promise((r) => { pending[++id] = r; ws.send(JSON.stringify({ id, method, params })); });
  const evaluate = async (expression) => (await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })).result?.value;
  await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false });
  return { send, evaluate, close: () => ws.close() };
}

async function save(page, file, clip) {
  // Links the private copy makes (the stats page, the server list) read as the real website's address.
  await page.evaluate(`(() => {
    const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      if (n.nodeValue.includes('localhost:${PORT}')) n.nodeValue = n.nodeValue.replace(/https?:\\/\\/localhost:${PORT}/g, 'https://demo.treehost.online').replace(/localhost:${PORT}/g, 'demo.treehost.online');
    }
  })()`);
  const r = await page.send('Page.captureScreenshot', { format: 'jpeg', quality: 86, ...(clip ? { clip: { ...clip, scale: 1 }, captureBeyondViewport: true } : {}) });
  fs.writeFileSync(path.join(MEDIA, file), Buffer.from(r.data, 'base64'));
  log(`wrote public/media/${file}`);
}

/** The card (or form) whose heading starts with the text, scrolled to the top; returns its box in page coordinates. */
const cardBox = (page, heading) => page.evaluate(`(() => {
  const h = [...document.querySelectorAll('h3')].find((x) => x.textContent.trim().toLowerCase().includes(${JSON.stringify(heading.toLowerCase())}));
  const card = h && h.closest('.card, form, section');
  if (!card) return null;
  card.scrollIntoView({ block: 'start' });
  window.scrollBy(0, -16);
  const r = card.getBoundingClientRect();
  return { x: Math.max(0, r.left - 12), y: r.top + window.scrollY - 12, width: Math.min(r.width + 24, innerWidth), height: r.height + 24 };
})()`);

const clickTab = (page, tab) => page.evaluate(`(() => { const b = document.querySelector('[data-tab="${tab}"]'); if (b) b.click(); return !!b; })()`);

(async () => {
  console.log('Starting a private Tree Host...');
  for (let i = 0; i < 60; i++) {
    try { if ((await fetch(`${B}/api/health`)).ok) break; } catch {}
    await sleep(1000);
  }

  // The first account runs the site; the pictures are of a customer's dashboard.
  await account()('POST', '/api/auth/signup', { username: 'siteowner', email: 'owner@example.com', password: 'Oak-Lantern-shots-123', acceptTerms: true, birthYear: 1990 });
  const steve = account();
  await steve('POST', '/api/auth/signup', { username: 'Steve', email: 'steve@example.com', password: 'Oak-Lantern-shots-123', acceptTerms: true, birthYear: 1995 });
  await steve('POST', '/api/billing/checkout', { planId: 'oak', consent: { renewal: true, adult: true, withdrawal: true } });
  const sub = (await steve('GET', '/api/billing')).subscriptions[0];
  const srv = await steve('POST', '/api/servers', { name: "Steve's SMP", type: 'paper', version: '1.21.11', eula: true, subscriptionId: sub.id });
  log(`server ${srv.id}`);

  console.log('Installing Paper...');
  // Creating a server installs it right away; Start is ignored until that's done (the button is greyed out then).
  for (let i = 0; i < 150; i++) {
    const j = await steve('GET', `/api/servers/${srv.id}`);
    if (j.status === 'stopped' && !j.progress) break;
    await sleep(2000);
  }
  console.log('Starting Paper (the first start takes a minute or two)...');
  await steve('POST', `/api/servers/${srv.id}/start`);
  let status = '';
  let stoppedFor = 0;
  for (let i = 0; i < 150 && status !== 'running' && stoppedFor < 5; i++) {
    await sleep(2000);
    const j = await steve('GET', `/api/servers/${srv.id}`);
    if (j.status !== status) log(`status: ${j.status}${j.progress ? ` (${j.progress.label})` : ''}`);
    status = j.status;
    stoppedFor = status === 'stopped' ? stoppedFor + 1 : 0;
  }
  if (status !== 'running') {
    const lines = ((await steve('GET', `/api/servers/${srv.id}/log`).catch(() => null)) || { lines: [] }).lines;
    throw new Error(`the server didn't start (status: ${status}). Its log:\n${lines.slice(-15).map((l) => `     ${l.t}`).join('\n')}`);
  }
  log('Paper is running');

  console.log('Setting it up like a real server...');
  const hits = await steve('GET', `/api/servers/${srv.id}/modrinth/search?q=luckperms`).catch(() => null);
  const lp = hits && (hits.hits || hits.results || hits).find && (hits.hits || hits.results || hits).find((h) => /luckperms/i.test(h.slug || h.title || ''));
  if (lp) await steve('POST', `/api/servers/${srv.id}/modrinth/install`, { project: lp.project_id || lp.id || lp.slug, title: lp.title }).catch((e) => log(`plugin: ${e.message}`));
  await steve('POST', `/api/servers/${srv.id}/backups`, {}).catch((e) => log(`backup: ${e.message}`));
  // Everyday console activity, so the console picture shows a server in use rather than first-start notices.
  for (const command of ["say Welcome to Steve's SMP!", 'time set day', 'weather clear', 'difficulty normal', 'list', 'tps', 'save-all', 'say Server restarts every day at 5 AM']) {
    await steve('POST', `/api/servers/${srv.id}/command`, { command }).catch(() => {});
    await sleep(800);
  }
  await steve('PUT', `/api/servers/${srv.id}/schedules`, {
    timeZone: 'America/New_York',
    schedules: [
      { action: 'restart', when: { type: 'daily', time: '05:00', days: [] }, warn: true },
      { action: 'backup', when: { type: 'every', hours: 6 } },
      { action: 'broadcast', when: { type: 'every', hours: 2 }, text: 'Join our Discord for events!' },
    ],
  }).catch((e) => log(`schedules: ${e.message}`));
  const shared = await steve('POST', `/api/servers/${srv.id}/share`).catch(() => null);
  await steve('PUT', `/api/servers/${srv.id}/listing`, {
    public: true, description: 'Friendly survival SMP with land claims, shops and weekly events.', tags: ['Survival', 'SMP', 'Economy'], discord: 'https://discord.gg/a37pbwajKd', website: '',
  }).catch((e) => log(`listing: ${e.message}`));
  await sleep(4000);

  console.log('Taking the pictures...');
  const page = await browser();
  await page.send('Network.enable');
  await page.send('Network.setCookie', { name: 'th_session', value: steve.cookie().split('=')[1], url: B });
  await page.send('Page.navigate', { url: `${B}/dashboard` });
  await sleep(5000);
  await page.evaluate("document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))"); // any first-visit tip
  // The support chat bubble would sit over the bottom-right corner of every picture.
  await page.evaluate(`document.head.insertAdjacentHTML('beforeend', '<style>#support-chat{display:none!important}</style>')`);

  // Website: the four feature pictures.
  await clickTab(page, 'console');
  await sleep(2500);
  await save(page, 'shot-console.jpg');
  await clickTab(page, 'plugins');
  await sleep(3500);
  await save(page, 'shot-plugins.jpg');
  await clickTab(page, 'backups');
  await sleep(2500);
  await save(page, 'shot-backups.jpg');
  await clickTab(page, 'stats'); // the Performance tab
  await sleep(3000);
  await save(page, 'docs-performance.jpg');
  await clickTab(page, 'files');
  await sleep(2500);
  // Open server.properties, so the picture shows the editor and not an empty pane.
  await page.evaluate(`(() => { const b = [...document.querySelectorAll('button, a, .chip, [data-path]')].find((x) => x.textContent.trim() === 'server.properties'); if (b) b.click(); })()`);
  await sleep(2000);
  await save(page, 'docs-files.jpg');

  // Guides: the parts of Settings people ask about, each card on its own.
  await clickTab(page, 'settings');
  await sleep(3000);
  for (const [heading, file] of [
    ['Sleep when empty', 'docs-sleep.jpg'],
    ['Scheduled tasks', 'docs-schedules.jpg'],
    ['People with access', 'docs-members.jpg'],
    ['Bedrock players', 'docs-bedrock.jpg'],
    ['Public stats page', 'docs-share.jpg'],
    ['Public server list', 'docs-listing.jpg'],
  ]) {
    const box = await cardBox(page, heading);
    if (box) await save(page, file, box);
    else log(`no "${heading}" card`);
  }

  // Website: the create-server window. Guides: the join address at the top of a server.
  await page.evaluate('window.scrollTo(0, 0)');
  await clickTab(page, 'console');
  await sleep(1500);
  const addr = await page.evaluate(`(() => { const el = document.querySelector('.addr-main, .addr'); const box = el && (el.closest('.server-head, header, .head') || el.parentElement); const r = (box || el).getBoundingClientRect(); return el ? { x: 0, y: 0, width: innerWidth, height: Math.min(r.bottom + 24, 260) } : null; })()`);
  if (addr) await save(page, 'docs-address.jpg', addr);
  await page.evaluate(`(() => { const b = [...document.querySelectorAll('button, a')].find((x) => /new server|create a server/i.test(x.textContent)); if (b) b.click(); return !!b; })()`);
  await sleep(2500);
  await save(page, 'shot-create.jpg');

  // Guides: Billing.
  await page.send('Page.navigate', { url: `${B}/dashboard?billing` });
  await sleep(4500);
  await save(page, 'docs-billing.jpg');

  // Guides: what visitors see, the public stats page and the server list.
  if (shared && shared.url) {
    // The stats page charts one point a minute: wait for a few, so the picture shows charts and not "no data yet".
    const [, , sid, code] = new URL(shared.url).pathname.split('/');
    for (let i = 0; i < 40; i++) {
      const d = await (await fetch(`${B}/api/public/share/${sid}/${code}`)).json().catch(() => ({}));
      if ((d.samples || []).length >= 4) break;
      if (i === 0) log('waiting for a few minutes of stats for the stats page picture...');
      await sleep(15000);
    }
    await page.send('Page.navigate', { url: shared.url });
    await sleep(4000);
    await save(page, 'docs-stats-page.jpg');
  }
  await page.send('Page.navigate', { url: `${B}/servers` });
  await sleep(4000);
  await page.evaluate("document.querySelectorAll('.reveal').forEach((e) => e.classList.add('in', 'visible', 'shown'))");
  await sleep(600);
  await save(page, 'docs-server-list.jpg');
  page.close();
})()
  .then(() => console.log('Done.'))
  .catch((e) => {
    console.error(`Failed: ${e.message}`);
    console.error(serverLog.split('\n').slice(-15).join('\n'));
    process.exitCode = 1;
  })
  .finally(async () => {
    if (chrome) chrome.kill();
    // Stop the Minecraft server through Tree Host first, then Tree Host itself.
    server.kill();
    await sleep(3000);
    try { fs.rmSync(data, { recursive: true, force: true }); } catch {}
    process.exit();
  });
