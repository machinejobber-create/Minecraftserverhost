'use strict';
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'treehost-protection-'));
process.env.TREEHOST_DATA = dataDir;
const { CustomerProtection } = require('../src/customer-protection');
after(async () => { try { await fs.promises.rm(dataDir, { recursive: true, force: true }); } catch {} });

test('external requests are private to their linked customer and visible in aggregate totals', async () => {
  const notices = [];
  const audits = [];
  const p = new CustomerProtection({ notify: (uid, n) => notices.push({ uid, n }), audit: (...a) => audits.push(a) });
  await p.load();
  const c = p.createRequest({
    organization: 'Example organization', type: 'informal_request',
    basis: 'The sender says a policy was violated.',
    requestedAction: 'Review a specific server description.',
    customerId: 'customer-a', customerSummary: 'A request concerning your server is under review.',
  }, 'staff');
  assert.equal(p.customerCases('customer-a').length, 1);
  assert.equal(p.customerCases('customer-b').length, 0);
  assert.equal(notices[0].uid, 'customer-a');
  assert.equal(p.publicReport().requestsReceived, 1);
  assert.equal(JSON.stringify(p.publicReport()).includes('customer-a'), false);
  await p.save();
});

test('customers can appeal their own linked case and staff can record a human review outcome', async () => {
  const notices = [];
  const p = new CustomerProtection({ notify: (uid, n) => notices.push({ uid, n }) });
  const c = p.createRequest({ organization: 'Mojang', basis: 'Policy allegation', requestedAction: 'Review', customerId: 'u1' }, 'staff');
  assert.throws(() => p.submitAppeal({ caseId: c.id, userId: 'u2', username: 'other', message: 'I believe this is not my server and this is wrong.' }), /not available/);
  const a = p.submitAppeal({ caseId: c.id, userId: 'u1', username: 'customer', message: 'This is a contextual statement and not the violation described in the request.' });
  assert.equal(a.status, 'submitted');
  assert.throws(() => p.submitAppeal({ caseId: c.id, userId: 'u1', username: 'customer', message: 'A second appeal while the first is active.' }), /already been submitted/);
  p.updateAppeal(a.id, { status: 'changed', response: 'We reviewed the context and changed the action.' }, 'reviewer');
  assert.equal(p.customerCases('u1')[0].appeals[0].status, 'changed');
  assert.ok(notices.some(n => n.uid === 'u1' && n.n.title.includes('appeal')));
  await p.save();
});

test('status changes notify the customer and remain visible in transparency totals', async () => {
  const notices = [];
  const p = new CustomerProtection({ notify: (uid, n) => notices.push({ uid, n }) });
  const record = p.createRequest({ organization: 'Provider', basis: 'A policy request', requestedAction: 'Review a server description', customerId: 'u3', customerSummary: 'A request is under review.' }, 'staff');
  p.updateRequest(record.id, { status: 'challenged' }, 'security');
  p.updateRequest(record.id, { status: 'resolved' }, 'security');
  assert.equal(p.publicReport().requestsRejectedOrChallenged, 1);
  assert.ok(notices.some(n => n.uid === 'u3' && n.n.body.includes('challenged')));
  await p.save();
});

test('disclosure records require a basis and scope, and legal holds preserve old case records', async () => {
  const p = new CustomerProtection();
  const c = p.createRequest({ organization: 'Authority', basis: 'Valid legal process', requestedAction: 'Preserve records', customerId: 'u1', legalHold: true }, 'owner');
  assert.throws(() => p.recordDisclosure({ recipient: 'Authority', legalBasis: 'Legal', scope: 'Some records' }, 'owner'), /data categories/i);
  p.recordDisclosure({ caseId: c.id, recipient: 'Authority', dataCategories: 'Account email', legalBasis: 'Validated legal process', scope: 'Only the requested account email' }, 'owner');
  p.cases[0].updatedAt = Date.now() - 800 * 86400000;
  p.appeals.push({ id: 'old-appeal', caseId: c.id, userId: 'u1', createdAt: Date.now() - 800 * 86400000 });
  p.prune();
  assert.equal(p.cases.length, 1);
  assert.equal(p.appeals.length, 1);
  assert.equal(p.disclosures.length, 1);
  await p.save();
});
