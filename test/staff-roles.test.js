'use strict';
// Staff roles across the three places they have to agree: the role definitions, the badge the
// dashboard draws, and the Discord role the bot hands out.
//
// They drift silently when they drift. A role with no badge renders a grey chip, a role with no
// label renders its raw id in the middle of a sentence ("developer-trial"), and a role the bot does
// not know about simply never reaches anyone's Discord with no error anywhere.
//
// Run: node --test test/staff-roles.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const { DEFAULT_ROLES, CUSTOMER_ROLES } = require('../src/rbac');
const { rolesFor, STAFF_DISCORD_ROLE } = require('../src/discord-link');
const { MANAGED } = require('../discord-bot/src/rolesync');
const botConfig = require('../discord-bot/src/config');

const team = fs.readFileSync(path.join(__dirname, '..', 'public', 'team.js'), 'utf8');
const style = fs.readFileSync(path.join(__dirname, '..', 'public', 'style.css'), 'utf8');
const site = fs.readFileSync(path.join(__dirname, '..', 'public', 'site.css'), 'utf8');

const staffRoles = DEFAULT_ROLES.filter((r) => !CUSTOMER_ROLES.includes(r.id));
/** The id -> value pairs of a map literal in team.js, without running the file. */
function mapIn(source, name) {
  const at = source.indexOf(`const ${name} = {`);
  assert.notEqual(at, -1, `${name} is not in team.js any more`);
  const body = source.slice(at, source.indexOf('};', at));
  const out = {};
  for (const m of body.matchAll(/(?:'([a-z-]+)'|([a-z-]+))\s*:\s*'([^']*)'/g)) out[m[1] || m[2]] = m[3];
  return out;
}

test('there are staff roles to check, and the five new ones are among them', () => {
  const ids = staffRoles.map((r) => r.id);
  for (const id of ['lead-developer', 'developer-trial', 'marketing', 'community', 'assistant']) {
    assert.ok(ids.includes(id), `${id} is not a staff role`);
  }
});

test('every role has a label, so none of them renders its raw id', () => {
  const labels = mapIn(team, 'ROLE_LABEL');
  for (const r of DEFAULT_ROLES) {
    assert.ok(labels[r.id], `${r.id} has no label in ROLE_LABEL`);
    assert.equal(labels[r.id], r.label, `${r.id} is labelled "${labels[r.id]}" on the client and "${r.label}" on the server`);
  }
});

test('every staff role has its own badge colour, and no two share one', () => {
  const badges = mapIn(team, 'ROLE_BADGE');
  const seen = new Map();
  for (const r of staffRoles) {
    const cls = badges[r.id];
    assert.ok(cls, `${r.id} has no badge class`);
    assert.ok(!seen.has(cls), `${r.id} and ${seen.get(cls)} share the badge "${cls}", so they look the same in People`);
    seen.set(cls, r.id);
  }
});

test('every badge class is actually defined, in both stylesheets', () => {
  const badges = mapIn(team, 'ROLE_BADGE');
  for (const r of DEFAULT_ROLES) {
    const cls = badges[r.id];
    if (!cls || !cls.startsWith('role-')) continue;
    assert.ok(style.includes(`.${cls} `), `.${cls} is missing from style.css, so the badge would be grey`);
    assert.ok(site.includes(`.${cls} `), `.${cls} is missing from site.css`);
  }
});

// ---------- the bot ----------

test('every staff role either earns a Discord role or is deliberately left out', () => {
  // Assistant is an integration with an API token, not somebody who joins a Discord server.
  const noDiscord = ['assistant'];
  for (const r of staffRoles) {
    const mapped = STAFF_DISCORD_ROLE[r.id];
    if (noDiscord.includes(r.id)) {
      assert.equal(mapped, undefined, `${r.id} is not meant to have a Discord role`);
      continue;
    }
    assert.ok(mapped, `${r.id} has no Discord role, so hiring one would do nothing in the Discord`);
  }
});

test('every Discord role the site asks for exists in the bot config', () => {
  const keys = botConfig.ROLES.map((r) => r.key);
  for (const key of new Set(Object.values(STAFF_DISCORD_ROLE))) {
    assert.ok(keys.includes(key), `the site asks for the Discord role "${key}", which the bot does not create`);
  }
});

test('every Discord role the site asks for is one the bot is allowed to manage', () => {
  for (const key of new Set(Object.values(STAFF_DISCORD_ROLE))) {
    assert.ok(MANAGED.includes(key), `"${key}" is not in MANAGED, so the bot would quietly drop it`);
  }
});

test('the staff Discord roles get the staff side of the server', () => {
  for (const key of ['leadDeveloper', 'developer', 'security', 'marketing']) {
    assert.ok(botConfig.STAFF.includes(key), `${key} should see the staff channels`);
  }
});

test('a developer on trial has their own Discord role, so their access can differ', () => {
  // Not about labelling: which staff channels a trial can see has to be a decision somebody makes,
  // and it cannot be if they wear the same role as a full Developer.
  assert.notEqual(STAFF_DISCORD_ROLE['developer-trial'], STAFF_DISCORD_ROLE.developer);
  const trial = botConfig.ROLES.find((r) => r.key === STAFF_DISCORD_ROLE['developer-trial']);
  assert.ok(trial, 'the role the site asks for has to exist in the bot config');
  assert.deepEqual(trial.permissions, [], 'a trial starts with no Discord powers of its own');
  assert.ok(botConfig.STAFF.includes(trial.key), 'but does see the staff side of the server');
});

test('in game a trial developer is just a developer', () => {
  // staff.txt carries the role LABEL, and the plugin groups anything containing "developer" into
  // the dev badge. Players have no business knowing somebody's employment status.
  const label = DEFAULT_ROLES.find((r) => r.id === 'developer-trial').label;
  assert.match(label.toLowerCase(), /developer/, 'the plugin groups on this word, so the label has to contain it');
});

test('rolesFor gives a staff member their role, and a suspended one nothing at all', () => {
  const usable = () => true;
  assert.deepEqual(rolesFor({ role: 'lead-developer' }, [], usable), ['leadDeveloper']);
  assert.deepEqual(rolesFor({ role: 'marketing' }, [], usable), ['marketing']);
  assert.deepEqual(rolesFor({ role: 'assistant' }, [], usable), []);
  assert.deepEqual(rolesFor({ role: 'customer' }, [], usable), []);
  // A suspension takes every Discord role away, staff included.
  assert.deepEqual(rolesFor({ role: 'admin', restriction: { type: 'suspended' } }, [], usable), []);
});

test('staff who also pay keep their customer role', () => {
  const usable = () => true;
  const paid = [{ planId: 'oak', free: false, oneTime: false }];
  assert.deepEqual(rolesFor({ role: 'developer' }, paid, usable).sort(), ['customer', 'developer']);
});

test('a creator role is still a creator role, not swallowed by the staff map', () => {
  const usable = () => true;
  // All four creator types collapse to the one Creator role, and none of them picks up a staff one.
  for (const role of ['youtuber', 'streamer', 'tiktoker', 'creator']) {
    assert.deepEqual(rolesFor({ role }, [], usable), ['creator'], role);
  }
});

test('the per-platform creator roles are no longer created, but can still be taken away', () => {
  const keys = botConfig.ROLES.map((r) => r.key);
  for (const gone of ['youtuber', 'streamer', 'tiktoker']) {
    assert.ok(!keys.includes(gone), `${gone} should not be created any more`);
    // Still managed, so the bot can strip it off whoever still has one. Dropping it from both lists
    // would leave those people wearing a role nothing looks after.
    assert.ok(MANAGED.includes(gone), `${gone} must stay managed so it can be removed`);
  }
  assert.ok(keys.includes('creator'), 'the one that replaces them has to exist');
});
