'use strict';
// NeoForge: which Minecraft version each NeoForge version is for, and starting from an args file instead of a jar.
const test = require('node:test');
const assert = require('node:assert/strict');
const { getProvider, describe: types, neoForgeMinecraft, neoForgeStartArgs, parseForgeVersion, forgeStartArgs } = require('../src/providers');

test('NeoForge versions map to their Minecraft version', () => {
  const cases = {
    '20.2.93': '1.20.2',
    '20.4.253': '1.20.4',
    '21.0.167': '1.21',
    '21.1.265': '1.21.1',
    '21.2.1-beta': '1.21.2',
    '21.10.64': '1.21.10',
    '21.11.48': '1.21.11',
    '26.1.0.19-beta': '26.1',
    '26.1.2.126': '26.1.2',
    '26.2.0.93': '26.2',
    '26.3.0.101': '26.3',
  };
  for (const [neoforge, minecraft] of Object.entries(cases)) assert.equal(neoForgeMinecraft(neoforge), minecraft, neoforge);
});

test('alphas, snapshots and April Fools builds are not offered', () => {
  for (const v of ['26.1.0.0-alpha.1+snapshot-1', '26.1.0.0-alpha.15+pre-3', '0.25w14craftmine.5-beta', 'nonsense', '', '21.1.1.1', '26.1.2']) {
    assert.equal(neoForgeMinecraft(v), null, v);
  }
});

test('a container always uses the Linux args file, and Windows only when running directly on Windows', () => {
  assert.deepEqual(neoForgeStartArgs({ build: '21.1.265', windows: false }), ['@libraries/net/neoforged/neoforge/21.1.265/unix_args.txt']);
  assert.deepEqual(neoForgeStartArgs({ build: '21.1.265', windows: true }), ['@libraries/net/neoforged/neoforge/21.1.265/win_args.txt']);
});

test('NeoForge is offered as a mod server with loader builds', () => {
  const t = types().find((x) => x.id === 'neoforge');
  assert.equal(t.kind, 'server');
  assert.equal(t.family, 'neoforge');
  assert.equal(t.hasBuilds, true);
  assert.equal(typeof getProvider('neoforge').startArgs, 'function');
});

test('every other server type keeps starting from server.jar', () => {
  for (const { id } of types()) if (!['neoforge', 'forge'].includes(id)) assert.equal(getProvider(id).startArgs, undefined, id);
});

test('Forge versions are offered from Minecraft 1.12.2, without previews', () => {
  assert.deepEqual(parseForgeVersion('1.20.1-47.4.28'), { minecraft: '1.20.1', build: '47.4.28' });
  assert.deepEqual(parseForgeVersion('1.12.2-14.23.5.2864'), { minecraft: '1.12.2', build: '14.23.5.2864' });
  assert.deepEqual(parseForgeVersion('1.21-51.0.33'), { minecraft: '1.21', build: '51.0.33' });
  assert.deepEqual(parseForgeVersion('26.3-66.1.2'), { minecraft: '26.3', build: '66.1.2' });
  for (const v of ['1.12.1-14.22.1.2485', '1.7.10-10.13.4.1614-1.7.10', '1.7.10_pre4-10.12.2.1146-prerelease', '1.5.2-7.8.0.684', 'nonsense']) {
    assert.equal(parseForgeVersion(v), null, v);
  }
});

test('Forge starts from an args file on 1.17 and newer, and from server.jar before that', () => {
  assert.deepEqual(forgeStartArgs({ version: '1.20.1', build: '47.4.28', windows: false }), ['@libraries/net/minecraftforge/forge/1.20.1-47.4.28/unix_args.txt']);
  assert.deepEqual(forgeStartArgs({ version: '1.20.1', build: '47.4.28', windows: true }), ['@libraries/net/minecraftforge/forge/1.20.1-47.4.28/win_args.txt']);
  assert.deepEqual(forgeStartArgs({ version: '1.17.1', build: '37.1.1', windows: false }), ['@libraries/net/minecraftforge/forge/1.17.1-37.1.1/unix_args.txt']);
  assert.deepEqual(forgeStartArgs({ version: '1.16.5', build: '36.2.34', windows: false }), ['-jar', 'server.jar']);
  assert.deepEqual(forgeStartArgs({ version: '1.12.2', build: '14.23.5.2864', windows: true }), ['-jar', 'server.jar']);
});
