'use strict';
// The staff plugin's version has to come out of the jar itself, because that version is what decides
// whether a running server is told an update is waiting for it.
// Run: node --test test/staff-plugin-version.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { ManagedPlugins } = require('../src/managed-plugins');

const make = () =>
  new ManagedPlugins({
    manager: { instances: new Map() },
    eligible: () => true,
    readMeta: () => ({}),
    log: () => {},
  }).load();

test('the version is read out of the real jar, not guessed from the repo', async () => {
  const mp = make();
  if (!mp.staffJar) return; // jar not built in this checkout: nothing to assert against
  const v = await mp.readStaffVersion();
  assert.match(v, /^\d+\.\d+\.\d+$/, `expected a version, got ${JSON.stringify(v)}`);
});

test('the jar and the source plugin.yml agree, so a build was not half-done', async () => {
  const mp = make();
  const yml = path.join(__dirname, '..', 'minecraft-plugin', 'src', 'plugin.yml');
  if (!mp.staffJar || !fs.existsSync(yml)) return;
  const fromSource = /^version:(.*)$/m.exec(fs.readFileSync(yml, 'utf8'));
  const v = await mp.readStaffVersion();
  assert.ok(fromSource, 'plugin.yml has no version line');
  assert.equal(
    v,
    fromSource[1].trim().replace(/^['"]|['"]$/g, ''),
    'the committed jar is from a different build than src/plugin.yml: run node minecraft-plugin/build.js',
  );
});

test('a jar we cannot read costs the version, not the boot', async () => {
  const mp = make();
  mp.staffFile = path.join(__dirname, 'does-not-exist-anywhere.jar');
  const v = await mp.readStaffVersion();
  assert.equal(v, '');
  assert.equal(mp.staffVersion, '');
});

test('no jar at all is handled', async () => {
  const mp = make();
  mp.staffFile = null;
  assert.equal(await mp.readStaffVersion(), '');
});

test('the version line is parsed the way plugin.yml actually writes it', () => {
  // The same expression the reader uses, checked against the shapes a plugin.yml can have.
  const read = (text) => {
    const m = /^version:(.*)$/m.exec(text);
    return m ? m[1].trim().replace(/^['"]|['"]$/g, '').slice(0, 32) : '';
  };
  assert.equal(read('name: X\nversion: 1.4.28\nmain: a.B'), '1.4.28');
  assert.equal(read("version: '1.4.28'"), '1.4.28');
  assert.equal(read('version: "1.4.28"'), '1.4.28');
  assert.equal(read('version:1.4.28'), '1.4.28');
  assert.equal(read('version: 1.4.28\r\nmain: a.B'), '1.4.28', 'CRLF files must not drag the newline in');
  // api-version must not be mistaken for the plugin's own version.
  assert.equal(read("api-version: '1.13'\nversion: 1.4.28"), '1.4.28');
  assert.equal(read('name: NoVersionHere'), '');
});
