'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { readLinks, planSync, applySync } = require('../src/rolesync');

const ROLE_IDS = { customer: 'R-customer', foundingLifetime: 'R-founding', creator: 'R-creator' };
const roleId = (k) => ROLE_IDS[k];
const ID = '100000000000000001';
const OTHER = '100000000000000002';

/** A fake Discord server: members by ID, each with a set of role IDs. */
function server(members) {
  const fetched = [];
  const guild = { members: { fetch: async ({ user }) => {
    fetched.push(user);
    if (!members[user]) throw Object.assign(new Error('Unknown Member'), { code: 10007 });
    const roles = members[user];
    return { roles: {
      cache: { has: (r) => roles.has(r) },
      add: async (list) => list.forEach((r) => roles.add(r)),
      remove: async (list) => list.forEach((r) => roles.delete(r)),
    } };
  } } };
  return { guild, fetched };
}
const fetchJson = (body, status = 200) => async () => new Response(JSON.stringify(body), { status });

test('reads the site\'s list and sends the secret', async () => {
  let auth;
  const links = await readLinks({ siteUrl: 'https://site.test', secret: 's3cret', fetchImpl: async (url, init) => {
    auth = init.headers.Authorization;
    // 'member' is deliberately not in MANAGED: it is given out by the server itself, not by the
    // site. 'admin' used to stand in for this and no longer can - staff roles became managed.
    return new Response(JSON.stringify({ links: [{ discordId: ID, roles: ['customer', 'member'] }] }));
  } });
  assert.equal(auth, 'Bearer s3cret');
  assert.deepEqual(links, { [ID]: ['customer'] }); // only roles the bot looks after
});

test('a failed or odd list is never read as nobody being linked', async () => {
  for (const fetchImpl of [
    async () => { throw new Error('down'); },
    fetchJson({}, 401),
    fetchJson({}, 500),
    fetchJson({ links: 'none' }),
    fetchJson({ links: [{ discordId: 'not-an-id', roles: [] }] }),
    fetchJson({ links: [{ discordId: ID }] }),
    async () => new Response('<html>'),
  ]) assert.equal(await readLinks({ siteUrl: 'https://site.test', secret: 'x', fetchImpl }), null);
});

test('linking gives the role', async () => {
  const roles = new Set();
  const { guild } = server({ [ID]: roles });
  const tracked = await applySync({ guild, links: { [ID]: ['customer'] }, tracked: {}, roleId });
  assert.ok(roles.has('R-customer'));
  assert.deepEqual(tracked, { [ID]: ['customer'] });
});

test('a plan ending removes the role', async () => {
  const roles = new Set(['R-customer']);
  const { guild } = server({ [ID]: roles });
  const tracked = await applySync({ guild, links: { [ID]: [] }, tracked: { [ID]: ['customer'] }, roleId });
  assert.equal(roles.has('R-customer'), false);
  assert.deepEqual(tracked, {});
});

test('unlinking removes every Tree Host role', async () => {
  const roles = new Set(['R-customer', 'R-founding', 'R-member']);
  const { guild } = server({ [ID]: roles });
  const tracked = await applySync({ guild, links: {}, tracked: { [ID]: ['customer', 'foundingLifetime'] }, roleId });
  assert.deepEqual([...roles], ['R-member']);
  assert.deepEqual(tracked, {});
});

test('a role given by hand to someone who never linked is left alone', async () => {
  const roles = new Set(['R-customer']);
  const { guild, fetched } = server({ [ID]: roles });
  await applySync({ guild, links: {}, tracked: {}, roleId, full: true });
  assert.ok(roles.has('R-customer'));
  assert.deepEqual(fetched, []);
});

test('nothing changed means nobody is looked up, until a full check', async () => {
  const roles = new Set(['R-customer']);
  const { guild, fetched } = server({ [ID]: roles });
  const links = { [ID]: ['customer'] };
  await applySync({ guild, links, tracked: { [ID]: ['customer'] }, roleId });
  assert.deepEqual(fetched, []);
  roles.delete('R-customer'); // someone took it away, or they left and came back
  await applySync({ guild, links, tracked: { [ID]: ['customer'] }, roleId, full: true });
  assert.ok(roles.has('R-customer'));
});

test('someone not in the server gets their role when a full check finds them', async () => {
  const members = {};
  const { guild, fetched } = server(members);
  const away = new Map();
  const links = { [ID]: ['customer'] };
  let tracked = await applySync({ guild, links, tracked: {}, roleId, away });
  assert.deepEqual(tracked, {});
  assert.ok(away.has(ID));
  fetched.length = 0;
  tracked = await applySync({ guild, links, tracked, roleId, away }); // the next minute: no lookup
  assert.deepEqual(fetched, []);
  members[ID] = new Set();
  tracked = await applySync({ guild, links, tracked, roleId, away, full: true });
  assert.ok(members[ID].has('R-customer'));
  assert.deepEqual(tracked, { [ID]: ['customer'] });
  assert.equal(away.has(ID), false);
});

test('someone who left is dropped from the list when their link goes', async () => {
  const { guild } = server({});
  assert.deepEqual(await applySync({ guild, links: {}, tracked: { [ID]: ['customer'] }, roleId }), {});
});

test('a role not created yet is skipped, not an error', async () => {
  const roles = new Set();
  const { guild } = server({ [ID]: roles });
  const tracked = await applySync({ guild, links: { [ID]: ['customer', 'youtuber'] }, tracked: {}, roleId });
  assert.deepEqual([...roles], ['R-customer']);
  assert.deepEqual(tracked, { [ID]: ['customer'] });
});

test('a list that would strip most people stops the sync', async () => {
  const members = {};
  const tracked = {};
  for (let i = 0; i < 20; i++) {
    const id = `10000000000000${1000 + i}`;
    members[id] = new Set(['R-customer']);
    tracked[id] = ['customer'];
  }
  const { guild } = server(members);
  const logs = [];
  const after = await applySync({ guild, links: {}, tracked, roleId, log: (m) => logs.push(m) });
  assert.deepEqual(after, tracked);
  assert.ok(Object.values(members).every((r) => r.has('R-customer')));
  assert.match(logs[0], /may be wrong/);
});

test('a few people unlinking still goes through', async () => {
  const members = { [ID]: new Set(['R-customer']), [OTHER]: new Set(['R-customer']) };
  const { guild } = server(members);
  const after = await applySync({ guild, links: {}, tracked: { [ID]: ['customer'], [OTHER]: ['customer'] }, roleId });
  assert.deepEqual(after, {});
});

test('planSync only lists real differences', () => {
  assert.deepEqual(planSync({ [ID]: ['customer'] }, { [ID]: ['customer'] }), []);
  assert.deepEqual(planSync({ [ID]: ['customer'] }, {}), [{ id: ID, want: ['customer'], add: ['customer'], remove: [] }]);
});
