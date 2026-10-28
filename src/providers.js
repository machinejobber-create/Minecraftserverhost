'use strict';
const fs = require('fs');
const fsp = fs.promises;
const os = require('os');
const path = require('path');
const { CACHE } = require('./paths');
const java = require('./java');
const {
  fetchJson,
  fetchText,
  getMojangManifest,
  download,
  run,
  exists,
  compareVersions,
  jarJavaVersion,
} = require('./util');

const FILL = 'https://fill.papermc.io/v3/projects';
const PURPUR = 'https://api.purpurmc.org/v2/purpur';
const FABRIC = 'https://meta.fabricmc.net/v2';
const NEOFORGE = 'https://maven.neoforged.net/releases/net/neoforged/neoforge';
const FORGE_MAVEN = 'https://maven.minecraftforge.net/net/minecraftforge/forge';
const FORGE_PROMOS = 'https://files.minecraftforge.net/net/minecraftforge/forge/promotions_slim.json';
const BUILDTOOLS_URL = 'https://hub.spigotmc.org/jenkins/job/BuildTools/lastSuccessfulBuild/artifact/target/BuildTools.jar';
const BUNGEE_URL = 'https://ci.md-5.net/job/BungeeCord/lastSuccessfulBuild/artifact/bootstrap/target/BungeeCord.jar';

const isPre = (v) => /-(pre|rc|beta|alpha)|snapshot/i.test(v);
const jarPath = (dir) => path.join(dir, 'server.jar');

/** Proxies and custom jars: Java from the jar's own bytecode, never below 21 for proxies. */
async function javaFromJar(dir, floor) {
  const detected = await jarJavaVersion(jarPath(dir));
  return java.toLts(Math.max(detected || 0, floor));
}

// ---------- PaperMC family (Fill API v3) ----------

function paperMc(id, label, extra) {
  const buildsUrl = (v) => `${FILL}/${id}/versions/${encodeURIComponent(v)}/builds`;
  return {
    id,
    label,
    hasBuilds: true,
    ...extra,
    async versions() {
      const d = await fetchJson(`${FILL}/${id}`);
      const list = [];
      for (const group of Object.values(d.versions)) for (const v of group) list.push({ id: v, pre: isPre(v) });
      return list;
    },
    async builds(version) {
      const builds = await fetchJson(buildsUrl(version), 5 * 60 * 1000);
      return builds
        .filter((b) => b.downloads && b.downloads['server:default'])
        .sort((a, b) => b.id - a.id)
        .map((b) => ({ id: String(b.id), channel: b.channel, time: b.time }));
    },
    async install({ version, build, dir, log, progress }) {
      const builds = (await fetchJson(buildsUrl(version), 30 * 1000))
        .filter((b) => b.downloads && b.downloads['server:default'])
        .sort((a, b) => b.id - a.id);
      const b =
        build && build !== 'latest'
          ? builds.find((x) => String(x.id) === String(build))
          : builds.find((x) => x.channel === 'STABLE') || builds[0];
      if (!b) throw new Error(`No ${label} build found for ${version}${build && build !== 'latest' ? ` #${build}` : ''}`);
      const dl = b.downloads['server:default'];
      log(`Downloading ${dl.name} (${b.channel.toLowerCase()} build #${b.id})...`);
      const checksum = dl.checksums && dl.checksums.sha256 ? { algo: 'sha256', value: dl.checksums.sha256 } : undefined;
      await download(dl.url, jarPath(dir), { onProgress: progress, checksum });
      return { build: String(b.id) };
    },
  };
}

// ---------- Spigot / CraftBukkit (BuildTools) ----------

// BuildTools refuses paths with spaces or "special characters" (including 8.3 short names like CHICKE~1),
// so build in the first location whose full, expanded path is plain.
function expand(p) {
  try {
    return fs.realpathSync.native(p);
  } catch {
    const parent = path.dirname(p);
    return parent === p ? p : path.join(expand(parent), path.basename(p));
  }
}

function buildToolsDir() {
  const candidates = [
    path.join(CACHE, 'buildtools'),
    process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'MCPluginTest', 'buildtools'),
    path.join(os.homedir(), 'MCPluginTest', 'buildtools'),
    process.platform === 'win32' ? 'C:\\MCPluginTest\\buildtools' : '/tmp/MCPluginTest/buildtools',
  ]
    .filter(Boolean)
    .map(expand);
  return candidates.find((p) => /^[A-Za-z0-9_:\\/.]+$/.test(p)) || candidates[candidates.length - 1];
}

let buildToolsQueue = Promise.resolve();
function serialized(fn) {
  const p = buildToolsQueue.then(fn, fn);
  buildToolsQueue = p.catch(() => {});
  return p;
}

function buildTools(id, label, description) {
  return {
    id,
    label,
    family: 'bukkit',
    kind: 'server',
    description,
    hasBuilds: false,
    async versions() {
      const html = await fetchText('https://hub.spigotmc.org/versions/');
      const ids = [...html.matchAll(/href="(\d+\.\d+(?:\.\d+)?)\.json"/g)].map((m) => m[1]);
      return [...new Set(ids)].sort((a, b) => compareVersions(b, a)).map((v) => ({ id: v, pre: false }));
    },
    java: (version) => java.javaForMinecraft(version),
    async install({ version, dir, log, progress, force }) {
      const btDir = buildToolsDir();
      const outDir = path.join(btDir, 'output');
      const built = path.join(outDir, `${id}-${version}.jar`);
      if (force || !(await exists(built))) {
        await serialized(async () => {
          if (!force && (await exists(built))) return;
          await fsp.mkdir(outDir, { recursive: true });
          const bt = path.join(btDir, 'BuildTools.jar');
          const st = await fsp.stat(bt).catch(() => null);
          if (!st || Date.now() - st.mtimeMs > 3 * 86400000) {
            log('Downloading the latest BuildTools...');
            await download(BUILDTOOLS_URL, bt, { onProgress: progress });
          }
          const major = await java.javaForMinecraft(version);
          const javaExe = await java.resolveJava(major, { log, progress, jdk: true });
          const javaHome = path.dirname(path.dirname(javaExe));
          log(`Compiling ${label} ${version} with BuildTools (Java ${major}). The first build takes 5-15 minutes; later ones are cached.`);
          await run(javaExe, ['-jar', bt, '--rev', version, '--compile', id, '--output-dir', outDir, '--nogui'], {
            cwd: btDir,
            env: { JAVA_HOME: javaHome, PATH: `${path.join(javaHome, 'bin')}${path.delimiter}${process.env.PATH || ''}` },
            onLine: (l) => log(`[BuildTools] ${l}`),
          });
        });
      } else {
        log(`Using cached ${path.basename(built)}.`);
      }
      if (!(await exists(built))) throw new Error(`BuildTools finished but ${path.basename(built)} was not found in ${outDir}`);
      await fsp.copyFile(built, jarPath(dir));
      return { build: 'local' };
    },
  };
}

// ---------- Mod loaders with an installer (NeoForge, Forge) ----------

/** Downloads a loader's installer (checked against its published SHA-256) and runs it in the server folder. */
async function runLoaderInstaller({ label, build, url, oldFiles, version, dir, log, progress, runJava }) {
  const installer = `${label.toLowerCase()}-installer.jar`;
  log(`Downloading the ${label} ${build} installer...`);
  const sha256 = (await fetchText(`${url}.sha256`, 0)).trim().split(/\s+/)[0];
  await download(url, path.join(dir, installer), { onProgress: progress, checksum: { algo: 'sha256', value: sha256 } });
  // A version switch leaves nothing of the old loader behind. Worlds, mods and settings stay.
  for (const f of oldFiles) await fsp.rm(path.join(dir, f), { recursive: true, force: true });
  log(`Running the ${label} installer. It downloads Minecraft and its libraries, which takes a few minutes...`);
  try {
    await runJava(await java.javaForMinecraft(version), ['-jar', installer, '--installServer'], { label: `Installing ${label}...` });
  } catch (e) {
    console.error(`[Tree Host] ${label} installer failed in ${dir}: ${e.message}`);
    throw new Error(`The ${label} installer did not finish. Its last lines are above. Press Start to try again, and contact support if it keeps happening.`);
  } finally {
    await fsp.rm(path.join(dir, installer), { force: true }).catch(() => {});
    await fsp.rm(path.join(dir, `${installer}.log`), { force: true }).catch(() => {});
  }
}

// ---------- Forge ----------

/** Forge's Minecraft and Forge versions from "1.20.1-47.4.28", or null for ones we don't offer (before 1.12.2, previews). */
function parseForgeVersion(id) {
  const m = /^(\d+\.\d+(?:\.\d+)?)-(\d+(?:\.\d+)+)$/.exec(String(id));
  if (!m || compareVersions(m[1], '1.12.2') < 0) return null;
  return { minecraft: m[1], build: m[2] };
}

/** Every Forge version we offer, grouped by Minecraft version, newest first, with the recommended builds marked. */
async function forgeBuilds(ttlMs) {
  const [xml, promos] = await Promise.all([
    fetchText(`${FORGE_MAVEN}/maven-metadata.xml`, ttlMs),
    fetchJson(FORGE_PROMOS, ttlMs).catch(() => ({ promos: {} })),
  ]);
  const byMinecraft = new Map();
  for (const [, id] of xml.matchAll(/<version>([^<]+)<\/version>/g)) {
    const v = parseForgeVersion(id);
    if (!v) continue;
    if (!byMinecraft.has(v.minecraft)) byMinecraft.set(v.minecraft, []);
    byMinecraft.get(v.minecraft).push({ id: v.build, channel: promos.promos[`${v.minecraft}-recommended`] === v.build ? 'STABLE' : 'BETA' });
  }
  for (const list of byMinecraft.values()) list.sort((a, b) => compareVersions(b.id, a.id));
  return byMinecraft;
}

/** 1.17 and newer start from an args file. Older Forge makes a jar, which the installer step renames to server.jar. */
function forgeStartArgs({ version, build, windows }) {
  if (compareVersions(version, '1.17') < 0) return ['-jar', 'server.jar'];
  return [`@libraries/net/minecraftforge/forge/${version}-${build}/${windows ? 'win' : 'unix'}_args.txt`];
}

// ---------- NeoForge ----------

/**
 * The Minecraft version a NeoForge version is for, or null for builds we don't offer (alphas, snapshots, April Fools).
 * Until 1.21.11: 21.1.265 = Minecraft 1.21.1 and 21.0.167 = 1.21. Since 26.1: 26.1.2.126 = 26.1.2 and 26.3.0.101 = 26.3.
 */
function neoForgeMinecraft(version) {
  const m = /^(\d+)\.(\d+)\.(\d+)(?:\.(\d+))?(?:-beta)?$/.exec(String(version));
  if (!m) return null;
  const [major, minor, patch] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (m[4] !== undefined) {
    if (major < 26) return null;
    return patch ? `${major}.${minor}.${patch}` : `${major}.${minor}`;
  }
  if (major < 20 || major >= 26) return null;
  return minor ? `1.${major}.${minor}` : `1.${major}`;
}

/** Every NeoForge version we offer, grouped by Minecraft version, newest first. */
async function neoForgeBuilds(ttlMs) {
  const xml = await fetchText(`${NEOFORGE}/maven-metadata.xml`, ttlMs);
  const byMinecraft = new Map();
  for (const [, id] of xml.matchAll(/<version>([^<]+)<\/version>/g)) {
    const mc = neoForgeMinecraft(id);
    if (!mc) continue;
    if (!byMinecraft.has(mc)) byMinecraft.set(mc, []);
    byMinecraft.get(mc).push({ id, channel: id.endsWith('-beta') ? 'BETA' : 'STABLE' });
  }
  for (const list of byMinecraft.values()) list.sort((a, b) => compareVersions(b.id, a.id));
  return byMinecraft;
}

/** Where the installer leaves the start arguments. Windows and Linux differ, and a container is always Linux. */
function neoForgeStartArgs({ build, windows }) {
  return [`@libraries/net/neoforged/neoforge/${build}/${windows ? 'win' : 'unix'}_args.txt`];
}

// ---------- Providers ----------

const providers = [
  paperMc('paper', 'Paper', {
    family: 'bukkit',
    kind: 'server',
    description: 'The most popular choice: fast, stable, and runs Bukkit, Spigot and Paper plugins. Pick this if unsure.',
    java: (v) => java.javaForMinecraft(v),
  }),
  {
    id: 'purpur',
    label: 'Purpur',
    family: 'bukkit',
    kind: 'server',
    description: 'Paper with lots of extra gameplay options to tweak. Runs the same plugins.',
    hasBuilds: true,
    async versions() {
      const d = await fetchJson(PURPUR);
      return [...d.versions].reverse().map((v) => ({ id: v, pre: isPre(v) }));
    },
    async builds(version) {
      const d = await fetchJson(`${PURPUR}/${encodeURIComponent(version)}`, 5 * 60 * 1000);
      return [...d.builds.all].reverse().map((b) => ({ id: String(b), channel: 'STABLE' }));
    },
    java: (v) => java.javaForMinecraft(v),
    async install({ version, build, dir, log, progress }) {
      const b = build && build !== 'latest' ? build : 'latest';
      const url = `${PURPUR}/${encodeURIComponent(version)}/${b}/download`;
      log(`Downloading Purpur ${version} (build ${b})...`);
      await download(url, jarPath(dir), { onProgress: progress });
      let resolved = b;
      if (b === 'latest') {
        try {
          resolved = (await fetchJson(`${PURPUR}/${encodeURIComponent(version)}`, 0)).builds.latest;
        } catch {
          /* cosmetic only */
        }
      }
      return { build: String(resolved) };
    },
  },
  paperMc('folia', 'Folia', {
    family: 'bukkit',
    kind: 'server',
    description: 'For very busy servers: spreads the world over several CPU cores. Many plugins don\'t support it yet.',
    java: (v) => java.javaForMinecraft(v),
  }),
  buildTools('spigot', 'Spigot', 'The classic plugin server. Only pick it if a plugin needs Spigot; the first start takes several minutes.'),
  buildTools('craftbukkit', 'CraftBukkit', 'Plain Bukkit, for very old plugins. The first start takes several minutes.'),
  {
    id: 'vanilla',
    label: 'Vanilla',
    family: 'vanilla',
    kind: 'server',
    description: 'The official server from Mojang: the pure game, no plugins. Includes snapshots.',
    hasBuilds: false,
    async versions() {
      const m = await getMojangManifest();
      return m.versions
        .filter((v) => v.type === 'release' || v.type === 'snapshot')
        .map((v) => ({ id: v.id, pre: v.type !== 'release' }));
    },
    java: (v) => java.javaForMinecraft(v),
    async install({ version, dir, log, progress }) {
      const m = await getMojangManifest();
      const entry = m.versions.find((v) => v.id === version);
      if (!entry) throw new Error(`Unknown Minecraft version ${version}`);
      const meta = await fetchJson(entry.url);
      const server = meta.downloads && meta.downloads.server;
      if (!server) throw new Error(`Mojang does not publish a server jar for ${version}`);
      log(`Downloading Minecraft server ${version}...`);
      await download(server.url, jarPath(dir), { onProgress: progress, checksum: { algo: 'sha1', value: server.sha1 } });
      return { build: 'release' };
    },
  },
  {
    id: 'fabric',
    label: 'Fabric',
    family: 'fabric',
    kind: 'server',
    description: 'For Fabric mods and modpacks. Install mods from the Mods tab.',
    hasBuilds: true,
    buildLabel: 'Loader',
    async versions() {
      const list = await fetchJson(`${FABRIC}/versions/game`);
      return list.map((v) => ({ id: v.version, pre: !v.stable }));
    },
    async builds(version) {
      const list = await fetchJson(`${FABRIC}/versions/loader/${encodeURIComponent(version)}`, 5 * 60 * 1000);
      return list.map((l) => ({ id: l.loader.version, channel: l.loader.stable ? 'STABLE' : 'BETA' }));
    },
    java: (v) => java.javaForMinecraft(v),
    async install({ version, build, dir, log, progress }) {
      const loaders = await fetchJson(`${FABRIC}/versions/loader/${encodeURIComponent(version)}`, 60 * 1000);
      if (!loaders.length) throw new Error(`Fabric does not support ${version}`);
      const loader =
        build && build !== 'latest' ? build : (loaders.find((l) => l.loader.stable) || loaders[0]).loader.version;
      const installers = await fetchJson(`${FABRIC}/versions/installer`);
      const installer = (installers.find((i) => i.stable) || installers[0]).version;
      log(`Downloading Fabric server launcher (Minecraft ${version}, loader ${loader})...`);
      const url = `${FABRIC}/versions/loader/${encodeURIComponent(version)}/${loader}/${installer}/server/jar`;
      await download(url, jarPath(dir), { onProgress: progress });
      return { build: loader };
    },
  },
  {
    id: 'neoforge',
    label: 'NeoForge',
    family: 'neoforge',
    kind: 'server',
    description: 'For NeoForge mods. The first start installs it, which takes a few minutes. Install mods from the Mods tab.',
    hasBuilds: true,
    buildLabel: 'NeoForge',
    async versions() {
      const byMinecraft = await neoForgeBuilds();
      return [...byMinecraft.entries()]
        .sort(([a], [b]) => compareVersions(b, a))
        .map(([id, builds]) => ({ id, pre: !builds.some((b) => b.channel === 'STABLE') }));
    },
    async builds(version) {
      return (await neoForgeBuilds(5 * 60 * 1000)).get(version) || [];
    },
    java: (v) => java.javaForMinecraft(v),
    startArgs: neoForgeStartArgs,
    async install({ version, build, dir, log, progress, runJava }) {
      const builds = (await neoForgeBuilds(60 * 1000)).get(version);
      if (!builds) throw new Error(`NeoForge does not support Minecraft ${version}`);
      // Only versions from NeoForge's own list ever reach the download URL or the start arguments.
      const pick = build && build !== 'latest' ? builds.find((b) => b.id === build) : builds.find((b) => b.channel === 'STABLE') || builds[0];
      if (!pick) throw new Error(`NeoForge ${build} is not available for Minecraft ${version}`);
      await runLoaderInstaller({
        label: 'NeoForge',
        build: pick.id,
        url: `${NEOFORGE}/${pick.id}/neoforge-${pick.id}-installer.jar`,
        oldFiles: [path.join('libraries', 'net', 'neoforged', 'neoforge')],
        version, dir, log, progress, runJava,
      });
      const startFile = neoForgeStartArgs({ build: pick.id, windows: false })[0].slice(1);
      if (!(await exists(path.join(dir, startFile)))) throw new Error('The NeoForge installer finished but did not create its start files. Press Start to try again.');
      return { build: pick.id };
    },
  },
  {
    id: 'forge',
    label: 'Forge',
    family: 'forge',
    kind: 'server',
    description: 'For Forge mods, from Minecraft 1.12.2. The first start installs it, which takes a few minutes. Install mods from the Mods tab.',
    hasBuilds: true,
    buildLabel: 'Forge',
    async versions() {
      const byMinecraft = await forgeBuilds();
      return [...byMinecraft.keys()].sort((a, b) => compareVersions(b, a)).map((id) => ({ id, pre: false }));
    },
    async builds(version) {
      return (await forgeBuilds(5 * 60 * 1000)).get(version) || [];
    },
    java: (v) => java.javaForMinecraft(v),
    startArgs: forgeStartArgs,
    async install({ version, build, dir, log, progress, runJava }) {
      const builds = (await forgeBuilds(60 * 1000)).get(version);
      if (!builds) throw new Error(`Forge does not support Minecraft ${version}`);
      // Only versions from Forge's own list ever reach the download URL or the start arguments.
      const pick = build && build !== 'latest' ? builds.find((b) => b.id === build) : builds.find((b) => b.channel === 'STABLE') || builds[0];
      if (!pick) throw new Error(`Forge ${build} is not available for Minecraft ${version}`);
      const id = `${version}-${pick.id}`;
      await runLoaderInstaller({
        label: 'Forge',
        build: pick.id,
        url: `${FORGE_MAVEN}/${id}/forge-${id}-installer.jar`,
        oldFiles: [path.join('libraries', 'net', 'minecraftforge', 'forge'), 'server.jar'],
        version, dir, log, progress, runJava,
      });
      const start = forgeStartArgs({ version, build: pick.id, windows: false });
      if (start[0].startsWith('@')) {
        if (!(await exists(path.join(dir, start[0].slice(1))))) throw new Error('The Forge installer finished but did not create its start files. Press Start to try again.');
      } else {
        // Old Forge makes forge-<version>.jar (with -universal on some). Everything else already expects server.jar.
        const made = (await fsp.readdir(dir)).find((f) => f.startsWith(`forge-${id}`) && f.endsWith('.jar') && !f.includes('installer'));
        if (!made) throw new Error('The Forge installer finished but did not create its server jar. Press Start to try again.');
        await fsp.rename(path.join(dir, made), jarPath(dir));
      }
      return { build: pick.id };
    },
  },
  paperMc('velocity', 'Velocity', {
    family: 'velocity',
    kind: 'proxy',
    description: 'A modern proxy that links several servers into one network.',
    java: (v, dir) => javaFromJar(dir, 21),
  }),
  paperMc('waterfall', 'Waterfall', {
    family: 'bungee',
    kind: 'proxy',
    description: 'An older proxy that is no longer updated. Only pick it if a plugin needs it.',
    java: (v, dir) => javaFromJar(dir, 21),
  }),
  {
    id: 'bungeecord',
    label: 'BungeeCord',
    family: 'bungee',
    kind: 'proxy',
    description: 'The original proxy for linking servers into a network.',
    hasBuilds: false,
    async versions() {
      return [{ id: 'latest', pre: false }];
    },
    java: (v, dir) => javaFromJar(dir, 21),
    async install({ dir, log, progress }) {
      log('Downloading the latest BungeeCord...');
      await download(BUNGEE_URL, jarPath(dir), { onProgress: progress });
      return { build: 'latest' };
    },
  },
  {
    id: 'custom',
    label: 'Custom JAR',
    family: 'bukkit',
    kind: 'server',
    description: 'Use any server jar from disk (Pufferfish, Leaf, a fork you are building...).',
    hasBuilds: false,
    async versions() {
      return [];
    },
    java: (v, dir) => javaFromJar(dir, 8),
    async install({ dir, cfg, log }) {
      if (!cfg.customJar) throw new Error('Set the path to your server jar in Settings first.');
      if (!(await exists(cfg.customJar))) throw new Error(`Jar not found: ${cfg.customJar}`);
      log(`Copying ${cfg.customJar}...`);
      await fsp.copyFile(cfg.customJar, jarPath(dir));
      return { build: 'custom' };
    },
  },
];

const byId = new Map(providers.map((p) => [p.id, p]));

function getProvider(id) {
  const p = byId.get(id);
  if (!p) throw new Error(`Unknown server type "${id}"`);
  return p;
}

function describe() {
  return providers.map((p) => ({
    id: p.id,
    label: p.label,
    family: p.family,
    kind: p.kind,
    description: p.description,
    hasBuilds: p.hasBuilds,
    buildLabel: p.buildLabel || 'Build',
  }));
}

module.exports = { getProvider, describe, neoForgeMinecraft, neoForgeStartArgs, parseForgeVersion, forgeStartArgs };
