'use strict';
// Telling a customer their chat went to Security cuts both ways, and the whole of this suite is
// about not getting the wrong one.
//
// Somebody probing the site, told they have been escalated, learns the approach was spotted and
// changes it before Security has read a word. Somebody who reported a problem, told nothing,
// watches a human stop replying and is left guessing.
//
// So: the person flagging chooses, the choice is recorded with their name, and whatever the
// customer is shown never includes the reason - that text is written for Security and says what we
// suspect.
//
// Run: node --test test/security-flag.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const store = require('../src/store');

store.save = () => Promise.resolve();
store.load = () => Promise.resolve(undefined);

const { SupportChat } = require('../src/support-chat');

const REASON = 'Sent three SQL payloads and asked me to paste one into my console';
const agent = { id: 's1', username: 'dan' };

function chat() {
  const sc = new SupportChat();
  const c = {
    id: 'c1', userId: 'u1', username: 'Steve', status: 'open', createdAt: 1, updatedAt: 1,
    readByCustomer: 0, readByStaff: 0, messages: [{ id: 'm1', from: 'customer', userId: 'u1', name: 'Steve', text: 'hi', at: 1 }],
  };
  sc.chats = [c];
  return { sc, c };
}

const systemLines = (c) => c.messages.filter((m) => m.from === 'system').map((m) => m.text);

test('not telling them adds nothing to the conversation at all', async () => {
  const { sc, c } = chat();
  const flag = await sc.flagSecurity(c, agent, REASON, { tell: false });
  assert.equal(flag.told, false);
  assert.deepEqual(systemLines(c), [], 'a system line in the chat is visible to the customer');
  assert.equal(sc.summary(c, 'customer').underReview, undefined);
});

test('telling them adds one plain line, and never the reason', async () => {
  const { sc, c } = chat();
  const flag = await sc.flagSecurity(c, agent, REASON, { tell: true });
  assert.equal(flag.told, true);
  const lines = systemLines(c);
  assert.equal(lines.length, 1);
  assert.match(lines[0], /passed to the Tree Host security team/i);
  // The reason is written for Security. It says what we suspect, and it is not theirs to read.
  assert.doesNotMatch(lines[0], /SQL|payload|console/i);
  assert.match(lines[0], /not affected/i, 'the first thing anyone wonders is whether their servers are gone');
});

test('an optional note from the agent rides along, but the reason still does not', async () => {
  const { sc, c } = chat();
  await sc.flagSecurity(c, agent, REASON, { tell: true, note: "We've paused the charge while we look." });
  const line = systemLines(c)[0];
  assert.match(line, /paused the charge/);
  assert.doesNotMatch(line, /SQL|payload/i);
});

test('the default is not to tell, so a caller that forgets the flag says nothing', async () => {
  const { sc, c } = chat();
  const flag = await sc.flagSecurity(c, agent, REASON);
  assert.equal(flag.told, false, 'the quiet option is the one you get by accident');
  assert.deepEqual(systemLines(c), []);
});

test('what the customer can see is that it is being reviewed, and nothing else', async () => {
  const { sc, c } = chat();
  await sc.flagSecurity(c, agent, REASON, { tell: true });
  const mine = sc.summary(c, 'customer');
  assert.ok(mine.underReview, 'they get the banner');
  assert.equal(mine.security, undefined, 'and not the flag itself');
  const json = JSON.stringify(mine);
  assert.ok(!json.includes(REASON), 'the reason never reaches them');
  assert.ok(!json.includes('dan'), 'nor who flagged it');
});

test('staff see everything, including which way it went', async () => {
  const { sc, c } = chat();
  await sc.flagSecurity(c, agent, REASON, { tell: true });
  const theirs = sc.summary(c, 'staff');
  assert.equal(theirs.security.reason, REASON);
  assert.equal(theirs.security.flaggedBy, 'dan');
  assert.equal(theirs.security.told, true, 'whoever answers next has to know whether it was mentioned');
});

test('a chat flagged quietly shows staff that it was quiet', async () => {
  const { sc, c } = chat();
  await sc.flagSecurity(c, agent, REASON, { tell: false });
  assert.equal(sc.summary(c, 'staff').security.told, false);
  assert.equal(sc.summary(c, 'customer').underReview, undefined);
});

test('resolving it keeps the record of whether they were told', async () => {
  const { sc, c } = chat();
  await sc.flagSecurity(c, agent, REASON, { tell: true });
  await sc.resolveSecurity(c, { username: 'sam' }, 'Nothing in it.');
  const sec = sc.summary(c, 'staff').security;
  assert.equal(sec.told, true);
  assert.equal(sec.resolved.by, 'sam');
  // Signing it off is not an announcement: the customer is not told again either way.
  assert.equal(systemLines(c).length, 1);
});

test('the line the customer sees is text, not markup', async () => {
  const { sc, c } = chat();
  await sc.flagSecurity(c, agent, REASON, { tell: true, note: '<img src=x onerror=alert(1)>' });
  const line = systemLines(c)[0];
  // cleanText strips control characters; escaping is the renderer's job, and this checks the note
  // is carried as the text it is rather than being interpreted anywhere on the way.
  assert.ok(line.includes('<img src=x onerror=alert(1)>'), 'kept verbatim, to be escaped when shown');
});

test('a very long agent note cannot push the standard wording off the screen', async () => {
  const { sc, c } = chat();
  await sc.flagSecurity(c, agent, REASON, { tell: true, note: 'x'.repeat(900) });
  const line = systemLines(c)[0];
  assert.ok(line.includes('security team'), 'the standard line survives');
  assert.ok(line.length < 700, `the note is capped (line was ${line.length})`);
});
