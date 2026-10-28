'use strict';
// FileZilla downloads (src/downloads.js): which installer is offered for each computer. Run: node --test test/downloads.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { pickInstallers, listInstallers, compareVersions } = require('../src/downloads');

test('versions compare as numbers', () => {
  assert.equal(compareVersions('3.69.1', '3.70.0'), -1);
  assert.equal(compareVersions('3.70.0', '3.9.9'), 1);
  assert.equal(compareVersions('3.70', '3.70.0'), 0);
});

test('the newest installer for each computer; anything else in the folder is ignored', () => {
  const got = pickInstallers([
    'FileZilla_3.69.1_win64-setup.exe', 'FileZilla_3.70.0_win64-setup.exe', 'FileZilla_3.70.0_win64-setup_bundled.exe',
    'FileZilla_3.70.0_macos-arm64.app.tar.bz2', 'FileZilla_3.70.0_x86_64-linux-gnu.tar.xz', 'notes.txt', '../etc/passwd',
  ]);
  assert.deepEqual(got, {
    windows: { file: 'FileZilla_3.70.0_win64-setup.exe', version: '3.70.0' },
    'mac-arm': { file: 'FileZilla_3.70.0_macos-arm64.app.tar.bz2', version: '3.70.0' },
    linux: { file: 'FileZilla_3.70.0_x86_64-linux-gnu.tar.xz', version: '3.70.0' },
  });
});

test('the listing has size and SHA-256 (so people can check the file), and a missing folder is just empty', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'th-fz-'));
  fs.writeFileSync(path.join(dir, 'FileZilla_3.70.0_win64-setup.exe'), 'pretend installer');
  fs.mkdirSync(path.join(dir, 'FileZilla_3.70.0_x86_64-linux-gnu.tar.xz')); // a folder with an installer's name: skipped
  const list = await listInstallers(dir);
  assert.equal(list.length, 1);
  assert.deepEqual(list[0], {
    id: 'windows', label: 'Windows', file: 'FileZilla_3.70.0_win64-setup.exe', version: '3.70.0', size: 17,
    sha256: crypto.createHash('sha256').update('pretend installer').digest('hex'),
  });
  assert.deepEqual(await listInstallers(path.join(dir, 'nope')), []);
});
