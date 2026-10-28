'use strict';
// Staff hours (src/shifts.js): check in/out, the forgotten-check-out safety net, totals over a period, corrections.
// Run: node --test test/shifts.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const store = require('../src/store');
const { Shifts, MAX_HOURS, discordMessage } = require('../src/shifts');

store.save = () => Promise.resolve();
store.load = () => Promise.resolve(undefined);

const H = 3600000;
const alex = { id: 'u1', username: 'alex', role: 'staff' };

test('check in, refuse a second check-in, check out with a note', () => {
  const s = new Shifts();
  const a = s.checkIn(alex, 'chats');
  assert.throws(() => s.checkIn(alex), (e) => e.status === 409);
  const done = s.checkOut(alex, 'answered 3 chats');
  assert.equal(done.id, a.id);
  assert.equal(done.endNote, 'answered 3 chats');
  assert.throws(() => s.checkOut(alex), (e) => e.status === 409);
});

test('checking in and out need a real note, and a refusal changes nothing', () => {
  const s = new Shifts();
  const changed = [];
  s.hooks.changed = (sh, kind) => changed.push(kind);
  for (const note of [undefined, '', '   ', '.', 'ok', '\n\n']) {
    assert.throws(() => s.checkIn(alex, note), (e) => e.status === 400 && /working on/.test(e.message));
  }
  assert.equal(s.openFor(alex.id), null);
  assert.deepEqual(changed, []);
  const sh = s.checkIn(alex, 'support chats');
  for (const note of [undefined, '', '   ', '.']) {
    assert.throws(() => s.checkOut(alex, note), (e) => e.status === 400 && /what you did/.test(e.message));
  }
  assert.equal(sh.end, null); // still checked in
  assert.deepEqual(changed, ['in']);
  s.checkOut(alex, 'answered 3 chats');
  assert.deepEqual(changed, ['in', 'out']);
});

test('a shift closed by itself is reported too, once', () => {
  const s = new Shifts();
  const changed = [];
  s.hooks.changed = (sh, kind) => changed.push(kind);
  const sh = s.checkIn(alex, 'support chats');
  sh.start = Date.now() - (MAX_HOURS + 1) * H;
  s.autoClose();
  s.autoClose();
  assert.deepEqual(changed, ['in', 'auto']);
});

test('the Discord message says who, what and how long, and can never ping anyone', () => {
  const start = Date.UTC(2026, 10, 2, 12, 0);
  const shift = { username: 'alex_b', role: 'staff', start, end: start + 125 * 60000, startNote: '@everyone support chats', endNote: 'answered 3 chats' };
  const extras = { roleLabel: 'Support', onNow: 2, weekMs: 90 * 60000, headUrl: 'https://mc-heads.net/avatar/Alex/128', logoUrl: 'https://site.test/logo.png' };
  const value = (embed, name) => (embed.fields.find((f) => f.name.includes(name)) || {}).value;
  const unix = Math.floor(start / 1000);

  const checkIn = discordMessage(shift, 'in', extras);
  assert.deepEqual(checkIn.allowed_mentions, { parse: [] });
  assert.equal(checkIn.content, undefined);
  const inEmbed = checkIn.embeds[0];
  assert.match(inEmbed.title, /alex_b checked in/);
  assert.equal(value(inEmbed, 'Staff member'), '**alex\\_b**'); // shown as written, not in italics
  assert.equal(value(inEmbed, 'Role'), 'Support');
  assert.equal(value(inEmbed, 'Started'), `<t:${unix}:t> (<t:${unix}:R>)`);
  assert.equal(value(inEmbed, 'Working on'), '@everyone support chats');
  assert.equal(value(inEmbed, 'Staff on now'), '2');
  assert.equal(value(inEmbed, 'Last 7 days'), '1 h 30 m');
  assert.equal(inEmbed.thumbnail.url, extras.headUrl);
  assert.equal(inEmbed.author.icon_url, extras.logoUrl);
  assert.equal(inEmbed.timestamp, new Date(start).toISOString());

  const out = discordMessage(shift, 'out', extras).embeds[0];
  assert.match(out.title, /alex_b checked out/);
  assert.equal(value(out, 'Time worked'), '**2 h 05 m**');
  assert.equal(value(out, 'Started'), `<t:${unix}:t>`);
  assert.equal(value(out, 'Was working on'), '@everyone support chats');
  assert.equal(value(out, 'What they did'), 'answered 3 chats');
  assert.equal(out.timestamp, new Date(shift.end).toISOString());
  assert.match(discordMessage(shift, 'auto', extras).embeds[0].title, /didn't check out/);
});

test('the Discord message works with no extras, and stays inside Discord\'s limits', () => {
  const shift = { username: 'alex', role: 'staff', start: 1000, end: 2000, startNote: 'x'.repeat(300), endNote: 'y'.repeat(5000) };
  for (const kind of ['in', 'out', 'auto']) {
    const embed = discordMessage(shift, kind).embeds[0];
    assert.equal(embed.thumbnail, undefined);
    assert.equal(embed.author.icon_url, undefined);
    assert.ok(embed.fields.length <= 25);
    assert.ok(embed.fields.every((f) => f.value.length >= 1 && f.value.length <= 1024 && f.name.length <= 256));
    assert.ok(embed.title.length <= 256);
    const total = embed.title.length + (embed.description || '').length + embed.footer.text.length + embed.author.name.length
      + embed.fields.reduce((n, f) => n + f.name.length + f.value.length, 0);
    assert.ok(total <= 6000, `${kind}: ${total} characters`);
  }
});

test('a forgotten check-out closes at the limit, is flagged and tells hours managers', () => {
  const s = new Shifts();
  const notices = [];
  s.hooks.notice = (n) => notices.push(n);
  const sh = s.checkIn(alex, 'support chats');
  sh.start = Date.now() - (MAX_HOURS + 3) * H;
  const closed = s.autoClose();
  assert.equal(closed.length, 1);
  assert.equal(sh.end, sh.start + MAX_HOURS * H);
  assert.equal(sh.auto, true);
  assert.equal(notices[0].perm, 'hours.manage');
  assert.equal(s.autoClose().length, 0); // only once
});

test('totals count only the part of a shift inside the period', () => {
  const s = new Shifts();
  const now = Date.now();
  s.shifts.push({ id: 'a', userId: 'u1', username: 'alex', role: 'staff', start: now - 10 * H, end: now - 6 * H, edits: [] });
  const t = s.totals({ from: now - 8 * H, to: now });
  assert.equal(t[0].ms, 2 * H); // 4 h shift, 2 h of it after the period starts
});

test('corrections need a reason, valid times, and are kept on the shift', () => {
  const s = new Shifts();
  const sh = s.checkIn(alex, 'support chats');
  s.checkOut(alex, 'answered 3 chats');
  const now = Date.now();
  assert.throws(() => s.edit(sh.id, { start: now - 2 * H, end: now - H }, 'boss'), (e) => e.status === 400); // no reason
  assert.throws(() => s.edit(sh.id, { start: now - H, end: now - 2 * H, reason: 'x' }, 'boss'), (e) => e.status === 400); // end before start
  assert.throws(() => s.edit(sh.id, { start: now - 30 * H, end: now, reason: 'x' }, 'boss'), (e) => e.status === 400); // over 24 h
  s.edit(sh.id, { start: now - 2 * H, end: now - H, reason: 'forgot to check in' }, 'boss');
  assert.equal(sh.end - sh.start, H);
  assert.equal(sh.edits.length, 1);
  assert.equal(sh.edits[0].by, 'boss');
  const added = s.addManual(alex, { start: now - 26 * H, end: now - 25 * H, reason: 'no internet' }, 'boss');
  assert.match(added.edits[0].reason, /^Added afterwards/);
  assert.match(s.csv({ from: 0, to: Infinity }), /"alex","Support"/);
});
