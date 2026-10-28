'use strict';
const test = require('node:test');
const assert = require('node:assert');

const sup = require('../src/account-support');

const DAY = 86400000;
const user = (over = {}) => ({ id: 'u1', username: 'jeff', email: 'j@example.com', emailVerified: true, createdAt: Date.now() - 400 * DAY, ...over });
const ids = (list) => list.map((s) => s.id);
const find = (list, id) => list.find((s) => s.id === id);

// --- Discord, which is the thing support looks for first ---------------------

test('a linked Discord account is reported with its name', () => {
  const i = sup.identity(user({ discordId: '123', discordName: 'codingjeff' }));
  assert.equal(i.discord.linked, true);
  assert.equal(i.discord.name, 'codingjeff');
  assert.equal(i.discord.id, '123');
});

test('an account with no Discord says so rather than leaving a blank', () => {
  const i = sup.identity(user());
  assert.equal(i.discord.linked, false);
  assert.equal(i.discord.name, '');
});

test('a linked Discord is a good signal, and names the account', () => {
  const s = find(sup.signals(user({ discordId: '1', discordName: 'codingjeff' })), 'discord');
  assert.equal(s.level, 'good');
  assert.match(s.detail, /codingjeff/);
});

// --- what the person can prove ----------------------------------------------

test('the proofs list is what support can ask them to confirm', () => {
  const i = sup.identity(user({ discordId: '1', mcName: 'CodingJeff', mfa: { on: true } }), { hasPaid: true });
  assert.deepEqual(i.proofs.sort(), ['discord', 'email', 'mcName', 'payment', 'twoFactor']);
});

test('an unverified email is not a proof, and is called out', () => {
  const u = user({ emailVerified: false, firebaseUid: 'fb1' });
  assert.ok(!sup.identity(u).proofs.includes('email'));
  assert.equal(find(sup.signals(u), 'email-unverified').level, 'warn');
});

// --- never inventing a reason to distrust somebody ---------------------------

test('a new account is information, not a concern', () => {
  const s = find(sup.signals(user({ createdAt: Date.now() - 3600000 })), 'age');
  assert.equal(s.level, 'info', 'a new account must never be scored as a warning');
  assert.equal(sup.standing(sup.signals(user({ createdAt: Date.now() }))).level, 'ok');
});

test('no two-factor is an offer of help, not a mark against them', () => {
  assert.equal(find(sup.signals(user()), 'no-2fa').level, 'info');
});

test('an ordinary account comes back with nothing standing out', () => {
  const st = sup.standing(sup.signals(user({ discordId: '1' })));
  assert.equal(st.level, 'ok');
});

// --- the signals that matter in a compromise ---------------------------------

test('an email changed this week is flagged, because that is how takeovers start', () => {
  const s = find(sup.signals(user(), { emailChangedAt: Date.now() - 2 * DAY }), 'email-changed');
  assert.equal(s.level, 'warn');
  assert.match(s.title, /2 days ago/);
});

test('an email changed long ago is not flagged', () => {
  assert.equal(find(sup.signals(user(), { emailChangedAt: Date.now() - 90 * DAY }), 'email-changed'), undefined);
});

test('sign-ins from many addresses are raised, but not called proof', () => {
  const sessions = ['1.1.1.1', '2.2.2.2', '3.3.3.3', '4.4.4.4'].map((ip) => ({ ip }));
  const s = find(sup.signals(user(), { sessions }), 'many-places');
  assert.equal(s.level, 'warn');
  assert.match(s.detail, /Could not be/, 'the detail has to leave room for the innocent reading');
});

test('the same address several times is not many places', () => {
  const sessions = [{ ip: '1.1.1.1' }, { ip: '1.1.1.1' }, { ip: '1.1.1.1' }, { ip: '1.1.1.1' }];
  assert.equal(find(sup.signals(user(), { sessions }), 'many-places'), undefined);
  assert.ok(find(sup.signals(user(), { sessions }), 'sessions'));
});

test('repeated failed sign-ins are raised both ways round', () => {
  const s = find(sup.signals(user(), { failedLogins: 9 }), 'failed-logins');
  assert.equal(s.level, 'warn');
  assert.match(s.detail, /locked out of their own account/, 'it has to allow that this is the owner');
});

// --- the SteamRep-ish one: who else uses this browser ------------------------

test('sharing a browser with a restricted account is surfaced', () => {
  const s = find(sup.signals(user(), { sharedWith: [{ username: 'bad_guy', restricted: true }] }), 'shared-restricted');
  assert.equal(s.level, 'warn');
  assert.match(s.detail, /bad_guy/);
  assert.match(s.detail, /question, not an answer/, 'a shared computer must not read as a verdict');
});

test('sharing a browser with ordinary accounts is only information', () => {
  const s = find(sup.signals(user(), { sharedWith: [{ username: 'sister', restricted: false }] }), 'shared');
  assert.equal(s.level, 'info');
});

// --- standing ---------------------------------------------------------------

test('an active restriction is stated as fact, above everything else', () => {
  const st = sup.standing(sup.signals(user({ restriction: { type: 'suspended' } })));
  assert.equal(st.level, 'restricted');
  assert.match(st.why, /active restriction/);
});

test('two or more warnings make it worth a look, and say which', () => {
  const list = sup.signals(user({ emailVerified: false, firebaseUid: 'fb' }), { emailChangedAt: Date.now() - DAY, failedLogins: 8 });
  const st = sup.standing(list);
  assert.equal(st.level, 'look');
  assert.match(st.why, /email/i);
});

test('standing is a summary, never a gate - it carries its reasons', () => {
  for (const st of [sup.standing([]), sup.standing(sup.signals(user({ restriction: { type: 'banned' } })))]) {
    assert.ok(st.why && st.why.length > 10, 'a standing with no stated reason invites being acted on blindly');
  }
});

test('every signal carries its own evidence or is self-explanatory', () => {
  const list = sup.signals(user({ discordId: '1', restriction: { type: 'suspended' } }), { sessions: [{ ip: '1.1.1.1' }], failedLogins: 7 });
  for (const s of list) {
    assert.ok(s.id && s.level && s.title, JSON.stringify(s));
    assert.ok(['good', 'info', 'warn', 'bad'].includes(s.level), s.level);
  }
  assert.ok(ids(list).includes('restricted'));
});
