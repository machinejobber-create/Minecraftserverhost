'use strict';
// Unit tests for the SEO surfaces around the Founding Lifetime row (node --test, zero deps).
// Run: node --test test/seo.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const seo = require('../src/seo');
const { Billing } = require('../src/billing');

store_quiet();
function store_quiet() {
  const store = require('../src/store');
  store.save = () => Promise.resolve();
  store.load = () => Promise.resolve(undefined);
}

const BASE = 'https://treehost.example';
const plans = (b) => b.publicPlans();

test('the public tour page has VideoObject metadata and image/video sitemap entries', () => {
  const html = seo.injectSeo('<html><head><title>x</title></head><body><video controls poster="/media/tree-host-tour.jpg"></video></body></html>', {
    base: BASE, path: '/tour',
  });
  assert.match(html, /<title>Watch the Tree Host Minecraft Server Hosting Tour<\/title>/);
  assert.match(html, /<meta name="keywords" content="Tree Host video, Tree Host tour, Minecraft server hosting video/);
  assert.match(html, /<meta property="og:video" content="https:\/\/treehost\.example\/media\/tree-host-tour\.mp4">/);
  const graph = JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1].replace(/\\u003c/g, '<'));
  const video = graph['@graph'].find((g) => g['@type'] === 'VideoObject');
  assert.equal(video.name, 'Tree Host Minecraft Server Hosting Tour');
  assert.equal(video.contentUrl, `${BASE}/media/tree-host-tour.mp4`);
  assert.deepEqual(video.thumbnailUrl, [`${BASE}/media/tree-host-tour.jpg`]);
  const xml = seo.sitemapXml(BASE);
  assert.match(xml, /xmlns:video="http:\/\/www\.google\.com\/schemas\/sitemap-video\/1\.1"/);
  assert.match(xml, /<video:content_loc>https:\/\/treehost\.example\/media\/tree-host-tour\.mp4<\/video:content_loc>/);
  assert.match(xml, /<image:loc>https:\/\/treehost\.example\/media\/tree-host-tour\.jpg<\/image:loc>/);
  assert.match(xml, /<loc>https:\/\/treehost\.example\/tour<\/loc>/);
  const staticXml = seo.sitemapXml(BASE, { slash: true });
  assert.match(staticXml, /<loc>https:\/\/treehost\.example\/tour\/<\/loc>/);
  assert.match(staticXml, /<video:content_loc>https:\/\/treehost\.example\/media\/tree-host-tour\.mp4<\/video:content_loc>/);
});

test('offers() emits the founding row as a one-time InStock offer', () => {
  const b = new Billing();
  b.testSite = true;
  const graph = JSON.parse(seo.injectSeo('<html><head><title>x</title></head></html>', {
    base: BASE, path: '/pricing', plans: plans(b),
  }).match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1].replace(/\\"/g, '"').replace(/\\u003c/g, '<'));
  const product = graph['@graph'].find((g) => g['@type'] === 'Product');
  const founding = product.offers.find((o) => o.name.startsWith('Founding Lifetime'));
  assert.ok(founding, 'founding offer present');
  assert.equal(founding.price, '199.00'); // seo's money format
  assert.equal(founding.priceCurrency, 'USD');
  assert.equal(founding.availability, 'https://schema.org/InStock');
  assert.equal(founding.priceSpecification, undefined); // one-time: no monthly billing spec
  // the monthly plans keep their UnitPriceSpecification
  const monthly = product.offers.find((o) => o.name.startsWith('Sapling'));
  assert.equal(monthly.priceSpecification.unitText, 'month');
});

test('a sold-out founding row emits schema.org/SoldOut', () => {
  const b = new Billing();
  b.testSite = true;
  process.env.TREEHOST_FOUNDING_CAP = '1';
  b.subs.push(makeSub(b, 'active'));
  const html = seo.injectSeo('<html><head><title>x</title></head></html>', { base: BASE, path: '/pricing', plans: plans(b) });
  const graph = JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1].replace(/\\"/g, '"').replace(/\\u003c/g, '<'));
  const founding = graph['@graph'].find((g) => g['@type'] === 'Product').offers.find((o) => o.name.startsWith('Founding Lifetime'));
  assert.equal(founding.availability, 'https://schema.org/SoldOut');
  delete process.env.TREEHOST_FOUNDING_CAP;
});

function makeSub(b, status) {
  const s = b.newSub({ id: 'u1' }, b.plan('founding-lifetime'));
  s.status = status;
  s.createdAt = Date.now();
  return s;
}

test('llmsTxt includes the founding line with the price and the "first 25" wording', () => {
  const b = new Billing();
  b.testSite = true;
  const txt = seo.llmsTxt(BASE, { plans: plans(b) });
  const section = txt.split('\n').slice(
    txt.split('\n').findIndex((l) => l.includes('Founding Lifetime (limited pre-launch offer)')) + 1,
  ).join('\n');
  assert.match(section, /\$199 once/);
  assert.match(section, /4 Minecraft servers with 4 GB each and 2 proxies/);
  assert.match(section, /priority support/);
  assert.match(section, /first 25 buyers only/); // the scarcity wording, straight from capTotal
  // and the sold-out state flips the plan row the pricing page (source of truth) renders from
  process.env.TREEHOST_FOUNDING_CAP = '1';
  b.subs.push(makeSub(b, 'active'));
  assert.equal(plans(b).plans.find((p) => p.founding).soldOut, true);
  delete process.env.TREEHOST_FOUNDING_CAP;
});

test('the Launchstag listing is in the brand links and what AI assistants read', () => {
  const url = 'https://launchstag.com/p/tool-1793649901692';
  assert.ok(seo.llmsTxt('https://site.test', { site: {}, plans: { plans: [] } }).includes(url));
});

// ----- pages whose text used to arrive only through JavaScript (src/prerender.js) -----
const prerender = require('../src/prerender');
const markdown = require('../public/markdown.js');
const fs = require('fs');
const path = require('path');
const shell = (f) => fs.readFileSync(path.join(__dirname, '..', 'public', f), 'utf8');

test('a blog post is its own canonical page, with its text, h1, Article schema and breadcrumbs in the HTML', () => {
  const post = { slug: 'how-much-ram', title: 'How Much RAM?', description: 'Exact numbers.', updated: '2026-10-22', body: [{ h2: 'Short answer' }, { p: '2 GB for <b>small</b> servers.' }], faq: [{ q: 'Is 2 GB enough?', a: 'Yes.' }] };
  let html = prerender.intoBlogShell(shell('blog.html'), prerender.blogPostHtml(post, [post, { slug: 'other', title: 'Other guide' }]), true);
  html = seo.injectSeo(html, { base: BASE, path: '/blog', canonicalPath: '/blog/how-much-ram', post: { ...post, crumbs: [['Blog', '/blog']] } });
  assert.match(html, /<link rel="canonical" href="https:\/\/treehost\.example\/blog\/how-much-ram">/);
  assert.match(html, /<main id="b-body" class="b-post" data-ssr="1"><article>/);
  assert.match(html, /<h1>How Much RAM\?<\/h1>/);
  assert.match(html, /2 GB for <b>small<\/b> servers\./);
  assert.match(html, /href="\/blog\/other">Other guide/); // links to the other guides
  const ld = JSON.parse(/<script type="application\/ld\+json">(.*?)<\/script>/.exec(html)[1].replace(/\u003c/g, '<'));
  const article = ld['@graph'].find((g) => g['@type'] === 'Article');
  assert.equal(article.mainEntityOfPage['@id'], `${BASE}/blog/how-much-ram#webpage`);
  assert.equal(article.datePublished, '2026-10-22');
  const crumbs = ld['@graph'].find((g) => g['@type'] === 'BreadcrumbList').itemListElement.map((i) => i.name);
  assert.deepEqual(crumbs, ['Tree Host', 'Blog', 'How Much RAM?']);
  assert.ok(ld['@graph'].some((g) => g['@type'] === 'FAQPage'));
});

test('help guides: their own address, title and TechArticle, the text from the Markdown, links between guides', () => {
  assert.deepEqual(seo.docFor('billing'), { id: 'billing', title: 'Billing', description: 'How plans, payments, codes and canceling work.' });
  assert.equal(seo.docFor('nope'), null);
  let html = prerender.helpHtml(shell('help.html'), 'fabric-mods', seo.DOCS);
  assert.match(html, /<article id="doc" data-ssr="fabric-mods"><h1 id="fabric-and-mods">Fabric and mods<\/h1>/);
  assert.match(html, /<div id="nav-links"><a class="doc" href="\/help\/getting-started">/);
  html = seo.injectSeo(html, { base: BASE, path: '/help.html', canonicalPath: '/help/fabric-mods', post: { title: 'Fabric and mods: Minecraft server guide | Tree Host Help', description: 'x', type: 'TechArticle', crumbs: [['Help', '/help.html']] } });
  assert.match(html, /<title>Fabric and mods: Minecraft server guide \| Tree Host Help<\/title>/);
  assert.match(html, /<link rel="canonical" href="https:\/\/treehost\.example\/help\/fabric-mods">/);
  assert.match(html, /"@type":"TechArticle"/);
  // A link to another guide in the Markdown goes to its address (the staff docs keep ?doc=).
  assert.match(markdown.render('See [billing](billing.md#refunds).'), /href="\/help\/billing#refunds"/);
  assert.match(markdown.render('See [billing](billing.md).', { docHref: (id) => `?doc=${id}` }), /href="\?doc=billing"/);
  markdown.render('', { docHref: (id) => `/help/${id}` }); // back to the default for the other tests
});

test('weekly updates: the week is in the page with its own h1', () => {
  const html = prerender.intoUpdatesShell(shell('updates.html'), prerender.weekHtml({ title: 'Modded servers', range: 'Oct 26 - Nov 1', summary: 'Forge arrived.', people: [{ name: 'Daniel', count: 3 }], sections: [{ id: 'added', items: [{ text: 'Forge <servers>', by: 'Daniel' }] }], newer: null, older: '2026-10-19' }), true);
  assert.match(html, /<main id="u-body" class="u-wrap u-post" data-ssr="1">/);
  assert.match(html, /<h1>Modded servers<\/h1>/);
  assert.match(html, /Forge &lt;servers&gt;/); // escaped
  assert.match(html, /href="\/updates\/2026-10-19">Older week/);
});

test('sitemap: guides at /help/<id>, no /help.html, and lastmod only where the date is known', () => {
  const xml = seo.sitemapXml(BASE, { posts: [{ slug: 'a', updated: '2026-10-22' }, { slug: 'b', updated: '2026-11-01' }], weeks: [{ slug: '2026-10-26', end: '2026-11-01' }], docDates: { billing: '2026-11-03' } });
  assert.match(xml, /<loc>https:\/\/treehost\.example\/help\/billing<\/loc><lastmod>2026-11-03<\/lastmod>/);
  assert.doesNotMatch(xml, /help\.html/);
  assert.match(xml, /<loc>https:\/\/treehost\.example\/blog<\/loc><lastmod>2026-11-01<\/lastmod>/); // the newest post
  assert.match(xml, /<loc>https:\/\/treehost\.example\/pricing<\/loc><changefreq>/); // no made-up date
});

test('llms.txt lists every blog post and the guides at their own addresses', () => {
  const txt = seo.llmsTxt(BASE, { posts: [{ slug: 'p1', title: 'Post one', description: 'd1' }, { slug: 'p2', title: 'Post two', description: 'd2' }] });
  assert.match(txt, /- \[Post one\]\(https:\/\/treehost\.example\/blog\/p1\): d1/);
  assert.match(txt, /- \[Post two\]\(https:\/\/treehost\.example\/blog\/p2\): d2/);
  assert.match(txt, /- \[Billing\]\(https:\/\/treehost\.example\/help\/billing\)/);
});
