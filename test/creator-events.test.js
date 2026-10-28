'use strict';
// Unit tests for creator event spot claims (node --test, zero deps).
// Run: node --test test/creator-events.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const store = require('../src/store');
const { CreatorEvents } = require('../src/creator-events');

let db = {};
store.save = (name, data) => ((db[name] = JSON.parse(JSON.stringify(data))), Promise.resolve());
store.load = (name) => Promise.resolve(db[name]);

const fresh = async () => {
  db = {};
  const ce = new CreatorEvents();
  await ce.ready;
  return ce;
};
const user = (id, extra = {}) => ({ id, username: `user${id}`, role: 'creator', mcName: `Mc${id}`, ...extra });

test('the SMP event lists with all 20 spots open', async () => {
  const ce = await fresh();
  const [ev] = ce.listFor(null);
  assert.equal(ev.slug, 'creator-smp');
  assert.equal(ev.cap, 20);
  assert.equal(ev.spotsLeft, 20);
  assert.equal(ev.joined, false);
});

test('join claims a spot, is idempotent, and reports joined state', async () => {
  const ce = await fresh();
  const u = user('u1');
  const ev = ce.join('creator-smp', u);
  assert.equal(ev.joined, true);
  assert.equal(ev.spotsLeft, 19);
  assert.equal(ev.spot.at > 0, true);
  // Joining again doesn't burn a second spot.
  const again = ce.join('creator-smp', u);
  assert.equal(again.spotsLeft, 19);
  assert.equal(ce.listFor(u)[0].spotsTaken, 1);
});

test('spots are capped at 20 and the 21st is refused', async () => {
  const ce = await fresh();
  for (let i = 1; i <= 20; i++) ce.join('creator-smp', user(`u${i}`));
  const full = ce.listFor(null)[0];
  assert.equal(full.spotsLeft, 0);
  assert.throws(() => ce.join('creator-smp', user('u21')), /full/);
  assert.equal(ce.listFor(null)[0].spotsTaken, 20);
});

test('leave frees the spot and only the owner can leave it', async () => {
  const ce = await fresh();
  ce.join('creator-smp', user('u1'));
  const after = ce.leave('creator-smp', user('u2')); // someone else's spot: no-op
  assert.equal(after.spotsTaken, 1);
  const freed = ce.leave('creator-smp', user('u1'));
  assert.equal(freed.spotsTaken, 0);
  assert.equal(freed.joined, false);
});

test('unknown event ids 404', async () => {
  const ce = await fresh();
  assert.throws(() => ce.join('nope', user('u1')), /No such event/);
});
