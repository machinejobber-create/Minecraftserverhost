'use strict';
// Explicit discovery keeps HTTP/Minecraft probes out of the unit run and works without shell glob expansion.
const { readdirSync } = require('fs');
const { spawnSync } = require('child_process');
const path = require('path');
const root = path.resolve(__dirname, '..');
const files = readdirSync(path.join(root, 'test')).filter((file) => file.endsWith('.test.js')).sort();
if (!files.length) throw new Error('No unit test files found.');
const result = spawnSync(process.execPath, ['--test', ...files.map((file) => path.join(root, 'test', file))], {
  cwd: root, stdio: 'inherit', windowsHide: true,
});
if (result.error) console.error(result.error.message);
process.exitCode = result.status === null ? 1 : result.status;
