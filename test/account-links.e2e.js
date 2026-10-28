'use strict';
// Accounts that share a browser are treated as one person: staff actions on one are applied to the
// others. That is right for a banned customer coming back under a new name, and wrong for an owner
// making a test staff account on their own PC. These checks cover saying "not the same person".
//
// The property that matters most is the last one: separating two accounts must stop a ban from
// travelling between them. Hiding the badge is the visible part; not inheriting the ban is the point.
// Run: npm run test:links
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { Auth } = require('../src/auth.js');

// A browser id is stored hashed, never raw (src/auth.js: recordDevice), so the fixture has to store
// what the real code would have stored - otherwise accountsOnDevice() looks for a hash of a hash.
const RAW_DEVICE = 'browser-on-daniels-pc';
const hashed = (raw) => crypto.createHash('sha256').update(`device:${raw}`).digest('hex').slice(0, 32);

/** An Auth with two accounts that have used the same browser, and no storage behind it. */
function withSharedBrowser() {
  const auth = new Auth();
  auth.save = async () => {};                 // no store in a unit test
  const device = hashed(RAW_DEVICE);
  auth.users = [
    { id: 'u-owner', username: 'daniel', role: 'owner', devices: [device] },
    { id: 'u-test', username: 'test_staff', role: 'staff', devices: [device] },
    { id: 'u-other', username: 'stranger', role: 'customer', devices: [hashed('someone-elses-pc')] },
  ];
  const [owner, tester, stranger] = auth.users;
  return { auth, owner, tester, stranger };
}

test('accounts on one browser are linked, and others are not', () => {
  const { auth, owner, tester, stranger } = withSharedBrowser();
  assert.deepEqual(auth.linkedAccounts(owner).map((u) => u.username), ['test_staff']);
  assert.deepEqual(auth.linkedAccounts(stranger), []);
  assert.equal(auth.linkSeparated(owner, tester), false);
});

test('separating them hides the link from both sides', async () => {
  const { auth, owner, tester } = withSharedBrowser();
  await auth.separateAccounts(owner, tester, { username: 'daniel' });

  assert.deepEqual(auth.linkedAccounts(owner), [], 'the owner no longer lists the test account');
  assert.deepEqual(auth.linkedAccounts(tester), [], 'and it reads the same from the other side');
  assert.equal(auth.linkSeparated(owner, tester), true);
  assert.equal(auth.linkSeparated(tester, owner), true, 'the decision is symmetric');
});

test('who decided it is kept, on both accounts', async () => {
  const { auth, owner, tester } = withSharedBrowser();
  await auth.separateAccounts(owner, tester, { username: 'daniel' });

  const fromOwner = auth.separations(owner);
  assert.equal(fromOwner.length, 1);
  assert.equal(fromOwner[0].username, 'test_staff');
  assert.equal(fromOwner[0].by, 'daniel');
  assert.ok(fromOwner[0].at > 0);
  assert.equal(auth.separations(tester)[0].username, 'daniel', 'recorded on the other account too');
});

test('the browser history is kept, so nothing is hidden from a later investigation', async () => {
  const { auth, owner, tester } = withSharedBrowser();
  const before = [...owner.devices];
  await auth.separateAccounts(owner, tester, { username: 'daniel' });

  assert.deepEqual(owner.devices, before, 'the device record is untouched');
  assert.deepEqual(tester.devices, before);
  // The raw signal is still there for anyone who looks for it directly.
  assert.equal(auth.accountsOnDevice(RAW_DEVICE).length, 2);
});

test('it can be undone, and the link comes back', async () => {
  const { auth, owner, tester } = withSharedBrowser();
  await auth.separateAccounts(owner, tester, { username: 'daniel' });
  await auth.separateAccounts(owner, tester, { username: 'daniel' }, { separate: false });

  assert.deepEqual(auth.linkedAccounts(owner).map((u) => u.username), ['test_staff']);
  assert.equal(auth.linkSeparated(owner, tester), false);
  assert.deepEqual(auth.separations(owner), []);
  assert.deepEqual(auth.separations(tester), []);
});

test('separating one pair does not separate another', async () => {
  const { auth, owner, tester } = withSharedBrowser();
  const third = { id: 'u-third', username: 'alt', role: 'customer', devices: [hashed(RAW_DEVICE)] };
  auth.users.push(third);

  await auth.separateAccounts(owner, tester, { username: 'daniel' });
  assert.deepEqual(auth.linkedAccounts(owner).map((u) => u.username), ['alt'],
    'the account nobody vouched for is still linked');
  assert.deepEqual(auth.linkedAccounts(tester).map((u) => u.username), ['alt']);
});

test('an account cannot be separated from itself', async () => {
  const { auth, owner } = withSharedBrowser();
  await assert.rejects(() => auth.separateAccounts(owner, owner, { username: 'daniel' }), /different accounts/i);
});

test('a separation to a deleted account still reads sensibly', async () => {
  const { auth, owner, tester } = withSharedBrowser();
  await auth.separateAccounts(owner, tester, { username: 'daniel' });
  auth.users = auth.users.filter((u) => u.id !== tester.id);
  assert.equal(auth.separations(owner)[0].username, '(deleted account)');
});

// ---------------------------------------------------------------- the point of it
test('a ban does not travel to an account that was separated', async () => {
  const { auth, owner, tester } = withSharedBrowser();
  owner.restriction = { type: 'banned', actionId: 'TH-000001' };

  // This mirrors what linkDevice() in src/server.js does when a browser signs in: it looks at the
  // other accounts on that device and passes an active restriction on to this one.
  const wouldInherit = (user) => auth.accountsOnDevice(RAW_DEVICE)
    .filter((u) => u !== user && u.restriction && u.restriction.actionId && !auth.linkSeparated(user, u));

  assert.equal(wouldInherit(tester).length, 1, 'before separating, the ban would be inherited');
  await auth.separateAccounts(owner, tester, { username: 'daniel' });
  assert.equal(wouldInherit(tester).length, 0, 'after separating, it is not');
});

test('a moderation action aimed at linked accounts skips a separated one', async () => {
  const { auth, owner, tester } = withSharedBrowser();
  // src/server.js builds the list of accounts to include from auth.linkedAccounts().
  assert.equal(auth.linkedAccounts(owner).length, 1);
  await auth.separateAccounts(owner, tester, { username: 'daniel' });
  assert.equal(auth.linkedAccounts(owner).length, 0, 'the test account is not swept up in the action');
});
