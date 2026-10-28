'use strict';
// An iframe src is the one place on a creator page where a URL a stranger typed becomes something
// the browser executes against another origin. Nothing a creator pastes is ever embedded as typed:
// it is matched against a pattern, an id is taken out of it, and the src is rebuilt from a host in
// this file's own allowlist. These checks are mostly about what is REFUSED.
//
// Run: node --test test/creator-video.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const { videoEmbed, liveEmbed, checkVideo, FRAME_HOSTS } = require('../src/creator-video');

const ID = 'dQw4w9WgXcQ';

test('the links a creator would actually paste all work', () => {
  for (const url of [
    `https://www.youtube.com/watch?v=${ID}`,
    `https://youtube.com/watch?v=${ID}`,
    `https://m.youtube.com/watch?v=${ID}`,
    `https://youtu.be/${ID}`,
    `https://www.youtube.com/watch?v=${ID}&t=42s&list=PLabc`,
  ]) {
    const v = videoEmbed(url);
    assert.ok(v, url);
    assert.equal(v.id, ID);
    assert.equal(v.embed, `https://www.youtube-nocookie.com/embed/${ID}?rel=0`, url);
    assert.equal(v.kind, 'video');
  }
});

test('a Short keeps its shape, because a portrait video in a 16:9 box is two black bars', () => {
  const v = videoEmbed(`https://www.youtube.com/shorts/${ID}`);
  assert.equal(v.kind, 'short');
  assert.equal(v.id, ID);
});

test('the player is the no-cookie host, so a visitor who never pressed play is not tracked by us', () => {
  assert.match(videoEmbed(`https://youtu.be/${ID}`).embed, /^https:\/\/www\.youtube-nocookie\.com\//);
});

test('a Twitch video works; a Twitch channel does not, because a channel is not a video', () => {
  const v = videoEmbed('https://www.twitch.tv/videos/123456789');
  assert.equal(v.platform, 'Twitch');
  assert.match(v.embed, /^https:\/\/player\.twitch\.tv\/\?video=v123456789/);
  assert.equal(videoEmbed('https://www.twitch.tv/ninaplays'), null);
});

test('what is refused', () => {
  for (const bad of [
    '',
    'not a url',
    'ftp://youtube.com/watch?v=' + ID,
    'javascript:alert(1)',
    'data:text/html,<script>alert(1)</script>',
    // The id has to be exactly a YouTube id. A longer or shorter one is not a near miss, it is
    // someone trying a different shape.
    'https://www.youtube.com/watch?v=short',
    'https://www.youtube.com/watch?v=' + ID + 'TOOLONG',
    // A playlist or a channel: there is no one video to show.
    'https://www.youtube.com/playlist?list=PLabc',
    'https://www.youtube.com/@someone',
    'https://www.youtube.com/channel/UCuAXFkgsw1L7xaCfnd5JJOw',
    // Hosts that are not on the list, including ones that look like they are.
    'https://vimeo.com/123456',
    'https://youtube.com.evil.example/watch?v=' + ID,
    'https://notyoutube.com/watch?v=' + ID,
    'https://www.tiktok.com/@nina/video/7000000000000000000',
  ]) {
    assert.equal(videoEmbed(bad), null, bad || '(empty)');
  }
});

test('a host that merely ends with an allowed name is not an allowed host', () => {
  // evil-youtube.com and youtube.com.attacker.net both "contain" youtube.com.
  assert.equal(videoEmbed(`https://evil-youtube.com/watch?v=${ID}`), null);
  assert.equal(videoEmbed(`https://youtu.be.attacker.net/${ID}`), null);
});

test('every src this file can produce is on the frame allowlist the page CSP uses', () => {
  const made = [
    videoEmbed(`https://youtu.be/${ID}`).embed,
    videoEmbed('https://www.twitch.tv/videos/123456789').embed,
    liveEmbed('https://www.twitch.tv/nina', '', 'treehost.online').embed,
    liveEmbed('https://kick.com/nina', '', 'treehost.online').embed,
    liveEmbed('https://www.youtube.com/@kit', `https://www.youtube.com/watch?v=${ID}`, 'treehost.online').embed,
  ];
  for (const src of made) {
    assert.ok(FRAME_HOSTS.some((h) => src.startsWith(`${h}/`)), `${src} is not under an allowed host`);
  }
});

// ---------- live players ----------

test('a YouTube live player needs the broadcast, not just the channel', () => {
  assert.equal(liveEmbed('https://www.youtube.com/@kit', '', 'treehost.online'), null, 'a channel alone cannot be framed');
  const e = liveEmbed('https://www.youtube.com/@kit', `https://www.youtube.com/watch?v=${ID}`, 'treehost.online');
  assert.equal(e.embed, `https://www.youtube-nocookie.com/embed/${ID}?rel=0&autoplay=0`);
});

test('the YouTube broadcast id is taken from the watch URL, and only if it is a YouTube one', () => {
  assert.equal(liveEmbed('https://www.youtube.com/@kit', `https://evil.example/watch?v=${ID}`, 'treehost.online'), null);
  assert.equal(liveEmbed('https://www.youtube.com/@kit', 'https://www.youtube.com/watch?v=nope', 'treehost.online'), null);
});

test('Twitch is given the embedding host, scrubbed, and refuses to be framed without one', () => {
  assert.equal(liveEmbed('https://www.twitch.tv/nina', '', ''), null, 'no host means the player would only show an error');
  assert.match(liveEmbed('https://www.twitch.tv/nina', '', 'treehost.online:8080').embed, /parent=treehost\.online(&|$)/, 'the port is dropped');
  // Nothing from the Host header reaches the URL unfiltered.
  assert.match(liveEmbed('https://www.twitch.tv/nina', '', 'tree"host.online').embed, /parent=treehost\.online(&|$)/);
});

test('Kick plays from the channel slug', () => {
  assert.equal(liveEmbed('https://kick.com/ninaplays', '', 'treehost.online').embed, 'https://player.kick.com/ninaplays?autoplay=false');
});

test('a channel on a platform with no player gets nothing rather than a guess', () => {
  assert.equal(liveEmbed('https://www.tiktok.com/@nina', '', 'treehost.online'), null);
  assert.equal(liveEmbed('', '', 'treehost.online'), null);
  assert.equal(liveEmbed('javascript:alert(1)', '', 'treehost.online'), null);
});

// ---------- what the creator is told when it does not work ----------

test('clearing the box is allowed, and a bad link says what to paste instead', () => {
  assert.deepEqual(checkVideo(''), { ok: true, video: null });
  assert.deepEqual(checkVideo('   '), { ok: true, video: null });
  const bad = checkVideo('https://www.youtube.com/@someone');
  assert.equal(bad.ok, false);
  assert.match(bad.message, /youtube\.com\/watch/, 'the message shows the shape that works');
  assert.match(bad.message, /channel or playlist link will not work/i);
});

test('an accepted link is stored as our own canonical URL, not as it was typed', () => {
  const r = checkVideo(`  https://m.youtube.com/watch?v=${ID}&list=PLabc&t=9  `);
  assert.equal(r.ok, true);
  assert.equal(r.video.url, `https://www.youtube.com/watch?v=${ID}`, 'the tracking parameters and the mobile host are gone');
  assert.equal(r.video.platform, 'YouTube');
  assert.equal(r.video.id, ID);
});

test('an absurdly long link is refused before it is parsed', () => {
  const r = checkVideo(`https://www.youtube.com/watch?v=${ID}&x=${'a'.repeat(500)}`);
  assert.equal(r.ok, false);
  assert.match(r.message, /too long/i);
});
