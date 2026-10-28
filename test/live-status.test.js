'use strict';
// Is a creator live (src/live-status.js): which channels can be checked, how each platform's answer is read, the
// cache, and the "LIVE NOW" banner on their page. No real network: fetch is a fake.
const test = require('node:test');
const assert = require('node:assert/strict');
const ls = require('../src/live-status');
const cs = require('../src/creator-seo');

const res = (status, body = '', type = 'text/html') => ({
  ok: status >= 200 && status < 300, status,
  text: async () => body, json: async () => JSON.parse(body), headers: { get: () => type },
});
const tick = () => new Promise((r) => setImmediate(r));

test('only YouTube, Twitch and Kick channels are checked, at addresses built from the handle', () => {
  assert.equal(ls.target('https://www.youtube.com/@MisfitArchives').check, 'https://www.youtube.com/@MisfitArchives/live');
  assert.equal(ls.target('https://youtube.com/channel/UC0DAoHeq6myvx6JWU4LmeEA/videos').check, 'https://www.youtube.com/channel/UC0DAoHeq6myvx6JWU4LmeEA/live');
  assert.equal(ls.target('https://www.twitch.tv/NinaPlays?x=1').check, 'https://static-cdn.jtvnw.net/previews-ttv/live_user_ninaplays-80x45.jpg');
  assert.equal(ls.target('https://kick.com/someone').check, 'https://kick.com/api/v2/channels/someone');
  for (const bad of ['https://www.tiktok.com/@x', 'https://evil.example/@x', 'https://www.youtube.com/watch?v=abc', 'javascript:alert(1)', '', null,
    'https://www.twitch.tv/../../x', 'https://youtube.com.evil.example/@x', 'ftp://youtube.com/@x']) {
    assert.equal(ls.target(bad), null, String(bad));
  }
});

test('YouTube: live only when the page says isLiveNow:true and links the stream', async () => {
  const pages = {
    live: '<link rel="canonical" href="https://www.youtube.com/watch?v=4t4AQ15yj1M"><meta name="title" content="Building a castle &amp; chat">..."isLiveNow":true...',
    upcoming: '<link rel="canonical" href="https://www.youtube.com/watch?v=4t4AQ15yj1M">..."isLiveNow":false..."isUpcoming":true',
    off: '<link rel="canonical" href="https://www.youtube.com/channel/UC0DAoHeq6myvx6JWU4LmeEA">',
  };
  for (const [name, html] of Object.entries(pages)) {
    const live = ls.create({ fetch: async () => res(200, html) });
    const s = await live.check('https://www.youtube.com/@Nina');
    if (name === 'live') assert.deepEqual(s, { live: true, platform: 'YouTube', watch: 'https://www.youtube.com/watch?v=4t4AQ15yj1M', title: 'Building a castle & chat' });
    else assert.deepEqual(s, { live: false, platform: 'YouTube' }, name);
  }
});

test('Twitch: the preview image is there while live, a redirect when offline', async () => {
  let status = 200;
  const asked = [];
  let t = 0;
  const live = ls.create({ fetch: async (url, o) => (asked.push([url, o.redirect]), res(status)), now: () => t });
  assert.deepEqual(await live.check('https://twitch.tv/ninaplays'), { live: true, platform: 'Twitch', watch: 'https://www.twitch.tv/ninaplays', title: '' });
  assert.deepEqual(asked[0], ['https://static-cdn.jtvnw.net/previews-ttv/live_user_ninaplays-80x45.jpg', 'manual']);
  status = 302;
  t += 3 * 60 * 1000;
  assert.equal((await live.check('https://twitch.tv/ninaplays')).live, false);
});

test('Kick: the channel JSON has a livestream while live', async () => {
  const live = ls.create({ fetch: async () => res(200, JSON.stringify({ livestream: { is_live: true, session_title: 'SMP day 3' } }), 'application/json') });
  assert.deepEqual(await live.check('https://kick.com/nina'), { live: true, platform: 'Kick', watch: 'https://kick.com/nina', title: 'SMP day 3' });
  const off = ls.create({ fetch: async () => res(200, JSON.stringify({ livestream: null })) });
  assert.equal((await off.check('https://kick.com/nina')).live, false);
});

test('get() never waits: it answers with what is known and refreshes in the background, two minutes at a time', async () => {
  let calls = 0;
  let t = 0;
  const live = ls.create({ fetch: async () => (calls++, res(200)), now: () => t });
  const ch = 'https://www.twitch.tv/nina';
  assert.deepEqual(live.get(ch), { live: false, platform: 'Twitch' }); // nothing known yet; a check starts
  await tick(); await tick();
  assert.equal(live.get(ch).live, true);
  assert.equal(calls, 1);
  t += 60 * 1000;
  live.get(ch);
  assert.equal(calls, 1, 'still fresh');
  t += 2 * 60 * 1000;
  live.get(ch);
  await tick();
  assert.equal(calls, 2, 'stale: asked again');
  assert.equal(live.get('https://www.tiktok.com/@nina'), null);
});

test('a failed check keeps what was known and waits five minutes before asking again', async () => {
  let fail = false;
  let calls = 0;
  let t = 0;
  const live = ls.create({ fetch: async () => { calls++; if (fail) throw new Error('timeout'); return res(200); }, now: () => t });
  const ch = 'https://www.twitch.tv/nina';
  assert.equal((await live.check(ch)).live, true);
  fail = true;
  t += 3 * 60 * 1000;
  assert.equal((await live.check(ch)).live, true, 'a blip does not end the stream');
  t += 3 * 60 * 1000;
  await live.check(ch);
  assert.equal(calls, 2, 'not asked again within five minutes of a failure');
});

// The live section used to be a banner that vanished when a creator was offline, with a link out to
// the platform when they were on. It is a section that always answers now: the stream itself playing
// on the page while it runs, and a plain "not live right now" the rest of the time. A page that
// hides the section when someone is offline reads as broken, and a finished stream in a box labelled
// live is worse than saying nothing.
test('a creator who is live gets their stream playing on the page, not a link off it', () => {
  const c = { name: 'Nina Nights', code: 'NINAPLAYS', path: '/creators/ninaplays', role: 'Streamer', roleId: 'streamer', channel: 'https://www.twitch.tv/ninaplays', since: Date.UTC(2026, 9, 12) };
  const on = cs.profilePage('https://treehost.online', { ...c, live: { live: true, platform: 'Twitch', watch: 'https://www.twitch.tv/ninaplays', title: 'Cozy <SMP>' } }, [], { siteHost: 'treehost.online' }).body;
  assert.match(on, /Nina Nights is live now on Twitch/);
  assert.match(on, /Cozy &lt;SMP&gt;/, 'a stream title is text, never markup');
  assert.match(on, /<iframe src="https:\/\/player\.twitch\.tv\/\?channel=ninaplays&amp;parent=treehost\.online&amp;autoplay=false"/);
  assert.match(on, /fetch\('\/api\/creators\/live\/NINAPLAYS'/);
  assert.doesNotMatch(on, /id="cp-live-off"[^>]*>\s*<p[^>]*>Nothing is streaming[^<]*<\/p>\s*<\/div>/, 'the offline block is present but hidden, not shown');
  assert.match(on, /id="cp-live-off" class="cp-off" hidden/);
});

test('Twitch will not play unless it is told which site is embedding it', () => {
  const c = { name: 'Nina', code: 'NINA', path: '/creators/nina', role: 'Streamer', roleId: 'streamer', channel: 'https://www.twitch.tv/ninaplays' };
  const live = { live: true, platform: 'Twitch', watch: 'https://www.twitch.tv/ninaplays', title: '' };
  // No host to name: the player would refuse to load, so the page falls back to a Watch live button
  // rather than framing a box that shows an error.
  const noHost = cs.profilePage('https://treehost.online', { ...c, live }, [], {}).body;
  assert.doesNotMatch(noHost, /player\.twitch\.tv/);
  assert.match(noHost, /class="btn-cta" href="https:\/\/www\.twitch\.tv\/ninaplays"[^>]*>Watch live/);
});

test('a creator who is offline is told to be offline, with no past broadcast anywhere near it', () => {
  const c = { name: 'Nina Nights', code: 'NINAPLAYS', path: '/creators/ninaplays', role: 'Streamer', roleId: 'streamer', channel: 'https://www.twitch.tv/ninaplays' };
  const off = cs.profilePage('https://treehost.online', { ...c, live: { live: false, platform: 'Twitch' } }, [], { siteHost: 'treehost.online' }).body;
  assert.match(off, /Nina Nights is not live right now/);
  assert.match(off, /Nothing is streaming at the moment/);
  assert.match(off, /Open Twitch channel/);
  assert.doesNotMatch(off, /<iframe/, 'nothing is framed while they are offline');
  assert.match(off, /class="cp-dot off"/);
});

test('a channel on a platform that cannot be checked gets no live section at all', () => {
  const c = { name: 'Nina', code: 'NINA', path: '/creators/nina', role: 'Creator', roleId: 'creator', channel: 'https://www.tiktok.com/@nina', live: null };
  const none = cs.profilePage('https://treehost.online', c, [], { siteHost: 'treehost.online' }).body;
  assert.doesNotMatch(none, /<section class="cp-stream"/);
  assert.doesNotMatch(none, /is not live right now/, 'saying "not live" about a channel nobody checked would be a guess');
});

test('a YouTube stream is framed from the broadcast, because the channel alone cannot be', () => {
  const c = { name: 'Kit', code: 'KIT', path: '/creators/kit', role: 'YouTuber', roleId: 'youtuber', channel: 'https://www.youtube.com/@kitbuilds' };
  const on = cs.profilePage('https://treehost.online', { ...c, live: { live: true, platform: 'YouTube', watch: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', title: 'Building' } }, [], { siteHost: 'treehost.online' }).body;
  assert.match(on, /<iframe src="https:\/\/www\.youtube-nocookie\.com\/embed\/dQw4w9WgXcQ\?rel=0&amp;autoplay=0"/);
});

test('the wall still marks who is live', () => {
  const c = { name: 'Nina Nights', code: 'NINAPLAYS', path: '/creators/ninaplays', role: 'Streamer', roleId: 'streamer', channel: 'https://www.twitch.tv/ninaplays' };
  assert.match(cs.wallHtml([{ ...c, live: { live: true, platform: 'Twitch', watch: 'https://www.twitch.tv/ninaplays' } }]), /class="live-tag"[^>]*>LIVE on Twitch</);
});
