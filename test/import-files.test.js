'use strict';
// Move to Tree Host (src/import-files.js): what's kept from an old server's files, what's dropped, and what's disabled.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { once } = require('node:events');
const { importFiles, propertiesFor, levelNameFor } = require('../src/import-files');
const { writeZip } = require('../src/zip');

const write = (file, text = 'x') => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
};
const zipFolder = async (folder, file) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const out = fs.createWriteStream(file);
  const closed = once(out, 'close');
  await writeZip(out, folder, fs.readdirSync(folder));
  out.end();
  await closed;
};
function dirs(t) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'th-import-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  return { tmp, from: path.join(tmp, 'from'), to: path.join(tmp, 'to') };
}
const has = (dir, ...p) => fs.existsSync(path.join(dir, ...p));

test('keeps worlds, plugins, configs and lists, and drops what Tree Host provides', async (t) => {
  const { from, to } = dirs(t);
  for (const keep of ['world/level.dat', 'world_nether/level.dat', 'world_the_end/level.dat', 'plugins/Essentials.jar', 'plugins/Essentials/config.yml',
    'mods/sodium.jar', 'config/sodium.json', 'whitelist.json', 'ops.json', 'banned-players.json', 'banned-ips.json', 'bukkit.yml']) write(path.join(from, keep));
  for (const drop of ['server.jar', 'paper-1.21.jar', 'start.sh', 'run.bat', 'libraries/a.jar', 'versions/1.21/a.jar', 'logs/latest.log', 'crash-reports/a.txt',
    'cache/a', 'eula.txt', 'user_jvm_args.txt', '.console_history', '.fabric/a']) write(path.join(from, drop));
  await importFiles({ from, to, worlds: [{ path: 'world' }, { path: 'world_nether' }, { path: 'world_the_end' }] });
  for (const keep of ['world/level.dat', 'world_nether/level.dat', 'world_the_end/level.dat', 'plugins/Essentials.jar', 'plugins/Essentials/config.yml',
    'mods/sodium.jar', 'config/sodium.json', 'whitelist.json', 'ops.json', 'banned-players.json', 'banned-ips.json', 'bukkit.yml']) assert.ok(has(to, keep), keep);
  for (const drop of ['server.jar', 'paper-1.21.jar', 'start.sh', 'run.bat', 'libraries', 'versions', 'logs', 'crash-reports', 'cache', 'eula.txt', 'user_jvm_args.txt', '.console_history', '.fabric']) assert.ok(!has(to, drop), drop);
});

test('server.properties keeps its settings, but not the old port or address', async (t) => {
  const { from, to } = dirs(t);
  write(path.join(from, 'server.properties'), 'motd=My server\nserver-port=25599\nserver-ip=10.0.0.5\nwhite-list=true\nlevel-name=world\n');
  write(path.join(from, 'world/level.dat'));
  await importFiles({ from, to, worlds: [{ path: 'world' }] });
  const text = fs.readFileSync(path.join(to, 'server.properties'), 'utf8');
  assert.match(text, /motd=My server/);
  assert.match(text, /white-list=true/);
  assert.doesNotMatch(text, /server-port|server-ip/);
});

test('a world on its own at the top of the zip becomes the server\'s world', async (t) => {
  const { from, to } = dirs(t);
  write(path.join(from, 'level.dat'));
  write(path.join(from, 'region/r.0.0.mca'));
  write(path.join(from, 'DIM-1/region/r.0.0.mca'));
  await importFiles({ from, to, worlds: [{ path: '.' }] });
  assert.ok(has(to, 'world/level.dat'));
  assert.ok(has(to, 'world/region/r.0.0.mca'));
  assert.ok(has(to, 'world/DIM-1/region/r.0.0.mca'));
  assert.ok(!has(to, 'level.dat'));
});

test('one world under another name is the one that loads', async (t) => {
  const { from, to } = dirs(t);
  write(path.join(from, 'Survival/level.dat'));
  write(path.join(to, 'server.properties'), 'server-port=25570\nmotd=Fresh\n');
  await importFiles({ from, to, worlds: [{ path: 'Survival' }] });
  const text = fs.readFileSync(path.join(to, 'server.properties'), 'utf8');
  assert.match(text, /level-name=Survival/);
  assert.match(text, /motd=Fresh/);
});

test('the world\'s name is only changed when it has to be, and only to a safe one', () => {
  assert.equal(levelNameFor(['world', 'world_nether'], 'level-name=world'), null);
  assert.equal(levelNameFor(['world'], null), null);
  assert.equal(levelNameFor(['Survival'], null), 'Survival');
  assert.equal(levelNameFor(['Survival', 'Creative'], null), null);
  assert.equal(levelNameFor(['bad\nname'], null), null);
  assert.equal(levelNameFor(['saves/one'], null), null);
  assert.equal(propertiesFor('a=1\nserver-port=1\n  server-ip =2\n', 'w'), 'a=1\n\nlevel-name=w\n'.replace('\n\n', '\n'));
});

test('a jar with known malware is disabled and listed, not deleted, and the rest still arrive', async (t) => {
  const { tmp, from, to } = dirs(t);
  // Only the text the scanner looks for, in an otherwise empty jar.
  const bad = path.join(tmp, 'bad');
  write(path.join(bad, 'note.txt'), 'skyrage.de');
  await zipFolder(bad, path.join(from, 'plugins', 'Bad.jar'));
  write(path.join(from, 'plugins/Good.jar'));
  const { disabled } = await importFiles({ from, to, worlds: [] });
  assert.equal(disabled.length, 1);
  assert.equal(disabled[0].file, 'plugins/Bad.jar');
  assert.ok(has(to, 'plugins/Bad.jar.disabled'));
  assert.ok(!has(to, 'plugins/Bad.jar'));
  assert.ok(has(to, 'plugins/Good.jar'));
});

test('links and world locks are left behind', async (t) => {
  const { tmp, from, to } = dirs(t);
  write(path.join(from, 'world/level.dat'));
  write(path.join(from, 'world/session.lock'));
  const secret = path.join(tmp, 'secret.txt');
  write(secret, 'secret');
  let linked = true;
  try {
    fs.symlinkSync(secret, path.join(from, 'world', 'link.txt'));
    fs.symlinkSync(secret, path.join(from, 'top-link.txt'));
  } catch {
    linked = false; // Windows without permission to make links
  }
  await importFiles({ from, to, worlds: [{ path: 'world' }] });
  assert.ok(!has(to, 'world/session.lock'));
  if (linked) {
    assert.ok(!has(to, 'world/link.txt'));
    assert.ok(!has(to, 'top-link.txt'));
  }
  assert.ok(has(to, 'world/level.dat'));
});
