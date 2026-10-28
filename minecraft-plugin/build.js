'use strict';
// Builds the multi-platform TreeHostStaff codebase via Gradle into minecraft-plugin/output/
// and copies the Universal JAR to minecraft-plugin/TreeHostStaff.jar.
// Usage: node minecraft-plugin/build.js
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const ROOT = __dirname;
const wrapper = process.platform === 'win32'
  ? path.join(ROOT, 'gradlew.bat')
  : path.join(ROOT, 'gradlew');

execFileSync(wrapper, ['packageAllPlugins', '--console=plain'], {
  cwd: ROOT,
  stdio: 'inherit',
  shell: process.platform === 'win32',
});

const universalOut = path.join(ROOT, 'output', 'TreeHostStaff.jar');
const bundledTarget = path.join(ROOT, 'TreeHostStaff.jar');
if (!fs.existsSync(universalOut)) {
  throw new Error(`Expected built artifact at ${universalOut}`);
}
fs.copyFileSync(universalOut, bundledTarget);
console.log(`Updated ${path.relative(process.cwd(), bundledTarget)} (${fs.statSync(bundledTarget).size} bytes)`);
