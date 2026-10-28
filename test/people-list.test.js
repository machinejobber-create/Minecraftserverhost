'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { queryPeople, peopleCsv } = require('../src/people');
const users = Array.from({ length: 10000 }, (_, i) => ({ id: `id-${i}`, username: `Player${String(i).padStart(5, '0')}`,
  email: `player${i}@example.test`, role: i % 10 === 0 ? 'staff' : 'customer', createdAt: i + 1,
  lastLogin: i, ...(i % 100 === 1 ? { restriction: { type: 'suspended' } } : i % 100 === 2 ? { restriction: { type: 'banned' } } : {}) }));
const data = { users, customerRoles: ['customer', 'creator'], creatorRoles: ['creator'],
  subscriptions: users.map(u => ({ userId: u.id, planName: 'Oak', status: 'active' })),
  instances: users.map(u => ({ isCustomer: true, cfg: { owner: u.id } })) };
const query = text => queryPeople(data, new URLSearchParams(text));

test('10k users: fixed 25-row pages, stable sort, totals and bounded page inputs', () => {
  const a = query(''), b = query('page=2');
  assert.equal(a.users.length, 25); assert.equal(a.pages, 400); assert.equal(a.pageSize, 25);
  assert.equal(a.total, 10000); assert.equal(a.summary.total, 10000);
  assert.equal(a.summary.suspended, 100); assert.equal(a.summary.banned, 100);
  assert.equal(a.summary.active, 9800);
  assert(!a.users.some(u => b.users.includes(u)));
  assert.equal(query('page=999999').page, 400);
  assert.equal(query('page=-1').page, 1); assert.equal(query('page=NaN').page, 1);
  assert.equal(query('page=Infinity').page, 400);
  assert.equal(query('q=does-not-exist&page=99').page, 1);
});
test('combined filters, case-insensitive email/ID/creator search and aggregate lookups', () => {
  const r = query('role=customer&status=suspended');
  assert(r.selected.every(u => u.role === 'customer' && u.restriction.type === 'suspended'));
  assert.equal(query('q=PLAYER42@EXAMPLE.TEST').users[0].id, 'id-42');
  assert.equal(query('q=ID-42').total, 111);
  assert.equal(query('q=Player00042').servers.get('id-42'), 1);
  assert.equal(query('q=Player00042').plans.get('id-42')[0].planName, 'Oak');
  assert.equal(query('group=staff').total, 1000);
  assert.equal(query('group=customers').total, 9000);
  const custom = queryPeople({ ...data, users: [{ ...users[0], creatorCode: 'SPARK', firebaseUid: 'fixture', emailVerified: false }] }, new URLSearchParams('q=spark&group=unverified'));
  assert.equal(custom.total, 1);
});
test('CSV exports all matches in sort order and neutralizes spreadsheet formulas', () => {
  const r = query('role=staff&sort=username&direction=asc&page=3');
  const csv = peopleCsv(r, role => role);
  assert.equal(csv.split('\r\n').length, 1001);
  assert(csv.includes('Player00000'));
  const risky = queryPeople({ ...data, users: [{ ...users[0], username: '=1+1', email: '"quoted"@test.example' }] }, new URLSearchParams());
  const output = peopleCsv(risky, role => role);
  assert(output.includes('"\'=1+1"'));
  assert(output.includes('""quoted""'));
});
