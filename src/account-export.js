'use strict';
// Builds the "copy of my data" PDF a customer gets when they file a data request
// (src/account-requests.js). Everything Tree Host stores about an account, gathered from the same
// stores the rest of the site reads - nothing is invented and nothing secret is included (no
// password hashes, no API token secrets, no session tokens).
//
// deps are the live server objects, passed in by server.js so this stays testable:
//   { auth, billing, activity, manager, waitlist, supportChat, moderation, creators, jobs, mailbox }

const { PdfDoc } = require('./pdf');
const { ageInfo } = require('./auth');

const DAY = 86400000;
const money = (cents) => `$${(Number(cents || 0) / 100).toFixed(2)}`;
const when = (ms) => (ms ? new Date(ms).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'UTC' }) + ' UTC' : '—');
const yesNo = (v) => (v ? 'Yes' : 'No');

/** Rows for doc.table(): skips empty values itself, so callers can pass everything. */
const rows = (pairs) => pairs.filter(([, v]) => v !== undefined && v !== null && v !== '');

/**
 * The whole document. Returns a Buffer ready to attach to an email.
 * Every section is guarded: a store that is missing or throws costs that section, not the export.
 */
function buildExportPdf(deps, user) {
  const { auth, billing, activity, manager, waitlist, supportChat, moderation, creators, jobs, mailbox } = deps;
  const email = String(user.email || '').toLowerCase();
  const doc = new PdfDoc({
    title: 'Your Tree Host data',
    subtitle: `Everything we store about the account ${user.username}`,
    kicker: 'Tree Host · account export',
    docTitle: `Tree Host data export - ${user.username}`,
    footer: 'Tree Host · treehost.online · generated for the account holder',
    header: `Data export for ${user.username}`,
  });

  doc.heading('About this document');
  doc.para('This is a copy of the personal data Tree Host stores about your account, collected on the date below. It covers your account profile, sign-in and security settings, plans and payments, servers, messages you sent us, and your activity on the site. Passwords, sign-in tokens and API token secrets are never stored in a readable form and are not included.');
  doc.table(rows([
    ['Account', user.username],
    ['Account ID', user.id],
    ['Generated', when(Date.now())],
  ]));

  // ----- the account itself -----
  doc.heading('Account');
  const age = ageInfo(user);
  doc.table(rows([
    ['Username', user.username],
    ['Email', user.email],
    ['Email verified', user.firebaseUid ? yesNo(user.emailVerified) : 'Not applicable (no email sign-in)'],
    ['Role', `${user.role}${user.roleLabel ? ` (${user.roleLabel})` : ''}`],
    ['Minecraft name', user.mcName ? `${user.mcName}${user.mcEdition ? ` (${user.mcEdition})` : ''}` : ''],
    ['Creator code', user.creatorCode],
    ['Referred by', user.ref],
    ['Birthday', user.birthDate || (user.birthYear ? `year ${user.birthYear}` : '')],
    ['Age group', age && age.group],
    ['Joined', when(user.createdAt)],
    ['Last sign-in', when(user.lastLogin)],
    ['Account status', user.restriction ? `${user.restriction.type || 'restricted'}${user.restriction.until ? ` until ${when(user.restriction.until)}` : ''}` : 'Active'],
  ]));

  // ----- sign-in & security -----
  doc.heading('Sign-in and security');
  const tokens = (user.tokens || []).map((t) => `${t.name || 'token'} (created ${when(t.createdAt)}${t.lastUsed ? `, last used ${when(t.lastUsed)}` : ', never used'})`);
  const sessions = auth && auth.sessionCounts ? (auth.sessionCounts().get(user.id) || 0) : 0;
  doc.table(rows([
    ['Signs in with', user.firebaseUid ? 'Email/Google sign-in' : 'Username and password'],
    ['Two-factor sign-in', user.mfa && user.mfa.on ? 'On' : 'Off'],
    ['Two-factor by email', user.mfa && user.mfa.email && user.mfa.email.on ? 'On' : 'Off'],
    ['Passkeys', 'Not in use'],
    ['Discord linked', user.discordId ? `${user.discordName ? `@${user.discordName} ` : ''}(${user.discordId})` : 'Not linked'],
    ['Active sessions', String(sessions)],
    ['API tokens', tokens.length ? tokens.join('; ') : 'None'],
  ]));
  doc.para('Token secrets, password hashes and session cookies are never stored in a form we could export, and are not part of this document.');

  // ----- email preferences -----
  doc.heading('Email preferences');
  doc.table(rows([
    ['Marketing emails', user.marketingOptOut ? 'Opted out' : 'Subscribed'],
    ['Billing and security emails', 'Always sent (required for the service)'],
  ]));

  // ----- public profiles -----
  const profileBits = [];
  if (user.teamProfile) profileBits.push(`Team page: shown=${yesNo(user.teamProfile.show !== false)}, title="${user.teamProfile.title || ''}", bio="${user.teamProfile.bio || ''}"`);
  if (user.creatorProfile) profileBits.push(`Creator wall: shown=${yesNo(user.creatorProfile.show !== false)}, name="${user.creatorProfile.name || ''}", channel="${user.creatorProfile.channel || ''}", bio="${user.creatorProfile.bio || ''}"`);
  if (user.staffPrefs) profileBits.push(`In-game staff/creator preferences: ${JSON.stringify(user.staffPrefs)}`);
  if (profileBits.length) {
    doc.heading('Public profiles and in-game preferences');
    for (const line of profileBits) doc.para(line);
  }

  // ----- plans & payments -----
  doc.heading('Plans and payments');
  const subs = billing && billing.forUser ? billing.forUser(user.id) : [];
  if (subs.length) {
    doc.table(subs.map((s) => [
      s.planName || s.planId || 'Plan',
      `${s.status || ''}${s.free ? ' (free)' : ''} - bought ${when(s.createdAt)}${s.periodEnd ? `, ${s.oneTime ? 'ends' : 'renews'} ${when(s.periodEnd)}` : ''}`,
    ]));
  } else doc.para('No plans or subscriptions on this account.');
  const donations = (billing && billing.donations || []).filter((d) => d.userId === user.id || (d.mcName && user.mcName && d.mcName === user.mcName && !d.userId));
  if (donations.length) {
    doc.subheading('Donations and support');
    doc.table(donations.map((d) => [d.name || 'Supporter', `${money(d.amountCents)} - ${when(d.paidAt || d.createdAt)}`]));
  }

  // ----- servers -----
  doc.heading('Servers');
  const instances = manager && manager.instances ? [...manager.instances.values()] : [];
  const owned = instances.filter((i) => i.cfg && i.cfg.owner === user.id);
  const memberOf = instances.filter((i) => i.cfg && Array.isArray(i.cfg.members) && i.cfg.members.some((m) => m.userId === user.id));
  if (owned.length) {
    doc.subheading('Servers you own');
    doc.table(owned.map((i) => [i.cfg.name, `${i.cfg.type || ''} ${i.cfg.version || ''} - created ${when(i.cfg.createdAt)}`]));
  }
  if (memberOf.length) {
    doc.subheading('Servers you are a member of');
    doc.table(memberOf.map((i) => [i.cfg.name, `${i.cfg.type || ''} ${i.cfg.version || ''} - created ${when(i.cfg.createdAt)}`]));
  }
  if (!owned.length && !memberOf.length) doc.para('No servers are linked to this account.');

  // ----- waitlist -----
  try {
    const entry = waitlist && (waitlist.byId && user.waitlistId ? waitlist.byId(user.waitlistId) : null) || (waitlist && waitlist.byEmail && waitlist.byEmail(email)) || [...(waitlist && waitlist.entries || [])].find((e) => e.userId === user.id);
    if (entry) {
      doc.heading('Pre-launch waitlist');
      doc.table(rows([
        ['Name on the list', entry.name],
        ['Email', entry.email],
        ['Minecraft name', entry.mcName],
        ['Referral code', entry.code],
        ['Friends invited', String(entry.refs || 0)],
        ['Invited by', entry.referredBy ? `entry ${entry.referredBy}` : ''],
        ['Paid skip', entry.paid ? `Yes (${when(entry.paidAt)})` : 'No'],
        ['Creator priority', waitlist.isCreator ? yesNo(waitlist.isCreator(entry)) : ''],
        ['Joined', when(entry.createdAt)],
        ['Queue position', waitlist.positionOf ? `#${waitlist.positionOf(entry)}` : ''],
      ]));
    }
  } catch {}

  // ----- creator program -----
  try {
    if (creators) {
      const apps = (creators.applications || []).filter((a) => (a.email && a.email.toLowerCase() === email) || a.userId === user.id || a.accountUserId === user.id);
      const mine = (creators.creators || []).filter((c) => c.ownerId === user.id || (c.email && String(c.email).toLowerCase() === email));
      const creatorIds = new Set(mine.map((c) => c.id));
      const ledger = (creators.ledger || []).filter((e) => creatorIds.has(e.creatorId)).sort((a, b) => b.at - a.at).slice(0, 200);
      if (apps.length || mine.length || ledger.length) {
        doc.heading('Creator program');
        for (const a of apps) {
          doc.subheading(`Application - ${a.channel || a.name || a.email || 'creator'} (${when(a.at || a.createdAt)})`);
          const { cv, answers, ...rest } = a;
          doc.table(rows(Object.entries(rest).map(([k, v]) => [k, typeof v === 'object' ? JSON.stringify(v) : String(v ?? '')])));
          if (answers && Object.keys(answers).length) doc.mono(JSON.stringify(answers, null, 2), { size: 8 });
        }
        for (const c of mine) {
          doc.subheading(`Creator profile - ${c.name || c.code}`);
          doc.table(rows([
            ['Code', c.code], ['Tier', c.tier], ['Paying referrals', c.stats && c.stats.payingReferrals],
            ['Earned', money(c.stats && c.stats.earnedCents)], ['Balance', money(c.stats && c.stats.balanceCents)],
            ['Paid out', money(c.stats && c.stats.paidOutCents)],
            ['Payout method', c.payout ? `${c.payout.method || ''} ${c.payout.handle || c.payout.email || ''}`.trim() : ''],
            ['Agreement', c.agreement ? `v${c.agreement.version} accepted ${when(c.agreement.at)}` : ''],
          ]));
        }
        if (ledger.length) {
          doc.subheading('Earnings ledger');
          doc.table(ledger.map((e) => [
            when(e.at),
            `${e.type}${e.planName ? ` - ${e.planName}` : ''}${e.username ? ` (${e.username})` : ''}`,
            `${money(e.amountCents)}${e.type === 'commission' ? ` at ${e.percent}%` : ''}${e.pending ? ' (pending)' : ''}`,
          ]));
        }
      }
    }
  } catch {}

  // ----- job applications -----
  try {
    const apps = jobs && jobs.forUser ? jobs.forUser(user.id) : [];
    if (apps.length) {
      doc.heading('Job applications');
      for (const a of apps) {
        doc.subheading(`${a.jobTitle || a.jobId} - ${when(a.at)} (${a.status || ''})`);
        const { cv, answers, links, ...rest } = a;
        doc.table(rows(Object.entries(rest).map(([k, v]) => [k, typeof v === 'object' ? JSON.stringify(v) : String(v ?? '')])));
        if (cv) doc.para(`A CV file was attached with this application: ${cv.name || 'file'} (${cv.size || '?'} bytes). The file itself is stored separately and is not part of this PDF.`);
        if (links && Object.keys(links).length) doc.mono(JSON.stringify(links, null, 2), { size: 8 });
        if (answers && Object.keys(answers).length) doc.mono(JSON.stringify(answers, null, 2), { size: 8 });
      }
    }
  } catch {}

  // ----- support conversations -----
  try {
    const chats = supportChat && supportChat.forUser ? supportChat.forUser(user.id) : [];
    if (chats.length) {
      doc.heading('Support conversations');
      for (const c of chats.slice(0, 25)) {
        doc.subheading(`${c.subject || '(no subject)'} - ${when(c.createdAt)} (${c.status || ''})`);
        for (const m of (c.messages || []).slice(0, 200)) {
          doc.para(`[${when(m.at)}] ${m.from === 'staff' ? `Tree Host (${m.name || 'staff'})` : (m.name || 'you')}: ${m.text || ''}`, { size: 9.5, gap: 1.25 });
        }
        if ((c.messages || []).length > 200) doc.para(`(${c.messages.length - 200} older messages omitted)`);
      }
    }
  } catch {}

  // ----- email threads -----
  try {
    const threads = (mailbox && mailbox.threads || []).filter((t) => t.contact && t.contact.toLowerCase() === email).slice(0, 50);
    if (threads.length) {
      doc.heading('Email threads');
      for (const t of threads) {
        doc.subheading(`${t.subject || '(no subject)'} - ${t.box || ''} inbox (${when(t.createdAt)})`);
        for (const m of (t.messages || []).slice(-100)) {
          doc.para(`[${when(m.at)}] ${m.dir === 'out' ? 'Tree Host' : (m.fromName || m.from)}: ${(m.text || '').slice(0, 1500)}`, { size: 9.5, gap: 1.25 });
        }
      }
    }
  } catch {}

  // ----- moderation record -----
  try {
    const actions = moderation && moderation.forUser ? moderation.forUser(user.id) : [];
    if (actions.length) {
      doc.heading('Moderation actions on this account');
      doc.table(actions.map((a) => [
        a.id || '',
        `${a.type || ''}${a.status ? ` (${a.status})` : ''} - ${when(a.createdAt)}`,
        `${a.message || ''}${a.until ? ` Until ${when(a.until)}.` : ''}`.trim(),
      ]));
    }
  } catch {}

  // ----- activity -----
  try {
    const events = (activity && activity.events || [])
      .filter((e) => e && (e.owner === user.id || (e.who && e.who === user.username)))
      .slice(-300);
    if (events.length) {
      doc.heading('Activity on the site');
      doc.para(`The ${events.length} most recent events linked to this account or its servers.`);
      for (const e of events) {
        doc.para(`[${when(e.t)}] ${e.kind || ''}${e.serverName ? ` (${e.serverName})` : ''}: ${e.who || ''} ${e.text || ''}`, { size: 9, gap: 1.2 });
      }
    }
  } catch {}

  doc.space(10);
  doc.para('If anything in this document looks wrong or something is missing, reply to the email it arrived in or write to support@treehost.online.', { size: 9.5, color: '#5b6670' });
  return doc.toBuffer();
}

module.exports = { buildExportPdf };
