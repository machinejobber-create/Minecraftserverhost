'use strict';
// The weekly updates page (/updates and /updates/<week start>): what was added, changed, fixed and removed each week,
// and who did it. Written by hand from the week's commits, in words a customer can follow. Leave out anything that
// would help an attacker or is only about the team's own tools. A week is added once it's over; newest goes first.
//
// Each item is [what happened, who did it]. A week can leave out a section it has nothing for.

const WEEKS = [
  {
    start: '2026-12-07',
    end: '2026-12-13',
    title: 'Tree Host gets featured on LiftOff',
    summary: 'Tree Host added another public listing badge to the homepage, making it easier for visitors to find and support the project.',
    added: [
      ['A LiftOff featured badge on the Tree Host homepage', 'Daniel'],
    ],
  },
  {
    start: '2026-11-30',
    end: '2026-12-06',
    title: 'Creator SMP, server ownership and a stronger staff plugin',
    summary: 'Creator SMP spots became easier to follow and manage, server owners can transfer a server, and the staff plugin received a major cross-platform upgrade.',
    added: [
      ['A public Creator SMP roster showing who has claimed a spot and their place in the queue', 'Daniel'],
      ['The option to release a Creator SMP spot if plans change', 'Daniel'],
      ['A server ownership transfer flow, with the server plan moving to the new owner', 'Daniel'],
      ['A major update to the Tree Host staff plugin for more Minecraft server platforms', 'Daniel'],
    ],
    changed: [
      ['Creator SMP invitations now show your spot number and claim date', 'Daniel'],
      ['The Staff Console waitlist is easier to search and manage', 'Simon'],
    ],
    fixed: [
      ['The Creator SMP event card spacing and text layout', 'Daniel'],
      ['A plugin-rank test now checks the same role definitions used by the plugin', 'Daniel'],
    ],
  },
  {
    start: '2026-11-23',
    end: '2026-11-29',
    title: 'Control Panel 2.0, the waitlist and Creator SMP',
    summary: 'The dashboard gained a major set of upgrades, the waitlist opened with referrals, and the first Creator SMP event got its own signup page.',
    added: [
      ['Control Panel 2.0: notifications, maintenance mode, and upgrades to the console, files, players and backups', 'Daniel'],
      ['A pre-launch waitlist with personal invite links, queue positions and an optional paid skip', 'Daniel'],
      ['A staff waitlist view with filters, search and invite information', 'Daniel'],
      ['A dedicated Account settings page with profile, security and preference sections', 'Daniel'],
      ['Privacy tools to request a copy of your account data or ask for account deletion', 'Daniel'],
      ['A Creator SMP event page with limited spots, signup and a dashboard invitation', 'Daniel'],
      ['A second verified email address for two-factor sign-in codes', 'Daniel'],
      ['Systems Administrator tools for managing hosts, DNS, containers and maintenance', 'Daniel'],
    ],
    changed: [
      ['The account settings layout now has clearer sections and works better on smaller screens', 'Daniel'],
      ['The waitlist explains how queue positions, referrals and launch updates work', 'Daniel'],
      ['Staff can filter waitlist entries by status, creator priority and invitations', 'Daniel'],
    ],
    fixed: [
      ['The waitlist join and skip flows, including a checkout issue', 'Daniel'],
      ['The infrastructure console checks permissions before loading protected tools', 'Daniel'],
      ['The backup-email setup makes it clear which code verifies each address', 'Daniel'],
    ],
  },
  {
    start: '2026-11-16',
    end: '2026-11-22',
    title: 'Better support, account safety and the in-game report flow',
    summary: 'Support gained better evidence and account context, customers got clearer ways to report problems, and the Staff Console and community tools kept growing.',
    added: [
      ['An in-game report flow that lets players choose whether recent chat is included as evidence', 'Daniel'],
      ['A report review area in the Staff Console, with more context for staff investigating an issue', 'Daniel'],
      ['Attachments in support chat and an option for Support to flag a conversation to Security', 'Daniel'],
      ['A dedicated Security inbox for reports that need specialist attention', 'Daniel'],
      ['A jobs page with role descriptions and an application form', 'Daniel'],
      ['More detailed staff guides for roles, permissions and day-to-day work', 'Simon'],
      ['A clearer way for staff to tell us two accounts belong to different people', 'Daniel'],
      ['More Minecraft server guides, including crash reports, connection problems and plugin recommendations', 'Daniel'],
    ],
    changed: [
      ['The People section was redesigned to make large account lists easier to search and manage', 'Simon'],
      ['Staff roles now have clearer names, colors and matching Discord roles', 'Daniel'],
      ['Discord notifications use a more consistent layout with richer information', 'Daniel'],
      ['Creator information is easier to find in support conversations', 'Daniel'],
    ],
    fixed: [
      ['Support chat is better at spotting suspicious messages and preserving useful evidence', 'Daniel'],
      ['Account and moderation records are handled more consistently when information is removed', 'Daniel'],
      ['The website and Discord bot keep their separate account credentials', 'Daniel'],
    ],
  },
  {
    start: '2026-11-09',
    end: '2026-11-15',
    title: 'Team email, creator pages and streaming improvements',
    summary: 'Tree Host gained dedicated team inboxes, staff work email addresses, richer creator pages and a much bigger set of tools for live streams.',
    added: [
      ['Dedicated Support, Billing, Promotions and DMCA inboxes in the Staff Console', 'Daniel'],
      ['Private work email addresses for staff, with branded signatures and profile photos', 'Daniel'],
      ['Creator profile pages with links from the creator wall and account settings', 'Daniel'],
      ['Live creator labels that show when a creator is streaming on supported platforms', 'Daniel'],
      ['More Kick stream tools, including live chat, alerts, channel rewards and a follow bar', 'Daniel'],
      ['New stream scenes for chatting and live coding, plus more control over the starting-soon screen', 'Daniel'],
      ['SFTP access for server files, with a setup guide and FileZilla downloads', 'Daniel'],
      ['More Minecraft server guides, including custom domains, world uploads, backups and server icons', 'Daniel'],
    ],
    changed: [
      ['The mail area now brings team inboxes, drafts, signatures and out-of-office settings together', 'Daniel'],
      ['The website and creator overlays use the correct Tree Host Kick channel details', 'Daniel'],
      ['The main website domains now redirect to the correct Tree Host site', 'Daniel'],
    ],
    fixed: [
      ['Email signatures, sender details and inbox refresh behavior', 'Daniel'],
      ['The out-of-office setting and several mail composition issues', 'Daniel'],
      ['A demo-server backup issue and excessive password-reset email requests', 'Daniel'],
    ],
  },
  {
    start: '2026-11-02',
    end: '2026-11-08',
    title: 'Creator tools, streaming overlays and more ways to use Tree Host',
    summary: 'Creators got better profiles, payouts and promotional tools, while the streaming setup gained Kick integration and server owners got a new way to connect to their files.',
    added: [
      ['Creator profile pages and improved creator links across the site', 'Daniel'],
      ['A creator kit with original music, stream assets and a QR end screen for the launch fund', 'Daniel'],
      ['More creator payout options, including automatic payouts for supported services', 'Daniel'],
      ['Kick integration for stream chat, alerts, follows, channel rewards and live viewer counts', 'Daniel'],
      ['New stream scenes, a scrollable overlay directory and more control over stream layouts', 'Daniel'],
      ['SFTP access and a FileZilla setup guide for managing server files', 'Daniel'],
      ['A suggestion form on the support page and a new way to send suggestions through Discord', 'Daniel'],
      ['More Minecraft guides, including whitelisting, server permissions and changing versions safely', 'Daniel'],
    ],
    changed: [
      ['Stream overlays now share a consistent Kick-inspired look and clearer controls', 'Daniel'],
      ['Creator earnings and referral reporting use clearer counts for visits, signups and payouts', 'Daniel'],
      ['The Contribute page makes it easier to choose an amount and share after contributing', 'Daniel'],
      ['Creator referral rules now exclude Founding Lifetime purchases from commission', 'Daniel'],
    ],
    fixed: [
      ['Stream overlay word filtering avoids blocking ordinary names and words unnecessarily', 'Daniel'],
      ['Creator stream cards and QR codes are clearer at different sizes', 'Daniel'],
    ],
  },
  {
    start: '2026-10-26',
    end: '2026-11-01',
    title: 'Modded servers, creator cards and a clearer website',
    summary: 'Forge, NeoForge and CurseForge modpacks arrived, creators got their own link cards, and staff got check-in hours. The dashboard also got much better on phones and for accessibility.',
    added: [
      ['NeoForge and Forge servers, back to Minecraft 1.12.2 for Forge', 'Daniel'],
      ['Forge and NeoForge modpacks from Modrinth, and modpacks from CurseForge', 'Daniel'],
      ['A list of mods whose authors block downloads, with a link to get each one', 'Daniel'],
      ['Guides for Forge or NeoForge and for installing a modpack', 'Daniel'],
      ['Guides for Fabric mods and for setting up a Velocity network', 'Simon'],
      ['A Discord /stats command with members, open tickets, servers online and the launch fund', 'Simon'],
      ['Creator link previews in Discord, X, WhatsApp and more, with the creator\'s own card', 'Daniel'],
      ['Streamer, TikToker and Creator roles, and a creator wall on the Creators page', 'Daniel'],
      ['A creator kit on the dashboard, and creators can connect a payout account', 'Daniel'],
      ['Staff check-in and check-out with logged hours', 'Daniel'],
      ['A supporters wall on the Contribute page', 'Daniel'],
      ['A template picker when you create a server', 'Daniel'],
      ['A public stats page that server owners can turn on in Settings', 'Daniel'],
    ],
    changed: [
      ['The homepage shows your own server in a Minecraft server list, playing, falling asleep and waking up', 'Daniel'],
      ['The Pricing page opens with a player-count slider that lifts the plan that fits', 'Daniel'],
      ['The sign-up page shows three steps next to what you get', 'Daniel'],
      ['Better color contrast, keyboard focus and screen reader labels across the dashboard and site', 'Marko'],
      ['Every claim on the public site was checked against what the product really does', 'Daniel'],
      ['Minecraft heads now show your current skin', 'Daniel'],
    ],
    fixed: [
      ['Dashboard tabs work properly at phone width', 'Simon'],
      ['The chat bubble no longer covers the console\'s Send button', 'Marko'],
      ['A broken link address can no longer crash Tree Host', 'Simon'],
      ['IP blocking and automatic blocks are more accurate', 'Marko'],
      ['Email confirmation no longer depends on another company\'s link limits', 'Daniel'],
      ['Downloaded zips fail clearly on a read error, instead of saving a zip that opens empty', 'Daniel'],
      ['Visitors can use the demo server before launch', 'Daniel'],
    ],
    removed: [
      ['The two-question plan quiz on the Pricing page, replaced by the slider', 'Daniel'],
    ],
  },
  {
    start: '2026-10-19',
    end: '2026-10-25',
    title: 'A security dashboard, staff tools and the blog',
    summary: 'The blog went live, Security got its own role and dashboard, and pre-launch buyer protection was added to every payment.',
    added: [
      ['Pre-launch protection: every payment is refunded in full if Tree Host doesn\'t launch', 'Daniel'],
      ['The blog, with guides for Minecraft server owners', 'Daniel'],
      ['A Security role and dashboard, with automatic threat detection on the staff plugin', 'Daniel'],
      ['In-game role previews using each staff member\'s own Minecraft skin', 'Daniel'],
      ['Role badges and glows in game for staff, developers and YouTubers', 'Daniel'],
      ['A Security Tools menu in game: investigate, freeze, warn, kick and chat history', 'Daniel'],
      ['A /thcreator command so creators can vanish and use a nick', 'Daniel'],
      ['An account status strip on the dashboard, and live memory use on server cards', 'Daniel'],
      ['A hosting guide on capacity and scaling', 'Daniel'],
    ],
    changed: [
      ['"Donate" became "Contribute" everywhere on the site', 'Daniel'],
      ['The blog editor now has a live preview of the article and how it looks in search', 'Daniel'],
      ['Search listings and how AI assistants read the site were overhauled', 'Daniel'],
      ['The site loads faster, and the Creators page is cleaner', 'Daniel'],
      ['Staff Console: clearer email verification, CSV export, and counts on each filter', 'Daniel'],
    ],
    fixed: [
      ['Security hardening across sign-in, passwords and outgoing requests', 'Daniel'],
      ['A clear message when too many confirmation emails are requested', 'Daniel'],
      ['Skin disguise keeps the staff member\'s real player name', 'Daniel'],
    ],
  },
  {
    start: '2026-10-12',
    end: '2026-10-18',
    title: 'The creator program and Founding Lifetime',
    summary: 'The creator program went from nothing to applications, codes, earnings and payouts. The Founding Lifetime pre-sale opened too.',
    added: [
      ['The creator program: a public page, applications, referral links, tiers, commissions and payouts', 'Daniel'],
      ['Short creator links (/CODE), and discount codes creators can give their viewers', 'Daniel'],
      ['Founding Lifetime: a pre-sale for the first 25 people at $199', 'Daniel'],
      ['Two-factor sign-in with an authenticator app or emailed codes', 'Daniel'],
      ['A list of your signed-in browsers, with sessions that stay active while you use them', 'Daniel'],
      ['An Investors page with live numbers', 'Daniel'],
      ['A plan recommender on the Pricing page', 'Daniel'],
      ['Visitor counting without cookies', 'Daniel'],
      ['Email announcements from the Staff Console', 'Daniel'],
    ],
    changed: [
      ['The homepage now leads with trying the demo server', 'Daniel'],
      ['The launch fund goal went from $50 to $2,000', 'Daniel'],
      ['Creator applications have their own Staff Console page and need a contact email', 'Daniel'],
      ['Motion polish across the site', 'Daniel'],
    ],
    fixed: [
      ['The dashboard, Staff Console and Creators page no longer scroll sideways on phones', 'Daniel'],
      ['Mistyped addresses get the 404 page instead of landing on the homepage', 'Daniel'],
      ['Saving data is safer during restarts and deploys', 'Daniel'],
      ['A role with every permission removed stays that way after a restart', 'Daniel'],
      ['Founding spots only count paid purchases', 'Daniel'],
    ],
    removed: [
      ['The public creator earnings lookup: earnings are now private to the signed-in creator', 'Daniel'],
    ],
  },
  {
    start: '2026-10-05',
    end: '2026-10-11',
    title: 'The demo server, live support and the doctors',
    summary: 'Anyone could now try a demo server. Live support chat arrived, and the crash and lag doctors learned to explain what went wrong.',
    added: [
      ['A shared demo server anyone can try', 'Daniel'],
      ['Live support chat', 'Daniel'],
      ['A lag doctor that explains why a running server lags, with the fix', 'Daniel'],
      ['A Players tab: who\'s online, playtime, chat log, whitelist, ops and bans', 'Daniel'],
      ['Plugin updates with automatic rollback, and an upgrade assistant', 'Daniel'],
      ['Restoring one file or folder from a backup', 'Daniel'],
      ['Founder badges for launch fund backers, on every Tree Host server', 'Daniel'],
      ['A YouTuber role with creator perks and invite links', 'Daniel'],
      ['Two-factor sign-in for staff, with a QR code to set it up', 'Daniel'],
      ['A staff plugin menu, staff chat mode and a floating STAFF tag', 'Daniel'],
      ['Managed plugins and notifications in the Staff Console', 'Daniel'],
      ['One-click Bedrock support and managed plugins on proxies', 'Daniel'],
      ['Stream overlays and a stream-safe test site', 'Daniel'],
    ],
    changed: [
      ['The crash doctor names the plugin a frozen server was stuck in, with a Disable button', 'Daniel'],
      ['Inter became the font for the site and dashboard', 'Daniel'],
      ['The Donate and Staff Console pages were redesigned', 'Daniel'],
      ['Security hardening, including uploaded jars being scanned for malware', 'Daniel'],
    ],
    fixed: [
      ['A crash on the demo banner', 'Daniel'],
      ['Staff badges follow a changed Minecraft name right away', 'Daniel'],
      ['Pages keep working when checked out on Windows', 'Daniel'],
    ],
    removed: [
      ['Google Fonts: the font is now hosted on Tree Host', 'Daniel'],
    ],
  },
  {
    start: '2026-09-28',
    end: '2026-10-04',
    title: 'Tree Host begins',
    summary: 'The first week. Tree Host became a public hosting platform, with plans, servers that sleep and wake, a Staff Console and the Discord bot.',
    added: [
      ['Tree Host: the public hosting platform itself', 'Daniel'],
      ['Servers that sleep when empty and wake when someone joins, with schedules, sharing and graphs', 'Daniel'],
      ['Plans with as many servers as you like, a Lifetime plan and promo codes', 'Daniel'],
      ['The crash doctor', 'Daniel'],
      ['Bedrock support, proxy networks and custom domains', 'Daniel'],
      ['One-click Fabric modpacks from Modrinth', 'Daniel'],
      ['An MOTD editor with Minecraft colors and animation, and server icons', 'Daniel'],
      ['A public server list', 'Daniel'],
      ['Roles and a Staff Console, with warnings, suspensions, bans, appeals and action logs', 'Daniel'],
      ['The Tree Host staff plugin, so staff can\'t be kicked or banned on servers they help with', 'Daniel'],
      ['The Discord bot and the Tree Host Discord server', 'Daniel'],
      ['Branded emails, and switching between linked accounts', 'Daniel'],
      ['The launch fund, with a receipt of every running cost', 'Daniel'],
      ['The Why page for comparing plans with other hosts, and a Meet the team page', 'Daniel'],
      ['Search listings, link previews and AI indexing for the public site', 'Daniel'],
    ],
    fixed: [
      ['Servers can\'t be switched to an older Minecraft version that can\'t open their world', 'Daniel'],
      ['Stopping a server from outside no longer reports a false crash', 'Daniel'],
      ['Customers could not create proxies because a checkbox was hidden', 'Daniel'],
      ['Scrolling and layout on every screen size', 'Daniel'],
      ['Unfinished checkouts stop holding memory after 30 minutes', 'Daniel'],
    ],
  },
];

const SECTIONS = ['added', 'changed', 'fixed', 'removed'];

const dateText = (iso, withYear) => new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-US', { month: 'long', day: 'numeric', ...(withYear ? { year: 'numeric' } : {}), timeZone: 'UTC' });

/** "October 26 to November 1, 2026" */
const rangeText = (w) => `${dateText(w.start)} to ${dateText(w.end, true)}`;

/** Each person and how many things they did that week, most first. */
function people(week) {
  const counts = new Map();
  for (const section of SECTIONS) for (const [, by] of week[section] || []) counts.set(by, (counts.get(by) || 0) + 1);
  return [...counts].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count);
}

const describe = (w) => `${rangeText(w)}: ${w.summary}`;

function summary(w) {
  const counts = {};
  for (const section of SECTIONS) counts[section] = (w[section] || []).length;
  return { slug: w.start, start: w.start, end: w.end, range: rangeText(w), title: w.title, summary: w.summary, counts, people: people(w) };
}

function list() {
  return WEEKS.map(summary);
}

function get(slug) {
  const w = WEEKS.find((x) => x.start === slug);
  if (!w) return null;
  const sections = SECTIONS.filter((s) => (w[s] || []).length).map((s) => ({ id: s, items: w[s].map(([text, by]) => ({ text, by })) }));
  return { ...summary(w), description: describe(w), sections };
}

module.exports = { WEEKS, SECTIONS, list, get, people };
