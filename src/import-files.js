'use strict';
// Move to Tree Host: what happens to the files in an old server's zip once they're unpacked in a staging folder.
// src/importer.js says what the zip is; this keeps the worlds, plugins or mods, and settings, and drops what Tree Host
// provides itself: the old server jar, its libraries, start scripts and logs. The zip came from a customer, so nothing
// here follows a link or runs anything.

const fsp = require('fs').promises;
const path = require('path');
const { scanJar } = require('./jarscan');
const { updateProperties } = require('./util');

// Top-level things that aren't kept. Everything else (config, kubejs, dynmap, worlds...) belongs to the server.
const DROP = /^(libraries|versions|cache|logs|crash-reports|debug|__MACOSX|eula\.txt|user_jvm_args\.txt|\..*|.*\.(sh|bat|cmd|ps1|command|jar|exe|log|lck))$/i;
const SAFE_LEVEL_NAME = /^[A-Za-z0-9 _.-]{1,64}$/;

const exists = (p) => fsp.lstat(p).then(() => true, () => false);

/** Deletes links and world locks, and disables jars with known malware. Returns the jars it disabled. */
async function clean(dir, rel = '') {
  const disabled = [];
  for (const e of await fsp.readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    const name = rel ? `${rel}/${e.name}` : e.name;
    if (e.isSymbolicLink() || e.name === 'session.lock') {
      await fsp.rm(full, { force: true });
    } else if (e.isDirectory()) {
      disabled.push(...(await clean(full, name)));
    } else if (rel && /\.jar$/i.test(e.name)) {
      const r = await scanJar(full).catch(() => ({ infected: false }));
      if (r.infected) {
        await fsp.rename(full, `${full}.disabled`);
        disabled.push({ file: name, family: r.family });
      }
    }
  }
  return disabled;
}

async function sizeOf(dir) {
  let total = 0;
  for (const e of await fsp.readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) total += await sizeOf(full);
    else if (e.isFile()) total += (await fsp.stat(full)).size;
  }
  return total;
}

const jarCount = async (dir) => {
  const names = await fsp.readdir(dir).catch(() => []);
  return names.filter((n) => /\.jar$/i.test(n)).length;
};

/** What the customer sees before confirming. Also cleans the staging folder, so the jars it lists are already checked. */
async function inspectFiles(root, worlds = []) {
  const disabled = await clean(root);
  const propsText = await fsp.readFile(path.join(root, 'server.properties'), 'utf8').catch(() => '');
  const worldSizes = [];
  for (const w of worlds) worldSizes.push({ path: w.path, bytes: await sizeOf(path.resolve(root, w.path)).catch(() => 0) });
  return {
    bytes: await sizeOf(root),
    worldSizes,
    plugins: await jarCount(path.join(root, 'plugins')),
    mods: await jarCount(path.join(root, 'mods')),
    whitelist: /^\s*white-list\s*=\s*true\s*$/m.test(propsText),
    disabled,
  };
}

/** server.properties with the settings Tree Host sets for itself left out, and the world's name if it needs one. */
function propertiesFor(text, levelName) {
  const kept = String(text || '').split(/\r?\n/).filter((line) => !/^\s*(server-port|server-ip)\s*=/.test(line)).join('\n');
  return levelName ? updateProperties(kept, { 'level-name': levelName }) : kept;
}

const levelNameIn = (text) => {
  const m = /^\s*level-name\s*=(.*)$/m.exec(String(text || ''));
  return m ? m[1].trim() : 'world';
};

/**
 * The world the server should load, when the zip's settings wouldn't find it: a zip with one world that isn't where
 * server.properties looks. Returns null when there's nothing to change.
 */
function levelNameFor(worlds, propsText) {
  const main = worlds.filter((w) => w !== '.' && !w.includes('/') && !/_(nether|the_end)$/.test(w));
  if (main.length !== 1 || main[0] === levelNameIn(propsText) || !SAFE_LEVEL_NAME.test(main[0])) return null;
  return main[0];
}

/**
 * Copies a server's files from the staging folder into its new server folder. worlds is detectImport's list.
 * Returns { disabled: [{ file, family }], worlds: count }.
 */
async function importFiles({ from, to, worlds = [] }) {
  const paths = worlds.map((w) => String(w.path || w).replace(/\\/g, '/'));
  const disabled = await clean(from);
  const copyEntry = (name, dest) => fsp.cp(path.join(from, name), dest, { recursive: true, force: true, verbatimSymlinks: true });
  const entries = await fsp.readdir(from);
  const propsFile = path.join(from, 'server.properties');
  const propsText = (await exists(propsFile)) ? await fsp.readFile(propsFile, 'utf8') : null;

  // A world on its own, with level.dat at the top of the zip (what Aternos gives you): it's the server's world folder.
  const worldOnly = paths.includes('.') && propsText === null;
  const worldDest = worldOnly ? path.join(to, 'world') : to;
  await fsp.mkdir(worldDest, { recursive: true });
  for (const name of entries) {
    if (DROP.test(name) || name === 'server.properties') continue;
    await copyEntry(name, path.join(worldDest, name));
  }

  const levelName = worldOnly ? null : levelNameFor(paths, propsText);
  if (propsText !== null || levelName) {
    let text = propertiesFor(propsText, levelName);
    if (propsText === null) {
      const current = path.join(to, 'server.properties');
      if (await exists(current)) text = propertiesFor(await fsp.readFile(current, 'utf8'), levelName);
    }
    await fsp.writeFile(path.join(to, 'server.properties'), text);
  }
  return { disabled, worlds: paths.length };
}

module.exports = { importFiles, inspectFiles, propertiesFor, levelNameFor, DROP };
