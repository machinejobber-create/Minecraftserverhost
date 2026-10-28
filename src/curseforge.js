'use strict';
// Modpacks from CurseForge (https://docs.curseforge.com). Needs CURSEFORGE_API_KEY (a free key from
// console.curseforge.com); without one, CurseForge simply isn't offered.
// A pack is a zip with manifest.json (Minecraft + loader versions, and the project and file ids to download) plus an
// overrides folder (configs). Some packs also publish a ready-made server pack, which we use when there is one. Authors
// can block third-party downloads: those mods are listed by name for the customer to upload, not skipped silently.
const crypto = require('crypto');
const fsp = require('fs').promises;
const path = require('path');
const { readZipEntries, exists } = require('./util');
const { extractZip } = require('./zip');
const { scanJar } = require('./jarscan');

const API = 'https://api.curseforge.com/v1';
const MINECRAFT = 432;
const CLASS_MODPACK = 4471;
const CLASS_RESOURCE_PACK = 12;
const UA = 'TreeHost/1.0 (treehost.online)';
// Where CurseForge serves files from: nothing else is downloaded, whatever the API answers.
const DOWNLOAD_HOSTS = ['edge.forgecdn.net', 'mediafilez.forgecdn.net'];
const MAX_TOTAL = 4 * 1024 ** 3;
// Top-level things in a pack's files that Tree Host provides itself: its own loader, start command and EULA answer.
const PACK_SKIP = /^(libraries|versions|\.fabric|eula\.txt|user_jvm_args\.txt|.*\.(sh|bat|cmd|ps1|command|jar|exe))$/i;

const httpError = (status, message) => Object.assign(new Error(message), { status });
const apiKey = () => process.env.CURSEFORGE_API_KEY || '';
const available = () => !!apiKey();

async function cf(route, { method = 'GET', body } = {}) {
  if (!available()) throw httpError(503, 'CurseForge modpacks are not set up on this site.');
  const res = await fetch(`${API}${route}`, {
    method,
    headers: { 'x-api-key': apiKey(), Accept: 'application/json', 'User-Agent': UA, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(20000),
  });
  if (res.status === 404) throw httpError(404, 'CurseForge has no modpack with that id.');
  if (!res.ok) {
    console.error(`[curseforge] ${method} ${route.split('?')[0]} answered ${res.status}`);
    throw httpError(502, `CurseForge didn't answer (${res.status}). Try again in a moment.`);
  }
  return (await res.json()).data;
}

// ---------- decisions (no network, so they can be tested) ----------

/** The loader of a manifest: { type, build }, or null for one we can't run. "forge-47.4.0" -> forge, 47.4.0. */
function parseLoader(modLoaders) {
  const list = Array.isArray(modLoaders) ? modLoaders : [];
  const main = list.find((l) => l && l.primary) || list[0];
  const m = /^(forge|neoforge|fabric)-(.+)$/.exec(String((main && main.id) || ''));
  return m ? { type: m[1], build: m[2] } : null;
}

/** The loader label CurseForge puts among a file's game versions, or null. */
function loaderOfFile(file) {
  const tags = file.gameVersions || [];
  return ['NeoForge', 'Forge', 'Fabric'].find((l) => tags.includes(l)) || null;
}

/** Only files from CurseForge's own download hosts, over https. */
function trustedDownload(url) {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && DOWNLOAD_HOSTS.includes(u.hostname);
  } catch {
    return false;
  }
}

/** A file's safe name inside its folder: its base name only, no way out of the folder. */
function safeName(name) {
  const base = path.basename(String(name).replace(/\\/g, '/'));
  if (!base || base === '.' || base === '..' || /[\0-\x1f<>:"|?*]/.test(base)) return null;
  return base;
}

/** Which folder a pack's file goes in, or null to leave it out (shaders, client-only mods, worlds). */
function folderFor(mod, file) {
  const tags = file.gameVersions || [];
  if (tags.includes('Client') && !tags.includes('Server')) return null;
  if (mod && mod.classId === CLASS_RESOURCE_PACK) return 'resourcepacks';
  return String(file.fileName || '').toLowerCase().endsWith('.jar') ? 'mods' : null;
}

/** Splits a manifest's files: what we can download, and what the author only allows from CurseForge itself. */
function planFiles(entries, files, mods) {
  const fileById = new Map(files.map((f) => [f.id, f]));
  const modById = new Map(mods.map((m) => [m.id, m]));
  const download = [];
  const blocked = [];
  for (const e of entries) {
    if (e.required === false) continue;
    const file = fileById.get(e.fileID);
    const mod = modById.get(e.projectID);
    const name = (mod && mod.name) || (file && file.displayName) || `Project ${e.projectID}`;
    const url = (mod && mod.links && mod.links.websiteUrl) || null;
    if (!file) {
      blocked.push({ name, file: null, url });
      continue;
    }
    const folder = folderFor(mod, file);
    if (!folder) continue;
    const fileName = safeName(file.fileName);
    if (file.downloadUrl && trustedDownload(file.downloadUrl) && fileName) {
      const sha1 = (file.hashes || []).find((h) => h.algo === 1);
      download.push({ name, url: file.downloadUrl, dest: path.posix.join(folder, fileName), sha1: sha1 ? sha1.value : null, size: file.fileLength || 0 });
    } else {
      blocked.push({ name, file: fileName, url });
    }
  }
  return { download, blocked };
}

/** A server pack zip may wrap everything in one folder: the folder that really holds the server's files. */
async function serverPackRoot(dir) {
  const has = async (d) => (await exists(path.join(d, 'mods'))) || (await exists(path.join(d, 'config')));
  if (await has(dir)) return dir;
  const entries = (await fsp.readdir(dir, { withFileTypes: true })).filter((e) => e.isDirectory() && e.name !== '__MACOSX');
  if (entries.length === 1 && (await has(path.join(dir, entries[0].name)))) return path.join(dir, entries[0].name);
  return null;
}

// ---------- the API ----------

const hit = (m) => ({
  id: String(m.id), slug: m.slug, title: m.name, description: m.summary, icon: (m.logo && m.logo.thumbnailUrl) || null,
  author: (m.authors && m.authors[0] && m.authors[0].name) || 'Unknown', downloads: m.downloadCount,
  gameVersions: [...new Set((m.latestFilesIndexes || []).map((f) => f.gameVersion))].slice(0, 3),
});

/** Search, or a project id or CurseForge address pasted into the search box. */
async function search(query) {
  const q = String(query || '').trim();
  if (/^\d{1,10}$/.test(q)) {
    const m = await cf(`/mods/${q}`);
    if (m.classId !== CLASS_MODPACK) throw httpError(400, 'That CurseForge project is not a modpack.');
    return [hit(m)];
  }
  const params = new URLSearchParams({ gameId: MINECRAFT, classId: CLASS_MODPACK, pageSize: 20, sortField: q ? 1 : 2, sortOrder: 'desc', ...(q ? { searchFilter: q } : {}) });
  try {
    return (await cf(`/mods/search?${params}`)).map(hit);
  } catch (e) {
    if (e.status === 502) throw httpError(502, 'CurseForge search is not available right now. Paste the pack\'s Project ID instead: you\'ll find it on its CurseForge page, under About Project.');
    throw e;
  }
}

async function versions(modId) {
  if (!/^\d{1,10}$/.test(String(modId))) throw httpError(400, 'Unknown modpack');
  const files = await cf(`/mods/${modId}/files?pageSize=50`);
  return files
    .filter((f) => f.isAvailable !== false && !f.isServerPack && loaderOfFile(f))
    .map((f) => ({
      id: String(f.id), name: f.displayName, number: f.displayName, loader: loaderOfFile(f), published: f.fileDate,
      gameVersions: (f.gameVersions || []).filter((v) => /^\d/.test(v)),
      type: { 1: 'release', 2: 'beta', 3: 'alpha' }[f.releaseType] || 'release',
    }));
}

async function downloadTo(url, dest, timeoutMs = 600000) {
  if (!trustedDownload(url)) throw httpError(502, 'That modpack file comes from an unexpected address.');
  const res = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok) throw new Error(`Could not download ${path.basename(dest)} (${res.status}).`);
  const buf = Buffer.from(await res.arrayBuffer());
  await fsp.mkdir(path.dirname(dest), { recursive: true });
  await fsp.writeFile(dest, buf);
  return buf;
}

/** Downloads and reads a modpack file: what to create, and what to fetch. cacheDir holds the zip until it's installed. */
async function readPack(modId, fileId, cacheDir) {
  if (!/^\d{1,10}$/.test(String(modId)) || !/^\d{1,12}$/.test(String(fileId))) throw httpError(400, 'Unknown modpack version');
  const [project, file] = await Promise.all([cf(`/mods/${modId}`), cf(`/mods/${modId}/files/${fileId}`)]);
  if (project.classId !== CLASS_MODPACK) throw httpError(400, 'That CurseForge project is not a modpack.');
  if (!file.downloadUrl) throw httpError(400, `The author of ${project.name} doesn't allow other sites to download it, so Tree Host can't install it automatically.`);
  const tmp = path.join(cacheDir, `curseforge-${crypto.randomBytes(5).toString('hex')}.zip`);
  await downloadTo(file.downloadUrl, tmp);
  const entries = await readZipEntries(tmp, ['manifest.json']);
  if (!entries['manifest.json']) {
    await fsp.rm(tmp, { force: true }).catch(() => {});
    throw httpError(400, "That file isn't a CurseForge modpack (it has no manifest.json).");
  }
  const manifest = JSON.parse(entries['manifest.json'].toString('utf8'));
  const loader = parseLoader(manifest.minecraft && manifest.minecraft.modLoaders);
  const minecraft = manifest.minecraft && manifest.minecraft.version;
  if (!loader || !minecraft) {
    await fsp.rm(tmp, { force: true }).catch(() => {});
    throw httpError(400, 'This modpack uses a loader Tree Host doesn\'t run. Tree Host installs Fabric, Forge and NeoForge modpacks.');
  }
  return {
    source: 'curseforge', tmp, manifest, type: loader.type, minecraft, loader: loader.build, title: project.name, slug: project.slug,
    icon: (project.logo && project.logo.thumbnailUrl) || null, versionNumber: file.displayName, versionId: String(file.id), modId: String(modId),
    serverPackFileId: file.serverPackFileId || null,
  };
}

/** Removes every jar with known Minecraft malware from a folder tree; the install fails if there was one. */
async function scanFolder(inst, dir) {
  for (const e of await fsp.readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isSymbolicLink()) {
      await fsp.rm(full, { force: true });
    } else if (e.isDirectory()) {
      await scanFolder(inst, full);
    } else if (e.name.toLowerCase().endsWith('.jar')) {
      const r = await scanJar(full).catch(() => ({ infected: false }));
      if (r.infected) {
        inst.logActivity('security', 'Tree Host', `blocked the modpack jar ${e.name}: it contains ${r.family} malware`);
        throw new Error(`${e.name} contains code from known Minecraft malware (${r.family}), so the modpack was not installed.`);
      }
    }
  }
}

/** Scans a folder of pack files and copies it into a server folder, leaving out what Tree Host provides itself. */
async function copyPackFiles(inst, from, to) {
  await scanFolder(inst, from);
  for (const e of await fsp.readdir(from, { withFileTypes: true })) {
    if (e.isSymbolicLink() || PACK_SKIP.test(e.name)) continue;
    await fsp.cp(path.join(from, e.name), path.join(to, e.name), { recursive: true, force: true, verbatimSymlinks: true });
  }
}

/** The author's ready-made server pack. Returns false when it can't be used, so the manifest is used instead. */
async function installServerPack(inst, pack, work) {
  const file = await cf(`/mods/${pack.modId}/files/${pack.serverPackFileId}`).catch(() => null);
  if (!file || !file.downloadUrl || !trustedDownload(file.downloadUrl)) return false;
  inst.sysLog(`Installing the modpack ${pack.title} ${pack.versionNumber} from its official server pack...`);
  const zip = path.join(work, 'server-pack.zip');
  await downloadTo(file.downloadUrl, zip, 1800000);
  const dir = path.join(work, 'server-pack');
  await extractZip(zip, dir);
  const root = await serverPackRoot(dir);
  if (!root) {
    inst.sysLog('The server pack has no mods or config folder, so Tree Host is using the pack\'s file list instead.');
    return false;
  }
  await copyPackFiles(inst, root, inst.dir);
  return true;
}

/** The pack's own file list: downloads each mod, and lists the ones the author blocks. Returns the blocked list. */
async function installFromManifest(inst, pack) {
  const entries = (pack.manifest.files || []).filter((e) => e && Number.isInteger(e.projectID) && Number.isInteger(e.fileID));
  inst.sysLog(`Installing the modpack ${pack.title} ${pack.versionNumber}: ${entries.length} files...`);
  const chunks = [];
  for (let i = 0; i < entries.length; i += 500) chunks.push(entries.slice(i, i + 500));
  const files = [];
  const mods = [];
  for (const c of chunks) {
    files.push(...(await cf('/mods/files', { method: 'POST', body: { fileIds: c.map((e) => e.fileID) } })));
    mods.push(...(await cf('/mods', { method: 'POST', body: { modIds: c.map((e) => e.projectID) } })));
  }
  const { download, blocked } = planFiles(entries, files, mods);
  let done = 0;
  let total = 0;
  for (const f of download) {
    const dest = path.resolve(inst.dir, f.dest);
    if (!dest.startsWith(path.resolve(inst.dir) + path.sep)) throw new Error(`Unsafe path in the modpack: ${f.dest}`);
    const buf = await downloadTo(f.url, dest, 180000);
    if (f.sha1 && crypto.createHash('sha1').update(buf).digest('hex') !== f.sha1) {
      await fsp.rm(dest, { force: true }).catch(() => {});
      throw new Error(`${path.basename(f.dest)} didn't match its checksum.`);
    }
    total += buf.length;
    if (total > MAX_TOTAL) throw new Error('The modpack is too big (over 4 GB).');
    done++;
    if (done % 10 === 0 || done === download.length) inst.sysLog(`Modpack: ${done} of ${download.length} files`);
  }
  await scanFolder(inst, path.join(inst.dir, 'mods')).catch((e) => {
    if (e.code !== 'ENOENT') throw e;
  });
  return { done, blocked };
}

/** Puts a CurseForge pack's files on a server. Returns { files, blocked }. */
async function installPack(inst, pack, cacheDir) {
  const work = path.join(cacheDir, `curseforge-${crypto.randomBytes(5).toString('hex')}`);
  await fsp.mkdir(work, { recursive: true });
  try {
    let done = 0;
    let blocked = [];
    const fromServerPack = pack.serverPackFileId ? await installServerPack(inst, pack, work) : false;
    if (!fromServerPack) ({ done, blocked } = await installFromManifest(inst, pack));
    // Configs and other files the pack ships. A server pack already has its own.
    const unpacked = path.join(work, 'pack');
    await extractZip(pack.tmp, unpacked);
    const overrides = path.join(unpacked, safeName(pack.manifest.overrides || 'overrides') || 'overrides');
    if (!fromServerPack && (await exists(overrides))) await copyPackFiles(inst, overrides, inst.dir);
    for (const b of blocked) inst.sysLog(`Needs a manual upload: ${b.name}${b.file ? ` (${b.file})` : ''}. Its author blocks downloads from other sites.${b.url ? ` Get it from ${b.url} and upload it in the Mods tab.` : ''}`);
    return { files: done, blocked, fromServerPack };
  } finally {
    await fsp.rm(work, { recursive: true, force: true }).catch(() => {});
    await fsp.rm(pack.tmp, { force: true }).catch(() => {});
  }
}

module.exports = { available, search, versions, readPack, installPack, parseLoader, loaderOfFile, trustedDownload, safeName, folderFor, planFiles, serverPackRoot, copyPackFiles, PACK_SKIP };
