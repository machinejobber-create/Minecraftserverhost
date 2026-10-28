#!/usr/bin/env node
'use strict';
// Turns off two-factor sign-in for an account on a Tree Host that keeps its accounts in local files (the tester site,
// the LAN share, a local test site): for a lost authenticator app, or when you don't want it there. Stop that Tree
// Host first: a running one keeps the accounts in memory and would write two-factor back on.
//   node tools/disable-2fa.js <data folder> <username or email>
// Sites that require it for staff (https addresses) will ask to set it up again unless TREEHOST_STAFF_2FA=0.

const fs = require('fs');
const path = require('path');

const [dir, who] = process.argv.slice(2);
if (!dir || !who) {
  console.log('Usage: node tools/disable-2fa.js <data folder> <username or email>');
  console.log('Example: node tools/disable-2fa.js D:\\tree-host-testers Codingjeff');
  process.exit(1);
}
const file = path.join(dir, 'team-users.json');
if (!fs.existsSync(file)) {
  console.error(`No accounts file at ${file}. Is that the right data folder?`);
  process.exit(1);
}
const data = JSON.parse(fs.readFileSync(file, 'utf8'));
const key = who.toLowerCase();
const user = (data.users || []).find((u) => String(u.username).toLowerCase() === key || String(u.email || '').toLowerCase() === key);
if (!user) {
  console.error(`No account "${who}". Accounts: ${(data.users || []).map((u) => u.username).join(', ')}`);
  process.exit(1);
}
if (!(user.mfa && user.mfa.on)) {
  console.log(`${user.username} doesn't have two-factor sign-in on.`);
  process.exit(0);
}
delete user.mfa; // the secret and recovery codes go too, so turning it on again starts fresh
fs.writeFileSync(file, JSON.stringify(data, null, 2));
console.log(`Two-factor sign-in is off for ${user.username}. Start Tree Host again and sign in with just the password.`);
