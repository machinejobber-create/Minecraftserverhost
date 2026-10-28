'use strict';
// Where Tree Host keeps its business data (accounts, plans, subscriptions, activity).
// With Firebase set up, each collection lives in the Realtime Database (so it survives losing the machine) and a
// local copy is kept in the data folder as a backup. Without Firebase, only the local JSON files are used.
const fsp = require('fs').promises;
const crypto = require('crypto');
const path = require('path');
const { DATA } = require('./paths');
const firebase = require('./firebase');

const writers = new Map(); // name -> { pending, running }
// What the Realtime Database holds for each collection, as path -> JSON text (see shape()). Saves send only the
// paths that changed, so one renewed session or edited user is a few hundred bytes, not the whole collection.
const remote = new Map();

/** Without Firebase everything lives in local files: say so once per start, not on every load and save. */
let warnedLocal = false;
function warnLocalOnly() {
  if (warnedLocal) return;
  warnedLocal = true;
  console.warn('  ⚠️  Firebase not enabled: accounts, plans, activity and the rest are kept in local files only (lost on redeploy).');
  console.warn('  ⚠️  Set FIREBASE_SERVICE_ACCOUNT and TREEHOST_TEAM=1 to enable Firebase sync.');
}

function localFile(name) {
  return path.join(DATA, `${name}.json`);
}

async function readLocal(name) {
  try {
    return JSON.parse(await fsp.readFile(localFile(name), 'utf8'));
  } catch {
    return undefined;
  }
}

async function writeLocal(name, data) {
  await fsp.mkdir(DATA, { recursive: true });
  const file = localFile(name);
  // A unique tmp name per write: two flushes of the same collection (e.g. one racing
  // shutdown, or two module inits saving in the same millisecond) can never rename over
  // each other's tmp file — pid + timestamp alone collided when two writes landed in
  // the same ms, which killed Render starts with ENOENT. Counter + random suffix makes
  // collisions impossible; the rename retry below is the belt-and-braces.
  for (let attempt = 0; ; attempt++) {
    const tmp = `${file}.${process.pid}.${Date.now()}.${(writeLocal.n = (writeLocal.n || 0) + 1).toString(36)}.${crypto.randomBytes(4).toString('hex')}.tmp`;
    try {
      await fsp.writeFile(tmp, typeof data === 'string' ? data : JSON.stringify(data), { mode: 0o600 });
      await fsp.rename(tmp, file);
      return;
    } catch (e) {
      await fsp.unlink(tmp).catch(() => {});
      if (attempt >= 2) throw e;
    }
  }
}

/**
 * The Realtime Database can't store empty arrays/objects or undefined, and it rejects keys with . $ # [ ] /.
 * Values go through JSON (drops undefined); callers normalize what they read back (missing arrays -> []).
 */
const clean = (data) => JSON.parse(JSON.stringify(data ?? null));

// Keys the database can't hold (or that would read as a path): such a collection is always written whole.
const BAD_KEY = /[.$#[\]\/]|^$/;
const isContainer = (v) => v !== null && typeof v === 'object';

/**
 * A collection as the paths a database update can address: each top-level key, and one level below for
 * objects and arrays (team-users keeps every account in one "users" array; one edit is one "users/42" path).
 * Returns null when a key can't be a path, so the caller falls back to writing the whole collection.
 */
function shape(data) {
  if (!isContainer(data)) return null;
  const top = new Map();
  top.array = Array.isArray(data);
  const entries = top.array ? data.map((v, i) => [String(i), v]) : Object.entries(data);
  for (const [k, v] of entries) {
    if (BAD_KEY.test(k)) return null;
    if (!isContainer(v) || typeof v.toJSON === 'function') {
      // JSON drops undefined/functions in objects and writes null for them in arrays
      const json = JSON.stringify(v) ?? (top.array ? 'null' : undefined);
      if (json !== undefined) top.set(k, { json });
      continue;
    }
    const children = new Map();
    children.array = Array.isArray(v);
    const inner = children.array ? v.map((cv, i) => [String(i), cv]) : Object.entries(v);
    for (const [c, cv] of inner) {
      if (BAD_KEY.test(c)) return null;
      const cj = JSON.stringify(cv) ?? (children.array ? 'null' : undefined);
      if (cj !== undefined) children.set(c, cj);
    }
    top.set(k, { children });
  }
  return top;
}

/** The collection's JSON text, put together from shape()'s pieces (so the data is serialized only once). */
function assemble(top) {
  const part = (map, body) => (map.array ? `[${[...map.values()].map(body).join(',')}]` : `{${[...map].map(([k, v]) => `${JSON.stringify(k)}:${body(v)}`).join(',')}}`);
  return part(top, (n) => (n.children ? part(n.children, (j) => j) : n.json));
}

/** The database update that turns `before` into `after` (both from shape()), as { path: value or null }. */
function diff(before, after) {
  const update = {};
  for (const [k, n] of after) {
    const p = before.get(k);
    if (!p || !!n.children !== !!p.children || (n.children && n.children.array !== p.children.array)) {
      update[k] = n.children ? Object.fromEntries([...n.children].map(([c, j]) => [c, JSON.parse(j)])) : JSON.parse(n.json);
      continue;
    }
    if (!n.children) {
      if (n.json !== p.json) update[k] = JSON.parse(n.json);
      continue;
    }
    if (!n.children.size) {
      if (p.children.size) update[k] = null; // the database has no empty objects: emptied means gone
      continue;
    }
    for (const [c, j] of n.children) if (p.children.get(c) !== j) update[`${k}/${c}`] = JSON.parse(j);
    for (const c of p.children.keys()) if (!n.children.has(c)) update[`${k}/${c}`] = null;
  }
  for (const k of before.keys()) if (!after.has(k)) update[k] = null;
  return update;
}

/**
 * Sends a collection to the database: just the changes when we know what it holds, else the whole thing.
 * data: the collection, or a function returning it (only called when a full write is needed).
 */
async function pushRemote(name, data, after = shape(typeof data === 'function' ? data() : data)) {
  const before = remote.get(name);
  if (after && before && after.array === before.array) {
    const update = diff(before, after);
    if (Object.keys(update).length) await firebase.dbUpdate(name, update);
  } else {
    await firebase.dbSet(name, typeof data === 'function' ? data() : data);
  }
  if (after) remote.set(name, after);
  else remote.delete(name);
}

/** Loads a collection. With Firebase: the database copy wins; a local-only copy is uploaded once (migration). */
async function load(name) {
  const local = await readLocal(name);
  if (!firebase.dbEnabled()) {
    warnLocalOnly();
    return local;
  }
  const fromDb = await firebase.dbGet(name);
  if (fromDb !== null && fromDb !== undefined) {
    writeLocal(name, fromDb).catch(() => {});
    const known = shape(fromDb);
    if (known) remote.set(name, known);
    return fromDb;
  }
  if (local !== undefined) {
    console.log(`  Uploading ${name} to the Firebase Realtime Database...`);
    try {
      await pushRemote(name, clean(local));
    } catch (e) {
      console.error(`  ⚠️  Failed to upload ${name} to Firebase: ${e.message}`);
      console.error(`  ⚠️  Data exists locally but not in Firebase. Check FIREBASE_SERVICE_ACCOUNT.`);
    }
  }
  return local;
}

/**
 * Saves a collection. Writes happen in order and only the newest pending version is sent,
 * so many quick saves become one database write.
 */
function save(name, data) {
  let w = writers.get(name);
  if (!w) writers.set(name, (w = { pending: null, running: null }));
  // Keep the live object and serialize it when the write happens: a burst of saves costs one copy, not one each.
  w.pending = { data: data ?? null };
  if (!w.running) w.running = new Promise((r) => setImmediate(r)).then(() => flush(name, w));
  return w.running;
}

async function flush(name, w) {
  try {
    while (w.pending !== null) {
      const live = w.pending.data;
      w.pending = null;
      const after = shape(live);
      const json = after ? assemble(after) : JSON.stringify(live);
      await writeLocal(name, json);
      if (firebase.dbEnabled()) {
        // The whole collection is only needed for a full write (first save, or keys a path can't hold).
        const whole = () => JSON.parse(json);
        for (let attempt = 1; ; attempt++) {
          try {
            await pushRemote(name, whole, after);
            break;
          } catch (e) {
            if (attempt >= 3 || w.pending !== null) {
              console.error(`  ⚠️  Could not save ${name} to Firebase: ${e.message}${w.pending !== null ? ' (a newer version follows)' : ''}`);
              console.error(`  ⚠️  Data saved locally only. Check FIREBASE_SERVICE_ACCOUNT configuration.`);
              console.error(`  ⚠️  See FIREBASE_DEBUGGING.md for troubleshooting.`);
              // Do not report success to callers when the durable Firebase copy failed. The local
              // file is only a fallback and may disappear on redeploy, so API routes must surface
              // the failed save instead of showing a misleading "saved" confirmation.
              throw e;
            }
            console.error(`  Firebase save failed (attempt ${attempt}/3), retrying...`);
            await new Promise((r) => setTimeout(r, attempt * 2000));
          }
        }
      } else {
        warnLocalOnly();
      }
    }
  } finally {
    w.running = null;
  }
}

/** Waits for every pending write (used when Tree Host shuts down). */
async function flushAll() {
  // A failing writer (e.g. a tmp file already renamed away by a racing flush) must not
  // reject shutdown — the Firebase copy is the source of truth and the next start re-reads it.
  await Promise.allSettled([...writers.values()].map((w) => w.running).filter(Boolean));
}

module.exports = { load, save, flushAll };
