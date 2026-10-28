'use strict';
// ic('name') renders <use href="/icons.svg#name">. A name that is not in the sprite renders nothing
// at all - no error, no console warning, just a button that is missing its icon while every button
// around it has one. "View details" in the People row menu sat like that: ic('info'), and there has
// never been an info icon.
//
// Run: node --test test/icons.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const PUBLIC = path.join(__dirname, '..', 'public');
const sprite = fs.readFileSync(path.join(PUBLIC, 'icons.svg'), 'utf8');
const available = new Set([...sprite.matchAll(/id="([a-z0-9-]+)"/g)].map((m) => m[1]));

/** Every ic('…') in the front end, with the file and line it is on. */
function usages() {
  const out = [];
  for (const file of fs.readdirSync(PUBLIC).filter((f) => f.endsWith('.js'))) {
    const lines = fs.readFileSync(path.join(PUBLIC, file), 'utf8').split('\n');
    lines.forEach((line, i) => {
      for (const m of line.matchAll(/\bic\(\s*'([a-z0-9-]+)'/g)) out.push({ file, line: i + 1, name: m[1] });
    });
  }
  return out;
}

test('the sprite has icons in it at all', () => {
  assert.ok(available.size > 20, `only ${available.size} icons found - did the sprite move?`);
});

test('every icon the front end asks for exists in the sprite', () => {
  const missing = usages().filter((u) => !available.has(u.name));
  assert.deepEqual(
    missing.map((u) => `${u.file}:${u.line} ic('${u.name}')`),
    [],
    'these render as an empty space, which is why nobody notices',
  );
});

test('every icon name used is lowercase and plain, so the sprite can be searched for it', () => {
  for (const u of usages()) assert.match(u.name, /^[a-z][a-z0-9-]*$/, `${u.file}:${u.line}`);
});
