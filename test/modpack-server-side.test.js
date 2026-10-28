'use strict';
// Modpacks: client-only mods stay off the server, and when one does crash it the doctor says so plainly.
const test = require('node:test');
const assert = require('node:assert/strict');
const { withoutClientOnlyMods } = require('../src/modrinth');
const { diagnose } = require('../src/doctor');

const file = (name, sha1) => ({ path: `mods/${name}.jar`, hashes: { sha1 } });
const modrinth = (route) => {
  if (route === '/version_files') return { a: { project_id: 'server' }, b: { project_id: 'client' }, c: { project_id: 'both' } };
  return [
    { id: 'server', title: 'Server Mod', server_side: 'required' },
    { id: 'client', title: 'Status Bars', server_side: 'unsupported' },
    { id: 'both', title: 'Either Mod', server_side: 'optional' },
  ];
};

test('leaves out only the mods Modrinth says don\'t run on servers', async () => {
  const files = [file('server', 'a'), file('client', 'b'), file('both', 'c')];
  const { keep, skipped } = await withoutClientOnlyMods(files, async (route) => modrinth(route));
  assert.deepEqual(keep.map((f) => f.path), ['mods/server.jar', 'mods/both.jar']);
  assert.deepEqual(skipped, ['Status Bars']);
});

test('a mod Modrinth doesn\'t know is kept', async () => {
  const files = [file('server', 'a'), file('unknown', 'zzz')];
  const { keep, skipped } = await withoutClientOnlyMods(files, async (route) => modrinth(route));
  assert.equal(keep.length, 2);
  assert.deepEqual(skipped, []);
});

test('files outside the mods folder are never looked up or removed', async () => {
  const config = { path: 'config/settings.toml', hashes: { sha1: 'b' } };
  const pack = { path: 'resourcepacks/art.zip', hashes: { sha1: 'b' } };
  const { keep } = await withoutClientOnlyMods([config, pack], async () => assert.fail('nothing to look up'));
  assert.equal(keep.length, 2);
});

test('if Modrinth can\'t answer, every file is kept', async () => {
  const files = [file('server', 'a'), file('client', 'b')];
  const { keep, skipped } = await withoutClientOnlyMods(files, async () => { throw new Error('Modrinth is down'); });
  assert.equal(keep.length, 2);
  assert.deepEqual(skipped, []);
});

test('the doctor names a client-only mod that crashed the server', () => {
  const lines = [
    'Caused by 0: java.lang.RuntimeException: Attempted to load class net/minecraft/client/gui/screens/Screen for invalid dist DEDICATED_SERVER',
    '	Failure message: Status Effect Bars (statuseffectbars) has failed to load correctly',
  ];
  const f = diagnose(lines).find((x) => x.id === 'client-only-mod');
  assert.match(f.title, /Status Effect Bars only works on players' computers/);
  assert.match(f.fix, /Disable Status Effect Bars in the Mods tab/);
});

test('a mod reaching for a game-screen class counts as client-only, not as a missing dependency', () => {
  const found = diagnose([
    'Caused by 0: java.lang.NoClassDefFoundError: net/minecraft/client/renderer/texture/atlas/SpriteSource',
    '	Failure message: CIT Resewn (citresewn) has failed to load correctly',
  ]);
  assert.match(found.find((x) => x.id === 'client-only-mod').title, /CIT Resewn only works on players' computers/);
  assert.equal(found.some((x) => x.id === 'class-missing'), false);
});

test('a truly missing class is still reported as missing', () => {
  const found = diagnose(['java.lang.NoClassDefFoundError: com/example/SomeLibrary']);
  assert.equal(found.some((x) => x.id === 'class-missing'), true);
  assert.equal(found.some((x) => x.id === 'client-only-mod'), false);
});

test('the doctor still explains it when no mod is named', () => {
  const f = diagnose(['Attempted to load class net/minecraft/client/KeyboardHandler for invalid dist DEDICATED_SERVER']).find((x) => x.id === 'client-only-mod');
  assert.match(f.title, /A mod only works on players' computers/);
  assert.equal(f.warning, undefined); // only shown after a crash: healthy servers log this line too
});
