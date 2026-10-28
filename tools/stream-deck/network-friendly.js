#!/usr/bin/env node
'use strict';
// Makes OBS's stream gentler on the internet connection (and on a stream PC without a GPU). Run by Start-Stream.bat.
//   node tools/stream-deck/network-friendly.js            set it all (takes effect the next time you go live)
//   node tools/stream-deck/network-friendly.js --check    only say what is set
// What it sets, in the profile OBS is using (OBS must be open, with its WebSocket server on):
//   - Dynamic bitrate: when the upload gets busy OBS lowers the bitrate for a bit, instead of dropping frames.
//   - Auto reconnect: a short internet drop reconnects on its own (every 2 seconds, up to 25 times).
//   - Network optimizations and TCP pacing (Windows): smoother sending, fewer bursts that choke the router.
//   - x264 superfast (the CPU), not Quick Sync: Minecraft needs the graphics chip to itself on this PC.
//   - Video 2500 kbps, audio 160 kbps: plenty for 1280x720 at 30 fps; 320 kbps audio was twice what anyone hears.
// Nothing changes while you are live: the settings are only read when a stream starts.
const { Obs } = require('./obs');

const WANT = [
  ['Output', 'DynBitrate', 'true'],
  ['Output', 'Reconnect', 'true'],
  ['Output', 'RetryDelay', '2'],
  ['Output', 'MaxRetries', '25'],
  ['Output', 'NewSocketLoopEnable', 'true'],
  ['Output', 'LowLatencyEnable', 'true'],
  ['SimpleOutput', 'VBitrate', '2500'],
  ['SimpleOutput', 'ABitrate', '160'],
  // x264 on the CPU: Minecraft uses the Intel graphics chip, so Quick Sync there starves (83% skipped frames).
  ['SimpleOutput', 'StreamEncoder', 'x264'],
  ['SimpleOutput', 'Preset', 'superfast'],
  ['AdvOut', 'Track1Bitrate', '160'],
];
const checkOnly = process.argv.includes('--check');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const obs = new Obs(() => {});
  for (let i = 0; i < 40 && !obs.ready; i++) { obs.connect(); await sleep(500); }
  if (!obs.ready) { console.log('       OBS is not open (or its WebSocket server is off): network settings not checked.'); process.exit(0); }
  const live = (await obs.request('GetStreamStatus')).outputActive;
  let changed = 0;
  for (const [cat, name, value] of WANT) {
    const now = (await obs.request('GetProfileParameter', { parameterCategory: cat, parameterName: name }).catch(() => ({}))).parameterValue;
    if (String(now) === value) continue;
    if (checkOnly || live) { console.log(`       ${cat} ${name} is ${now == null ? 'not set' : now}, should be ${value}`); continue; }
    await obs.request('SetProfileParameter', { parameterCategory: cat, parameterName: name, parameterValue: value });
    changed++;
  }
  if (live) console.log('       You are live: nothing changed (OBS only reads these when a stream starts).');
  else if (!checkOnly) console.log(changed ? `       Set ${changed} network setting${changed === 1 ? '' : 's'}: dynamic bitrate, auto reconnect, 2500k video, 160k audio.` : '       Network settings already right.');
  process.exit(0);
})().catch((e) => { console.log(`       Couldn't check the network settings: ${e.message}`); process.exit(0); });
