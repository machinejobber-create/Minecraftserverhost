'use strict';
// Account age from the birthday (src/auth.js): the "Under 18" tag, the day the limits lift, the sign-up age gate,
// and the birthday asked once on the dashboard. Run: node --test test/age.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const { Auth, ageInfo, exactAge } = require('../src/auth');

const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const yearsAgo = (n, dayShift = 0) => { const d = new Date(); d.setFullYear(d.getFullYear() - n); d.setDate(d.getDate() + dayShift); return d; };

test('exact age turns over on the birthday itself', () => {
  assert.equal(exactAge(ymd(yearsAgo(18)), new Date()), 18); // today is the 18th birthday
  assert.equal(exactAge(ymd(yearsAgo(18, 1)), new Date()), 17); // tomorrow
  assert.equal(exactAge(ymd(yearsAgo(18, -1)), new Date()), 18); // yesterday
});

test('the age group: from the birthday; from the year only when it settles it', () => {
  const minor = ageInfo({ birthDate: ymd(yearsAgo(16)) });
  assert.equal(minor.group, 'minor');
  assert.equal(new Date(minor.turns18At).getFullYear(), yearsAgo(16).getFullYear() + 18); // the day it lifts
  assert.deepEqual(ageInfo({ birthDate: ymd(yearsAgo(18)) }), { group: 'adult', turns18At: null }); // 18 today
  assert.equal(ageInfo({ birthDate: ymd(yearsAgo(18, 1)) }).group, 'minor'); // 18 tomorrow
  const y = new Date().getFullYear();
  assert.equal(ageInfo({ birthYear: y - 30 }).group, 'adult');
  assert.equal(ageInfo({ birthYear: y - 15 }).group, 'minor');
  assert.equal(ageInfo({ birthYear: y - 18 }).group, 'unknown'); // could be 17 or 18: ask for the birthday
  assert.equal(ageInfo({}).group, 'unknown');
});

test('sign-up: the birthday is checked (real dates, not in the future, 13 and older by the exact date)', () => {
  const a = new Auth();
  const d13 = yearsAgo(13);
  assert.deepEqual(a.checkBirth({ birthYear: d13.getFullYear(), birthMonth: d13.getMonth() + 1, birthDay: d13.getDate() }),
    { birthYear: d13.getFullYear(), birthDate: ymd(d13) }); // 13 today: allowed by the exact date
  const almost = yearsAgo(13, 1);
  assert.throws(() => a.checkBirth({ birthYear: almost.getFullYear(), birthMonth: almost.getMonth() + 1, birthDay: almost.getDate() }), (e) => e.code === 'TOO_YOUNG');
  assert.throws(() => a.checkBirth({ birthYear: 2000, birthMonth: 2, birthDay: 30 }), /doesn't exist/);
  assert.throws(() => a.checkBirth({ birthYear: 2000, birthMonth: 13, birthDay: 1 }), /doesn't exist/);
  // the year alone still works (older forms), with the cautious rule
  assert.equal(a.checkBirth({ birthYear: 1990 }).birthDate, null);
  assert.throws(() => a.checkBirth({ birthYear: new Date().getFullYear() - 13 }), (e) => e.code === 'TOO_YOUNG');
});

test('the birthday is added once from the dashboard; after that only staff change it', async () => {
  const a = new Auth();
  a.save = async () => {};
  a.users = [{ id: 'u1', username: 'kid', role: 'customer', birthYear: new Date().getFullYear() - 18 }];
  assert.equal(a.publicUser(a.users[0]).needsBirthday, true);
  assert.equal(a.publicUser(a.users[0]).ageGroup, 'unknown');
  await assert.rejects(() => a.setBirthday('u1', { birthYear: 2008 }), /day, month and year/);
  const d = yearsAgo(17);
  await a.setBirthday('u1', { birthYear: d.getFullYear(), birthMonth: d.getMonth() + 1, birthDay: d.getDate() });
  const pub = a.publicUser(a.users[0]);
  assert.equal(pub.ageGroup, 'minor');
  assert.equal(pub.needsBirthday, false);
  assert.equal(pub.birthDate, undefined); // never sent to the browser
  assert.ok(pub.turns18At > Date.now());
  await assert.rejects(() => a.setBirthday('u1', { birthYear: 1990, birthMonth: 1, birthDay: 1 }), (e) => e.status === 409);
});
