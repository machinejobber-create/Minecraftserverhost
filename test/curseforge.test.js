'use strict';
// CurseForge modpacks: reading a pack's loader, which files may be downloaded, and what gets listed for manual upload.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { once } = require('node:events');
const { available, parseLoader, loaderOfFile, trustedDownload, safeName, folderFor, planFiles, serverPackRoot, installPack, copyPackFiles, PACK_SKIP } = require('../src/curseforge');
const { writeZip } = require('../src/zip');

const CDN = 'https://edge.forgecdn.net/files/1/2/a.jar';
const ARGS_FILE = path.join('libraries', 'net', 'minecraftforge', 'forge', '1.20.1-47.4.28', 'unix_args.txt');

const write = (file, text) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
};
const zipFolder = async (folder, file) => {
  const out = fs.createWriteStream(file);
  const closed = once(out, 'close');
  await writeZip(out, folder, fs.readdirSync(folder));
  out.end();
  await closed;
};
const fakeServer = (dir) => ({ dir, sysLog() {}, logActivity() {} });

test('reads the primary loader from a manifest', () => {
  assert.deepEqual(parseLoader([{ id: 'forge-47.4.0', primary: true }]), { type: 'forge', build: '47.4.0' });
  assert.deepEqual(parseLoader([{ id: 'neoforge-21.1.77', primary: true }]), { type: 'neoforge', build: '21.1.77' });
  assert.deepEqual(parseLoader([{ id: 'fabric-0.16.0', primary: true }]), { type: 'fabric', build: '0.16.0' });
  assert.deepEqual(parseLoader([{ id: 'forge-1.0' }, { id: 'neoforge-21.1.77', primary: true }]), { type: 'neoforge', build: '21.1.77' });
  assert.deepEqual(parseLoader([{ id: 'forge-47.1.0' }]), { type: 'forge', build: '47.1.0' });
});

test('a loader we cannot run, or none at all, is refused', () => {
  for (const bad of [[{ id: 'quilt-0.20', primary: true }], [], null, undefined, 'forge-1', [{}]]) assert.equal(parseLoader(bad), null);
});

test('NeoForge is told apart from Forge among a file\'s tags', () => {
  assert.equal(loaderOfFile({ gameVersions: ['1.21.1', 'NeoForge'] }), 'NeoForge');
  assert.equal(loaderOfFile({ gameVersions: ['1.20.1', 'Forge'] }), 'Forge');
  assert.equal(loaderOfFile({ gameVersions: ['1.20.1', 'Fabric'] }), 'Fabric');
  assert.equal(loaderOfFile({ gameVersions: ['1.20.1', 'Quilt'] }), null);
  assert.equal(loaderOfFile({}), null);
});

test('only CurseForge\'s own download hosts are trusted', () => {
  assert.equal(trustedDownload(CDN), true);
  assert.equal(trustedDownload('https://mediafilez.forgecdn.net/files/1/2/a.jar'), true);
  for (const bad of ['http://edge.forgecdn.net/a.jar', 'https://evil.example/a.jar', 'https://edge.forgecdn.net.evil.example/a.jar', 'https://localhost/a.jar', 'file:///etc/passwd', 'nonsense', '', null]) {
    assert.equal(trustedDownload(bad), false, String(bad));
  }
});

test('a file name can never leave its folder', () => {
  assert.equal(safeName('jei-1.20.1.jar'), 'jei-1.20.1.jar');
  assert.equal(safeName('../../evil.jar'), 'evil.jar');
  assert.equal(safeName('..\\..\\evil.jar'), 'evil.jar');
  assert.equal(safeName('/etc/passwd'), 'passwd');
  for (const bad of ['', '..', '.', 'a\0b.jar', 'con:evil.jar']) assert.equal(safeName(bad), null, JSON.stringify(bad));
});

test('client-only mods stay off the server, and resource packs get their own folder', () => {
  assert.equal(folderFor({ classId: 6 }, { fileName: 'a.jar', gameVersions: ['1.20.1', 'Client'] }), null);
  assert.equal(folderFor({ classId: 6 }, { fileName: 'a.jar', gameVersions: ['1.20.1', 'Client', 'Server'] }), 'mods');
  assert.equal(folderFor({ classId: 6 }, { fileName: 'a.jar', gameVersions: ['1.20.1'] }), 'mods');
  assert.equal(folderFor({ classId: 12 }, { fileName: 'pack.zip', gameVersions: [] }), 'resourcepacks');
  assert.equal(folderFor({ classId: 6552 }, { fileName: 'shader.zip', gameVersions: [] }), null);
});

test('a mod whose author blocks downloads is listed by name with a link, not lost', () => {
  const entries = [{ projectID: 1, fileID: 11, required: true }, { projectID: 2, fileID: 22, required: true }];
  const files = [
    { id: 11, modId: 1, fileName: 'free.jar', downloadUrl: CDN, hashes: [{ algo: 2, value: 'md5' }, { algo: 1, value: 'abc' }] },
    { id: 22, modId: 2, fileName: 'blocked.jar', downloadUrl: null },
  ];
  const mods = [{ id: 1, name: 'Free Mod', classId: 6, links: {} }, { id: 2, name: 'Blocked Mod', classId: 6, links: { websiteUrl: 'https://www.curseforge.com/minecraft/mc-mods/blocked' } }];
  const { download, blocked } = planFiles(entries, files, mods);
  assert.deepEqual(download.map((d) => [d.dest, d.sha1]), [['mods/free.jar', 'abc']]);
  assert.deepEqual(blocked, [{ name: 'Blocked Mod', file: 'blocked.jar', url: 'https://www.curseforge.com/minecraft/mc-mods/blocked' }]);
});

test('a download from an unexpected host counts as blocked, not fetched', () => {
  const { download, blocked } = planFiles(
    [{ projectID: 1, fileID: 11, required: true }],
    [{ id: 11, fileName: 'a.jar', downloadUrl: 'https://evil.example/a.jar' }],
    [{ id: 1, name: 'Sneaky', classId: 6 }],
  );
  assert.equal(download.length, 0);
  assert.equal(blocked[0].name, 'Sneaky');
});

test('a file CurseForge no longer has is listed too, and optional files are left out', () => {
  const { download, blocked } = planFiles(
    [{ projectID: 1, fileID: 11, required: true }, { projectID: 2, fileID: 22, required: false }],
    [],
    [{ id: 1, name: 'Gone Mod', classId: 6 }],
  );
  assert.equal(download.length, 0);
  assert.deepEqual(blocked.map((b) => b.name), ['Gone Mod']);
});

test('a hostile file name in the API can\'t write outside the mods folder', () => {
  const { download } = planFiles([{ projectID: 1, fileID: 11 }], [{ id: 11, fileName: '../../../evil.jar', downloadUrl: CDN }], [{ id: 1, name: 'X', classId: 6 }]);
  assert.equal(download[0].dest, 'mods/evil.jar');
});

test('a server pack keeps its mods and settings, and Tree Host keeps its own loader and start command', () => {
  for (const skip of ['libraries', 'start.sh', 'run.bat', 'forge-installer.jar', 'minecraft_server.1.20.1.jar', 'eula.txt', 'user_jvm_args.txt', 'evil.exe', 'START.CMD']) assert.equal(PACK_SKIP.test(skip), true, skip);
  for (const keep of ['mods', 'config', 'defaultconfigs', 'kubejs', 'server.properties', 'world']) assert.equal(PACK_SKIP.test(keep), false, keep);
});

test('a pack\'s overrides bring its mods and configs, but can\'t replace the installed loader', async (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'th-cf-overrides-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const server = path.join(tmp, 'server');
  write(path.join(server, 'server.jar'), 'official loader');
  write(path.join(server, ARGS_FILE), 'official args');
  write(path.join(server, 'eula.txt'), 'eula=true');

  const pack = path.join(tmp, 'pack');
  write(path.join(pack, 'manifest.json'), '{}');
  write(path.join(pack, 'overrides', 'server.jar'), 'pack jar');
  write(path.join(pack, 'overrides', ARGS_FILE), 'pack args');
  write(path.join(pack, 'overrides', 'eula.txt'), 'eula=false');
  write(path.join(pack, 'overrides', 'start.sh'), 'java -jar other.jar');
  write(path.join(pack, 'overrides', 'mods', 'from-pack.jar'), 'a mod');
  write(path.join(pack, 'overrides', 'config', 'pack.toml'), 'a=1');
  const zip = path.join(tmp, 'pack.zip');
  await zipFolder(pack, zip);

  await installPack(fakeServer(server), { title: 'Test', versionNumber: '1', tmp: zip, manifest: { files: [], overrides: 'overrides' } }, path.join(tmp, 'cache'));

  assert.equal(fs.readFileSync(path.join(server, 'server.jar'), 'utf8'), 'official loader');
  assert.equal(fs.readFileSync(path.join(server, ARGS_FILE), 'utf8'), 'official args');
  assert.equal(fs.readFileSync(path.join(server, 'eula.txt'), 'utf8'), 'eula=true');
  assert.equal(fs.existsSync(path.join(server, 'start.sh')), false);
  assert.equal(fs.readFileSync(path.join(server, 'mods', 'from-pack.jar'), 'utf8'), 'a mod');
  assert.equal(fs.readFileSync(path.join(server, 'config', 'pack.toml'), 'utf8'), 'a=1');
});

test('an infected jar in a pack\'s files stops the install before anything is copied', async (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'th-cf-infected-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  // Only the text the scanner looks for, in an otherwise empty jar.
  const jarFiles = path.join(tmp, 'jar');
  write(path.join(jarFiles, 'note.txt'), 'skyrage.de');
  const from = path.join(tmp, 'overrides');
  write(path.join(from, 'config', 'pack.toml'), 'a=1');
  fs.mkdirSync(path.join(from, 'mods'));
  await zipFolder(jarFiles, path.join(from, 'mods', 'bad.jar'));
  const server = path.join(tmp, 'server');
  fs.mkdirSync(server);

  await assert.rejects(copyPackFiles(fakeServer(server), from, server), /known Minecraft malware/);
  assert.deepEqual(fs.readdirSync(server), []);
});

test('finds a server pack\'s files at the top of the zip or inside one folder', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'th-cf-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const top = path.join(dir, 'top');
  fs.mkdirSync(path.join(top, 'mods'), { recursive: true });
  assert.equal(await serverPackRoot(top), top);
  const wrapped = path.join(dir, 'wrapped');
  fs.mkdirSync(path.join(wrapped, 'Pack 1.0', 'config'), { recursive: true });
  fs.mkdirSync(path.join(wrapped, '__MACOSX'));
  assert.equal(await serverPackRoot(wrapped), path.join(wrapped, 'Pack 1.0'));
  const empty = path.join(dir, 'empty');
  fs.mkdirSync(path.join(empty, 'nothing'), { recursive: true });
  assert.equal(await serverPackRoot(empty), null);
});

test('CurseForge is only offered with an API key', () => {
  const saved = process.env.CURSEFORGE_API_KEY;
  delete process.env.CURSEFORGE_API_KEY;
  assert.equal(available(), false);
  process.env.CURSEFORGE_API_KEY = 'x';
  assert.equal(available(), true);
  if (saved === undefined) delete process.env.CURSEFORGE_API_KEY;
  else process.env.CURSEFORGE_API_KEY = saved;
});
