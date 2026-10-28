'use strict';
// store.js sends only what changed to the Realtime Database. This checks the changes it sends always leave the
// database holding exactly what a full write would have (including deletions, emptied lists and type changes),
// and that the local copy is byte-for-byte what JSON.stringify would write.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

process.env.TREEHOST_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'th-store-'));
const firebase = require('../src/firebase');
const { DATA } = require('../src/paths');

// A tiny Realtime Database: PUT replaces, PATCH sets each path, null deletes, empty objects/arrays vanish.
let db = {};
const calls = [];
const prune = (v) => {
  if (v === null || typeof v !== 'object') return v;
  const out = {};
  for (const [k, x] of Object.entries(v)) {
    const p = prune(x);
    if (p !== null && p !== undefined) out[k] = p;
  }
  return Object.keys(out).length ? out : null;
};
const setPath = (root, p, v) => {
  const parts = p.split('/');
  let node = root;
  for (const part of parts.slice(0, -1)) node = node[part] = node[part] && typeof node[part] === 'object' ? node[part] : {};
  if (v === null) delete node[parts[parts.length - 1]];
  else node[parts[parts.length - 1]] = JSON.parse(JSON.stringify(v));
};
firebase.dbEnabled = () => true;
firebase.dbGet = async (name) => (db[name] === undefined ? null : JSON.parse(JSON.stringify(db[name])));
firebase.dbSet = async (name, v) => {
  calls.push('PUT');
  db[name] = JSON.parse(JSON.stringify(v));
};
firebase.dbUpdate = async (name, update) => {
  calls.push('PATCH');
  // A real multi-path update rejects overlapping paths ("a" and "a/b"): fail loudly if we ever send one.
  const keys = Object.keys(update);
  for (const a of keys) for (const b of keys) assert.ok(a === b || !b.startsWith(a + '/'), `overlapping paths ${a} and ${b}`);
  db[name] = db[name] && typeof db[name] === 'object' ? db[name] : {};
  for (const [p, v] of Object.entries(update)) setPath(db[name], p, v);
};
const store = require('../src/store');

// What the database should hold: the data as JSON, with Firebase's rules (no empties, arrays read as index keys).
const asDb = (v) => prune(JSON.parse(JSON.stringify(v)));
// Firebase doesn't keep key order, so compare with keys sorted.
const sorted = (v) => (v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sorted(v[k])])) : v);
const norm = (v) => JSON.stringify(sorted(prune(JSON.parse(JSON.stringify(v ?? null)))));

test('changes sent as small updates leave the database exactly like a full write', async () => {
  const data = {
    users: [{ id: 'u1', name: 'Steve' }, { id: 'u2', name: 'Alex', tags: ['a'] }],
    invites: [],
    settings: { theme: 'dark', when: new Date(0) },
    count: 1,
  };
  await store.load('coll');
  await store.save('coll', data);
  const steps = [
    () => (data.users[1].name = 'Alex2'),
    () => data.users.push({ id: 'u3' }),
    () => data.users.splice(0, 1),
    () => (data.users.length = 0),
    () => data.invites.push({ code: 'x' }),
    () => (data.settings = 'now a string'),
    () => (data.settings = { back: { to: 'object' } }),
    () => (data.count = undefined),
    () => (data.extra = { list: [1, null, 3] }),
    () => delete data.extra,
    () => (data.users = { u9: { id: 'u9' } }), // array becomes object
    () => (data.users = [{ id: 'z' }]), // and back
  ];
  for (const [i, step] of steps.entries()) {
    calls.length = 0;
    step();
    await store.save('coll', data);
    assert.deepStrictEqual(norm(db.coll), norm(asDb(data)), `after step ${i}: ${step}`);
    assert.ok(!calls.includes('PUT'), `step ${i} should be an update, not a full write`);
    const local = fs.readFileSync(path.join(DATA, 'coll.json'), 'utf8');
    assert.strictEqual(local, JSON.stringify(data), `local copy after step ${i}`);
  }
});

test('nothing changed: nothing sent', async () => {
  const data = { a: { b: 1 } };
  await store.save('quiet', data);
  calls.length = 0;
  await store.save('quiet', data);
  assert.deepStrictEqual(calls, []);
});

test('a collection that is a list (keys are indexes) and whole-collection type changes', async () => {
  let data = [{ t: 1 }, { t: 2 }];
  await store.save('list', data);
  data.push({ t: 3 });
  await store.save('list', data);
  assert.deepStrictEqual(norm(db.list), norm(asDb(data)));
  data = { now: 'object' };
  await store.save('list', data);
  assert.deepStrictEqual(norm(db.list), norm(asDb(data)));
});

test('keys a database path cannot hold fall back to a full write', async () => {
  await store.save('odd', { 'a.b': 1 });
  calls.length = 0;
  await store.save('odd', { 'a.b': 2 });
  assert.deepStrictEqual(calls, ['PUT']);
});

test('a burst of saves becomes one write of the newest state', async () => {
  const data = { n: 0 };
  await store.save('burst', data);
  calls.length = 0;
  const writes = [];
  for (let i = 1; i <= 50; i++) {
    data.n = i;
    writes.push(store.save('burst', data));
  }
  await Promise.all(writes);
  assert.strictEqual(calls.length, 1);
  assert.strictEqual(db.burst.n, 50);
});

test('a loaded collection is diffed against what the database already holds', async () => {
  db.preexisting = { users: { 0: { id: 'a' }, 1: { id: 'b' } } };
  const data = await store.load('preexisting');
  calls.length = 0;
  data.users[1].id = 'c';
  await store.save('preexisting', data);
  assert.deepStrictEqual(calls, ['PATCH']);
  assert.strictEqual(db.preexisting.users[1].id, 'c');
});

test.after(() => fs.rmSync(process.env.TREEHOST_DATA, { recursive: true, force: true }));
