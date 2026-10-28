#!/usr/bin/env node
'use strict';
// Points every OBS browser source at the hosted overlays (https://demo.treehost.online/overlay/...) with the owner's
// private overlay key, then reloads them. Also fixes the key in links that are already hosted (after "New key").
// OBS must be open with its WebSocket server on.
//   node tools/stream-overlays/use-hosted.js            local -> hosted (and re-key hosted links)
//   node tools/stream-overlays/use-hosted.js --local    hosted -> local (Start-Overlays.bat, e.g. for chat control)
//   --site https://other.example   another hosted site      --token TOKEN   instead of promo/stream-music/site-token.txt
// The key comes from the site with the owner's Tree Host API token (Account -> API tokens), the same one the music
// player uses. The creator stream card (creator.html) is public and left as it is.
const fs = require('fs');
const path = require('path');
const { Obs } = require('../stream-deck/obs');

const LOCAL = 'http://localhost:8770';
const arg = (name) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : null; };
const SITE = (arg('--site') || 'https://demo.treehost.online').replace(/\/$/, '');
const toLocal = process.argv.includes('--local');
const tokenFile = path.join(__dirname, '..', '..', 'promo', 'stream-music', 'site-token.txt');
const token = arg('--token') || (fs.existsSync(tokenFile) ? fs.readFileSync(tokenFile, 'utf8').trim() : '');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  let key = null;
  if (!toLocal) {
    if (!token) {
      console.error(`No owner API token. Make one in the dashboard (Account -> API tokens) and save it in ${tokenFile}. Nothing was changed.`);
      process.exit(1);
    }
    const r = await fetch(`${SITE}/api/overlay/key`, { headers: { Authorization: `Bearer ${token}` } }).catch(() => null);
    const d = r && r.ok ? await r.json().catch(() => null) : null;
    if (!d || !d.key) {
      console.error(`${SITE} didn't give the overlay key (${r ? r.status : 'no answer'}): is the token the owner's, and is the update deployed? Nothing was changed.`);
      process.exit(1);
    }
    key = d.key;
  }
  const obs = new Obs(() => {});
  for (let i = 0; i < 60 && !obs.ready; i++) { obs.connect(); await sleep(500); }
  if (!obs.ready) { console.error('OBS is not open (or its WebSocket server is off). Nothing was changed.'); process.exit(1); }
  const { inputs } = await obs.request('GetInputList', { inputKind: 'browser_source' });
  let changed = 0;
  for (const i of inputs) {
    const { inputSettings } = await obs.request('GetInputSettings', { inputName: i.inputName });
    const url = String(inputSettings.url || '').trim();
    let next = null;
    if (/\/overlay\/creator\.html/.test(url)) continue; // the public creator card
    if (toLocal && url.startsWith(`${SITE}/overlay/`)) {
      const u = new URL(LOCAL + url.slice(SITE.length));
      u.searchParams.delete('key');
      next = u.toString();
    } else if (!toLocal && (url.startsWith(`${LOCAL}/overlay/`) || url.startsWith(`${SITE}/overlay/`))) {
      const u = new URL(url.startsWith(LOCAL) ? SITE + url.slice(LOCAL.length) : url);
      u.searchParams.set('key', key);
      next = u.toString();
    }
    if (!next || next === url) continue;
    await obs.request('SetInputSettings', { inputName: i.inputName, inputSettings: { url: next } });
    await obs.request('PressInputPropertiesButton', { inputName: i.inputName, propertyName: 'refreshnocache' }).catch(() => {});
    console.log(`  ${i.inputName}: ${next.replace(/key=[^&]+/, 'key=…')}`);
    changed++;
  }
  console.log(changed ? `Updated ${changed} browser source${changed === 1 ? '' : 's'}.` : 'Every overlay was already up to date.');
  process.exit(0);
})().catch((e) => { console.error(e.message); process.exit(1); });
