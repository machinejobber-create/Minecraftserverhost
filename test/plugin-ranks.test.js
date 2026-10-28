'use strict';
// The staff plugin is Java and has no test runner here, but the join between it and src/rbac.js
// is plain data and the thing most likely to go wrong: staff.txt sends the plugin a role LABEL
// ("mcName|Lead Developer"), the plugin resolves it through Role.fromString, and a label that
// stops matching does not error - the person just turns up in game with generic or wrong powers.
//
// The plugin is now a Gradle multi-module build; roles live in the core module's Role enum.
//
// Run: node --test test/plugin-ranks.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const { DEFAULT_ROLES, CUSTOMER_ROLES } = require('../src/rbac');
const ROOT = path.join(__dirname, '..', 'minecraft-plugin');
const ROLE_JAVA = fs.readFileSync(path.join(ROOT, 'treehost-staff-core', 'src', 'main', 'java',
  'online', 'treehost', 'staff', 'core', 'model', 'Role.java'), 'utf8');
const BRIDGE_JAVA = fs.readFileSync(path.join(ROOT, 'treehost-staff-bukkit', 'src', 'main', 'java',
  'online', 'treehost', 'staff', 'bukkit', 'BukkitReflectionBridge.java'), 'utf8');

/** Role enum constants: NAME("id", "Label", immune, defaultOp, bypassAllowed, "TAG", BadgeColor.X) */
function roles() {
  const out = [...ROLE_JAVA.matchAll(
    /(\w+)\("([^"]+)",\s*"([^"]+)",\s*(true|false),\s*(true|false),\s*(true|false),\s*"([^"]*)",\s*BadgeColor\.(\w+)\)/g
  )].map((m) => ({
    name: m[1], id: m[2], label: m[3],
    immune: m[4] === 'true', defaultOp: m[5] === 'true', bypass: m[6] === 'true',
    tag: m[7], color: m[8],
  }));
  assert.ok(out.length >= 8, `only found ${out.length} roles - has the enum moved?`);
  return out;
}

/**
 * The tokens Role.fromString accepts, parsed straight out of the Java so this test tracks the
 * real code: `if ("a".equals(norm) || "b".equals(norm)) return X;`
 */
function fromStringMap() {
  const body = ROLE_JAVA.slice(ROLE_JAVA.indexOf('public static Role fromString'));
  const map = new Map();
  const re = /if \((.+?)\) return (\w+);/g;
  for (const m of body.matchAll(re)) {
    for (const t of m[1].matchAll(/"([^"]+)"\.equals\(norm\)/g)) map.set(t[1], m[2]);
  }
  return map;
}

/** Same normalization the Java does before the lookup. */
const normalize = (raw) => raw.trim().toLowerCase()
  .replace(/-/g, '_').replace(/[()]/g, '').replace(/\s+/g, '_');

const byName = new Map(roles().map((r) => [r.name, r]));
const resolve = (label) => {
  const hit = fromStringMap().get(normalize(label));
  return hit ? byName.get(hit) : byName.get('MARKETING'); // Java's fallback
};

const staffRoles = DEFAULT_ROLES.filter((r) => !CUSTOMER_ROLES.includes(r.id));

/** site role id -> the plugin Role it must land on. */
const EXPECTED = {
  owner: 'OWNER',
  admin: 'ADMIN',
  'lead-developer': 'LEAD_DEVELOPER',
  developer: 'DEVELOPER',
  'developer-trial': 'DEVELOPER_TRIAL',
  sysadmin: 'SYSTEMS_ADMINISTRATOR',
  'sysadmin-trial': 'SYSTEMS_ADMINISTRATOR_TRIAL',
  security: 'SECURITY',
  staff: 'SUPPORT',
  marketing: 'MARKETING',
  community: 'MARKETING', // no dedicated role: falls back like the Java default
};

test('every staff role label in rbac.js resolves to the right plugin role', () => {
  const generic = ['assistant']; // not a person: an API-token integration, never has an mcName for staff.txt
  for (const r of staffRoles) {
    if (generic.includes(r.id)) continue;
    const got = resolve(r.label);
    assert.equal(got.name, EXPECTED[r.id],
      `"${r.label}" (${r.id}) resolves to ${got.name}, expected ${EXPECTED[r.id]}`);
  }
});

test('a trial looks exactly like the real thing in game', () => {
  const badge = (id) => {
    const r = byName.get(EXPECTED[id]);
    return `§${({ GOLD: '6', BLUE: 'b', GREEN: 'a', NONE: '7' })[r.color]}§lTH | ${r.tag} §r`;
  };
  // What somebody's contract says is not a thing to put over their head in front of players.
  assert.equal(badge('developer-trial'), badge('developer'));
  assert.equal(badge('sysadmin-trial'), badge('sysadmin'));
});

test('powered roles show a TH badge, and the badge format is the scoreboard one', () => {
  // formatLegacyBadge returns "" when there are no staff powers or no tag - that is what keeps
  // the badge on the real nametag instead of a floating duplicate.
  assert.match(ROLE_JAVA, /return "\\u00a7" \+ badgeColor\.getLegacyChar\(\) \+ "\\u00a7lTH \| "/);
  assert.match(ROLE_JAVA, /if \(!hasStaffPowers\(\) \|\| badgeTag\.isEmpty\(\)\) \{\s*return "";/);
  for (const r of roles()) {
    if (!r.tag) continue;
    assert.ok(r.tag.length <= 10, `${r.name} tag "${r.tag}" is too long for a nametag prefix`);
  }
});

test('nobody gets console-level powers the site did not intend', () => {
  for (const r of roles()) {
    // Being able to bypass moderation must never come without immunity - a bypassable
    // non-immune staffer could be muted while still bypassing their own mute.
    if (r.bypass) assert.ok(r.immune, `${r.name} can bypass but is not immune`);
    // Support helps customers: it must not be op-by-default.
    if (r.name === 'SUPPORT' || r.name === 'MARKETING') assert.equal(r.defaultOp, false, `${r.name} is defaultOp`);
  }
});

test('the scoreboard team name fits what Minecraft accepts', () => {
  // applyVisualsForPlayer builds "th_" + hex hash and truncates to 16 - the cap older servers enforce.
  const listener = fs.readFileSync(path.join(ROOT, 'treehost-staff-bukkit', 'src', 'main', 'java',
    'online', 'treehost', 'staff', 'bukkit', 'BukkitStaffListener.java'), 'utf8');
  assert.match(listener, /teamName\.length\(\) > 16/);
  assert.match(listener, /"th_" \+ Integer\.toHexString/);
  // And the badge itself rides the team prefix, not a second floating nametag.
  assert.match(BRIDGE_JAVA, /team\.setPrefix\(safePrefix\)/);
});
