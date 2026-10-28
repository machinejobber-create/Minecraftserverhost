#!/usr/bin/env node
'use strict';
// Stream overlays without a test site: serves public/overlay/ on http://localhost:8770 (the address the OBS browser
// sources already use) with live numbers from the public site, for streams that show the site and the demo server.
//   node tools/stream-overlays/serve.js      (or Start-Overlays.bat)
//   Segment control for the bottom bar ("Now: Site tour"): http://localhost:8770/overlay/control.html
//   Chat control (votes, !skip, !ask, Claude as co-host): the same page; the overlay is /overlay/chat.html
// Only this PC can open it (it listens on 127.0.0.1). Settings: OVERLAY_PORT, OVERLAY_SITE (the public site to read
// numbers from) and OVERLAY_LINK (the address shown on stream and in the QR code).
// When a test site (Start-Testers.bat) already runs on the port, this exits: that one serves the overlays itself.
const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = Number(process.env.OVERLAY_PORT) || 8770;
const SITE = (process.env.OVERLAY_SITE || 'https://demo.treehost.online').replace(/\/$/, '');
const LINK = process.env.OVERLAY_LINK || 'demo.treehost.online';
const PUBLIC = path.join(__dirname, '..', '..', 'public');
const STATE_FILE = path.join(__dirname, 'state.json');

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.woff2': 'font/woff2' };
// Files the overlays use, and nothing else from public/.
const ALLOWED = /^\/(overlay\/[\w.-]+|qr\.js|icons\.svg|brand\/[\w.-]+|fonts\/[\w.-]+)$/;

// ---------- what's on screen: the segment, kept across restarts ----------

let topic = { text: '', sub: '', at: 0 };
// The look every overlay uses (overlay.css): kick (we stream on Kick), default (the original) or devlog.
const THEMES = ['default', 'devlog', 'kick'];
let theme = 'kick';
// The full-screen scenes (screen.html): their own words, when the stream starts, and the list of today's segments.
const MODES = ['starting', 'brb', 'ending'];
let scenes = {};
let countdownAt = 0;
let agenda = [];
// A timed challenge with goals to tick off (challenge.js), for streams like "Beat Minecraft in 2 hours".
const Challenge = require('./challenge');
let challenge = Challenge.create();
const cleanText = (v, n) => String(v || '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n);
try {
  const saved = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
  topic = { ...topic, ...saved.topic };
  if (THEMES.includes(saved.look)) theme = saved.look; // `look` since Kick became the default (an old `theme` is left behind)
  if (saved.scenes && typeof saved.scenes === 'object') scenes = saved.scenes;
  if (Array.isArray(saved.agenda)) agenda = saved.agenda;
  countdownAt = Number(saved.countdownAt) || 0;
  if (saved.challenge) challenge = Challenge.restore(saved.challenge);
} catch {}
const saveTopic = () => fs.writeFile(STATE_FILE, JSON.stringify({ topic, look: theme, scenes, countdownAt, agenda, challenge }, null, 2), () => {});

// Chat runs parts of the stream, with Claude as co-host (chat-control.js): the winner of each vote becomes the segment.
const chatControl = require('./chat-control').createChatControl({
  setTopic: (text, sub) => {
    topic = { text: cleanText(text, 60), sub: cleanText(sub, 90), at: Date.now() };
    saveTopic();
  },
  getTopic: () => topic,
});

// ---------- the public site's numbers, cached ----------

const cache = {};
async function fromSite(p, maxAgeMs) {
  const c = cache[p];
  if (c && Date.now() - c.at < maxAgeMs) return c.data;
  try {
    const r = await fetch(`${SITE}${p}`, { signal: AbortSignal.timeout(8000) });
    if (r.ok) cache[p] = { at: Date.now(), data: await r.json() };
  } catch {}
  return cache[p] ? cache[p].data : null;
}

/** The numbers on the bar and the scenes: only ones that aren't zero, like the homepage's strip. */
async function stats() {
  const [m, fund] = await Promise.all([fromSite('/api/metrics/social', 30000), fromSite('/api/donations', 15000)]);
  const out = [];
  if (m && m.serversLaunched > 0) out.push({ n: m.serversLaunched, l: 'servers made' });
  if (m && m.signupsThisWeek > 0) out.push({ n: m.signupsThisWeek, l: 'signups this week' });
  if (fund && fund.count > 0) out.push({ n: fund.count, l: fund.count === 1 ? 'supporter' : 'supporters' });
  if (m && m.foundingUnitsLeft > 0) out.push({ n: m.foundingUnitsLeft, l: 'founding spots left' });
  return out.slice(0, 3);
}

// ---------- the server ----------

const send = (res, status, body, type = 'application/json') => {
  res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
};

function readBody(req) {
  return new Promise((resolve) => {
    let s = '';
    req.on('data', (c) => {
      s += c;
      if (s.length > 4096) req.destroy();
    });
    req.on('end', () => {
      try {
        resolve(JSON.parse(s || '{}'));
      } catch {
        resolve({});
      }
    });
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const p = url.pathname;
  try {
    if (p === '/api/overlay') {
      return send(res, 200, { show: 'site', link: `https://${LINK}`, stats: await stats(), topic, theme, scenes, countdownAt, agenda, challenge: Challenge.view(challenge), testSite: null, feed: [], seq: 0 });
    }
    if (p === '/api/overlay/fund') {
      const d = await fromSite('/api/donations', 15000);
      return d ? send(res, 200, d) : send(res, 503, { error: 'The site did not answer' });
    }
    if (p === '/api/overlay/updates') {
      const list = await fromSite('/api/public/updates', 10 * 60 * 1000);
      const latest = list && list.weeks && list.weeks[0];
      const week = latest && /^[\d-]{10}$/.test(latest.slug) ? await fromSite(`/api/public/updates/${latest.slug}`, 10 * 60 * 1000) : null;
      return week ? send(res, 200, week) : send(res, 503, { error: 'The site did not answer' });
    }
    if (p === '/api/overlay/topic' && req.method === 'POST') {
      // JSON only: a web page can't send that to localhost without a CORS preflight, which this server never allows.
      if (!/^application\/json/.test(req.headers['content-type'] || '')) return send(res, 415, { error: 'Send JSON' });
      const b = await readBody(req);
      topic = { text: String(b.text || '').slice(0, 60), sub: String(b.sub || '').slice(0, 90), at: Date.now() };
      saveTopic();
      return send(res, 200, topic);
    }
    if (p === '/api/overlay/theme' && req.method === 'POST') {
      // JSON only, like the segment: a web page can't send that to localhost without a CORS preflight.
      if (!/^application\/json/.test(req.headers['content-type'] || '')) return send(res, 415, { error: 'Send JSON' });
      const b = await readBody(req);
      if (!THEMES.includes(b.theme)) return send(res, 400, { error: `Pick one of: ${THEMES.join(', ')}` });
      theme = b.theme;
      saveTopic();
      return send(res, 200, { theme });
    }
    if (['/api/overlay/scene', '/api/overlay/countdown', '/api/overlay/agenda'].includes(p) && req.method === 'POST') {
      if (!/^application\/json/.test(req.headers['content-type'] || '')) return send(res, 415, { error: 'Send JSON' });
      const b = await readBody(req);
      if (p === '/api/overlay/scene') {
        if (!MODES.includes(b.mode)) return send(res, 400, { error: `Pick one of: ${MODES.join(', ')}` });
        scenes = { ...scenes, [b.mode]: { kicker: cleanText(b.kicker, 40), title: cleanText(b.title, 60), tag: cleanText(b.tag, 90) } };
      } else if (p === '/api/overlay/countdown') {
        const minutes = Number(b.minutes);
        if (!Number.isFinite(minutes) || minutes < 0 || minutes > 180) return send(res, 400, { error: 'Minutes from 0 to 180' });
        countdownAt = minutes ? Date.now() + minutes * 60000 : 0;
      } else {
        if (!Array.isArray(b.items)) return send(res, 400, { error: 'Send items' });
        agenda = b.items.map((t) => cleanText(t, 40)).filter(Boolean).slice(0, 8);
      }
      saveTopic();
      return send(res, 200, { scenes, countdownAt, agenda });
    }
    if (p === '/api/overlay/challenge' && req.method === 'POST') {
      if (!/^application\/json/.test(req.headers['content-type'] || '')) return send(res, 415, { error: 'Send JSON' });
      const b = await readBody(req);
      try {
        challenge = Challenge.apply(challenge, b);
      } catch (e) {
        return send(res, 400, { error: e.message });
      }
      saveTopic();
      return send(res, 200, Challenge.view(challenge));
    }
    if (p === '/api/overlay/chat') return send(res, 200, chatControl.screenState());
    if (p === '/api/overlay/chat/admin') return send(res, 200, chatControl.adminState());
    if ((p === '/api/overlay/chat/settings' || p === '/api/overlay/chat/action') && req.method === 'POST') {
      // JSON only, like the rest: a web page can't send that to localhost without a CORS preflight.
      if (!/^application\/json/.test(req.headers['content-type'] || '')) return send(res, 415, { error: 'Send JSON' });
      const b = await readBody(req);
      try {
        return send(res, 200, p.endsWith('/settings') ? chatControl.updateSettings(b) : await chatControl.action(b));
      } catch (e) {
        return send(res, 400, { error: e.message });
      }
    }
    if (p === '/overlay/control.html') return send(res, 200, fs.readFileSync(path.join(PUBLIC, 'overlay', 'control.html')), MIME['.html']);
    if (p === '/' || p === '/overlay' || p === '/overlay/') {
      res.writeHead(302, { Location: '/overlay/index.html' });
      return res.end();
    }
    if (!ALLOWED.test(p)) return send(res, 404, 'Not found', 'text/plain');
    const file = path.join(PUBLIC, p);
    if (!file.startsWith(PUBLIC + path.sep)) return send(res, 403, 'Forbidden', 'text/plain');
    fs.readFile(file, (err, data) => (err ? send(res, 404, 'Not found', 'text/plain') : send(res, 200, data, MIME[path.extname(file)] || 'application/octet-stream')));
  } catch (e) {
    send(res, 500, { error: e.message });
  }
});

server.on('error', (e) => {
  if (e.code === 'EADDRINUSE') {
    console.log(`Port ${PORT} is already in use. If the test site (Start-Testers.bat) is running, it serves the overlays itself.`);
    process.exit(0);
  }
  throw e;
});
server.listen(PORT, '127.0.0.1', () => {
  console.log(`Tree Host stream overlays: http://localhost:${PORT}/overlay/index.html`);
  console.log(`  Segment control:  http://localhost:${PORT}/overlay/control.html`);
  console.log(`  Numbers from ${SITE}, link on screen: ${LINK}. Ctrl+C stops it.`);
});
