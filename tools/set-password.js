#!/usr/bin/env node
'use strict';
// Sets a new password for an account on a Tree Host that keeps its accounts in local files (the tester site, the LAN
// share, a local test site), for when you're locked out and the site sends no email. Stop that Tree Host first: a
// running one keeps the accounts in memory and would write the old password back.
//   node tools/set-password.js <data folder> <username or email>
// It asks for the new password (at least 8 characters) and signs that account out everywhere.

const fs = require('fs');
const path = require('path');
const readline = require('readline');
const { hashPassword } = require('../src/auth');

const [dir, who] = process.argv.slice(2);
if (!dir || !who) {
  console.log('Usage: node tools/set-password.js <data folder> <username or email>');
  console.log('Example: node tools/set-password.js D:\\tree-host-testers Codingjeff');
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

const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
rl.question(`New password for ${user.username} (${user.role}): `, async (password) => {
  rl.close();
  if (password.length < 8) {
    console.error('The password must be at least 8 characters.');
    process.exit(1);
  }
  user.passHash = await hashPassword(password);
  fs.writeFileSync(file, JSON.stringify(data, null, 2));
  // Old sign-ins go: whoever had them must sign in with the new password.
  const sessions = path.join(dir, 'auth-sessions.json');
  if (fs.existsSync(sessions)) {
    const s = JSON.parse(fs.readFileSync(sessions, 'utf8')); // { <token hash>: { userId, expires } }
    for (const [hash, x] of Object.entries(s)) if (x && x.userId === user.id) delete s[hash];
    fs.writeFileSync(sessions, JSON.stringify(s));
  }
  console.log(`Done. Start Tree Host again and sign in as ${user.username} with the new password.`);
});
