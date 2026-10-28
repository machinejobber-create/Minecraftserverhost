'use strict';
// The weekly updates page's data (src/updates.js): every week is well formed, and in order.
const test = require('node:test');
const assert = require('node:assert/strict');
const updates = require('../src/updates');
const seo = require('../src/seo');

const day = 86400000;

test('every week runs Monday to Sunday, newest first, with no gaps', () => {
  updates.WEEKS.forEach((w, i) => {
    const start = Date.parse(`${w.start}T12:00:00Z`);
    assert.equal(new Date(start).getUTCDay(), 1, `${w.start} is a Monday`);
    assert.equal(Date.parse(`${w.end}T12:00:00Z`) - start, 6 * day, `${w.start} is 7 days long`);
    const older = updates.WEEKS[i + 1];
    if (older) assert.equal(start - Date.parse(`${older.start}T12:00:00Z`), 7 * day, `no gap before ${w.start}`);
  });
});

test('every week has a title, a summary, and items that name who did them', () => {
  for (const w of updates.WEEKS) {
    assert.ok(w.title && w.title.length <= 70, w.start);
    assert.ok(w.summary && w.summary.length <= 230, w.start);
    let total = 0;
    for (const section of updates.SECTIONS) {
      for (const item of w[section] || []) {
        assert.equal(item.length, 2, `${w.start}: ${item[0]}`);
        assert.ok(item[0] && item[1], `${w.start}: ${item[0]}`);
        assert.doesNotMatch(item[0], /—/, 'no em dashes in customer copy');
        total++;
      }
    }
    assert.ok(total > 0, w.start);
  }
});

test('a week tells you who did what, most first', () => {
  const week = updates.get('2026-10-26');
  assert.equal(week.range, 'October 26 to November 1, 2026');
  assert.equal(week.people[0].name, 'Daniel');
  assert.deepEqual(week.people.map((p) => p.name).sort(), ['Daniel', 'Marko', 'Simon']);
  const total = week.sections.reduce((n, s) => n + s.items.length, 0);
  assert.equal(week.people.reduce((n, p) => n + p.count, 0), total);
  assert.deepEqual(week.sections.map((s) => s.id), ['added', 'changed', 'fixed', 'removed']);
});

test('a section with nothing in it is left out', () => {
  assert.deepEqual(updates.get('2026-09-28').sections.map((s) => s.id), ['added', 'fixed']);
});

test('an unknown week is not found', () => {
  assert.equal(updates.get('2026-01-01'), null);
  assert.equal(updates.get('__proto__'), null);
});

test('the sitemap lists the page and every week', () => {
  const xml = seo.sitemapXml('https://site.test', { weeks: updates.list() });
  assert.ok(xml.includes('<loc>https://site.test/updates</loc>'));
  for (const w of updates.WEEKS) assert.ok(xml.includes(`<loc>https://site.test/updates/${w.start}</loc>`), w.start);
});

test('a week\'s page says it is that week in search, not the main updates page', () => {
  const week = updates.get('2026-10-26');
  const html = seo.injectSeo('<html><head><title>x</title></head><body></body></html>', {
    base: 'https://site.test', path: '/updates', canonicalPath: `/updates/${week.slug}`, site: {}, plans: { plans: [] },
    post: { title: `${week.title} | Tree Host`, description: week.description, updated: week.end },
  });
  assert.ok(html.includes(`https://site.test/updates/${week.slug}"`));
  assert.ok(html.includes(week.title));
});
