'use strict';
const test = require('node:test');
const assert = require('node:assert');

const mc = require('../src/mc-name');

// --- what counts as a name -------------------------------------------------

test('a Java username is letters, numbers and underscores', () => {
  for (const n of ['CodingJeff', 'Notch', 'a_b', 'A1_', 'x'.repeat(16)]) {
    assert.ok(mc.isJavaName(n), n);
    assert.equal(mc.editionOf(n), 'java');
  }
});

test('a Java username is 3 to 16 characters', () => {
  assert.ok(!mc.isJavaName('ab'));
  assert.ok(!mc.isJavaName('x'.repeat(17)));
});

test('a gamertag may contain spaces - the whole point of this module', () => {
  assert.ok(mc.isGamertag('Coding Jeff'));
  assert.ok(!mc.isJavaName('Coding Jeff'));
  assert.equal(mc.editionOf('Coding Jeff'), 'bedrock');
});

test('a gamertag cannot start or end with a space, or double them up', () => {
  for (const n of [' Coding', 'Coding ', 'Coding  Jeff', '   ']) {
    assert.ok(!mc.isGamertag(n), JSON.stringify(n));
  }
});

test('a gamertag has no punctuation', () => {
  assert.ok(!mc.isGamertag('Coding-Jeff'));
  assert.ok(!mc.isGamertag('Coding.Jeff'));
});

test('a Java name is also a valid gamertag, so Java is decided first', () => {
  // Gamertags without spaces are indistinguishable from Java names by shape alone. editionOf has
  // to pick one, and 'java' is the checkable claim - the lookup falls back to Bedrock when Mojang
  // says no, so nobody is stranded by this default.
  assert.ok(mc.isGamertag('CodingJeff'));
  assert.equal(mc.editionOf('CodingJeff'), 'java');
});

test('anything else is not a name at all', () => {
  for (const n of ['', null, undefined, 'ab', 'bad!name', 'x'.repeat(17)]) {
    assert.equal(mc.editionOf(n), null);
    assert.ok(!mc.isMcName(n));
  }
});

// --- the name a server actually sees ---------------------------------------

test('a gamertag becomes its Floodgate name: prefix, spaces as underscores', () => {
  assert.equal(mc.floodgateName('Coding Jeff'), '.Coding_Jeff');
  assert.equal(mc.floodgateName('A B C'), '.A_B_C');
});

test('the Floodgate name is cut to 16 characters, prefix included', () => {
  const n = mc.floodgateName('Jefferson Codes A Lot');
  assert.equal(n.length, 16);
  assert.ok(n.startsWith('.Jefferson_Codes'));
});

test('a Java name is passed to a server untouched', () => {
  assert.equal(mc.serverName('CodingJeff', 'java'), 'CodingJeff');
});

test('a Bedrock account is whitelisted under its Floodgate name, never its gamertag', () => {
  // `whitelist add Coding Jeff` would be read as two arguments and whitelist "Coding".
  const n = mc.serverName('Coding Jeff', 'bedrock');
  assert.equal(n, '.Coding_Jeff');
  assert.ok(!n.includes(' '), 'a name with a space in it cannot go into a server command');
});

test('an account with no edition recorded still works out from the name', () => {
  // Accounts that predate the edition being stored.
  assert.equal(mc.serverName('CodingJeff', undefined), 'CodingJeff');
  assert.equal(mc.serverName('Coding Jeff', undefined), '.Coding_Jeff');
});

test('a name that is not usable gives an empty string, never a half-built command', () => {
  for (const n of ['', 'ab', 'bad!name', '  ', null]) {
    assert.equal(mc.serverName(n, 'java'), '');
    assert.equal(mc.serverName(n, 'bedrock'), '');
  }
});

test('an edition of bedrock never lets a Java-shaped name through unprefixed', () => {
  // Somebody whose gamertag happens to have no spaces still joins with the prefix.
  assert.equal(mc.serverName('CodingJeff', 'bedrock'), '.CodingJeff');
});
