'use strict';
// Generated format fixtures, not exports from real hosts. No player data or jars are committed.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const { crc32 } = require('../src/zip');
const { detectImport } = require('../src/importer');

function zip(files, { deflate = false, mode = 0 } = {}) {
  const local = [], directory = [];
  let offset = 0;
  for (const [name, value] of Object.entries(files)) {
    const filename = Buffer.from(name), raw = Buffer.isBuffer(value) ? value : Buffer.from(value);
    const body = deflate ? zlib.deflateRawSync(raw) : raw;
    const lh = Buffer.alloc(30), cd = Buffer.alloc(46);
    lh.writeUInt32LE(0x04034b50); lh.writeUInt16LE(20, 4);
    lh.writeUInt16LE(deflate ? 8 : 0, 8); lh.writeUInt32LE(crc32(raw), 14);
    lh.writeUInt32LE(body.length, 18); lh.writeUInt32LE(raw.length, 22); lh.writeUInt16LE(filename.length, 26);
    cd.writeUInt32LE(0x02014b50); cd.writeUInt16LE(20, 6); cd.writeUInt16LE(deflate ? 8 : 0, 10);
    cd.writeUInt32LE(crc32(raw), 16); cd.writeUInt32LE(body.length, 20); cd.writeUInt32LE(raw.length, 24);
    cd.writeUInt16LE(filename.length, 28); cd.writeUInt32LE((mode << 16) >>> 0, 38); cd.writeUInt32LE(offset, 42);
    local.push(lh, filename, body); directory.push(cd, filename);
    offset += lh.length + filename.length + body.length;
  }
  const cd = Buffer.concat(directory), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50); end.writeUInt16LE(directory.length / 2, 8); end.writeUInt16LE(directory.length / 2, 10);
  end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, cd, end]);
}
const str = s => { const b = Buffer.from(s), n = Buffer.alloc(2); n.writeUInt16BE(b.length); return Buffer.concat([n, b]); };
const integer = n => { const b = Buffer.alloc(4); b.writeInt32BE(n); return b; };
const tag = (type, name, value) => Buffer.concat([Buffer.from([type]), str(name), value]);
function level(id = 4189, name) {
  return zlib.gzipSync(Buffer.concat([
    tag(10, '', tag(10, 'Data', Buffer.concat([
      tag(3, 'DataVersion', integer(id)),
      ...(name ? [tag(10, 'Version', Buffer.concat([tag(8, 'Name', str(name)), Buffer.from([0])]))] : []),
      // Exercise skip logic on unrelated standard NBT types.
      tag(7, 'bytes', Buffer.concat([integer(3), Buffer.from([1, 2, 3])])),
      tag(9, 'list', Buffer.concat([Buffer.from([3]), integer(2), integer(1), integer(2)])),
      tag(11, 'ints', Buffer.concat([integer(1), integer(42)])),
      tag(12, 'longs', Buffer.concat([integer(1), Buffer.alloc(8)])),
      Buffer.from([0]),
    ]))), Buffer.from([0]),
  ]));
}
const jar = (brand, v = '1.21.4') => zip({ 'META-INF/MANIFEST.MF': `Manifest-Version: 1.0\r\nImplementation-Title: ${brand}\r\n`, 'version.json': JSON.stringify({ id: v }) }, { deflate: true });
async function inspect(t, data, options) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'treehost-import-test-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'upload.zip');
  await fs.writeFile(file, data);
  const before = await fs.readFile(file);
  const result = await detectImport(file, options);
  assert.deepEqual(await fs.readFile(file), before, 'input archive is unchanged');
  assert.deepEqual(await fs.readdir(dir), ['upload.zip'], 'no files are extracted');
  return result;
}

test('Aternos-shaped world-only download: detects version without guessing software', async t => {
  const r = await inspect(t, zip({ 'world/level.dat': level(), 'world/region/r.0.0.mca': 'region', 'world/DIM-1/data.dat': '' }, { deflate: true }));
  assert.equal(r.root, 'world'); assert.equal(r.type, null); assert.equal(r.version, '1.21.4');
  assert.deepEqual(r.worlds, [{ path: '.', dataVersion: 4189, version: '1.21.4' }]);
  assert.match(r.warnings.join(' '), /software could not/);
});
test('Paper server under wrapper preserves separate Nether and End worlds', async t => {
  const r = await inspect(t, zip({
    'backup/server.jar': jar('Paper'), 'backup/server.properties': 'level-name=world',
    'backup/plugins/example.jar': 'never read this jar',
    'backup/world/level.dat': level(), 'backup/world_nether/level.dat': level(), 'backup/world_the_end/level.dat': level(),
  }));
  assert.equal(r.type, 'paper'); assert.equal(r.version, '1.21.4'); assert.equal(r.root, 'backup');
  assert.deepEqual(r.worlds.map(w => w.path), ['world', 'world_nether', 'world_the_end']);
  assert.deepEqual(r.warnings, []);
});
test('Fabric marker and renamed manifest identify Fabric; mods are not executed or scanned', async t => {
  const r = await inspect(t, zip({ '.fabric/server/marker': '', 'launch.jar': jar('Fabric'), 'mods/anything.jar': 'not a valid jar', 'world/level.dat': level(3955) }));
  assert.equal(r.type, 'fabric'); assert.equal(r.version, '1.21.1');
  assert.match(r.warnings.join(' '), /versions differ/);
});
test('Fabric launcher filename and empty marker directories are sufficient type evidence', async t => {
  for (const files of [{ 'fabric-server-launch.jar': zip({}) }, { '.fabric/': '', 'server.properties': '' }]) {
    assert.equal((await inspect(t, zip(files))).type, 'fabric');
  }
});
test('jar version.json is a fallback when no world version can be read', async t => {
  const r = await inspect(t, zip({ 'server.jar': jar('Purpur', '1.20.4') }));
  assert.equal(r.type, 'purpur'); assert.equal(r.version, '1.20.4');
});
test('modern bundled server jar supplies its nested Minecraft version.json', async t => {
  const bundle = zip({
    'META-INF/MANIFEST.MF': 'Main-Class: io.papermc.paperclip.Main\r\n',
    'META-INF/versions/1.21.4/server-1.21.4.jar': zip({ 'version.json': '{"id":"1.21.4"}' }),
    'META-INF/libraries/plugin.jar': 'not inspected',
  });
  const r = await inspect(t, zip({ 'server.jar': bundle }));
  assert.equal(r.type, 'paper'); assert.equal(r.version, '1.21.4');
});
test('vanilla dependency does not conflict with Fabric loader evidence', async t => {
  const vanilla = zip({ 'META-INF/MANIFEST.MF': 'Main-Class: net.minecraft.bundler.Main\r\n', 'version.json': '{"id":"1.21.4"}' });
  assert.equal((await inspect(t, zip({ 'server.jar': vanilla }))).type, 'vanilla');
  assert.equal((await inspect(t, zip({ 'server.jar': vanilla, '.fabric/': '' }))).type, 'fabric');
});
test('folded, case-insensitive manifest keys distinguish Spigot and CraftBukkit', async t => {
  for (const [brand, expected] of [['Spigot', 'spigot'], ['CraftBukkit', 'bukkit'], ['Pa\r\n per', 'paper']]) {
    const r = await inspect(t, zip({ 'renamed.jar': jar(brand) }));
    assert.equal(r.type, expected);
  }
});
test('Forge, NeoForge and proxy markers are detected without filename version guesses', async t => {
  for (const [files, expected] of [
    [{ 'libraries/net/neoforged/neoforge/1/file': '', 'libraries/net/minecraftforge/shared/file': '', 'server.properties': '' }, 'neoforge'],
    [{ 'libraries/net/minecraftforge/forge/file': '', 'server.properties': '' }, 'forge'],
    [{ 'velocity.toml': '' }, 'velocity'], [{ 'config.yml': 'listeners:\n  - host: 0.0.0.0:25565' }, 'bungeecord'],
  ]) assert.equal((await inspect(t, zip(files))).type, expected);
});
test('Forge 1.12.2 is found from its jar manifest, not its filename, and the vanilla jar beside it does not win', async t => {
  const manifest = main => zip({ 'META-INF/MANIFEST.MF': `Manifest-Version: 1.0\r\nMain-Class: ${main}\r\n` }, { deflate: true });
  const r = await inspect(t, zip({
    'server.jar': manifest('net.minecraftforge.fml.relauncher.ServerLaunchWrapper'),
    'minecraft_server.1.12.2.jar': manifest('net.minecraft.server.MinecraftServer'),
    'mods/example.jar': 'never read this jar', 'world/level.dat': level(1343),
  }));
  assert.equal(r.type, 'forge'); assert.equal(r.version, '1.12.2');
  assert.deepEqual(r.warnings, []);
  // A Forge installer left beside another server says nothing about what that server runs.
  const paper = await inspect(t, zip({ 'server.jar': jar('Paper'), 'forge-installer.jar': manifest('net.minecraftforge.installer.SimpleInstaller') }));
  assert.equal(paper.type, 'paper');
  assert.doesNotMatch(paper.warnings.join(' '), /Conflicting/);
});
test('NeoForge for 1.20.1 moves as Forge 1.20.1, with a warning to check the mods', async t => {
  const r = await inspect(t, zip({ 'libraries/net/neoforged/forge/1.20.1-47.1.106/file': '', 'mods/example.jar': '', 'world/level.dat': level(3465) }));
  assert.equal(r.type, 'forge'); assert.equal(r.version, '1.20.1');
  assert.match(r.warnings.join(' '), /NeoForge for Minecraft 1\.20\.1\. Tree Host runs it as Forge 1\.20\.1/);
  // Newer NeoForge keeps its own type, even with a 1.20.1-era folder left behind.
  const newer = await inspect(t, zip({ 'libraries/net/neoforged/neoforge/21.1.77/file': '', 'libraries/net/neoforged/forge/1.20.1-47.1.106/file': '', 'world/level.dat': level(3955) }));
  assert.equal(newer.type, 'neoforge'); assert.equal(newer.version, '1.21.1');
  assert.doesNotMatch(newer.warnings.join(' '), /NeoForge for Minecraft 1\.20\.1/);
});
test('Paper keeps being Paper with the NeoForge and Forge tools it ships in libraries', async t => {
  // Seen in a real Paper 1.21.1 server folder: its libraries hold net/neoforged/srgutils and friends.
  const r = await inspect(t, zip({ 'server.jar': jar('Paper'), 'libraries/net/neoforged/srgutils/1/file': '', 'libraries/net/minecraftforge/srgutils/1/file': '' }));
  assert.equal(r.type, 'paper');
  assert.doesNotMatch(r.warnings.join(' '), /Conflicting/);
});
test('plugins alone and misleading filenames never claim a specific software or version', async t => {
  const r = await inspect(t, zip({ 'plugins/': '', 'paper-1.21.4.jar.txt': '' }));
  assert.equal(r.type, null); assert.equal(r.version, null); assert.match(r.warnings.join(' '), /Bukkit/);
});
test('conflicting server types or world versions require confirmation', async t => {
  const r = await inspect(t, zip({ 'server.jar': jar('Paper'), '.fabric/': '', 'world/level.dat': level(), 'world_nether/level.dat': level(3700) }));
  assert.equal(r.type, null); assert.equal(r.version, null); assert.match(r.warnings.join(' '), /Conflicting/);
});
test('unknown DataVersion uses Version.Name, never rounds down to an older release', async t => {
  assert.equal((await inspect(t, zip({ 'level.dat': level(99999) }))).version, null);
  assert.equal((await inspect(t, zip({ 'level.dat': level(99999, '1.99.1') }))).version, '1.99.1');
  assert.equal((await inspect(t, zip({ 'level.dat': level(99999, '99w01a') }))).version, null);
});
test('exact release mapping handles older worlds and the current version numbering', async t => {
  for (const [id, expected] of [[1343, '1.12.2'], [3463, '1.20'], [4671, '1.21.11'], [4786, '26.1'], [5023, '26.3']]) {
    assert.equal((await inspect(t, zip({ 'level.dat': level(id) }))).version, expected);
  }
});
test('malformed world metadata warns and retains the world; valid jar still provides version', async t => {
  const r = await inspect(t, zip({ 'world/level.dat': 'broken gzip', 'server.jar': jar('Paper') }));
  assert.equal(r.version, '1.21.4'); assert.equal(r.worlds.length, 1); assert.match(r.warnings.join(' '), /could not be read/);
});
test('truncated NBT and oversized gzip output are bounded', async t => {
  for (const b of [zlib.gzipSync(Buffer.from([10, 0])), zlib.gzipSync(Buffer.alloc(3 * 1024 ** 2))]) {
    assert.equal((await inspect(t, zip({ 'level.dat': b }))).version, null);
  }
});
test('refuses traversal, absolute paths, drive paths and symlinks before reading metadata', async t => {
  for (const name of ['../outside', '/outside', 'C:/outside', 'folder/../../outside', '..\\outside']) {
    await assert.rejects(inspect(t, zip({ [name]: '' })), /unsafe paths/);
  }
  await assert.rejects(inspect(t, zip({ link: 'target' }, { mode: 0o120777 })), /symbolic links/);
});
test('refuses malformed archives and corrupt CRCs', async t => {
  await assert.rejects(inspect(t, Buffer.from('not a zip')), /complete zip/);
  const b = zip({ 'level.dat': level() });
  await assert.rejects(inspect(t, b.subarray(0, -1)), /complete zip/);
  const crc = Buffer.from(b); crc[30 + Buffer.byteLength('level.dat')] ^= 1;
  await assert.rejects(inspect(t, crc), /damaged metadata/);
  const dir = Buffer.from(b); dir.writeUInt32LE(0, dir.readUInt32LE(dir.length - 6));
  await assert.rejects(inspect(t, dir), /invalid directory/);
});
test('metadata budget fails explicitly; unrelated world region data is never decompressed', async t => {
  await assert.rejects(inspect(t, zip({ 'level.dat': level() }), { maxMetadataBytes: 1 }), /too much metadata/);
  const r = await inspect(t, zip({ 'world/level.dat': level(), 'world/region/r.0.0.mca': Buffer.alloc(4 * 1024 ** 2) }, { deflate: true }), { maxMetadataBytes: 1024 });
  assert.equal(r.version, '1.21.4');
});
test('duplicate paths, encrypted archives, mismatched local names and unsupported methods fail', async t => {
  const make = () => zip({ 'level.dat': level() });
  const duplicate = zip({ 'level.dat': level(), 'other.dat': level() });
  const directory = duplicate.readUInt32LE(duplicate.length - 6);
  Buffer.from('level.dat').copy(duplicate, directory + 46 + 9 + 46);
  await assert.rejects(inspect(t, duplicate), /duplicate paths/);
  const encrypted = make(); encrypted.writeUInt16LE(1, encrypted.readUInt32LE(encrypted.length - 6) + 8);
  await assert.rejects(inspect(t, encrypted), /Password-protected/);
  const mismatched = make(); mismatched[30] = 88;
  await assert.rejects(inspect(t, mismatched), /conflicting filenames/);
  const method = make(); method.writeUInt16LE(12, 8); method.writeUInt16LE(12, method.readUInt32LE(method.length - 6) + 10);
  await assert.rejects(inspect(t, method), /unsupported compression/);
});
