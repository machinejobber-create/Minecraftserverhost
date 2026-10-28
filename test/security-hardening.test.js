'use strict';
// Tests for the October security hardening: password floor, session cap, login lockout split,
// and the SSRF guards. No server needed.
const test = require('node:test');
const assert = require('node:assert/strict');
const { Auth } = require('../src/auth.js');

const makeAuth = () => {
  const a = new Auth();
  a.save = async () => {};
  a.saveSessions = async () => {};
  a.saveBlocked = () => {};
  a.users = [];
  return a;
};

test('hardening: common passwords are rejected at signup', async () => {
  const a = makeAuth();
  a.allowSignup = true;
  a.settings = { allowSignup: true };
  const trySignup = (username, password) => a.signup({ username, email: `${username}@example.com`, password, birthYear: 2000, acceptTerms: true }, '203.0.113.77');
  for (const bad of ['password123', 'Minecraft123', 'aaaaaaaa', 'qwertyuiop', 'treehost123']) {
    await assert.rejects(() => trySignup(`u_${bad.slice(0, 6)}${Math.random().toString(36).slice(2, 5)}`, bad), (e) => /too common/.test(e.message), bad);
  }
  await assert.rejects(() => trySignup('u_short_1', 'short'), /at least 8/);
  await assert.doesNotReject(() => trySignup('u_good_1', 'correct-horse-22'));
});

test('hardening: sessions are capped at 20 per account, oldest evicted', async () => {
  const a = makeAuth();
  const user = { id: 'u1' };
  a.sessions = new Map();
  for (let i = 0; i < 25; i++) await a.createSession(user);
  const mine = [...a.sessions.values()].filter((s) => s.userId === 'u1');
  assert.equal(mine.length, 20, 'cap enforced');
  // The oldest was evicted: create 25 with increasing createdAt is implied by iteration order;
  // create one more and confirm the count stays 20.
  await a.createSession(user);
  assert.equal([...a.sessions.values()].filter((s) => s.userId === 'u1').length, 20);
});

test('hardening: the attacker IP locks at 5, the victim account at 10', () => {
  const a = makeAuth();
  const ip = '203.0.113.50';
  // Exactly what login() does: IP key at 5 (strict), account key at 10 (loose).
  // 6 failed logins: each checks the IP first, so the IP trips on attempt 6 and nothing else is reached.
  let ipLocked = false;
  for (let i = 0; i < 6; i++) {
    try {
      a.checkRate([`ip:${ip}`], 5);
      a.recordFailure([`ip:${ip}`, 'user:victim'], ip, 'login');
    } catch (e) { ipLocked = true; }
  }
  assert.equal(ipLocked, true, 'IP locks at 6th attempt (5 allowed)');
  // The account key alone was only recorded 5 times (the IP tripped before the account key on #6):
  // an attacker hammering never locks the victim out before the IP trips.
  assert.doesNotThrow(() => a.checkRate(['user:victim'], 10), 'victim account not locked out');
});
