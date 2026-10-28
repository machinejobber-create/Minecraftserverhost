'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { videoIdFromText, announcedVideoIds } = require('../src/youtube-dedupe');

test('extracts IDs from watch, shorts and short URLs', () => {
  assert.equal(videoIdFromText('https://www.youtube.com/watch?v=abcdefghijk'), 'abcdefghijk');
  assert.equal(videoIdFromText('https://youtube.com/shorts/abcdefghijk'), 'abcdefghijk');
  assert.equal(videoIdFromText('https://youtu.be/abcdefghijk'), 'abcdefghijk');
  assert.equal(videoIdFromText('not a video'), null);
});

test('finds IDs in Discord message content and embed URLs', () => {
  const messages = [
    { content: '🎬 New video! https://youtu.be/abcdefghijk', embeds: [] },
    { content: '', embeds: [{ url: 'https://www.youtube.com/watch?v=12345678901' }] },
    { content: '', embeds: [{ url: 'https://youtube.com/shorts/abcdefghijk' }] },
  ];
  assert.deepEqual([...announcedVideoIds(messages)].sort(), ['12345678901', 'abcdefghijk'].sort());
});

test('ignores unrelated messages and non-YouTube links', () => {
  assert.equal(announcedVideoIds([{ content: 'https://treehost.online' }, { embeds: [{ url: 'https://example.com/abcdefghijk' }] }]).size, 0);
});
