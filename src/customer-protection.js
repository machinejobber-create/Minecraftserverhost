'use strict';
// External enforcement requests, customer appeals, and privacy-preserving transparency totals.
// This module stores only case metadata and staff-entered summaries; it never scans customer servers.
const fs = require('fs/promises');
const path = require('path');
const crypto = require('crypto');
const { DATA } = require('./paths');
const FILE = path.join(DATA, 'customer-protection', 'register.json');
const MAX_CASES = 5000;
const MAX_APPEALS = 10000;
const clean = (v, n = 2000) => String(v ?? '').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').trim().slice(0, n);
const id = () => crypto.randomBytes(9).toString('hex');
const REQUEST_TYPES = new Set(['informal_request','eula_or_guidelines','copyright','trademark','court_order','law_enforcement','other']);
const STATUSES = new Set(['received','reviewing','clarification_requested','challenged','action_required','resolved','rejected']);
const APPEAL_STATUSES = new Set(['submitted','reviewing','upheld','changed','closed']);

class CustomerProtection {
  constructor({ notify = () => {}, audit = () => {} } = {}) {
    this.cases = [];
    this.appeals = [];
    this.disclosures = [];
    this.notify = notify;
    this.audit = audit;
    this.dirty = false;
    this.timer = null;
  }
  async load() {
    try {
      const data = JSON.parse(await fs.readFile(FILE, 'utf8'));
      this.cases = Array.isArray(data.cases) ? data.cases.slice(-MAX_CASES) : [];
      this.appeals = Array.isArray(data.appeals) ? data.appeals.slice(-MAX_APPEALS) : [];
      this.disclosures = Array.isArray(data.disclosures) ? data.disclosures.slice(-MAX_CASES) : [];
      await fs.chmod(FILE, 0o600).catch(() => {});
    } catch (e) { if (e.code !== 'ENOENT') throw e; }
    this.prune();
  }
  prune(now = Date.now()) {
    const cutoffDate = new Date(now);
    cutoffDate.setMonth(cutoffDate.getMonth() - 24);
    const cutoff = cutoffDate.getTime();
    const expired = new Set(this.cases.filter(c => ['resolved','rejected'].includes(c.status) && !c.legalHold && (c.updatedAt || c.createdAt) < cutoff).map(c => c.id));
    const held = new Set(this.cases.filter(c => c.legalHold).map(c => c.id));
    const caseById = new Map(this.cases.map(c => [c.id, c]));
    const oldDisclosure = d => {
      if (held.has(d.caseId)) return false;
      const linked = caseById.get(d.caseId);
      if (linked && !['resolved','rejected'].includes(linked.status)) return false;
      return (linked ? (linked.updatedAt || linked.createdAt) : d.createdAt) < cutoff;
    };
    const before = this.cases.length + this.appeals.length + this.disclosures.length;
    this.cases = this.cases.filter(c => !expired.has(c.id));
    this.appeals = this.appeals.filter(a => !expired.has(a.caseId));
    this.disclosures = this.disclosures.filter(d => !oldDisclosure(d));
    if (before !== this.cases.length + this.appeals.length + this.disclosures.length) this.markDirty();
  }
  markDirty() {
    this.dirty = true;
    if (!this.timer) this.timer = setTimeout(() => this.save().catch(() => {}), 500);
    this.timer.unref?.();
  }
  async save() {
    this.timer = null;
    if (!this.dirty) return;
    const data = JSON.stringify({ version: 1, cases: this.cases, appeals: this.appeals, disclosures: this.disclosures });
    await fs.mkdir(path.dirname(FILE), { recursive: true, mode: 0o700 });
    await fs.chmod(path.dirname(FILE), 0o700).catch(() => {});
    const tmp = FILE + '.tmp';
    await fs.writeFile(tmp, data, { mode: 0o600 });
    await fs.rename(tmp, FILE);
    this.dirty = false;
  }
  createRequest(input, actor) {
    if (this.cases.length >= MAX_CASES) throw new Error('The request register is full.');
    const type = REQUEST_TYPES.has(input.type) ? input.type : 'other';
    const record = {
      id: id(), createdAt: Date.now(), updatedAt: Date.now(), status: 'received', statusHistory: [{ status: 'received', at: Date.now(), by: clean(actor, 100) }],
      organization: clean(input.organization, 160), type,
      sender: clean(input.sender, 200), reference: clean(input.reference, 200),
      basis: clean(input.basis, 2000), evidenceSummary: clean(input.evidenceSummary, 3000),
      requestedAction: clean(input.requestedAction, 2000), deadline: clean(input.deadline, 100),
      customerId: clean(input.customerId, 100), customerSummary: clean(input.customerSummary, 500),
      internalNotes: clean(input.internalNotes, 4000), decision: '', outcome: '',
      actor: clean(actor, 100), updatedBy: clean(actor, 100), legalHold: !!input.legalHold,
    };
    if (!record.organization || !record.basis || !record.requestedAction) throw new Error('Organization, stated basis, and requested action are required.');
    this.cases.push(record);
    this.markDirty();
    if (record.customerId) this.notify(record.customerId, { kind: 'security', title: 'An external request is being reviewed', body: 'Tree Host has logged a request that may affect your service. Open Customer Protection to see the customer-facing summary and appeal options.', link: null });
    this.audit('request_created', record, actor);
    return record;
  }
  updateRequest(caseId, input, actor) {
    const c = this.cases.find(x => x.id === caseId);
    if (!c) throw new Error('Request not found.');
    if (input.status && !STATUSES.has(input.status)) throw new Error('Invalid request status.');
    const previousStatus = c.status;
    if (input.status && input.status !== previousStatus) {
      c.status = input.status;
      if (!Array.isArray(c.statusHistory)) c.statusHistory = [{ status: previousStatus || 'received', at: c.createdAt || Date.now(), by: c.actor || 'System' }];
      c.statusHistory.push({ status: input.status, at: Date.now(), by: clean(actor, 100) });
      if (c.statusHistory.length > 100) c.statusHistory.splice(0, c.statusHistory.length - 100);
    }
    for (const k of ['basis','evidenceSummary','requestedAction','customerSummary','internalNotes','decision','outcome','deadline','reference']) {
      if (Object.prototype.hasOwnProperty.call(input, k)) c[k] = clean(input[k], k === 'internalNotes' ? 4000 : 3000);
    }
    if (Object.prototype.hasOwnProperty.call(input, 'legalHold')) c.legalHold = !!input.legalHold;
    c.updatedAt = Date.now(); c.updatedBy = clean(actor, 100);
    this.markDirty(); this.audit('request_updated', c, actor);
    if (c.customerId && (input.customerSummary || (input.status && input.status !== previousStatus))) this.notify(c.customerId, { kind: 'security', title: 'Your external request review was updated', body: clean(input.customerSummary || `The request status changed to ${c.status}. Open Customer Protection for details.`, 400), link: null });
    return c;
  }
  submitAppeal({ caseId, userId, username, message }) {
    const c = this.cases.find(x => x.id === caseId && x.customerId === userId);
    if (!c) throw new Error('That request is not available for this account.');
    if (this.appeals.length >= MAX_APPEALS) throw new Error('The appeal register is full. Please contact support.');
    if (this.appeals.some(a => a.caseId === caseId && a.userId === userId)) throw new Error('An appeal has already been submitted for this request. Contact support if you need to add information.');
    const recent = this.appeals.filter(a => a.userId === userId && a.createdAt > Date.now() - 60 * 60 * 1000).length;
    if (recent >= 5) throw new Error('You have submitted several appeals recently. Please wait before submitting another.');
    const text = clean(message, 4000);
    if (text.length < 20) throw new Error('Please provide at least 20 characters so the team can understand your appeal.');
    const a = { id: id(), caseId, userId, username: clean(username, 80), message: text, status: 'submitted', createdAt: Date.now(), updatedAt: Date.now(), reviewer: '', response: '' };
    this.appeals.push(a); this.markDirty(); this.audit('appeal_submitted', c, username);
    return a;
  }
  updateAppeal(appealId, input, actor) {
    const a = this.appeals.find(x => x.id === appealId);
    if (!a) throw new Error('Appeal not found.');
    if (input.status && !APPEAL_STATUSES.has(input.status)) throw new Error('Invalid appeal status.');
    if (input.status) a.status = input.status;
    if (Object.prototype.hasOwnProperty.call(input, 'response')) a.response = clean(input.response, 3000);
    a.updatedAt = Date.now(); a.reviewer = clean(actor, 100);
    this.markDirty(); this.audit('appeal_updated', this.cases.find(c => c.id === a.caseId) || { id: a.caseId }, actor);
    this.notify(a.userId, { kind: 'security', title: 'Your Tree Host appeal was updated', body: a.response || 'Your appeal status has changed. Open Customer Protection for details.', link: null });
    return a;
  }
  recordDisclosure(input, actor) {
    if (this.disclosures.length >= MAX_CASES) throw new Error('The disclosure register is full.');
    const d = { id: id(), createdAt: Date.now(), caseId: clean(input.caseId, 100), recipient: clean(input.recipient, 200), dataCategories: clean(input.dataCategories, 1000), legalBasis: clean(input.legalBasis, 2000), scope: clean(input.scope, 2000), approvedBy: clean(actor, 100), status: clean(input.status || 'completed', 40) };
    if (!d.recipient || !d.dataCategories || !d.legalBasis || !d.scope) throw new Error('Recipient, data categories, legal basis, and scope are required.');
    this.disclosures.push(d); this.markDirty(); this.audit('disclosure_recorded', { id: d.caseId || d.id }, actor); return d;
  }
  customerCases(userId) {
    return this.cases.filter(c => c.customerId === userId).map(c => ({
      id: c.id, createdAt: c.createdAt, updatedAt: c.updatedAt, status: c.status,
      organization: c.organization, type: c.type, customerSummary: c.customerSummary,
      requestedAction: c.requestedAction, deadline: c.deadline,
      appeals: this.appeals.filter(a => a.caseId === c.id && a.userId === userId).map(a => ({ id: a.id, status: a.status, message: a.message, response: a.response, createdAt: a.createdAt, updatedAt: a.updatedAt })),
    }));
  }
  publicReport(now = Date.now()) {
    const since = now - 365 * 86400000;
    const cases = this.cases.filter(c => c.createdAt >= since);
    const appeals = this.appeals.filter(a => a.createdAt >= since);
    const count = status => cases.filter(c => c.status === status).length;
    return {
      period: 'Last 12 months', generatedAt: now,
      requestsReceived: cases.length,
      requestsRejectedOrChallenged: cases.filter(c => ['rejected','challenged'].includes(c.status) || (c.statusHistory || []).some(h => ['rejected','challenged'].includes(h.status))).length,
      requestsRequiringAction: cases.filter(c => c.status === 'action_required').length,
      requestsResolved: count('resolved'),
      customerAppeals: appeals.length,
      appealsChanged: appeals.filter(a => a.status === 'changed').length,
      appealsUpheld: appeals.filter(a => a.status === 'upheld').length,
      disclosuresRecorded: this.disclosures.filter(d => d.createdAt >= since).length,
      note: 'Counts are aggregated. We do not publish customer names, server addresses, request documents, or confidential legal details.',
    };
  }
  staffView() { return { cases: this.cases.slice().reverse(), appeals: this.appeals.slice().reverse(), disclosures: this.disclosures.slice().reverse() }; }
}
module.exports = { CustomerProtection };
