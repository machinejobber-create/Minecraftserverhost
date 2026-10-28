'use strict';
// Changing your own username. It looks like a text field and it is not one, because the name is
// already written into other records:
//
//   - Moderation actions, the audit log, support chats and the activity feed all keep the name as
//     it was at the time, on purpose. A rename leaves a trail of old names behind, and NAME HISTORY
//     is the only thing connecting them to a person.
//   - A freed name is an impersonation waiting to happen: the moment "Steve" renames, the next
//     person to take "Steve" inherits every mention of Steve anywhere.
//   - Renaming is how somebody outruns a reputation. Warned on Monday, new name on Tuesday.
//
// Run: node --test test/change-username.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const store = require('../src/store');

store.save = () => Promise.resolve();
store.load = () => Promise.resolve(undefined);

const { Auth, NAME_COOLDOWN, NAME_HOLD } = require('../src/auth');

const DAY = 86400000;

function auth(...names) {
  const a = new Auth();
  a.users = names.map((n, i) => ({ id: `u${i + 1}`, username: n, role: 'customer', email: `${n.toLowerCase()}@example.test` }));
  a.nameHolds = [];
  return a;
}

test('a plain rename works and remembers the old name', async () => {
  const a = auth('Steve', 'Alex');
  const u = a.users[0];
  const r = await a.changeUsername(u, 'SteveBuilds');
  assert.deepEqual(r, { was: 'Steve', now: 'SteveBuilds', renamed: true });
  assert.equal(u.username, 'SteveBuilds');
  assert.deepEqual(a.pastNames(u), ['Steve']);
});

test('you can still sign in, with the new name', async () => {
  const a = auth('Steve');
  await a.changeUsername(a.users[0], 'SteveBuilds');
  assert.equal(a.findByLogin('stevebuilds').id, 'u1', 'sign-in follows the rename');
  assert.equal(a.findByLogin('steve'), null, 'the old name is not a second way in');
  assert.equal(a.findByLogin('Steve@example.test').id, 'u1', 'email still works');
});

test('a name somebody else has is refused', async () => {
  const a = auth('Steve', 'Alex');
  await assert.rejects(() => a.changeUsername(a.users[0], 'Alex'), /taken/i);
  await assert.rejects(() => a.changeUsername(a.users[0], 'ALEX'), /taken/i, 'case is not a way around it');
});

test('the rules that apply at sign-up apply here too', async () => {
  const a = auth('Steve');
  const u = a.users[0];
  await assert.rejects(() => a.changeUsername(u, 'ab'), /3-32/);
  await assert.rejects(() => a.changeUsername(u, 'has spaces'), /3-32/);
  await assert.rejects(() => a.changeUsername(u, ''), /Enter the username/);
  // The whole point of the reserved list is that nobody can pretend to be the team. A rename must
  // not be the back door into it.
  await assert.rejects(() => a.changeUsername(u, 'TreeHostSupport'), /reserved/i);
  await assert.rejects(() => a.changeUsername(u, 'admin2'), /reserved/i);
});

test('you cannot rename again straight away', async () => {
  const a = auth('Steve');
  const u = a.users[0];
  await a.changeUsername(u, 'SteveBuilds');
  await assert.rejects(
    () => a.changeUsername(u, 'SteveAgain'),
    (e) => e.code === 'NAME_COOLDOWN' && /30 days/.test(e.message),
  );
  // ...and the clock is real.
  const later = Date.now() + NAME_COOLDOWN + DAY;
  const r = await a.changeUsername(u, 'SteveAgain', { now: later });
  assert.equal(r.now, 'SteveAgain');
  assert.deepEqual(a.pastNames(u), ['Steve', 'SteveBuilds']);
});

test('the name you let go of is held, so nobody can step into it', async () => {
  const a = auth('Steve', 'Impostor');
  await a.changeUsername(a.users[0], 'SteveBuilds');
  await assert.rejects(() => a.changeUsername(a.users[1], 'Steve'), /held/i);
  // And it is only held for a while, not forever.
  const later = Date.now() + NAME_HOLD + DAY;
  const r = await a.changeUsername(a.users[1], 'Steve', { now: later });
  assert.equal(r.now, 'Steve');
});

test('you can take your own old name back during the hold', async () => {
  const a = auth('Steve');
  const u = a.users[0];
  await a.changeUsername(u, 'SteveBuilds');
  const later = Date.now() + NAME_COOLDOWN + DAY;
  const r = await a.changeUsername(u, 'Steve', { now: later });
  assert.equal(r.now, 'Steve', 'the hold is for you, not against you');
});

test('changing only the capitalisation of your own name is free', async () => {
  const a = auth('steve');
  const u = a.users[0];
  const r = await a.changeUsername(u, 'Steve');
  assert.equal(r.renamed, false);
  assert.equal(u.username, 'Steve');
  assert.deepEqual(a.pastNames(u), [], 'not a new name, so not a new entry in the history');
  assert.deepEqual(a.nameHolds, [], 'and nothing to hold');
  // ...so it does not burn the 30 days either.
  const r2 = await a.changeUsername(u, 'SteveBuilds');
  assert.equal(r2.renamed, true);
});

test('setting your own name to what it already is says so', async () => {
  const a = auth('Steve');
  await assert.rejects(() => a.changeUsername(a.users[0], 'Steve'), /already your username/);
});

test('the history is capped, so a decade of renames cannot grow without end', async () => {
  const a = auth('name00');
  const u = a.users[0];
  for (let i = 1; i <= 25; i++) {
    await a.changeUsername(u, `name${String(i).padStart(2, '0')}`, { now: Date.now() + i * (NAME_COOLDOWN + DAY) });
  }
  assert.equal(a.pastNames(u).length, 20);
  assert.equal(a.pastNames(u).at(-1), 'name24', 'the most recent names are the ones kept');
});

test('expired holds are cleared out rather than piling up', async () => {
  const a = auth('Steve');
  const u = a.users[0];
  await a.changeUsername(u, 'NameOne');
  const later = Date.now() + NAME_HOLD + DAY;
  await a.changeUsername(u, 'NameTwo', { now: later });
  assert.equal(a.nameHolds.length, 1, 'the expired hold went when the next one was added');
  assert.equal(a.nameHolds[0].name, 'nameone');
});

test('holds survive a restart', async (t) => {
  const a = auth('Steve');
  await a.changeUsername(a.users[0], 'SteveBuilds');
  const saved = JSON.parse(JSON.stringify(a.nameHolds));

  // store.load is shared, and node --test runs files in parallel: swapping it without putting it
  // back makes some other suite fail somewhere else, once, and look like a flake. Restored in
  // t.after so it goes back even if an assertion throws first.
  const original = store.load;
  t.after(() => { store.load = original; });
  store.load = () => Promise.resolve({ users: {}, nameHolds: saved });

  const b = new Auth();
  await b.init();
  assert.ok(b.heldName('Steve'), 'a hold that lasts until the next deploy protects nobody');
});
