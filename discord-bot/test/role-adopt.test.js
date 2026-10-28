'use strict';
// Setup finds each role by name. A server whose role is called "Developer" when the config calls it
// "⚙️ Developer" is not a near miss that gets sorted out later: setup creates a SECOND role, and the
// first keeps its members while nothing looks after them. Nobody notices until somebody asks why
// there are two Developer roles and half the team is in the wrong one.
//
// `aliases` is the fix - every name a role has gone by. These checks are about the Tree Host server
// as it actually is today, so the next person to rename a role in config has something that fails
// when they forget.
//
// Run: node --test test/role-adopt.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const cfg = require('../src/config');

// The roles on the Tree Host Discord, read off the server. "Tree Host" is the bot's own managed
// role and is never adoptable.
const ON_SERVER = ['Founder', 'Admin', 'LEAD DEV', 'Developer', 'Moderator', 'Support Team', 'Bots', '🎥 Creator', 'Supporter 💚', 'Customer', 'Member'];

/** What setup would match this config role to, the same way setup.js does it. */
function match(r, serverNames = ON_SERVER) {
  const named = (n) => (serverNames.includes(n) ? n : null);
  return named(r.name) || (r.aliases || []).map(named).find(Boolean) || null;
}

const byKey = (k) => cfg.ROLES.find((r) => r.key === k);

test('the roles already on the server are recognised, not duplicated', () => {
  for (const [key, existing] of [
    ['leadDeveloper', 'LEAD DEV'],
    ['developer', 'Developer'],
    ['support', 'Support Team'],
    ['creator', '🎥 Creator'],
    ['founder', 'Founder'],
    ['moderator', 'Moderator'],
    ['member', 'Member'],
  ]) {
    assert.equal(match(byKey(key)), existing, `${key} would be created again instead of adopting "${existing}"`);
  }
});

test('the two with members in them are the ones this is really protecting', () => {
  // LEAD DEV has 1 person in it and Developer has 3. A duplicate leaves them in a role the bot
  // does not know about, so they keep access nothing is managing.
  assert.equal(match(byKey('leadDeveloper')), 'LEAD DEV');
  assert.equal(match(byKey('developer')), 'Developer');
});

test('Security and Marketing really are new, and will be created', () => {
  assert.equal(match(byKey('security')), null);
  assert.equal(match(byKey('marketing')), null);
});

test('an alias never points at a role that belongs to a different key', () => {
  const claimed = new Map();
  for (const r of cfg.ROLES) {
    for (const name of [r.name, ...(r.aliases || [])]) {
      // Only a clash between DIFFERENT roles matters. One role listing both "LEAD DEV" and
      // "Lead Dev" is fine and deliberate: setup compares names exactly, so the casing it finds on
      // the server is the casing it has to be told about.
      const key = name.toLowerCase();
      const owner = claimed.get(key);
      assert.ok(owner === undefined || owner === r.key, `"${name}" is claimed by both ${owner} and ${r.key}, so which role it adopts is luck`);
      claimed.set(key, r.key);
    }
  }
});

test('every role has a key and a name, and no two share either', () => {
  const keys = new Set();
  const names = new Set();
  for (const r of cfg.ROLES) {
    assert.ok(r.key, 'a role with no key cannot be looked up');
    assert.ok(r.name, `${r.key} has no name`);
    assert.ok(!keys.has(r.key), `two roles use the key ${r.key}`);
    assert.ok(!names.has(r.name), `two roles are called ${r.name}`);
    keys.add(r.key);
    names.add(r.name);
  }
});

test('a role is adopted by its own name before any alias', () => {
  // If both are on a server, the real name wins - an alias is a fallback, not a preference.
  const r = byKey('developer');
  assert.equal(match(r, ['Developer', '⚙️ Developer']), '⚙️ Developer');
});

test('the bot’s own role is not adoptable by anything', () => {
  // "Tree Host" is managed by Discord. setup.js filters on !x.managed; nothing here should want it.
  for (const r of cfg.ROLES) {
    const names = [r.name, ...(r.aliases || [])].map((n) => n.toLowerCase());
    assert.ok(!names.includes('tree host'), `${r.key} would try to adopt the bot's own role`);
  }
});

test('the per-platform creator roles are gone from the list, as intended', () => {
  const keys = cfg.ROLES.map((r) => r.key);
  for (const gone of ['youtuber', 'streamer', 'tiktoker']) assert.ok(!keys.includes(gone));
  // ...and no surviving role quietly claims their names as an alias, which would re-adopt them.
  for (const r of cfg.ROLES) {
    for (const a of r.aliases || []) {
      assert.ok(!/youtuber|streamer|tiktoker/i.test(a), `${r.key} would adopt the retired ${a} role`);
    }
  }
});
