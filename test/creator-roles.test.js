'use strict';
// Every creator role counts as a creator everywhere: the creator wall and profile pop-up, creator invites, the
// in-game creator badge. The list comes from the role definitions (src/rbac.js), not a copy kept by hand.
// Run: node --test test/creator-roles.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const rbac = require('../src/rbac');

test('the creator roles: YouTuber, Streamer, TikToker and Creator', () => {
  assert.deepEqual([...rbac.CREATOR_ROLES].sort(), ['creator', 'streamer', 'tiktoker', 'youtuber']);
});

test('a role with creator perks is a creator role (so it gets the wall, the pop-up and the badge)', () => {
  const perks = Object.keys(rbac.CREATOR_PERKS);
  for (const r of rbac.DEFAULT_ROLES) {
    const hasPerks = (r.permissions || []).some((p) => perks.includes(p));
    if (hasPerks) assert.ok(rbac.CREATOR_ROLES.includes(r.id), `${r.id} has creator perks but isn't marked creator: true`);
  }
});

test('creator roles are customer roles, never staff', () => {
  for (const id of rbac.CREATOR_ROLES) {
    assert.ok(rbac.CUSTOMER_ROLES.includes(id), id);
    assert.equal(rbac.DEFAULT_ROLES.find((r) => r.id === id).level, 10, id);
  }
});

test('accounts use the same list (no second copy in auth.js)', () => {
  const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'src', 'auth.js'), 'utf8');
  assert.doesNotMatch(src, /CREATOR_ROLES\s*=\s*\[/);
  assert.match(src, /require\('\.\/rbac'\)/);
});
