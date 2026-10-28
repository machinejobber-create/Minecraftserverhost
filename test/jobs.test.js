'use strict';
// Applying to work at Tree Host. The form takes a date of birth, an email, a Discord name and links
// to somebody's real life, and some of these jobs can see customer accounts and payments - so the
// checks that matter are the age limits, the account the application is tied to, and what staff can
// see about an applicant before they have decided to open the application itself.
//
// Run: node --test test/jobs.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const store = require('../src/store');

store.save = () => Promise.resolve();
store.load = () => Promise.resolve(undefined);

const { Jobs, JOBS, ageFrom, discordName, linkOf, meetLink, acceptCv, MAX_OPEN_PER_USER, REAPPLY_DAYS } = require('../src/jobs');
const { DEFAULT_ROLES } = require('../src/rbac');

const NOW = Date.UTC(2026, 10, 20);
const dobFor = (age) => new Date(Date.UTC(2026 - age, 10, 1)).toISOString().slice(0, 10);
const user = (id = 'u1', username = 'alex') => ({ id, username });

function answersFor(jobId) {
  const job = JOBS.find((j) => j.id === jobId);
  const out = {};
  for (const q of job.questions) out[q.id] = 'x'.repeat(Math.max(q.min || 0, 12));
  return out;
}

const form = (jobId, over = {}) => ({
  jobId,
  discord: 'alexbuilds',
  mcName: 'AlexTheBuilder',
  email: 'alex@example.com',
  dob: dobFor(25),
  links: [],
  answers: answersFor(jobId),
  ...over,
});

async function fresh() {
  const j = new Jobs();
  await j.load(); // seeds the openings from JOBS the first time
  return j;
}

// ---------- the jobs themselves ----------

test('every job hands out a role that actually exists', () => {
  const ids = new Set(DEFAULT_ROLES.map((r) => r.id));
  for (const j of JOBS) assert.ok(ids.has(j.role), `${j.id} offers "${j.role}", which is not a role`);
});

test('a job that can see customer data is 18+, and the ones that cannot are not pretending to be', () => {
  const byId = Object.fromEntries(DEFAULT_ROLES.map((r) => [r.id, r]));
  const SEES_PEOPLE = ['users.view', 'billing.view', 'mail.read', 'moderation.view', 'security.view'];
  for (const j of JOBS) {
    const perms = byId[j.role].permissions || [];
    const sees = perms.some((p) => SEES_PEOPLE.includes(p));
    if (sees) assert.equal(j.minAge, 18, `${j.id} can see customer data, so it has to be 18+`);
  }
});

test('marketing and community are not quietly given the Support role', () => {
  const byId = Object.fromEntries(DEFAULT_ROLES.map((r) => [r.id, r]));
  for (const id of ['marketing', 'community']) {
    const j = JOBS.find((x) => x.id === id);
    const perms = byId[j.role].permissions || [];
    for (const nope of ['users.view', 'billing.view', 'mail.read', 'users.manage', 'moderation.act']) {
      assert.ok(!perms.includes(nope), `${id} must not come with ${nope}`);
    }
  }
  // Community does answer chats; marketing does not need even that.
  assert.ok((byId.community.permissions || []).includes('support.chat'));
  assert.ok(!(byId.marketing.permissions || []).includes('support.chat'));
});

test('the trial developer can read and run, but cannot change what outlives the trial', () => {
  const trial = DEFAULT_ROLES.find((r) => r.id === 'developer-trial').permissions;
  for (const yes of ['console.access', 'servers.viewAll', 'servers.operate', 'system.view', 'audit.view']) {
    assert.ok(trial.includes(yes), `a trial developer needs ${yes} to be useful`);
  }
  for (const no of ['servers.edit', 'servers.destroy', 'system.manage', 'site.publish', 'users.manage', 'users.roles']) {
    assert.ok(!trial.includes(no), `a developer on probation must not have ${no}`);
  }
});

test('the lead developer sits above developer and below admin, and cannot hand out roles or touch billing', () => {
  const lvl = (id) => DEFAULT_ROLES.find((r) => r.id === id).level;
  assert.ok(lvl('developer') < lvl('lead-developer'), 'lead is above developer');
  assert.ok(lvl('lead-developer') < lvl('admin'), 'and below admin');
  const lead = DEFAULT_ROLES.find((r) => r.id === 'lead-developer').permissions;
  for (const no of ['billing.manage', 'billing.view', 'roles.manage', 'users.roles', 'servers.destroy']) {
    assert.ok(!lead.includes(no), `a lead developer must not have ${no}`);
  }
  assert.ok(lead.includes('jobs.manage'), 'they hire developers, so they read applications');
});

// ---------- the bits of a form ----------

test('ages are whole years, and a birthday that has not happened yet does not count', () => {
  assert.equal(ageFrom('2000-11-01', Date.UTC(2026, 10, 20)), 26);
  assert.equal(ageFrom('2000-11-21', Date.UTC(2026, 10, 20)), 25, 'the day before their birthday');
  assert.equal(ageFrom('2000-11-20', Date.UTC(2026, 10, 20)), 26, 'on the day');
  assert.equal(ageFrom('not a date'), null);
});

test('Discord names: the modern kind, with old name#1234 converted rather than refused', () => {
  assert.equal(discordName('alexbuilds'), 'alexbuilds');
  assert.equal(discordName('@AlexBuilds'), 'alexbuilds');
  assert.equal(discordName('Alex#1234'), 'alex', 'the old format still gets people in');
  assert.equal(discordName('alex.builds_1'), 'alex.builds_1');
  for (const bad of ['', 'a', 'has spaces', 'alex..builds', 'way'.repeat(20), 'emoji\u{1F600}']) {
    assert.equal(discordName(bad), null, bad || '(empty)');
  }
});

test('links are recognised where we know them and still accepted where we do not', () => {
  assert.deepEqual(linkOf('https://github.com/alex'), { kind: 'github', label: 'GitHub', url: 'https://github.com/alex' });
  assert.equal(linkOf('linkedin.com/in/alex').kind, 'linkedin', 'a pasted link without https:// still works');
  assert.equal(linkOf('https://alex.dev/portfolio').kind, 'other');
  assert.equal(linkOf('https://www.github.com/alex/').url, 'https://github.com/alex', 'www and a trailing slash are tidied away');
  for (const bad of ['', 'not a link', 'javascript:alert(1)', 'mailto:alex@example.com', 'localhost']) {
    assert.equal(linkOf(bad), null, bad || '(empty)');
  }
});

// ---------- applying ----------

test('a complete application goes through and comes back with its state', async () => {
  const j = await fresh();
  const a = await j.apply(user(), form('support'), { now: NOW, accountAge: 25 });
  assert.equal(a.status, 'new');
  assert.equal(a.jobTitle, 'Support');
  assert.equal(a.role, 'staff');
  assert.equal(a.age, 25);
  assert.equal(j.forUser('u1').length, 1);
});

test('too young for the job is a refusal that says the age, not a generic error', async () => {
  const j = await fresh();
  await assert.rejects(
    () => j.apply(user(), form('support', { dob: dobFor(16) }), { now: NOW, accountAge: 16 }),
    (e) => /18 or older/.test(e.message) && /customer accounts/.test(e.message),
  );
  // The same person is old enough for the 16+ jobs.
  const ok = await j.apply(user(), form('marketing', { dob: dobFor(16) }), { now: NOW, accountAge: 16 });
  assert.equal(ok.status, 'new');
});

test('the date of birth here has to agree with the one on the account', async () => {
  const j = await fresh();
  await assert.rejects(
    () => j.apply(user(), form('support', { dob: dobFor(30) }), { now: NOW, accountAge: 15 }),
    (e) => e.code === 'DOB_MISMATCH',
  );
  // A year either way is fine: birthdays and timezones.
  const ok = await j.apply(user(), form('support', { dob: dobFor(25) }), { now: NOW, accountAge: 26 });
  assert.equal(ok.status, 'new');
});

test('an account with no birthday saved is not blocked, it is just taken at its word', async () => {
  const j = await fresh();
  const a = await j.apply(user(), form('support'), { now: NOW, accountAge: null });
  assert.equal(a.age, 25);
});

test('short answers are refused, and the message names the question', async () => {
  const j = await fresh();
  const answers = answersFor('developer');
  answers.built = 'I made a bot';
  await assert.rejects(
    () => j.apply(user(), form('developer', { answers }), { now: NOW, accountAge: 25 }),
    (e) => /something you built/i.test(e.message) && /at least/.test(e.message),
  );
});

test('a bad link stops the application rather than being silently dropped', async () => {
  const j = await fresh();
  await assert.rejects(
    () => j.apply(user(), form('support', { links: ['not a link'] }), { now: NOW, accountAge: 25 }),
    /not a link we can open/,
  );
});

test('two applications at once is the limit, and the same job twice is not allowed at all', async () => {
  const j = await fresh();
  await j.apply(user(), form('support'), { now: NOW, accountAge: 25 });
  await assert.rejects(() => j.apply(user(), form('support'), { now: NOW, accountAge: 25 }), /already applied/);
  await j.apply(user(), form('marketing'), { now: NOW, accountAge: 25 });
  await assert.rejects(() => j.apply(user(), form('security'), { now: NOW, accountAge: 25 }), new RegExp(`${MAX_OPEN_PER_USER} applications`));
});

test('after a decline there is a wait before applying for the same job again', async () => {
  const j = await fresh();
  const a = await j.apply(user(), form('support'), { now: NOW, accountAge: 25 });
  await j.setStatus(a, 'declined', 'dan');
  a.decidedAt = NOW;
  await assert.rejects(
    () => j.apply(user(), form('support'), { now: NOW + 86400000, accountAge: 25 }),
    (e) => /apply again in \d+ days?/.test(e.message),
  );
  const later = await j.apply(user(), form('support'), { now: NOW + (REAPPLY_DAYS + 1) * 86400000, accountAge: 25 });
  assert.equal(later.status, 'new');
});

test('a decline on one job does not block a different one', async () => {
  const j = await fresh();
  const a = await j.apply(user(), form('support'), { now: NOW, accountAge: 25 });
  await j.setStatus(a, 'declined', 'dan');
  a.decidedAt = NOW;
  const other = await j.apply(user(), form('marketing'), { now: NOW + 86400000, accountAge: 25 });
  assert.equal(other.jobId, 'marketing');
});

test('applications are rate limited per address', async () => {
  const j = await fresh();
  for (let i = 0; i < 5; i++) j.checkRate('203.0.113.1');
  assert.throws(() => j.checkRate('203.0.113.1'), /Try again in 15 minutes/);
  j.checkRate('203.0.113.2'); // somebody else is unaffected
});

// ---------- what staff see ----------

test('the triage list carries no date of birth, no email and no answers', async () => {
  const j = await fresh();
  await j.apply(user(), form('support'), { now: NOW, accountAge: 25 });
  const row = j.list()[0];
  for (const field of ['dob', 'age', 'email', 'answers', 'discord', 'notes']) {
    assert.equal(row[field], undefined, `${field} must not be in the list, only on the application you opened`);
  }
  assert.equal(row.links, 0, 'how many links, not what they are');
  assert.equal(row.username, 'alex');
});

test('opening one shows everything, including the job it was for', async () => {
  const j = await fresh();
  const a = await j.apply(user(), form('developer'), { now: NOW, accountAge: 25 });
  const full = j.full(a);
  assert.equal(full.dob, dobFor(25));
  assert.equal(full.job.title, 'Developer');
  assert.ok(full.answers.built.length > 0);
});

test('what the applicant sees about their own application never includes the staff notes', async () => {
  const j = await fresh();
  const a = await j.apply(user(), form('support'), { now: NOW, accountAge: 25 });
  await j.addNote(a, 'Weak on plugins, strong on tone', 'dan');
  const mine = j.mine(a);
  assert.equal(mine.status, 'new');
  assert.equal(mine.notes, undefined);
  assert.equal(JSON.stringify(mine).includes('Weak on plugins'), false);
});

test('the open list means new and being read, not everything ever', async () => {
  const j = await fresh();
  const a = await j.apply(user('u1'), form('support'), { now: NOW, accountAge: 25 });
  const b = await j.apply(user('u2', 'sam'), form('marketing'), { now: NOW, accountAge: 25 });
  await j.setStatus(a, 'declined', 'dan');
  assert.deepEqual(j.list({ status: 'open' }).map((x) => x.id), [b.id]);
  assert.equal(j.list({ status: 'all' }).length, 2);
  assert.equal(j.list({ status: 'declined' })[0].id, a.id);
  assert.equal(j.list({ jobId: 'marketing', status: 'all' }).length, 1);
});

test('the counts staff see add up', async () => {
  const j = await fresh();
  const a = await j.apply(user('u1'), form('support'), { now: NOW, accountAge: 25 });
  await j.apply(user('u2', 'sam'), form('marketing'), { now: NOW, accountAge: 25 });
  await j.setStatus(a, 'accepted', 'dan');
  assert.deepEqual(j.stats(), { new: 1, reading: 0, interview: 0, accepted: 1, declined: 0, total: 2 });
});

// ---------- the CV ----------

const pdf = (n = 400) => Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(n, 0x20)]);

test('a PDF is accepted and everything else is told what to do instead', () => {
  assert.equal(acceptCv(pdf(), 'cv.pdf').ok, true);
  // A .docx IS a zip, so it is refused by its bytes as well as by its name.
  const docx = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.alloc(100)]);
  const r = acceptCv(docx, 'cv.docx');
  assert.equal(r.ok, false);
  assert.match(r.message, /Export it as a PDF/);
  assert.match(r.message, /Word/);
});

test('a file named .pdf that is not one is refused, because the bytes decide', () => {
  const html = Buffer.from('<html><script>alert(1)</script></html>');
  assert.equal(acceptCv(html, 'cv.pdf').ok, false);
});

test('an empty or oversized CV is refused with the size in the message', () => {
  assert.equal(acceptCv(Buffer.alloc(0), 'cv.pdf').ok, false);
  const big = Buffer.concat([Buffer.from('%PDF-'), Buffer.alloc(6 * 1024 * 1024)]);
  const r = acceptCv(big, 'cv.pdf');
  assert.equal(r.ok, false);
  assert.match(r.message, /6\.0 MB/);
});

// ---------- the interview link ----------

test('a meeting link has to be from somewhere we would actually send someone', () => {
  for (const url of [
    'https://meet.google.com/abc-defg-hij',
    'https://zoom.us/j/1234567890',
    'https://teams.microsoft.com/l/meetup-join/x',
    'https://discord.gg/abcdef',
    'meet.google.com/abc-defg-hij',
  ]) {
    const r = meetLink(url);
    assert.equal(r.ok, true, url);
    assert.match(r.url, /^https:\/\//);
  }
  for (const bad of [
    '',
    'not a link',
    'http://meet.google.com/abc',          // not https
    'https://evil.example/join',           // somewhere else entirely
    'https://meet.google.com.evil.example/x',
    'https://user:pass@meet.google.com/x', // credentials in a link we would email out
    'javascript:alert(1)',
  ]) {
    const r = meetLink(bad);
    assert.equal(r.ok, false, bad || '(empty)');
    assert.ok(r.message.length > 10, bad);
  }
});

test('the provider is named, so the applicant knows what they are joining', () => {
  assert.equal(meetLink('https://meet.google.com/abc-defg-hij').provider, 'Google Meet');
  assert.equal(meetLink('https://zoom.us/j/1').provider, 'Zoom');
  assert.equal(meetLink('https://discord.gg/x').provider, 'Discord');
});

test('booking a call moves the application on and tells the applicant where and when', async () => {
  const j = await fresh();
  const a = await j.apply(user(), form('support'), { now: NOW, accountAge: 25 });
  const at = Date.now() + 2 * 86400000;
  const iv = await j.setInterview(a, { url: 'https://meet.google.com/abc-defg-hij', at, note: 'About 30 minutes.' }, 'dan');
  assert.equal(a.status, 'interview');
  assert.equal(iv.provider, 'Google Meet');
  const mine = j.mine(a);
  assert.equal(mine.interview.url, iv.url);
  assert.equal(mine.interview.note, 'About 30 minutes.');
  assert.equal(mine.interview.by, undefined, 'who booked it is ours, not theirs');
});

test('a call cannot be booked in the past or a decade out', async () => {
  const j = await fresh();
  const a = await j.apply(user(), form('support'), { now: NOW, accountAge: 25 });
  const url = 'https://meet.google.com/abc-defg-hij';
  await assert.rejects(() => j.setInterview(a, { url, at: Date.now() - 86400000 }, 'dan'), /already passed/);
  await assert.rejects(() => j.setInterview(a, { url, at: Date.now() + 400 * 86400000 }, 'dan'), /more than a year/);
  await assert.rejects(() => j.setInterview(a, { url, at: 0 }, 'dan'), /date and time/);
});

test('an application with a call booked still counts as open', async () => {
  const j = await fresh();
  const a = await j.apply(user(), form('support'), { now: NOW, accountAge: 25 });
  await j.setInterview(a, { url: 'https://zoom.us/j/1', at: Date.now() + 86400000 }, 'dan');
  assert.deepEqual(j.list({ status: 'open' }).map((x) => x.id), [a.id]);
  assert.equal(j.stats().interview, 1);
  // ...and it counts toward their two-at-a-time limit, so nobody applies for everything while
  // waiting on a call.
  await j.apply(user(), form('marketing'), { now: NOW, accountAge: 25 });
  await assert.rejects(() => j.apply(user(), form('security'), { now: NOW, accountAge: 25 }), /2 applications/);
});

test('the triage row says there is a CV and a call, without saying what is in either', async () => {
  const j = await fresh();
  const a = await j.apply(user(), form('support'), { now: NOW, accountAge: 25 });
  await j.setCv(a, { name: 'alex-cv.pdf', size: 90000 });
  await j.setInterview(a, { url: 'https://meet.google.com/abc-defg-hij', at: Date.now() + 86400000, note: 'secret plan' }, 'dan');
  const row = j.list()[0];
  assert.equal(row.cv, true);
  assert.equal(typeof row.interviewAt, 'number');
  assert.equal(JSON.stringify(row).includes('alex-cv.pdf'), false);
  assert.equal(JSON.stringify(row).includes('meet.google.com'), false);
  assert.equal(JSON.stringify(row).includes('secret plan'), false);
});

// ---------- managing the jobs on the page ----------

test('a job can be added, and it turns up on the public list', async () => {
  const j = await fresh();
  const o = await j.saveOpening({
    id: 'video-editor', title: 'Video editor', role: 'marketing', blurb: 'Cut our videos.',
    minAge: 16, questions: [{ id: 'reel', label: 'Link us something you cut', min: 20 }],
  }, 'dan');
  assert.equal(o.id, 'video-editor');
  assert.ok(j.publicOpenings().some((x) => x.id === 'video-editor'));
});

test('a job without a title, a blurb or a question is refused', async () => {
  const j = await fresh();
  const base = { id: 'x1', title: 'T', blurb: 'B', questions: [{ id: 'q', label: 'Q?', min: 0 }] };
  await assert.rejects(() => j.saveOpening({ ...base, id: '' }, 'dan'), /short id/);
  await assert.rejects(() => j.saveOpening({ ...base, title: '' }, 'dan'), /a title/);
  await assert.rejects(() => j.saveOpening({ ...base, blurb: '' }, 'dan'), /what the job is/i);
  await assert.rejects(() => j.saveOpening({ ...base, questions: [] }, 'dan'), /at least one question/);
});

test('a job with a number of places fills up and takes itself off the page', async () => {
  const j = await fresh();
  await j.saveOpening({
    id: 'one-only', title: 'One only', role: 'marketing', blurb: 'Just the one.', minAge: 16, spots: 1,
    questions: [{ id: 'why', label: 'Why?', min: 0 }],
  }, 'dan');
  const body = { jobId: 'one-only', discord: 'someone', mcName: 'Someone', email: 'a@b.co', dob: dobFor(20), links: [], answers: { why: 'because' } };

  const a = await j.apply(user('u1'), body, { now: NOW, accountAge: 20 });
  assert.ok(j.publicOpenings().some((x) => x.id === 'one-only'), 'still open with nobody accepted');
  await j.setStatus(a, 'accepted', 'dan');

  assert.ok(!j.publicOpenings().some((x) => x.id === 'one-only'), 'the place is gone, so the job is off the page');
  await assert.rejects(
    () => j.apply(user('u2', 'sam'), body, { now: NOW, accountAge: 20 }),
    /has been filled/,
  );
  const staffView = j.publicOpenings({ all: true }).find((x) => x.id === 'one-only');
  assert.equal(staffView.left, 0);
  assert.equal(staffView.open, false);
});

test('a job with no number of places stays until somebody closes it', async () => {
  const j = await fresh();
  await j.saveOpening({
    id: 'forever', title: 'Forever', role: 'marketing', blurb: 'Open-ended.', minAge: 16, spots: null,
    questions: [{ id: 'why', label: 'Why?', min: 0 }],
  }, 'dan');
  const body = { jobId: 'forever', discord: 'someone', mcName: 'Someone', email: 'a@b.co', dob: dobFor(20), links: [], answers: { why: 'because' } };
  const a = await j.apply(user('u1'), body, { now: NOW, accountAge: 20 });
  await j.setStatus(a, 'accepted', 'dan');
  assert.ok(j.publicOpenings().some((x) => x.id === 'forever'), 'accepting somebody does not close it');

  await j.saveOpening({ ...j.openingById('forever'), closed: true }, 'dan');
  assert.ok(!j.publicOpenings().some((x) => x.id === 'forever'));
  await assert.rejects(() => j.apply(user('u2', 'sam'), body, { now: NOW, accountAge: 20 }), /is closed/);
});

test('removing a job keeps the applications people already sent', async () => {
  const j = await fresh();
  const a = await j.apply(user(), form('support'), { now: NOW, accountAge: 25 });
  const r = await j.removeOpening('support', 'dan');
  assert.equal(r.applications, 1);
  assert.equal(j.applications.length, 1, 'their answers are not collateral damage');
  assert.equal(j.get(a.id).jobTitle, 'Support', 'and the application still says what it was for');
});

test('deleting an account takes its applications with it, and names their CVs', async () => {
  const j = await fresh();
  const a = await j.apply(user('u1'), form('support'), { now: NOW, accountAge: 25 });
  await j.setCv(a, { name: 'cv.pdf', size: 1000 });
  await j.apply(user('u2', 'sam'), form('marketing'), { now: NOW, accountAge: 25 });
  const ids = await j.removeUser('u1');
  assert.deepEqual(ids, [a.id], 'the ids come back so the files can go too');
  assert.equal(j.applications.length, 1);
  assert.deepEqual(await j.removeUser('u-nobody'), []);
});
