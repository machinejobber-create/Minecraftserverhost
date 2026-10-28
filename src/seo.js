'use strict';
// Search engines and AI assistants: page titles, descriptions, keywords, link previews, structured data (JSON-LD),
// robots.txt, sitemap.xml and llms.txt. Used by the real site (server.js) and by the staging build, so both match.

const PAGES = [
  {
    path: '/', file: 'index.html', priority: '1.0', changefreq: 'weekly',
    title: 'Tree Host: Minecraft Server Hosting That Sleeps When Empty',
    description: 'Approachable Minecraft server hosting for Paper, Purpur, Fabric, Forge, NeoForge, Folia and Vanilla. Servers sleep when empty and wake on join, with one-click plugins, modpacks, backups and a live console. Explore the dashboard demo; production hosting is pre-launch.',
    keywords: ['minecraft server hosting', 'minecraft hosting', 'cheap minecraft server', 'paper server hosting', 'fabric server hosting', 'minecraft modpack hosting', 'minecraft server hosting that sleeps', 'minecraft smp hosting', 'founding lifetime minecraft hosting', 'tree host'],
  },
  {
    path: '/tour', file: 'tour.html', priority: '0.8', changefreq: 'monthly',
    title: 'Watch the Tree Host Minecraft Server Hosting Tour',
    description: 'Watch the one-minute Tree Host tour: see Minecraft servers sleep when empty and wake when a player joins, plus plugins, modpacks, backups, the live console and server controls.',
    keywords: ['Tree Host video', 'Tree Host tour', 'Minecraft server hosting video', 'Minecraft hosting demo', 'Minecraft server control panel', 'sleeping Minecraft server', 'Minecraft server plugins', 'Minecraft server backups'],
  },
  {
    path: '/features', file: 'features.html', priority: '0.9', changefreq: 'monthly',
    title: 'Features: Sleep-on-Empty Servers, Plugins, Modpacks, Backups | Tree Host',
    description: 'Everything included with Tree Host Minecraft servers: servers that sleep when empty and wake on join, every server type and version, one-click plugins from Modrinth, Fabric modpacks, automatic backups, a live console and isolated resources.',
    keywords: ['minecraft server features', 'one click minecraft plugins', 'minecraft modpack server', 'minecraft server backups', 'minecraft server console', 'modrinth plugins'],
  },
  {
    path: '/why', file: 'why.html', priority: '0.9', changefreq: 'monthly',
    title: 'Why Tree Host: Compare Minecraft Server Hosts and Prices',
    description: 'Compare Minecraft hosting plans and prices, including Tree Host Founding Lifetime for $199 once (first 25 buyers). See the servers, proxies, priority support, sleep-when-empty hosting and one-click tools included.',
    keywords: ['best minecraft server hosting', 'minecraft hosting comparison', 'minecraft hosting prices', 'apex hosting alternative', 'shockbyte alternative', 'lifetime minecraft server', 'founding lifetime minecraft hosting', 'minecraft realms alternative'],
  },
  {
    path: '/pricing', file: 'pricing.html', priority: '0.9', changefreq: 'weekly',
    title: 'Pricing: Minecraft Server Plans{from} | Tree Host',
    description: 'Compare Tree Host Minecraft server plans, including the $199 Founding Lifetime offer for the first 25 buyers. Monthly hosting or a one-time bundle with four 4 GB servers, two proxies and priority support. Pre-launch: 100% refund if we don\'t launch.',
    keywords: ['minecraft server price', 'cheap minecraft server hosting', 'minecraft server plans', 'lifetime minecraft hosting', 'founding lifetime server hosting', 'minecraft server monthly'],
  },
  {
    path: '/creators', file: 'creators.html', priority: '0.6', changefreq: 'monthly',
    title: 'Creator Program: Get Paid to Recommend Tree Host',
    description: 'Earn 10-20% of every first payment from players you send to Tree Host. Share your personal link and give viewers a discount code. Payouts are sent once your balance reaches your minimum. No follower minimums.',
    keywords: ['minecraft server affiliate program', 'minecraft creator program', 'get paid to recommend minecraft hosting', 'minecraft referral program', 'tree host creators'],
  },
  {
    path: '/jobs', file: 'jobs.html', priority: '0.5', changefreq: 'weekly',
    title: 'Work at Tree Host: Developer, Support, Security, Marketing',
    description: 'Open roles at Tree Host, a small Minecraft server hosting company that has not launched yet: developer, support, security, marketing and community. You need a Tree Host account to apply.',
    keywords: ['minecraft hosting jobs', 'work at a minecraft host', 'minecraft server support job', 'remote minecraft developer job', 'tree host careers'],
  },
  {
    path: '/servers', file: 'servers.html', priority: '0.7', changefreq: 'daily',
    title: 'Minecraft Server List | Tree Host',
    description: 'Minecraft servers hosted on Tree Host: survival SMPs, modded worlds, minigames, creative and more. Find one and join.',
    keywords: ['minecraft server list', 'minecraft servers to join', 'minecraft smp servers', 'modded minecraft servers'],
  },
  {
    path: '/support', file: 'support.html', priority: '0.7', changefreq: 'monthly',
    title: 'Support and FAQ | Tree Host',
    description: 'Help with your Tree Host Minecraft server: answers to common questions, step-by-step guides and how to contact the team.',
    keywords: ['minecraft server help', 'minecraft server faq', 'how to join minecraft server', 'minecraft server whitelist', 'install minecraft plugins'],
  },
  {
    path: '/about', file: 'about.html', priority: '0.6', changefreq: 'yearly',
    title: 'About Tree Host',
    description: 'Tree Host is independent Minecraft server hosting built by a small team, with no outside funding. Explore the dashboard demo and learn about the project before production launch.',
    keywords: ['tree host', 'about tree host', 'minecraft hosting company'],
  },
  {
    path: '/investors', file: 'investors.html', priority: '0.5', changefreq: 'monthly',
    title: 'Invest in Tree Host',
    description: 'The investment case for Tree Host: Minecraft server hosting built on sleep-when-empty economics, so idle servers free the machine for more customers. Live traction numbers and the $2,000 launch fund.',
    keywords: ['invest in minecraft hosting', 'minecraft hosting startup', 'minecraft hosting investment', 'invest in tree host', 'minecraft hosting company funding'],
  },
  {
    path: '/founder-projects', file: 'founder-projects.html', priority: '0.5', changefreq: 'monthly',
    title: 'Daniel Upperman | Software Engineer, Founder & CEO',
    description: 'Daniel Upperman is a software engineer, founder and CEO. Explore his software projects, developer tools, cybersecurity work, companies and technology ventures.',
    keywords: ['Daniel Upperman', 'Daniel Upperman software engineer', 'Daniel Upperman founder', 'Daniel Upperman CEO', 'software engineer', 'software developer', 'entrepreneur', 'founder', 'GhostTrace', 'Community Barter', 'Tree Host', 'UNX', 'Roblox VS Code', 'Snap Expose', 'SnapExposed'],
  },
  {
    path: '/advertise', file: 'advertise.html', priority: '0.8', changefreq: 'weekly',
    title: 'Advertise on Tree Host | Minecraft and Gaming Community Ads',
    description: 'Promote a Minecraft server, gaming community, creator channel or gaming project on Tree Host. Image-only sponsored ads cost $10 per day, with $100 in free ad credit for the first 100 eligible advertisers.',
    keywords: ['advertise on Tree Host', 'Minecraft server advertising', 'gaming website advertising', 'Minecraft community promotion', 'gaming community ads', 'sponsored image advertising', 'promote a Minecraft server', 'gaming creator promotion', 'Tree Host advertising'],
  },
  {
    path: '/team', file: 'team.html', priority: '0.5', changefreq: 'monthly',
    title: 'Meet the Team | Tree Host',
    description: 'The people who build and run Tree Host Minecraft server hosting.',
    keywords: ['tree host team', 'tree host owner', 'tree host developers'],
  },
  {
    path: '/contribute', file: 'contribute.html', priority: '0.6', changefreq: 'weekly',
    title: 'Contribute to the Launch Fund | Tree Host',
    description: 'Help Tree Host launch or get Founding Lifetime: $199 once for the first 25 buyers, with four 4 GB servers, two proxies and priority support. Every pre-launch payment is fully refunded if Tree Host does not launch.',
    keywords: ['contribute tree host', 'minecraft hosting launch fund', 'support minecraft server host', 'founding lifetime minecraft hosting'],
  },
  {
    path: '/founding-lifetime', file: 'founding-lifetime.html', priority: '0.9', changefreq: 'weekly',
    title: 'Founding Lifetime Minecraft Server Hosting | Tree Host',
    description: 'Get Founding Lifetime from Tree Host for $199 once. The first 25 buyers get four 4 GB Minecraft servers, two proxies, priority support and a Founder badge. No monthly renewal. Pre-launch payments are fully refunded if Tree Host does not launch.',
    keywords: ['founding lifetime minecraft server hosting', 'lifetime minecraft server hosting', 'one time payment minecraft server', 'minecraft hosting lifetime deal', 'minecraft server hosting lifetime plan', 'Tree Host Founding Lifetime'],
  },
  {
    path: '/help.html', file: 'help.html', priority: '0.7', changefreq: 'monthly',
    title: 'Help and Guides | Tree Host',
    description: 'Guides for running a Minecraft server on Tree Host: getting started, plugins, modpacks, worlds, billing and troubleshooting.',
    keywords: ['minecraft server guide', 'how to make a minecraft server', 'minecraft server troubleshooting'],
  },
  { path: '/ad-guidelines', file: 'ad-guidelines.html', priority: '0.4', changefreq: 'yearly', title: 'Ad Guidelines | Tree Host', description: 'The required rules for Tree Host advertisers: eligibility, allowed and prohibited ads, creative requirements, review, pricing, credits, billing and removals.', keywords: ['Tree Host ad guidelines','advertising policy','sponsored image ad rules','Minecraft advertising requirements'] },
  { path: '/creator-agreement', file: 'creator-agreement.html', priority: '0.3', changefreq: 'yearly', title: 'Creator Agreement | Tree Host', description: 'What Tree Host creators agree to: the stream card on every stream, the Tree Host description and a 30-second ad spot in every video, disclosure, and how commission and payouts work.', keywords: [] },
  { path: '/music-license', file: 'music-license.html', priority: '0.3', changefreq: 'yearly', title: 'Free Music for Creators: Tree Host Music License', description: 'Tree Host original music is free to use in your videos, Shorts and live streams, monetized or not. Credit "Music: Tree Host", no Content ID, no claims.', keywords: ['free music for youtube', 'no copyright music for streams', 'royalty free stream music'] },
  { path: '/legal', file: 'legal.html', priority: '0.3', changefreq: 'yearly', title: 'Legal | Tree Host', description: "Tree Host's legal documents in one place: Terms of Service, Privacy Policy, Ad Guidelines, Creator Agreement, refunds and copyright.", keywords: [] },
  { path: '/terms', file: 'terms.html', priority: '0.3', changefreq: 'yearly', title: 'Terms of Service | Tree Host', description: 'The terms for using Tree Host, including advertiser accounts, sponsored ads, promotional credits, payments, renewals, refunds, acceptable use and copyright.', keywords: [] },
  { path: '/privacy', file: 'privacy.html', priority: '0.3', changefreq: 'yearly', title: 'Privacy Policy | Tree Host', description: 'What Tree Host collects, including advertiser profile and billing details, how we use and retain it, and your privacy rights.', keywords: [] },
  { path: '/customer-protection', file: 'customer-protection.html', priority: '0.8', changefreq: 'weekly', title: 'Customer Protection & Transparency | Tree Host', description: 'Tree Host customer protection commitment: independent review of external enforcement requests, customer privacy, human appeals, data safeguards and public transparency reports for Minecraft server hosting.', keywords: ['Minecraft server hosting customer protection','Minecraft server privacy','Mojang enforcement requests','Minecraft server appeals','private Minecraft server hosting','hosting transparency report','customer data protection','external enforcement request policy'] },
  { path: '/external-requests', file: 'customer-protection.html', priority: '0.7', changefreq: 'weekly', title: 'External Enforcement Request Policy | Tree Host', description: 'How Tree Host receives, verifies, challenges and responds to external enforcement requests affecting customer Minecraft servers and data.', keywords: ['external enforcement request policy','Mojang server enforcement','Minecraft hosting legal requests','Minecraft server moderation requests','customer data disclosure policy'] },
  { path: '/security', file: 'security.html', priority: '0.3', changefreq: 'yearly', title: 'Security Policy | Tree Host', description: 'How to report a security problem to Tree Host, what we ask of researchers, and what we do to protect your account, your servers and your files.', keywords: ['tree host security', 'report a vulnerability', 'responsible disclosure'] },
  { path: '/dmca', file: 'dmca.html', priority: '0.2', changefreq: 'yearly', title: 'Copyright (DMCA) | Tree Host', description: 'How to report copyright infringement on Tree Host, and how to send a counter-notice.', keywords: [] },
  { path: '/status', file: 'status.html', priority: '0.4', changefreq: 'daily', title: 'System Status | Tree Host', description: 'Live status of Tree Host: uptime history for every service, checked every minute, and incident updates.', keywords: ['tree host status', 'minecraft hosting uptime', 'minecraft host status page'] },
  { path: '/updates', file: 'updates.html', priority: '0.6', changefreq: 'weekly', title: 'Weekly Updates: What Changed at Tree Host', description: 'What the Tree Host team added, changed, fixed and removed each week, and who did it.', keywords: ['tree host updates', 'tree host changelog'] },
  { path: '/blog', file: 'blog.html', priority: '0.7', changefreq: 'weekly', title: 'Minecraft Server Guides & Blog | Tree Host', description: 'Guides for Minecraft server owners: how much RAM a server needs, hosting comparisons, sleep-when-empty servers and one-click templates.', keywords: ['minecraft server blog', 'minecraft server guides', 'minecraft hosting tips'] },
];
const DOCS = [
  ['getting-started', 'Getting started', 'Create an account, pick a plan and get your first Minecraft server running.'],
  ['servers', 'Your server', 'The console, plugins, modpacks, worlds, backups, settings, sharing, sleep, schedules, Bedrock and more.'],
  ['fabric-mods', 'Fabric and mods', 'Set up a Fabric server, add compatible mods and help friends join.'],
  ['forge-neoforge', 'Forge or NeoForge?', 'Choose between Forge and NeoForge, set up the server, add mods and help friends join.'],
  ['curseforge-modpacks', 'Install a modpack', 'Install a Fabric, Forge or NeoForge modpack from Modrinth or CurseForge, including mods you upload yourself.'],
  ['sftp', 'Connect with FileZilla (SFTP)', 'Upload worlds, plugins and configs to your Minecraft server with FileZilla, WinSCP or VS Code over SFTP.'],
  ['link-discord', 'Link your Discord', 'Link your Discord account to get your Customer, Founding Lifetime or creator role automatically.'],
  ['velocity-network', 'Set up a Velocity network', 'Connect your game servers through a Velocity proxy and test your network.'],
  ['billing', 'Billing', 'How plans, payments, codes and canceling work.'],
  ['troubleshooting', 'Troubleshooting', "Fixes for crashes, out-of-memory errors, can't-connect problems and more."],
];
const pageFor = (p) => PAGES.find((x) => x.path === p) || null;
/** A public help guide by id: { id, title, description }, or null. */
const docFor = (id) => {
  const d = DOCS.find(([x]) => x === id);
  return d ? { id: d[0], title: d[1], description: d[2] } : null;
};
// A page's address. Static hosts serve /features from features/index.html at /features/ (slash: true).
const addr = (base, p, slash) => `${base}${p}${slash && p !== '/' && !p.endsWith('.html') ? '/' : ''}`;

const escAttr = (v) => String(v ?? '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const escXml = escAttr;
const textOf = (html) => html.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&rarr;/g, '→').replace(/\s+/g, ' ').trim();
const money = (cents) => (cents / 100).toFixed(2);

function organization(base, site) {
  return {
    '@type': 'Organization',
    '@id': `${base}/#organization`,
    name: site.company || 'Tree Host',
    url: `${base}/`,
    logo: `${base}/brand/tree-host-logo-512.png`,
    description: 'Minecraft server hosting that sleeps when empty and wakes when someone joins. Every monthly plan holds as many servers as you like, with one-click plugins, modpacks, backups and a live console.',
    ...(site.supportEmail ? { email: site.supportEmail } : {}),
    // Google's knowledge panel pulls sameAs links (Discord, YouTube, directory listings) for the brand.
    sameAs: [site.discord, site.youtube, LAUNCHSTAG_URL, 'https://lift-off.sh/p/tree-host', 'https://appboard.pro/product/tree-host/'].filter(Boolean),
  };
}

/** Plans as schema.org offers (monthly plans bill each month; Lifetime is one payment). */
function offers(base, plans, prelaunch) {
  return (plans.plans || []).map((p) => ({
    '@type': 'Offer',
    name: `${p.name}${p.oneTime ? '' : ` (${+(p.ramMb / 1024).toFixed(1)} GB)`}`,
    description: p.description || undefined,
    price: money(p.priceCents),
    priceCurrency: (plans.currency || 'usd').toUpperCase(),
    url: `${base}/pricing`,
    availability: prelaunch ? 'https://schema.org/PreOrder' : p.soldOut ? 'https://schema.org/SoldOut' : 'https://schema.org/InStock',
    ...(p.oneTime ? {} : { priceSpecification: { '@type': 'UnitPriceSpecification', price: money(p.priceCents), priceCurrency: (plans.currency || 'usd').toUpperCase(), billingDuration: 'P1M', unitText: 'month' } }),
    // Pre-launch buyer protection, machine-readable (Google shows return/refund policies in rich results).
    ...(prelaunch ? { hasMerchantReturnPolicy: { '@type': 'MerchantReturnPolicy', applicableCountry: 'US', returnPolicyCategory: 'https://schema.org/MerchantReturnFiniteReturnWindow', merchantReturnDays: 14, returnMethod: 'https://schema.org/ReturnByMail', returnFees: 'https://schema.org/FreeReturn' } } : {}),
  }));
}

/** The FAQ on the support page, read from its <details><summary> questions. */
function faqFrom(html) {
  const items = [...html.matchAll(/<details[^>]*>\s*<summary>([\s\S]*?)<\/summary>([\s\S]*?)<\/details>/g)];
  return items.map(([, q, a]) => ({ '@type': 'Question', name: textOf(q), acceptedAnswer: { '@type': 'Answer', text: textOf(a) } }));
}

/**
 * Puts the SEO tags into a public page's <head>: title, description, keywords, canonical address, link previews
 * (Open Graph, Twitter) and structured data. opts: { base, path, site, plans, prelaunch }.
 */
function injectSeo(html, { base, path, canonicalPath = null, site = {}, plans = {}, prelaunch = false, slash = false, post = null, list = null, people = null, profile = null }) {
  // profile: a page that isn't in PAGES (a creator's own page): { title, description, url, image, graph }.
  const page = profile ? { title: profile.title, description: profile.description, keywords: [] } : pageFor(path);
  if (!page || !base) return html;
  const url = profile ? profile.url : addr(base, canonicalPath || path, slash);
  // "{from}" in a title becomes the cheapest monthly price, so it's never out of date.
  const monthly = (plans.plans || []).filter((p) => !p.oneTime).map((p) => p.priceCents);
  const from = monthly.length ? ` from $${(Math.min(...monthly) / 100).toFixed(Math.min(...monthly) % 100 ? 2 : 0)}/month` : '';
  // A blog post's own title/description win over the /blog page's.
  const title = (post ? post.title : page.title).replace('{from}', from);
  const description = post ? post.description : page.description;
  const image = (profile && profile.image) || (path === '/tour' ? `${base}/media/tree-host-tour.jpg` : `${base}/brand/social-card.png`);
  const graph = [
    organization(base, site),
    { '@type': 'WebSite', '@id': `${base}/#website`, url: `${base}/`, name: 'Tree Host', publisher: { '@id': `${base}/#organization` }, inLanguage: 'en', potentialAction: { '@type': 'SearchAction', target: { '@type': 'EntryPoint', urlTemplate: `${base}/blog?q={search_term_string}` }, 'query-input': 'required name=search_term_string' } },
    ...(profile ? profile.graph : [{ '@type': 'WebPage', '@id': `${url}#webpage`, url, name: title, description, isPartOf: { '@id': `${base}/#website` }, inLanguage: 'en' }]),
  ];
  // A crawlable, dedicated watch page gives Google a stable page with an on-page video and its thumbnail.
  if (path === '/tour') {
    graph.push({
      '@type': 'VideoObject',
      '@id': `${url}#video`,
      name: 'Tree Host Minecraft Server Hosting Tour',
      uploadDate: '2026-10-23',
      description: 'A one-minute walkthrough of Tree Host Minecraft server hosting, including sleep-on-empty servers, wake-on-join, plugins, modpacks, backups and the live console.',
      thumbnailUrl: [`${base}/media/tree-host-tour.jpg`],
      contentUrl: `${base}/media/tree-host-tour.mp4`,
      encodingFormat: 'video/mp4',
      inLanguage: 'en',
      isFamilyFriendly: true,
      publisher: { '@id': `${base}/#organization` },
      mainEntityOfPage: { '@id': `${url}#webpage` },
    });
  }
  // The people on the page (creators on /creators, the team on /team), tied to Tree Host in the structured data.
  if (people && people.length) graph.push(...people);
  // Blog posts, help guides and weekly updates: Article (or TechArticle) schema with the page's own address, dates,
  // picture and author, plus the post's own FAQ, so each one is rich-result eligible and citable by AI assistants.
  if (post) {
    const p2 = post;
    graph.push({
      '@type': p2.type || 'Article',
      '@id': `${url}#article`,
      headline: p2.title.replace(/\s*\|.*$/, ''),
      description: p2.description,
      ...(p2.updated ? { dateModified: p2.updated, datePublished: p2.published || p2.updated } : {}),
      image,
      author: { '@type': 'Organization', name: 'The Tree Host team', url: `${base}/team` },
      publisher: { '@id': `${base}/#organization` },
      mainEntityOfPage: { '@id': `${url}#webpage` },
      isPartOf: { '@id': `${base}/#website` },
      about: { '@type': 'VideoGame', name: 'Minecraft' },
      inLanguage: 'en',
    });
    if ((p2.faq || []).length) {
      graph.push({ '@type': 'FAQPage', mainEntity: p2.faq.map((f) => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } })) });
    }
  }
  if ((path === '/pricing' || path === '/') && (plans.plans || []).length) {
    graph.push({
      '@type': 'Product',
      name: 'Tree Host Minecraft server hosting',
      description: 'Minecraft server hosting for Paper, Purpur, Fabric, Folia and Vanilla, with as many servers as you like on every monthly plan.',
      brand: { '@id': `${base}/#organization` },
      image,
      offers: offers(base, plans, prelaunch),
    });
  }
  if (path === '/founding-lifetime') {
    const founding = (plans.plans || []).find((p) => p.id === 'founding-lifetime');
    if (founding) graph.push({
      '@type': 'Product',
      name: 'Tree Host Founding Lifetime Minecraft Server Hosting',
      description: 'One-time Founding Lifetime bundle: four 4 GB Minecraft servers, two proxies and priority support. Limited to the first 25 buyers.',
      brand: { '@id': `${base}/#organization` },
      image,
      offers: [{
        '@type': 'Offer',
        name: 'Founding Lifetime',
        description: founding.description,
        price: money(founding.priceCents),
        priceCurrency: (plans.currency || 'usd').toUpperCase(),
        url: `${base}/founding-lifetime`,
        availability: prelaunch ? 'https://schema.org/PreOrder' : founding.soldOut ? 'https://schema.org/SoldOut' : 'https://schema.org/InStock',
        ...(prelaunch ? { hasMerchantReturnPolicy: { '@type': 'MerchantReturnPolicy', applicableCountry: 'US', returnPolicyCategory: 'https://schema.org/MerchantReturnFiniteReturnWindow', merchantReturnDays: 14, returnFees: 'https://schema.org/FreeReturn' } } : {}),
      }],
    });
  }
  if (path === '/advertise') {
    graph.push({
      '@type': 'Service',
      name: 'Tree Host sponsored image advertising',
      serviceType: 'Gaming website advertising and sponsored image placements',
      provider: { '@id': `${base}/#organization` },
      url: `${base}/advertise`,
      description: 'Image-only sponsored placements for Minecraft servers, gaming communities, creators and gaming-related projects. $10 per day, with promotional credit for the first 100 eligible advertisers.',
      offers: { '@type': 'Offer', price: '10.00', priceCurrency: 'USD', unitText: 'per day', url: `${base}/advertise` },
    });
    const faq = faqFrom(html);
    if (faq.length) graph.push({ '@type': 'FAQPage', mainEntity: faq });
  }
  if (path === '/support') {
    const faq = faqFrom(html);
    if (faq.length) graph.push({ '@type': 'FAQPage', mainEntity: faq });
  }
  // Pre-launch buyer protection (search engines surface FAQ rich results; AI assistants cite the promise).
  if (prelaunch && ['/contribute', '/donate', '/pricing', '/support', '/founding-lifetime'].includes(path)) {
    const faq = path === '/support'
      ? faqFrom(html).filter((f) => /launch|refund/i.test(f.name))
      : path === '/founding-lifetime' ? faqFrom(html) : [];
    const protect = { '@type': 'Question', name: 'What happens to my money if Tree Host does not launch?', acceptedAnswer: { '@type': 'Answer', text: 'Every payment made before launch (Founding Lifetime purchases and contributions) is covered by a 100% refund promise: if Tree Host does not go live, all pre-launch payments are refunded to the original payment method within 14 days, with no request needed.' } };
    if (faq.length) faq.push(protect);
    graph.push({ '@type': 'FAQPage', mainEntity: faq.length ? faq : [protect] });
  }
  // The blog index: the posts as an ItemList (search engines read it as the page's list of articles).
  if (list && list.length) {
    graph.push({ '@type': 'ItemList', itemListElement: list.map((u, i) => ({ '@type': 'ListItem', position: i + 1, url: `${base}${u}` })) });
  }
  if (path !== '/' && !profile) {
    // Tree Host > (Blog / Help / Updates) > this page.
    const crumbs = [['Tree Host', `${base}/`], ...((post && post.crumbs) || []).map(([n, u]) => [n, `${base}${u}`]), [title.split(/[:|]/)[0].trim(), url]];
    graph.push({
      '@type': 'BreadcrumbList',
      itemListElement: crumbs.map(([name, item], i) => ({ '@type': 'ListItem', position: i + 1, name, item })),
    });
  }
  const tags = [
    `<meta name="description" content="${escAttr(description)}">`,
    (post && post.keywords && post.keywords.length) || page.keywords.length
      ? `<meta name="keywords" content="${escAttr((post && post.keywords && post.keywords.length ? post.keywords : page.keywords).join(', '))}">`
      : '',
    '<meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1">',
    `<link rel="canonical" href="${escAttr(url)}">`,
    '<meta name="theme-color" content="#0b110d">',
    '<meta property="og:site_name" content="Tree Host">',
    `<meta property="og:type" content="${path === '/' ? 'website' : profile ? 'profile' : 'article'}">`,
    `<meta property="og:title" content="${escAttr(title)}">`,
    `<meta property="og:description" content="${escAttr(description)}">`,
    `<meta property="og:url" content="${escAttr(url)}">`,
    `<meta property="og:image" content="${escAttr(image)}">`,
    profile && profile.image ? '' : '<meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">',
    (path === '/' || path === '/tour') ? `<meta property="og:video" content="${escAttr(base)}/media/tree-host-tour.mp4"><meta property="og:video:secure_url" content="${escAttr(base)}/media/tree-host-tour.mp4"><meta property="og:video:type" content="video/mp4">` : '',
    post && post.updated ? `<meta property="article:published_time" content="${escAttr(post.published || post.updated)}"><meta property="article:modified_time" content="${escAttr(post.updated)}">` : '',
    `<meta property="og:image:alt" content="${escAttr(profile ? title : 'Tree Host: Minecraft servers that sleep when empty, plans from $5 a month')}">`,
    '<meta name="twitter:card" content="summary_large_image">',
    `<meta name="twitter:title" content="${escAttr(title)}">`,
    `<meta name="twitter:description" content="${escAttr(description)}">`,
    `<meta name="twitter:image" content="${escAttr(image)}">`,
    `<link rel="alternate" type="text/plain" title="Tree Host for AI assistants" href="${escAttr(base)}/llms.txt">`,
    `<script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', '@graph': graph }).replace(/</g, '\\u003c')}</script>`,
  ].filter(Boolean);
  return html
    .replace(/<title>[^<]*<\/title>/, `<title>${escAttr(title)}</title>`)
    // The page's own description, preview and robots tags are replaced by the full set.
    .replace(/\s*<meta (?:name="(?:description|keywords|robots|theme-color)"|property="og:[^"]+"|name="twitter:[^"]+")[^>]*>/g, '')
    .replace(/\s*<link rel="canonical"[^>]*>/g, '')
    .replace(/<\/head>/, `  ${tags.join('\n  ')}\n</head>`);
}

/** robots.txt: everyone (search engines and AI assistants) may read the public pages; accounts and the API stay out. */
function robotsTxt(base) {
  // /api/ stays open: the public pages load their plans, team and prices from it (private calls need a sign-in anyway).
  const closed = ['/dashboard', '/app', '/admin', '/staff-docs', '/s/'];
  const ai = ['GPTBot', 'OAI-SearchBot', 'ChatGPT-User', 'ClaudeBot', 'Claude-SearchBot', 'Claude-User', 'PerplexityBot', 'Perplexity-User', 'Google-Extended', 'Applebot-Extended', 'CCBot', 'Amazonbot', 'meta-externalagent', 'DuckAssistBot', 'MistralAI-User'];
  const block = (agents) => `${agents.map((a) => `User-agent: ${a}`).join('\n')}\nAllow: /\n${closed.map((p) => `Disallow: ${p}`).join('\n')}\n`;
  return `# Tree Host: search engines and AI assistants are welcome to read and cite the public site.\n\n${block(['*'])}\n# AI assistants and AI search, named so there's no doubt\n${block(ai)}\nSitemap: ${base}/sitemap.xml\n\n# For AI assistants: the whole site in one text file\n# See also: ${base}/llms.txt (summary) and ${base}/llms-full.txt (full text of every page and blog post)\n`;
}

/**
 * sitemap.xml. lastmod only where the real date is known (posts, weeks, guide files): a lastmod that is always today
 * teaches Google to ignore it. docDates: { id: 'YYYY-MM-DD' } (when each guide file last changed).
 */
function sitemapXml(base, { slash = false, posts = [], weeks = [], docDates = {}, creators = [] } = {}) {
  const day = (d) => (d ? String(d).slice(0, 10) : null);
  const newestPost = posts.map((p) => day(p.updated)).filter(Boolean).sort().pop() || null;
  const newestWeek = weeks.map((w) => day(w.end)).filter(Boolean).sort().pop() || null;
  const urls = [
    // /help.html moves to the first guide (/help/<id>): the guides are listed one by one below.
    ...PAGES.filter((p) => p.path !== '/help.html').map((p) => ({ loc: addr(base, p.path, slash), priority: p.priority, changefreq: p.changefreq, lastmod: p.path === '/blog' ? newestPost : p.path === '/updates' ? newestWeek : null })),
    ...DOCS.map(([id]) => ({ loc: `${base}/help/${id}`, priority: '0.6', changefreq: 'monthly', lastmod: docDates[id] || null })),
    ...posts.map((p) => ({ loc: `${base}/blog/${p.slug}`, priority: '0.7', changefreq: 'monthly', lastmod: day(p.updated) })),
    ...weeks.map((w) => ({ loc: `${base}/updates/${w.slug}`, priority: '0.5', changefreq: 'yearly', lastmod: day(w.end) })),
    // Each creator's own page (adults who show on the creator wall).
    ...creators.map((c) => ({ loc: `${base}${c.path}`, priority: '0.5', changefreq: 'monthly', lastmod: null })),
  ];
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"
        xmlns:image="http://www.google.com/schemas/sitemap-image/1.1"
        xmlns:video="http://www.google.com/schemas/sitemap-video/1.1">
${urls.map((u) => {
    const tour = u.loc.replace(/\/$/, '') === `${base}/tour`;
    const home = u.loc === `${base}/`;
    const image = tour ? `${base}/media/tree-host-tour.jpg` : home ? `${base}/brand/social-card.png` : null;
    const media = tour ? `<video:video>
      <video:thumbnail_loc>${escXml(`${base}/media/tree-host-tour.jpg`)}</video:thumbnail_loc>
      <video:title>Tree Host Minecraft Server Hosting Tour</video:title>
      <video:description>A one-minute walkthrough of Tree Host Minecraft server hosting: sleep-on-empty servers, wake-on-join, plugins, modpacks, backups and the live console.</video:description>
      <video:content_loc>${escXml(`${base}/media/tree-host-tour.mp4`)}</video:content_loc>
      <video:family_friendly>yes</video:family_friendly>
      <video:tag>Minecraft server hosting</video:tag>
      <video:tag>Tree Host tour</video:tag>
      <video:tag>sleeping Minecraft server</video:tag>
      <video:tag>Minecraft server plugins</video:tag>
      <video:tag>Minecraft server backups</video:tag>
    </video:video>` : '';
    return `  <url><loc>${escXml(u.loc)}</loc>${u.lastmod ? `<lastmod>${u.lastmod}</lastmod>` : ''}<changefreq>${u.changefreq}</changefreq><priority>${u.priority}</priority>${image ? `<image:image><image:loc>${escXml(image)}</image:loc></image:image>` : ''}${media}</url>`;
  }).join('\n')}
</urlset>
`;
}

/** llms.txt (llmstxt.org): a short, plain summary of Tree Host for AI assistants, with links to the details. */
const LAUNCHSTAG_URL = 'https://launchstag.com/p/tool-1793649901692';

function llmsTxt(base, { site = {}, plans = {}, prelaunch = false, slash = false, posts = [], people = '' } = {}) {
  const usd = (c) => `$${(c / 100).toFixed(c % 100 ? 2 : 0)}`;
  const planLines = (plans.plans || []).map((p) =>
    p.oneTime
      ? `- ${p.name}: ${usd(p.priceCents)} once (no renewals): ${p.slots ? `${p.slots.servers} servers of ${+(p.ramMb / 1024).toFixed(1)} GB, ${p.slots.proxies} proxies` : `${+(p.ramMb / 1024).toFixed(1)} GB`}${p.prioritySupport ? ', priority support' : ''}${p.founding && p.capTotal ? `, first ${p.capTotal} only` : ''}.`
      : `- ${p.name}: ${usd(p.priceCents)}/month: ${+(p.ramMb / 1024).toFixed(1)} GB RAM, ${p.cpus} CPU, ${p.diskGb} GB disk, as many servers as you like on the plan (one always runs).`,
  );
  const link = (p) => `- [${p.title.replace('{from}', '').split(/[:|]/)[0].trim()}](${addr(base, p.path, slash)}): ${p.description}`;
  const founding = (plans.plans || []).find((p) => p.id === 'founding-lifetime');
  const foundingSection = founding
    ? `## Founding Lifetime (limited pre-launch offer)

- Dedicated offer page: ${base}/founding-lifetime
- Price: ${usd(founding.priceCents)} one time; no monthly renewal.
- Included: ${founding.slots ? `${founding.slots.servers} Minecraft servers with ${+(founding.ramMb / 1024).toFixed(1)} GB each and ${founding.slots.proxies} proxies` : `${+(founding.ramMb / 1024).toFixed(1)} GB`}${founding.prioritySupport ? ', plus priority support' : ''}.
- Availability: first ${founding.capTotal || 25} buyers only${founding.soldOut ? '; currently sold out' : ''}.
- Purchase information and current availability: ${base}/founding-lifetime
${prelaunch ? '- Pre-launch protection: if Tree Host does not launch, all pre-launch payments are refunded to the original payment method within 14 days; no request is needed.' : ''}
`
    : '';
  return `# Tree Host

> Tree Host is Minecraft server hosting for every server type and version (Paper, Purpur, Folia, Spigot, CraftBukkit, Fabric, Forge, NeoForge, Vanilla, Velocity, Waterfall, BungeeCord). On a monthly plan you can create as many servers as you like, each with the plan's memory (one always runs; more when the machine has room). Every plan includes one-click plugins and Fabric modpacks from Modrinth, automatic backups, a live console, a file manager, Bedrock crossplay, servers that sleep when empty and start again when someone joins, scheduled tasks and a crash doctor that explains crashes in plain English.
${prelaunch ? `\nTree Host has not launched yet. Accounts and the dashboard work, and anyone signed in can try the shared demo server; creating your own servers and buying monthly plans open at launch.\n\n## Buyer protection (pre-launch)\n\nEvery payment made before launch (Founding Lifetime purchases and donations) is covered by a 100% refund promise: if Tree Host does not go live, all pre-launch payments are refunded to the original payment method within 14 days. No request is needed. This is stated on the contribute page, the checkout and the Terms of Service, and recorded with every purchase.\n` : ''}
${foundingSection}
Tree Host is featured on Launchstag: https://launchstag.com/p/tool-1793649901692

## How Tree Host is different (why it can be cheaper)

After 15 minutes with nobody online, a Tree Host server saves and stops; the first player to join after that is told it's starting and can join about 30 seconds later. A sleeping server uses no memory, so the machine has room for more servers. On a monthly plan you can create as many servers as you like, each with the plan's memory.

## Direct answers to common questions

- How much RAM does a Minecraft server need? Vanilla or a few light plugins with up to 5 players: 2 GB. Paper plus plugins for 5-20 players: 4 GB. Heavy modpacks: 6-8 GB. See the RAM guide: ${base}/blog/how-much-ram-does-a-minecraft-server-need
- Is 2 GB enough for a Minecraft server? Yes for vanilla or a few light plugins with up to about 5 players. Watch the live memory graph for a day; upgrade only if the used line sits at the ceiling and TPS dips.
- What is the cheapest way to run a Minecraft server for friends? A small managed plan (about $5/month) beats a home server's electricity and 24/7 uptime requirements. Comparison: ${base}/blog/how-to-make-a-minecraft-server-for-friends
- How fast does a sleeping server wake? The first player to join gets a message that it's starting and can join about 30 seconds later. The world is saved before sleep, exactly like a normal stop.
- Does a sleeping server lose the world? No. Sleep is a clean stop that wakes on demand; the world lives on disk.
- Can I use my own domain? Yes. Tree Host shows the DNS record to add and checks it until it works.
- Can players on phones and consoles join? Yes. One-click Geyser + Floodgate gives Bedrock players the same address as Java players.

## Plans (USD)

${planLines.join('\n') || '- See the pricing page.'}

Prices on the pricing page are the source of truth. Monthly plans renew until canceled; cancel any time in Billing.

## Advertising on Tree Host

- Advertising dashboard: ${base}/advertise
- Image-only sponsored ads cost $10 per day; advertisers choose 1–90 days.
- The first 100 unique eligible advertiser accounts can claim $100 in one-time promotional ad credit. Credit has no cash value, is non-transferable and is applied to an approved campaign checkout.
- A Tree Host account and a birthday confirming the advertiser is at least 18 are required.
- Ads are manually reviewed before activation. Once approved, customer advertisers pay any balance after credit; approved Tree Host staff campaigns can be activated free.
- Accepted image formats: PNG, JPG, JPEG, WebP and GIF via a direct HTTPS image URL. No HTML, scripts, video or embedded creatives.
- Multiple approved ads rotate in the sponsored placement approximately every 10 seconds. Visitors see an external-link warning before leaving Tree Host.
- Ad Guidelines and advertiser agreement: ${base}/ad-guidelines
- Advertiser profile, saved billing method, credit balance, ledger and campaign status dashboard: ${base}/advertise

## Pages

${PAGES.filter((p) => p.priority >= '0.5').map(link).join('\n')}

## Blog (guides written for server owners)

${posts.length ? posts.map((p) => `- [${p.title}](${base}/blog/${p.slug}): ${p.description}`).join('\n') : `- See ${base}/blog`}

## Help guides

${DOCS.map(([id, t, d]) => `- [${t}](${base}/help/${id}): ${d} (plain text: ${base}/docs/${id}.md)`).join('\n')}

## Live data

- Server status and 90-day uptime: ${base}/status (API: ${base}/api/public/status)
- Public server list: ${base}/servers (API: ${base}/api/public/servers)
- Plans API: ${base}/api/plans

${people ? `${people}
` : ''}## Contact

- Support: ${site.supportEmail || 'see the support page'}
${site.discord ? `- Discord: ${site.discord}\n` : ''}${site.youtube ? `- YouTube: ${site.youtube}\n` : ''}## Optional

${PAGES.filter((p) => p.priority < '0.5').map(link).join('\n')}
`;
}

module.exports = { PAGES, DOCS, pageFor, docFor, injectSeo, robotsTxt, sitemapXml, llmsTxt };
