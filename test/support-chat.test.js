'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const store = require('../src/store');
const { SupportChat } = require('../src/support-chat');
const markdown = require('../public/markdown');

test('support chat categories are validated and returned with staff/customer summaries', async (t) => {
  const originalSave = store.save;
  store.save = async () => {};
  t.after(() => { store.save = originalSave; });

  const chat = new SupportChat();
  const cases = [
    ['account-security', 'Account security'],
    ['login', 'Login & access'],
    ['server', 'Server problems'],
    ['billing', 'Billing & payments'],
    ['safety', 'Safety & abuse'],
    ['data', 'Privacy & data'],
    ['creator', 'Creator program'],
    ['general', 'General question'],
  ];

  for (const [category, label] of cases) {
    const user = { id: `customer-${category}`, username: 'TestCustomer' };
    const created = await chat.create(user, { text: 'I need help', category });
    const staff = chat.summary(created, 'staff');
    const customer = chat.summary(created, 'customer');
    assert.equal(staff.category, category);
    assert.equal(staff.categoryLabel, label);
    assert.equal(customer.category, category);
    assert.equal(customer.categoryLabel, label);
  }

  const invalid = await chat.create({ id: 'customer-invalid', username: 'TestCustomer' }, { text: 'Invalid category', category: 'make-me-admin' });
  assert.equal(chat.summary(invalid, 'staff').category, 'general');
  const inherited = { ...invalid, id: 'legacy-prototype', category: '__proto__' };
  assert.equal(chat.summary(inherited, 'staff').category, 'general');
  const legacy = { id: 'legacy', messages: [], status: 'open', createdAt: 1, updatedAt: 1 };
  assert.equal(chat.summary(legacy, 'staff').category, 'general');
  assert.equal(chat.summary(legacy, 'staff').categoryLabel, 'General question');
});


test('support email link drafts render as clickable safe Markdown links', () => {
  const draft = '[Your server invite](https://example.com/invite/abc%29?token=one&source=support)';
  const html = markdown.inline(draft);
  assert.match(html, /<a href="https:\/\/example\.com\/invite\/abc%29\?token=one&amp;source=support"/);
  assert.match(html, />Your server invite<\/a>/);
});
