'use strict';
// Deleting a record is not deleting the data when the data is a file. Moderation evidence and
// support-chat attachments are bytes on the data disk, and until this suite existed every path that
// dropped a row left its files behind: a pruned action's evidence, a trimmed conversation's uploads,
// and - the one the Privacy Policy actually promises - everything a deleted account had attached.
//
// These checks look at the real filesystem, in a throwaway data folder, because the bug was never in
// the bookkeeping. The rows were always right.
//
// Run: node --test test/retention-files.e2e.js

const os = require('os');
const path = require('path');
const fs = require('fs');
const fsp = require('fs/promises');

const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'th-retention-'));
process.env.TREEHOST_DATA = DATA; // set before anything requires src/paths.js

const test = require('node:test');
const assert = require('node:assert/strict');
const store = require('../src/store');

store.save = () => Promise.resolve();
store.load = () => Promise.resolve(undefined);

const { Moderation } = require('../src/moderation');
const { SupportChat } = require('../src/support-chat');

const EVIDENCE = path.join(DATA, 'moderation-evidence');
const ATTACHMENTS = path.join(DATA, 'support-attachments');
const DAY = 86400000;
const MAX_CHATS = 3000; // mirrors src/support-chat.js

const exists = (p) => fs.existsSync(p);
const action = (id, fields) => ({ id, type: 'warn', target: 'account', reason: 'other', status: 'done', createdAt: Date.now(), customer: { id: 'u1' }, history: [], evidence: [], ...fields });

// A JPEG header is all addEvidence() checks, so this counts as a real image.
const jpeg = () => Buffer.concat([Buffer.from([0xff, 0xd8]), Buffer.alloc(200, 7)]);

async function withEvidence(m, id, createdAt) {
  const a = action(id, { createdAt });
  m.actions.set(id, a);
  await m.addEvidence(a, { kind: 'image', name: 'screenshot.jpg', data: jpeg().toString('base64') }, 'Staff');
  await m.addEvidence(a, { kind: 'log', name: 'console.txt', text: 'the server log' }, 'Staff');
  return a;
}

const chat = (id, userId, status, updatedAt) => ({ id, userId, status: status || 'open', messages: [], createdAt: 1, updatedAt: updatedAt || Date.now() });

async function withAttachment(sc, c, fileId) {
  const bytes = Buffer.from('a crash report');
  await fsp.mkdir(sc.dirFor(c.id), { recursive: true });
  await fsp.writeFile(path.join(sc.dirFor(c.id), fileId), bytes);
  c.messages.push({ id: 'm-' + fileId, from: 'customer', userId: c.userId, text: 'here it is', at: Date.now(), files: [{ id: fileId, name: 'crash.txt', size: bytes.length }] });
}

test.after(() => fs.rmSync(DATA, { recursive: true, force: true }));

// ---------- moderation evidence ----------

test('pruning a record 3 years on takes its evidence files with it', async () => {
  const m = new Moderation();
  const now = Date.now();
  await withEvidence(m, 'TH-000001', now - 4 * 365 * DAY); // past retention
  await withEvidence(m, 'TH-000002', now - 2 * 365 * DAY); // still kept

  assert.ok(exists(path.join(EVIDENCE, 'TH-000001')), 'the evidence was written in the first place');
  assert.equal(await m.prune(now), 1);
  assert.ok(!exists(path.join(EVIDENCE, 'TH-000001')), 'the expired action evidence is gone from the disk');
  assert.ok(exists(path.join(EVIDENCE, 'TH-000002')), 'a record still in retention keeps its evidence');
});

test('an action still in force keeps its evidence however old it is', async () => {
  const m = new Moderation();
  const now = Date.now();
  await withEvidence(m, 'TH-000010', now - 10 * 365 * DAY);
  m.actions.get('TH-000010').status = 'active';
  assert.equal(await m.prune(now), 0);
  assert.ok(exists(path.join(EVIDENCE, 'TH-000010')), 'a permanent ban keeps the evidence behind it');
});

test('the sweep removes evidence stranded by an older version, and nothing else', async () => {
  const m = new Moderation();
  await withEvidence(m, 'TH-000020', Date.now());
  await fsp.mkdir(path.join(EVIDENCE, 'TH-099999'), { recursive: true });
  await fsp.writeFile(path.join(EVIDENCE, 'TH-099999', 'orphan.jpg'), jpeg());

  // Other checks in this file share the data folder, so this asserts on the orphan it planted
  // rather than on the whole list.
  const removed = await m.sweepEvidence();
  assert.ok(removed.includes('TH-099999'), 'the orphan folder was named');
  assert.ok(!exists(path.join(EVIDENCE, 'TH-099999')), 'the orphan folder is gone');
  assert.ok(exists(path.join(EVIDENCE, 'TH-000020')), 'the folder with a record behind it stayed');
});

test('the sweep refuses to run when the records did not load, instead of deleting every file', async () => {
  const m = new Moderation();
  await fsp.mkdir(path.join(EVIDENCE, 'TH-000030'), { recursive: true });
  await fsp.writeFile(path.join(EVIDENCE, 'TH-000030', 'e.jpg'), jpeg());
  // m.actions is empty: that is a failed load, not every action having expired.
  assert.deepEqual(await m.sweepEvidence(), []);
  assert.ok(exists(path.join(EVIDENCE, 'TH-000030')), 'evidence survives an empty record set');
});

// ---------- support-chat attachments ----------

test('deleting an account removes the files it uploaded, not just the conversations', async () => {
  const sc = new SupportChat();
  const mine = chat('aaa111', 'u1', 'closed');
  const theirs = chat('bbb222', 'u2');
  sc.chats = [mine, theirs];
  await withAttachment(sc, mine, 'f1');
  await withAttachment(sc, theirs, 'f2');

  assert.equal(await sc.removeUser('u1'), 1);
  assert.ok(!exists(sc.dirFor('aaa111')), 'the deleted account attachments are gone from the disk');
  assert.ok(exists(sc.dirFor('bbb222')), 'another customer attachments are untouched');
  assert.deepEqual(sc.chats.map((c) => c.id), ['bbb222']);
});

test('deleting an account with no conversations does nothing and saves nothing', async () => {
  const sc = new SupportChat();
  sc.chats = [chat('ccc333', 'u2')];
  let saved = false;
  sc.save = () => { saved = true; return Promise.resolve(); };
  assert.equal(await sc.removeUser('u1'), 0);
  assert.equal(saved, false);
});

test('trimming the oldest closed conversations takes their attachments too', async () => {
  const sc = new SupportChat();
  sc.save = () => Promise.resolve();
  const oldest = chat('old111', 'u1', 'closed', 1000);
  const newer = chat('new222', 'u1', 'closed', 2000);
  await withAttachment(sc, oldest, 'f3');
  await withAttachment(sc, newer, 'f4');
  // One conversation over the cap, so exactly one goes: the oldest closed one.
  const filler = [];
  for (let i = 0; i < MAX_CHATS - 1; i++) filler.push(chat('fill' + i, 'u9', 'closed', 3000 + i));
  sc.chats = [oldest, newer, ...filler];

  const dropped = await sc.trim();
  assert.deepEqual(dropped, ['old111'], 'the oldest closed conversation went');
  assert.ok(!exists(sc.dirFor('old111')), 'and its attachments went with it');
  assert.ok(exists(sc.dirFor('new222')), 'the conversation that stayed kept its attachments');
});

test('a conversation that outgrows its message limit drops the old files, not the whole folder', async () => {
  const sc = new SupportChat();
  sc.save = () => Promise.resolve();
  const c = chat('ddd444', 'u1');
  sc.chats = [c];
  await withAttachment(sc, c, 'aaaaaa');
  await withAttachment(sc, c, 'bbbbbb');
  // Fill to the per-conversation limit so one more message pushes the first one out.
  while (c.messages.length < 500) c.messages.push({ id: 'x' + c.messages.length, from: 'staff', userId: 's1', text: 'ok', at: Date.now() });

  await sc.post(c, { id: 'u1', username: 'Dan' }, 'one more');
  assert.ok(!exists(sc.pathFor(c, 'aaaaaa')), 'the file on the message that aged out is gone');
  assert.ok(exists(sc.pathFor(c, 'bbbbbb')), 'the file on a message still in the conversation is kept');
  assert.ok(exists(sc.dirFor('ddd444')), 'the conversation folder itself stays');
});

test('the attachment sweep removes folders with no conversation, and keeps the rest', async () => {
  const sc = new SupportChat();
  const live = chat('eee555', 'u1');
  sc.chats = [live];
  await withAttachment(sc, live, 'f5');
  await fsp.mkdir(path.join(ATTACHMENTS, 'ghostchat'), { recursive: true });
  await fsp.writeFile(path.join(ATTACHMENTS, 'ghostchat', 'f6'), 'stranded');

  const removed = await sc.sweepAttachments();
  assert.ok(removed.includes('ghostchat'), 'the stranded folder was named');
  assert.ok(!exists(path.join(ATTACHMENTS, 'ghostchat')), 'and removed');
  assert.ok(exists(sc.dirFor('eee555')), 'a live conversation keeps its folder');
});

test('the attachment sweep refuses to run when no conversations loaded', async () => {
  const sc = new SupportChat();
  sc.chats = [];
  await fsp.mkdir(path.join(ATTACHMENTS, 'fff666'), { recursive: true });
  await fsp.writeFile(path.join(ATTACHMENTS, 'fff666', 'f7'), 'still needed');
  assert.deepEqual(await sc.sweepAttachments(), []);
  assert.ok(exists(path.join(ATTACHMENTS, 'fff666')), 'attachments survive an empty conversation list');
});

test('both sweeps are quiet and safe when the folders have never existed', async () => {
  // A fresh install has no data folders at all; readdir must not throw out of boot.
  const m = new Moderation();
  m.actions.set('TH-1', action('TH-1'));
  const sc = new SupportChat();
  sc.chats = [chat('ggg777', 'u1')];
  fs.rmSync(EVIDENCE, { recursive: true, force: true });
  fs.rmSync(ATTACHMENTS, { recursive: true, force: true });
  assert.deepEqual(await m.sweepEvidence(), []);
  assert.deepEqual(await sc.sweepAttachments(), []);
});
