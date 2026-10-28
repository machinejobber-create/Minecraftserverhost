'use strict';
// What the Privacy Policy and Terms promise about keeping records, checked against the code that keeps them:
// moderation records go 3 years after the action ends, and copyright notices count toward the repeat-infringer rule.
// Run: node --test test/retention.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const store = require('../src/store');
const { Moderation } = require('../src/moderation');

store.save = () => Promise.resolve();
store.load = () => Promise.resolve(undefined);

const DAY = 86400000;
const action = (id, fields) => ({ id, type: 'warn', target: 'account', reason: 'other', status: 'done', createdAt: Date.now(), customer: { id: 'u1' }, history: [], evidence: [], ...fields });

test('moderation records are deleted 3 years after the action ends, not while it applies', async () => {
  const m = new Moderation();
  const now = Date.now();
  m.actions.set('A', action('A', { createdAt: now - 4 * 365 * DAY })); // ended 4 years ago
  m.actions.set('B', action('B', { createdAt: now - 2 * 365 * DAY })); // 2 years ago: kept
  m.actions.set('C', action('C', { type: 'ban', status: 'active', createdAt: now - 5 * 365 * DAY })); // permanent ban still in force
  m.actions.set('D', action('D', { type: 'suspend', status: 'lifted', createdAt: now - 5 * 365 * DAY, lifted: { at: now - 365 * DAY } })); // lifted a year ago
  const n = await m.prune(now);
  assert.equal(n, 1);
  assert.deepEqual([...m.actions.keys()].sort(), ['B', 'C', 'D']);
});

test('copyright strikes: valid notices in the last 12 months, countered (lifted) ones excluded', () => {
  const m = new Moderation();
  const now = Date.now();
  m.actions.set('1', action('1', { reason: 'copyright', createdAt: now - 10 * DAY }));
  m.actions.set('2', action('2', { reason: 'copyright', createdAt: now - 200 * DAY }));
  m.actions.set('3', action('3', { reason: 'copyright', createdAt: now - 400 * DAY })); // older than 12 months
  m.actions.set('4', action('4', { reason: 'copyright', status: 'lifted', createdAt: now - 5 * DAY })); // countered
  m.actions.set('5', action('5', { reason: 'abuse', createdAt: now - 5 * DAY })); // not copyright
  m.actions.set('6', action('6', { reason: 'copyright', createdAt: now - 5 * DAY, customer: { id: 'u2' } })); // someone else
  assert.equal(m.copyrightStrikes('u1', now), 2);
  m.actions.set('7', action('7', { reason: 'copyright', createdAt: now - DAY }));
  assert.equal(m.copyrightStrikes('u1', now), 3);
});
