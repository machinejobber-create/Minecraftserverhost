'use strict';
// In-game /report: what a player may file, what stops abuse of it, and who a token lets in.
// Run: node --test test/game-reports.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const store = require('../src/store');
const { GameReports, REASONS, STATUS, COOLDOWN_MS } = require('../src/game-reports');

store.save = () => Promise.resolve();
store.load = () => Promise.resolve(undefined);

const inst = (id = 's1', name = 'Survival') => ({ cfg: { id, name, owner: 'u1' } });
const file = (g, over = {}) =>
  g.create({ inst: inst(), reporter: 'Alice', accused: 'Bob', reason: 'cheating', ...over });

test('a report keeps who, who by, why and which server', () => {
  const g = new GameReports();
  const r = file(g, { note: 'flying over spawn', world: 'world' });
  assert.equal(r.accused, 'Bob');
  assert.equal(r.reporter, 'Alice');
  assert.equal(r.reason, 'cheating');
  assert.equal(r.serverId, 's1');
  assert.equal(r.serverName, 'Survival');
  assert.equal(r.note, 'flying over spawn');
  assert.equal(r.status, 'open');
  assert.match(r.number, /^GR-\d{5}$/);
});

test('numbers do not repeat', () => {
  const g = new GameReports();
  const a = file(g);
  g.lastReport = null;
  const b = g.create({ inst: inst(), reporter: 'Carol', accused: 'Bob', reason: 'spam' });
  assert.notEqual(a.number, b.number);
});

test('you cannot report yourself, a made-up reason, or a name that is not a name', () => {
  const g = new GameReports();
  assert.throws(() => file(g, { accused: 'Alice' }), /cannot report yourself/i);
  assert.throws(() => file(g, { reason: 'because' }), /not one of the reasons/i);
  assert.throws(() => file(g, { accused: 'no' }), /not a Minecraft name/i);
  assert.throws(() => file(g, { accused: 'bad name!' }), /not a Minecraft name/i);
});

test('self-report is caught whatever the capitals', () => {
  const g = new GameReports();
  assert.throws(() => g.create({ inst: inst(), reporter: 'Alice', accused: 'ALICE', reason: 'spam' }), /yourself/i);
});

test('one player cannot spam reports, but another player is not blocked by them', () => {
  const g = new GameReports();
  file(g);
  assert.throws(() => file(g, { accused: 'Dave' }), /Wait \d+s/);
  // Somebody else reporting at the same moment is a different person, not spam.
  assert.doesNotThrow(() => g.create({ inst: inst(), reporter: 'Carol', accused: 'Bob', reason: 'spam' }));
});

test('the cooldown is per server, so one server cannot mute a report on another', () => {
  const g = new GameReports();
  file(g);
  assert.doesNotThrow(() => g.create({ inst: inst('s2', 'Creative'), reporter: 'Alice', accused: 'Bob', reason: 'spam' }));
});

test('the cooldown lets go once it has run out', () => {
  const g = new GameReports();
  const r = file(g);
  r.at = Date.now() - COOLDOWN_MS - 1000;
  assert.equal(g.onCooldown('s1', 'Alice'), 0);
  assert.doesNotThrow(() => file(g, { accused: 'Dave' }));
});

test('a long note is cut rather than stored whole', () => {
  const g = new GameReports();
  const r = file(g, { note: 'x'.repeat(5000) });
  assert.ok(r.note.length <= 400, `note was ${r.note.length} long`);
});

test('open reports on the same player are counted, resolved ones are not', () => {
  const g = new GameReports();
  const a = file(g);
  const b = g.create({ inst: inst(), reporter: 'Carol', accused: 'Bob', reason: 'spam' });
  assert.equal(g.countAgainst('s1', 'Bob'), 2);
  assert.equal(g.countAgainst('s1', 'bob'), 2, 'the name should not be case sensitive');
  g.setStatus(a, 'resolved', 'Staff');
  assert.equal(g.countAgainst('s1', 'Bob'), 1);
  g.setStatus(b, 'dismissed', 'Staff');
  assert.equal(g.countAgainst('s1', 'Bob'), 0);
});

test('a report on another server is not counted against this one', () => {
  const g = new GameReports();
  file(g);
  g.create({ inst: inst('s2', 'Creative'), reporter: 'Carol', accused: 'Bob', reason: 'spam' });
  assert.equal(g.countAgainst('s1', 'Bob'), 1);
});

test('claiming records who, and the history keeps every step', () => {
  const g = new GameReports();
  const r = file(g);
  g.setStatus(r, 'claimed', 'Daniel');
  assert.equal(r.status, 'claimed');
  assert.equal(r.claimedBy, 'Daniel');
  g.setStatus(r, 'resolved', 'Daniel', 'banned them');
  assert.equal(r.status, 'resolved');
  assert.equal(r.history.length, 2);
  assert.equal(r.history[1].note, 'banned them');
  assert.throws(() => g.setStatus(r, 'maybe', 'Daniel'), /not a status/i);
});

test('search filters by server, status and player, newest first', () => {
  const g = new GameReports();
  const a = file(g);
  const b = g.create({ inst: inst('s2', 'Creative'), reporter: 'Carol', accused: 'Eve', reason: 'spam' });
  b.at = a.at + 1000;
  assert.equal(g.search({ serverIds: ['s1'] }).length, 1);
  assert.equal(g.search({ serverIds: ['s1', 's2'] })[0].id, b.id, 'newest should come first');
  assert.equal(g.search({ accused: 'eve' }).length, 1);
  g.setStatus(a, 'resolved', 'Staff');
  assert.equal(g.search({ status: 'open' }).length, 1);
});

test('a token only ever matches the server it belongs to, and a wrong one matches nothing', () => {
  const g = new GameReports();
  const one = inst('s1');
  const two = inst('s2');
  const t1 = g.tokenFor(one);
  const t2 = g.tokenFor(two);
  assert.ok(t1 && t2 && t1 !== t2);
  assert.equal(g.tokenFor(one), t1, 'asking twice should not mint a new token');
  assert.equal(g.instanceForToken(t1, [one, two]), one);
  assert.equal(g.instanceForToken(t2, [one, two]), two);
  assert.equal(g.instanceForToken('', [one, two]), null);
  assert.equal(g.instanceForToken('nonsense', [one, two]), null);
  // A near-miss must not pass: the compare is on the whole token, not a prefix.
  assert.equal(g.instanceForToken(t1.slice(0, -1), [one, two]), null);
  assert.equal(g.instanceForToken(`${t1}x`, [one, two]), null);
});

test('a server with no token cannot be reached by an empty one', () => {
  const g = new GameReports();
  assert.equal(g.instanceForToken('', [inst('s9')]), null);
  assert.equal(g.instanceForToken(undefined, [inst('s9')]), null);
});

test('every reason and status the plugin can send has a label here', () => {
  for (const k of ['tos', 'harassment', 'threats', 'inappropriate', 'spam', 'cheating', 'other']) {
    assert.ok(REASONS[k] && REASONS[k].label, `no label for ${k}`);
  }
  for (const k of ['open', 'claimed', 'resolved', 'dismissed']) assert.ok(STATUS[k], `no label for ${k}`);
});

test('old plugin jars still file reports: legacy reasons map onto the new ones', () => {
  const g = new GameReports();
  const r = file(g, { reason: 'chat' });
  assert.equal(r.reason, 'harassment');
  const g2 = new GameReports();
  assert.equal(g2.create({ inst: inst(), reporter: 'Ann', accused: 'Bob', reason: 'skin' }).reason, 'inappropriate');
});

test('chat context is kept, trimmed and capped', () => {
  const g = new GameReports();
  const r = file(g, { context: ['hi', '  ', 'x'.repeat(500), ...Array.from({ length: 15 }, (_, i) => `line ${i}`)] });
  assert.equal(r.context.length, 10);
  assert.ok(r.context.every((l) => l.length <= 200));
  assert.equal(file(g, { reporter: 'Zed' }).context.length, 0);
});

test('the accused can respond only to a report that names them', () => {
  const g = new GameReports();
  const r = file(g);
  assert.throws(() => g.respond({ inst: inst(), number: r.number, player: 'Carol', message: 'not me' }), /no report/i);
  assert.throws(() => g.respond({ inst: inst(), number: r.number, player: 'Bob', message: '   ' }), /say what happened/i);
  const out = g.respond({ inst: inst(), number: r.number.toLowerCase(), player: 'bob', contact: 'bob#1234', message: 'they started it' });
  assert.equal(out.response.message, 'they started it');
  assert.equal(out.response.contact, 'bob#1234');
});

test('a moderation action stamps every report naming that player', () => {
  const g = new GameReports();
  file(g);
  g.create({ inst: inst('s2', 'Other'), reporter: 'Carol', accused: 'Bob', reason: 'spam' });
  const n = g.noteAction({ id: 'TH-000007', type: 'ban' }, { username: 'someone', mcName: 'Bob' });
  assert.equal(n, 2);
  assert.ok([...g.reports.values()].every((r) => r.actionId === 'TH-000007'));
  // Doing it again does not stack duplicates.
  assert.equal(g.noteAction({ id: 'TH-000007', type: 'ban' }, { username: 'x', mcName: 'Bob' }), 0);
  assert.equal(g.noteAction({ id: 'TH-000008', type: 'warn' }, { username: 'Bob' }), 2, 'username matches too');
});
