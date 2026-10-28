'use strict';
// Detection only: never extract, execute, install, or modify an uploaded server.
const fs = require('fs').promises;
const zlib = require('zlib');
const { crc32 } = require('./zip');

const META_LIMIT = 2 * 1024 ** 2;
const JAR_LIMIT = 128 * 1024 ** 2;
const bad = message => Object.assign(new Error(message), { status: 400 });

// Exact matches only (PrismarineJS/minecraft-data data/pc/common/protocolVersions.json).
// Unknown data versions must not silently select an older release.
// level.dat's Data.Version.Name also preserves versions not listed here.
const DATA_VERSIONS = new Map([
  [1343, '1.12.2'], [1519, '1.13'], [1628, '1.13.1'], [1631, '1.13.2'],
  [1952, '1.14'], [1957, '1.14.1'], [1963, '1.14.2'], [1968, '1.14.3'], [1976, '1.14.4'],
  [2225, '1.15'], [2227, '1.15.1'], [2230, '1.15.2'],
  [2566, '1.16'], [2567, '1.16.1'], [2578, '1.16.2'], [2580, '1.16.3'], [2584, '1.16.4'], [2586, '1.16.5'],
  [2724, '1.17'], [2730, '1.17.1'], [2860, '1.18'], [2865, '1.18.1'], [2975, '1.18.2'],
  [3105, '1.19'], [3117, '1.19.1'], [3120, '1.19.2'], [3218, '1.19.3'], [3337, '1.19.4'],
  [3463, '1.20'], [3465, '1.20.1'], [3578, '1.20.2'], [3698, '1.20.3'], [3700, '1.20.4'], [3837, '1.20.5'], [3839, '1.20.6'],
  [3953, '1.21'], [3955, '1.21.1'], [4080, '1.21.2'], [4082, '1.21.3'], [4189, '1.21.4'],
  [4325, '1.21.5'], [4435, '1.21.6'], [4438, '1.21.7'], [4440, '1.21.8'], [4554, '1.21.9'], [4556, '1.21.10'], [4671, '1.21.11'],
  [4786, '26.1'], [4788, '26.1.1'], [4790, '26.1.2'], [4903, '26.2'], [5023, '26.3'],
]);

function version(value) {
  return typeof value === 'string' && /^\d+\.\d+(?:\.\d+)?$/.test(value) ? value : null;
}

// Skip all standard Java NBT tags with bounded recursion and work. Only Data's
// version fields are retained: inventories, player names, and other world data aren't returned.
function worldVersion(compressed) {
  const b = zlib.gunzipSync(compressed, { maxOutputLength: META_LIMIT });
  let p = 0, steps = 0;
  const need = n => { if (n < 0 || p + n > b.length) throw bad('That world has incomplete NBT data.'); };
  const byte = () => { need(1); return b[p++]; };
  const int = () => { need(4); const n = b.readInt32BE(p); p += 4; return n; };
  const string = () => { need(2); const n = b.readUInt16BE(p); p += 2; need(n); const s = b.toString('utf8', p, p + n); p += n; return s; };
  const found = {};
  function payload(type, keys, depth) {
    if (++steps > 100000 || depth > 64) throw bad('That world metadata is too complex.');
    if (type === 3) {
      const n = int();
      if (keys === 'Data.DataVersion') found.dataVersion = n;
      if (keys === 'Data.Version.Id') found.versionId = n;
    } else if (type === 8) {
      const s = string();
      if (keys === 'Data.Version.Name') found.name = version(s);
    } else if (type === 10) {
      for (;;) {
        const t = byte();
        if (!t) break;
        const key = string();
        payload(t, keys ? `${keys}.${key}` : key, depth + 1);
      }
    } else if (type === 9) {
      const t = byte(), n = int();
      if (n < 0 || n > 100000 || (!t && n)) throw bad('That world has an invalid NBT list.');
      for (let i = 0; i < n; i++) payload(t, '', depth + 1);
    } else {
      const sizes = { 1: 1, 2: 2, 4: 8, 5: 4, 6: 8 };
      let n = sizes[type];
      if ([7, 11, 12].includes(type)) {
        const count = int();
        if (count < 0) throw bad('That world has an invalid NBT array.');
        n = count * ({ 7: 1, 11: 4, 12: 8 }[type]);
      }
      if (n === undefined) throw bad('That world has an unknown NBT tag.');
      need(n); p += n;
    }
  }
  if (byte() !== 10) throw bad('That world is not Java Edition NBT.');
  string();
  payload(10, '', 0);
  const dataVersion = found.dataVersion ?? found.versionId ?? null;
  return { dataVersion, version: DATA_VERSIONS.get(dataVersion) || found.name || null };
}

// Unlike a full extraction, inspect only selected metadata, even for multi-GB
// worlds. Validate archive boundaries and paths before looking at any content.
async function archive(read, size, budget) {
  async function bytes(offset, length) {
    if (!Number.isSafeInteger(offset) || !Number.isSafeInteger(length) || offset < 0 || length < 0 || offset + length > size) throw bad('That zip is incomplete.');
    return read(offset, length);
  }
  const tail = await bytes(Math.max(0, size - 65557), Math.min(size, 65557));
  let end = -1;
  for (let i = tail.length - 22; i >= 0; i--) {
    if (tail.readUInt32LE(i) === 0x06054b50 && i + 22 + tail.readUInt16LE(i + 20) === tail.length) { end = i; break; }
  }
  if (end < 0) throw bad('That file is not a complete zip.');
  const count = tail.readUInt16LE(end + 10), cdSize = tail.readUInt32LE(end + 12), offset = tail.readUInt32LE(end + 16);
  if (tail.readUInt32LE(end + 4) !== 0 || tail.readUInt16LE(end + 8) !== count || count === 65535 || offset === 0xffffffff || cdSize > 16 * 1024 ** 2) throw bad('Split archives and ZIP64 are not supported.');
  if (offset + cdSize > size - tail.length + end) throw bad('That zip has an invalid directory.');
  const cd = await bytes(offset, cdSize), entries = new Map();
  let p = 0;
  for (let i = 0; i < count; i++) {
    if (p + 46 > cd.length || cd.readUInt32LE(p) !== 0x02014b50) throw bad('That zip has an invalid directory.');
    const n = cd.readUInt16LE(p + 28), extra = cd.readUInt16LE(p + 30), comment = cd.readUInt16LE(p + 32);
    if (p + 46 + n + extra + comment > cd.length) throw bad('That zip has an invalid filename.');
    const name = cd.toString('utf8', p + 46, p + 46 + n).replace(/\\/g, '/');
    if (!name || name.includes('\0') || name.startsWith('/') || name.includes(':') || name.split('/').some(s => s === '..' || s === '.')) throw bad('That zip contains unsafe paths.');
    if (entries.has(name)) throw bad('That zip contains duplicate paths.');
    const attributes = cd.readUInt32LE(p + 38), mode = (attributes >>> 16) & 0o170000;
    if (mode === 0o120000) throw bad('Remove symbolic links before importing this zip.');
    const e = { name, flags: cd.readUInt16LE(p + 8), method: cd.readUInt16LE(p + 10), crc: cd.readUInt32LE(p + 16), packed: cd.readUInt32LE(p + 20), raw: cd.readUInt32LE(p + 24), offset: cd.readUInt32LE(p + 42) };
    if (e.flags & 1) throw bad('Password-protected zips are not supported.');
    if (e.offset + 30 > offset || e.packed === 0xffffffff || e.raw === 0xffffffff) throw bad('That zip has an invalid entry.');
    entries.set(name, e);
    p += 46 + n + extra + comment;
  }
  if (p !== cd.length) throw bad('That zip has an invalid directory length.');
  async function content(name, limit = META_LIMIT) {
    const e = entries.get(name);
    if (!e) return null;
    if (e.raw > limit || e.packed > limit || e.raw > budget.remaining) throw bad('That archive has too much metadata to inspect safely.');
    budget.remaining -= e.raw;
    const lh = await bytes(e.offset, 30);
    if (lh.readUInt32LE(0) !== 0x04034b50 || lh.readUInt16LE(8) !== e.method || lh.readUInt16LE(6) !== e.flags) throw bad('That zip has an invalid file header.');
    const localName = await bytes(e.offset + 30, lh.readUInt16LE(26));
    if (localName.toString('utf8').replace(/\\/g, '/') !== name) throw bad('That zip has conflicting filenames.');
    const start = e.offset + 30 + localName.length + lh.readUInt16LE(28);
    if (start + e.packed > offset) throw bad('That zip entry overlaps its directory.');
    const packed = await bytes(start, e.packed);
    let result;
    if (e.method === 0) result = packed;
    else if (e.method === 8) result = zlib.inflateRawSync(packed, { maxOutputLength: Math.max(1, e.raw) });
    else throw bad('That zip uses an unsupported compression method.');
    if (result.length !== e.raw || crc32(result) !== e.crc) throw bad('That zip contains damaged metadata.');
    return result;
  }
  return { names: [...entries.keys()], content };
}

/** Inspect a trusted staging ZIP path, not a live customer's server directory.
 * Returns nullable type/version, world paths relative to root, and warnings.
 * Callers must ask the customer to confirm missing or conflicting detections.
 */
async function detectImport(zipPath, { maxMetadataBytes = 256 * 1024 ** 2 } = {}) {
  if (!Number.isSafeInteger(maxMetadataBytes) || maxMetadataBytes <= 0) throw new TypeError('maxMetadataBytes must be a positive safe integer');
  const fh = await fs.open(zipPath, 'r');
  try {
    const budget = { remaining: maxMetadataBytes };
    const zip = await archive(async (offset, length) => {
      const b = Buffer.alloc(length);
      const { bytesRead } = await fh.read(b, 0, length, offset);
      if (bytesRead !== length) throw bad('That zip is incomplete.');
      return b;
    }, (await fh.stat()).size, budget);
    const files = zip.names.filter(n => !n.endsWith('/'));
    const first = new Set(files.map(n => n.split('/')[0]));
    // A single world folder is the root too; don't strip multiple world folders.
    const root = first.size === 1 && files.every(n => n.includes('/')) ? `${[...first][0]}/` : '';
    const names = zip.names.map(n => n.startsWith(root) ? n.slice(root.length) : n);
    const types = new Set(), warnings = [], worlds = [], versions = new Set(), jarVersions = new Set();
    let vanillaJar = false;
    const text = async n => (await zip.content(root + n))?.toString('utf8');
    // The loader's own folder, not just its project's: Paper ships net/neoforged tools too, and Forge's helpers can appear elsewhere.
    if (names.some(n => n.startsWith('libraries/net/neoforged/neoforge/'))) types.add('neoforge');
    else if (names.some(n => n.startsWith('libraries/net/minecraftforge/forge/'))) types.add('forge');
    else if (names.some(n => n.startsWith('libraries/net/neoforged/forge/'))) {
      // NeoForge's only 1.20.1 release came out as net.neoforged:forge, a copy of Forge 1.20.1 whose mods run on Forge.
      // Tree Host's NeoForge starts at 1.20.2, so this server moves as Forge rather than failing to install.
      types.add('forge');
      warnings.push('This server used NeoForge for Minecraft 1.20.1. Tree Host runs it as Forge 1.20.1, which loads the same mods: check that they all load after the move.');
    }
    if (names.some(n => n.startsWith('.fabric/')) || names.includes('fabric-server-launch.jar')) types.add('fabric');
    if (names.includes('velocity.toml')) types.add('velocity');
    if (names.includes('config.yml') && /^listeners\s*:/m.test(await text('config.yml'))) types.add('bungeecord');
    for (const n of names.filter(n => /(^|\/)level\.dat$/.test(n))) {
      const location = n.slice(0, -'level.dat'.length).replace(/\/$/, '') || '.';
      const data = await zip.content(root + n);
      try {
        const v = worldVersion(data);
        worlds.push({ path: location, ...v });
        if (v.version) versions.add(v.version);
        else warnings.push(`Minecraft version could not be determined for ${location}.`);
      } catch {
        // A malformed world mustn't hide valid metadata from the other worlds.
        worlds.push({ path: location, dataVersion: null, version: null });
        warnings.push(`World metadata could not be read for ${location}.`);
      }
    }
    // Never inspect plugin/mod jars as if they were the old server launcher.
    for (const n of names.filter(n => /^[^/]+\.jar$/i.test(n))) {
      const b = await zip.content(root + n, JAR_LIMIT);
      const jar = await archive(async (offset, length) => b.subarray(offset, offset + length), b.length, budget);
      const manifest = (await jar.content('META-INF/MANIFEST.MF'))?.toString('utf8').replace(/\r?\n /g, '') || '';
      const attributes = Object.fromEntries(manifest.split(/\r?\n/).filter(l => l.includes(': ')).map(l => [l.slice(0, l.indexOf(': ')).toLowerCase(), l.slice(l.indexOf(': ') + 2)]));
      const brand = `${attributes['implementation-title'] || ''} ${attributes['main-class'] || ''} ${attributes['brand-name'] || ''}`;
      // Forge up to 1.12.2 starts from its own jar (net.minecraftforge.fml.relauncher.ServerLaunchWrapper) next to the
      // vanilla jar it patches, with no loader folder in libraries. A leftover Forge installer is not a Forge server.
      if (/^net\.minecraftforge\.(?!installer\.)/.test(attributes['main-class'] || '')) types.add('forge');
      else if (/purpur/i.test(brand)) types.add('purpur');
      else if (/paper/i.test(brand)) types.add('paper');
      else if (/spigot/i.test(brand)) types.add('spigot');
      else if (/craftbukkit|bukkit/i.test(brand)) types.add('bukkit');
      else if (/fabric/i.test(brand)) types.add('fabric');
      else if (/net\.minecraft\.(?:bundler\.)?Main/i.test(brand)) vanillaJar = true;
      async function readVersion(source) {
        const data = await source.content('version.json');
        if (!data) return;
        try {
          const info = JSON.parse(data.toString('utf8'));
          const v = version(info.id) || version(info.name);
          if (v) jarVersions.add(v);
        } catch { warnings.push(`Minecraft version metadata could not be read in ${n}.`); }
      }
      await readVersion(jar);
      // Mojang's bundler and modern Paper jars can keep version.json in the
      // embedded server jar. Only inspect that known location, never libraries.
      for (const nested of jar.names.filter(name => /^META-INF\/versions\/[^/]+\/[^/]+\.jar$/.test(name))) {
        const embedded = await jar.content(nested, JAR_LIMIT);
        const bundled = await archive(async (offset, length) => embedded.subarray(offset, offset + length), embedded.length, budget);
        await readVersion(bundled);
      }
    }
    // A vanilla server jar is also a normal dependency of a mod loader.
    if (!types.size && vanillaJar) types.add('vanilla');
    if (!types.size && names.some(n => n === 'plugins/' || n.startsWith('plugins/'))) {
      warnings.push('A plugins folder was found, but the Bukkit server type could not be determined.');
    }
    if (!types.size) warnings.push('Server software could not be determined. Choose the server type before importing.');
    if (types.size > 1) warnings.push('Conflicting server software was found. Confirm the server type before importing.');
    if (versions.size && jarVersions.size && [...jarVersions].some(v => !versions.has(v))) warnings.push('World and server jar versions differ. Confirm the Minecraft version before importing.');
    const candidates = versions.size ? versions : jarVersions;
    if (candidates.size !== 1) warnings.push(candidates.size ? 'Worlds or jars use different Minecraft versions. Confirm the version before importing.' : 'Minecraft version could not be determined.');
    return { root: root.replace(/\/$/, '') || '.', type: types.size === 1 ? [...types][0] : null, version: candidates.size === 1 ? [...candidates][0] : null, worlds, warnings };
  } finally { await fh.close(); }
}

module.exports = { detectImport };
