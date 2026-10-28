'use strict';
// Search and install plugins/mods from Modrinth (https://modrinth.com), matched to the server's type and version.
const fsp = require('fs').promises;
const path = require('path');
const { download } = require('./util');

const API = 'https://api.modrinth.com/v2';
const UA = 'TreeHost/1.0 (Minecraft server hosting)';

/** Which Modrinth loaders fit a server, most specific first. */
function loadersFor(inst) {
  const type = inst.cfg.type;
  if (type === 'folia') return ['folia'];
  if (type === 'purpur') return ['purpur', 'paper', 'spigot', 'bukkit'];
  if (type === 'paper' || type === 'custom') return ['paper', 'spigot', 'bukkit'];
  if (type === 'spigot' || type === 'craftbukkit') return ['spigot', 'bukkit'];
  if (inst.provider.family === 'velocity') return ['velocity'];
  if (inst.provider.family === 'bungee') return ['bungeecord', 'waterfall'];
  if (inst.provider.family === 'fabric') return ['fabric'];
  if (inst.provider.family === 'neoforge') return ['neoforge'];
  if (inst.provider.family === 'forge') return ['forge'];
  return [];
}

/** Proxies have their own version numbers; everything else filters by Minecraft version. */
function gameVersion(inst) {
  return inst.kind === 'proxy' ? null : String(inst.cfg.version).split('-')[0];
}

async function get(url) {
  const res = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw Object.assign(new Error(`Modrinth answered ${res.status}`), { status: 502 });
  return res.json();
}

async function search(inst, query) {
  const loaders = loadersFor(inst);
  if (!loaders.length) throw Object.assign(new Error('Vanilla servers can\'t use plugins or mods.'), { status: 400 });
  const facets = [loaders.map((l) => `categories:${l}`)];
  const gv = gameVersion(inst);
  if (gv) facets.push([`versions:${gv}`]);
  if (inst.pluginDirName === 'mods') facets.push(['server_side:required', 'server_side:optional']);
  const q = new URLSearchParams({ query: String(query || ''), limit: '20', index: query ? 'relevance' : 'downloads', facets: JSON.stringify(facets) });
  const data = await get(`${API}/search?${q}`);
  return data.hits.map((h) => ({
    id: h.project_id,
    slug: h.slug,
    title: h.title,
    description: h.description,
    icon: h.icon_url || null,
    downloads: h.downloads,
    author: h.author,
    url: `https://modrinth.com/project/${h.slug}`,
  }));
}

/**
 * Leaves a modpack's client-only mods off the server. Many packs don't mark these themselves, and they can crash a
 * server while it starts, so this asks Modrinth what each file's project says. If Modrinth can't answer, every file is
 * kept: a pack that might crash is better than one missing mods. Returns { keep, skipped }.
 */
async function withoutClientOnlyMods(files, request = post) {
  const mods = files.filter((f) => f.hashes && f.hashes.sha1 && /^mods\//.test(f.path || ''));
  if (!mods.length) return { keep: files, skipped: [] };
  try {
    const hashes = mods.map((f) => f.hashes.sha1);
    const versions = await request('/version_files', { hashes, algorithm: 'sha1' });
    const ids = [...new Set(Object.values(versions).map((v) => v.project_id))];
    const projects = await request(`/projects?ids=${encodeURIComponent(JSON.stringify(ids))}`);
    const clientOnly = new Set(projects.filter((p) => p.server_side === 'unsupported').map((p) => p.id));
    const titles = new Map(projects.map((p) => [p.id, p.title]));
    const skip = new Map();
    for (const f of mods) {
      const v = versions[f.hashes.sha1];
      if (v && clientOnly.has(v.project_id)) skip.set(f, titles.get(v.project_id));
    }
    return { keep: files.filter((f) => !skip.has(f)), skipped: [...skip.values()] };
  } catch {
    return { keep: files, skipped: [] };
  }
}

async function post(route, body) {
  const res = await fetch(`${API}${route}`, {
    method: body ? 'POST' : 'GET',
    headers: { 'User-Agent': UA, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) throw new Error(`Modrinth answered ${res.status}`);
  return res.json();
}

/** Downloads the newest version of a project that fits the server into its plugins/mods folder. */
async function install(inst, projectId) {
  if (!/^[\w-]{3,64}$/.test(String(projectId))) throw Object.assign(new Error('Unknown project'), { status: 400 });
  const loaders = loadersFor(inst);
  const q = new URLSearchParams({ loaders: JSON.stringify(loaders) });
  const gv = gameVersion(inst);
  if (gv) q.set('game_versions', JSON.stringify([gv]));
  const versions = await get(`${API}/project/${projectId}/version?${q}`);
  const v = versions.find((x) => x.version_type === 'release') || versions[0];
  if (!v) throw Object.assign(new Error(`No version of this ${inst.pluginDirName === 'mods' ? 'mod' : 'plugin'} fits ${inst.provider.label} ${inst.cfg.version}.`), { status: 400 });
  const file = v.files.find((f) => f.primary) || v.files[0];
  const name = path.basename(file.filename);
  if (!/\.jar$/i.test(name)) throw Object.assign(new Error('That download is not a .jar file.'), { status: 400 });
  await fsp.mkdir(inst.pluginDir, { recursive: true });
  await download(file.url, path.join(inst.pluginDir, name), file.hashes && file.hashes.sha1 ? { checksum: { algo: 'sha1', value: file.hashes.sha1 } } : {});
  return { file: name, version: v.version_number };
}

/** The Minecraft versions a project has released for (any loader), cached for an hour. Null if unknown. */
const projectVersions = new Map();
async function gameVersionsOf(slug) {
  const hit = projectVersions.get(slug);
  if (hit && Date.now() - hit.at < 60 * 60 * 1000) return hit.versions;
  let versions = null;
  try {
    versions = new Set((await get(`${API}/project/${encodeURIComponent(slug)}`)).game_versions || []);
  } catch {}
  projectVersions.set(slug, { at: Date.now(), versions });
  return versions;
}

module.exports = { withoutClientOnlyMods, search, install, gameVersionsOf };
