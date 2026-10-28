'use strict';
// World + plugin backups for a server: plain folder copies under data/backups/<server id>/<backup id>/.
const fsp = require('fs').promises;
const path = require('path');
const crypto = require('crypto');
const { DATA } = require('./paths');

const ROOT = path.join(DATA, 'backups');
const KEEP_AUTOMATIC = 7; // automatic backups kept per server (manual ones are kept until deleted)

async function dirSize(p) {
  let total = 0;
  let entries;
  try {
    entries = await fsp.readdir(p, { withFileTypes: true });
  } catch {
    return 0;
  }
  for (const e of entries) {
    const full = path.join(p, e.name);
    if (e.isDirectory()) total += await dirSize(full);
    else if (e.isFile()) total += (await fsp.lstat(full).catch(() => ({ size: 0 }))).size;
  }
  return total;
}

/**
 * Copies a folder. Files a running server keeps locked (session.lock, some plugin databases) can't be read on
 * Windows; they are skipped and listed instead of failing the whole backup.
 */
async function copyDir(src, dest, skipped, rel = '') {
  await fsp.mkdir(dest, { recursive: true });
  for (const e of await fsp.readdir(src, { withFileTypes: true })) {
    const from = path.join(src, e.name);
    const to = path.join(dest, e.name);
    if (e.isSymbolicLink()) continue; // never follow links out of the server folder
    if (e.isDirectory()) await copyDir(from, to, skipped, path.join(rel, e.name));
    else if (!e.isFile() || e.name === 'session.lock') continue;
    else {
      try {
        await fsp.copyFile(from, to);
      } catch (err) {
        if (!['EBUSY', 'EPERM', 'EACCES'].includes(err.code)) throw err;
        skipped.push(path.join(rel, e.name));
      }
    }
  }
}

/** Folders a backup contains: the world folders plus the plugins/mods folder (plugin configs and data). */
async function backupFolders(inst) {
  const level = (await inst.getProperties())['level-name'] || 'world';
  const names = inst.kind === 'proxy' ? ['plugins'] : [level, `${level}_nether`, `${level}_the_end`, inst.pluginDirName];
  const out = [];
  for (const n of names) {
    const st = await fsp.lstat(path.join(inst.dir, n)).catch(() => null);
    if (st && st.isDirectory()) out.push(n);
  }
  return out;
}

async function walkFiles(root, rel = '') {
  const out = [];
  for (const entry of await fsp.readdir(path.join(root, rel), { withFileTypes: true })) {
    if (entry.isSymbolicLink()) continue;
    const child = rel ? path.join(rel, entry.name) : entry.name;
    if (entry.isDirectory()) out.push(...await walkFiles(root, child));
    else if (entry.isFile() && entry.name !== 'backup.json' && entry.name !== 'integrity.json') out.push(child.split(path.sep).join('/'));
  }
  return out;
}

async function fileHash(file) {
  const hash = crypto.createHash('sha256');
  const stream = require('fs').createReadStream(file);
  for await (const chunk of stream) hash.update(chunk);
  return hash.digest('hex');
}

/** Build a streaming SHA-256 manifest after a backup is written. */
async function writeIntegrity(root) {
  const files = {};
  for (const rel of await walkFiles(root)) files[rel] = await fileHash(path.join(root, rel));
  const manifest = { algorithm: 'sha256', createdAt: Date.now(), files };
  await fsp.writeFile(path.join(root, 'integrity.json'), JSON.stringify(manifest, null, 2));
  return { algorithm: manifest.algorithm, fileCount: Object.keys(files).length, checkedAt: manifest.createdAt, status: 'verified' };
}

/** Verify every file against the backup's manifest without loading entire worlds into memory. */
async function verify(inst, id) {
  const root = path.resolve(backupDir(inst, id));
  const meta = JSON.parse(await fsp.readFile(path.join(root, 'backup.json'), 'utf8').catch(() => 'null'));
  if (!meta) throw Object.assign(new Error('Backup not found'), { status: 404 });
  const manifest = JSON.parse(await fsp.readFile(path.join(root, 'integrity.json'), 'utf8').catch(() => 'null'));
  if (!manifest || manifest.algorithm !== 'sha256' || !manifest.files || typeof manifest.files !== 'object') {
    return { id, status: 'unverified', message: 'This backup predates integrity manifests. Create a fresh backup to get checksum verification.' };
  }
  const expected = Object.keys(manifest.files).sort();
  const actual = (await walkFiles(root)).sort();
  const changed = [];
  for (const rel of expected) {
    if (!actual.includes(rel) || await fileHash(path.join(root, rel)) !== manifest.files[rel]) changed.push(rel);
  }
  const missing = expected.filter((rel) => !actual.includes(rel));
  const added = actual.filter((rel) => !Object.prototype.hasOwnProperty.call(manifest.files, rel));
  const ok = !changed.length && !missing.length && !added.length;
  const checkedAt = Date.now();
  meta.integrity = { algorithm: 'sha256', fileCount: expected.length, checkedAt, status: ok ? 'verified' : 'failed' };
  await fsp.writeFile(path.join(root, 'backup.json'), JSON.stringify(meta, null, 2));
  return {
    id, status: ok ? 'verified' : 'failed', checkedAt,
    fileCount: expected.length, changed: changed.slice(0, 50), missing: missing.slice(0, 50), added: added.slice(0, 50),
    message: ok ? 'Every backed-up file matches its SHA-256 checksum.' : 'The backup contents do not match the original integrity manifest. Do not restore it until support has reviewed it.',
  };
}

async function list(inst) {
  const dir = path.join(ROOT, inst.cfg.id);
  let entries;
  try {
    entries = await fsp.readdir(dir);
  } catch {
    return [];
  }
  const out = [];
  for (const id of entries) {
    try {
      out.push(JSON.parse(await fsp.readFile(path.join(dir, id, 'backup.json'), 'utf8')));
    } catch {
      /* incomplete backup: ignore */
    }
  }
  return out.sort((a, b) => b.createdAt - a.createdAt);
}

/** Makes a backup. While the server runs, it saves and pauses world writes so the copy is consistent. */
async function create(inst, { label = '', by = 'Tree Host', automatic = false, maxManual = 0 } = {}) {
  if (maxManual && !automatic && (await list(inst)).filter((b) => !b.automatic).length >= maxManual) {
    throw Object.assign(new Error(`You can keep up to ${maxManual} backups on this plan. Delete an old one first.`), { status: 400 });
  }
  if (inst.backingUp) throw Object.assign(new Error('A backup of this server is already running.'), { status: 400 });
  inst.backingUp = true;
  const running = inst.proc && inst.status === 'running' && inst.kind !== 'proxy';
  try {
    const folders = await backupFolders(inst);
    if (!folders.length) throw Object.assign(new Error('Nothing to back up yet: start the server once to create its world.'), { status: 400 });
    if (running) {
      inst.write('save-off');
      inst.write('save-all flush');
      await new Promise((r) => setTimeout(r, 4000));
    }
    const id = `${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}-${crypto.randomBytes(2).toString('hex')}`;
    const dest = path.join(ROOT, inst.cfg.id, id);
    await fsp.mkdir(dest, { recursive: true });
    const skipped = [];
    for (const f of folders) await copyDir(path.join(inst.dir, f), path.join(dest, f), skipped, f);
    const meta = {
      id,
      createdAt: Date.now(),
      label: String(label || '').slice(0, 80) || (automatic ? 'Automatic backup' : 'Backup'),
      by,
      automatic,
      folders,
      size: await dirSize(dest),
      version: `${inst.provider.label} ${inst.cfg.version}`,
      skipped,
    };
    meta.integrity = await writeIntegrity(dest);
    await fsp.writeFile(path.join(dest, 'backup.json'), JSON.stringify(meta, null, 2));
    if (automatic) await prune(inst);
    return meta;
  } finally {
    if (running && inst.proc) inst.write('save-on');
    inst.backingUp = false;
  }
}

async function prune(inst) {
  const autos = (await list(inst)).filter((b) => b.automatic);
  // Customer servers keep fewer automatic backups (they take disk space on the host).
  for (const b of autos.slice(inst.isCustomer ? 3 : KEEP_AUTOMATIC)) await remove(inst, b.id);
}

function backupDir(inst, id) {
  if (!/^[\w-]+$/.test(id)) throw Object.assign(new Error('Backup not found'), { status: 404 });
  return path.join(ROOT, inst.cfg.id, id);
}

/** Puts a backup back: replaces the world folders and plugins folder with the backup's copies. */
async function restore(inst, id) {
  if (inst.proc || inst.status !== 'stopped') throw Object.assign(new Error('Stop the server before restoring a backup.'), { status: 400 });
  const src = backupDir(inst, id);
  const meta = JSON.parse(await fsp.readFile(path.join(src, 'backup.json'), 'utf8').catch(() => 'null'));
  if (!meta) throw Object.assign(new Error('Backup not found'), { status: 404 });
  for (const f of meta.folders) {
    await fsp.rm(path.join(inst.dir, f), { recursive: true, force: true });
    await fsp.cp(path.join(src, f), path.join(inst.dir, f), { recursive: true, force: true });
  }
  return meta;
}

async function remove(inst, id) {
  await fsp.rm(backupDir(inst, id), { recursive: true, force: true });
}

async function removeAll(serverId) {
  await fsp.rm(path.join(ROOT, serverId), { recursive: true, force: true }).catch(() => {});
}

/** A path inside a backup, checked so it can't leave the backup (or the server folder it's restored into). */
function insidePath(root, rel) {
  const clean = path.normalize(String(rel || '').replace(/\\/g, '/')).replace(/^([/\\])+/, '');
  if (clean.split(/[/\\]/).includes('..')) throw Object.assign(new Error('That path is not allowed.'), { status: 400 });
  const full = path.resolve(root, clean === '.' ? '' : clean);
  if (full !== root && !full.startsWith(root + path.sep)) throw Object.assign(new Error('That path is not allowed.'), { status: 400 });
  return { clean: clean === '.' ? '' : clean, full };
}

/** The files and folders at one level of a backup (for browsing it). */
async function listFiles(inst, id, rel = '') {
  const root = path.resolve(backupDir(inst, id));
  const { clean, full } = insidePath(root, rel);
  const st = await fsp.lstat(full).catch(() => null);
  if (!st || !st.isDirectory()) throw Object.assign(new Error('Folder not found in this backup.'), { status: 404 });
  const out = [];
  for (const e of await fsp.readdir(full, { withFileTypes: true })) {
    if (e.isSymbolicLink() || (!clean && e.name === 'backup.json')) continue;
    const s = e.isFile() ? await fsp.stat(path.join(full, e.name)).catch(() => null) : null;
    out.push({ name: e.name, dir: e.isDirectory(), size: s ? s.size : null });
  }
  return { path: clean.replace(/\\/g, '/'), entries: out.sort((a, b) => (b.dir - a.dir) || a.name.localeCompare(b.name)) };
}

/** Restores one file or folder from a backup to the same place in the server folder. World files need the server stopped. */
async function restoreFile(inst, id, rel) {
  const root = path.resolve(backupDir(inst, id));
  const meta = JSON.parse(await fsp.readFile(path.join(root, 'backup.json'), 'utf8').catch(() => 'null'));
  if (!meta) throw Object.assign(new Error('Backup not found'), { status: 404 });
  const { clean, full } = insidePath(root, rel);
  if (!clean || clean === 'backup.json') throw Object.assign(new Error('Pick a file or folder to restore.'), { status: 400 });
  const st = await fsp.lstat(full).catch(() => null);
  if (!st || st.isSymbolicLink()) throw Object.assign(new Error('That file is not in this backup.'), { status: 404 });
  const top = clean.split(/[/\\]/)[0];
  const inWorld = top !== inst.pluginDirName;
  if (inWorld && (inst.proc || inst.status !== 'stopped')) throw Object.assign(new Error('Stop the server first: world files can only be restored while it is stopped.'), { status: 400 });
  const dest = insidePath(path.resolve(inst.dir), clean).full;
  // Never write through a link left inside the server folder
  const realDir = await fsp.realpath(path.dirname(dest)).catch(() => null);
  const realRoot = await fsp.realpath(inst.dir);
  if (realDir && realDir !== realRoot && !realDir.startsWith(realRoot + path.sep)) throw Object.assign(new Error('That path is not allowed.'), { status: 400 });
  await fsp.mkdir(path.dirname(dest), { recursive: true });
  await fsp.rm(dest, { recursive: true, force: true });
  await fsp.cp(full, dest, { recursive: true, force: true });
  return { path: clean.replace(/\\/g, '/'), folder: st.isDirectory(), backup: meta };
}

/** Copies a backup's folders into a fresh directory that becomes a new server's home. Used by
 *  "Restore to a new server" (route POST /api/servers/:id/backups/:bid/restore-to-new): the #1
 *  support ticket in this industry is "I broke my world" — this fixes it in two clicks with zero
 *  risk to the current server (nothing on the source server is touched). */
async function restoreToNew(inst, id, destDir) {
  const src = backupDir(inst, id);
  const meta = JSON.parse(await fsp.readFile(path.join(src, 'backup.json'), 'utf8').catch(() => 'null'));
  if (!meta) throw Object.assign(new Error('Backup not found'), { status: 404 });
  await fsp.mkdir(destDir, { recursive: true });
  for (const f of meta.folders) await fsp.cp(path.join(src, f), path.join(destDir, f), { recursive: true, force: true });
  return meta;
}

module.exports = { list, create, restore, remove, removeAll, listFiles, restoreFile, restoreToNew, backupDir, verify };
