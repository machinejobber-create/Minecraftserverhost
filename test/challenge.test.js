'use strict';
// The stream challenge (tools/stream-overlays/challenge.js): the clock, pausing, ticking goals and finishing.
// Run: node --test test/challenge.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../tools/stream-overlays/challenge');

const MIN = 60000;
const T = 1.8e12; // a real clock time: 0 means "not started"

test('the default is the Minecraft challenge, not started', () => {
  const v = C.view(C.create(), 1000);
  assert.equal(v.title, 'Beat Minecraft in 2 hours');
  assert.equal(v.goals.length, 8);
  assert.equal(v.elapsed, 0);
  assert.equal(v.running, false);
});

test('the clock runs, pauses and resumes without counting the pause', () => {
  let c = C.apply(C.create(), { do: 'start' }, T);
  c = C.apply(c, { do: 'pause' }, T + 10 * MIN);
  assert.equal(C.elapsed(c, T + 50 * MIN), 10 * MIN);
  c = C.apply(c, { do: 'start' }, T + 50 * MIN);
  assert.equal(C.elapsed(c, T + 55 * MIN), 15 * MIN);
  assert.equal(C.view(c, T + 55 * MIN).running, true);
});

test('ticking a goal records its time, and the first tick starts the clock', () => {
  let c = C.apply(C.create(), { do: 'toggle', i: 0 }, 5000);
  assert.equal(c.startedAt, 5000);
  c = C.apply(c, { do: 'toggle', i: 1 }, 5000 + 3 * MIN);
  assert.equal(c.goals[1].doneAt, 3 * MIN);
  c = C.apply(c, { do: 'toggle', i: 1 }, 5000 + 4 * MIN);
  assert.equal(c.goals[1].doneAt, 0);
  assert.throws(() => C.apply(c, { do: 'toggle', i: 99 }), /No such goal/);
});

test('ticking every goal stops the clock; un-ticking one carries on from there', () => {
  let c = C.apply(C.create({ title: 'Quick', minutes: 10, goals: ['a', 'b'] }), { do: 'start' }, T);
  c = C.apply(c, { do: 'toggle', i: 0 }, T + 2 * MIN);
  c = C.apply(c, { do: 'toggle', i: 1 }, T + 7 * MIN);
  assert.equal(c.finishedAt, 7 * MIN);
  assert.equal(C.elapsed(c, T + 60 * MIN), 7 * MIN);
  assert.equal(C.view(c, T + 60 * MIN).timeUp, false);
  c = C.apply(c, { do: 'toggle', i: 1 }, T + 20 * MIN);
  assert.equal(c.finishedAt, 0);
  assert.equal(C.elapsed(c, T + 21 * MIN), 8 * MIN);
});

test("time's up when the limit passes; 0 minutes means no limit", () => {
  const timed = C.apply(C.create({ title: 't', minutes: 30, goals: ['a'] }), { do: 'start' }, T);
  assert.equal(C.view(timed, T + 31 * MIN).timeUp, true);
  assert.equal(C.view(timed, T + 31 * MIN).running, false);
  const open = C.apply(C.create({ title: 't', minutes: 0, goals: ['a'] }), { do: 'start' }, T);
  assert.equal(C.view(open, T + 900 * MIN).timeUp, false);
});

test('set cleans the input and starts over; reset keeps the goals', () => {
  let c = C.apply(C.create(), { do: 'toggle', i: 0 }, T);
  c = C.apply(c, { do: 'set', title: '  Speedrun\u0007 ', minutes: '45', goals: ['Wood', '', '  Iron  ', 'x'.repeat(80)] });
  assert.equal(c.title, 'Speedrun');
  assert.equal(c.minutes, 45);
  assert.deepEqual(c.goals.map((g) => g.text), ['Wood', 'Iron', 'x'.repeat(40)]);
  assert.equal(c.startedAt, 0);
  assert.throws(() => C.apply(c, { do: 'set', title: 'x', goals: ['', ' '] }), /at least one goal/);
  c = C.apply(C.apply(c, { do: 'toggle', i: 0 }, T), { do: 'reset' });
  assert.equal(c.startedAt, 0);
  assert.equal(c.goals.length, 3);
  assert.equal(c.goals[0].doneAt, 0);
  assert.throws(() => C.apply(c, { do: 'nope' }), /Unknown action/);
});

test('restore survives a broken or old state.json', () => {
  assert.equal(C.restore(null).title, 'Beat Minecraft in 2 hours');
  assert.equal(C.restore({ goals: 'x' }).goals.length, 8);
  const c = C.restore({ title: 'T', minutes: 5, goals: [{ text: 'a', doneAt: 42 }, 'b'], startedAt: 9, pausedMs: -3 });
  assert.equal(c.goals[0].doneAt, 42);
  assert.equal(c.goals[1].text, 'b');
  assert.equal(c.startedAt, 9);
  assert.equal(c.pausedMs, 0);
});
