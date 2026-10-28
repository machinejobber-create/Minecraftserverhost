'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const libraryPath = path.join(__dirname, '..', 'public', 'data', 'support-replies.json');
const library = JSON.parse(fs.readFileSync(libraryPath, 'utf8'));

test('support reply library has unique, complete entries across the support categories', () => {
  assert.equal(library.version, 2);
  assert.ok(Array.isArray(library.replies));
  assert.ok(library.replies.length >= 150);
  const ids = new Set();
  for (const reply of library.replies) {
    assert.ok(reply.id && typeof reply.id === 'string');
    assert.ok(!ids.has(reply.id), 'duplicate reply id: ' + reply.id);
    ids.add(reply.id);
    assert.ok(reply.category && typeof reply.category === 'string', reply.id);
    assert.ok(reply.title && typeof reply.title === 'string', reply.id);
    assert.ok(reply.message && typeof reply.message === 'string', reply.id);
  }
  assert.ok(new Set(library.replies.map((reply) => reply.category)).size >= 12);
});

test('Tree Host operational replies cover sleeping-server wake-up and the customer-facing wait message', () => {
  const reply = library.replies.find((item) => item.title === 'Waking up a sleeping server');
  assert.ok(reply, 'wake-up reply should be available');
  assert.match(reply.message, /around 30 seconds/i);
  assert.match(reply.message, /waking-up message/i);
});

test('personalization placeholders use only supported context keys', () => {
  const supported = new Set(['name', 'email', 'username', 'server', 'serverAddress', 'plan', 'creatorCode', 'ticket']);
  for (const reply of library.replies) {
    for (const [, key] of reply.message.matchAll(/\{([a-zA-Z][a-zA-Z0-9]*)\}/g)) {
      assert.ok(supported.has(key), reply.id + ' has unsupported placeholder {' + key + '}');
    }
  }
});
