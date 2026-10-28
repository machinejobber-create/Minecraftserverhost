'use strict';
// Chat control for the stream (tools/stream-overlays/chat-control.js): votes, !skip, !ask and what may go on screen.
// No network: no Twitch channel, no YouTube key, Claude off. Run: node --test test/chat-control.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createChatControl, loadTalkingPoints, shortTitle, cleanLine } = require('../tools/stream-overlays/chat-control');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'chat-control-'));
const pointsFile = path.join(dir, 'points.txt');
fs.writeFileSync(pointsFile, [
  '==================== 1. HELLO, IT\'S ME (1-3) ====================', '',
  '1. Who you are: and why you are on camera now', '2. Why live instead of an edited video', '3. Your first Minecraft server, and what went wrong',
  '==================== 2. HOW IT WORKS (4-5) ====================',
  '4. Servers that sleep when nobody is playing', '5. The worst bug so far',
].join('\n'));

function setup() {
  const topics = [];
  const musicFile = path.join(dir, `music-${Math.random()}.txt`);
  const cc = createChatControl({
    setTopic: (text, sub) => topics.push({ text, sub }), getTopic: () => topics[topics.length - 1] || { text: '' }, log: () => {},
    configFile: path.join(dir, `config-${Math.random()}.json`), pointsFile, musicFile,
  });
  cc.updateSettings({ on: true, claude: false, skipVotes: 2 });
  const say = (user, text) => cc.action({ do: 'test', user, text }).then(() => cc.adminState());
  return { cc, topics, musicFile, say };
}

test('talking points are read with their sections', () => {
  const p = loadTalkingPoints(pointsFile);
  assert.equal(p.length, 5);
  assert.deepEqual(p[3], { id: 4, text: 'Servers that sleep when nobody is playing', section: 'HOW IT WORKS' });
});

test('short titles and the on-screen line are cleaned', () => {
  assert.equal(shortTitle('Who you are: and why'), 'Who you are');
  assert.ok(shortTitle('a'.repeat(30) + ' ' + 'b'.repeat(30)).length <= 40);
  assert.equal(cleanLine('Vote now @steve see https://evil.example/x ok'), 'Vote now see ok');
  assert.equal(cleanLine('x'.repeat(500)).length, 110);
});

test('a vote: one vote per viewer, the last one counts, the winner becomes the segment', async () => {
  const { cc, topics, say } = setup();
  await cc.action({ do: 'round' });
  assert.equal(cc.screenState().poll.options.length, 3);
  await say('steve', '!2');
  await say('steve', '!3');
  await say('alex', '3');
  await say('sam', 'I think 1 is good'); // a sentence with a number in it is not a vote
  assert.deepEqual(cc.screenState().poll.options.map((o) => o.votes), [0, 0, 2]);
  const s = await cc.action({ do: 'end-vote' });
  assert.equal(s.poll.winner, 2);
  assert.equal(topics.at(-1).text, s.poll.options[2].title);
  assert.equal(topics.at(-1).sub, 'Chat picked it: 2 of 2 votes');
});

test('nobody votes: the first pick wins so the stream keeps moving', async () => {
  const { cc, topics } = setup();
  await cc.action({ do: 'round' });
  const s = await cc.action({ do: 'end-vote' });
  assert.equal(s.poll.winner, 0);
  assert.equal(topics.at(-1).sub, 'No votes this time');
});

test('!skip needs enough different viewers, then tells the music player', async () => {
  const { musicFile, say } = setup();
  await say('sam', '!skip');
  await say('sam', '!skip');
  await new Promise((r) => setTimeout(r, 100));
  assert.equal(fs.existsSync(musicFile), false);
  await say('kim', '!skip');
  await new Promise((r) => setTimeout(r, 100));
  assert.equal(fs.readFileSync(musicFile, 'utf8'), 'next');
});

test('!ask queues a question, once a minute per viewer, and only the streamer or Claude puts it on screen', async () => {
  const { cc, say } = setup();
  let s = await say('alex', '!ask how do servers sleep?');
  s = await say('alex', '!ask another one right away');
  assert.equal(s.queue.length, 1);
  assert.equal(cc.screenState().question, null);
  await cc.action({ do: 'show-question', id: s.queue[0].id });
  assert.equal(cc.screenState().question.text, 'how do servers sleep?');
  assert.equal(cc.adminState().queue.length, 0);
});

test('settings are checked, and keys never come back in full', () => {
  const { cc } = setup();
  assert.throws(() => cc.updateSettings({ twitchChannel: 'not a name!' }), /Twitch channel/);
  assert.throws(() => cc.updateSettings({ everyMinutes: 0 }), /everyMinutes/);
  // Off first, so saving a YouTube key doesn't start reading YouTube.
  assert.equal(cc.updateSettings({ on: false }).config.on, false);
  assert.equal(cc.screenState().hint, '');
  const s = cc.updateSettings({ youtubeApiKey: 'AIzaSyEXAMPLEKEY1234' });
  assert.equal(s.config.youtubeApiKey, 'AIza…1234');
  assert.equal(s.sources.youtube, 'off');
});
