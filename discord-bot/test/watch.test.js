'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { readStatus, nextWatch, statusAfter, readFund, sameFund, lasted } = require('../src/watch');

const siteUrl = 'https://site.test';
const json = (body, status = 200) => new Response(JSON.stringify(body), { status });
const services = (...oks) => ({ services: oks.map((ok, i) => ({ id: `s${i}`, label: `Service ${i}`, ok })) });
const failure = (code) => Object.assign(new TypeError('fetch failed'), { cause: { code } });
const router = (site, reference = () => json({ url: 'wss://gateway' })) => async (url) => (String(url).startsWith(siteUrl) ? site() : reference());

test('every service working reads as online, and a failing one names it', async () => {
  assert.deepEqual(await readStatus({ siteUrl, fetchImpl: router(() => json(services(true, true))) }), { state: 'online', problems: [] });
  assert.deepEqual(await readStatus({ siteUrl, fetchImpl: router(() => json(services(true, false))) }), { state: 'degraded', problems: ['Service 1'] });
});

test('a site that fails while the internet works is an outage', async () => {
  const refused = () => { throw failure('ECONNREFUSED'); };
  assert.equal((await readStatus({ siteUrl, fetchImpl: router(refused) })).state, 'outage');
  assert.equal((await readStatus({ siteUrl, fetchImpl: router(() => json({}, 502)) })).state, 'outage');
});

test('trouble on the bot\'s own connection is never reported as an outage', async () => {
  const refused = () => { throw failure('ENOTFOUND'); };
  const offline = await readStatus({ siteUrl, fetchImpl: router(refused, refused) });
  assert.equal(offline.state, null);
  assert.match(offline.why, /offline/);
  // What Spectrum's Security Shield does to a blocked site.
  const blocked = await readStatus({ siteUrl, fetchImpl: router(() => { throw failure('ERR_SSL_WRONG_VERSION_NUMBER'); }) });
  assert.equal(blocked.state, null);
  assert.match(blocked.why, /TLS/);
});

test('an answer that can\'t be read tells us nothing', async () => {
  assert.equal((await readStatus({ siteUrl, fetchImpl: router(() => json({}, 404)) })).state, null);
  assert.equal((await readStatus({ siteUrl, fetchImpl: router(() => new Response('<html>')) })).state, null);
  assert.equal((await readStatus({ siteUrl, fetchImpl: router(() => json({ services: 'none' })) })).state, null);
});

test('the first reading only sets the starting point', () => {
  const { watch, change } = nextWatch(undefined, { state: 'outage', problems: [] }, 1000);
  assert.equal(change, null);
  assert.equal(watch.current, 'outage');
});

test('a change needs two readings in a row, and then fires once', () => {
  const down = { state: 'outage', problems: [] };
  let step = nextWatch({ current: 'online', since: 0 }, down, 60000);
  assert.equal(step.change, null);
  step = nextWatch(step.watch, down, 120000);
  assert.deepEqual(step.change, { from: 'online', to: 'outage', problems: [], lastedMs: 120000 });
  step = nextWatch(step.watch, down, 180000);
  assert.equal(step.change, null);
});

test('one bad reading between good ones posts nothing', () => {
  let step = nextWatch({ current: 'online', since: 0 }, { state: 'outage' }, 1);
  step = nextWatch(step.watch, { state: 'online' }, 2);
  step = nextWatch(step.watch, { state: 'outage' }, 3);
  assert.equal(step.change, null);
});

test('a reading that tells us nothing starts the count again', () => {
  let step = nextWatch({ current: 'online', since: 0 }, { state: 'outage' }, 1);
  step = nextWatch(step.watch, { state: null }, 2);
  step = nextWatch(step.watch, { state: 'outage' }, 3);
  assert.equal(step.change, null);
  assert.equal(step.watch.current, 'online');
});

test('a recovery says how long it lasted', () => {
  const after = statusAfter({ to: 'online', problems: [], lastedMs: 5 * 60000 }, { state: 'outage' }, { resume: 'online' }, 9);
  assert.equal(after.status.state, 'online');
  assert.match(after.text, /5 minutes/);
});

test('before launch, a recovery goes back to Pre-launch', () => {
  const down = statusAfter({ to: 'outage', problems: [] }, undefined, {}, 1);
  assert.equal(down.status.state, 'outage');
  assert.equal(down.resume, 'prelaunch');
  const up = statusAfter({ to: 'online', problems: [], lastedMs: 60000 }, down.status, { resume: down.resume }, 2);
  assert.equal(up.status.state, 'prelaunch');
});

test('planned maintenance is left alone', () => {
  assert.equal(statusAfter({ to: 'outage', problems: [] }, { state: 'maintenance' }, {}), null);
  assert.equal(statusAfter({ to: 'online', problems: [], lastedMs: 1 }, { state: 'maintenance' }, {}), null);
});

test('going from an outage to partial trouble still remembers what to go back to', () => {
  const after = statusAfter({ to: 'degraded', problems: ['Billing (Stripe)'] }, { state: 'outage' }, { resume: 'prelaunch' });
  assert.equal(after.resume, 'prelaunch');
  assert.match(after.text, /Billing/);
});

test('the fund reads in dollars from the site', async () => {
  const fetchImpl = async () => json({ raisedCents: 1250, targetCents: 200000 });
  assert.deepEqual(await readFund({ siteUrl, fetchImpl }), { raised: 12.5, target: 2000 });
});

test('a failed or odd fund answer never reads as $0', async () => {
  for (const fetchImpl of [
    async () => { throw new Error('down'); },
    async () => json({}, 500),
    async () => json({ raisedCents: -1, targetCents: 100 }),
    async () => json({ raisedCents: '5', targetCents: 100 }),
    async () => json({ raisedCents: 5, targetCents: 0 }),
    async () => new Response('<html>'),
  ]) assert.equal(await readFund({ siteUrl, fetchImpl }), null);
});

test('the bar only updates when the numbers change', () => {
  assert.equal(sameFund({ raised: 1, target: 2 }, { raised: 1, target: 2 }), true);
  assert.equal(sameFund({ raised: 1, target: 2 }, { raised: 2, target: 2 }), false);
  assert.equal(sameFund(undefined, { raised: 1, target: 2 }), false);
});

test('durations read naturally', () => {
  assert.equal(lasted(1000), '1 minute');
  assert.equal(lasted(5 * 60000), '5 minutes');
  assert.equal(lasted(90 * 60000), '1.5 hours');
});
