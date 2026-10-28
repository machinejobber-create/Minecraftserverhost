'use strict';
const http = require('http');
const fs = require('fs');
const fsp = fs.promises;
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { URL } = require('url');
const crypto = require('crypto');
const { PUBLIC, DATA } = require('./paths');
const { Manager, readPluginMeta, _safety: instSafety } = require('./instances');
const { SupportChat } = require('./support-chat');
const { Mailbox, verifySvix, RESTRICTED_BOXES, MAIL_LIST_LIMIT } = require('./mailbox');
const { ManagedPlugins, STAFF_ID, PLUGIN_TYPES, MAX_JAR } = require('./managed-plugins');
const { Auth, cleanRole, ageInfo, exactAge, hashPassword, verifyPassword } = require('./auth');
const sftp = require('./sftp');
const mcName = require('./mc-name');
const accountSupport = require('./account-support');
const downloads = require('./downloads');
const { Rbac, PERMISSIONS, CREATOR_PERKS, CREATOR_ROLES, CUSTOMER_ROLES } = require('./rbac');
const passkeys = require('./passkeys');
const { Billing, durationText, stripeApi, stripeReady } = require('./billing');
const { Ads } = require('./ads');
const payoutRails = require('./payout-rails');
const mail = require('./mail');
const { sendVerificationFor, resetPasswordResponse, changeEmailResponse } = require('./staff-email');
const firebase = require('./firebase');
const store = require('./store');
const { migrateTeamData } = require('./migrate');
const { keepAwake } = require('./keepawake');
const providers = require('./providers');
const java = require('./java');
const { Activity } = require('./activity');
const { StaffNotices } = require('./staff-notices');
const { Shifts, MAX_HOURS: SHIFT_MAX_HOURS, discordMessage } = require('./shifts');
const { Players } = require('./players');
const lagdoctor = require('./lagdoctor');
const pluginUpdates = require('./pluginupdates');
const { Playit } = require('./playit');
const { TestSite } = require('./testsite');
// A test site on a home PC (tools/Start-Testers.ps1): resets every 48 hours, says it isn't dedicated hardware.
const TEST_SITE = process.env.TREEHOST_TEST_SITE === '1';
let testSite = null; // src/testsite.js (see main)
const { Moderation, TYPES, REASONS } = require('./moderation');
const { GameReports, REASONS: REPORT_REASONS, STATUS: REPORT_STATUS } = require('./game-reports');
const { Creators } = require('./creators');
const { CreatorEvents } = require('./creator-events');
const jobsLib = require('./jobs');
const { Jobs, JOBS, REAPPLY_DAYS } = jobsLib;
/** A staff member's own words going into an email and an inbox message. */
const clean1000 = (v) => String(v ?? '').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').trim().slice(0, 1000);
const jobs = new Jobs();
const { StreamOverlay } = require('./stream-overlay');
const MOTD = require('./motd');
const backups = require('./backups');
// Re-check the newest backup for each server once a day. This verifies stored file hashes only;
// it never overwrites a live server or attempts a destructive restore.
const BACKUP_INTEGRITY_INTERVAL_MS = 24 * 60 * 60 * 1000;
async function verifyRecentBackupIntegrity() {
  for (const inst of manager.instances.values()) {
    if (!inst || inst.backingUp || inst.verifyingBackup || inst.cfg.isSharedDemo) continue;
    const latest = (await backups.list(inst))[0];
    if (!latest || !latest.integrity || Date.now() - (latest.integrity.checkedAt || 0) < BACKUP_INTEGRITY_INTERVAL_MS) continue;
    inst.verifyingBackup = true;
    try {
      const result = await backups.verify(inst, latest.id);
      if (result.status === 'failed') {
        console.error(`[backup-integrity] ${inst.cfg.name || inst.cfg.id}: ${result.message}`);
        try { activity.log('security', 'Tree Host', `backup integrity check failed for ${inst.cfg.name || inst.cfg.id}`); } catch {}
      }
    } catch (error) {
      console.error(`[backup-integrity] Could not verify ${inst.cfg.id}: ${error.message}`);
    } finally {
      inst.verifyingBackup = false;
    }
  }
}
const backupIntegrityTimer = setInterval(() => { verifyRecentBackupIntegrity().catch((error) => console.error(`[backup-integrity] ${error.message}`)); }, BACKUP_INTEGRITY_INTERVAL_MS);
backupIntegrityTimer.unref?.();
setTimeout(() => { verifyRecentBackupIntegrity().catch((error) => console.error(`[backup-integrity] ${error.message}`)); }, 120000).unref?.();
const modrinth = require('./modrinth');
const { Metrics, refValue } = require('./metrics');

const env = (name, fallback) => process.env[`TREEHOST_${name}`] ?? process.env[`MCPT_${name}`] ?? fallback;
// Production: the public website address (e.g. https://treehost.online). Turns on accounts, billing and the landing page.
const PUBLIC_URL = (env('PUBLIC_URL', '') || '').replace(/\/$/, '') || null;
// The base for sitemap.xml / robots.txt / canonical tags: the domain visitors (and Google) actually
// use. TREEHOST_SEO_BASE overrides; otherwise PUBLIC_URL. Set TREEHOST_SEO_BASE when the site is
// served under a different domain than PUBLIC_URL (e.g. demo.treehost.online vs an onrender.com URL).
const SEO_BASE = (env('SEO_BASE', '') || '').replace(/\/$/, '') || PUBLIC_URL;
// Other names that point at this site and should send visitors to PUBLIC_URL: the bare domain and www of the public
// host (demo.treehost.online -> treehost.online, www.treehost.online), plus TREEHOST_REDIRECT_HOSTS (comma-separated).
const REDIRECT_HOSTS = (() => {
  const out = new Set(env('REDIRECT_HOSTS', '').split(',').map((h) => h.trim().toLowerCase()).filter(Boolean));
  let h = '';
  try { h = PUBLIC_URL ? new URL(PUBLIC_URL).hostname.toLowerCase() : ''; } catch {}
  const parts = h.split('.');
  if (parts.length >= 3 && !/^\d+$/.test(parts[parts.length - 1])) {
    const apex = parts.slice(-2).join('.');
    out.add(apex);
    out.add(`www.${apex}`);
  }
  out.delete(h);
  return out;
})();
const HOSTED = !!PUBLIC_URL;
// Staging (TREEHOST_STAGING=1 seeds it): the whole site and dashboard work (sign-up, sign-in, account, staff console), but
// nobody can create servers or buy plans until launch. Every page shows a staging banner. Owner-toggleable at
// runtime from the Staff Console (Settings → Site mode); the env var is only the initial seed.
let STAGING = env('STAGING', '') === '1';
const setStaging = (v) => { STAGING = !!v; };
const stagingSetting = () => (TEAM ? auth.settings.staging : STAGING);
/** The pre-launch buyer-protection promise is currently shown (TREEHOST_PRELAUNCH=1, TREEHOST_LAUNCHED unset). */
const prelaunchPromise = () => env('PRELAUNCH', '') === '1' && env('LAUNCHED', '') !== '1';
// Staff must use two-factor sign-in on the real site (an https address). TREEHOST_STAFF_2FA=1 or 0 overrides.
const STAFF_2FA = env('STAFF_2FA', '') ? env('STAFF_2FA', '') === '1' : /^https:\/\//.test(PUBLIC_URL);
const STAGING_MSG = "This is Tree Host's staging site: servers and plans open at launch. Everything else works, so look around!";
const stagingBlock = () => {
  if (stagingSetting()) throw httpError(403, STAGING_MSG, 'STAGING');
};
// Accounts mode: logins required (always on when hosted; TREEHOST_TEAM=1 for a private team setup).
const TEAM = env('TEAM') === '1' || HOSTED;
const PORT = Number(env('PORT')) || (TEAM ? 8766 : 8765);
// Hosted: only the reverse proxy (Caddy) on this machine talks to us. Team: the local network too.
// Explicit TREEHOST_TEAM=1 overrides HOSTED so LAN-share mode binds to all interfaces.
const HOST = env('HOST') || (env('TEAM') === '1' ? '0.0.0.0' : HOSTED ? '127.0.0.1' : '127.0.0.1');
const NO_OPEN = process.argv.includes('--no-open') || HOSTED;
const LOCAL_HOSTS = new Set([`localhost:${PORT}`, `127.0.0.1:${PORT}`]);
const SESSION_COOKIE = 'th_session';
const MAX_CUSTOMER_BACKUPS = Number(env('MAX_BACKUPS')) || 5;
// Inboxes shown on the website and used as Reply-To on emails.
const DISCORD_INVITE = env('DISCORD_INVITE', 'https://discord.gg/a37pbwajKd');
const EMAILS = {
  support: env('SUPPORT_EMAIL', 'support@treehost.online'),
  billing: env('BILLING_EMAIL', 'billing@treehost.online'),
  promo: env('PROMO_EMAIL', 'promotion@treehost.online'),
  dmca: env('DMCA_EMAIL', 'dmca@treehost.online'),
};
// Where security reports go. security@ is a real team inbox now (src/mailbox.js), read in Staff
// Console -> Mail by people with "See the Security dashboard" and nobody else - a vulnerability
// report is about a hole that is still open. Set TREEHOST_SECURITY_EMAIL to point it elsewhere.
EMAILS.security = env('SECURITY_EMAIL', 'security@treehost.online');
// In personal mode everyone who can reach the dashboard is the PC's owner.
const LOCAL_ADMIN = { id: 'local', username: 'you', role: 'owner', local: true };

const manager = new Manager();
const auth = new Auth();
const rbac = new Rbac();
const billing = new Billing();
const ads = new Ads();
const { Waitlist, SKIP_CENTS: WAITLIST_SKIP_CENTS } = require('./waitlist');
const waitlist = new Waitlist();
const { AccountRequests, NOTICE: ACCOUNT_REQUEST_NOTICE } = require('./account-requests');
const accountRequests = new AccountRequests();
const { Infra } = require('./infra');
const { CloudflareDns } = require('./cloudflare-dns');
const infra = new Infra({ log: (m) => console.log(m) });
const cloudflareDns = new CloudflareDns({ log: (m) => console.log(m) });
const { buildExportPdf } = require('./account-export');
const discordHook = require('./discord-embed');
const activity = new Activity();
const { UserNotifications } = require('./user-notifications');
const userNotifications = new UserNotifications();
const { CustomerProtection } = require('./customer-protection');
const customerProtection = new CustomerProtection({
  notify: (userId, n) => userNotifications.add(userId, n),
  audit: (kind, record, actor) => activity.log('security', 'Tree Host', `${actor || 'Staff'} ${kind.replaceAll('_', ' ')} (${record.id || 'record'})`),
});
const { Status } = require('./status');
const status = new Status();
const templates = require('./templates');
const serverWebhooks = require('./server-webhooks');
const share = require('./share');
const blog = require('./blog');
const prerender = require('./prerender');
const updates = require('./updates');
const blogPosts = new blog.BlogPosts();
// When a Firebase sign-in flips an account to email-verified, announce it so staff People views refresh live.
auth.onEmailVerified = (u) => activity.log('people', u.username, 'verified their email');
const staffNotices = new StaffNotices();
const shifts = new Shifts();
shifts.hooks.notice = (n) => staffNotices.add(n);
// Staff check-ins and check-outs go to this Discord webhook. The link works as a password, so it only lives in the
// environment and is never logged.
const STAFF_HOURS_WEBHOOK = /^https:\/\/(discord|discordapp)\.com\/api\/webhooks\/\d+\/[\w-]+$/.test(env('STAFF_HOURS_WEBHOOK', '')) ? env('STAFF_HOURS_WEBHOOK') : '';
if (env('STAFF_HOURS_WEBHOOK', '') && !STAFF_HOURS_WEBHOOK) console.error('[Tree Host] TREEHOST_STAFF_HOURS_WEBHOOK is not a Discord webhook link, so check-ins are not being posted.');
const shiftPostExtras = (s) => {
  const now = Date.now();
  const site = SEO_BASE || PUBLIC_URL || '';
  const mcName = (auth.userById(s.userId) || {}).mcName || '';
  return {
    roleLabel: rbac.role(s.role).label,
    onNow: shifts.onNow().length,
    weekMs: (shifts.totals({ from: now - 7 * 86400000, to: now }).find((p) => p.userId === s.userId) || { ms: 0 }).ms,
    // Through the site's /api/mc (the current skin, not mc-heads' by-name lookup, which can show a default skin).
    headUrl: /^[A-Za-z0-9_]{3,16}$/.test(mcName) ? (site.startsWith('https://') ? `${site}/api/mc/avatar/${mcName}/128` : `https://mc-heads.net/avatar/${mcName}/128`) : '',
    logoUrl: site.startsWith('https://') ? `${site}/brand/tree-host-logo-512.png` : '',
  };
};
shifts.hooks.changed = (s, kind) => {
  if (!STAFF_HOURS_WEBHOOK) return;
  fetch(STAFF_HOURS_WEBHOOK, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(discordMessage(s, kind, shiftPostExtras(s))),
    signal: AbortSignal.timeout(10000),
  }).then((r) => {
    if (!r.ok) console.error(`[Tree Host] Discord refused a staff hours post (${r.status}).`);
  }).catch(() => console.error('[Tree Host] Could not reach Discord to post staff hours.'));
};
const players = new Players();
const moderation = new Moderation();
const gameReports = new GameReports();
const metrics = new Metrics();
const creators = new Creators();
const creatorEvents = new CreatorEvents({ log: (m) => console.log(m) });
// Waitlist entries link to accounts by email and creator-program accounts get queue priority.
waitlist.userFor = (email) => auth.users.find((u) => (u.email || '').toLowerCase() === String(email || '').toLowerCase()) || null;
waitlist.creatorFor = (entry) => {
  const user = entry.userId ? auth.users.find((u) => u.id === entry.userId) : null;
  return user ? creators.isCreator(user) : false;
};
// Data requests (export/delete) ping the staff bell and the staff Discord channel the moment they arrive.
accountRequests.hooks.userById = (id) => auth.userById(id);
accountRequests.hooks.notice = (n) => staffNotices.add(n);
accountRequests.hooks.discord = (kind, r, user) => {
  const url = activity.staffWebhook();
  if (!url || !discordHook.valid(url)) return;
  const say = ACCOUNT_REQUEST_NOTICE[kind] || { title: 'Account request', asked: kind };
  discordHook.post(url, discordHook.message(discordHook.embed({
    author: 'Tree Host',
    title: say.title,
    description: `**${discordHook.plain(user.username, 40)}** asked for ${say.asked}.`,
    color: kind === 'export' ? 'blue' : kind === 'mfa' ? 'amber' : 'red',
    fields: [
      discordHook.field('Email', discordHook.plain(user.email || '—', 80), true),
      discordHook.field('Due', new Date(r.dueAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }), true),
      ...(r.contact ? [discordHook.field('Reach them at', discordHook.plain(r.contact, 120), true)] : []),
    ],
    footer: 'Staff Console → Requests',
  }))).catch(() => {});
};
manager.teamMode = TEAM;
// A test site on this PC (http://localhost...) may run customer servers without Docker; the real site never does.
if (HOSTED && /^http:\/\/(localhost|127\.0\.0\.1)[:/]/.test(PUBLIC_URL + '/')) manager.allowUnsafe = true;
manager.activity = activity;
// Who gets whitelisted on a server: everyone for team servers, only the owner for solo servers.
// "Whitelist me" on a server whitelists its owner (personal mode: everyone in the old team list).
// A Bedrock player joins under their Floodgate name (".Coding_Jeff"), not their gamertag, so that
// is what `whitelist add` has to be given - the gamertag would be read as two arguments and
// whitelist somebody called "Coding".
manager.accessNames = (inst) => {
  if (TEAM || inst.cfg.space === 'solo') {
    const owner = auth.userById(inst.cfg.owner);
    const n = owner && mcName.serverName(owner.mcName, owner.mcEdition);
    return n ? [n] : [];
  }
  return auth.mcNames();
};
manager.ownerName = (id) => (auth.userById(id) || {}).username || null;

// ---------- billing <-> servers ----------

/** { lifetime, prioritySupport } for an account with an active lifetime plan (shown on the account and to staff). */
function lifetimeOf(user) {
  const subs = TEAM && user ? billing.forUser(user.id).filter((s) => s.oneTime && billing.usable(s)) : [];
  return { lifetime: subs.length > 0, prioritySupport: subs.some((s) => s.prioritySupport) };
}

manager.overheadMb = require('./billing').OVERHEAD_MB;
manager.planInfo = (inst) => {
  const sub = inst.cfg.subscriptionId ? billing.sub(inst.cfg.subscriptionId) : null;
  if (!sub) return null;
  const ramMb = sub.slots && inst.provider.kind === 'proxy' ? sub.proxyRamMb || 1024 : sub.ramMb;
  return { planName: sub.planName, ramMb, cpus: sub.cpus, diskGb: sub.diskGb, status: sub.status, usable: billing.usable(sub), renewsAt: sub.periodEnd || null, lifetime: !!sub.oneTime };
};
manager.startBlock = (inst) => {
  const mod = inst.cfg.moderation;
  if (mod) return `this server is ${mod.type} by Tree Host staff (action ${mod.actionId}). See your inbox for why and to appeal.`;
  const owner = inst.cfg.owner ? auth.userById(inst.cfg.owner) : null;
  if (owner && owner.restriction) return `the account that owns this server is ${owner.restriction.type}.`;
  if (!inst.isCustomer) return null;
  const sub = inst.cfg.subscriptionId ? billing.sub(inst.cfg.subscriptionId) : null;
  if (!sub) return 'this server has no plan. Contact support.';
  if (!billing.usable(sub)) {
    return sub.status === 'canceled'
      ? 'the plan for this server was canceled. Buy a plan in Billing to keep using it.'
      : 'the payment for this server failed. Update your card in Billing to start it again.';
  }
  if (sub.diskGb && inst.diskUsedMb && inst.diskUsedMb > sub.diskGb * 1024 * 1.1) {
    return `the server uses ${(inst.diskUsedMb / 1024).toFixed(1)} GB of disk, more than the ${sub.diskGb} GB in its plan. Delete old worlds or files first.`;
  }
  return nodeFullFor(inst, sub);
};

// ----- running capacity -----
// Each monthly plan reserves memory for one running server (bundles like Lifetime: all their slots), so those always
// start. Extra servers on a monthly plan borrow memory nobody has bought, and can't start when the machine is full.
const isUp = (i) => !!i.proc || ['starting', 'running', 'stopping'].includes(i.status);
const memOf = (i) => ((manager.planInfo(i) || {}).ramMb || 0) + manager.overheadMb;
/** Memory used by running servers beyond what their plans reserve. */
function borrowedMb(except) {
  const bySub = new Map();
  for (const i of manager.instances.values()) {
    if (i === except || !i.isCustomer || !i.cfg.subscriptionId || !isUp(i)) continue;
    const list = bySub.get(i.cfg.subscriptionId) || [];
    list.push(i);
    bySub.set(i.cfg.subscriptionId, list);
  }
  let n = 0;
  for (const [subId, list] of bySub) {
    const sub = billing.sub(subId);
    if (sub && sub.slots) continue;
    for (const i of list.slice(1)) n += memOf(i);
  }
  return n;
}
billing.hooks.borrowedMb = () => borrowedMb(null);
// The test site on this PC (Start.bat): sells without memory limits unless capacity is set in the Staff Console.
billing.testSite = (TEST_SITE || (!!PUBLIC_URL && /^http:\/\/(localhost|127\.0\.0\.1)[:/]/.test(PUBLIC_URL + '/')));
function nodeFullFor(inst, sub) {
  if (sub.slots || billing.unlimited()) return null;
  const others = serversOnSub(sub).filter((i) => i !== inst && isUp(i));
  if (!others.length) return null;
  const free = billing.capacityMb() - billing.soldMb() - borrowedMb(inst);
  if (memOf(inst) <= free) return null;
  const names = others.map((i) => i.cfg.name).join(', ');
  return `Tree Host's machine is full right now, so this extra server can't run at the same time as ${names}. Stop ${others.length === 1 ? 'that server' : 'one of them'} first (your plan always has room for one running server), or try again later.`;
}
// A plan can run any number of servers (bundles like Lifetime: up to their slots); each server points at its plan.
const serversOnSub = (sub) => [...manager.instances.values()].filter((i) => i.cfg.subscriptionId === sub.id);
billing.hooks.serversOf = (sub) => serversOnSub(sub).map((i) => ({ id: i.cfg.id, name: i.cfg.name, kind: i.provider.kind }));
billing.hooks.suspend = (sub, reason) => {
  for (const inst of serversOnSub(sub)) {
    if (inst.cfg.suspended === reason) continue;
    inst.cfg.suspended = reason;
    inst.sysLog(reason === 'canceled' ? 'The plan for this server ended, so it was stopped.' : 'The payment for this server failed, so it was stopped. Update your card in Billing.');
    if (inst.proc) inst.stop();
    inst.emitStatus();
  }
  manager.save();
};
billing.hooks.unsuspend = (sub) => {
  for (const inst of serversOnSub(sub)) {
    if (!inst.cfg.suspended) continue;
    inst.cfg.suspended = null;
    inst.sysLog('Payment received: the server can be started again.');
    inst.emitStatus();
  }
  manager.save();
};
billing.hooks.deleteServer = async (id) => {
  const inst = manager.instances.get(id);
  if (!inst) return;
  activity.log('billing', 'Tree Host', `deleted the server "${inst.cfg.name}" of ${manager.ownerName(inst.cfg.owner) || 'a customer'} (plan ended)`);
  await manager.remove(id);
};
billing.hooks.userById = (id) => auth.userById(id);
billing.hooks.commission = (s) => { try { creators.postCommission(s); } catch {} };
billing.hooks.customerReferral = async (sub) => {
  if (!sub || sub.free || sub.oneTime || !(Number(sub.priceCents) > 0) || sub.planId === 'lifetime' || sub.planId === 'founding-lifetime') return;
  const invited = auth.userById(sub.userId);
  if (!invited || !invited.referredBy || invited.referralRewardGrantedAt || invited.referralRewardPending) return;
  const referrer = auth.userById(invited.referredBy);
  if (!referrer || referrer.id === invited.id || referrer.role !== 'customer' || referrer.restriction) return;
  const note = `Customer referral reward for ${invited.id}`;
  const existing = billing.subs.find((x) => x.userId === referrer.id && x.grantedBy === 'Tree Host referral program' && x.note === note);
  if (existing) {
    invited.referralRewardGrantedAt = existing.createdAt || Date.now();
    await auth.save().catch(() => {});
    return;
  }
  invited.referralRewardPending = true;
  await auth.save();
  try {
    await billing.grant(referrer, 'sapling', 'Tree Host referral program', { days: 30, note });
    invited.referralRewardGrantedAt = Date.now();
    delete invited.referralRewardPending;
    await auth.save();
    activity.log('billing', referrer.username, `earned a 30-day Sapling referral reward for inviting ${invited.username}`);
  } catch (error) {
    // Keep the pending marker so the scheduled recovery can retry after a transient storage/billing error.
    console.error(`[referrals] Reward for ${invited.id} remains pending: ${error.message}`);
  }
};
async function retryPendingCustomerReferralRewards() {
  for (const invited of auth.users.filter((u) => u.referralRewardPending && u.referredBy && !u.referralRewardGrantedAt)) {
    const referrer = auth.userById(invited.referredBy);
    if (!referrer || referrer.role !== 'customer' || referrer.restriction) continue;
    const note = `Customer referral reward for ${invited.id}`;
    const existing = billing.subs.find((x) => x.userId === referrer.id && x.grantedBy === 'Tree Host referral program' && x.note === note);
    try {
      if (!existing) await billing.grant(referrer, 'sapling', 'Tree Host referral program', { days: 30, note });
      invited.referralRewardGrantedAt = existing ? (existing.createdAt || Date.now()) : Date.now();
      delete invited.referralRewardPending;
      await auth.save();
      if (!existing) activity.log('billing', referrer.username, `earned a 30-day Sapling referral reward for inviting ${invited.username}`);
    } catch (error) {
      console.error(`[referrals] Reward for ${invited.id} remains pending: ${error.message}`);
    }
  }
}
billing.hooks.commissionRefund = (s) => { try { creators.clawback(s); } catch {} };
billing.hooks.metric = (type, extra) => { try { metrics.count(type, extra); } catch {} };
billing.hooks.notify = (kind, sub, text) => activity.log(kind, (auth.userById(sub.userId) || {}).username || sub.donorName || 'A customer', text);
billing.hooks.email = (user, subject, paragraphs) => {
  const baseUrl = PUBLIC_URL || auth.settings.baseUrl;
  return mail.send(user.email, subject, paragraphs, baseUrl ? { text: 'Open Billing', url: `${baseUrl}/dashboard?billing` } : null, { replyTo: EMAILS.billing });
};
billing.hooks.sendEmail = (kind, user, sub) => {
  const baseUrl = auth.settings.baseUrl || PUBLIC_URL || 'https://treehost.online';
  return user && user.email ? sendEmail(user.email, EMAIL[kind](user, sub, baseUrl)) : Promise.resolve(false);
};
// A waitlist skip payment (Stripe webhook or the return-confirm): mark the entry paid.
billing.hooks.waitlistPaid = async (o) => {
  const entry = waitlist.byId(o && o.metadata && o.metadata.waitlistId);
  if (!entry) return;
  if (await waitlist.markPaid(entry)) {
    activity.log('billing', entry.email, `skipped the waitlist line (${entry.name})`);
  }
};

// ---------- creators <-> everything ----------
// Every hook is fire-and-forget safe by contract: a throw here must never fail a signup,
// a promo edit or a billing call. Viewers' percent-off promo codes are minted through
// billing.createPromo so there is exactly one code pipeline (GAP-2).
creators.hooks.userById = (id) => auth.userById(id);
creators.hooks.promoExists = (code) => !!billing.promo(code);
creators.hooks.createPromo = (body, by) => billing.createPromo(body, by);
creators.hooks.updateViewerPromo = async (code, patch) => {
  const p = billing.promo(code);
  if (!p) return null;
  if (patch.percentOff !== undefined) p.percentOff = Math.max(1, Math.min(99, Math.round(Number(patch.percentOff)) || p.percentOff));
  if (patch.active !== undefined) p.active = !!patch.active;
  await billing.savePromos();
  return billing.publicPromo(p);
};
/** The discount a signed-up-through-a-link account gets on its first payment: { code, percentOff, creator } or null. */
function creatorDiscountFor(user) {
  if (!user || user.local || !user.creatorCode || billing.paidBefore(user)) return null;
  const c = creators.byCode(user.creatorCode);
  if (!c || c.status !== 'active' || !c.viewerCode) return null;
  const p = billing.promo(c.viewerCode);
  if (!p || !p.active || p.percentOff == null || (p.expiresAt && Date.now() > p.expiresAt) || p.uses.length >= p.maxUses) return null;
  return { code: p.code, percentOff: p.percentOff, creator: c.code };
}
creators.hooks.viewerPromo = (code) => {
  const p = billing.promo(code);
  return p ? { code: p.code, percentOff: p.percentOff, active: !!p.active } : null;
};
creators.hooks.metricsMaps = () => ({ pvCode: metrics.decodeMap(metrics.totals.pvCode), signupRef: metrics.decodeMap(metrics.totals.signupRef) });
// The real signup count of a creator: the accounts made through their link (each keeps its creatorCode).
creators.hooks.signupsFor = (code) => auth.users.reduce((n, u) => n + (u.creatorCode === code ? 1 : 0), 0);
creators.hooks.notice = (n) => { if (TEAM) staffNotices.add(n); };
creators.hooks.activity = (kind, who, text) => { try { activity.log(kind, who, text); } catch {} };
// Creator payouts through Stripe Connect use billing's Stripe key: no key, no "Connect with Stripe" (the other methods stay).
creators.hooks.stripe = stripeApi;
creators.hooks.ageGroupOf = (userId) => { const u = userId && auth.userById(userId); return u ? ageInfo(u).group : null; };
// An accepted creator's account gets its creator role from where they post (only from Customer: staff roles stay).
creators.hooks.setCreatorRole = async (account, platform) => {
  if (!account || account.role !== 'customer') return;
  const p = String(platform || '').toLowerCase();
  const role = p === 'youtube' ? 'youtuber' : p === 'twitch' || p === 'kick' ? 'streamer' : p === 'tiktok' ? 'tiktoker' : 'creator';
  await auth.setRole(account.id, role);
  publicListCache = null;
  syncStaffListsSoon();
  try { activity.log('people', 'Tree Host', `made ${account.username} a ${rbac.role(role).label} (creator application accepted)`); } catch {}
};
/**
 * A creator crossed into a higher commission tier. Three things happen, in the order that matters if
 * one of them fails: their Tree Host inbox (always there when they next sign in), their email, and
 * the activity log so the team sees it too.
 */
creators.hooks.tierUp = (c, tier, from) => {
  const ladder = creators.ladder();
  const next = ladder.filter((t) => t.minPaying > c.stats.payingReferrals).sort((a, b) => a.minPaying - b.minPaying)[0] || null;
  const payload = {
    ownerId: c.ownerId || null,
    code: c.code,
    tierLabel: tier.label,
    percent: tier.percent,
    fromLabel: from.label,
    fromPercent: from.percent,
    payingReferrals: c.stats.payingReferrals,
    nextLabel: next ? next.label : null,
    nextAt: next ? next.minPaying : null,
    nextPercent: next ? next.percent : null,
  };
  try { activity.log('billing', 'Tree Host', `creator ${c.code} reached ${tier.label} (${tier.percent}%) at ${c.stats.payingReferrals} paying referrals`); } catch {}
  tellCreatorDiscord(c, creatorHooks.tierMessage({ tierLabel: tier.label, percent: tier.percent, payingReferrals: c.stats.payingReferrals, nextLabel: next ? next.label : null, nextAt: next ? next.minPaying : null }));
  if (c.ownerId) {
    moderation.message(c.ownerId, {
      kind: 'creator',
      title: `You're ${tier.label} now - ${tier.percent}% commission`,
      body: [
        `${c.stats.payingReferrals} people have signed up through your link and paid, which moves you from ${from.label} to ${tier.label}.`,
        `Every commission from here earns ${tier.percent}% of a referred account's first payment, up from ${from.percent}%.`,
        next ? `Next: ${next.label} at ${next.minPaying} paying referrals, for ${next.percent}%.` : 'That is the top tier. Thank you for sharing Tree Host.',
      ].join(String.fromCharCode(10, 10)),
    }).catch(() => {});
  }
  creators.hooks.email('tierUp', payload).catch(() => {});
  creators.hooks.notice({
    section: 'creators', perm: 'creators.manage', title: `${c.code} reached ${tier.label}`,
    text: `${c.stats.payingReferrals} paying referrals, now earning ${tier.percent}%.`, link: `creators/${c.code}`,
  });
};
// A referred account's first payment earned them money. Their own Discord hears about it; the
// email and the inbox are kept for the things that need keeping (payouts, tiers, the agreement).
creators.hooks.commissionPosted = (c, entry, tier) => {
  tellCreatorDiscord(c, creatorHooks.commissionMessage({
    username: entry.username || 'Someone',
    amountCents: entry.amountCents,
    percent: entry.percent,
    tierLabel: tier.label,
    balanceCents: entry.balanceAfterCents,
  }));
};
creators.hooks.stripeReady = stripeReady;
// The other automatic payouts: PayPal and Venmo (PayPal Payouts) and bank transfers (Wise). Each one turns on when
// its keys are set (src/payout-rails.js lists them); without keys, that method goes to the payout desk.
creators.hooks.rails = { paypal: payoutRails.paypalRail(), wise: payoutRails.wiseRail() };
creators.hooks.email = (kind, payload) => {
  if (!mail.enabled()) return Promise.resolve(false);
  if (kind === 'guardianApproved') {
    // To the applicant (the address they applied with): their parent said yes; what happens next.
    return mail.send(payload.to, 'Your parent or guardian approved the Creator Agreement', [
      `Good news, ${payload.childName}: your parent or guardian approved the Tree Host Creator Agreement for you.`,
      payload.stage === 'creator'
        ? 'Your creator dashboard is open now: sign in and open Creator earnings.'
        : "Next, the Tree Host team reviews your application, usually within a couple of days. We'll email you when it's done.",
    ], null, { heading: 'Creator program', replyTo: EMAILS.promo });
  }
  if (kind === 'guardianConsent') {
    // To a parent or guardian: their child (13-17) wants to join the creator program and can't agree themselves.
    return mail.send(payload.to, `${payload.reminder ? 'Reminder: ' : ''}${payload.childName} wants to join the Tree Host creator program`, [
      `Hi ${payload.guardianName},`,
      payload.reminder ? `We emailed you about this 10 days ago and haven't heard back. The link expires in 4 days; after that, ${payload.childName} would have to ask again.` : '',
      `**${payload.childName}** gave your email address as their ${payload.relationship} and wants to join the Tree Host creator program: they would earn a commission when people sign up for Minecraft server hosting through their link.`,
      'Because they are under 18, they can\'t agree to the Creator Agreement themselves. It asks creators to show a Tree Host card on their live streams, put a Tree Host description and a sponsored segment of at least 30 seconds in their videos, and always say it\'s sponsored. Payouts go to an account you control.',
      `Please read it and approve or decline using the button below. The link works once and expires on ${new Date(payload.expiresAt).toDateString()}.`,
      "If you don't know who this is, you can ignore this email: nothing happens unless you approve.",
    ].filter(Boolean), { text: 'Read and approve or decline', url: payload.link }, { heading: 'Your approval is needed', replyTo: EMAILS.promo });
  }
  if (kind === 'creatorLeft') {
    // To the creator's own account: they left the program (declined, or no answer in time), and what happens to their money.
    const owner = payload.ownerId ? auth.userById(payload.ownerId) : null;
    if (!owner || !owner.email) return Promise.resolve(false);
    const owed = payload.owedCents > 0 ? `You're still owed **${(payload.owedCents / 100).toFixed(2)} USD** you earned before: we'll send it to you.` : '';
    return mail.send(owner.email, payload.reason === 'declined' ? "You've left the Tree Host creator program" : 'Your Tree Host creator code is paused', [
      payload.reason === 'declined'
        ? `You declined the Creator Agreement, so you've left the creator program. Your creator code **${payload.code}** no longer earns commission and its viewer discount is off.`
        : `You didn't answer the Creator Agreement in time, so your creator code **${payload.code}** is paused: it no longer earns commission and its viewer discount is off.`,
      owed,
      `Your Tree Host account itself is unchanged. Changed your mind? Write to ${EMAILS.promo} and we can turn your code back on: you'll be asked to agree first.`,
    ].filter(Boolean), null, { heading: 'Creator program', replyTo: EMAILS.promo });
  }
  if (kind === 'tierUp') {
    // To the creator's own account: their commission rate just went up, and by how much. Sent at the
    // moment it changed, not the next time they happen to open the dashboard.
    const owner = payload.ownerId ? auth.userById(payload.ownerId) : null;
    if (!owner || !owner.email) return Promise.resolve(false);
    return mail.send(owner.email, `You're ${payload.tierLabel} now - ${payload.percent}% commission`, [
      `That's **${payload.payingReferrals} people** who signed up through your link and paid. It moves you from ${payload.fromLabel} to **${payload.tierLabel}**.`,
      `From now on you earn **${payload.percent}%** of what they pay on their first payment, up from ${payload.fromPercent}%. It applies to every commission after this one - the one that promoted you posted at the old rate.`,
      payload.nextLabel
        ? `Next up: **${payload.nextLabel}** at ${payload.nextAt} paying referrals, for ${payload.nextPercent}%.`
        : "That's the top tier. Thank you for sharing Tree Host.",
    ].filter(Boolean), { text: 'Open Creator earnings', url: `${PUBLIC_URL || auth.settings.baseUrl || ''}/dashboard` }, { heading: 'Creator program', replyTo: EMAILS.promo });
  }
  if (kind === 'payoutSent') {
    // To the creator's own account: their money went out, and where to see it.
    const owner = payload.ownerId ? auth.userById(payload.ownerId) : null;
    if (!owner || !owner.email) return Promise.resolve(false);
    const where = {
      Stripe: ['to your connected Stripe account.', 'Stripe moves it to your bank on its usual schedule, normally within a few days. You can see it in your Stripe Express dashboard.'],
      PayPal: ['to your PayPal account.', "It usually shows up in PayPal within minutes. If you don't have a PayPal account on that email yet, PayPal emails you how to claim it (within 30 days)."],
      'Venmo (through PayPal)': ['to your Venmo account.', 'It usually shows up in Venmo within minutes.'],
      Wise: ['to your bank account (by bank transfer, in euros).', 'Bank transfers usually arrive within 1 to 2 working days.'],
    }[payload.via || 'Stripe'] || ['.', ''];
    return mail.send(owner.email, `You've been paid ${payload.amount} USD`, [
      `Your Tree Host creator payout of **${payload.amount} USD** (${payload.code}) was just sent ${where[0]}`,
      where[1],
    ].filter(Boolean), null, { heading: 'Creator payout sent', replyTo: EMAILS.promo });
  }
  if (kind === 'payoutReturned') {
    // To the creator's own account: the payout came back; the money is safe on their balance.
    const owner = payload.ownerId ? auth.userById(payload.ownerId) : null;
    if (!owner || !owner.email) return Promise.resolve(false);
    return mail.send(owner.email, 'Your Tree Host payout came back', [
      `Your creator payout of **${payload.amount} USD** (${payload.code}) came back: ${payload.reason}.`,
      "Don't worry: it's back on your balance. Open Creator earnings on your dashboard, check your payout details and save them again (or choose another method), and it's sent again.",
    ], { text: 'Open Creator earnings', url: `${PUBLIC_URL || auth.settings.baseUrl || ''}/dashboard` }, { heading: 'Payout came back', replyTo: EMAILS.promo });
  }
  if (kind === 'payoutDue') {
    return mail.send(EMAILS.promo, `Creator payout due: ${payload.code}`, [
      `**${payload.name}** (${payload.code}) reached their payout minimum and is owed **${payload.amount} USD**.`,
      `Send it to: ${payload.destination}`,
      payload.payLink ? `One tap to pay it: ${payload.payLink}` : '',
      `Then mark it as sent in Staff Console → Creators (Pay now), so the ledger and their balance stay right. They were told it comes within ${payload.days || 3} days.`,
    ].filter(Boolean), null, { heading: 'Creator payout due', replyTo: EMAILS.promo });
  }
  if (kind !== 'creatorApplication') return Promise.resolve(false);
  return mail.send(EMAILS.promo, 'New creator application', [
    `**${payload.name}** (${payload.platform || 'unknown platform'}, ${payload.handle || 'no handle'}, ${payload.email || 'no email'}) applied to the creator program:`,
    payload.message,
  ], null, { heading: 'New creator application', replyTo: EMAILS.promo });
};
// Application review support: account lookup by username or email + persistence, exactly the
// fields the TASK-018 attach route sets (no new attach path of its own).
creators.hooks.findAccount = (login) => {
  const l = String(login || '').trim().toLowerCase();
  return auth.users.find((u) => (u.username || '').toLowerCase() === l || (u.email || '').toLowerCase() === l) || null;
};
creators.hooks.saveAccount = () => auth.save();

// ---------- emails (the layout is in mail.js) ----------

const siteUrl = (req) => PUBLIC_URL || auth.settings.baseUrl || (req ? publicOrigin(req) : 'https://treehost.online');
const niceDate = (t) => new Date(t).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });

/** Each email as [subject, paragraphs, button, options] (see mail.send). Used for sending and for the previews. */
const EMAIL = {
  welcome: (user, base, verifyLink) => [
    'Welcome to Tree Host!',
    [
      `Hi **${user.username}**, thanks for joining Tree Host. Your account is ready.`,
      verifyLink ? 'First, please confirm your email address. It keeps your account safe and lets us reach you about your servers.' : "Here's how to get your Minecraft server running:",
    ],
    verifyLink ? { text: 'Confirm my email', url: verifyLink } : { text: 'Open my dashboard', url: `${base}/dashboard` },
    {
      heading: `Welcome, ${user.username}!`,
      preheader: 'Your Tree Host account is ready. Here is how to start your server.',
      details: [['1. Pick a plan', 'Sapling, Oak or Redwood, in Billing'], ['2. Create your server', 'Any type and version, downloaded and started for you'], ['3. Join it', 'Copy the address into Minecraft → Multiplayer']],
      after: [`Guides for everything are at ${base}/help.html. Happy building!`],
    },
  ],
  verify: (username, link) => [
    'Confirm your email for Tree Host',
    [`Hi${username ? ` **${username}**` : ''}, please confirm this is your email address by pressing the button below.`],
    { text: 'Confirm my email', url: link },
    { heading: 'Confirm your email', preheader: 'One click to confirm your email address.', after: ["If you didn't create a Tree Host account, you can ignore this email."] },
  ],
  reset: (username, link) => [
    'Reset your Tree Host password',
    [`Hi${username ? ` **${username}**` : ''}, someone (hopefully you) asked to reset the password for your Tree Host account.`, 'Press the button to choose a new one. The link works for one hour and only once.'],
    { text: 'Choose a new password', url: link },
    {
      heading: 'Reset your password',
      preheader: 'Choose a new password for your Tree Host account.',
      after: ["Didn't ask for this? You can ignore this email: your password stays the same. Tree Host staff will **never** ask you for your password."],
    },
  ],
  planActive: (user, sub, base) => [
    `Your ${sub.planName} plan is active`,
    [`Thanks, **${user.username}**! Your ${sub.free ? 'free ' : ''}${sub.planName} plan is ready.`, 'Create your server from the dashboard: pick any server type and version, and Tree Host downloads and starts it for you.'],
    { text: 'Create my server', url: `${base}/dashboard` },
    {
      heading: 'Your plan is ready',
      details: [
        ['Plan', sub.planName],
        ['Memory', `${+(sub.ramMb / 1024).toFixed(1)} GB RAM`],
        ['CPU and disk', `${sub.cpus} core${sub.cpus === 1 ? '' : 's'} · ${sub.diskGb} GB NVMe`],
        ...(sub.periodEnd ? [['Renews', niceDate(sub.periodEnd)]] : sub.freeUntil ? [['Free until', niceDate(sub.freeUntil)]] : []),
      ],
      after: ['You can change your card, see invoices or cancel any time in **Billing**.'],
      replyTo: EMAILS.billing,
    },
  ],
  planEnded: (user, sub, base) => [
    `Your ${sub.planName} plan has ended`,
    [`Hi **${user.username}**, your ${sub.planName} plan has ended, so its server was stopped.`, 'Your worlds and files are kept for **14 days**. Buy a plan in Billing before then to keep them.'],
    { text: 'Open Billing', url: `${base}/dashboard?billing` },
    { heading: 'Your plan has ended', replyTo: EMAILS.billing },
  ],
  // Sent the moment a cancellation goes through (auto-renewal laws ask for a confirmation).
  canceled: (user, sub, base) => {
    const later = sub.status !== 'canceled' && sub.periodEnd && sub.periodEnd > Date.now();
    return [
      `Cancellation confirmed: ${sub.planName}`,
      [
        `Hi **${user.username}**, your ${sub.planName} plan is canceled. **You will not be charged again** for it.`,
        later
          ? `It stays active until **${niceDate(sub.periodEnd)}**, the end of the month you paid for. After that its servers stop, and your worlds and files are kept for 14 days.`
          : 'Its servers were stopped. Your worlds and files are kept for **14 days**: buy a plan in Billing before then to keep them.',
      ],
      { text: 'Open Billing', url: `${base}/dashboard?billing` },
      {
        heading: 'Cancellation confirmed',
        details: [['Plan', sub.planName], ['Canceled on', niceDate(Date.now())], ...(later ? [['Active until', niceDate(sub.periodEnd)]] : [])],
        after: ['Changed your mind? You can buy a plan again any time in **Billing**.'],
        replyTo: EMAILS.billing,
      },
    ];
  },
};

const sendEmail = (to, [subject, paragraphs, button, opts]) => mail.send(to, subject, paragraphs, button, opts);

// ---------- tiny router ----------

const routes = [];
const HANDLED = Symbol('handled');

/** opts.public: no login needed. opts.perm: the permission needed (see rbac.js). */
function route(method, pattern, handler, opts = {}) {
  const keys = [];
  const re = new RegExp('^' + pattern.replace(/:(\w+)/g, (_, k) => (keys.push(k), '([^/]+)')) + '$');
  routes.push({ method, re, keys, handler, opts });
}

const httpError = (status, message, code) => Object.assign(new Error(message), { status, code });

async function readJson(req, limit = 2 * 1024 * 1024) {
  let size = 0;
  const chunks = [];
  for await (const c of req) {
    size += c.length;
    if (size > limit) throw new Error('Request too large');
    chunks.push(c);
  }
  if (!chunks.length) return {};
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

async function readRaw(req, limit) {
  let size = 0;
  const chunks = [];
  for await (const c of req) {
    size += c.length;
    if (size > limit) throw new Error('Request too large');
    chunks.push(c);
  }
  return Buffer.concat(chunks).toString('utf8');
}

/** The request body as bytes (uploads of pictures and other binary files). */
async function readBytes(req, limit) {
  let size = 0;
  const chunks = [];
  for await (const c of req) {
    size += c.length;
    if (size > limit) throw httpError(413, 'That file is too big.');
    chunks.push(c);
  }
  return Buffer.concat(chunks);
}

/**
 * Error text for the browser: never shows host paths (like the data folder) or the names of the services behind
 * Tree Host to anyone without system info access. They get a plain message; the details go to the server log.
 */
const INTERNAL_WORDS = /firebase|realtime database|docker|container|stripe|resend|caddy|service account|ENOENT|EACCES|ECONNREFUSED/i;
function publicMessage(e, user) {
  let msg = (e && e.message) || String(e);
  if (TEAM && !can(user, 'system.view')) {
    // expose: a message written for the person who sees it (e.g. a creator's "Connect with Stripe" answers, or
    // "we can't email codes right now, use your app" at the two-factor step). Opt-in, so other 5xx stay generic.
    const written = e && e.expose === true && e.status >= 400;
    if ((!written && INTERNAL_WORDS.test(msg)) || (e && e.status >= 500 && !written)) {
      console.error(`[Tree Host] error shown generically to ${user ? user.username : 'a visitor'}: ${msg}`);
      return 'Something went wrong on our side. Please try again in a minute, and contact support if it keeps happening.';
    }
    for (const p of [DATA, path.resolve(DATA)]) msg = msg.split(p).join('…');
    msg = msg.replace(/[A-Za-z]:\\[^\s'"]+|\/(?:home|opt|var|srv|root|tmp)\/[^\s'"]+/g, '…');
  }
  return msg;
}

function sendJson(res, status, data, headers = {}) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    ...headers,
  });
  res.end(body);
}

function openInOs(target) {
  const [cmd, args] =
    process.platform === 'win32'
      ? ['explorer.exe', [target]]
      : process.platform === 'darwin'
        ? ['open', [target]]
        : ['xdg-open', [target]];
  spawn(cmd, args, { detached: true, stdio: 'ignore' }).on('error', () => {}).unref();
}

function openBrowser(url) {
  const [cmd, args] =
    process.platform === 'win32'
      ? ['rundll32', ['url.dll,FileProtocolHandler', url]]
      : process.platform === 'darwin'
        ? ['open', [url]]
        : ['xdg-open', [url]];
  spawn(cmd, args, { detached: true, stdio: 'ignore' }).on('error', () => {}).unref();
}

// ---------- auth helpers ----------

/** True for requests from this machine, which is where the reverse proxy (Caddy) connects from. */
// TREEHOST_TRUST_PROXY=1: Tree Host runs behind a managed front end (Google Cloud Run), not Caddy on this machine.
const TRUST_PROXY = env('TRUST_PROXY') === '1';
function fromThisPc(req) {
  if (TRUST_PROXY) return true;
  const a = req.socket.remoteAddress || '';
  return a === '127.0.0.1' || a === '::1' || a === '::ffff:127.0.0.1';
}

// Forwarding headers are only trusted from the local reverse proxy; anyone else could fake them.
// Caddy replaces X-Forwarded-For with the real client address, but passes CF-Connecting-IP through untouched,
// so that one is only trusted when the site really sits behind Cloudflare's proxy (TREEHOST_TRUST_CLOUDFLARE=1).
const TRUST_CLOUDFLARE = env('TRUST_CLOUDFLARE') === '1';
function clientIp(req) {
  if (fromThisPc(req)) {
    const hops = String(req.headers['x-forwarded-for'] || '').split(',').map((x) => x.trim()).filter(Boolean);
    // Caddy replaces the header (one entry). Cloud Run appends the real client to whatever the client sent,
    // so there the last entry is the one that can't be faked.
    const fwd = (TRUST_CLOUDFLARE && req.headers['cf-connecting-ip']) || (TRUST_PROXY ? hops[hops.length - 1] : hops[0]);
    if (fwd) return fwd;
  }
  return req.socket.remoteAddress || 'unknown';
}

// Sanctions (OFAC): no sign-ups or purchases from comprehensively sanctioned countries. The country comes from Cloudflare's
// CF-IPCountry header, so this works once the website is behind Cloudflare (TREEHOST_TRUST_CLOUDFLARE=1).
// TREEHOST_CHECKOUT_BLOCKED_COUNTRIES can also hold back checkout elsewhere (e.g. EU/UK until VAT registration).
const countryList = (v) => new Set(String(v || '').toUpperCase().split(',').map((c) => c.trim()).filter(Boolean));
const BLOCKED_COUNTRIES = countryList(env('BLOCKED_COUNTRIES', 'CU,IR,KP,SY'));
const CHECKOUT_BLOCKED_COUNTRIES = countryList(env('CHECKOUT_BLOCKED_COUNTRIES', ''));
const countryOf = (req) => (TRUST_CLOUDFLARE && fromThisPc(req) ? String(req.headers['cf-ipcountry'] || '').toUpperCase() : '');
function regionCheck(req, checkout = false) {
  const c = countryOf(req);
  if (c && BLOCKED_COUNTRIES.has(c)) throw httpError(451, 'Sorry, Tree Host is not available in your country or region.', 'REGION');
  if (checkout && c && CHECKOUT_BLOCKED_COUNTRIES.has(c)) {
    throw httpError(451, "Sorry, plans can't be bought from your country yet. Join our Discord to hear when they can.", 'REGION');
  }
}

function lanUrls() {
  const ips = Object.values(os.networkInterfaces())
    .flat()
    .filter((i) => i && i.family === 'IPv4' && !i.internal && !i.address.startsWith('169.254.'))
    .map((i) => `http://${i.address}:${PORT}`);
  return [`http://${os.hostname()}:${PORT}`, ...ips];
}

/** decodeURIComponent, or null when the text has a broken % escape ('%E0%A4%A'), which would throw a URIError. */
function decodeOrNull(s) {
  try {
    return decodeURIComponent(s);
  } catch {
    return null;
  }
}

function getCookie(req, name) {
  for (const part of String(req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return decodeOrNull(part.slice(i + 1).trim()); // broken = not set
  }
  return null;
}

function isHttps(req) {
  return (
    fromThisPc(req) &&
    (req.headers['x-forwarded-proto'] === 'https' || /\.(trycloudflare\.com|ts\.net)(:\d+)?$/.test(req.headers.host || ''))
  );
}

const publicUrl = () => PUBLIC_URL;

function sessionCookie(req, token, maxAge = 30 * 86400) {
  return `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${isHttps(req) ? '; Secure' : ''}`;
}

// ---------- several accounts in one browser ----------
// th_session is the active account; th_accounts lists the session tokens of every account signed in on this browser
// (for the account switcher); th_device identifies the browser, so accounts used together are linked.
const ACCOUNTS_COOKIE = 'th_accounts';
const DEVICE_COOKIE = 'th_device';
const MAX_ACCOUNTS = 5;
const cookieStr = (req, name, value, maxAge) => `${name}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${isHttps(req) ? '; Secure' : ''}`;

/** Every account signed in on this browser (still valid), the active one first. */
function browserSessions(req) {
  const tokens = [getCookie(req, SESSION_COOKIE), ...String(getCookie(req, ACCOUNTS_COOKIE) || '').split('.')].filter(Boolean);
  const seen = new Set();
  const out = [];
  for (const token of tokens) {
    const user = auth.userFromSession(token);
    if (user && !seen.has(user.id)) {
      seen.add(user.id);
      out.push({ token, user });
    }
  }
  return out;
}

const validDevice = (d) => (d && /^[\w-]{16,64}$/.test(d) ? d : null);

/**
 * Cookies after signing in (or switching) to `token`: it becomes the active account and the other accounts on this
 * browser stay in the switcher. Also remembers the browser on the account, which links accounts used together.
 */
async function signInCookies(req, token) {
  const user = auth.userFromSession(token);
  const cookies = [];
  let device = validDevice(getCookie(req, DEVICE_COOKIE));
  if (!device) {
    device = crypto.randomBytes(18).toString('base64url');
    cookies.push(cookieStr(req, DEVICE_COOKIE, device, 5 * 365 * 86400));
  }
  const others = browserSessions(req).filter((s) => !user || s.user.id !== user.id).map((s) => s.token);
  cookies.unshift(sessionCookie(req, token), cookieStr(req, ACCOUNTS_COOKIE, [token, ...others].slice(0, MAX_ACCOUNTS).join('.'), 30 * 86400));
  if (user && TEAM) await linkDevice(user, device).catch((e) => console.error(`[accounts] linking failed: ${e.message}`));
  return cookies;
}

/** Records the browser on the account; a new link to a suspended or banned account passes the action on. */
async function linkDevice(user, device) {
  if (!(await auth.recordDevice(user, device))) return;
  if (!rbac.isCustomer(user) || user.restriction) return;
  // Only accounts used in this same browser pass their action on (not everything linked some other way),
  // and never one a staff member has already said is not the same person - an owner's test account
  // must not inherit a ban from the owner, which is the whole reason separating them exists.
  const restricted = auth.accountsOnDevice(device)
    .filter((u) => u !== user && u.restriction && u.restriction.actionId && !auth.linkSeparated(user, u));
  const from = restricted.find((u) => u.restriction.type === 'banned') || restricted[0];
  const parent = from && moderation.find(from.restriction.actionId);
  if (!parent || parent.status !== 'active') return;
  await linkedAction(parent, user, { id: 'system', username: 'Tree Host (automatic)', role: 'system', roleLabel: 'Automatic' }, { auto: true, email: true });
  await moderation.save();
}

function authenticate(req) {
  if (!TEAM) return LOCAL_ADMIN;
  const bearer = /^Bearer\s+(\S+)$/i.exec(req.headers.authorization || '');
  if (bearer) return auth.userFromApiToken(bearer[1]);
  return auth.userFromSession(getCookie(req, SESSION_COOKIE));
}

// ---------- role-based access control (see rbac.js) ----------

/** True if this user has the permission. Personal mode (no accounts) can do everything. */
/** A staff member who still has to turn on two-factor sign-in keeps only what customers can do until they do. */
const needs2fa = (user) => STAFF_2FA && TEAM && !!user && !user.local && rbac.can(user, 'console.access') && !(user.mfa && user.mfa.on);
const can = (user, permission) => !TEAM || (rbac.can(user, permission) && (!needs2fa(user) || rbac.role('customer').permissions.includes(permission)));

function requirePerm(req, permission) {
  if (needs2fa(req.user) && rbac.can(req.user, permission) && !can(req.user, permission)) {
    throw httpError(403, 'Turn on two-factor sign-in (Account → Two-factor sign-in) to use staff tools.', 'MFA_SETUP');
  }
  if (!can(req.user, permission)) {
    const p = PERMISSIONS.find((x) => x.id === permission);
    throw httpError(403, `You don't have access to that${p ? ` (needs: ${p.label})` : ''}.`, 'FORBIDDEN');
  }
}

// ----- infrastructure admin API guard -----
// The /api/admin/infra/* endpoints touch DNS, host agents and the maintenance log, so beyond
// login + permission they get two extra checks: writes must come from a page on this site
// (a browser always sends Origin on POST/PUT/DELETE; a script "outside the site" has no session
// and no origin, so it can't drive these), and every call is rate-limited per staff account and
// per address so the endpoints can't be polled in a loop.
const infraHits = new Map(); // limiter key -> timestamps inside the rolling window
function infraGuard(req, write) {
  const src = req.headers.origin || req.headers.referer || '';
  if (write && !src) throw httpError(403, 'Forbidden', 'FORBIDDEN');
  if (src) {
    let srcHost = '';
    try { srcHost = new URL(src).host; } catch { srcHost = ''; }
    const allowed = new Set(
      [req.headers.host, PUBLIC_URL && new URL(PUBLIC_URL).host, SEO_BASE && new URL(SEO_BASE).host, process.env.RENDER_EXTERNAL_HOSTNAME].filter(Boolean),
    );
    if (!allowed.has(srcHost)) throw httpError(403, 'Forbidden', 'FORBIDDEN');
  }
  const now = Date.now();
  const max = write ? 30 : 120; // per rolling minute, per key
  for (const key of [`infra:u:${req.user.id}`, `infra:ip:${clientIp(req)}`]) {
    const hits = (infraHits.get(key) || []).filter((t) => now - t < 60000);
    if (hits.length >= max) {
      infraHits.set(key, hits);
      throw httpError(429, 'Too many requests. Wait a minute and try again.', 'RATE_LIMIT');
    }
    hits.push(now);
    infraHits.set(key, hits);
  }
  if (infraHits.size > 10000) {
    for (const [k, v] of infraHits) if (!v.length || now - v[v.length - 1] > 60000) infraHits.delete(k);
  }
}

/** Customers see only their own servers; staff with servers.viewAll see every server (to help). */
function canView(user, inst) {
  if (!TEAM) return true;
  if (!user || !inst) return false;
  // Customers can also see the shared demo server
  if (inst.cfg.isSharedDemo && rbac.isCustomer(user)) return true;
  return inst.cfg.owner === user.id || !!memberOf(inst, user) || can(user, 'servers.viewAll');
}

// ---------- sharing a server with friends ----------
// Co-owner: everything except deleting the server, resetting worlds or changing its version (and billing).
// Helper: console, start/stop/restart, commands. Viewer: watch the console and status.
const MEMBER_ROLES = {
  coowner: { label: 'Co-owner', actions: ['view', 'control', 'command', 'plugins', 'files', 'settings', 'deploy'] },
  helper: { label: 'Helper', actions: ['view', 'control', 'command'] },
  viewer: { label: 'Viewer', actions: ['view'] },
};
const memberOf = (inst, user) => (user && inst.cfg.members ? inst.cfg.members.find((m) => m.userId === user.id && auth.userById(m.userId)) : null) || null;

/**
 * What someone may do with a server they can see. Everyone may do everything on their own servers (host-level
 * settings are checked separately). On other people's servers it depends on their role's permissions.
 */
const ACTION_PERMISSION = {
  control: 'servers.operate',
  command: 'servers.operate',
  plugins: 'servers.edit',
  files: 'servers.edit',
  settings: 'servers.edit',
  deploy: 'servers.edit',
  manage: 'servers.destroy',
};
const ACTION_TEXT = {
  control: 'start or stop servers',
  command: 'run console commands',
  plugins: 'change plugins',
  files: 'edit server files',
  settings: 'change server settings',
  deploy: 'deploy plugins',
  manage: 'delete this server, reset its world or change its version',
};

function permissionError(user, action, inst) {
  if (!TEAM) {
    // Local mode: apply demo server restrictions
    if (inst && inst.cfg.isSharedDemo) {
      return ['control', 'command'].includes(action) ? null : "The demo server's files, plugins and settings are read-only. Create your own server to change them.";
    }
    return null;
  }
  if (!user) return 'Please sign in.';
  if (action === 'view' || (inst && inst.cfg.owner === user.id)) return null;
  // The shared demo server: anyone may start, stop and type commands; the rest is read-only for them.
  if (inst && inst.cfg.isSharedDemo && !rbac.isStaff(user)) {
    return ['control', 'command'].includes(action) ? null : "The demo server's files, plugins and settings are read-only. Create your own server to change them.";
  }
  const member = inst ? memberOf(inst, user) : null;
  if (member && !rbac.isStaff(user)) {
    return MEMBER_ROLES[member.role].actions.includes(action) ? null : `As a ${MEMBER_ROLES[member.role].label} on this server you can't ${ACTION_TEXT[action] || action}. Ask the owner.`;
  }
  if (!rbac.isStaff(user)) return 'That is not your server.';
  const perm = ACTION_PERMISSION[action];
  return perm && !can(user, perm) ? `Your role can't ${ACTION_TEXT[action] || action} on other people's servers.` : null;
}

function getFor(req, id, action = 'view') {
  const inst = manager.get(id);
  if (!canView(req.user, inst)) throw httpError(404, 'Server not found');
  const denied = permissionError(req.user, action, inst);
  if (denied) throw httpError(403, denied);
  // A suspended or banned server is read-only for its owner (staff can still look into it).
  if (TEAM && action !== 'view' && inst.cfg.moderation && !rbac.isStaff(req.user)) {
    throw httpError(423, `This server is ${inst.cfg.moderation.type} (action ${inst.cfg.moderation.actionId}). See your inbox for why and to appeal.`, 'SERVER_RESTRICTED');
  }
  return inst;
}

function visibleList(user) {
  return [...manager.instances.values()].filter((i) => canView(user, i)).map((i) => ({
    ...i.toJSON(),
    // Which Tree Host plugin this server is actually running, and whether a newer one is sitting on
    // disk waiting for a restart. staffUpdateWaiting is defined further down, with the sync it goes with.
    staffPlugin: {
      running: i.cfg.staffPluginRunningVersion || '',
      latest: managedPlugins.staffVersion || '',
      updateWaiting: staffUpdateWaiting(i),
    },
  }));
}

function publicOrigin(req) {
  return `${isHttps(req) ? 'https' : 'http'}://${req.headers.host}`;
}

/** Settings that point at files or programs on the host machine need servers.host. */
function checkHostSettings(req, body) {
  if (can(req.user, 'servers.host')) return;
  if (body.java !== undefined && !/^(auto|\d+)$/.test(String(body.java))) throw httpError(403, 'Only people with host access can set a custom Java path.');
  if (body.customJar) throw httpError(403, 'Only people with host access can use a custom server jar from the host machine.');
  if (body.type === 'custom') throw httpError(403, 'Only people with host access can create Custom JAR servers.');
}

/** Staff can only manage people below their own role (Owners can manage everyone). */
function requireOutranks(req, targetId) {
  const target = auth.userById(targetId);
  if (!target || !TEAM || req.user.role === 'owner') return;
  if (rbac.level(target.role) >= rbac.level(req.user.role)) {
    throw httpError(403, `Only someone above ${rbac.role(target.role).label} can do that to this account.`);
  }
}

/** Records a staff action in the audit log (only visible with audit.view). `inst`: the server it was about, if any. */
function audit(req, text, inst = null) {
  if (TEAM) activity.log('audit', who(req), text, inst);
}

// ---------- Server-sent events ----------

const clients = new Map(); // response -> signed-in user
const pendingLogs = new Map();
// Console lines only go to the dashboards showing that server's console. A dashboard says which one with
// POST /api/events/watch (its connection id comes in the "hello" event). Without this, every staff tab got
// every server's console output 10 times a second. A connection that never says (an older dashboard still
// open during a deploy) keeps getting everything it may see, as before.
const watching = new Map(); // response -> server id it shows the console of
const connections = new Map(); // connection id -> response

function broadcast(event, data, inst) {
  const msg = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const [res, user] of clients) if (!inst || canView(user, inst)) res.write(msg);
}

manager.on('status', (inst) => broadcast('status', inst.toJSON(), inst));

// Staff notifications (src/staff-notices.js): each one goes live to the staff members whose role can open it.
staffNotices.listeners.add((n) => {
  const msg = `event: staffnote
data: ${JSON.stringify({ ...n, perm: undefined, to: undefined, unread: true })}

`;
  for (const [res, user] of clients) if (user && TEAM && can(user, 'console.access') && can(user, n.perm) && (!n.to || n.to === user.id)) res.write(msg);
});
activity.listeners.add((e) => {
  if (TEAM) staffNotices.onActivity(e);
});
manager.on('removed', (id) => broadcast('removed', { id }));

// The Players tab (src/players.js): joins, leaves and chat from every server's console.
manager.on('line', (inst, line) => players.onLine(inst, line).catch(() => {}));
manager.on('status', (inst) => {
  if (!inst.proc && inst.status === 'stopped') players.onStopped(inst).catch(() => {});
});
manager.on('removed', (id) => players.forget(id));
let playit = null; // src/playit.js, when TREEHOST_PLAYIT_SECRET_PATH is set (see main)
manager.on('removed', (id) => playit && playit.release(id).catch((e) => console.error(`[playit] ${id}: ${e.message}`)));

// Plugin updates (src/pluginupdates.js): the first start after an update decides whether to keep it.
manager.on('status', (inst) => {
  const u = inst.cfg.pluginUpdate;
  if (u && inst.status === 'running' && (inst.lastStartAt || 0) > u.at) {
    pluginUpdates.confirm(inst);
    inst.sysLog(`Plugin update kept: the server started fine with ${u.items.map((i) => i.newFile).join(', ')}.`);
  }
});
// The owner's own Discord channel (Settings → Discord notifications, src/server-webhooks.js):
// crash + backup/restore lines for THIS server only, so they hear about it in their own Discord
// without watching the dashboard. activity.listeners fires for every event; we filter by webhook.
activity.listeners.add((e) => {
  const inst = e.serverId && manager.instances.get(e.serverId);
  if (!inst || !inst.cfg.serverWebhook) return;
  // A webhook Discord says is gone is switched off rather than retried forever, and the owner is
  // told once - otherwise a deleted channel quietly swallows every crash notice from then on.
  const opts = {
    panelUrl: `${publicUrl()}/dashboard#server/${inst.cfg.id}`,
    onDead: () => {
      inst.cfg.serverWebhook = null;
      manager.save();
      inst.sysLog('That Discord channel no longer exists, so notifications for this server have been switched off. Add a new webhook in Settings.');
      inst.logActivity('server', 'Tree Host', 'switched off the Discord channel for this server: Discord says the webhook is gone');
    },
  };
  if (e.kind === 'crash') serverWebhooks.notify(inst, 'crash', e.text, opts);
  else if (e.kind === 'backup' && /restored/.test(e.text)) serverWebhooks.notify(inst, 'restore', e.text, opts);
  else if (e.kind === 'backup') serverWebhooks.notify(inst, 'backup', e.text, opts);
});

manager.onCrash = (inst) => {
  const u = inst.cfg.pluginUpdate;
  if (!u || (inst.lastStartAt || 0) < u.at) return;
  const back = pluginUpdates.rollback(inst);
  if (!back.length) return;
  inst.sysLog(`The server crashed right after a plugin update, so the update was undone: ${back.map((i) => `${i.newFile} → ${i.oldFile}`).join(', ')}. Start it again to use the old version${back.length === 1 ? '' : 's'}.`);
  inst.logActivity('crash', 'Tree Host', `undid a plugin update after a crash (${back.map((i) => i.oldFile).join(', ')})`);
};

/** Customers see their own servers' activity; staff see server events; sign-ups and billing need activity.viewAll. */
function canSeeEvent(user, e) {
  if (!TEAM) return true;
  if (!user) return false;
  if (e.kind === 'audit') return can(user, 'audit.view');
  if (e.kind === 'moderation') return can(user, 'moderation.view');
  if (e.kind === 'security') return can(user, 'system.view');
  if (e.kind === 'people' || e.kind === 'billing') return can(user, 'activity.viewAll');
  if (e.owner && e.owner === user.id) return true;
  const inst = e.serverId ? manager.instances.get(e.serverId) : null;
  if (inst && memberOf(inst, user)) return true;
  return can(user, 'servers.viewAll') || can(user, 'activity.viewAll');
}
activity.listeners.add((e) => {
  const msg = `event: activity\ndata: ${JSON.stringify(e)}\n\n`;
  for (const [res, user] of clients) if (canSeeEvent(user, e)) res.write(msg);
});

// The customer-facing notification center: server events a customer should hear about become
// inbox items for the owner and members (read state lives in data/user-notifications.json).
// Deliberately narrow - settings tweaks and member changes would spam the inbox.
const NOTIFY_KINDS = new Set(['crash', 'backup', 'start', 'stop', 'deploy', 'security']);
const NOTIFY_SKIP = /downloaded the world|signed in over SFTP/;
activity.listeners.add((e) => {
  if (!e.serverId || !NOTIFY_KINDS.has(e.kind) || NOTIFY_SKIP.test(e.text || '')) return;
  const inst = manager.instances.get(e.serverId);
  if (!inst) return;
  const kindMap = { crash: 'crash', backup: 'backup', deploy: 'update', security: 'security', start: 'start', stop: 'stop' };
  userNotifications.addServer(inst, {
    kind: kindMap[e.kind],
    title: `${e.serverName || 'Server'}: ${e.text}`,
    body: e.text,
    link: { server: e.serverId },
  });
});
const who = (req) => (req.user && !req.user.local ? req.user.username : 'You');
manager.on('log', (id, line) => {
  if (!pendingLogs.has(id)) pendingLogs.set(id, []);
  pendingLogs.get(id).push(line);
});
setInterval(() => {
  for (const [id, lines] of pendingLogs) {
    const inst = manager.instances.get(id);
    if (!inst) continue;
    const msg = `event: log\ndata: ${JSON.stringify({ id, lines })}\n\n`;
    for (const [res, user] of clients) {
      const w = watching.get(res);
      if ((w === undefined || w === id) && canView(user, inst)) res.write(msg);
    }
  }
  pendingLogs.clear();
}, 100);
setInterval(() => {
  for (const res of clients.keys()) res.write(': ping\n\n');
}, 20000);

// ---------- auth & team API ----------

route(
  'GET',
  '/api/auth/me',
  (req, res) => {
    const user = authenticate(req);
    // Accounts signed in before the account switcher existed: remember this browser on them too.
    if (TEAM && user && !user.local) {
      let device = validDevice(getCookie(req, DEVICE_COOKIE));
      if (!device) {
        device = crypto.randomBytes(18).toString('base64url');
        res.setHeader('Set-Cookie', cookieStr(req, DEVICE_COOKIE, device, 5 * 365 * 86400));
      }
      linkDevice(user, device).catch(() => {});
    }
    // Session got renewed past half its TTL? Re-issue the cookie now too (a fresh 30-day Max-Age), so a browser
    // in daily use never has its cookie run out before the server session does. The renewal itself happens in
    // userFromSession (throttled to once an hour); this only fires when that also renewed the expiry.
    if (TEAM && user && !user.local) {
      const renewed = auth.renewedSession(getCookie(req, SESSION_COOKIE));
      if (renewed) res.setHeader('Set-Cookie', [sessionCookie(req, renewed.token, 30 * 86400), ...(res.getHeader('Set-Cookie') || [])]);
    }
    return {
      teamMode: TEAM,
      user: user ? { ...(user.local ? user : auth.publicUser(user)), ...(user.local ? {} : lifetimeOf(user)), roleLabel: rbac.role(user.role).label, ...(TEAM && !user.local && onTeamPage(user) ? { teamProfile: { show: true, title: '', bio: '', ...(user.teamProfile || {}) } } : {}), ...(TEAM && !user.local && onCreatorWall(user) ? { creatorProfile: creatorProfileOf(user) } : {}), ...(TEAM && !user.local && (rbac.isStaff(user) || rbac.can(user, 'creator.announce') || rbac.can(user, 'creator.badge')) ? { staffPrefs: staffPrefsOf(user) } : {}), permissions: TEAM ? rbac.permissionsOf(user).filter((x) => can(user, x)) : PERMISSIONS.map((x) => x.id), creatorOwner: user.local ? null : ((creators.claimFor(user) || {}).code || null), creatorAgreement: user.local ? null : creators.agreementStatus(creators.ownedBy(user.id)), creatorDiscount: creatorDiscountFor(user), ...(TEAM && !user.local && onCreatorWall(user) ? { creatorPage: creatorPageOf(user) } : {}), ...(needs2fa(user) ? { needs2fa: true } : {}) } : null,
      publicUrl: publicUrl(),
      hosted: HOSTED,
      allowSignup: TEAM && auth.settings.allowSignup,
      mailEnabled: mail.enabled(),
      customEmails: TEAM && mail.enabled() && firebase.linksEnabled(),
      discordInvite: DISCORD_INVITE,
      firebase: TEAM ? firebase.publicConfig() : null,
      billingMode: billing.mode,
      staging: stagingSetting(),
      testSite: testSite ? testSite.info() : null,
      isolated: manager.docker,
      allowRoleSet: !HOSTED || manager.allowUnsafe || /^https?:\/\/(localhost|127\.0\.0\.1)[:/]/.test((PUBLIC_URL || '') + '/'),
      lanUrls: TEAM && !HOSTED && HOST !== '127.0.0.1' && user && can(user, 'system.view') ? lanUrls() : [],
    };
  },
  { public: true },
);

// Sign-in with Firebase (email/password or Google): the browser sends its Firebase ID token.
route(
  'POST',
  '/api/auth/firebase',
  async (req, res) => {
    if (!TEAM) throw httpError(400, 'Accounts only exist on a hosted Tree Host.');
    const body = await readJson(req);
    if (body.username) regionCheck(req); // only when a new account is being made
    const r = await auth.firebaseLogin(body, clientIp(req), { ua: req.headers['user-agent'], creatorCodes: creators.activeCodes(), creatorByCode: (c) => creators.byCode(c) });
    if (!r.token) return r;
    if (r.created) {
      activity.log('people', r.user.username, r.user.role === 'customer' ? 'signed up' : `joined as ${rbac.role(r.user.role).label}${r.invite ? ' with an invite link' : ''}`);
      announceReferral(r.user);
      if (r.invite) await inviteUsed(r.user, r.invite);
      if (r.user.email && mail.enabled()) welcomeEmail(req, r.user).catch((e) => console.error(`[mail] welcome email failed: ${e.message}`));
    }
    sendJson(res, 200, { ok: true, created: !!r.created }, { 'Set-Cookie': await signInCookies(req, r.token) });
    return HANDLED;
  },
  { public: true },
);

/** With Firebase sign-in on, the old password endpoints are closed. */
function passwordAuthOnly() {
  if (firebase.authEnabled()) throw httpError(400, 'Please use the sign-in form.', 'USE_FIREBASE');
}

route(
  'POST',
  '/api/auth/login',
  async (req, res) => {
    passwordAuthOnly();
    const token = await auth.login(await readJson(req), clientIp(req), { ua: req.headers['user-agent'] });
    sendJson(res, 200, { ok: true }, { 'Set-Cookie': await signInCookies(req, token) });
    return HANDLED;
  },
  { public: true },
);

route(
  'POST',
  '/api/auth/accept-invite',
  async (req, res) => {
    passwordAuthOnly();
    regionCheck(req);
    const body = await readJson(req);
    const { token, user, invite } = await auth.acceptInvite(body, clientIp(req), { ua: req.headers['user-agent'], creatorCodes: creators.activeCodes(), creatorByCode: (c) => creators.byCode(c) });
    activity.log('people', user.username, `joined as ${rbac.role(user.role).label} with an invite link`);
    await inviteUsed(user, invite);
    sendJson(res, 200, { ok: true }, { 'Set-Cookie': await signInCookies(req, token) });
    return HANDLED;
  },
  { public: true },
);

route(
  'POST',
  '/api/auth/signup',
  async (req, res) => {
    passwordAuthOnly();
    const body = await readJson(req);
    const { user, token } = await auth.signup(body, clientIp(req), { ua: req.headers['user-agent'], creatorCodes: creators.activeCodes(), creatorByCode: (c) => creators.byCode(c), customerReferralByCode: (code) => auth.users.find((u) => u.referralCode === code && u.role === 'customer' && !u.restriction) || null });
    activity.log('people', user.username, 'signed up');
    announceReferral(user);
    try { metrics.count('signup', { ref: body && body.ref, creatorCodes: creators.activeCodes() }); } catch {}
    if (user.email && mail.enabled()) welcomeEmail(req, user).catch((e) => console.error(`[mail] welcome email failed: ${e.message}`));
    sendJson(res, 200, { ok: true }, { 'Set-Cookie': await signInCookies(req, token) });
    return HANDLED;
  },
  { public: true },
);

route('GET', '/api/referrals/me', async (req) => {
  if (req.user.role !== 'customer' || req.user.restriction) throw httpError(403, 'Customer referrals are available to accounts in good standing.');
  if (!req.user.referralCode) {
    req.user.referralCode = crypto.randomBytes(5).toString('hex').toUpperCase();
    await auth.save();
  }
  const invited = auth.users.filter((u) => u.referredBy === req.user.id);
  const paid = invited.filter((u) => billing.paidBefore(u));
  return {
    code: req.user.referralCode,
    link: `${siteUrl(req)}/dashboard?referral=${encodeURIComponent(req.user.referralCode)}`,
    signups: invited.length,
    paidSignups: paid.length,
    rewardsGranted: invited.filter((u) => u.referralRewardGrantedAt).length,
    rewardsPending: invited.filter((u) => u.referralRewardPending).length,
    reward: 'One free 30-day Sapling plan after each referred customer completes their first paid monthly plan.',
    terms: ['One reward per referred customer.', 'Self-referrals and duplicate or abusive accounts are not eligible.', 'The referred account must complete a successful paid monthly plan; free, gifted and lifetime plans do not qualify.', 'Refunded, disputed or suspicious transactions may be reviewed and rewards may be withheld or adjusted; rewards are not automatically clawed back by the system.'],
  };
});

route(
  'POST',
  '/api/auth/forgot',
  async (req) => {
    passwordAuthOnly();
    const { email } = await readJson(req);
    if (!mail.enabled()) throw httpError(400, 'Password reset emails are not set up yet. Please contact support.');
    const r = await auth.createReset(email, clientIp(req));
    if (r) {
      const baseUrl = auth.settings.baseUrl || siteUrl(req);
      await sendEmail(r.user.email, EMAIL.reset(r.user.username, `${baseUrl}/dashboard?reset=${r.token}`));
    }
    // Same answer either way, so nobody can find out which emails have accounts.
    return { ok: true };
  },
  { public: true },
);
route(
  'POST',
  '/api/auth/reset',
  async (req, res) => {
    passwordAuthOnly();
    const token = await auth.resetPassword(await readJson(req), clientIp(req), { ua: req.headers['user-agent'] });
    sendJson(res, 200, { ok: true }, { 'Set-Cookie': await signInCookies(req, token) });
    return HANDLED;
  },
  { public: true },
);

route(
  'POST',
  '/api/auth/logout',
  async (req, res) => {
    const all = String(req.headers['content-length'] || '0') !== '0' ? (await readJson(req).catch(() => ({}))).all : false;
    const sessions = browserSessions(req);
    const current = getCookie(req, SESSION_COOKIE);
    for (const s of sessions) if (all || s.token === current) await auth.logout(s.token);
    await auth.logout(current);
    const left = all ? [] : sessions.filter((s) => s.token !== current);
    if (left.length) {
      // Another account is still signed in on this browser: switch to it.
      sendJson(res, 200, { ok: true, switchedTo: left[0].user.username }, { 'Set-Cookie': await signInCookies(req, left[0].token) });
    } else {
      sendJson(res, 200, { ok: true }, { 'Set-Cookie': [sessionCookie(req, '', 0), cookieStr(req, ACCOUNTS_COOKIE, '', 0)] });
    }
    return HANDLED;
  },
  { public: true },
);

// The account switcher: every account signed in on this browser, and switching between them.
route('GET', '/api/auth/accounts', (req) => {
  if (!TEAM) return { accounts: [], max: MAX_ACCOUNTS };
  const sessions = browserSessions(req);
  return {
    max: MAX_ACCOUNTS,
    accounts: sessions.map(({ user }) => ({
      id: user.id, username: user.username, email: user.email || '', role: user.role, roleLabel: rbac.role(user.role).label,
      active: user.id === req.user.id, restricted: user.restriction ? user.restriction.type : null,
    })),
  };
}, { restrictedOk: true });
route('POST', '/api/auth/switch', async (req, res) => {
  const { userId } = await readJson(req);
  const s = browserSessions(req).find((x) => x.user.id === userId);
  if (!s) throw httpError(404, 'That account is not signed in on this browser any more. Sign in to it again.');
  sendJson(res, 200, { ok: true, username: s.user.username }, { 'Set-Cookie': await signInCookies(req, s.token) });
  return HANDLED;
}, { restrictedOk: true });

// Account → Security → "Signed-in browsers": the sessions of the signed-in account, and signing out of one (or of
// all the others). Any signed-in account can see and revoke its own sessions.
route('GET', '/api/auth/sessions', (req) => {
  if (!TEAM) return { sessions: [] };
  return {
    maxAgeDays: 30,
    sessions: auth.listSessions(req.user, auth.sessionHash(getCookie(req, SESSION_COOKIE))),
  };
});
route('POST', '/api/auth/sessions/revoke', async (req, res) => {
  if (!TEAM) throw httpError(400, 'Sessions only exist in team mode.');
  const body = await readJson(req);
  const currentHash = auth.sessionHash(getCookie(req, SESSION_COOKIE));
  if (body.all) {
    // Keep this session; every other browser where the account is signed in is signed out.
    const n = await auth.revokeOtherSessions(req.user, currentHash);
    return { ok: true, revoked: n };
  }
  const ok = await auth.revokeSession(req.user, body.id);
  if (!ok) throw httpError(404, 'That session was already signed out or has expired.');
  if (auth.sessionHash(getCookie(req, SESSION_COOKIE)).startsWith(String(body.id || ''))) {
    // Revoking the browser you're using right now is a sign-out: clear the cookies too.
    sendJson(res, 200, { ok: true, signedOut: true }, { 'Set-Cookie': [sessionCookie(req, '', 0), cookieStr(req, ACCOUNTS_COOKIE, '', 0)] });
    return HANDLED;
  }
  return { ok: true };
});

const ONBOARDING_STEPS = ['create-server', 'start-server', 'join-server', 'add-plugin', 'create-backup'];
route('GET', '/api/onboarding/checklist', (req) => ({
  steps: ONBOARDING_STEPS,
  completed: req.user.onboardingChecklist && typeof req.user.onboardingChecklist === 'object'
    ? req.user.onboardingChecklist : {},
}));
route('PUT', '/api/onboarding/checklist', async (req) => {
  const body = await readJson(req);
  const incoming = body && body.completed && typeof body.completed === 'object' ? body.completed : {};
  const completed = {};
  for (const key of ONBOARDING_STEPS) completed[key] = incoming[key] === true;
  req.user.onboardingChecklist = completed;
  await auth.save();
  return { steps: ONBOARDING_STEPS, completed };
});

route('PATCH', '/api/auth/me', async (req) => {
  if (!TEAM) throw httpError(400, 'Accounts only exist in team mode.');
  const body = await readJson(req);
  if (req.user.firebaseUid) {
    // Email and password belong to the Firebase account.
    delete body.email;
    if (body.password) throw httpError(400, 'Change your password with "Send password reset email".');
  }
  // A Minecraft name nobody owns shows a default head with nothing explaining it, so it is checked
  // here rather than discovered later. Mojang's proper casing wins: somebody who types "notch" gets
  // "Notch", which is what shows in game. A gamertag is kept as typed - Xbox has no canonical
  // casing to defer to - and the edition is recorded, because it decides what a server command has
  // to say later (a Bedrock player is whitelisted under their Floodgate name, not their gamertag).
  if (body.mcName) {
    const typed = String(body.mcName).trim();
    const prof = await mcProfile(typed);
    if (!prof.ok && prof.reason === 'unknown') {
      throw httpError(400, `There is no Minecraft account called "${typed}". Check the spelling - a Java username is letters, numbers and underscores, and a Bedrock gamertag can have spaces.`, 'MC_NAME_UNKNOWN');
    }
    if (prof.ok) {
      body.mcName = prof.name;
      body.mcEdition = prof.edition;
    }
  }
  await auth.updateUser(req.user, body);
  if (body.mcName !== undefined) syncStaffListsSoon(); // staff badges follow the new Minecraft name right away
  return auth.publicUser(req.user);
});
/**
 * Changing your own username. Its own route rather than part of PATCH /me, because it is the one
 * field here that other people see, that other records already quote, and that somebody could use
 * to walk away from a reputation. All three deserve to be logged rather than slipped into a
 * general-purpose save.
 */
route('POST', '/api/auth/me/username', async (req) => {
  if (!TEAM) throw httpError(400, 'Accounts only exist in team mode.');
  if (req.user.restriction) throw httpError(403, 'You cannot change your username while your account is restricted.');
  const { username } = await readJson(req);
  const r = await auth.changeUsername(req.user, username);
  if (r.renamed) {
    activity.log('people', r.now, `changed their username from ${r.was}`);
    // Staff reading an old record need to be able to follow it; a rename nobody can see is how a
    // moderation history quietly stops matching the person it is about.
    audit(req, `changed their own username from ${r.was} to ${r.now}`);
    publicListCache = null;
    syncStaffListsSoon(); // the staff plugin's name list follows it
  }
  return auth.publicUser(req.user);
});

route('GET', '/api/auth/tokens', (req) => (TEAM ? auth.listApiTokens(req.user) : []));
route('POST', '/api/auth/tokens', async (req) => {
  if (!TEAM) throw httpError(400, 'API tokens only exist in team mode.');
  return { token: await auth.createApiToken(req.user, (await readJson(req)).name) };
});
route('DELETE', '/api/auth/tokens/:tid', async (req, res, p) => {
  await auth.deleteApiToken(req.user, p.tid);
  return { ok: true };
});

// Local testing only: set your role directly (without admin emails or invites)
route('POST', '/api/auth/set-role', async (req) => {
  if (HOSTED && !manager.allowUnsafe && !/^https?:\/\/(localhost|127\.0\.0\.1)[:/]/.test((PUBLIC_URL || '') + '/')) throw httpError(403, 'Role changes are not available on the live site.');
  if (!req.user) throw httpError(401, 'Sign in first.');
  const { role } = await readJson(req);
  // Allow from any IP in LAN share mode (TREEHOST_ALLOW_UNSAFE), otherwise localhost only.
  const ip = clientIp(req);
  if (!manager.allowUnsafe && ip !== '127.0.0.1' && ip !== '::1') throw httpError(403, 'Role changes are only allowed on localhost for local testing.');
  const newRole = cleanRole(role);
  req.user.role = newRole;
  await auth.save();
  activity.log('people', req.user.username, `changed role to ${rbac.role(newRole).label} (local testing)`);
  return { ok: true, role: newRole };
});

const peopleQuery = (q) => require('./people').queryPeople({ users: auth.users, subscriptions: billing.subs,
  instances: [...manager.instances.values()], customerRoles: ['customer', ...CREATOR_ROLES], creatorRoles: CREATOR_ROLES }, q);
route('GET', '/api/admin/people', (req, res, p, q) => {
  const result = peopleQuery(q);
  const users = result.users.map(u => {
    const subs = result.plans.get(u.id) || [];
    const creator = creators.ownedBy(u.id);
    return { ...auth.publicUser(u), accountStatus: require('./people').accountStatus(u),
      servers: result.servers.get(u.id) || 0, activePlans: subs.map(s => s.planName),
      roleLabel: rbac.role(u.role).label,
      linked: auth.linkedAccounts(u).map(x => ({ id: x.id, username: x.username, role: x.role })),
      lifetime: subs.some(s => s.oneTime && billing.usable(s)), prioritySupport: subs.some(s => s.prioritySupport && billing.usable(s)),
      ...(creator ? { creatorOwner: creator.code, creatorAgreement: creators.agreementStatus(creator) } : {}) };
  });
  return { users, page: result.page, pages: result.pages, pageSize: result.pageSize,
    total: result.total, summary: result.summary, groups: result.groups };
}, { perm: 'users.view' });
route('GET', '/api/admin/people/export', (req, res, p, q) => {
  const csv = require('./people').peopleCsv(peopleQuery(q), role => rbac.role(role).label);
  audit(req, 'exported the filtered People list');
  res.writeHead(200, { 'Content-Type': 'text/csv; charset=utf-8', 'Cache-Control': 'no-store',
    'Content-Disposition': `attachment; filename="treehost-people-${new Date().toISOString().slice(0, 10)}.csv"` });
  res.end('\ufeff' + csv);
  return HANDLED;
}, { perm: 'users.view' });
route(
  'GET',
  '/api/team/users',
  () => {
    const counts = auth.sessionCounts();
    return auth.users.map((u) => {
      const subs = billing.forUser(u.id);
      return {
        ...auth.publicUser(u),
        servers: [...manager.instances.values()].filter((i) => i.cfg.owner === u.id && i.isCustomer).length,
        activePlans: subs.filter((x) => x.status === 'active' || x.status === 'past_due').map((x) => x.planName),
        roleLabel: rbac.role(u.role).label,
        linked: auth.linkedAccounts(u).map((x) => ({ id: x.id, username: x.username, role: x.role })),
        sessions: counts.get(u.id) || 0,
        ...lifetimeOf(u),
        // The creator this account owns, and where its Creator Agreement stands (the tag in the users list).
        ...(() => {
          const c = creators.ownedBy(u.id);
          return c ? { creatorOwner: c.code, creatorAgreement: creators.agreementStatus(c) } : {};
        })(),
      };
    });
  },
  { perm: 'users.view' },
);

/** Get detailed user information including activity logs. */
/**
 * Everything support needs to know about an account, in one shape (src/account-support.js).
 *
 * The gathering lives here because it needs half the server - billing, moderation, sessions, the
 * device graph - while the judgement of what any of it means lives in the module, where it can be
 * tested without booting anything.
 */
function supportSummary(u) {
  const subs = billing.forUser(u.id);
  const mods = moderation.forUser(u.id);
  const shared = auth.linkedAccounts(u).map((a) => ({ username: a.username, restricted: !!a.restriction }));
  const failed = auth.recentFailuresFor(u);
  return accountSupport.summary(u, {
    sessions: auth.listSessions(u),
    moderation: mods,
    sharedWith: shared,
    failedLogins: failed,
    emailChangedAt: u.emailChangedAt || null,
    passwordChangedAt: u.passwordChangedAt || null,
    hasPaid: subs.some((x) => x.status === 'active' || x.startedAt),
    paymentFailures: subs.filter((x) => x.status === 'past_due' || x.status === 'unpaid').length,
    mcEdition: u.mcEdition || '',
    discordName: u.discordName || '',
  });
}

route('GET', '/api/admin/users/:uid/details', async (req, res, p) => {
  const u = auth.userById(p.uid);
  if (!u) throw httpError(404, 'User not found');
  
  const subs = billing.forUser(u.id);
  const instances = [...manager.instances.values()].filter((i) => i.cfg.owner === u.id && i.isCustomer);
  const userActivity = activity.events.filter((e) => e.owner === u.id || e.kind === 'people' && e.text.includes(u.username));
  
  return {
    ...auth.publicUser(u),
    createdAt: u.createdAt,
    lastLogin: u.lastLogin,
    firebaseUid: u.firebaseUid,
    mcName: u.mcName,
    restriction: u.restriction,
    prioritySupport: u.prioritySupport,
    // Every name this account has gone by. Moderation records, the audit log and old support chats
    // keep the name as it was at the time, so without this a rename quietly detaches somebody from
    // their own history.
    pastNames: auth.pastNames(u),
    // Whether a Discord account is attached, and which one. Support asks for it constantly - it is
    // often the only name they have for somebody who wrote in from Discord rather than the site.
    discord: u.discordId ? { linked: true, name: u.discordName || '', id: String(u.discordId) } : { linked: false, name: '', id: '' },
    mcEdition: u.mcEdition || (u.mcName ? mcName.editionOf(u.mcName) || 'java' : ''),
    // Where this account is currently signed in, so "was that you?" has an answer.
    sessions: auth.listSessions(u),
    support: supportSummary(u),
    servers: instances.map((i) => ({
      id: i.cfg.id,
      name: i.cfg.name,
      type: i.cfg.type,
      version: i.cfg.version,
      status: i.status,
      memoryMb: i.cfg.memoryMb,
      diskUsedMb: i.diskUsedMb,
      createdAt: i.cfg.createdAt,
    })),
    subscriptions: subs.map((s) => ({
      id: s.id,
      planName: s.planName,
      status: s.status,
      ramMb: s.ramMb,
      startedAt: s.startedAt,
      endsAt: s.endsAt,
    })),
    activity: userActivity.slice(-50).reverse(), // Last 50 activities
    linked: auth.linkedAccounts(u).map((x) => ({ id: x.id, username: x.username, role: x.role })),
    // Shown openly rather than quietly dropped: separating two accounts hides a badge, not a record.
    separated: auth.separations(u),
    ...lifetimeOf(u),
  };
}, { perm: 'users.view' });

/**
 * "These two accounts are not the same person." Sharing a browser is a signal, not a fact - an owner
 * testing a staff account, a family on one PC and two people in a cafe all look identical from here.
 *
 * It does NOT erase the device history. The accounts stop being shown as linked and stop passing
 * moderation actions to each other, and who decided that is kept on both accounts and in the audit
 * log, so a later investigation sees the decision rather than a gap.
 */
/**
 * "Somebody else is in this account." One action, because in a compromise the order matters and
 * the person doing it is in a hurry.
 *
 * Signs out every session first - while an attacker holds a live session, changing the password
 * underneath them achieves nothing - then optionally detaches the things an attacker uses to keep
 * their grip: the Discord link (which can sign them back in) and the email address, if it was
 * changed recently and the owner says it was not them.
 *
 * It never sets a new password. Support handing out a password is how the next compromise starts;
 * the account owner gets a reset link to an address they control, and the existing
 * /reset-password route does that.
 */
route('POST', '/api/admin/users/:uid/secure', async (req, res, p) => {
  requireOutranks(req, p.uid);
  const u = auth.userById(p.uid);
  if (!u) throw httpError(404, 'User not found');
  const b = await readJson(req);
  const reason = String(b.reason || '').trim().slice(0, 300);
  if (!reason) throw httpError(400, 'Say what happened - it goes on the account and in the audit log.');

  const done = [];
  const sessions = auth.listSessions(u).length;
  if (sessions) {
    await auth.revokeAllSessions(u);
    done.push(`signed out ${sessions} session${sessions === 1 ? '' : 's'}`);
  }
  if (b.unlinkDiscord && u.discordId) {
    delete u.discordId;
    delete u.discordName;
    done.push('unlinked Discord');
  }
  if (b.restoreEmail && u.previousEmail) {
    const back = u.previousEmail;
    u.email = back;
    u.emailVerified = false;
    delete u.previousEmail;
    done.push(`put the email back to ${back}`);
  }
  if (b.suspend && !u.restriction) {
    u.restriction = { type: 'suspended', actionId: null, until: null, at: Date.now(), reason: 'Account secured by support' };
    done.push('suspended the account');
  }
  await auth.save();

  const what = done.length ? done.join(', ') : 'no changes were needed';
  audit(req, `secured ${u.username}'s account: ${what} — ${reason}`);
  return { ok: true, did: done, support: supportSummary(u) };
}, { perm: 'users.manage' });

route('POST', '/api/admin/users/:uid/unlink', async (req, res, p) => {
  const u = auth.userById(p.uid);
  if (!u) throw httpError(404, 'No such account.');
  const b = await readJson(req);
  const other = auth.userById(b.otherId);
  if (!other) throw httpError(404, 'No such account to separate it from.');
  if (other.id === u.id) throw httpError(400, 'Pick two different accounts.');
  // Separating is a judgement about two people, so it has to outrank both - otherwise an admin could
  // quietly detach an account from someone above them. Same rule as changing a role (src/rbac.js).
  const outranks = (actor, target) => actor.role === 'owner' || rbac.level(target.role) < rbac.level(actor.role);
  for (const target of [u, other]) {
    if (!outranks(req.user, target)) throw httpError(403, `Only someone above ${rbac.role(target.role).label} can do this to ${target.username}'s account.`);
  }

  const separate = b.separate !== false;
  await auth.separateAccounts(u, other, req.user, { separate });
  audit(req, separate
    ? `said ${u.username} and ${other.username} are not the same person (they share a browser)`
    : `linked ${u.username} and ${other.username} back together`);
  return { separated: auth.separations(u), linked: auth.linkedAccounts(u).map((x) => ({ id: x.id, username: x.username, role: x.role })) };
}, { perm: 'users.manage' });

/** Staff password reset: stores a one-time token; the link is returned only in staging (no email from here). */
route('POST', '/api/admin/users/:uid/reset-password', async (req, res, p) => {
  requireOutranks(req, p.uid);
  const u = auth.userById(p.uid);
  if (!u) throw httpError(404, 'User not found');
  if (!u.firebaseUid) throw httpError(400, 'This account does not use Firebase auth');
  
  // Generate reset token
  const resetToken = crypto.randomBytes(32).toString('hex');
  const resetExpires = Date.now() + 3600000; // 1 hour
  
  // Store reset token
  u.passwordReset = { token: resetToken, expires: resetExpires };
  await auth.save();

  const staging = stagingSetting();
  const resetLink = `${auth.settings.baseUrl || siteUrl(req)}/reset-password?token=${resetToken}`;

  audit(req, `stored a password reset token for ${u.username}`);

  return resetPasswordResponse({ staging, link: resetLink });
}, { perm: 'users.manage' });

/** Request email change (stores the pending change and emails the verification link to the NEW address). */
route('POST', '/api/admin/users/:uid/change-email', async (req, res, p) => {
  requireOutranks(req, p.uid);
  const { newEmail } = await readJson(req);
  if (!newEmail || !newEmail.includes('@')) throw httpError(400, 'Invalid email address');

  const u = auth.userById(p.uid);
  if (!u) throw httpError(404, 'User not found');

  // Generate verification token
  const verifyToken = crypto.randomBytes(32).toString('hex');
  const verifyExpires = Date.now() + 86400000; // 24 hours

  // Store pending email change
  u.pendingEmailChange = { newEmail, token: verifyToken, expires: verifyExpires };
  await auth.save();

  audit(req, `requested email change for ${u.username} to ${newEmail}`);

  // Best-effort branded verification email to the NEW address (same mechanism as welcomeEmail):
  // the change is already persisted, so a send failure must not fail the request.
  const staging = stagingSetting();
  let link = null;
  if (firebase.linksEnabled() && mail.enabled()) {
    link = await firebase
      .emailLink('verify', newEmail, (auth.settings.baseUrl || siteUrl(req)) + '/dashboard')
      .catch(() => null);
  }
  if (link) {
    try {
      await sendEmail(newEmail, EMAIL.verify(u.username, link));
    } catch {
      link = null; // the send failed after the pending change was persisted — report the honest no-email state
    }
  }

  return changeEmailResponse({ staging, newEmail, link });
}, { perm: 'users.manage' });

/** Resend the email-verification link to a staff-visible user (Firebase oobCode + branded email). */
route('POST', '/api/admin/users/:uid/send-verification', async (req, res, p) => {
  requireOutranks(req, p.uid);
  const u = auth.userById(p.uid);
  if (!u) throw httpError(404, 'User not found');
  const result = await sendVerificationFor(u, {
    linksEnabled: () => firebase.linksEnabled(),
    mailEnabled: () => mail.enabled(),
    emailLink: (type, email, continueUrl) => (type === 'verify' ? makeVerifyLink(u, auth.settings.baseUrl || siteUrl(req)) : firebase.emailLink(type, email, continueUrl)),
    sendEmail,
    staging: stagingSetting(),
    baseUrl: auth.settings.baseUrl || siteUrl(req),
  });
  audit(req, `sent a verification email to ${u.username}`);
  return result;
}, { perm: 'users.manage' });
route(
  'POST',
  '/api/team/users/:uid/temp-password',
  async (req, res, p) => {
    requireOutranks(req, p.uid);
    if ((auth.userById(p.uid) || {}).firebaseUid) throw httpError(400, 'This account uses the sign-in form: use "Send password reset email" instead.');
    const password = await auth.tempPassword(p.uid);
    audit(req, `set a temporary password for ${(auth.userById(p.uid) || {}).username}`);
    return { password };
  },
  { perm: 'users.manage' },
);
route(
  'POST',
  '/api/team/invites',
  async (req) => {
    const { role, note, days, planId, months } = await readJson(req);
    rbac.checkRoleChange(req.user, null, role);
    let plan = null;
    if (planId) {
      if (!CREATOR_ROLES.includes(role)) throw httpError(400, 'Only creator invites can come with a free plan.');
      if (!can(req.user, 'billing.manage')) throw httpError(403, 'Giving free plans needs the Manage billing permission.');
      if (!billing.plan(planId)) throw httpError(400, 'Unknown plan.');
      plan = { planId, months };
    }
    const invite = await auth.createInvite(req.user, role, { note, days, plan });
    audit(req, `created a ${rbac.role(role).label} invite link${note ? ` (${String(note).slice(0, 60)})` : ''}${plan ? ' with a free plan' : ''}`);
    // The dashboard reads ?invite= (on a hosted site "/" is the website, which would drop it).
    // Use the configured base URL if set, otherwise fall back to the request's host.
    const baseUrl = auth.settings.baseUrl || publicOrigin(req);
    const made = auth.listInvites().slice(-1)[0];
    return { link: `${baseUrl}/dashboard?invite=${invite}`, expires: made.expires, invite: made };
  },
  { perm: 'users.roles' },
);
route('GET', '/api/team/invites', () => auth.listInvites(), { perm: 'users.roles' });
route('DELETE', '/api/team/invites/:id', async (req, res, p) => {
  await auth.revokeInvite(p.id);
  audit(req, 'revoked an invite link');
  return { ok: true };
}, { perm: 'users.roles' });

/** What an invite link is for, so the sign-up page can say so (the link itself is the secret). */
route('GET', '/api/auth/invite', (req, res, p, q) => {
  const i = auth.findInvite(q.get('invite'));
  if (!i) throw httpError(404, 'This invite link is invalid or has expired. Ask whoever sent it for a new one.');
  const plan = i.plan && billing.plan(i.plan.planId);
  return {
    role: i.role,
    roleLabel: rbac.role(i.role).label,
    customer: rbac.isCustomer({ role: i.role }),
    note: i.note || '',
    invitedBy: i.createdBy,
    expires: i.expires,
    plan: plan ? { name: plan.name, months: i.plan.months } : null,
  };
}, { public: true });

/** Someone who already has an account opens a creator invite while signed in. */
route('POST', '/api/auth/invite/claim', async (req) => {
  const { invite: token } = await readJson(req);
  const before = rbac.role(req.user.role).label;
  const invite = await auth.claimInvite(req.user, token);
  activity.log('people', req.user.username, `became a ${rbac.role(req.user.role).label} with an invite link (was ${before})`);
  await inviteUsed(req.user, invite);
  publicListCache = null;
  syncStaffListsSoon();
  return { ok: true, role: req.user.role, roleLabel: rbac.role(req.user.role).label };
});

/** After an invite is used: the free plan it came with, if any. */
async function inviteUsed(user, invite) {
  if (!invite || !invite.plan) return;
  try {
    const s = await billing.grant(user, invite.plan.planId, invite.createdBy, { months: invite.plan.months, note: `${rbac.role(invite.role).label} invite` });
    activity.log('billing', invite.createdBy, `gave ${user.username} a free ${s.planName} plan with their invite (${invite.plan.months} month${invite.plan.months === 1 ? '' : 's'})`);
  } catch (e) {
    console.error(`[invite] free plan for ${user.username} failed: ${e.message}`);
  }
}
route(
  'PUT',
  '/api/team/users/:uid/role',
  async (req, res, p) => {
    if (p.uid === req.user.id) throw httpError(400, 'Ask someone else to change your own role.');
    const target = auth.userById(p.uid);
    if (!target) throw httpError(404, 'User not found');
    const role = (await readJson(req)).role;
    rbac.checkRoleChange(req.user, target, role);
    const before = rbac.role(target.role).label;
    const u = await auth.setRole(p.uid, role);
    publicListCache = null; // the creator badge on their listed servers
    syncStaffListsSoon(); // and in-game
    audit(req, `changed ${u.username}'s role from ${before} to ${rbac.role(u.role).label}`);
    return auth.publicUser(u);
  },
  { perm: 'users.roles' },
);
route('PUT', '/api/team/settings', async (req) => {
  const body = await readJson(req);
  const wasStaging = stagingSetting();
  const r = await auth.setSettings(body);
  if (body.staging !== undefined && r.staging !== wasStaging) {
    setStaging(r.staging);
    audit(req, `switched the site to ${r.staging ? 'STAGING' : 'LIVE'} mode (${r.staging ? 'server creation and checkout are off' : 'everything is open'})`);
  } else {
    audit(req, `changed site settings (sign-ups ${r.allowSignup ? 'open' : 'closed'})`);
  }
  return { ...r, staging: stagingSetting() };
}, { perm: 'settings.manage' });
route('GET', '/api/team/settings', () => ({ ...auth.settings, staging: stagingSetting() }), { perm: 'settings.manage' });
// ---------- moderation: warnings, suspensions, bans, deletions, appeals, inbox (see moderation.js) ----------

const ACTION_PERM = { warn: 'moderation.act', suspend: 'moderation.act', ban: 'moderation.ban' };
const deletePerm = (target) => (target === 'server' ? 'servers.destroy' : 'users.manage');
const permFor = (type, target) => (type === 'delete' ? deletePerm(target) : ACTION_PERM[type]);
const fmtDate = (t) => new Date(t).toUTCString().replace(/:\d\d GMT$/, ' UTC');

/** What the customer looked like when the action was taken (kept even if the account is deleted later). */
function customerSnapshot(u) {
  if (!u) return {};
  return {
    id: u.id, username: u.username, email: u.email || '', role: u.role, roleLabel: rbac.role(u.role).label,
    createdAt: u.createdAt, lastLogin: u.lastLogin || null, firebase: !!u.firebaseUid, mcName: u.mcName || '',
    plans: billing.forUser(u.id).filter((x) => x.status === 'active' || x.status === 'past_due').map((x) => `${x.planName}${x.free ? ' (free)' : ''}`),
    servers: [...manager.instances.values()].filter((i) => i.cfg.owner === u.id).map((i) => ({ id: i.cfg.id, name: i.cfg.name, type: i.provider.label, version: i.cfg.version })),
    previous: moderation.forUser(u.id).map((a) => `${a.id} (${a.type})`),
  };
}

function serverSnapshot(inst) {
  const plan = manager.planInfo(inst);
  return {
    id: inst.cfg.id, name: inst.cfg.name, type: inst.provider.label, version: inst.cfg.version, createdAt: inst.cfg.createdAt || null,
    plan: plan ? plan.planName : '', address: inst.cfg.publicAddress || inst.cfg.autoAddress || '',
  };
}

const consoleLog = (inst, lines = 500) => inst.logs.slice(-lines).map((l) => l.t).join('\n');

/** The strongest active suspension/ban for an account or server, or null. */
function activeRestriction(match) {
  const active = [...moderation.actions.values()].filter((a) => a.status === 'active' && match(a));
  const pick = active.find((a) => a.type === 'ban') || active.find((a) => a.type === 'suspend');
  return pick ? { type: pick.type === 'ban' ? 'banned' : 'suspended', actionId: pick.id, until: pick.type === 'ban' ? null : pick.until } : null;
}

/** Brings an account's restriction in line with its active actions (stops its servers when restricted). */
async function refreshAccount(userId) {
  const u = auth.userById(userId);
  if (!u) return;
  const r = activeRestriction((a) => a.target === 'account' && a.customer.id === userId);
  if (!r && u.restriction && !u.restriction.actionId) return; // an old-style suspension: lifted from People
  if (JSON.stringify(r) === JSON.stringify(u.restriction ? { type: u.restriction.type, actionId: u.restriction.actionId, until: u.restriction.until } : null)) return;
  await auth.setRestriction(userId, r);
  if (r) for (const inst of manager.instances.values()) if (inst.cfg.owner === userId && inst.proc) inst.stop();
}

/** Same for a server. */
function refreshServer(serverId) {
  const inst = manager.instances.get(serverId);
  if (!inst) return;
  const r = activeRestriction((a) => a.target === 'server' && a.server && a.server.id === serverId);
  inst.cfg.moderation = r;
  manager.save();
  if (r && inst.proc) inst.stop();
  inst.emitStatus();
}

/** Tells the customer: a message in their Tree Host inbox and (optionally) an email. */
async function tellCustomer(a, user, { title, paragraphs, email = true, inbox = true, button = true }) {
  if (!user) return;
  if (inbox) {
    await moderation.message(user.id, { title, body: paragraphs.join('\n\n'), actionId: a ? a.id : null, kind: a ? 'action' : 'message' });
    if (a) a.notified.inbox = true;
  }
  if (email && user.email && mail.enabled()) {
    await mail.send(user.email, title, paragraphs, button && PUBLIC_URL ? { text: 'Open your inbox', url: `${PUBLIC_URL}/dashboard?inbox` } : null, { replyTo: EMAILS.support })
      .then(() => a && (a.notified.email = true))
      .catch((e) => console.error(`[moderation] email to ${user.email} failed: ${e.message}`));
  }
  if (a) await moderation.save();
}

function actionNotice(a) {
  const what = a.target === 'server' ? `your server "${a.server.name}"` : 'your Tree Host account';
  const title = {
    warn: a.target === 'server' ? `A warning about your server "${a.server.name}"` : 'A warning about your Tree Host account',
    suspend: `We've suspended ${what}`,
    ban: `We've banned ${what}`,
    delete: a.target === 'server' ? `We've deleted your server "${a.server.name}"` : "We've deleted your Tree Host account",
  }[a.type];
  const effect = {
    warn: 'No action has been taken on your account this time, but please make sure it does not happen again.',
    suspend: a.target === 'server'
      ? `The server is stopped and can't be started${a.until ? ` until ${fmtDate(a.until)}` : ' until the suspension is lifted'}. Your files are kept.`
      : `You can't use your servers${a.until ? ` until ${fmtDate(a.until)}` : ' until the suspension is lifted'}. Your servers and files are kept.`,
    ban: a.target === 'server'
      ? "The server is stopped and can't be started again."
      : "You can't use Tree Host any more. Your plans have been canceled.",
    delete: a.target === 'server' ? 'The server and its files have been removed.' : 'Your account, its servers and files have been removed.',
  }[a.type];
  const appeal = !a.appealable
    ? 'This decision is final.'
    : a.type === 'delete' && a.target === 'account'
      ? `If you think this is a mistake, reply to this email within 30 days and mention the action number.`
      : 'If you think this is a mistake, you can appeal: open your Tree Host inbox and press "Appeal", or reply to this email. Mention the action number.';
  return { title, paragraphs: [a.message, effect, `Reason: ${REASONS[a.reason]}. Action number: ${a.id}.`, appeal] };
}

const LOG_FILTERS = ['q', 'id', 'username', 'email', 'by', 'server', 'types', 'type', 'target', 'reason', 'status', 'appeal', 'from', 'to', 'sort'];
const logFilters = (q) => Object.fromEntries(LOG_FILTERS.map((k) => [k, q.get(k) || '']));

/**
 * Carries out an action on an account and tells the customer: suspensions and bans lock the account (bans also
 * cancel its plans), deletions remove it (they're told by email first, since the inbox goes with the account).
 */
async function enforceAccountAction(a, user, byName, { email = true } = {}) {
  const notice = actionNotice(a);
  if (a.type === 'suspend' || a.type === 'ban') {
    if (a.type === 'ban') {
      for (const sub of billing.forUser(user.id).filter((x) => x.status === 'active' || x.status === 'past_due')) {
        await billing.cancel(sub.id, `${byName} (ban ${a.id})`).catch((e) => moderation.note(a, 'Tree Host', `Could not cancel plan ${sub.planName}: ${e.message}`));
      }
    }
    await refreshAccount(user.id);
  }
  if (a.type === 'delete') {
    for (const sub of billing.forUser(user.id).filter((x) => x.status === 'active' || x.status === 'past_due')) {
      await billing.cancel(sub.id, `${byName} (deletion ${a.id})`);
    }
    await tellCustomer(a, user, { ...notice, inbox: false, email, button: false });
    for (const s of [...manager.instances.values()]) if (s.cfg.owner === user.id && s.isCustomer) await manager.remove(s.cfg.id);
    await auth.removeUser(user.id);
    await moderation.dropInbox(user.id);
    await supportChat.removeUser(user.id);
    for (const id of await jobs.removeUser(user.id)) await fsp.rm(cvPath(id), { force: true }).catch(() => {});
    for (const s2 of manager.instances.values()) if (s2.cfg.members) s2.cfg.members = s2.cfg.members.filter((m) => m.userId !== user.id);
    manager.save();
    if (user.firebaseUid) await firebase.deleteAuthUser(user.firebaseUid).catch(() => {});
  } else {
    await tellCustomer(a, user, { ...notice, email });
  }
}

/** The same action on a linked account (used in the same browser), with its own number pointing at the first one. */
async function linkedAction(parent, other, by, { auto = false, email = true } = {}) {
  const what = parent.type === 'ban' ? 'banned' : parent.type === 'suspend' ? 'suspended' : parent.type === 'delete' ? 'deleted' : 'warned';
  const child = await moderation.create({
    type: parent.type,
    target: 'account',
    reason: auto ? 'evasion' : parent.reason,
    message: auto
      ? `This account was used on the same device as another Tree Host account that is ${what} (action ${parent.id}). Linked accounts share the same action.`
      : `${parent.message}\n\nThis applies to every account used on the same device, so it also applies to this account (linked to action ${parent.id}).`,
    notes: `Linked to ${parent.id} (${parent.customer.username}): the accounts were used in the same browser.${auto ? ' Applied automatically when the accounts became linked.' : ''}`,
    until: parent.until,
    appealable: parent.appealable,
    by,
    customer: customerSnapshot(other),
    server: null,
  });
  child.parentId = parent.id;
  parent.linked = [...(parent.linked || []), child.id];
  moderation.note(parent, by.username, `Also applied to the linked account ${other.username} (${child.id})`);
  await enforceAccountAction(child, other, by.username, { email });
  moderation.note(child, 'Tree Host', `Customer told by ${[child.notified.inbox && 'inbox', child.notified.email && 'email'].filter(Boolean).join(' and ') || 'nothing'}`);
  activity.log('moderation', by.username, `${what} the linked account ${other.username} (${child.id}, linked to ${parent.id})`);
  return child;
}

/** Lifting an action also lifts the ones it passed on to linked accounts. */
async function liftLinked(a, by, reason) {
  for (const id of a.linked || []) {
    const child = moderation.find(id);
    if (!child || child.status !== 'active') continue;
    await moderation.lift(child, by, `Lifted together with ${a.id}: ${reason}`);
    await refreshAccount(child.customer.id);
    await tellCustomer(child, auth.userById(child.customer.id), {
      title: 'Your Tree Host account can be used again',
      paragraphs: [`We've lifted the ${child.type === 'ban' ? 'ban' : 'suspension'} (action ${child.id}).`, String(reason || '').trim(), 'Thanks for your patience.'].filter(Boolean),
    });
  }
}

route('GET', '/api/admin/actions', (req, res, p, q) => ({
  actions: moderation.search(logFilters(q)),
  pendingAppeals: [...moderation.actions.values()].filter((a) => a.appeal && a.appeal.status === 'pending').length,
  total: moderation.actions.size,
  counts: Object.fromEntries(Object.keys(TYPES).map((t) => [t, [...moderation.actions.values()].filter((a) => a.type === t).length])),
  types: TYPES,
  reasons: REASONS,
}), { perm: 'moderation.view' });

route('GET', '/api/admin/actions.csv', (req, res, p, q) => {
  const cell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const rows = [['Action', 'Type', 'Target', 'Status', 'Reason', 'Customer', 'Email', 'Server', 'Taken by', 'Taken at (UTC)', 'Ends (UTC)', 'Appeal', 'Evidence']];
  for (const a of moderation.search(logFilters(q))) {
    rows.push([a.id, a.typeLabel, a.target, a.status, a.reasonLabel, a.customer.username, a.customer.email, a.server ? a.server.name : '', a.by,
      new Date(a.createdAt).toISOString(), a.until ? new Date(a.until).toISOString() : '', a.appeal || '', a.evidence]);
  }
  audit(req, `exported the action logs (CSV${[...q.keys()].length ? ', filtered' : ''})`);
  res.writeHead(200, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="tree-host-action-logs-${new Date().toISOString().slice(0, 10)}.csv"`, 'Cache-Control': 'no-store' });
  res.end(`﻿${rows.map((r) => r.map(cell).join(',')).join('\r\n')}\r\n`);
  return HANDLED;
}, { perm: 'moderation.view' });

route('GET', '/api/admin/actions/:aid', (req, res, p) => moderation.full(moderation.get(p.aid)), { perm: 'moderation.view' });

route('GET', '/api/admin/actions/:aid/report.pdf', async (req, res, p, q) => {
  const a = moderation.get(p.aid);
  const pdf = await moderation.report(a, `${req.user.username} (${rbac.role(req.user.role).label})`);
  audit(req, `${q.get('download') ? 'downloaded' : 'viewed'} the PDF report for ${a.id}`);
  res.writeHead(200, {
    'Content-Type': 'application/pdf',
    'Content-Disposition': `${q.get('download') ? 'attachment' : 'inline'}; filename="Tree-Host-${a.id}.pdf"`,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(pdf);
  return HANDLED;
}, { perm: 'moderation.view' });

route('GET', '/api/admin/actions/:aid/evidence/:eid', async (req, res, p) => {
  const { ev, data } = await moderation.evidenceFile(moderation.get(p.aid), p.eid);
  res.writeHead(200, {
    'Content-Type': ev.kind === 'image' ? 'image/jpeg' : 'text/plain; charset=utf-8',
    'Content-Disposition': `inline; filename="${ev.name.replace(/"/g, '')}"`,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(data);
  return HANDLED;
}, { perm: 'moderation.view' });

/**
 * Takes an action. Body: { target: 'account'|'server', userId | serverId, type, reason, message, notes, days (suspensions,
 * 0 = until lifted), appealable, email, includeLog, evidence: [{ kind, name, data | text }] }
 */
route('POST', '/api/admin/actions', async (req) => {
  const b = await readJson(req, 40 * 1024 * 1024);
  const target = b.target === 'server' ? 'server' : 'account';
  if (!['warn', 'suspend', 'ban', 'delete'].includes(b.type)) throw httpError(400, 'Pick what to do: warning, suspension, ban or deletion.');
  requirePerm(req, permFor(b.type, target));
  let inst = null;
  let user;
  if (target === 'server') {
    inst = manager.get(b.serverId);
    if (!inst) throw httpError(404, 'Server not found');
    user = auth.userById(inst.cfg.owner);
  } else {
    user = auth.userById(b.userId);
    if (!user) throw httpError(404, 'Account not found');
  }
  if (user && user.id === req.user.id) throw httpError(400, "You can't take action on your own account or servers. Ask another staff member.");
  if (user) requireOutranks(req, user.id);
  if (user && user.role === 'owner' && target === 'account' && b.type !== 'warn') throw httpError(400, 'Owners cannot be suspended, banned or deleted. Change their role first.');
  const days = Math.max(0, Math.min(3650, Math.round(Number(b.days) || 0)));
  const evidence = Array.isArray(b.evidence) ? b.evidence.slice(0, 20) : [];
  // Accounts used in the same browser get the same action (each with its own number). Staff at or above your level are skipped.
  const linked = target === 'account' && b.includeLinked !== false && user ? auth.linkedAccounts(user) : [];
  const linkedOk = linked.filter((u) => u.id !== req.user.id && rbac.isCustomer(u)); // staff accounts are never included

  const a = await moderation.create({
    type: b.type, target, reason: b.reason, message: b.message, notes: b.notes, appealable: b.appealable !== false,
    until: b.type === 'suspend' && days ? Date.now() + days * 86400000 : null,
    by: { id: req.user.id, username: req.user.username, role: req.user.role, roleLabel: rbac.role(req.user.role).label },
    customer: customerSnapshot(user),
    server: inst ? serverSnapshot(inst) : null,
  });
  // Any in-game report naming this person's Minecraft name now says an action was taken on it.
  gameReports.noteAction(a, user);
  // Repeat infringers (Terms section 7): the third valid copyright notice in 12 months means the account is closed.
  if (a.reason === 'copyright' && user && moderation.copyrightStrikes(user.id) >= 3 && TEAM) {
    staffNotices.add({ section: 'people', perm: 'moderation.ban', title: 'Repeat copyright infringer', text: `${user.username} now has ${moderation.copyrightStrikes(user.id)} valid copyright notices in 12 months (latest ${a.id}). The Terms say the account is closed: ban or delete it.`, link: 'moderation' });
    moderation.note(a, 'Tree Host', 'Third valid copyright notice in 12 months: the Terms require closing this account.');
  }
  // Evidence: what staff attached, plus the console log(s) when asked (the proof is kept even if the server goes).
  for (const item of evidence) await moderation.addEvidence(a, item, req.user.username).catch((e) => moderation.note(a, 'Tree Host', `Evidence "${item.name}" was not saved: ${e.message}`));
  if (b.includeLog !== false) {
    const servers = inst ? [inst] : [...manager.instances.values()].filter((i) => user && i.cfg.owner === user.id);
    for (const s of servers) {
      const log = consoleLog(s);
      if (log.trim()) await moderation.addEvidence(a, { kind: 'log', name: `Console log of ${s.cfg.name} (last 500 lines).txt`, text: log }, 'Tree Host (automatic)');
    }
  }

  // Do it.
  if (target === 'account') {
    await enforceAccountAction(a, user, req.user.username, { email: b.email !== false });
    for (const other of linked.filter((u) => !linkedOk.includes(u))) moderation.note(a, 'Tree Host', `Linked account ${other.username} was skipped (staff account)`);
    for (const other of linkedOk) await linkedAction(a, other, a.by, { email: b.email !== false });
  } else {
    if (a.type === 'suspend' || a.type === 'ban') {
      refreshServer(inst.cfg.id);
      inst.sysLog(`This server was ${a.type === 'ban' ? 'banned' : 'suspended'} by Tree Host staff (action ${a.id}).`);
    }
    if (a.type === 'delete') {
      inst.logActivity('server', who(req), `deleted server "${inst.cfg.name}" (action ${a.id})`);
      await manager.remove(inst.cfg.id);
      billing.detachServer(inst.cfg.id);
    }
    if (a.type !== 'delete' || user) await tellCustomer(a, user, { ...actionNotice(a), email: b.email !== false });
  }

  const subject = target === 'server' ? `the server "${a.server.name}"${user ? ` of ${user.username}` : ''}` : `the account ${a.customer.username}`;
  moderation.note(a, 'Tree Host', `Customer told by ${[a.notified.inbox && 'inbox', a.notified.email && 'email'].filter(Boolean).join(' and ') || 'nothing (no email address or email is off)'}`);
  await moderation.save();
  audit(req, `${{ warn: 'warned', suspend: 'suspended', ban: 'banned', delete: 'deleted' }[a.type]} ${subject} (${a.id}: ${REASONS[a.reason]})${a.linked && a.linked.length ? ` and ${a.linked.length} linked account${a.linked.length === 1 ? '' : 's'}` : ''}`, inst && a.type !== 'delete' ? inst : null);
  return moderation.full(a);
}, { perm: 'console.access' });

route('POST', '/api/admin/actions/:aid/evidence', async (req, res, p) => {
  const a = moderation.get(p.aid);
  const b = await readJson(req, 40 * 1024 * 1024);
  for (const item of (Array.isArray(b.evidence) ? b.evidence : []).slice(0, 20)) await moderation.addEvidence(a, item, req.user.username);
  moderation.note(a, req.user.username, 'Added evidence');
  await moderation.save();
  audit(req, `added evidence to ${a.id}`);
  return moderation.full(a);
}, { perm: 'moderation.act' });

route('POST', '/api/admin/actions/:aid/lift', async (req, res, p) => {
  const a = moderation.get(p.aid);
  requirePerm(req, a.type === 'ban' ? 'moderation.ban' : 'moderation.act');
  const { reason } = await readJson(req);
  if (String(reason || '').trim().length < 5) throw httpError(400, 'Write why it is being lifted.');
  await moderation.lift(a, req.user, reason);
  if (a.target === 'server') refreshServer(a.server.id);
  else await refreshAccount(a.customer.id);
  await liftLinked(a, req.user, reason);
  const user = auth.userById(a.customer.id);
  await tellCustomer(a, user, {
    title: a.target === 'server' ? `Your server "${a.server.name}" can be used again` : 'Your Tree Host account can be used again',
    paragraphs: [`We've lifted the ${a.type === 'ban' ? 'ban' : 'suspension'} (action ${a.id}).`, String(reason).trim(), 'Thanks for your patience.'],
  });
  audit(req, `lifted ${a.id} (${a.type} of ${a.target === 'server' ? `"${a.server.name}"` : a.customer.username})`);
  return moderation.full(a);
}, { perm: 'console.access' });

route('POST', '/api/admin/actions/:aid/appeal', async (req, res, p) => {
  const a = moderation.get(p.aid);
  const { decision, response } = await readJson(req);
  if (!a.appeal || a.appeal.status !== 'pending') throw httpError(400, 'There is no appeal waiting for this action.');
  if (!['accept', 'deny'].includes(decision)) throw httpError(400, 'Accept or deny the appeal.');
  if (String(response || '').trim().length < 5) throw httpError(400, 'Write an answer for the customer.');
  a.appeal.status = decision === 'accept' ? 'accepted' : 'denied';
  a.appeal.response = String(response).trim().slice(0, 4000);
  a.appeal.decidedBy = req.user.username;
  a.appeal.decidedAt = Date.now();
  moderation.note(a, req.user.username, `Appeal ${a.appeal.status}`);
  if (decision === 'accept' && a.status === 'active') {
    await moderation.lift(a, req.user, `Appeal accepted: ${a.appeal.response}`);
    if (a.target === 'server') refreshServer(a.server.id);
    else await refreshAccount(a.customer.id);
    await liftLinked(a, req.user, `Appeal for ${a.id} accepted`);
  }
  await moderation.save();
  await tellCustomer(a, auth.userById(a.customer.id), {
    title: `Your appeal for ${a.id} was ${a.appeal.status}`,
    paragraphs: [
      decision === 'accept'
        ? `Good news: we've accepted your appeal${a.type === 'suspend' || a.type === 'ban' ? ' and lifted the action' : ''}.`
        : "We've looked at your appeal carefully and the decision stays.",
      a.appeal.response,
      `Action number: ${a.id}.`,
    ],
  });
  audit(req, `${a.appeal.status} the appeal for ${a.id}`);
  return moderation.full(a);
}, { perm: 'moderation.appeals' });

// Old-style suspensions (from before actions had numbers) are lifted from People.
route('POST', '/api/team/users/:uid/lift-legacy', async (req, res, p) => {
  requireOutranks(req, p.uid);
  const u = auth.userById(p.uid);
  if (!u || !u.restriction || u.restriction.actionId) throw httpError(400, 'This account has no old-style suspension.');
  await auth.setRestriction(u.id, null);
  audit(req, `lifted the old suspension of ${u.username}`);
  return auth.publicUser(u);
}, { perm: 'moderation.act' });

// Staff message to a customer's inbox (and email).
route('POST', '/api/admin/messages', async (req) => {
  const b = await readJson(req);
  const u = auth.userById(b.userId);
  if (!u) throw httpError(404, 'Account not found');
  const title = String(b.title || '').trim();
  const body = String(b.body || '').trim();
  if (title.length < 3 || body.length < 5) throw httpError(400, 'Write a subject and a message.');
  await tellCustomer(null, u, { title, paragraphs: [...body.split(/\n{2,}/), `From ${req.user.username}, Tree Host ${rbac.role(req.user.role).label}`], email: b.email !== false });
  audit(req, `sent a message to ${u.username}: "${title.slice(0, 80)}"`);
  return { ok: true };
}, { perm: 'messages.send' });

// ----- the customer's side: their inbox, their actions, appeals (allowed while suspended or banned) -----

route('GET', '/api/inbox', (req) => {
  if (!TEAM) return { messages: [], unread: 0 };
  const messages = moderation.inbox(req.user.id);
  return { messages, unread: messages.filter((m) => !m.read).length };
}, { restrictedOk: true });

route('POST', '/api/inbox/read', async (req) => {
  if (TEAM) await moderation.markRead(req.user.id, (await readJson(req)).id || null);
  return { ok: true };
}, { restrictedOk: true });

route('GET', '/api/moderation/mine', (req) => {
  if (!TEAM) return { restriction: null, actions: [] };
  const u = req.user;
  const actions = moderation.forUser(u.id).map((a) => moderation.forCustomer(a));
  const r = u.restriction ? { ...u.restriction, action: actions.find((a) => a.id === u.restriction.actionId) || null } : null;
  return { restriction: r, actions, supportEmail: EMAILS.support };
}, { restrictedOk: true });

route('POST', '/api/moderation/:aid/appeal', async (req, res, p) => {
  const a = moderation.find(p.aid);
  if (!a || a.customer.id !== req.user.id) throw httpError(404, 'Action not found.');
  if (!moderation.forCustomer(a).appealable) throw httpError(400, a.appeal ? 'You have already appealed this.' : 'This action cannot be appealed.');
  const text = String((await readJson(req)).text || '').trim();
  if (text.length < 20) throw httpError(400, 'Tell us why you think this was a mistake (at least 20 characters).');
  a.appeal = { text: text.slice(0, 4000), at: Date.now(), status: 'pending' };
  moderation.note(a, req.user.username, 'Appeal sent');
  await moderation.save();
  activity.log('moderation', req.user.username, `appealed ${a.id} (${TYPES[a.type].toLowerCase()} of ${a.target === 'server' ? `"${a.server.name}"` : 'their account'})`);
  await moderation.message(req.user.id, { title: `We got your appeal for ${a.id}`, body: "Thanks. A member of our team will look at it and you'll get the answer here and by email.", actionId: a.id, kind: 'appeal' });
  if (mail.enabled()) {
    mail.send(EMAILS.support, `New appeal for ${a.id} from ${req.user.username}`, [`${req.user.username} appealed ${a.id} (${TYPES[a.type]} of the ${a.target}).`, text, 'Decide it in the Staff Console → Action logs.'],
      PUBLIC_URL ? { text: 'Open the action', url: `${PUBLIC_URL}/admin#actions/${a.id}` } : null, { community: false, note: 'Sent to the Tree Host team.' }).catch(() => {});
  }
  return moderation.forCustomer(a);
}, { restrictedOk: true });

/**
 * Files on the data disk that no record points at any more. Deleting a row is not deleting the data
 * when the data is a file: this is what makes the Privacy Policy's retention schedule true of the
 * disk as well as the database. Runs once at boot.
 */
async function sweepStrandedFiles() {
  const evidence = await moderation.sweepEvidence();
  const attachments = await supportChat.sweepAttachments();
  if (evidence.length) console.log(`  Removed ${evidence.length} evidence folder(s) whose action record is gone.`);
  if (attachments.length) console.log(`  Removed ${attachments.length} attachment folder(s) whose conversation is gone.`);
}

// Suspensions end by themselves on their end date.
async function expireActions() {
  if (!TEAM) return;
  await moderation.prune().catch(() => {}); // records end 3 years after the action ended (Privacy Policy)
  for (const a of moderation.expired()) {
    await moderation.lift(a, { username: 'Tree Host' }, 'The end date passed', 'expired');
    if (a.target === 'server') refreshServer(a.server.id);
    else await refreshAccount(a.customer.id);
    await tellCustomer(a, auth.userById(a.customer.id), {
      title: a.target === 'server' ? `Your server "${a.server.name}" can be used again` : 'Your suspension has ended',
      paragraphs: [`The suspension (action ${a.id}) ended on ${fmtDate(a.until)}. Welcome back, and please keep to the rules.`],
    });
  }
}

// ---------- activity feed & Discord notifications ----------

route('GET', '/api/activity', (req, res, p, q) => {
  const serverId = q.get('server');
  const limit = Math.min(Number(q.get('limit')) || 100, 500);
  return activity.events
    .filter((e) => canSeeEvent(req.user, e) && (!serverId || e.serverId === serverId))
    .slice(-limit)
    .reverse();
});
route('GET', '/api/team/notifications', () => activity.publicSettings(), { perm: 'settings.manage' });

// ---------- customer notification center ----------
route('GET', '/api/notifications', (req) => ({
  items: userNotifications.list(req.user.id),
  unread: userNotifications.unreadCount(req.user.id),
}));
route('POST', '/api/notifications/read', async (req) => {
  const b = await readJson(req);
  userNotifications.markRead(req.user.id, b.all ? 'all' : b.ids);
  return { ok: true, unread: userNotifications.unreadCount(req.user.id) };
});
route('DELETE', '/api/notifications', (req) => {
  userNotifications.clear(req.user.id);
  return { ok: true };
});

// ---------- customer protection: external requests, appeals, and transparency ----------
route('GET', '/api/protection/public-report', () => customerProtection.publicReport(), { public: true });
route('GET', '/api/protection/cases', (req) => ({ cases: customerProtection.customerCases(req.user.id) }), { restrictedOk: true });
route('POST', '/api/protection/appeals', async (req) => {
  const body = await readJson(req);
  let appeal;
  try { appeal = customerProtection.submitAppeal({ caseId: body.caseId, userId: req.user.id, username: req.user.username, message: body.message }); }
  catch (e) { throw httpError(400, e.message, 'PROTECTION_APPEAL'); }
  await customerProtection.save();
  return { ok: true, appeal: { id: appeal.id, status: appeal.status, createdAt: appeal.createdAt } };
}, { restrictedOk: true });
route('GET', '/api/admin/protection', (req) => ({ ...customerProtection.staffView(), canManage: rbac.can(req.user, 'security.act') }), { perm: 'security.view' });
route('POST', '/api/admin/protection/requests', async (req) => {
  let record;
  const body = await readJson(req);
  if (body.customerId && !auth.userById(String(body.customerId))) throw httpError(400, 'That customer account could not be found.');
  if (body.customerId && !String(body.customerSummary || '').trim()) throw httpError(400, 'Add a customer-facing summary before linking this request to an account.');
  try { record = customerProtection.createRequest(body, req.user.username); }
  catch (e) { throw httpError(400, e.message, 'PROTECTION_REQUEST'); }
  await customerProtection.save();
  return { ok: true, request: record };
}, { perm: 'security.act' });
route('PATCH', '/api/admin/protection/requests/:id', async (req, res, p) => {
  let record;
  try { record = customerProtection.updateRequest(p.id, await readJson(req), req.user.username); }
  catch (e) { throw httpError(400, e.message, 'PROTECTION_REQUEST'); }
  await customerProtection.save();
  return { ok: true, request: record };
}, { perm: 'security.act' });
route('POST', '/api/admin/protection/appeals/:id', async (req, res, p) => {
  let appeal;
  try { appeal = customerProtection.updateAppeal(p.id, await readJson(req), req.user.username); }
  catch (e) { throw httpError(400, e.message, 'PROTECTION_APPEAL'); }
  await customerProtection.save();
  return { ok: true, appeal };
}, { perm: 'security.act' });
route('POST', '/api/admin/protection/disclosures', async (req) => {
  let disclosure;
  try { disclosure = customerProtection.recordDisclosure(await readJson(req), req.user.username); }
  catch (e) { throw httpError(400, e.message, 'PROTECTION_DISCLOSURE'); }
  await customerProtection.save();
  return { ok: true, disclosure };
}, { perm: 'security.act' });
route('PUT', '/api/team/notifications', async (req) => {
  const r = await activity.setSettings(await readJson(req));
  audit(req, 'changed the Discord notification settings');
  return r;
}, { perm: 'settings.manage' });
route(
  'POST',
  '/api/team/notifications/test',
  async (req) => {
    await activity.testDiscord(who(req));
    return { ok: true };
  },
  { perm: 'settings.manage' },
);

// ---------- plans & billing ----------

// staging: plan checkout is switched off, so the website sends Founding Lifetime buyers to the Stripe payment link.
route('GET', '/api/plans', () => ({ ...billing.publicPlans(), staging: stagingSetting() }), { public: true });
// Business details shown on the website, Terms and Privacy pages.
route(
  'GET',
  '/api/site',
  () => ({
    company: env('COMPANY', 'Tree Host'),
    supportEmail: EMAILS.support,
    billingEmail: EMAILS.billing,
    promoEmail: EMAILS.promo,
    dmcaEmail: EMAILS.dmca,
    securityEmail: EMAILS.security,
    // The business's mailing address (the Terms and the DMCA agent need one) and the named copyright agent.
    address: env('ADDRESS', ''),
    dmcaAgent: env('DMCA_AGENT', ''),
    jurisdiction: env('JURISDICTION', ''),
    discord: env('DISCORD_INVITE', ''),
    // Social profiles for the Organization sameAs graph (Google knowledge panel).
    youtube: env('YOUTUBE_URL', ''),
    // The machine customer servers run on (shown on the pricing page; people rightly ask).
    cpu: TEST_SITE ? 'A home PC' : env('CPU', 'AMD Ryzen 7 9700X'),
    cpuDetail: TEST_SITE ? 'Test site: not dedicated hardware, so servers may be slow' : env('CPU_DETAIL', '8 cores, 16 threads, up to 5.5 GHz'),
    hardware: TEST_SITE ? 'A home PC running the Tree Host test site (not the real hosting machine)' : env('HARDWARE', 'OVH RISE-S dedicated server: DDR5 ECC memory, mirrored NVMe SSDs, anti-DDoS'),
    testSite: testSite ? testSite.info() : null,
    location: env('LOCATION', ''),
    allowSignup: auth.settings.allowSignup,
    staging: stagingSetting(),
    // Buyer protection (pre-launch promise, shown on donate/pricing/terms): TREEHOST_PRELAUNCH=1
    // turns the promise on; TREEHOST_LAUNCHED=1 at go-live turns it off. The refund window is how
    // long after go-live the promise still covers purchases (0 = strictly until go-live).
    prelaunch: prelaunchPromise(),
    launched: env('LAUNCHED', '') === '1',
  }),
  { public: true },
);
route('GET', '/api/billing', async (req) => {
  // Paid in Stripe but the webhook hasn't arrived (always the case on a localhost test site): check with Stripe.
  for (const x of billing.pendingFor(req.user.id)) {
    if (x.checkoutSession && ['test', 'live'].includes(billing.mode)) await billing.confirmCheckout(req.user, x.checkoutSession, auth).catch(() => {});
  }
  return billingView(req);
});
const billingView = (req) => ({
  mode: billing.mode,
  currency: billing.publicPlans().currency,
  hasPortal: !!(req.user.stripeCustomerId && billing.mode !== 'demo'),
  subscriptions: billing.forUser(req.user.id).map((x) => ({
    ...billing.publicSub(x),
    serverName: billing.serversOf(x).map((v) => v.name).join(', ') || null,
  })),
});
route('POST', '/api/billing/checkout', async (req) => {
  if (!TEAM) throw httpError(400, 'Billing only exists on a hosted Tree Host.');
  stagingBlock();
  if (rbac.isCustomer(req.user) && !req.user.email) throw httpError(400, 'Add your email address in Account first.');
  regionCheck(req, true);
  const body = await readJson(req);
  const consent = { ...(body.consent || {}), ip: clientIp(req), userAgent: req.headers['user-agent'] };
  const origin = PUBLIC_URL || auth.settings.baseUrl || publicOrigin(req);
  // Someone who signed up through a creator's link gets that creator's viewer discount on their first
  // payment without typing it. A code typed at checkout wins; noCode: true (they removed it) skips it.
  const auto = !body.viewerCode && !body.noCode ? creatorDiscountFor(req.user) : null;
  return billing.checkout(req.user, body.planId, origin, consent, body.viewerCode || (auto && auto.code));
});
route('POST', '/api/billing/confirm', async (req) => billing.publicSub(await billing.confirmCheckout(req.user, (await readJson(req)).sessionId, auth)));
route('POST', '/api/billing/portal', async (req) => billing.portal(req.user, PUBLIC_URL || auth.settings.baseUrl || publicOrigin(req)));
// Promo codes: customers redeem them in Billing (free plans for creators, partners, giveaways).
route('POST', '/api/billing/redeem', async (req) => {
  if (!TEAM) throw httpError(400, 'Codes only exist on a hosted Tree Host.');
  return billing.publicSub(await billing.redeem(req.user, (await readJson(req)).code));
});
route(
  'GET',
  '/api/admin/promos',
  () => billing.promos.map((p) => {
    const x = billing.publicPromo(p);
    x.redeemedBy = x.redeemedBy.map((u) => ({ ...u, username: (auth.userById(u.userId) || {}).username || '(deleted)' }));
    if (x.forUserId) x.forUsername = (auth.userById(x.forUserId) || {}).username || '(deleted)';
    return x;
  }).reverse(),
  { perm: 'promos.manage' },
);
route('POST', '/api/admin/promos', async (req) => {
  const body = await readJson(req);
  // A promo code can't take a creator's code: the same string would mean a free plan in one box
  // and a percent-off checkout code in the other (spec §4/D15 — the collision is bidirectional).
  if (creators.byCode(body.code)) throw httpError(400, `${String(body.code).trim().toUpperCase()} is already a creator code. Pick another.`);
  // "forUser": a username, email or account id. The code then only works for that account, once.
  let target = null;
  if (body.forUser || body.forUserId) {
    const key = String(body.forUserId || body.forUser).trim().toLowerCase();
    target = auth.userById(body.forUserId) || auth.users.find((u) => u.username.toLowerCase() === key || (u.email && u.email === key)) || null;
    if (!target) throw httpError(404, `No account called "${body.forUser || body.forUserId}". Use their username or email.`);
  }
  const c = await billing.createPromo({ ...body, forUserId: target ? target.id : null }, req.user.username);
  audit(req, `created promo code ${c.code} (${c.planName}, ${c.length}, ${target ? `only for ${target.username}` : `${c.maxUses} use${c.maxUses === 1 ? '' : 's'}`})`);
  if (target) c.forUsername = target.username;
  // Optionally email the code straight to them.
  if (target && body.email && target.email && mail.enabled()) {
    await mail.send(target.email, 'A free Tree Host server for you', [
      `Hi **${target.username}**, you've been given a free ${c.planName} plan on Tree Host${c.days ? ` for ${c.length}` : ' for life'}!`,
      'Open Billing, choose **Have a code?**, and paste your code. It only works for your account.',
    ], PUBLIC_URL ? { text: 'Claim my server', url: `${PUBLIC_URL}/dashboard?billing` } : null, {
      heading: 'A free server for you', replyTo: EMAILS.promo,
      details: [['Your code', `**${c.code}**`], ['Plan', c.planName], ['For', c.days ? c.length : 'Life']],
    }).then(() => (c.emailed = true)).catch(() => (c.emailed = false));
  }
  return c;
}, { perm: 'promos.manage' });
route('DELETE', '/api/admin/promos/:code', async (req, res, p) => {
  const c = await billing.disablePromo(p.code);
  audit(req, `disabled promo code ${c.code}`);
  return c;
}, { perm: 'promos.manage' });

// ---------- Creator program (staff: creators.manage) ----------
route('GET', '/api/admin/creators', () => creators.adminList(), { perm: 'creators.manage' });
route('POST', '/api/admin/creators', async (req) => {
  const body = await readJson(req);
  const row = await creators.create(body, req.user.username);
  audit(req, `created creator ${row.code} (${row.name}${row.viewerCode ? `, viewer code ${row.viewerCode.code} at ${row.viewerCode.percentOff}% off` : ''})`);
  return row;
}, { perm: 'creators.manage' });
route('PUT', '/api/admin/creators/:code', async (req, res, p) => {
  const body = await readJson(req);
  const row = await creators.edit(p.code, body, req.user.username);
  audit(req, `updated creator ${row.code}`);
  return row;
}, { perm: 'creators.manage' });
route('DELETE', '/api/admin/creators/:code', async (req, res, p) => {
  const c = creators.byCode(p.code);
  if (!c) throw httpError(404, 'Creator not found');
  const disable = c.status === 'active';
  const row = await creators.setStatus(p.code, disable, req.user.username);
  audit(req, `${disable ? 'disabled' : 're-enabled'} creator ${row.code}`);
  return row;
}, { perm: 'creators.manage' });
route('GET', '/api/admin/creators/:code/ledger', async (req, res, p, q) => {
  const c = creators.byCode(p.code);
  if (!c) throw httpError(404, 'Creator not found');
  const page = creators.ledgerFor(p.code, { before: q.get('before') || undefined });
  return { ...page, funnel: creators.funnelFor(c) };
}, { perm: 'creators.manage' });
route('POST', '/api/admin/creators/:code/payout', async (req, res, p) => {
  const body = await readJson(req);
  await creators.markPayout(p.code, body, req.user.username);
  const row = creators.row(creators.byCode(p.code));
  audit(req, `marked a ${(body.amountCents / 100).toFixed(2)} payout to creator ${row.code} (ref ${body.reference})`);
  return row;
}, { perm: 'creators.manage' });
/** Attach an EXISTING account to a creator (daniel: "someone might already have an account").
 *  Normally attribution happens only at signup (applyRef); this lets staff credit an account
 *  that signed up before the creator shared their link. remove:true clears the attribution.
 *  Earnings count from attach time on — money already in a ledger stays with the creator who
 *  earned it when the account is switched or detached. */
route('POST', '/api/admin/creators/:code/attach', async (req, res, p) => {
  const body = await readJson(req);
  const login = String(body.username || body.email || '').trim().toLowerCase();
  const u = login ? auth.users.find((x) => (x.username || '').toLowerCase() === login || (x.email || '').toLowerCase() === login) : null;
  if (!u) throw httpError(404, 'No account matches that username or email.');
  if (body.remove) {
    const prev = u.creatorCode || null;
    u.creatorCode = null;
    u.creatorId = null;
    await auth.save();
    audit(req, `detached ${u.username} from creator ${prev || 'nothing'} (past commission stays in ${prev || 'no'} ledger)`);
    return { username: u.username, creatorCode: null };
  }
  const c = creators.byCode(p.code);
  if (!c) throw httpError(400, `Unknown creator code ${String(p.code).toUpperCase()}.`);
  if (c.status !== 'active') throw httpError(400, `Creator ${c.code} is disabled — enable them before attaching accounts.`);
  const prev = u.creatorCode || null;
  u.creatorCode = c.code;
  u.creatorId = c.id;
  await auth.save();
  audit(req, `attached ${u.username} to creator ${c.code}${prev && prev !== c.code ? ` (was ${prev} — past commission stays in ${prev}'s ledger)` : ''}${prev === c.code ? ' (already attached — no change)' : ''}`);
  return { username: u.username, creatorCode: c.code };
}, { perm: 'creators.manage' });
/** List creator applications (pending + reviewed, newest first). */
route('GET', '/api/admin/creators/applications', () => creators.applicationsList(), { perm: 'creators.manage' });
/** Accept or deny an application. On accept: creator created (code override or auto-suggested
 *  with a collision suffix) and optionally an existing account attached. The applicant is told
 *  here — email when we have an address, plus their Tree Host inbox when they have an account
 *  — and the notification outcome is recorded on the application (daniel's requirement). */
route('POST', '/api/admin/creators/applications/:id/review', async (req, res, p) => {
  const body = await readJson(req);
  const by = req.user.username;
  const r = await creators.review(p.id, body, by);
  const app = r.application;
  const base = PUBLIC_URL || auth.settings.baseUrl || 'https://treehost.online';
  // Who hears about it: the attached account's email, else a staff-entered address, else the
  // contact email from the application itself (both on accept and deny). Legacy applications
  // with none of those and no account → skip silently, recorded on the application.
  // The applicant hears it at their account's email and at the application's (or, when staff typed one because that was
  // wrong, at the typed one instead).
  const emails = [...new Set([r.account && r.account.email, String(body.email || '').trim() || app.email].filter(Boolean).map((x) => x.toLowerCase()))];
  const email = emails[0] || null;
  const sendAll = async (subject, paras, button, opts, what) => {
    for (const to of emails) {
      await mail.send(to, subject, paras, button, opts)
        .then(() => { sentEmail = true; })
        .catch((e) => console.error(`[creators] ${what} email to ${to} failed: ${e.message}`));
    }
  };
  let sentEmail = false, sentInbox = false, sentGuardian = false;
  if (body.accept) {
    const link = `${base}/${r.creator.code}`;
    const paras = [
      `Hi **${app.name}**, good news: you're in! We've accepted your creator application for ${app.platform || 'your channel'}${app.handle ? ` (${app.handle})` : ''}.`,
      `Your personal code is **${r.creator.code}** — share your link **${link}** and every customer who signs up through it earns you a % of their first payment. Viewers can also use the discount code shown on your earnings page.`,
      r.account
        ? `We've linked your Tree Host account **${r.account.username}** to it: your earnings show up right on your dashboard.`
        : `If you already have a Tree Host account, tell us the username and we'll link it so your earnings show on your dashboard.`,
      creators.payoutHint(),
    ];
    if (email && mail.enabled()) {
      await sendAll('Welcome to the Tree Host creator program', paras,
        { text: 'See my earnings', url: `${base}/creators.html` }, { heading: 'You are a Tree Host creator!', replyTo: EMAILS.promo }, 'acceptance');
    }
    if (r.account) {
      const u = auth.users.find((x) => x.username === r.account.username);
      if (u) {
        await moderation.message(u.id, {
          title: 'Your creator application was accepted',
          body: paras.join('\n\n'),
          kind: 'message',
          from: 'Tree Host',
        }).catch(() => {});
        sentInbox = true;
      }
    }
  } else {
    const paras = [
      `Hi **${app.name}**, thanks for applying to the Tree Host creator program.`,
      `We've decided not to move forward this time${app.reason ? `: ${app.reason}` : '.'}`,
      "That's not a verdict on your channel — you're welcome to apply again later, once your channel and audience have grown.",
    ];
    if (email && mail.enabled()) {
      await sendAll('Your Tree Host creator application', paras, null, { heading: 'About your application', replyTo: EMAILS.promo }, 'decline');
    }
  }
  // Under 18: their parent or guardian gets their own email about the decision.
  const g = r.guardian;
  if (g && g.email && mail.enabled()) {
    const child = app.name;
    const paras = body.accept
      ? [
          `Hi ${g.name},`,
          `We've accepted **${child}**'s application to the Tree Host creator program. Their creator code is **${r.creator.code}**: they earn a commission when people sign up for Minecraft server hosting through their link.`,
          g.approved
            ? 'You already approved the Creator Agreement for them, so they can start right away. Payouts go to a payout account you control.'
            : "They can only start once you've approved the Creator Agreement: please use the link in the email we sent you earlier (or ask them to send a new one from their dashboard).",
          `Questions about the program? Reply to this email.`,
        ]
      : [
          `Hi ${g.name},`,
          `We've decided not to accept **${child}**'s application to the Tree Host creator program this time${app.reason ? `: ${app.reason}` : '.'}`,
          "Nothing more is needed from you, and the approval link we sent you no longer works. They're welcome to apply again later.",
        ];
    await mail.send(g.email, body.accept ? `${child}'s creator application was accepted` : `About ${child}'s creator application`, paras, null,
      { heading: 'Tree Host creator program', replyTo: EMAILS.promo })
      .then(() => { sentGuardian = true; })
      .catch((e) => console.error(`[creators] ${body.accept ? 'acceptance' : 'decline'} email to the guardian ${g.email} failed: ${e.message}`));
  }
  await creators.markNotified(app.id, { email: sentEmail, inbox: sentInbox, guardian: sentGuardian });
  audit(req, `${body.accept ? 'accepted' : 'denied'} creator application ${app.id} (${app.handle || app.name})${r.creator ? ` as ${r.creator.code}` : ''}${r.account ? `, attached ${r.account.username}` : ''}${sentEmail ? `, notified by email (${emails.join(', ')})` : sentInbox ? ', told in their inbox' : ', no address to notify'}${sentGuardian ? `, and their ${r.guardian.relationship} (${r.guardian.email})` : ''}`);
  return {
    ...r,
    notified: { email: sentEmail, inbox: sentInbox, guardian: sentGuardian },
  };
}, { perm: 'creators.manage' });
route(
  'POST',
  '/api/billing/webhook',
  async (req) => {
    const raw = await readRaw(req, 1024 * 1024);
    return billing.webhook(raw, req.headers['stripe-signature'], auth);
  },
  { public: true },
);

route(
  'GET',
  '/api/admin/billing',
  () => ({
    ...billing.adminSummary(),
    plans: billing.plans,
    competitors: billing.competitors(),
    subscriptions: billing.subs
      .filter((x) => x.status !== 'pending')
      .map((x) => ({
        ...billing.publicSub(x),
        userId: x.userId,
        username: (auth.userById(x.userId) || {}).username || '(deleted)',
        serverName: billing.serversOf(x).map((v) => v.name).join(', ') || null,
        stripeSubscriptionId: x.stripeSubscriptionId || null,
      }))
      .reverse(),
  }),
  { perm: 'billing.view' },
);
route('PUT', '/api/admin/plans', async (req) => {
  const r = await billing.setPlans((await readJson(req)).plans);
  audit(req, `changed the plans (${r.map((x) => `${x.name} ${(x.priceCents / 100).toFixed(2)}`).join(', ')})`);
  return r;
}, { perm: 'billing.manage' });
route('PUT', '/api/admin/billing-settings', async (req) => {
  const r = await billing.setSettings(await readJson(req));
  audit(req, `changed the sellable capacity to ${(r.capacityMb / 1024).toFixed(1)} GB`);
  return r;
}, { perm: 'billing.manage' });
route(
  'POST',
  '/api/admin/subscriptions',
  async (req) => {
    const { userId, planId, months, days, note } = await readJson(req);
    const u = auth.userById(userId);
    if (!u) throw httpError(404, 'User not found');
    const s = await billing.grant(u, planId, req.user.username, { months, days, note });
    audit(req, `gave ${u.username} a free ${s.planName} plan (${durationText(s.freeDays)})`);
    return billing.publicSub(s);
  },
  { perm: 'billing.manage' },
);
route(
  'DELETE',
  '/api/admin/subscriptions/:sid',
  async (req, res, p) => {
    const s = await billing.cancel(p.sid, req.user.username);
    audit(req, `canceled ${(auth.userById(s.userId) || {}).username || 'a customer'}'s ${s.planName} plan`);
    return billing.publicSub(s);
  },
  { perm: 'billing.manage' },
);

// ---------- Staff Console (/admin) ----------

/** Numbers for the console's first page; each part only if your role may see it. */
route('GET', '/api/admin/overview', (req) => {
  const u = req.user;
  const all = [...manager.instances.values()];
  const out = {
    servers: { total: all.length, running: all.filter((i) => i.proc).length, suspended: all.filter((i) => i.cfg.suspended).length },
    people: can(u, 'users.view')
      ? auth.users.reduce((acc, x) => ((acc[x.role] = (acc[x.role] || 0) + 1), acc), { total: auth.users.length })
      : null,
    billing: can(u, 'billing.view') ? billing.adminSummary() : null,
    system: can(u, 'system.view')
      ? { totalMemMb: Math.floor(os.totalmem() / 1048576), freeMemMb: Math.floor(os.freemem() / 1048576), uptimeSec: Math.floor(process.uptime()), isolated: manager.docker, node: process.version }
      : null,
    activity: activity.events.filter((e) => e.kind !== 'audit' && canSeeEvent(u, e)).slice(-15).reverse(),
  };
  return out;
}, { perm: 'console.access' });

/** Every server with its owner and plan (support's main tool). */
route('GET', '/api/admin/servers', (req) => [...manager.instances.values()].map((i) => {
  const j = i.toJSON();
  const owner = auth.userById(i.cfg.owner);
  return {
    id: j.id, name: j.name, type: j.typeLabel || j.type, version: j.version, port: j.port, status: j.status,
    running: !!i.proc, suspended: i.cfg.suspended || null, moderation: i.cfg.moderation || null, players: (j.players || []).length, maxPlayers: j.maxPlayers || null,
    memUsedMb: i.memUsedMb || null, memoryMb: Number(i.cfg.memoryMb) || null, diskUsedMb: i.diskUsedMb || null,
    owner: owner ? { id: owner.id, username: owner.username, email: can(req.user, 'users.view') ? owner.email : undefined } : null,
    plan: manager.planInfo(i),
    createdAt: i.cfg.createdAt || null,
  };
}), { perm: 'servers.viewAll' });

/**
 * Staff hand a server to another account (support transfers, selling/gifting a server, account merges).
 * The new owner takes over everything the owner can do; the paid plan follows the server, so the
 * subscription moves to them too. Both accounts get an inbox note; the audit log keeps who did it.
 */
route('POST', '/api/admin/servers/:id/transfer', async (req, res, p) => {
  const inst = manager.instances.get(p.id);
  if (!inst) throw httpError(404, 'No such server.');
  const b = await readJson(req);
  const target = auth.findByLogin(String(b.to || ''));
  if (!target) throw httpError(404, 'No account with that username or email.');
  if (target.id === inst.cfg.owner) throw httpError(400, 'That account already owns this server.');
  if (target.restriction) throw httpError(400, `${target.username} can't own servers right now (their account is ${target.restriction.type}).`);
  const from = inst.cfg.owner ? auth.userById(inst.cfg.owner) : null;
  const oldOwnerId = inst.cfg.owner;
  inst.cfg.owner = target.id;
  // The new owner can't also be listed as a member; the old owner's membership is left as it was
  // (they keep whatever member role they had, or none — a transfer doesn't secretly keep access).
  if (Array.isArray(inst.cfg.members)) inst.cfg.members = inst.cfg.members.filter((m) => m.userId !== target.id);
  // The plan follows the server: move the subscription to the new owner so billing and slots stay right.
  let planNote = '';
  const sub = inst.cfg.subscriptionId ? billing.sub(inst.cfg.subscriptionId) : null;
  if (sub && sub.userId !== target.id) {
    sub.userId = target.id;
    await billing.save();
    planNote = `, and their ${sub.planName} plan moved with it`;
  }
  manager.save();
  const what = `"${inst.cfg.name}" (${inst.cfg.id})`;
  inst.sysLog(`Ownership transferred from ${from ? from.username : 'unknown'} to ${target.username} by ${req.user.username}.`);
  inst.logActivity('server', req.user.username, `transferred the server to ${target.username}`);
  activity.log('server', req.user.username, `transferred ${what} from ${from ? from.username : 'unknown'} to ${target.username}`);
  audit(req, `transferred server ${what} from ${from ? from.username : oldOwnerId || 'none'} to ${target.username}${planNote}`);
  await moderation.message(target.id, {
    title: `You now own "${inst.cfg.name}"`,
    body: `Tree Host staff transferred the server "${inst.cfg.name}" to your account${planNote}. It is in your dashboard under Servers.`,
    kind: 'message',
  }).catch(() => {});
  if (from) {
    await moderation.message(from.id, {
      title: `"${inst.cfg.name}" was transferred`,
      body: `Tree Host staff transferred your server "${inst.cfg.name}" to ${target.username}. You no longer own it.`,
      kind: 'message',
    }).catch(() => {});
  }
  return { ok: true, owner: { id: target.id, username: target.username } };
}, { perm: 'servers.transfer' });

route('GET', '/api/admin/roles', () => rbac.publicRoles(), { perm: 'console.access' });
route('PUT', '/api/admin/roles/:role', async (req, res, p) => {
  const before = rbac.role(p.role).permissions.slice();
  const r = await rbac.setPermissions(p.role, (await readJson(req)).permissions);
  const after = rbac.role(p.role).permissions;
  const added = after.filter((x) => !before.includes(x));
  const removed = before.filter((x) => !after.includes(x));
  publicListCache = null;
  syncStaffListsSoon();
  audit(req, `changed the ${rbac.role(p.role).label} role${added.length ? ` (+ ${added.join(', ')})` : ''}${removed.length ? ` (- ${removed.join(', ')})` : ''}`);
  return r;
}, { perm: 'roles.manage' });
route('POST', '/api/admin/roles/reset', async (req) => {
  const r = await rbac.resetDefaults();
  audit(req, 'reset every role to the default permissions');
  return r;
}, { perm: 'roles.manage' });

route('GET', '/api/admin/audit', (req, res, p, q) => {
  const limit = Math.min(Number(q.get('limit')) || 200, 1000);
  return activity.events.filter((e) => e.kind === 'audit').slice(-limit).reverse();
}, { perm: 'audit.view' });

// ---------- confirming an email address: Tree Host's own links ----------
// Google allows only a few of its verification links per address in a short time, and counted every resend, so
// customers got "too many attempts" without doing anything wrong. Tree Host now makes its own link: a random token
// (only its hash is stored, on the account) valid for VERIFY_TTL. Clicking it marks the email verified in Tree Host
// and, for Firebase accounts, in Firebase too (an admin update, not the limited link service), so sign-in keeps it.
const VERIFY_TTL = 3 * 86400000;
const tokenHash = (t) => crypto.createHash('sha256').update(String(t)).digest('hex');
async function makeVerifyLink(user, baseUrl) {
  if (!user || !user.email) return null;
  const token = crypto.randomBytes(24).toString('hex');
  user.verifyToken = { hash: tokenHash(token), email: user.email, exp: Date.now() + VERIFY_TTL };
  await auth.save();
  return `${baseUrl}/api/auth/verify-email?t=${token}`;
}
route('GET', '/api/auth/verify-email', async (req, res, p, q) => {
  const t = String(q.get('t') || '');
  const user = /^[0-9a-f]{48}$/.test(t) ? auth.users.find((u) => u.verifyToken && u.verifyToken.hash === tokenHash(t)) : null;
  let ok = user && user.verifyToken.exp > Date.now() && user.verifyToken.email === user.email;
  if (ok && user.firebaseUid) {
    // Firebase must agree, or the next sign-in (which copies Firebase's flag) would undo it.
    ok = await firebase.setEmailVerified(user.firebaseUid).then(() => true, (e) => (console.error(`[verify] ${e.message}`), false));
    if (!ok) {
      res.writeHead(302, { Location: '/dashboard?verify=failed', 'Cache-Control': 'no-store' });
      res.end();
      return HANDLED;
    }
  }
  if (ok) {
    const was = user.emailVerified;
    user.emailVerified = true;
    delete user.verifyToken;
    await auth.save();
    if (!was && auth.onEmailVerified) auth.onEmailVerified(user);
  }
  res.writeHead(302, { Location: ok ? '/dashboard?verified=1' : '/dashboard?verify=expired', 'Cache-Control': 'no-store' });
  res.end();
  return HANDLED;
}, { public: true });

/** Welcome email; for an email that isn't verified yet it carries the confirm button. */
async function welcomeEmail(req, user) {
  let verifyLink = null;
  const baseUrl = auth.settings.baseUrl || siteUrl(req);
  if (user.firebaseUid && !user.emailVerified && firebase.linksEnabled()) {
    verifyLink = await makeVerifyLink(user, baseUrl).catch(() => null);
  }
  await sendEmail(user.email, EMAIL.welcome(user, baseUrl, verifyLink));
}

// Our own branded password reset and email confirmation emails (with Firebase making the one-time links).
// Without them set up, the browser asks Firebase to send its plain emails instead ({ fallback: true }).
route('POST', '/api/auth/email-link', async (req) => {
  const b = await readJson(req);
  const type = b.type === 'verify' ? 'verify' : 'reset';
  const email = String(b.email || '').trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw httpError(400, 'Enter your email address.');
  if (!TEAM || !firebase.linksEnabled() || !mail.enabled()) return { ok: true, fallback: true };
  const keys = [`link:${clientIp(req)}`, `link:${email}`];
  auth.checkRate(keys);
  auth.recordFailure(keys);
  const user = auth.users.find((u) => u.email === email);
  const baseUrl = auth.settings.baseUrl || siteUrl(req);
  if (type === 'verify' && !user) return { ok: true }; // same answer either way: nothing to confirm
  const link = type === 'verify' ? await makeVerifyLink(user, baseUrl) : await firebase.emailLink(type, email, `${baseUrl}/dashboard`);
  if (link) await sendEmail(email, type === 'verify' ? EMAIL.verify(user && user.username, link) : EMAIL.reset(user && user.username, link));
  // Same answer either way, so nobody can find out which emails have accounts.
  return { ok: true };
}, { public: true });

// Staff: email status, previews of every email, and a test email to yourself.
const PREVIEW_USER = { username: 'Steve', email: 'steve@example.com' };
const PREVIEW_SUB = { planName: 'Oak', ramMb: 4096, cpus: 2, diskGb: 30, periodEnd: Date.now() + 30 * 86400000 };
const PREVIEWS = {
  welcome: (base) => EMAIL.welcome(PREVIEW_USER, base, `${base}/dashboard`),
  verify: (base) => EMAIL.verify('Steve', `${base}/dashboard`),
  reset: (base) => EMAIL.reset('Steve', `${base}/dashboard`),
  planActive: (base) => EMAIL.planActive(PREVIEW_USER, PREVIEW_SUB, base),
  planEnded: (base) => EMAIL.planEnded(PREVIEW_USER, PREVIEW_SUB, base),
  paymentFailed: (base) => ['Your Tree Host payment failed', ["Hi Steve, we couldn't take the payment for your Oak server.", 'Your server keeps running for 3 days. Please update your card in Billing to keep it online.'], { text: 'Open Billing', url: `${base}/dashboard?billing` }, { replyTo: EMAILS.billing }],
  action: (base) => ["We've suspended your server \"Steve's SMP\"", ['Your server was running a crypto miner, which our Terms of Service do not allow.', "The server is stopped and can't be started for 7 days. Your files are kept.", 'Reason: Crypto mining. Action number: TH-000012.', 'If you think this is a mistake, you can appeal: open your Tree Host inbox and press "Appeal", or reply to this email. Mention the action number.'], { text: 'Open your inbox', url: `${base}/dashboard?inbox` }, {}],
};
route('GET', '/api/admin/emails', () => ({
  enabled: mail.enabled(),
  brandedLinks: firebase.linksEnabled(),
  from: process.env.MAIL_FROM || 'Tree Host <no-reply@treehost.online>',
  inboxes: EMAILS,
  previews: Object.keys(PREVIEWS),
}), { perm: 'settings.manage' });
route('GET', '/api/admin/emails/preview/:kind', (req, res, p) => {
  const make = PREVIEWS[p.kind];
  if (!make) throw httpError(404, 'No such email.');
  const baseUrl = auth.settings.baseUrl || siteUrl(req);
  const [subject, paragraphs, button, opts] = make(baseUrl);
  const { html } = mail.render(subject, paragraphs, button, { ...opts, preview: true });
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Security-Policy': "default-src 'none'; img-src https: data:; style-src 'unsafe-inline'" });
  res.end(html);
  return HANDLED;
}, { perm: 'settings.manage' });
route('POST', '/api/admin/emails/test', async (req) => {
  if (!mail.enabled()) throw httpError(400, 'Emails are off: put RESEND_API_KEY in the settings file and restart.');
  if (!req.user.email) throw httpError(400, 'Your account has no email address.');
  const { kind } = await readJson(req);
  const baseUrl = auth.settings.baseUrl || siteUrl(req);
  await sendEmail(req.user.email, (PREVIEWS[kind] || PREVIEWS.welcome)(baseUrl));
  audit(req, 'sent a test email to themselves');
  return { ok: true, to: req.user.email };
}, { perm: 'settings.manage' });

// Email broadcast: the Owner emails everyone who signed up, or a list of addresses typed in by hand
// (people who haven't signed up yet). Composition and sending both happen here; the composer is in the
// Staff Console → Settings → Broadcast email.
const BROADCAST_MAX = 2000; // addresses per send (Resend rate limits: also why sends are spaced out below)
const BROADCAST_DELAY = 150; // ms between sends
const BROADCAST_SUBJECT_MAX = 120;
const BROADCAST_BODY_MAX = 5000;
const cleanEmailList = (raw) => {
  const list = Array.isArray(raw) ? raw : String(raw || '').split(/[\n,;]+/);
  const seen = new Set();
  const out = [];
  for (let e of list) {
    e = String(e || '').trim().toLowerCase();
    if (!e) continue;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) throw httpError(400, `"${e.slice(0, 80)}" is not a valid email address.`);
    if (!seen.has(e)) {
      seen.add(e);
      out.push(e);
    }
  }
  if (!out.length) throw httpError(400, 'Enter at least one email address.');
  if (out.length > BROADCAST_MAX) throw httpError(400, `That's ${out.length} addresses — the limit is ${BROADCAST_MAX} per send.`);
  return out;
};
const broadcastBody = (body) => {
  const subject = String(body.subject || '').trim();
  const text = String(body.body || '').trim();
  if (!subject) throw httpError(400, 'Enter a subject.');
  if (subject.length > BROADCAST_SUBJECT_MAX) throw httpError(400, `The subject is too long (max ${BROADCAST_SUBJECT_MAX} characters).`);
  if (!text) throw httpError(400, 'Write something in the message.');
  if (text.length > BROADCAST_BODY_MAX) throw httpError(400, `The message is too long (max ${BROADCAST_BODY_MAX} characters).`);
  const paragraphs = text.split(/\n{2,}|\n/).map((p) => p.trim()).filter(Boolean);
  const button = body.button && body.button.text && body.button.url ? { text: String(body.button.text).slice(0, 60), url: String(body.button.url) } : null;
  if (button && !/^https?:\/\//.test(button.url)) throw httpError(400, 'The button link must start with http:// or https://.');
  if (!Array.isArray(paragraphs) || !paragraphs.length) throw httpError(400, 'Write something in the message.');
  return { subject, paragraphs, button };
};
const broadcastFrom = (raw) => {
  if (!mail.allowedFrom(raw)) throw httpError(400, 'Pick one of the Tree Host addresses to send from.');
  return String(raw).trim().toLowerCase();
};
const broadcastAudience = (req, body) => {
  if (body.audience === 'signedup') {
    const recipients = [];
    let skipped = 0;
    for (const u of auth.users) {
      // People who opted out of marketing mail in their account settings are not on this list.
      if (u.marketingOptOut) { skipped++; continue; }
      if (u.email) recipients.push({ email: u.email, user: u });
      else skipped++;
    }
    return { recipients, skipped };
  }
  const optedOut = new Set(auth.users.filter((u) => u.marketingOptOut && u.email).map((u) => u.email));
  return { recipients: cleanEmailList(body.emails).filter((email) => !optedOut.has(email)).map((email) => ({ email, user: auth.users.find((u) => u.email === email) || null })), skipped: 0 };
};
route('GET', '/api/admin/broadcast', () => ({
  enabled: mail.enabled(),
  fromOptions: mail.senders(),
  count: auth.users.filter((u) => u.email && !u.marketingOptOut).length,
}), { perm: 'settings.manage' });
route('POST', '/api/admin/broadcast/preview', async (req, res) => {
  const body = await readJson(req);
  const { subject, paragraphs, button } = broadcastBody(body);
  const from = broadcastFrom(body.from);
  const { html } = mail.render(subject, paragraphs, button, { preview: true, note: 'You are receiving this because you have a Tree Host account or gave us your email address.' });
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Security-Policy': "default-src 'none'; img-src https: data:; style-src 'unsafe-inline'" });
  res.end(html);
  return HANDLED;
}, { perm: 'settings.manage' });
route('POST', '/api/admin/broadcast/send', async (req) => {
  const body = await readJson(req);
  if (!body.confirm) throw httpError(400, 'Not confirmed: press Send again and confirm in the dialog.');
  if (!mail.enabled()) throw httpError(400, 'Emails are off: put RESEND_API_KEY in the settings file and restart.');
  const { subject, paragraphs, button } = broadcastBody(body);
  const from = broadcastFrom(body.from);
  const { recipients, skipped } = broadcastAudience(req, body);
  const sent = [];
  const failed = [];
  for (const { email } of recipients) {
    try {
      await mail.send(email, subject, paragraphs, button, { from });
      sent.push(email);
    } catch (e) {
      failed.push({ email, error: String(e.message || e).slice(0, 200) });
    }
    if (sent.length + failed.length < recipients.length) await new Promise((r) => setTimeout(r, BROADCAST_DELAY));
  }
  audit(req, `sent a broadcast email "${subject}" from ${from} to ${sent.length} recipient(s)${failed.length ? `, ${failed.length} failed` : ''}`);
  return { sent: sent.length, failed, skipped, total: recipients.length };
}, { perm: 'settings.manage' });

// Staff docs: kept out of public/ (so they can't be fetched as static files) and served only to staff.
const STAFF_DOCS_DIR = path.join(__dirname, '..', 'staff-docs');
/**
 * The staff guides, in the order the sidebar shows them: groups together, and inside a group the
 * order somebody should read them in.
 *
 * `perm` is who may read a guide. It is the permission the guide is ABOUT, not the biggest one its
 * readers happen to have - so the Developer guide needs "See system info", which every developer has
 * including one on a trial, rather than "Manage required plugins", which a trial developer does not.
 * That mistake meant the people the guide was written for were the only ones who could not read it.
 */
const STAFF_DOCS = [
  { id: 'onboarding', title: 'Start here: onboarding', icon: 'tree', group: 'Start here', perm: 'console.access' },
  // Everyone with console access, not just Security: most of it is about what staff must not do -
  // sharing accounts, copying data out, and running what a customer asks them to run.
  { id: 'security-policy', title: 'Security policy', icon: 'lock', group: 'Start here', perm: 'console.access' },
  { id: 'external-enforcement-playbook', title: 'External enforcement requests', icon: 'shield', group: 'Security', perm: 'security.view' },
  { id: 'roles', title: 'Roles & permissions', icon: 'key', group: 'Start here', perm: 'console.access' },
  // One guide per role, shown to the roles that hold the permission that role turns on (so an Admin
  // sees Support's too, and a Lead Developer sees the Developer one).
  { id: 'role-support', title: 'Support: your guide', icon: 'lifebuoy', group: 'Your role', perm: 'support.chat' },
  { id: 'role-security', title: 'Security: your guide', icon: 'shield', group: 'Your role', perm: 'security.view' },
  { id: 'role-developer', title: 'Developer: your guide', icon: 'tools', group: 'Your role', perm: 'system.view' },
  { id: 'role-admin', title: 'Admin: your guide', icon: 'card', group: 'Your role', perm: 'billing.manage' },
  { id: 'role-sysadmin', title: 'Systems Administrator: your guide', icon: 'cpu', group: 'Your role', perm: 'infra.view' },
  { id: 'role-owner', title: 'Owner: your guide', icon: 'crown', group: 'Your role', perm: 'roles.manage' },
  // Before the playbook in the list: the playbook is what you read end to end when you start, this
  // is the one you open with somebody waiting.
  { id: 'support-situations', title: 'What to do: every kind of request', icon: 'lifebuoy', group: 'Support', perm: 'support.chat' },
  { id: 'support-playbook', title: 'Support playbook', icon: 'book', group: 'Support', perm: 'support.chat' },
  { id: 'hosting-guide', title: 'Running Tree Host', icon: 'tools', group: 'Technical', perm: 'system.view' },
  { id: 'legal', title: 'Legal: providers and DPA', icon: 'scroll', group: 'Business', perm: 'billing.view' },
];
const staffDocsFor = (user) => STAFF_DOCS.filter((d) => can(user, d.perm)).map(({ perm, ...d }) => d);
route('GET', '/api/staff/docs', (req) => ({ docs: staffDocsFor(req.user) }), { perm: 'console.access' });

// ---------- staff hours: check in / check out (src/shifts.js) ----------
// Range from the browser (its own week and month boundaries, in ms); anything else means "the last 62 days".
const hoursRange = (q) => {
  const from = Number(q.get('from'));
  const to = Number(q.get('to'));
  return { from: Number.isFinite(from) && from > 0 ? from : Date.now() - 62 * 86400000, to: Number.isFinite(to) && to > 0 ? to : Date.now() + 60000 };
};
route('GET', '/api/staff/hours/me', (req, res, p, q) => ({
  open: shifts.openFor(req.user.id),
  shifts: shifts.list({ ...hoursRange(q), userId: req.user.id }).slice(0, 300),
  onNow: shifts.onNow(),
  maxHours: SHIFT_MAX_HOURS,
}), { perm: 'hours.log' });
route('POST', '/api/staff/hours/checkin', async (req) => {
  const sh = shifts.checkIn(req.user, (await readJson(req)).note);
  audit(req, 'checked in');
  return sh;
}, { perm: 'hours.log' });
route('POST', '/api/staff/hours/checkout', async (req) => {
  const sh = shifts.checkOut(req.user, (await readJson(req)).note);
  audit(req, `checked out (${((sh.end - sh.start) / 3600000).toFixed(2)} h)`);
  return sh;
}, { perm: 'hours.log' });
route('GET', '/api/admin/hours', (req, res, p, q) => {
  const range = hoursRange(q);
  const userId = q.get('user') || null;
  return { people: shifts.totals(range), shifts: shifts.list({ ...range, userId }).slice(0, 1000), onNow: shifts.onNow(), range, maxHours: SHIFT_MAX_HOURS };
}, { perm: 'hours.manage' });
route('GET', '/api/admin/hours.csv', (req, res, p, q) => {
  const range = hoursRange(q);
  res.writeHead(200, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="tree-host-staff-hours-${new Date().toISOString().slice(0, 10)}.csv"`, 'Cache-Control': 'no-store' });
  res.end(`﻿${shifts.csv(range).split('\n').join('\r\n')}\r\n`); // the BOM makes Excel read it as UTF-8
  audit(req, 'exported staff hours (CSV)');
  return HANDLED;
}, { perm: 'hours.manage' });
route('PUT', '/api/admin/hours/:id', async (req, res, p) => {
  const sh = shifts.edit(p.id, await readJson(req), req.user.username);
  audit(req, `corrected a shift of ${sh.username}`);
  return sh;
}, { perm: 'hours.manage' });
route('POST', '/api/admin/hours', async (req) => {
  const b = await readJson(req);
  const u = auth.userById(b.userId);
  if (!u || !rbac.can(u, 'hours.log')) throw httpError(404, 'Pick a staff member who logs hours.');
  const sh = shifts.addManual(u, b, req.user.username);
  audit(req, `added a missed shift for ${u.username}`);
  return sh;
}, { perm: 'hours.manage' });
route('DELETE', '/api/admin/hours/:id', async (req, res, p) => {
  const sh = shifts.remove(p.id);
  audit(req, `deleted a shift of ${sh.username} (${new Date(sh.start).toISOString()})`);
  return { ok: true };
}, { perm: 'hours.manage' });
// Staff who log hours, for the "add a missed shift" picker.
route('GET', '/api/admin/hours/staff', () => auth.users.filter((u) => rbac.can(u, 'hours.log')).map((u) => ({ id: u.id, username: u.username, role: u.role })), { perm: 'hours.manage' });
// A forgotten check-out is closed after SHIFT_MAX_HOURS and flagged for whoever manages hours.
setInterval(() => { try { if (TEAM) shifts.autoClose(); } catch (e) { console.error(`Shift check failed: ${e.message}`); } }, 5 * 60 * 1000).unref();

// Two-factor sign-in: set up an authenticator app, turn it on (shows recovery codes once), turn it off.
route('POST', '/api/auth/2fa/setup', async (req) => auth.startTwoFactor(req.user));
route('POST', '/api/auth/2fa/enable', async (req) => {
  const r = await auth.enableTwoFactor(req.user, (await readJson(req)).code);
  activity.log('audit', req.user.username, 'turned on two-factor sign-in');
  return r;
});
route('POST', '/api/auth/2fa/disable', async (req) => {
  if (STAFF_2FA && rbac.can(req.user, 'console.access')) throw httpError(400, 'Staff accounts must keep two-factor sign-in on.');
  await auth.disableTwoFactor(req.user, (await readJson(req)).code);
  activity.log('audit', req.user.username, 'turned off two-factor sign-in');
  return { ok: true };
});

// Two-factor sign-in by email: a 6-digit code to the account's address (works at sign-in, and as a
// fallback when the authenticator app isn't to hand — recovery codes always work too).
const mfaEmailSend = (to, code) =>
  mail.send(to, 'Your Tree Host sign-in code', [
    'Here is your Tree Host sign-in code:',
    `**${code}**`,
    'It works once and for the next 10 minutes. If you weren\u2019t trying to sign in, change your password and turn on two-factor sign-in with an authenticator app.',
  ], null, { community: false, note: 'You get this email because two-factor sign-in by email is on for this account.' });

// Without RESEND_API_KEY nothing can be emailed: say so (a 503 from auth.js) instead of "we sent you a code".
// That is true of the whole site, so it says nothing about any one account.
const mfaMailer = () => {
  if (mail.enabled()) return (to, code) => mfaEmailSend(to, code);
  auth.note2fa('a two-factor code was asked for, but email sending is not set up (RESEND_API_KEY)');
  return undefined;
};

route('POST', '/api/auth/2fa/email/start', async (req) => {
  const r = await auth.startEmailCode(req.user, mfaMailer());
  activity.log('audit', req.user.username, 'started setting up two-factor sign-in by email');
  return r;
});
route('POST', '/api/auth/2fa/email/enable', async (req) => {
  const r = await auth.enableEmailCode(req.user, (await readJson(req)).code);
  activity.log('audit', req.user.username, 'turned on two-factor sign-in by email');
  return r;
});
route('POST', '/api/auth/2fa/email/disable', async (req) => {
  await auth.disableEmailCode(req.user, (await readJson(req)).code);
  activity.log('audit', req.user.username, 'turned off two-factor sign-in by email');
  return { ok: true };
});

// A sign-in code by email: for when the account has two-factor on and the authenticator app isn't to hand.
// The handle ties the code to this attempt (never to the user id, so this can't confirm who has an account).
// Public (it's part of signing in), so limited: per network like the other sign-in emails, and per account in auth.js.
route('POST', '/api/auth/2fa/email/login-code', async (req) => {
  const ip = clientIp(req);
  auth.checkRate([`mfacode:${ip}`]);
  auth.recordFailure([`mfacode:${ip}`], ip, 'mfa');
  const b = await readJson(req);
  // Firebase sign-in (the live site) types an email into Firebase, not into Tree Host, so the browser sends the
  // ID token it got from that first step and the account is found from it. Asking with only a typed login still
  // works for password sign-in. A token that doesn't check out falls back to the typed login.
  let who = typeof b.login === 'string' ? b.login : '';
  if (b.idToken) {
    try {
      who = await auth.firstFactorUser({ idToken: b.idToken }, ip);
    } catch (e) {
      auth.note2fa(`sign-in code: the Firebase sign-in sent with it didn't check out (${e.message})`);
    }
  }
  return auth.sendLoginEmailCode(who, mfaMailer());
}, { public: true });

// "Can't use two-factor? Ask support", from the two-factor step of signing in: for someone who can't get a code (lost
// phone, the email never comes). They can't sign in, so they can't open a support chat: this is how they reach us.
// It needs the first sign-in step again (password, or the Firebase sign-in), so knowing a username is not enough to
// file one for somebody else, and staff still check it's really them (Staff Console → Requests) before turning
// two-factor off.
route('POST', '/api/auth/2fa/help-request', async (req) => {
  if (!TEAM) throw httpError(400, 'Accounts only exist on a hosted Tree Host.');
  const ip = clientIp(req);
  auth.checkRate([`mfahelp:${ip}`]);
  auth.recordFailure([`mfahelp:${ip}`], ip, 'mfa');
  const b = await readJson(req);
  if (!b.idToken && firebase.authEnabled()) throw httpError(400, 'Please sign in again, then ask from the two-factor step.', 'USE_FIREBASE');
  const user = await auth.firstFactorUser(b, ip);
  if (!auth.hasMfa(user)) throw httpError(400, "Two-factor sign-in isn't on for this account, so you can sign in without a code.");
  const contact = String(b.contact || '').trim();
  if (contact.length > 120) throw httpError(400, 'Keep the contact details under 120 characters.');
  const r = accountRequests.create(user, 'mfa', { contact, message: b.message });
  if (!r.already) {
    activity.log('audit', user.username, 'asked support to turn off two-factor sign-in (from the sign-in page)');
    auth.note2fa(`${user.username} asked support to turn off two-factor sign-in (request ${r.request.id})`);
  }
  return { ok: true, already: r.already, dueAt: r.request.dueAt };
}, { public: true });

/**
 * Turns two-factor off for someone who can't use it (Staff Console → People, or approving their request), signs them
 * out everywhere and tells them by email. Staff accounts on a site that requires two-factor are asked to set it up
 * again the next time they sign in. Callers check users.manage; this checks rank.
 */
async function staffResetTwoFactor(req, userId, why) {
  if (userId === req.user.id) throw httpError(400, "You can't turn off your own two-factor sign-in this way. Ask another staff member.");
  requireOutranks(req, userId);
  const user = await auth.resetTwoFactor(userId);
  audit(req, `turned off two-factor sign-in for ${user.username}${why ? ` (${why})` : ''}`);
  const to = [...new Set([user.email, user.backupEmail].filter(Boolean))];
  if (mail.enabled()) {
    for (const address of to) {
      sendEmail(address, [
        'Two-factor sign-in was turned off',
        [
          `Hi ${user.username}, Tree Host staff turned off two-factor sign-in on your account${why ? ' because you asked us to' : ''}. You can sign in with just your password now.`,
          'Please turn it back on once you are in (Account → Security), so a stolen password isn’t enough to get into your account.',
          'If you didn’t ask for this, change your password straight away and reply to this email.',
        ],
        null,
        { community: false },
      ]).catch((e) => auth.note2fa(`couldn't send the "two-factor turned off" email to ${user.username}: ${e.message}`));
    }
  }
  // Anything they had asked for is now done.
  const open = accountRequests.open(user.id, 'mfa');
  if (open) accountRequests.resolve(open.id, 'fulfilled', req.user, why === 'their request' ? '' : 'Turned off from People.');
  return user;
}

route('POST', '/api/team/users/:uid/disable-2fa', async (req, res, p) => {
  const user = await staffResetTwoFactor(req, p.uid, '');
  return { ok: true, username: user.username };
}, { perm: 'users.manage' });

// Backup email: a second address that also receives two-factor sign-in codes, for when the main
// inbox can't be reached. Setting or removing it asks for a working second factor when the account
// has one (a stolen session mustn't be able to reroute sign-in codes), and the main email is told
// about every change. The backup address itself proves it's theirs with a code before it counts.
const backupEmailSend = (to, code) =>
  mail.send(to, 'Confirm your Tree Host backup email', [
    'Use this code to confirm your backup email address:',
    `**${code}**`,
    'It works once and for the next 10 minutes. If you didn\u2019t ask for this, ignore this email — nothing changes until the code is entered.',
  ], null, { community: false });

const backupEmailNotice = (user, subject, lines) => {
  if (!user.email || !mail.enabled()) return Promise.resolve(false);
  return sendEmail(user.email, [subject, lines, null, { community: false }]).catch(() => false);
};

const backupEmailFactor = (user, code) => {
  // session=true: inside an authenticated session the code proves presence; reusing the step you
  // signed in with seconds ago is fine here (sign-in itself still burns each code once).
  if (auth.hasMfa(user) && !auth.useSecondFactor(user, code, undefined, true)) throw httpError(400, "That code didn't work.");
};

route('PUT', '/api/account/backup-email', async (req) => {
  const b = await readJson(req);
  backupEmailFactor(req.user, b.code);
  const r = await auth.startBackupEmail(req.user, b.email, backupEmailSend);
  backupEmailNotice(req.user, 'Backup email change started', [
    `Hi ${req.user.username}, someone asked to use **${r.sentTo}** as the backup email on your account. We sent a confirmation code there — it only becomes the backup once that code is entered.`,
    'Sign-in codes will go to the backup address too once it\u2019s confirmed. If this wasn\u2019t you, sign in and remove it under Account → Security.',
  ]);
  audit(req, `started adding backup email ${r.sentTo}`);
  return r;
});

route('POST', '/api/account/backup-email/confirm', async (req) => {
  const b = await readJson(req);
  const r = await auth.confirmBackupEmail(req.user, b.code);
  backupEmailNotice(req.user, 'Backup email added', [
    `Hi ${req.user.username}, **${r.backupEmail}** is now the backup email on your account. Two-factor sign-in codes will be sent there as well as to your main address, so you can still get in if one inbox is unreachable.`,
    'If this wasn\u2019t you, sign in and remove it under Account → Security right away.',
  ]);
  audit(req, `confirmed backup email ${r.backupEmail}`);
  return { ok: true, backupEmail: r.backupEmail };
});

route('DELETE', '/api/account/backup-email', async (req) => {
  const b = await readJson(req).catch(() => ({}));
  backupEmailFactor(req.user, b.code);
  const was = req.user.backupEmail || null;
  await auth.removeBackupEmail(req.user);
  backupEmailNotice(req.user, 'Backup email removed', [
    `Hi ${req.user.username}, the backup email **${was || '(none)'}** was removed from your account. Sign-in codes now only go to your main address.`,
    'If this wasn\u2019t you, someone may have access to your account — change your password and check Account → Security → Signed-in browsers.',
  ]);
  audit(req, 'removed the backup email');
  return { ok: true };
});

// Passkeys: an honest stub (see src/passkeys.js). Challenges are real and single-use; registering and
// verifying credentials is not built yet, so these answer 501 instead of pretending.
route('GET', '/api/auth/passkeys/challenge', (req) => ({ challenge: passkeys.newChallenge(auth.passkeyChallenges, 'login') }), { restrictedOk: true });
route('POST', '/api/auth/passkeys/register', async () => {
  throw httpError(501, 'Passkeys are not finished yet. Use an authenticator app, an emailed code, or a recovery code.', 'PASSKEYS_UNAVAILABLE');
});
route('POST', '/api/auth/passkeys/verify', async () => {
  throw httpError(501, 'Passkeys are not finished yet. Use an authenticator app, an emailed code, or a recovery code.', 'PASSKEYS_UNAVAILABLE');
});

// Staff notifications: the bell and the counts in the Staff Console menu.
route('GET', '/api/staff/notices', (req) => staffNotices.forUser(req.user, can), { perm: 'console.access' });
route('POST', '/api/staff/notices/read', async (req) => {
  const { section } = await readJson(req);
  staffNotices.markRead(req.user.id, section ? String(section).slice(0, 40) : null);
  return staffNotices.forUser(req.user, can);
}, { perm: 'console.access' });
route('GET', '/api/staff/docs/:id', async (req, res, p) => {
  const doc = STAFF_DOCS.find((d) => d.id === p.id);
  if (!doc || !can(req.user, doc.perm)) throw httpError(404, 'No such staff guide.');
  return { ...doc, perm: undefined, markdown: await fsp.readFile(path.join(STAFF_DOCS_DIR, `${doc.id}.md`), 'utf8') };
}, { perm: 'console.access' });

// ---------- servers API ----------

route('GET', '/api/events', (req, res) => {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache, no-transform',
    'Content-Encoding': 'identity',
    'X-Accel-Buffering': 'no',
    Connection: 'keep-alive',
  });
  res.flushHeaders();
  // Padding helps some proxies start streaming immediately.
  res.write(`: ${' '.repeat(2048)}\n\nretry: 2000\n\n`);
  res.write(`event: snapshot\ndata: ${JSON.stringify(visibleList(req.user))}\n\n`);
  const cid = crypto.randomBytes(12).toString('hex');
  res.write(`event: hello\ndata: ${JSON.stringify({ cid })}\n\n`);
  clients.set(res, req.user);
  connections.set(cid, res);
  req.on('close', () => {
    clients.delete(res);
    watching.delete(res);
    connections.delete(cid);
  });
  return HANDLED;
});

// Which server's console this dashboard connection shows (null: none). Only the connection's own user may set it.
route('POST', '/api/events/watch', async (req) => {
  const body = await readJson(req);
  const res = connections.get(String(body.cid || ''));
  if (!res) throw httpError(404, 'That live connection has closed.');
  const owner = clients.get(res);
  if (TEAM && (!owner || !req.user || owner.id !== req.user.id)) throw httpError(403, 'Not your connection.');
  const id = body.id ? String(body.id) : null;
  if (id) getFor(req, id); // 404/403 unless they may see that server
  watching.set(res, id);
  return { ok: true };
});

route('GET', '/api/health', () => ({ ok: true }), { public: true });

// ---------- public status page (src/status.js) ----------
// The 60 s check pass keeps the uptime history; the page reads it. Public, cache-busting header so
// CDN caches don't serve stale outage states.
setInterval(() => {
  status
    .runChecks({
      billingReady: () => billing.mode !== 'off',
      mailEnabled: () => mail.enabled(),
      authEnabled: () => firebase.authEnabled(),
    })
    .catch((e) => console.error(`[status] checks failed: ${e.message}`));
}, 60 * 1000).unref();
status
  .runChecks({
    billingReady: () => billing.ready ? billing.ready() : !!process.env.STRIPE_SECRET_KEY,
    mailEnabled: () => mail.enabled(),
    authEnabled: () => firebase.authEnabled(),
  })
  .catch((e) => console.error(`[status] initial checks failed: ${e.message}`));

route('GET', '/api/public/status', () => status.public(), { public: true });

route('POST', '/api/admin/status/incidents', async (req) => {
  const b = await readJson(req);
  if (!b.title || !String(b.title).trim()) throw httpError(400, 'Give the incident a title.');
  const inc = await status.addIncident({ title: b.title, body: b.body, state: b.state });
  audit(req, `opened a status incident: "${inc.title}"`);
  return inc;
}, { perm: 'site.publish' });

route('PATCH', '/api/admin/status/incidents/:id', async (req, res, p) => {
  const b = await readJson(req);
  const inc = await status.updateIncident(p.id, b);
  if (b.state === 'resolved') audit(req, `resolved the status incident "${inc.title}"`);
  else audit(req, `updated the status incident "${inc.title}"`);
  return inc;
}, { perm: 'site.publish' });

route('GET', '/api/admin/status', () => status.public(), { perm: 'system.view' });

// ---------- security dashboard (Staff Console → Security, src/security.js) ----------
const { runChecks: securityChecks } = require('./security');

// Watches the text people can send us for signs of someone probing the site (src/threat-watch.js).
// Nothing is blocked or rewritten: the chat escapes on output, so what arrives is inert, and a filter
// would only teach the prober which attempt tripped it. Staff get told, and a sustained run escalates
// into the same attacker tracking that watches failed sign-ins.
const { ThreatWatch, inspectKeys } = require('./threat-watch');
const attachments = require('./attachments');
const { headerSafe } = attachments;
const threatWatch = new ThreatWatch();

/**
 * Inspects something a customer wrote. Returns the event, or null when the text is ordinary.
 * `low` is recorded for the dashboard and nothing else - a single stray `<b>` is not worth a notice.
 */
function watchText(req, text, { source = 'support-chat', ref = null, found = null } = {}) {
  const ip = clientIp(req);
  const event = threatWatch.record({
    text,
    found,
    userId: req.user ? req.user.id : null,
    username: req.user ? req.user.username : '',
    ip,
    source,
    ref,
  });
  if (!event || event.severity === 'low') return event;

  const who = event.username || ip || 'someone';
  const what = event.labels.slice(0, 4).join(', ');
  // Told twice at most per run: once when it starts, once when it is clearly not a one-off. Everything
  // in between is on the dashboard. A probe run is typically several messages inside a minute.
  if (event.repeats === 0) {
    activity.log('security', 'Tree Host', `${who} sent something that looks like an attack attempt in ${source} (${what})`);
    staffNotices.add({
      section: 'security', perm: 'security.view', title: 'Possible attack attempt',
      who, text: `${who}: ${what}`, link: 'security', urgent: event.severity === 'high',
    });
  } else if (event.repeats === 2) {
    activity.log('security', 'Tree Host', `${who} is working through attack payloads in ${source}: ${event.repeats + 1} in the last 15 minutes (${event.kinds.join(', ')})`);
    staffNotices.add({
      section: 'security', perm: 'security.view', title: 'Sustained attack attempts',
      who, text: `${event.repeats + 1} probes from ${who} in 15 minutes (${event.kinds.join(', ')})`, link: 'security', urgent: true,
    });
  }
  // Only the clear-cut ones count towards the auto-block, so a customer pasting an odd log line is
  // never at risk of losing access to sign-in over it.
  if (event.severity === 'high' && ip) auth.trackAttacker(ip, 'probe', Date.now());
  return event;
}
// Attack detection: every 5 minutes, check whether any IP crossed the auto-block threshold or the
// last-5-minutes failure rate looks like an attack; log a security event (Discord notification for
// staff who enabled security notifications) so someone is told even when nobody has the console open.
setInterval(() => {
  try {
    if (!TEAM) return;
    const stats = auth.authFailureStats();
    const attackers = auth.attackersList().filter((a) => a.hits >= 10);
    for (const a of attackers) {
      if (a.blocked) continue; // already handled by the auto-block
      activity.log('security', 'Tree Host', `${a.hits} failed auth attempts from ${a.ip} in the last 24h (${a.kinds.join(', ')}) — consider blocking this IP from the Security dashboard`);
    }
    if (stats.lastHour >= 50) {
      activity.log('security', 'Tree Host', `High traffic: ${stats.lastHour} failed auth attempts in the last hour (${Object.entries(stats.byKind).map(([k, n]) => `${n} ${k}`).join(', ')})`);
    }
  } catch (e) {
    console.error(`[security] attack check failed: ${e.message}`);
  }
}, 5 * 60 * 1000).unref();

// One person's profile and their whole timeline: what a reviewer opens after a notice.
route('GET', '/api/admin/security/profile/:who', (req, res, p) => {
  const profile = threatWatch.profile(decodeURIComponent(p.who));
  if (!profile) throw httpError(404, 'Nothing recorded for them in the last 24 hours.');
  return profile;
}, { perm: 'security.view' });

// Signing a profile off. Any new finding reopens it, so this cannot be used to hide what comes next.
route('POST', '/api/admin/security/profile/:who/review', (req, res, p) => {
  const who = decodeURIComponent(p.who);
  if (!threatWatch.profile(who)) throw httpError(404, 'Nothing recorded for them in the last 24 hours.');
  const entry = threatWatch.review(who, req.user.username);
  audit(req, `reviewed the security profile for ${who}`);
  return { reviewed: entry };
}, { perm: 'security.act' });

route('GET', '/api/admin/security', async (req) => {
  const users = auth.users.map((u) => ({ ...auth.publicUser(u), sessions: (auth.sessionCounts().get(u.id) || 0) }));
  const servers = [...manager.instances.values()].map((i) => ({
    id: i.cfg.id,
    name: i.cfg.name,
    isCustomer: i.isCustomer,
    isDemo: !!i.cfg.isDemo,
    isolated: i.isolated,
    kind: i.kind,
    onlineMode: i.cfg.onlineMode !== false,
    suspended: i.cfg.suspended || null,
  }));
  const findings = securityChecks({
    users,
    servers,
    team: TEAM,
    staff2faEnforced: STAFF_2FA,
    dockerEnabled: manager.docker,
    stripeWebhook: !!process.env.STRIPE_WEBHOOK_SECRET,
    signupOpen: !!auth.settings.allowSignup,
    staging: stagingSetting(),
    mailEnabled: mail.enabled(),
    https: PUBLIC_URL ? PUBLIC_URL.startsWith('https://') : null,
  });
  return {
    ...findings,
    traffic: auth.authFailureStats(),
    probes: threatWatch.recent(50),
    probeStats: threatWatch.stats(),
    probeProfiles: threatWatch.profiles(),
    flaggedChats: supportChat.flaggedForSecurity(),
    attackers: auth.attackersList(),
    blocked: auth.blockedList(),
    runningServers: [...manager.instances.values()].filter((i) => i.proc).map((i) => ({ id: i.cfg.id, name: i.cfg.name, ownerName: i.cfg.owner ? manager.ownerName(i.cfg.owner) : '' })),
    config: {
      staff2faEnforced: STAFF_2FA,
      docker: manager.docker,
      stripeWebhook: !!process.env.STRIPE_WEBHOOK_SECRET,
      signupOpen: !!auth.settings.allowSignup,
      staging: stagingSetting(),
      mailEnabled: mail.enabled(),
      https: PUBLIC_URL ? PUBLIC_URL.startsWith('https://') : null,
      accounts: auth.users.length,
      staffAccounts: auth.users.filter((u) => u.role && !rbac.isCustomer(u)).length,
      servers: manager.instances.size,
    },
  };
}, { perm: 'security.view' });

/** Security fix action: force-sign-out every session of an account. Audited. */
/** Block an IP from every auth path for N hours (default 24). Audited. */
route('POST', '/api/admin/security/block', async (req) => {
  const b = await readJson(req);
  const ip = String(b.ip || '').trim();
  if (!/^[\d.:a-fA-F]+$/.test(ip) || ip.length > 45) throw httpError(400, 'That does not look like an IP address.');
  const hours = Math.max(1, Math.min(24 * 30, Math.round(Number(b.hours) || 24)));
  const entry = auth.blockIp(ip, String(b.reason || `blocked by ${req.user.username}`).slice(0, 200), req.user.username, hours);
  audit(req, `blocked IP ${ip} for ${hours}h (${entry.reason})`);
  staffNotices.add({ section: 'people', perm: 'users.view', title: 'IP blocked', who: req.user.username, text: `${req.user.username} blocked ${ip} for ${hours}h: ${entry.reason}` });
  return { ok: true, ...entry };
}, { perm: 'security.act' });

route('POST', '/api/admin/security/unblock', async (req) => {
  const ip = String((await readJson(req)).ip || '').trim();
  if (!auth.unblockIp(ip)) throw httpError(404, 'That IP is not blocked.');
  audit(req, `unblocked IP ${ip}`);
  return { ok: true };
}, { perm: 'security.act' });

/** Investigation: everything about one attacker IP — their attempts by kind and hour, what they
 *  targeted, and the accounts they touched. The case file for a block decision. */
route('GET', '/api/admin/security/attacker/:ip', async (req, res, p) => {
  const ip = p.ip;
  const failures = (auth.authFailures || []).filter((f) => f.ip === ip).slice(-500).reverse();
  const byHour = {};
  for (const f of failures) {
    const h = new Date(f.t).toISOString().slice(0, 13) + ':00';
    byHour[h] = (byHour[h] || 0) + 1;
  }
  const byKind = {};
  for (const f of failures) byKind[f.kind] = (byKind[f.kind] || 0) + 1;
  const blocked = auth.isBlocked(ip);
  return {
    ip,
    blocked,
    blockedInfo: blocked ? auth.blockedList().find((b) => b.ip === ip) : null,
    notes: auth.ipNotesFor(ip),
    total: failures.length,
    first: failures.length ? failures[failures.length - 1].t : null,
    last: failures.length ? failures[0].t : null,
    byKind,
    byHour,
    timeline: failures.slice(0, 100).map((f) => ({ t: f.t, kind: f.kind })),
  };
}, { perm: 'security.view' });

/** Incident notes: staff attach investigation notes to an IP (kept with the block record). */
route('POST', '/api/admin/security/attacker/:ip/notes', async (req, res, p) => {
  const b = await readJson(req);
  const text = String(b.text || '').trim().slice(0, 2000);
  if (!text) throw httpError(400, 'Write a note first.');
  auth.addIpNote(p.ip, { text, by: req.user.username, at: Date.now() });
  audit(req, `added an investigation note on IP ${p.ip}: "${text.slice(0, 80)}${text.length > 80 ? '…' : ''}"`);
  return { ok: true };
}, { perm: 'security.act' });

/** Emergency server response: stop a server that is under attack (crash/bot joins), audited. */
route('POST', '/api/admin/security/stop-server/:id', async (req, res, p) => {
  const inst = getFor(req, p.id, 'operate');
  if (!inst.proc) throw httpError(400, 'That server is not running.');
  const b = await readJson(req);
  inst.logActivity('stop', who(req), `emergency-stopped from the Security dashboard (${String(b.reason || 'under attack').slice(0, 140)})`);
  inst.stop();
  audit(req, `emergency-stopped the server "${inst.cfg.name}" from the Security dashboard (${String(b.reason || 'under attack').slice(0, 100)})`);
  staffNotices.add({ section: 'servers', perm: 'servers.viewAll', title: 'Server emergency-stopped', who: req.user.username, text: `${req.user.username} stopped "${inst.cfg.name}" from Security: ${String(b.reason || 'under attack').slice(0, 100)}` });
  return { ok: true };
}, { perm: 'security.act' });

route('POST', '/api/admin/security/sign-out/:uid', async (req, res, p) => {
  const u = auth.userById(p.uid);
  if (!u) throw httpError(404, 'User not found');
  const n = await auth.revokeAllForUser(p.uid);
  audit(req, `signed out all ${n} session${n === 1 ? '' : 's'} of ${u.username} from the Security dashboard`);
  staffNotices.add({ section: 'people', perm: 'users.view', title: 'Sessions revoked', who: req.user.username, text: `${req.user.username} signed out ${u.username} (${n} sessions) from Security` });
  return { ok: true, revoked: n };
}, { perm: 'security.act' });

// ---------- blog authoring (Staff Console → Blog) ----------
route('GET', '/api/admin/blog', () => ({
  posts: blogPosts.all().map((p) => ({ slug: p.slug, title: p.title, description: p.description, updated: p.updated, by: p.by, custom: !!p.custom })),
}), { perm: 'system.view' });

route('POST', '/api/admin/blog', async (req) => {
  const b = await readJson(req);
  const post = await blogPosts.create(b, req.user.username);
  audit(req, `published the blog post "${post.title}" (/blog/${post.slug})`);
  return post;
}, { perm: 'site.publish' });

route('PUT', '/api/admin/blog/:slug', async (req, res, p) => {
  const post = await blogPosts.update(p.slug, await readJson(req));
  audit(req, `updated the blog post "${post.title}" (/blog/${post.slug})`);
  return post;
}, { perm: 'site.publish' });

route('DELETE', '/api/admin/blog/:slug', async (req, res, p) => {
  await blogPosts.remove(p.slug);
  audit(req, `deleted the blog post /blog/${p.slug}`);
  return { ok: true };
}, { perm: 'site.publish' });

// Stream overlays (public/overlay/*.html, OBS browser sources). Two kinds:
// - the tester PC (a test site): only answers requests made on this PC directly (anything through the Cloudflare
//   tunnel carries CF-Connecting-IP and is refused), so the tester code and the numbers aren't public;
// - everywhere else (the hosted site, demo.treehost.online): the stream's own state, which is public because it's
//   what the stream shows, changed only by staff from the control page (/overlay/control.html) and the music player.
const streamOverlay = new StreamOverlay();
const testerOverlay = (req) => !!testSite && fromThisPc(req) && !req.headers['cf-connecting-ip'] && !req.headers['x-forwarded-for'];
// The hosted overlays are the owner's: they answer the owner signed in, or a link with the private key (?key=, from
// the owner's overlay list, which is what OBS uses), or the tester PC. Anyone else gets an error.
const overlayAllowed = (req, key) => testerOverlay(req) || streamOverlay.checkKey(key) || isStreamOwner(authenticate(req));
const overlayGate = (req, q) => {
  if (!overlayAllowed(req, q && q.get('key'))) throw httpError(403, "This overlay is private: use its link from the owner's overlay list (the link has the key in it).", 'OVERLAY_KEY');
};
/** The numbers on the bar and the scenes: only ones that aren't zero (like the homepage's strip). */
function overlayStats() {
  const m = metrics.social({ foundingUnitsLeft: billing.foundingUnitsLeft ? billing.foundingUnitsLeft() : null, foundingCapTotal: billing.foundingCap ? billing.foundingCap() : null }) || {};
  const fund = billing.donationSummary((id) => auth.userById(id)) || {};
  const out = [];
  if (m.serversLaunched > 0) out.push({ n: m.serversLaunched, l: 'servers made' });
  if (m.signupsThisWeek > 0) out.push({ n: m.signupsThisWeek, l: 'signups this week' });
  if (fund.count > 0) out.push({ n: fund.count, l: fund.count === 1 ? 'supporter' : 'supporters' });
  if (m.foundingUnitsLeft > 0) out.push({ n: m.foundingUnitsLeft, l: 'founding spots left' });
  return out.slice(0, 3);
}
// The launch fund for the stream overlay (public/overlay/fund.html): this site's own numbers, or, on the tester PC,
// the real site's (TREEHOST_FUND_URL, e.g. https://demo.treehost.online), fetched here so the page needs no CORS.
let fundCache = { at: 0, data: null };
route('GET', '/api/overlay/fund', async (req, res, p, q) => {
  overlayGate(req, q);
  if (!testerOverlay(req)) return billing.donationSummary((id) => auth.userById(id)); // the hosted site: its own fund
  const src = env('FUND_URL', '');
  if (!src) return billing.donationSummary((id) => auth.userById(id));
  // SSRF guard: the fund URL is operator-configured, but keep it https and off the internal ranges.
  if (!/^https:\/\//.test(src) || /localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\]|169\.254\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\./i.test(src)) {
    throw httpError(400, 'FUND_URL must be an https address of the public site.');
  }
  if (Date.now() - fundCache.at > 15000 || !fundCache.data) {
    try {
      const r = await fetch(`${src.replace(/\/$/, '')}/api/donations`, { signal: AbortSignal.timeout(8000) });
      if (r.ok) fundCache = { at: Date.now(), data: await r.json() };
    } catch {}
  }
  return fundCache.data || billing.donationSummary((id) => auth.userById(id));
}, { public: true });

route('GET', '/api/overlay/updates', (req, res, p, q) => {
  overlayGate(req, q);
  const latest = updates.list()[0];
  return { week: latest ? updates.get(latest.slug) : null };
}, { public: true });

/** Kick's live numbers for every overlay (viewer count next to LIVE): null when Kick isn't set up. */
const kickLive = () => (kick.configured ? { live: kick.state.live, viewers: kick.state.viewers, followers: kick.state.followers, startedAt: kick.state.startedAt || null } : null);
// The address every overlay shows and puts in its QR code: the demo site, where viewers can try Tree Host.
const OVERLAY_LINK = (env('OVERLAY_LINK', 'https://demo.treehost.online') || '').replace(/\/$/, '');
route('GET', '/api/overlay/site', () => ({ link: OVERLAY_LINK }), { public: true });
route('GET', '/api/overlay', (req, res, p, q) => {
  overlayGate(req, q);
  if (!testerOverlay(req)) {
    if (kick.configured) kick.refresh();
    return { show: 'site', link: OVERLAY_LINK, kick: kick.slug || null, kickLive: kickLive(), stats: overlayStats(), ...streamOverlay.view(), testSite: null, feed: [], seq: 0 };
  }
  const servers = [...manager.instances.values()].filter((i) => i.isCustomer);
  const since = Number(q.get('since')) || 0;
  const code = env('SIGNUP_CODE', '');
  return {
    link: `${OVERLAY_LINK}/dashboard?${code ? `code=${encodeURIComponent(code)}` : 'signup'}`,
    kick: kick.slug || null,
    kickLive: kickLive(),
    servers: servers.length,
    running: servers.filter((i) => i.proc && i.status === 'running').length,
    players: servers.reduce((n, i) => n + (i.proc ? i.players.size : 0), 0),
    testSite: testSite ? testSite.info() : null,
    feed: testSite ? testSite.feed.filter((e) => e.id > since) : [],
    seq: testSite ? testSite.seq : 0,
  };
}, { public: true });
// Only the owner changes the stream (the control page and the music player's token are the owner's).
const isStreamOwner = (u) => !!u && !u.local && u.role === 'owner';
const overlayJson = (req) => {
  if (!isStreamOwner(req.user)) throw httpError(403, 'Only the owner can change the stream overlays.', 'OWNER_ONLY');
  if (!/^application\/json/.test(req.headers['content-type'] || '')) throw httpError(415, 'Send JSON');
  return readJson(req);
};
route('POST', '/api/overlay/topic', async (req) => streamOverlay.setTopic(await overlayJson(req)), { perm: 'console.access' });
route('POST', '/api/overlay/theme', async (req) => streamOverlay.setTheme(await overlayJson(req)), { perm: 'console.access' });
for (const kind of ['scene', 'countdown', 'agenda']) {
  route('POST', `/api/overlay/${kind}`, async (req) => streamOverlay.setScene(kind, await overlayJson(req)), { perm: 'console.access' });
}
route('POST', '/api/overlay/challenge', async (req) => streamOverlay.applyChallenge(await overlayJson(req)), { perm: 'console.access' });
// The music player on the streaming PC (with a staff API token) says what's playing; the music overlay reads it.
route('POST', '/api/overlay/now-playing', async (req) => streamOverlay.setNowPlaying(await overlayJson(req)), { perm: 'console.access' });
route('GET', '/api/overlay/now-playing', (req, res, p, q) => {
  overlayGate(req, q);
  return streamOverlay.nowPlaying || { playing: false };
}, { public: true });
// ---------- Kick (src/kick.js): chat, follows, subs, gifts and Kicks on the Kick overlays (public/overlay/kick-*.html) ----------
// Kick's official Public API: an app from kick.com/settings/developer (its webhook URL set to <site>/api/kick/webhook).
const kick = new (require('./kick').Kick)({
  clientId: env('KICK_CLIENT_ID', ''), clientSecret: env('KICK_CLIENT_SECRET', ''), channel: env('KICK_CHANNEL', 'tree-host'),
  log: (m) => console.warn(`[kick] ${m}`),
});
// The channel owner's Kick account (for channel point rewards): kept with the site's data, never shown.
store.load('kick-auth').then((a) => { if (a && a.access) kick.auth = a; }).catch(() => {});
kick.onAuth = (a) => store.save('kick-auth', a || {}).catch(() => {});
// Minecraft rewards run on the stream's server (TREEHOST_KICK_MC_SERVER: its id; TREEHOST_KICK_MC_PLAYER: your
// Minecraft name). Only the fixed commands in src/kick.js run; a viewer's words never go into one.
const KICK_MC_SERVER = env('KICK_MC_SERVER', '');
const KICK_MC_PLAYER = /^[A-Za-z0-9_]{3,16}$/.test(env('KICK_MC_PLAYER', '')) ? env('KICK_MC_PLAYER') : '';
kick.onReward = (e, preset) => {
  if (!preset || !preset.mc || !KICK_MC_SERVER) return;
  const inst = manager.instances.get(KICK_MC_SERVER);
  if (!inst || !(inst.proc || (inst.demo && inst.demo.alive))) return;
  const who = (e.user || 'A viewer').replace(/[^A-Za-z0-9_]/g, '').slice(0, 25) || 'A viewer';
  try {
    inst.command(`say [Kick] ${who} redeemed: ${preset.title.replace(/[^\x20-\x7e]/g, '').trim()}`);
    for (const c of preset.mc) {
      if (c.includes('{player}') && !KICK_MC_PLAYER) continue;
      inst.command(c.replace(/\{player\}/g, KICK_MC_PLAYER));
    }
  } catch (err) {
    console.warn(`[kick] reward "${preset.title}": ${err.message}`);
  }
};
const kickOAuth = new Map(); // state -> { verifier, at }
const kickRedirect = () => `${PUBLIC_URL || ''}/api/kick/oauth/callback`;
// "Connect Kick account" on the overlay page: off to Kick to sign in (as the channel), then back to the callback.
route('GET', '/api/kick/connect', (req, res) => {
  if (!isStreamOwner(req.user)) throw httpError(403, 'Only the owner can connect the Kick account.', 'OWNER_ONLY');
  if (!kick.configured) throw httpError(400, 'Kick is not set up: add TREEHOST_KICK_CLIENT_ID and _SECRET first.');
  if (!PUBLIC_URL) throw httpError(400, 'Needs TREEHOST_PUBLIC_URL (the redirect URL Kick sends you back to).');
  const state = crypto.randomBytes(18).toString('base64url');
  const { url, verifier } = kick.authorize(kickRedirect(), state);
  for (const [k, v] of kickOAuth) if (Date.now() - v.at > 600000) kickOAuth.delete(k);
  kickOAuth.set(state, { verifier, at: Date.now(), by: req.user.id });
  res.writeHead(302, { Location: url, 'Cache-Control': 'no-store' });
  res.end();
  return HANDLED;
}, { perm: 'console.access' });
route('GET', '/api/kick/oauth/callback', async (req, res, p, q) => {
  const pending = kickOAuth.get(String(q.get('state') || ''));
  kickOAuth.delete(String(q.get('state') || ''));
  let msg = 'connected';
  if (!pending || Date.now() - pending.at > 600000) msg = 'That sign-in link expired: press Connect Kick account again.';
  else if (q.get('error')) msg = `Kick: ${String(q.get('error_description') || q.get('error')).slice(0, 160)}`;
  else {
    try { await kick.connect(String(q.get('code') || ''), pending.verifier, kickRedirect()); } catch (e) { msg = e.message; }
  }
  // Not a redirect: the session cookie is SameSite=Strict, so a redirect straight from kick.com arrives without it and
  // the owner's overlay page says "only the owner". This page moves on by itself, and that step starts on this site.
  const next = `/overlay/?kick=${encodeURIComponent(msg)}#kick`;
  const ok = msg === 'connected';
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'", 'Referrer-Policy': 'no-referrer' });
  res.end(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="refresh" content="1;url=${escAttr(next)}">
<title>Kick ${ok ? 'connected' : 'sign-in'}</title><body style="margin:0;display:grid;place-items:center;min-height:100vh;background:#08100c;color:#eef6f0;font:16px system-ui,sans-serif;text-align:center">
<div><div style="font-size:44px">${ok ? '✅' : '⚠️'}</div><h1 style="font-size:22px;margin:10px 0">${ok ? 'Kick account connected' : 'Kick sign-in did not finish'}</h1>
<p style="color:#a3b5aa;max-width:460px">${ok ? 'Taking you back to the overlays…' : escAttr(msg)}</p><p><a style="color:#7beaa6" href="${escAttr(next)}">Back to the overlays</a></p></div></body>`);
  return HANDLED;
}, { public: true });
// "Send a test alert" on the overlay page: a pretend follow / sub / gift / Kicks / reward on the Kick alerts.
route('POST', '/api/overlay/kick/test', async (req) => {
  const b = await overlayJson(req);
  try { return kick.test(String(b.type || 'follow')); } catch (e) { throw httpError(400, e.message); }
}, { perm: 'console.access' });
route('POST', '/api/overlay/kick/disconnect', async (req) => {
  await overlayJson(req);
  kick.disconnect();
  return { ok: true };
}, { perm: 'console.access' });
// "Create the rewards": makes Tree Host's rewards on the channel (the Minecraft ones when that server is set up).
route('POST', '/api/overlay/kick/rewards', async (req) => {
  await overlayJson(req);
  try { return await kick.syncRewards({ minecraft: !!KICK_MC_SERVER }); } catch (e) { throw httpError(400, e.message); }
}, { perm: 'console.access' });
route('GET', '/api/overlay/kick/rewards', (req) => {
  if (!isStreamOwner(req.user)) throw httpError(403, 'Only the owner can see this.', 'OWNER_ONLY');
  return { rewards: require('./kick').REWARDS.map((r) => ({ title: r.title, cost: r.cost, description: r.description, input: !!r.input, minecraft: !!r.mc })), minecraft: { server: KICK_MC_SERVER || null, player: KICK_MC_PLAYER || null } };
}, { perm: 'console.access' });
const kickSubscribe = () => kick.subscribe().then(
  (r) => console.log(`[kick] ${r.channel}: listening for ${r.subscribed.length} event types${r.errors.length ? ` (failed: ${r.errors.join('; ')})` : ''}`),
  (e) => console.warn(`[kick] ${e.message}`),
);
if (kick.configured) {
  setTimeout(kickSubscribe, 5000).unref();
  setInterval(kickSubscribe, 6 * 3600000).unref(); // Kick drops a subscription whose webhook fails for a day
}
// Kick posts every event here. Only requests signed by Kick are used; anything else is refused.
route('POST', '/api/kick/webhook', async (req) => {
  const raw = await readRaw(req, 256 * 1024);
  if (!kick.configured) throw httpError(404, 'Kick is not set up on this site.');
  if (!(await kick.verify(req.headers, raw))) throw httpError(401, 'Bad signature');
  let body;
  try { body = JSON.parse(raw); } catch { throw httpError(400, 'Bad JSON'); }
  kick.ingest(String(req.headers['kick-event-type'] || ''), body, String(req.headers['kick-event-message-id'] || ''));
  return { ok: true };
}, { public: true });
// The Kick overlays read this every second or two (private, like the other overlays).
route('GET', '/api/overlay/kick', (req, res, p, q) => {
  overlayGate(req, q);
  kick.refresh();
  return kick.view(Number(q.get('since')) || 0);
}, { public: true });
// The owner's overlay page: is Kick connected, and "Connect now" (subscribes again).
route('GET', '/api/overlay/kick/status', (req) => {
  if (!isStreamOwner(req.user)) throw httpError(403, 'Only the owner can see this.', 'OWNER_ONLY');
  return kick.status();
}, { perm: 'console.access' });
route('POST', '/api/overlay/kick/connect', async (req) => {
  await overlayJson(req);
  try { return await kick.subscribe(); } catch (e) { throw httpError(400, e.message); }
}, { perm: 'console.access' });
// The private key for the overlays' OBS links (the owner's overlay list shows the links with it; the OBS switch script
// fetches it with the owner's API token). "New key" makes every old link stop working.
route('GET', '/api/overlay/key', (req) => {
  if (!isStreamOwner(req.user)) throw httpError(403, 'Only the owner can see the overlay key.', 'OWNER_ONLY');
  return { key: streamOverlay.ensureKey() };
}, { perm: 'console.access' });
route('POST', '/api/overlay/key/rotate', async (req) => {
  await overlayJson(req);
  const key = streamOverlay.rotateKey();
  audit(req, 'made a new stream overlay key (the old OBS links stopped working)');
  return { key };
}, { perm: 'console.access' });
route('GET', '/api/system', async (req) => (!can(req.user, 'system.view') ? { customer: true, lanIps: [] } : {
  platform: process.platform,
  totalMemMb: Math.floor(os.totalmem() / 1048576),
  freeMemMb: Math.floor(os.freemem() / 1048576),
  servers: [...manager.instances.values()]
    .filter((i) => i.proc)
    .map((i) => ({ id: i.cfg.id, name: i.cfg.name, usedMb: i.memUsedMb || null, maxMb: Number(i.cfg.memoryMb) || null })),
  dataDir: DATA,
  lanIps: Object.values(os.networkInterfaces())
    .flat()
    .filter((i) => i && i.family === 'IPv4' && !i.internal && !i.address.startsWith('169.254.'))
    .map((i) => i.address),
  java: await java.listJava(),
  isolated: manager.docker,
}));

route('GET', '/api/types', () => providers.describe());
route('GET', '/api/templates', () => ({ templates: templates.TEMPLATES }), { public: true });
// The version the create form should preselect for a template: the newest one all its plugins support.
route('GET', '/api/templates/:id/version', async (req, res, p) => {
  const t = templates.byId(p.id);
  if (!t) throw httpError(404, 'No such template.');
  let version = null;
  try {
    version = await templates.bestVersion(t, await providers.getProvider(t.type).versions());
  } catch {}
  return { version };
}, { public: true });
// ---------- the traffic engine: public blog (src/blog.js) ----------
// Post data is served as JSON (safe HTML built server-side); blog.html renders it. Sitemap entries
// and Article/FAQ schema come from src/seo.js, so every post is indexable from day one.
const md = (s) => String(s ?? '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
  .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
  .replace(/`([^`]+)`/g, '<code>$1</code>')
  // Links to the site's own pages only ([text](/blog/other-post)): they help the guides rank together.
  .replace(/\[([^\]]+)\]\((\/[\w\-/#?=&;.%]*)\)/g, '<a href="$2">$1</a>');

route('GET', '/api/public/updates', () => ({ weeks: updates.list() }), { public: true });
route('GET', '/api/public/updates/:slug', (req, res, p) => {
  const week = updates.get(p.slug);
  if (!week) throw httpError(404, 'No such week.');
  const all = updates.list();
  const i = all.findIndex((w) => w.slug === week.slug);
  return { week: { ...week, newer: i > 0 ? all[i - 1].slug : null, older: i < all.length - 1 ? all[i + 1].slug : null } };
}, { public: true });

route('GET', '/api/public/blog', () => ({
  posts: blogPosts.all().map((p) => ({ slug: p.slug, title: p.title, description: p.description, updated: p.updated })),
}), { public: true });

/** A post for the public: its blocks carry pre-escaped HTML (md() escapes first, then adds the few allowed tags). */
function publicBlogPost(post) {
  const body = post.body.map((b) => {
    if (b.h2) return { h2: md(b.h2) };
    if (b.p) return { p: md(b.p) };
    if (b.list) return { list: b.list.map((li) => md(li)) };
    if (b.table) return { table: { head: b.table.head, rows: b.table.rows.map((r) => r.map((c) => md(c))) } };
    if (b.cta) return { cta: { text: md(b.cta.text), primary: b.cta.primary, demo: b.cta.demo } };
    return {};
  });
  return { ...post, body };
}
route('GET', '/api/public/blog/:slug', (req, res, p) => {
  const post = blogPosts.get(p.slug);
  if (!post) throw httpError(404, 'No such post.');
  return { post: publicBlogPost(post) };
}, { public: true });
/** When each public help guide's file last changed (sitemap lastmod). */
function helpDocDates() {
  const out = {};
  for (const [id] of seo.DOCS) {
    try { out[id] = fs.statSync(path.join(PUBLIC, 'docs', `${id}.md`)).mtime.toISOString().slice(0, 10); } catch {}
  }
  return out;
}
/** A week of updates with its neighbours (for the newer / older links). */
function publicWeek(slug) {
  const week = updates.get(slug);
  if (!week) return null;
  const all = updates.list();
  const i = all.findIndex((w) => w.slug === week.slug);
  return { ...week, newer: i > 0 ? all[i - 1].slug : null, older: i < all.length - 1 ? all[i + 1].slug : null };
}
route('GET', '/api/types/:type/versions', (req, res, p) => providers.getProvider(p.type).versions());
route('GET', '/api/types/:type/versions/:version/builds', async (req, res, p) => {
  const prov = providers.getProvider(p.type);
  return prov.hasBuilds ? prov.builds(p.version) : [];
});
route('GET', '/api/next-port', async (req, res, p, q) => {
  requirePerm(req, 'servers.host');
  return { port: await manager.nextFreePort(q.get('kind')) };
});

route('GET', '/api/servers', (req) => visibleList(req.user));

// ---------- the shared demo server ----------
// One Paper server everyone can explore before buying a plan: start, stop, restart and commands work (simulated by
// src/demo-sim.js, so no Java runs and nothing is downloaded); files, plugins and settings are read-only.

/** Create (first time) or get the shared demo server. */
route('POST', '/api/servers/demo', async () => {
  let demo = [...manager.instances.values()].find((i) => i.cfg.isDemo);
  if (!demo) {
    if (TEAM) {
      const owner = auth.users.find((u) => u.role === 'owner') || auth.users.find((u) => u.role === 'admin');
      if (!owner) throw httpError(400, 'The demo server needs an Owner or Admin account to belong to. Create one first.');
      demo = await manager.create(
        { name: 'Tree Host Demo', type: 'paper', version: '1.21.1', eula: true, memoryMb: 2048 },
        { space: 'team', owner: owner.id, createdBy: owner.id, extra: { isDemo: true, isSharedDemo: true, notes: '' } },
      );
    } else {
      // Local mode: create demo with a mock owner
      demo = await manager.create(
        { name: 'Tree Host Demo', type: 'paper', version: '1.21.1', eula: true, memoryMb: 2048 },
        { space: 'solo', owner: 'local-admin', createdBy: 'local-admin', extra: { isDemo: true, isSharedDemo: true, notes: '' } },
      );
    }
    await setUpDemoServer(demo);
    if (TEAM) activity.log('server', 'Tree Host', `created the shared demo server "${demo.cfg.name}"`);
  }
  try { metrics.count('demoLaunched'); } catch {}
  return demo.toJSON();
});

/** A tiny jar holding just a plugin.yml, so the demo's Plugins tab lists real-looking plugins (it never runs them). */
function demoPluginJar(name, version, description) {
  const { crc32 } = require('./zip');
  const data = Buffer.from(`name: ${name}\nversion: '${version}'\nmain: demo.${name}\napi-version: '1.21'\ndescription: ${description}\n`);
  const fileName = Buffer.from('plugin.yml');
  const crc = crc32(data);
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(20, 4);
  local.writeUInt32LE(crc, 14);
  local.writeUInt32LE(data.length, 18);
  local.writeUInt32LE(data.length, 22);
  local.writeUInt16LE(fileName.length, 26);
  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt16LE(20, 4);
  central.writeUInt16LE(20, 6);
  central.writeUInt32LE(crc, 16);
  central.writeUInt32LE(data.length, 20);
  central.writeUInt32LE(data.length, 24);
  central.writeUInt16LE(fileName.length, 28);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(1, 8);
  end.writeUInt16LE(1, 10);
  end.writeUInt32LE(46 + fileName.length, 12);
  end.writeUInt32LE(30 + fileName.length + data.length, 16);
  return Buffer.concat([local, fileName, data, central, fileName, end]);
}

const DEMO_PLUGINS = [
  ['EssentialsX', '2.20.1', 'Homes, warps, kits, an economy and 130+ everyday commands.'],
  ['LuckPerms', '5.4.141', 'Permissions: groups, ranks and who may use which command.'],
  ['WorldEdit', '7.3.6', 'Build fast: select, copy, paste and reshape big areas.'],
  ['Vault', '1.7.3', 'Lets economy, chat and permission plugins work together.'],
];

const DEMO_MOTD = [
  '&#46c37b&lTree Host &7Demo Server\n&fStart it, stop it and try commands',
  '&#46c37b&lTree Host &7Demo Server\n&eAny type, any version',
];
const DEMO_DESCRIPTION = 'The official Tree Host demo. Start it, stop it and try commands right from the dashboard before you make your own server.';

/** The demo's 64×64 server icon: a pixel-art tree on a hill (drawn at 16×16, scaled up 4×). */
function demoIcon() {
  const zlib = require('zlib');
  const { crc32 } = require('./zip');
  const hex = (h) => [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
  const art = (x, y) => {
    const leaf = Math.hypot(x + 0.5 - 8, y + 0.5 - 6);
    if (y >= 14) return (x + y) % 3 ? '8d6e4a' : '7a5c3c'; // dirt
    if (y === 13) return x % 3 ? '4caf50' : '43a047'; // grass
    if (leaf <= 5.2) return x + y < 11 && (x * 7 + y * 3) % 4 === 0 ? '6fe0a5' : x + y > 15 ? '217a3c' : (x + y) % 5 === 0 ? '46c37b' : '2e9d4f';
    if ((x === 7 || x === 8) && y >= 9) return x === 8 ? '5a3d24' : '6d4c2f'; // trunk
    const t = y / 13; // sky, lighter towards the hill
    return [0, 1, 2].map((i) => Math.round(hex('3d8fd6')[i] * (1 - t) + hex('a8d8f0')[i] * t).toString(16).padStart(2, '0')).join('');
  };
  const raw = Buffer.alloc(64 * (64 * 4 + 1));
  for (let y = 0; y < 64; y++) {
    raw[y * 257] = 0; // filter: none
    for (let x = 0; x < 64; x++) {
      const [r, g, b] = hex(art(x >> 2, y >> 2));
      raw.set([r, g, b, 255], y * 257 + 1 + x * 4);
    }
  }
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body));
    return Buffer.concat([len, body, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(64, 0);
  ihdr.writeUInt32BE(64, 4);
  ihdr.set([8, 6, 0, 0, 0], 8); // 8-bit RGBA
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

/** The demo's folder: the usual Paper config files and a few plugins. Also tidies demos made by older versions. */
async function setUpDemoServer(inst) {
  const dir = inst.dir;
  const plugins = path.join(dir, 'plugins');
  await fsp.mkdir(plugins, { recursive: true });
  // Left behind by the first demo: configs in the plugins folder and text files pretending to be world data.
  for (const junk of ['plugins/bukkit.yml', 'plugins/spigot.yml', 'world', 'world_nether', 'world_the_end', 'logs/latest.log']) {
    await fsp.rm(path.join(dir, junk), { recursive: true, force: true }).catch(() => {});
  }
  const files = {
    'eula.txt': 'eula=true\n',
    'server.properties': [
      `motd=${MOTD.propertiesValue(MOTD.toSection(DEMO_MOTD[0]))}`,
      'max-players=20',
      'gamemode=survival',
      'difficulty=easy',
      'pvp=true',
      'online-mode=true',
      'white-list=false',
      'view-distance=10',
      'simulation-distance=10',
      'spawn-protection=16',
      'level-name=world',
      `server-port=${inst.cfg.port}`,
      '',
    ].join('\n'),
    'bukkit.yml': 'settings:\n  allow-end: true\n  warn-on-overload: true\n  connection-throttle: 4000\nspawn-limits:\n  monsters: 70\n  animals: 10\nticks-per:\n  autosave: 6000\n',
    'spigot.yml': 'settings:\n  restart-on-crash: false\n  timeout-time: 60\nworld-settings:\n  default:\n    view-distance: default\n    mob-spawn-range: 8\n',
    'ops.json': '[]\n',
    'whitelist.json': '[]\n',
    'banned-players.json': '[]\n',
    'banned-ips.json': '[]\n',
  };
  for (const [name, text] of Object.entries(files)) await fsp.writeFile(path.join(dir, name), text);
  for (const [name, version, description] of DEMO_PLUGINS) {
    await fsp.writeFile(path.join(plugins, `${name}-${version}.jar`), demoPluginJar(name, version, description));
  }
  await fsp.writeFile(path.join(dir, 'server-icon.png'), demoIcon());
  // Set up like a server someone cares about, so every Settings card has something to show. Put back on every
  // Tree Host start, so the demo is always clean.
  const c = inst.cfg;
  c.installed = { type: c.type, version: c.version, build: c.build, resolvedBuild: '130' };
  c.iconAt = Date.now();
  c.motd = MOTD.normalize({ frames: DEMO_MOTD, interval: 4 });
  c.listing = { public: true, description: DEMO_DESCRIPTION, tags: ['Survival', 'SMP', 'Economy'], discord: '', website: '', since: (c.listing && c.listing.since) || Date.now() };
  c.schedules = [
    { id: 'demorestart', action: 'restart', when: { type: 'daily', time: '05:00', days: [] }, text: '', warn: true, enabled: true, lastRun: null, lastKey: null },
    { id: 'demohello', action: 'broadcast', when: { type: 'every', hours: 1 }, text: 'Enjoying the demo? Your own server can run any type and version.', warn: false, enabled: true, lastRun: null, lastKey: null },
    { id: 'demosave', action: 'command', when: { type: 'every', hours: 2 }, text: 'save-all', warn: false, enabled: true, lastRun: null, lastKey: null },
  ];
  c.timeZone = 'UTC';
  c.autoStart = true;
  c.autoRestart = true;
  c.notes = '';
  c.members = [];
  c.sleep = null;
  publicListCache = null;
  manager.save();
  await syncStaffPlugin(inst).catch(() => {});
  await managedPlugins.syncInstance(inst).catch(() => {});
}

route('POST', '/api/servers', async (req) => {
  stagingBlock();
  return (await createServer(req, await readJson(req))).toJSON();
});
async function createServer(req, body) {
  checkHostSettings(req, body);
  delete body.gateway;
  // Hosted: every server belongs to someone and uses one of their plans.
  const space = TEAM ? 'customer' : undefined;
  let extra = {};
  let sub = null;
  // From a modpack: the pack decides the type (Fabric, Forge or NeoForge), Minecraft version and loader.
  let pack = null;
  if (body.modpack && body.modpack.versionId) {
    pack = body.modpack.source === 'curseforge'
      ? await curseforge.readPack(String(body.modpack.modId), String(body.modpack.versionId), path.join(DATA, 'cache'))
      : await readModpack(String(body.modpack.versionId));
    Object.assign(body, { type: pack.type, version: pack.minecraft, build: pack.loader });
    if (!body.name) body.name = pack.title;
  }
  // Server template (docs/ROADMAP.md "Server templates"): a one-click starting setup. The template
  // only fills in what the caller left empty (software choice), then applies its plugins and MOTD
  // after the server exists. Creation never fails because of a template.
  let template = null;
  if (body.template) {
    template = templates.byId(String(body.template));
    if (template) {
      if (!body.type && template.type) body.type = template.type;
      if (!body.version && template.version) body.version = template.version;
      if (!body.name && template.name) body.name = template.name;
    } else {
      delete body.template;
    }
  }
  // "latest" (a template's default, or an API caller's) isn't a real version: the download sites need the
  // number. Pick the newest release, the same one the dashboard selects by default. BungeeCord has no
  // versions and keeps "latest"; if the list can't be fetched the install reports the problem as before.
  if (body.version === 'latest' && body.type && !['bungeecord', 'custom'].includes(String(body.type))) {
    try {
      const list = await providers.getProvider(String(body.type)).versions();
      // With a template, the newest version all its plugins support; otherwise the newest release.
      const fits = template && template.type === body.type ? await templates.bestVersion(template, list) : null;
      const newest = (fits && { id: fits }) || (list || []).find((v) => !v.pre) || (list || [])[0];
      if (newest && newest.id) body.version = newest.id;
    } catch {}
  }
  if (space === 'customer') {
    // A customer server uses one paid plan: its memory, CPU and disk come from the plan.
    if (!body.eula) throw httpError(400, 'Please accept the Minecraft EULA.');
    if (body.type === 'custom') throw httpError(403, 'Custom JAR servers are not available.');
    sub = billing.sub(String(body.subscriptionId || ''));
    if (!sub || (sub.userId !== req.user.id && !can(req.user, 'billing.manage'))) throw httpError(400, 'Pick one of your plans for this server.');
    if (!billing.usable(sub)) throw httpError(402, 'This plan is not active. Check Billing.');
    let kind = 'server';
    try {
      kind = providers.getProvider(String(body.type || 'paper')).kind;
    } catch {}
    const full = billing.slotError(sub, kind);
    if (full) throw httpError(400, full);
    // The testers site gives each tester ONE server: a second create is refused until they delete
    // the first. Proxies don't count, and staff are exempt so they can still test with several.
    if (TEST_SITE && !rbac.isStaff(req.user)) {
      const have = [...manager.instances.values()].filter(
        (i) => i.cfg.space === 'customer' && i.cfg.owner === req.user.id && !(i.provider && i.provider.kind === 'proxy'),
      ).length;
      if (have >= 1) throw httpError(400, 'Test accounts get one server. Delete your current server to make a new one.');
    }
    body.memoryMb = sub.slots && kind === 'proxy' ? sub.proxyRamMb || 1024 : sub.ramMb;
    body.name = String(body.name || '').slice(0, 40);
    extra = { subscriptionId: sub.id };
  }
  const owner = space === 'customer' ? sub.userId : undefined;
  const inst = await manager.create(body, { space, owner, createdBy: req.user.id, extra });
  if (sub) billing.attachServer(sub.id, sub.userId, inst.cfg.id);
  // Sleep when empty is on for every new server (the site sells it as how Tree Host works), and crash restarts are on too (the site promises "restarts by itself after a crash"); both can be turned off.
  if (canSleep(inst) && !inst.cfg.sleep) inst.cfg.sleep = { enabled: true, minutes: 15 };
  if (body.autoRestart === undefined) inst.cfg.autoRestart = true; // unless the create form chose
  manager.save();
  console.log(`[server create] ${inst.cfg.id}: space=${inst.cfg.space}, type=${inst.cfg.type}, family=${inst.provider.family}, isCustomer=${inst.isCustomer}`);
  await syncStaffPlugin(inst).catch((e) => console.error(`[staff plugin] ${inst.cfg.id}: ${e.message}`));
  await managedPlugins.syncInstance(inst).catch((e) => console.error(`[managed plugins] ${inst.cfg.id}: ${e.message}`));
  if (pack) {
    inst.cfg.modpack = { source: pack.source || 'modrinth', title: pack.title, slug: pack.slug, version: pack.versionNumber, versionId: pack.versionId, icon: pack.icon };
    manager.save();
    (pack.source === 'curseforge' ? installCurseForgePack(inst, pack) : installModpackFiles(inst, pack)).catch((e) => inst.sysLog(`Modpack install failed: ${e.message}`));
  }
  inst.logActivity('server', who(req), `created ${inst.provider.label} ${inst.cfg.version} server "${inst.cfg.name}"${template ? ` from the ${template.name} template` : ''}`);
  if (template) {
    templates
      .apply(inst, template)
      .then((report) => {
        if (template.motd) {
          inst.cfg.motd = MOTD.normalize({ text: template.motd });
          manager.save();
          inst.prepareConfigFiles().catch(() => {});
        }
        inst.sysLog(`Template "${template.name}" applied: ${report.installed.length} plugin${report.installed.length === 1 ? '' : 's'} installed${report.skipped.length ? `, ${report.skipped.length} skipped` : ''}.`);
      })
      .catch((e) => inst.sysLog(`Template "${template.name}" failed: ${e.message}`));
  }
  if (playit) playit.ensure(inst).catch((e) => inst.sysLog(`Could not get a playit address yet (${e.message}). Tree Host tries again in a few minutes.`));
  if (testSite) testSite.event('created', { user: req.user.username, server: inst.cfg.name });
  try { metrics.count('serverCreated', { ref: body && body.ref }); } catch {}
  return inst;
}

// ---------- Move to Tree Host: one zip from the old host becomes a new server ----------
// POST /api/servers/import?subscriptionId=&eula=1&name=&type=&version=&host= with the zip as the request body.
// src/importer.js says what the zip is. type and version override that, and are needed when it can't tell: the answer is
// then 422 NEEDS_CHOICE with what was found, so the customer can choose and send it again.
const IMPORT_HOSTS = { aternos: 'Aternos', minehut: 'Minehut', apex: 'Apex', shockbyte: 'Shockbyte', bisect: 'BisectHosting', pc: 'my own PC' };
const IMPORT_TYPES = { bukkit: 'paper' }; // a plugins folder with no server jar: Paper runs Bukkit plugins
const IMPORT_LOCAL_LIMIT_GB = 32;
const importing = new Set(); // one upload at a time per account

function saveUpload(req, file, limit, tooBig) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const out = fs.createWriteStream(file);
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) {
        req.destroy();
        out.destroy();
        reject(httpError(413, tooBig));
      }
    });
    req.on('error', reject);
    req.on('close', () => { if (!req.complete) reject(httpError(400, 'The upload stopped before it finished. Try again.')); });
    out.on('error', reject);
    out.on('finish', resolve);
    req.pipe(out);
  });
}

/** After the new server's clean install: bring its files in, then take the backup it can always go back to. */
async function finishImport(inst, { work, root, worlds, disabled: found, label, by }) {
  try {
    for (let i = 0; i < 1200 && inst.status === 'installing'; i++) await new Promise((r) => setTimeout(r, 2000));
    inst.sysLog('Moving your worlds, plugins and settings over...');
    const copied = await importFiles({ from: root, to: inst.dir, worlds });
    const disabled = [...found, ...copied.disabled];
    for (const d of disabled) {
      inst.sysLog(`Disabled ${d.file}: it contains code from known Minecraft malware (${d.family}). It wasn't deleted, but it won't load.`);
      inst.logActivity('security', 'Tree Host', `disabled the imported jar ${path.basename(d.file)}: it contains ${d.family} malware`);
    }
    inst.cfg.imported = { at: Date.now(), from: label, disabled };
    manager.save();
    await backups.create(inst, { label: `Imported from ${label}`, by })
      .then(() => inst.sysLog('Backup taken: you can always get back to the server as it was when you moved it.'))
      .catch((e) => inst.sysLog(`Could not take the import backup: ${e.message}`));
    inst.sysLog(`Your server has moved to Tree Host. ${inst.status === 'stopped' ? 'Press Start to play.' : ''}`.trim());
    inst.logActivity('deploy', by, `imported the server "${inst.cfg.name}" from ${label}`);
  } catch (e) {
    console.error(`[Tree Host] Import into ${inst.cfg.id} failed: ${e.message}`);
    inst.sysLog(`The import didn't finish: ${e.status ? e.message : 'something went wrong moving the files.'} Contact support and we'll help you move it.`);
  } finally {
    inst.importing = false;
    await fsp.rm(work, { recursive: true, force: true }).catch(() => {});
  }
}

const importSub = (req, subscriptionId) => {
  if (!TEAM) return null;
  const sub = billing.sub(String(subscriptionId || ''));
  if (!sub || (sub.userId !== req.user.id && !can(req.user, 'billing.manage'))) throw httpError(400, 'Pick one of your plans for this server.');
  if (!billing.usable(sub)) throw httpError(402, 'This plan is not active. Check Billing.');
  return sub;
};

/** Receives a zip, says what it is, unpacks it and checks its jars. No server yet. The caller owns stage.work afterwards. */
async function stageImport(req, q) {
  const sub = importSub(req, q.get('subscriptionId'));
  const limitGb = (sub && sub.diskGb) || IMPORT_LOCAL_LIMIT_GB;
  const tooBig = `That zip is bigger than your plan's ${limitGb} GB of disk. Remove what you don't need from it, or choose a bigger plan.`;
  const limit = limitGb * 1024 ** 3;
  if (Number(req.headers['content-length']) > limit) throw httpError(413, tooBig);
  if (importing.has(req.user.id)) throw httpError(409, 'One of your servers is already uploading. Wait for it to finish.');
  importing.add(req.user.id);
  const work = path.join(DATA, 'cache', `import-${crypto.randomBytes(6).toString('hex')}`);
  try {
    await fsp.mkdir(work, { recursive: true });
    const zip = path.join(work, 'upload.zip');
    await saveUpload(req, zip, limit, tooBig);
    const found = await detectImport(zip);
    const files = path.join(work, 'files');
    await extractZip(zip, files, { maxBytes: limit });
    await fsp.rm(zip, { force: true });
    const root = path.resolve(files, found.root || '.');
    if (root !== files && !root.startsWith(files + path.sep)) throw httpError(400, 'That zip contains unsafe paths.');
    const summary = await inspectFiles(root, found.worlds);
    return { userId: req.user.id, subscriptionId: sub ? sub.id : null, work, root, found, summary, at: Date.now() };
  } catch (e) {
    await fsp.rm(work, { recursive: true, force: true }).catch(() => {});
    throw e;
  } finally {
    importing.delete(req.user.id);
  }
}

const importDetected = (stage) => ({
  type: stage.found.type, version: stage.found.version, worlds: stage.found.worlds, warnings: stage.found.warnings, ...stage.summary,
});

/** Makes the server from an unpacked zip. A refusal leaves the stage as it was, so the customer can choose again. */
async function makeFromStage(req, stage, { type: chosenType, version: chosenVersion, name, host, build, onlineMode }) {
  const { found } = stage;
  const type = chosenType || IMPORT_TYPES[found.type] || found.type;
  const version = chosenVersion || found.version;
  if (!type || !version) throw Object.assign(httpError(422, "We couldn't tell everything about this server. Choose its type and Minecraft version, then send it again.", 'NEEDS_CHOICE'), { detected: importDetected(stage) });
  if (type === 'custom') throw httpError(403, 'Custom JAR servers are not available.');
  let provider;
  try {
    provider = providers.getProvider(String(type));
  } catch {
    throw httpError(400, `Tree Host doesn't run "${String(type).slice(0, 40)}" servers.`);
  }
  // Minecraft can't open a world saved by a newer version.
  if (found.version && olderMinecraft(version, found.version)) throw httpError(409, `This world was last played on Minecraft ${found.version}, and Minecraft can't open a world in an older version. Choose ${found.version} or newer.`);
  const label = IMPORT_HOSTS[String(host || '').toLowerCase()] || 'another host';
  const inst = await createServer(req, {
    type, version, eula: true, onlineMode: onlineMode !== false,
    name: name || `Moved ${provider.label} server`,
    subscriptionId: stage.subscriptionId || undefined,
    ...(build ? { build } : {}),
  });
  if (found.version) inst.cfg.worldVersion = found.version;
  inst.importing = true;
  manager.save();
  finishImport(inst, { work: stage.work, root: stage.root, worlds: found.worlds, disabled: stage.summary.disabled, label, by: who(req) });
  return inst;
}

// The one-shot form: the zip and every choice in one request.
route('POST', '/api/servers/import', async (req, res, p, q) => {
  stagingBlock();
  if (TEAM && q.get('eula') !== '1') throw httpError(400, 'Please accept the Minecraft EULA.');
  const stage = await stageImport(req, q);
  try {
    const inst = await makeFromStage(req, stage, {
      type: q.get('type'), version: q.get('version'), name: q.get('name'), host: q.get('host'), build: q.get('build'), onlineMode: q.get('onlineMode') !== '0',
    });
    return { server: inst.toJSON(), detected: importDetected(stage) };
  } catch (e) {
    await fsp.rm(stage.work, { recursive: true, force: true }).catch(() => {});
    if (e.detected) {
      sendJson(res, e.status, { error: e.message, code: e.code, detected: e.detected });
      return HANDLED;
    }
    throw e;
  }
});

// The dashboard's two steps: upload and see what was found, then confirm. An unconfirmed upload waits half an hour.
const IMPORT_WAIT_MS = 30 * 60 * 1000;
const stagedImports = new Map(); // token -> stage
const dropStage = (token) => {
  const stage = stagedImports.get(token);
  stagedImports.delete(token);
  return stage ? fsp.rm(stage.work, { recursive: true, force: true }).catch(() => {}) : null;
};
setInterval(() => {
  for (const [token, stage] of stagedImports) if (Date.now() - stage.at > IMPORT_WAIT_MS) dropStage(token);
}, 5 * 60 * 1000).unref();
const stagedFor = (req, token) => {
  const stage = stagedImports.get(token);
  if (!stage || stage.userId !== req.user.id) throw httpError(404, 'That upload has expired. Upload the zip again.');
  return stage;
};

route('POST', '/api/servers/import/inspect', async (req, res, p, q) => {
  stagingBlock();
  const stage = await stageImport(req, q);
  // One waiting upload per account: a new one replaces the old.
  for (const [old, s] of stagedImports) if (s.userId === req.user.id) await dropStage(old);
  const token = crypto.randomBytes(18).toString('hex');
  stagedImports.set(token, stage);
  return { token, detected: importDetected(stage) };
});

route('POST', '/api/servers/import/:token/confirm', async (req, res, p) => {
  stagingBlock();
  const stage = stagedFor(req, p.token);
  const body = await readJson(req);
  if (TEAM && !body.eula) throw httpError(400, 'Please accept the Minecraft EULA.');
  importSub(req, stage.subscriptionId);
  // Taken off the list first, so a second press can't make two servers from one upload.
  stagedImports.delete(p.token);
  try {
    const inst = await makeFromStage(req, stage, {
      type: body.type ? String(body.type) : null, version: body.version ? String(body.version) : null,
      name: body.name ? String(body.name) : null, host: body.host, onlineMode: body.onlineMode !== false,
    });
    return inst.toJSON();
  } catch (e) {
    stage.at = Date.now();
    stagedImports.set(p.token, stage); // choose again without uploading again
    if (e.detected) {
      sendJson(res, e.status, { error: e.message, code: e.code, detected: e.detected });
      return HANDLED;
    }
    throw e;
  }
});

route('DELETE', '/api/servers/import/:token', async (req, res, p) => {
  stagedFor(req, p.token);
  await dropStage(p.token);
  return { ok: true };
});
route('GET', '/api/servers/:id', (req, res, p) => getFor(req, p.id).toJSON());
route('PATCH', '/api/servers/:id', async (req, res, p) => {
  const body = await readJson(req);
  checkHostSettings(req, body);
  const inst = getFor(req, p.id, 'settings');
  if (inst.isCustomer) {
    // Port and memory come from the plan; host-level settings are never available on customer servers.
    delete body.port;
    delete body.customJar;
    delete body.publicAddress;
    if (body.type === 'custom') throw httpError(403, 'Custom JAR servers are not available.');
    if (body.java !== undefined && !/^(auto|\d+)$/.test(String(body.java))) delete body.java;
    const plan = manager.planInfo(inst);
    if (body.memoryMb !== undefined) body.memoryMb = Math.min(Number(body.memoryMb) || 0, plan ? plan.ramMb : inst.cfg.memoryMb);
  }
  // Switching type/version/build replaces the server jar: same rule as deleting.
  const software = ['type', 'version', 'build', 'customJar'].some(
    (k) => body[k] !== undefined && String(body[k] || '') !== String(inst.cfg[k] || ''),
  );
  if (software) getFor(req, p.id, 'manage');
  // Minecraft can't open a world saved by a newer version (the server crashes). Going back needs a fresh world,
  // which Tree Host makes only when asked, after backing up the current one.
  if (body.version !== undefined && String(body.version) !== String(inst.cfg.version) && inst.provider.kind !== 'proxy') {
    const worldVersion = inst.cfg.worldVersion || inst.cfg.version;
    if (olderMinecraft(body.version, worldVersion) && (await inst.hasWorld())) {
      if (body.downgrade !== 'fresh-world') {
        throw httpError(409, `Your world was last played on Minecraft ${worldVersion}. Minecraft can't open a world in an older version, so ${body.version} would crash. To go back to ${body.version}, Tree Host can back up this world and start a fresh one (you can restore the backup any time).${inst.proc ? ' The server is stopped first.' : ''}`, 'DOWNGRADE');
      }
      // Asked for: stop it here, instead of failing and leaving the old version in place.
      if (inst.proc) {
        inst.sysLog(`Stopping the server to switch to ${body.version}...`);
        await inst.stopAndWait();
      }
      await backups.create(inst, { label: `World from ${worldVersion}, before switching to ${body.version}`, by: who(req) });
      await inst.resetWorlds();
      inst.cfg.worldVersion = null;
      inst.sysLog(`Backed up the ${worldVersion} world and started fresh for ${body.version}. Restore it from the Backups tab after switching back to ${worldVersion}.`);
    }
  }
  delete body.downgrade;
  // Maintenance mode: players who aren't Tree Host staff get the custom message instead of joining.
  // The staff plugin reads plugins/TreeHostStaff/maintenance.txt (written by syncStaffPlugin).
  if (body.maintenance !== undefined) {
    const m = body.maintenance;
    body.maintenance = m && m.enabled ? { enabled: true, message: String(m.message || '').slice(0, 300) } : null;
  }
  // Changing the software (type/version/build/jar) can break a world or plugins: take a backup first,
  // best-effort - a server with nothing worth saving just skips it.
  if (software && !inst.isDemo && inst.provider.kind !== 'proxy' && (inst.proc || await inst.hasWorld().catch(() => false))) {
    try {
      const b = await backups.create(inst, { label: `Before switching to ${body.type || inst.cfg.type} ${body.version || inst.cfg.version}`, by: who(req), automatic: true });
      inst.sysLog(`Took a backup ("${b.label}") before the software change.`);
    } catch (e) {
      if (!/Nothing to back up|already/.test(e.message)) inst.sysLog(`Couldn't take a backup before the software change: ${e.message}`);
    }
  }
  if (inst.isCustomer && body.type && body.type !== inst.cfg.type) {
    const sub = inst.cfg.subscriptionId ? billing.sub(inst.cfg.subscriptionId) : null;
    let kind = 'server';
    try {
      kind = providers.getProvider(String(body.type)).kind;
    } catch {}
    if (sub && sub.slots && kind !== inst.provider.kind) {
      const full = billing.slotError(sub, kind, inst.cfg.id);
      if (full) throw httpError(400, full);
      body.memoryMb = kind === 'proxy' ? sub.proxyRamMb || 1024 : sub.ramMb;
    }
  }
  return (await manager.update(p.id, body)).toJSON();
});
route('DELETE', '/api/servers/:id', async (req, res, p) => {
  const inst = getFor(req, p.id, 'manage');
  if (TEAM && inst.isCustomer && inst.cfg.owner && inst.cfg.owner !== req.user.id) {
    throw httpError(400, "To delete a customer's server, use 'Take action' → Delete: they get the reason and there is a report.", 'USE_ACTION');
  }
  inst.logActivity('server', who(req), `deleted server "${inst.cfg.name}"`);
  await manager.remove(p.id);
  billing.detachServer(p.id);
  return { ok: true };
});

// ---------- donations (the launch fund) ----------
// Payments go through Stripe like plans. Without Stripe, the page links to TREEHOST_DONATE_URL (a Stripe payment link).
const DONATE_URL = env('DONATE_URL', 'https://buy.stripe.com/00wcN7cfK3Jh9lEgEf0oM00');
const optionalUser = (req) => {
  try {
    return authenticate(req) || null;
  } catch {
    return null;
  }
};
// The payment link is only a fallback for when the site can't take payments itself: through it, nothing reaches the
// site (no name, message or wall entry), so with payments on, contributions go through the site's own checkout.
// The Discord community's size for the home page: Discord's public invite lookup (no bot token, no login), cached for
// 10 minutes so visitors never hit Discord directly. Empty when no invite is set or Discord doesn't answer.
let discordCounts = { at: 0, value: null, pending: null };
async function readDiscordCounts() {
  const invite = env('DISCORD_INVITE', '');
  const m = invite.match(/(?:discord\.gg|discord(?:app)?\.com\/invite)\/([\w-]{2,32})/i);
  if (!m) return null;
  try {
    const r = await fetch(`https://discord.com/api/v10/invites/${m[1]}?with_counts=true`, { signal: AbortSignal.timeout(5000), headers: { 'User-Agent': 'TreeHost (https://treehost.online)' } });
    if (!r.ok) return null;
    const d = await r.json();
    const members = Number(d.approximate_member_count);
    if (!(members >= 0)) return null;
    return { invite, name: (d.guild && d.guild.name) || 'Tree Host', members, online: Number(d.approximate_presence_count) || 0 };
  } catch {
    return null;
  }
}
route('GET', '/api/community/discord', async () => {
  const fresh = Date.now() - discordCounts.at < 10 * 60 * 1000;
  if (!fresh && !discordCounts.pending) {
    discordCounts.pending = readDiscordCounts().then((v) => {
      // A failed lookup keeps the last good numbers (and tries again in 10 minutes).
      discordCounts = { at: Date.now(), value: v || discordCounts.value, pending: null };
    });
  }
  if (!discordCounts.value && discordCounts.pending) await discordCounts.pending;
  const invite = env('DISCORD_INVITE', '');
  return discordCounts.value ? { ...discordCounts.value, invite } : { invite: invite || null, members: null, online: null };
}, { public: true });

/* ---------- advertising marketplace ---------- */
route('GET', '/api/ads/placements', () => ({ ads: ads.placements() }), { public: true });

route('GET', '/api/ads', (req) => ({ ads: ads.owned(req.user).map((a) => ads.public(a)) }));
route('POST', '/api/ads', async () => {
  throw httpError(410, 'Text ads are no longer accepted. Please submit an image-only ad at /advertise.');
});
route('GET', '/api/ads/confirm', async (req, res, p, q) => {
  const sessionId = String(q.get('session_id') || '');
  if (!/^cs_(test|live)_[A-Za-z0-9]+$/.test(sessionId)) throw httpError(400, 'Invalid checkout session.');
  const session = await stripeApi('GET', `/checkout/sessions/${encodeURIComponent(sessionId)}`);
  if (session.payment_status !== 'paid' || session.metadata?.type !== 'treehost_ad' || session.metadata?.userId !== req.user.id) throw httpError(402, 'Payment has not been confirmed yet.');
  const ad = await ads.paid(session.metadata.adId, session.id, req.user.id);
  activity.log('ads', req.user.username, `paid for ad "${ad.title}"`);
  return { ad };
});
route('GET', '/api/admin/ads', (req) => ({ ads: ads.items.map((a) => ({ ...ads.public(a), username: a.username, userId: a.userId })).reverse() }), { perm: 'site.publish' });
route('POST', '/api/admin/ads/:id/review', async (req, res, p) => {
  const body = await readJson(req);
  const ad = await ads.review(p.id, body.decision, body.note);
  audit(req, `${body.decision}d ad "${ad.title}"`);
  activity.log('ads', req.user.username, `${body.decision}d ad "${ad.title}"`);
  return { ad };
}, { perm: 'site.publish' });

// Banner image uploads: raw bytes, strict file signatures, pixel dimensions and a 10 MB limit.
function adImageInfo(buf) {
  if (buf.length >= 24 && buf.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])) && buf.toString('ascii',12,16)==='IHDR') {
    return { type:'image/png', ext:'png', width:buf.readUInt32BE(16), height:buf.readUInt32BE(20) };
  }
  if (buf.length >= 4 && buf[0]===0xff && buf[1]===0xd8) {
    let i=2;
    while(i+9<buf.length) {
      if(buf[i]!==0xff){i++;continue;}
      const marker=buf[i+1]; i+=2;
      if(marker===0xd8||marker===0xd9||marker===0x01||(marker>=0xd0&&marker<=0xd7)) continue;
      if(i+2>buf.length) break;
      const len=buf.readUInt16BE(i);
      if(len<2||i+len>buf.length) break;
      if([0xc0,0xc1,0xc2,0xc3,0xc5,0xc6,0xc7,0xc9,0xca,0xcb,0xcd,0xce,0xcf].includes(marker)) return {type:'image/jpeg',ext:'jpg',height:buf.readUInt16BE(i+3),width:buf.readUInt16BE(i+5)};
      i+=len;
    }
  }
  if (buf.length >= 30 && buf.toString('ascii',0,4)==='RIFF' && buf.toString('ascii',8,12)==='WEBP') {
    const kind=buf.toString('ascii',12,16);
    if(kind==='VP8X') return {type:'image/webp',ext:'webp',width:1+buf.readUIntLE(24,3),height:1+buf.readUIntLE(27,3)};
    if(kind==='VP8 ' && buf[23]===0x9d && buf[24]===0x01 && buf[25]===0x2a) return {type:'image/webp',ext:'webp',width:buf.readUInt16LE(26)&0x3fff,height:buf.readUInt16LE(28)&0x3fff};
    if(kind==='VP8L' && buf[20]===0x2f) return {type:'image/webp',ext:'webp',width:1+(((buf[22]&0x3f)<<8)|buf[21]),height:1+(((buf[24]&0x0f)<<10)|(buf[23]<<2)|((buf[22]&0xc0)>>6))};
  }
  return null;
}
// Ad creatives live in the dedicated private Tree-Host-Ad-Media-Storage repository.
// Configure AD_MEDIA_GITHUB_TOKEN as a server-side secret with Contents read/write access.
const AD_MEDIA_REPO = 'Tree-Host/Tree-Host-Ad-Media-Storage';
const AD_MEDIA_TOKEN = env('AD_MEDIA_GITHUB_TOKEN', '');
async function adMediaApi(apiPath, options = {}) {
  if (!AD_MEDIA_TOKEN) throw httpError(503, 'Ad image storage is not configured. Please contact Tree Host support.');
  const response = await fetch('https://api.github.com' + apiPath, {
    ...options,
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: 'Bearer ' + AD_MEDIA_TOKEN,
      'X-GitHub-Api-Version': '2022-11-28',
      ...(options.headers || {}),
    },
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const status = response.status === 404 ? 404 : response.status === 409 ? 409 : 502;
    throw httpError(status, response.status === 404 ? 'Ad image was not found in private media storage.' : 'Private ad image storage could not complete the request.');
  }
  return payload;
}
async function saveAdMediaFile(repoPath, bytes, message) {
  return adMediaApi('/repos/' + AD_MEDIA_REPO + '/contents/' + repoPath.split('/').map(encodeURIComponent).join('/'), {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ message, content: Buffer.from(bytes).toString('base64'), branch: 'main' }),
  });
}
route('POST', '/api/ads/upload', async (req) => {
  if (!TEAM || req.user.local || ageInfo(req.user).group !== 'adult') throw httpError(403, 'An adult Tree Host account is required to upload an advertising image.');
  const image = await readBytes(req, 10 * 1024 * 1024);
  const info = adImageInfo(image);
  if (!info || !['image/png','image/jpeg','image/webp'].includes(info.type) || req.headers['content-type'] !== info.type) throw httpError(400, 'Upload a valid PNG, JPG or WebP image.');
  if (info.width < 600 || info.height < 150 || info.width > 4800 || info.height > 1200 || Math.abs(info.width / info.height - 4) > 0.01) throw httpError(400, 'Banner images must be 4:1, at least 600 × 150 pixels and no larger than 4800 × 1200 pixels. Recommended: 1200 × 300.');
  const id = crypto.randomUUID() + '.' + info.ext;
  const stored = await saveAdMediaFile('images/' + id, image, 'Store advertiser banner ' + id);
  const record = {
    id, imagePath: 'images/' + id, imageBlobSha: stored.content?.sha || null,
    mimeType: info.type, width: info.width, height: info.height, sizeBytes: image.length,
    uploadedAt: new Date().toISOString(), uploadedBy: req.user.id,
    uploadedByUsername: req.user.username, status: 'uploaded',
  };
  if (!record.imageBlobSha) throw httpError(502, 'The ad image was uploaded but its storage record could not be verified.');
  await saveAdMediaFile('records/' + id + '.json', Buffer.from(JSON.stringify(record, null, 2)), 'Log advertiser banner upload ' + id);
  return {imageUrl:'/api/ads/image/'+id,width:info.width,height:info.height,type:info.type};
});
route('GET', '/api/ads/image/:id', async (req,res,p) => {
  if (!/^[a-f0-9-]{36}\.(?:png|jpg|webp)$/.test(p.id) || !ads.items.some(a => a.imageOnly && a.imageUrl === '/api/ads/image/'+p.id)) throw httpError(404,'Ad image not found.');
  let record;
  try {
    const recordResponse = await adMediaApi('/repos/' + AD_MEDIA_REPO + '/contents/records/' + encodeURIComponent(p.id) + '.json?ref=main');
    if (!recordResponse.content || recordResponse.encoding !== 'base64') throw httpError(404, 'Ad image storage record is unavailable.');
    try { record = JSON.parse(Buffer.from(recordResponse.content, 'base64').toString('utf8')); } catch { throw httpError(502, 'Ad image storage record is invalid.'); }
  } catch (error) {
    if (error.status !== 404) throw error;
    // Repair older uploads where the image blob exists but its metadata record was never written.
    // GitHub's contents endpoint returns the existing blob SHA and base64 bytes.
    const storedImage = await adMediaApi('/repos/' + AD_MEDIA_REPO + '/contents/images/' + encodeURIComponent(p.id) + '?ref=main').catch((imageError) => {
      if (imageError.status === 404) return null;
      throw imageError;
    });
    if (storedImage?.content && storedImage.encoding === 'base64' && /^[a-f0-9]{40}$/.test(storedImage.sha || '')) {
      const imageBytes = Buffer.from(storedImage.content, 'base64');
      const storedInfo = adImageInfo(imageBytes);
      if (!storedInfo || !['image/png','image/jpeg','image/webp'].includes(storedInfo.type)) throw httpError(415, 'Stored ad image is not a supported image.');
      record = {
        id: p.id, imagePath: 'images/' + p.id, imageBlobSha: storedImage.sha,
        mimeType: storedInfo.type, width: storedInfo.width, height: storedInfo.height, sizeBytes: imageBytes.length,
        uploadedAt: new Date().toISOString(), uploadedBy: 'metadata-recovery', status: 'recovered',
      };
      await saveAdMediaFile('records/' + p.id + '.json', Buffer.from(JSON.stringify(record, null, 2)), 'Recover missing advertiser banner metadata ' + p.id);
      await saveAdMediaFile('logs/' + Date.now() + '-' + p.id + '-metadata-recovered.json', Buffer.from(JSON.stringify({ event:'image_metadata_recovered', imageId:p.id, at:new Date().toISOString() }, null, 2)), 'Log advertiser banner metadata recovery ' + p.id);
    } else {
      // One-time recovery for uploads that still exist on a persistent legacy DATA volume.
      const legacyFile = await fsp.readFile(path.join(DATA, 'ads-images', p.id)).catch(() => null);
      const legacyInfo = legacyFile && adImageInfo(legacyFile);
      if (!legacyFile || !legacyInfo || !['image/png','image/jpeg','image/webp'].includes(legacyInfo.type)) throw error;
      const migrated = await saveAdMediaFile('images/' + p.id, legacyFile, 'Migrate legacy advertiser banner ' + p.id);
      record = {
        id: p.id, imagePath: 'images/' + p.id, imageBlobSha: migrated.content?.sha || null,
        mimeType: legacyInfo.type, width: legacyInfo.width, height: legacyInfo.height, sizeBytes: legacyFile.length,
        uploadedAt: new Date().toISOString(), uploadedBy: 'legacy-migration', status: 'migrated',
      };
      if (!record.imageBlobSha) throw httpError(502, 'Legacy ad image migration could not be verified.');
      await saveAdMediaFile('records/' + p.id + '.json', Buffer.from(JSON.stringify(record, null, 2)), 'Log legacy ad image migration ' + p.id);
      await saveAdMediaFile('logs/' + Date.now() + '-' + p.id + '-migrated.json', Buffer.from(JSON.stringify({ event:'legacy_image_migrated', imageId:p.id, adId:ads.items.find(a => a.imageOnly && a.imageUrl === '/api/ads/image/' + p.id)?.id || null, at:new Date().toISOString() }, null, 2)), 'Log legacy ad image migration ' + p.id);
    }
  }
  if (record.id !== p.id || !/^[a-f0-9]{40}$/.test(record.imageBlobSha || '')) throw httpError(404, 'Ad image storage record is unavailable.');
  const blob = await adMediaApi('/repos/' + AD_MEDIA_REPO + '/git/blobs/' + record.imageBlobSha);
  if (!blob.content || blob.encoding !== 'base64') throw httpError(404, 'Ad image file is unavailable.');
  const data = Buffer.from(blob.content.replace(/\n/g, ''), 'base64');
  const type = record.mimeType;
  if (!['image/png','image/jpeg','image/webp'].includes(type)) throw httpError(415, 'Unsupported stored ad image type.');
  res.writeHead(200,{'Content-Type':type,'Content-Length':data.length,'Cache-Control':'public, max-age=3600','X-Content-Type-Options':'nosniff'});
  res.end(data); return HANDLED;
}, {public:true});

// Image-only ad marketplace. Keep the legacy text-ad routes above so existing campaign records remain readable.
route('GET', '/api/ads/active', () => ({ ads: ads.active() }), { public: true });
route('POST', '/api/ads/:id/event', async (req,res,p) => {
  const body=await readJson(req);
  if(!['click','impression'].includes(body.type)) throw httpError(400,'Invalid ad event.');
  const visitorKey=crypto.createHash('sha256').update(new Date().toISOString().slice(0,10)+'|'+clientIp(req)+'|'+String(req.headers['user-agent']||'').slice(0,300)).digest('hex');
  return {recorded:await ads.track(p.id,body.type,visitorKey)};
}, {public:true});
route('PATCH', '/api/ads/:id', async (req,res,p) => {
  if(!TEAM || req.user.local || ageInfo(req.user).group!=='adult') throw httpError(403,'An adult advertiser account is required.');
  const body=await readJson(req);
  if(body.imageUrl){
    const match=/^\/api\/ads\/image\/([a-f0-9-]{36}\.(?:png|jpg|webp))$/.exec(String(body.imageUrl));
    if(!match) throw httpError(400,'Upload a valid banner image first.');
    const stored=await adMediaApi('/repos/'+AD_MEDIA_REPO+'/contents/records/'+encodeURIComponent(match[1])+'.json?ref=main');
    if(!stored.content || stored.encoding!=='base64') throw httpError(404,'Uploaded banner record not found.');
    let record; try{record=JSON.parse(Buffer.from(stored.content,'base64').toString('utf8'));}catch{throw httpError(502,'Uploaded banner record is invalid.');}
    if(record.uploadedBy!==req.user.id) throw httpError(403,'That uploaded image does not belong to your advertiser account.');
  }
  const ad=await ads.editImage(req.user,p.id,body);
  audit(req,'edited ad campaign '+p.id);
  activity.log('ads',req.user.username,'edited an ad campaign');
  return {ad};
});
route('PATCH', '/api/ads/:id/archive', async (req,res,p) => {
  const body=await readJson(req);
  if(typeof body.archived!=='boolean') throw httpError(400,'Choose whether to archive or restore this campaign.');
  const ad=await ads.setArchived(req.user,p.id,body.archived);
  audit(req,(body.archived?'archived':'restored')+' ad campaign '+p.id);
  return {ad};
});
route('DELETE', '/api/ads/:id', async (req,res,p) => {
  const result=await ads.permanentlyDelete(req.user,p.id);
  audit(req,'permanently deleted unpaid ad campaign '+p.id);
  return result;
});
route('DELETE', '/api/admin/ads/:id/force-delete', async (req,res,p) => {
  const body=await readJson(req);
  const reason=String(body.reason||'').trim().slice(0,300);
  if(reason.length<5) throw httpError(400,'Enter a reason (at least 5 characters) for this staff action.');
  const result=await ads.forceDeleteUnpaid(p.id,req.user);
  audit(req,'force-deleted unpaid ad campaign '+p.id+': '+reason);
  activity.log('ads',req.user.username,'force-deleted an unpaid ad campaign');
  return result;
}, { perm: 'site.publish' });
route('GET', '/api/ads/mine', (req) => ({ ads: ads.mine(req.user.id), credit: ads.creditFor(req.user.id), profile: ads.profileFor(req.user.id), billing: ads.billingProfile(req.user.id), staffFree: !CUSTOMER_ROLES.includes(req.user.role), canForceDelete: can(req.user,'site.publish') }));
route('POST', '/api/ads/credit/claim', async (req) => {
  if (!TEAM || req.user.local || ageInfo(req.user).group !== 'adult' || !CUSTOMER_ROLES.includes(req.user.role)) throw httpError(403, 'The first-100 advertiser credit is available to adult customer accounts only.');
  if (!ads.profileFor(req.user.id)) throw httpError(409, 'Create your advertiser profile before claiming promotional credit.', 'AD_PROFILE_REQUIRED');
  const result = await ads.claimFirst100(req.user);
  if (result.claimed) { audit(req, 'claimed the first-100 $100 advertising credit'); activity.log('ads', req.user.username, 'claimed the first-100 advertising credit'); }
  return result;
});
route('PATCH', '/api/ads/profile', async (req) => {
  if (!TEAM || req.user.local || ageInfo(req.user).group !== 'adult') throw httpError(403, 'An adult Tree Host account is required to create an advertiser profile.');
  const result = await ads.updateProfile(req.user, await readJson(req));
  audit(req, 'updated advertiser profile');
  return { profile: result };
});
route('POST', '/api/ads/billing/setup', async (req) => {
  if (!TEAM || req.user.local || ageInfo(req.user).group !== 'adult') throw httpError(403, 'An adult Tree Host account is required.');
  if (!ads.profileFor(req.user.id)) throw httpError(409, 'Create your advertiser profile before adding an advertising payment method.', 'AD_PROFILE_REQUIRED');
  regionCheck(req, true);
  return ads.billingSetup(req.user, PUBLIC_URL || auth.settings.baseUrl || publicOrigin(req));
});
route('POST', '/api/ads/billing/confirm', async (req) => {
  if (ageInfo(req.user).group !== 'adult') throw httpError(403, 'An adult advertiser account is required.');
  const body = await readJson(req);
  return ads.confirmBillingSetup(req.user, body.sessionId);
});
route('POST', '/api/ads/billing/portal', async (req) => {
  if (ageInfo(req.user).group !== 'adult') throw httpError(403, 'An adult advertiser account is required.');
  return ads.billingPortal(req.user, PUBLIC_URL || auth.settings.baseUrl || publicOrigin(req));
});
route('POST', '/api/admin/ads/credits', async (req) => {
  const body = await readJson(req);
  const target = auth.findByLogin(body.account);
  if (!target) throw httpError(404, 'No Tree Host account was found for that username or email.');
  if (!CUSTOMER_ROLES.includes(target.role)) throw httpError(400, 'Advertising credit can only be granted to customer accounts.');
  const amountCents = Math.round(Number(body.amountDollars) * 100);
  const credit = await ads.grantCredit(target.id, amountCents, body.reason, req.user);
  audit(req, 'granted $' + (amountCents / 100).toFixed(2) + ' advertising credit to ' + target.username + ': ' + clean1000(body.reason));
  activity.log('ads', req.user.username, 'granted advertising credit to ' + target.username);
  return { username: target.username, credit };
}, { perm: 'billing.manage' });
route('POST', '/api/ads/submit', async (req) => {
  if (!TEAM || req.user.local) throw httpError(400, 'Advertising is available to hosted Tree Host accounts.');
  if (ageInfo(req.user).group !== 'adult') throw httpError(403, 'Advertising is only available to people whose Tree Host account confirms they are 18 or older. Update your birthday in Account if it is missing.', 'ADULT_REQUIRED');
  const staffFree = !CUSTOMER_ROLES.includes(req.user.role);
  const body = await readJson(req);
  const imageMatch = /^\/api\/ads\/image\/([a-f0-9-]{36}\.(?:png|jpg|webp))$/.exec(String(body.imageUrl || ''));
  if (!imageMatch) throw httpError(400, 'Upload a banner image before submitting your campaign.');
  const uploadedId = imageMatch[1];
  const recordResponse = await adMediaApi('/repos/' + AD_MEDIA_REPO + '/contents/records/' + encodeURIComponent(uploadedId) + '.json?ref=main');
  if (!recordResponse.content || recordResponse.encoding !== 'base64') throw httpError(404, 'The uploaded banner record could not be found. Please upload the image again.');
  let uploadRecord;
  try { uploadRecord = JSON.parse(Buffer.from(recordResponse.content, 'base64').toString('utf8')); }
  catch { throw httpError(502, 'The uploaded banner record is invalid. Please upload the image again.'); }
  if (uploadRecord.id !== uploadedId || uploadRecord.uploadedBy !== req.user.id) throw httpError(403, 'That banner upload does not belong to your advertiser account. Upload your own image to continue.');
  if (!/^[a-f0-9]{40}$/.test(uploadRecord.imageBlobSha || '')) throw httpError(502, 'The uploaded banner is missing its verified image file. Please upload it again.');
  const result = await ads.submitImage(req.user, body, { ip: clientIp(req), userAgent: req.headers['user-agent'] }, staffFree);
  audit(req, 'submitted image ad campaign ' + result.ad.id);
  try {
    const event = { event: 'submitted_for_review', imageId: uploadedId, adId: result.ad.id, advertiserId: req.user.id, advertiserUsername: req.user.username, at: new Date().toISOString() };
    await saveAdMediaFile('logs/' + Date.now() + '-' + uploadedId + '.json', Buffer.from(JSON.stringify(event, null, 2)), 'Log ad submission ' + uploadedId);
  } catch (error) { console.warn('[ads] campaign submitted but media event log could not be saved:', error.message); }
  activity.log('ads', req.user.username, 'submitted an image ad for review');
  staffNotices.add({
    section: 'billing',
    perm: 'billing.manage',
    title: 'New ad request',
    text: 'A new image advertisement is waiting for staff review.',
    who: req.user.username,
    link: 'billing',
  });
  return result;
});
route('POST', '/api/ads/:id/checkout', async (req, res, p) => {
  if (!TEAM || req.user.local) throw httpError(400, 'Advertising checkout is available on hosted Tree Host accounts.');
  if (ageInfo(req.user).group !== 'adult') throw httpError(403, 'Advertising is only available to people whose Tree Host account confirms they are 18 or older.', 'ADULT_REQUIRED');
  const staffFree = !CUSTOMER_ROLES.includes(req.user.role);
  regionCheck(req, true);
  const ad = ads.get(p.id);
  if (!ad || ad.userId !== req.user.id) throw httpError(404, 'Ad not found.');
  if (ad.imageOnly) return ads.checkoutImage(req.user, p.id, PUBLIC_URL || auth.settings.baseUrl || publicOrigin(req), staffFree);
  // Allow campaigns created before the image-only marketplace to finish their original checkout.
  if (ad.status !== 'approved_unpaid') throw httpError(409, 'Your ad must be approved before checkout.');
  if (billing.mode !== 'test' && billing.mode !== 'live') throw httpError(503, 'Online ad payments are not available right now. Please contact billing.');
  const origin = PUBLIC_URL || auth.settings.baseUrl || publicOrigin(req);
  const session = await stripeApi('POST', '/checkout/sessions', {
    mode: 'payment',
    success_url: `${origin}/advertise.html?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${origin}/advertise.html?payment=cancelled`,
    client_reference_id: req.user.id,
    customer_email: req.user.email || undefined,
    metadata: { type: 'treehost_ad', adId: ad.id, userId: req.user.id },
    line_items: [{ quantity: 1, price_data: { currency: 'usd', unit_amount: ad.totalCents, product_data: { name: `Tree Host ad · ${ad.days} day${ad.days === 1 ? '' : 's'}`, description: `Ad campaign: ${ad.title}` } } }],
  });
  await ads.setCheckout(ad.id, req.user.id, session.id);
  return { url: session.url };
});
route('POST', '/api/ads/:id/cancel', async (req, res, p) => ads.cancelCheckout(req.user, p.id));
route('POST', '/api/ads/confirm', async (req) => {
  const body = await readJson(req);
  return ads.confirm(req.user, body.sessionId);
});
route('GET', '/api/admin/ads/queue', () => ({ ads: ads.adminList() }), { perm: 'billing.manage' });
route('GET', '/api/admin/ads/accounts', () => ({ accounts: auth.users.filter(u => CUSTOMER_ROLES.includes(u.role)).map(u => ({ username: u.username, email: u.email || '', role: u.role, roleLabel: rbac.role(u.role).label })) }), { perm: 'billing.manage' });
route('PATCH', '/api/admin/ads/:id', async (req, res, p) => {
  const body = await readJson(req);
  const ad = await ads.reviewImage(p.id, body.action, body.reason, req.user);
  const imageId = String(ad.imageUrl || '').split('/').pop();
  if (/^[a-f0-9-]{36}\.(?:png|jpg|webp)$/.test(imageId)) {
    const event = { event: body.action === 'approve' ? 'approved' : body.action === 'remove' ? 'removed' : 'rejected', imageId, adId: ad.id, reviewerId: req.user.id, reviewerUsername: req.user.username, reason: clean1000(body.reason), at: new Date().toISOString() };
    try { await saveAdMediaFile('logs/' + Date.now() + '-' + imageId + '-' + body.action + '.json', Buffer.from(JSON.stringify(event, null, 2)), 'Log ad review ' + body.action + ' ' + imageId); }
    catch (error) { console.warn('[ads] review completed but media event log could not be saved:', error.message); }
  }
  audit(req, body.action + ' image ad ' + p.id + (body.reason ? ': ' + clean1000(body.reason) : ''));
  activity.log('ads', req.user.username, body.action + ' image ad ' + p.id);
  return { ad };
}, { perm: 'billing.manage' });
route('GET', '/api/donations', () => ({ ...billing.donationSummary((id) => auth.userById(id)), mode: billing.mode, fallbackUrl: billing.mode === 'off' ? DONATE_URL : null }), { public: true });
route(
  'POST',
  '/api/donations',
  async (req) => {
    regionCheck(req, true);
    const ip = clientIp(req);
    auth.checkRate([`donate:${ip}`]);
    auth.recordFailure([`donate:${ip}`]);
    const body = await readJson(req);
    const user = optionalUser(req);
    try { metrics.count('donationStarted', { ref: body && body.ref }); } catch {}
    return billing.donate({ ...body, userId: user && !user.local ? user.id : null }, PUBLIC_URL || auth.settings.baseUrl || publicOrigin(req));
  },
  { public: true },
);
route('POST', '/api/donations/confirm', async (req) => billing.confirmDonation((await readJson(req)).sessionId), { public: true });

// ---------- waitlist (the pre-launch line; src/waitlist.js) ----------

route('GET', '/api/waitlist/stats', () => waitlist.stats(), { public: true });

route('GET', '/api/waitlist/recent', () => ({ people: waitlist.recent(12) }), { public: true });

route(
  'POST',
  '/api/waitlist/join',
  async (req) => {
    const ip = clientIp(req);
    auth.checkRate([`waitlist:${ip}`]);
    auth.recordFailure([`waitlist:${ip}`]);
    const body = await readJson(req);
    const r = await waitlist.join({ name: body.name, email: body.email, mcName: body.mcName, ref: body.ref });
    try { metrics.count('waitlistJoined', { referred: !!r.entry.referredBy }); } catch {}
    return { ...r.view, joined: r.joined };
  },
  { public: true },
);

route(
  'GET',
  '/api/waitlist/position',
  async (req, res, p, q) => {
    const ip = clientIp(req);
    auth.checkRate([`waitlistpos:${ip}`], 30);
    const entry = waitlist.byEmail(q.get('email'));
    if (!entry) throw httpError(404, 'No place on the list for that email yet.');
    if (waitlist.attach(entry)) await waitlist.save();
    return waitlist.view(entry);
  },
  { public: true },
);

route(
  'POST',
  '/api/waitlist/skip',
  async (req) => {
    const ip = clientIp(req);
    auth.checkRate([`waitlistskip:${ip}`]);
    auth.recordFailure([`waitlistskip:${ip}`]);
    regionCheck(req, true);
    const body = await readJson(req);
    const entry = waitlist.byEmail(body.email);
    if (!entry) throw httpError(404, 'Join the waitlist first, then skip the line.');
    if (entry.paid) return { url: null, paid: true };
    return billing.waitlistSkip(entry, PUBLIC_URL || auth.settings.baseUrl || publicOrigin(req), WAITLIST_SKIP_CENTS);
  },
  { public: true },
);

route('POST', '/api/waitlist/skip/confirm', async (req) => billing.confirmWaitlist((await readJson(req)).sessionId), { public: true });

route('GET', '/api/admin/waitlist', (req) => {
  requirePerm(req, 'users.view');
  return { entries: waitlist.list(), stats: waitlist.stats(), skipCents: WAITLIST_SKIP_CENTS };
});

route('DELETE', '/api/admin/waitlist/:id', async (req, res, p) => {
  const e = await waitlist.remove(p.id);
  if (!e) throw httpError(404, 'No such entry.');
  audit(req, `removed ${e.email} from the waitlist`);
  return { ok: true };
}, { perm: 'users.manage' });

// ---------- page-view beacon + public metrics ----------
// Cookie-free, no IP stored: the beacon is attribution only (the server count in serveStatic is
// authoritative). Bots are dropped, rate-limited per IP (in-memory, ~30/min), and every failure
// answers a silent 204 — the beacon can never break a page or leak an error.
const BEACON_BOTS = ['bot', 'crawl', 'spider', 'slurp', 'headless', 'phantom', 'lighthouse', 'curl/', 'wget', 'python-requests', 'node-fetch', 'monitor', 'preview', 'facebookexternalhit', 'embedly', 'pinterest'];
const beaconBuckets = new Map(); // ip -> { tokens, at } (token bucket, ~30 per minute)

function beaconAllowed(ip) {
  const CAP = 30, REFILL_PER_SEC = 0.5, now = Date.now();
  const b = beaconBuckets.get(ip) || { tokens: CAP, at: now };
  b.tokens = Math.min(CAP, b.tokens + ((now - b.at) / 1000) * REFILL_PER_SEC);
  b.at = now;
  if (b.tokens < 1) {
    beaconBuckets.set(ip, b);
    return false;
  }
  b.tokens -= 1;
  beaconBuckets.set(ip, b);
  if (beaconBuckets.size > 10000) beaconBuckets.clear(); // never grows unbounded
  return true;
}

route('POST', '/api/metrics/event', async (req, res) => {
  const ip = clientIp(req);
  const ua = String(req.headers['user-agent'] || '');
  // Bots, health checkers and link-preview fetchers are dropped here — never counted, never stored.
  if (BEACON_BOTS.some((s) => ua.toLowerCase().includes(s))) { res.writeHead(204); res.end(); return HANDLED; }
  if (!beaconAllowed(ip)) { res.writeHead(204); res.end(); return HANDLED; }
  try {
    const body = await readJson(req, 2048);
    // Malformed body → 400. metrics.count() further validates (strips the query, caps the path,
    // drops implausible referrer hosts, allowlists ref) and drops what doesn't qualify.
    if (!body || body.type !== 'pageview' || typeof body.path !== 'string' || !body.path.startsWith('/')) {
      if (!res.headersSent) sendJson(res, 400, { error: 'Bad request' });
      return HANDLED;
    }
    metrics.count('pageview', { path: body.path, referrerHost: body.referrerHost, ref: body.ref, host: req.headers.host, beacon: true, creatorCodes: creators.activeCodes() });
    if (!res.headersSent) { res.writeHead(204); res.end(); }
  } catch {
    // A bad JSON body → 400; anything else silent. The beacon can never produce a 5xx.
    if (!res.headersSent) sendJson(res, 400, { error: 'Bad request' });
  }
  return HANDLED;
}, { public: true });

route('GET', '/api/metrics/social', () => metrics.social({
  foundingUnitsLeft: billing.foundingUnitsLeft ? billing.foundingUnitsLeft() : null,
  foundingCapTotal: billing.foundingCap ? billing.foundingCap() : null,
}), { public: true });

// ---------- Creator program (public) ----------
// The lookup is rate-limited per IP and answers the identical { found: false } shape+timing for
// unknown AND disabled codes (GAP-1): the code is the credential, so no existence oracle. It is
// NON-SENSITIVE by design (daniel, CREATORS-T16): tier + signup counts only — NO money fields,
// NO ledger. Earnings live behind /api/creators/me, which requires a signed-in session whose
// account was referred by the creator (user.creatorCode) — knowing the code is never enough.
// ---------- working at Tree Host (src/jobs.js) ----------
// The openings are public; applying needs an account, whatever the job. An application carries a
// date of birth, an email and links to someone's real life: tying it to an account means we know who
// sent it, they can see what they sent, and accepting someone changes a role on an account that
// already exists rather than inviting a stranger by email.
route('GET', '/api/jobs', (req, res, p, q) => ({
  // ?all=1 includes closed and filled roles. The list only shows open ones; a job's own page needs
  // the closed ones too, because somebody has its link and "that job isn't here" is a worse answer
  // than "this one is closed".
  openings: jobs.publicOpenings({ all: q.get('all') === '1' }),
  hiring: TEAM,
}), { public: true });

/** What this signed-in person has already applied for, so the page can say so instead of refusing later. */
route('GET', '/api/jobs/mine', (req) => ({
  applications: jobs.forUser(req.user.id).map((a) => jobs.mine(a)),
  account: { username: req.user.username, email: req.user.email || '', mcName: req.user.mcName || '', birthDate: req.user.birthDate || null },
}));

// A CV is a file on the data disk, so it goes when the application it belongs to goes - whether that
// is the list being trimmed, an account being deleted, or an application that was already stranded.
jobs.hooks.dropCvs = (ids) => { for (const id of ids) fsp.rm(cvPath(id), { force: true }).catch(() => {}); };
jobs.hooks.activity = (kind, who, text) => { try { activity.log(kind, who, text); } catch {} };

route('POST', '/api/jobs/apply', async (req) => {
  if (!TEAM) throw httpError(400, 'Applications need accounts.');
  const body = await readJson(req);
  // ageInfo() answers 'minor' or 'adult', which is not enough to catch someone typing a different
  // birthday here than the one on their account: that needs the number.
  const accountAge = req.user.birthDate ? exactAge(req.user.birthDate) : null;
  const a = await jobs.apply(req.user, body, { ip: clientIp(req), accountAge });
  activity.log('people', req.user.username, `applied for ${a.jobTitle}`);
  staffNotices.add({
    section: 'jobs', perm: 'jobs.manage', title: `New application: ${a.jobTitle}`,
    who: req.user.username, text: `${req.user.username} applied for ${a.jobTitle}.`, link: `jobs/${a.id}`,
  });
  // The answers are text someone typed into a box that staff will read. It goes past the same
  // detection as support chat, for the same reason.
  watchText(req, Object.values(a.answers).join('\n'), { ref: a.id, source: 'job application' });
  return jobs.mine(a);
});

// A CV: the applicant's own, uploaded after the application and replaceable while it is still being
// looked at. PDF only, decided by the bytes (src/jobs.js acceptCv). The file lives in the data folder
// next to moderation evidence, not in the database.
const CV_DIR = () => path.join(DATA, 'job-cvs');
const cvPath = (id) => path.join(CV_DIR(), `${String(id).replace(/[^a-z0-9_]/gi, '')}.pdf`);

route('POST', '/api/jobs/:id/cv', async (req, res, p, q) => {
  const a = jobs.get(p.id);
  if (a.userId !== req.user.id) throw httpError(404, 'That application no longer exists.');
  if (a.status === 'accepted' || a.status === 'declined') throw httpError(400, 'That application has been decided, so it cannot be changed.');
  const bytes = await readBytes(req, jobsLib.CV_MAX_BYTES + 1);
  const check = jobsLib.acceptCv(bytes, q.get('name') || '');
  if (!check.ok) throw httpError(400, check.message);
  await fsp.mkdir(CV_DIR(), { recursive: true });
  await fsp.writeFile(cvPath(a.id), bytes, { mode: 0o600 });
  const name = String(q.get('name') || 'cv.pdf').replace(/[^\w .()-]/g, '_').slice(0, 120);
  const cv = await jobs.setCv(a, { name: /\.pdf$/i.test(name) ? name : `${name}.pdf`, size: check.size });
  activity.log('people', req.user.username, `attached a CV to their ${a.jobTitle} application`);
  return cv;
});

route('DELETE', '/api/jobs/:id/cv', async (req, res, p) => {
  const a = jobs.get(p.id);
  if (a.userId !== req.user.id) throw httpError(404, 'That application no longer exists.');
  await fsp.rm(cvPath(a.id), { force: true }).catch(() => {});
  await jobs.setCv(a, null);
  return { ok: true };
});

/**
 * Staff reading a CV. Always a download, never rendered: a PDF can carry scripts, and the one place
 * they could run is a viewer we framed ourselves.
 */
route('GET', '/api/admin/jobs/:id/cv', async (req, res, p) => {
  const a = jobs.get(p.id);
  if (!a.cv) throw httpError(404, 'There is no CV on this application.');
  let bytes;
  try {
    bytes = await fsp.readFile(cvPath(a.id));
  } catch (e) {
    if (e.code !== 'ENOENT') throw e;
    throw httpError(410, `The CV "${a.cv.name}" is no longer stored. The record is intact; the file is gone, which happens when the data folder does not survive a restart.`);
  }
  audit(req, `downloaded the CV of ${a.username} (${a.jobTitle})`);
  res.writeHead(200, {
    'Content-Type': 'application/pdf',
    'Content-Length': bytes.length,
    'Content-Disposition': `attachment; filename="${a.cv.name.replace(/[^\w .()-]/g, '_')}"`,
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'none'; sandbox",
    'Cache-Control': 'no-store',
    'Referrer-Policy': 'no-referrer',
  });
  res.end(req.method === 'HEAD' ? undefined : bytes);
  return HANDLED;
}, { perm: 'jobs.manage' });

// ---------- staff: reading them ----------
route('GET', '/api/admin/jobs', (req, res, p, q) => ({
  applications: jobs.list({ status: q.get('status') || 'open', jobId: q.get('job') || '' }),
  openings: jobs.publicOpenings({ all: true }),
  stats: jobs.stats(),
  // Which roles a job may hand out: staff roles only, and never one at or above the reader's own -
  // a job is a way to give someone a role, so it obeys the same rule as changing one by hand.
  roles: rbac.roles
    .filter((r) => !CUSTOMER_ROLES.includes(r.id) && (req.user.role === 'owner' || r.level < rbac.level(req.user.role)))
    .map((r) => ({ id: r.id, label: r.label }))
    .sort((a, b) => a.label.localeCompare(b.label)),
}), { perm: 'jobs.manage' });

route('GET', '/api/admin/jobs/:id', (req, res, p) => {
  const a = jobs.get(p.id);
  // Opening one means reading somebody's date of birth and contact details. That is logged.
  audit(req, `read the job application of ${a.username} for ${a.jobTitle}`);
  if (a.status === 'new') jobs.setStatus(a, 'reading', req.user.username).catch(() => {});
  return jobs.full(a);
}, { perm: 'jobs.manage' });

/**
 * Booking the call after the first read. The applicant is told the time and given the link, in their
 * inbox and by email - telling someone they got through and then making them wait for an email that
 * never arrives is the worst way to run this.
 */
route('POST', '/api/admin/jobs/:id/interview', async (req, res, p) => {
  const body = await readJson(req);
  const a = jobs.get(p.id);
  if (a.status === 'accepted' || a.status === 'declined') throw httpError(400, 'That application has already been decided.');
  const moved = !!a.interview;
  const iv = await jobs.setInterview(a, { url: body.url, at: Number(body.at), note: body.note }, req.user.username);
  const user = auth.userById(a.userId);
  const whenText = new Date(iv.at).toUTCString();
  activity.log('people', req.user.username, `${moved ? 'moved' : 'booked'} a ${iv.provider} call with ${a.username} for ${a.jobTitle}`);
  audit(req, `${moved ? 'moved' : 'booked'} an interview with ${a.username} (${a.jobTitle}) for ${whenText}`);
  if (user) {
    await moderation.message(user.id, {
      kind: 'job',
      title: moved ? `Your Tree Host call has moved: ${a.jobTitle}` : `Let's talk: ${a.jobTitle} at Tree Host`,
      body: [
        moved ? 'The call about your application has been moved.' : `We read your ${a.jobTitle} application and we would like to talk to you.`,
        `${iv.provider}, ${whenText}.`,
        iv.url,
        clean1000(iv.note),
        'If that time does not work, reply to the email and we will find another.',
      ].filter(Boolean).join(String.fromCharCode(10, 10)),
    }).catch(() => {});
  }
  if (a.email && mail.enabled()) {
    mail.send(a.email, moved ? `Your Tree Host call has moved: ${a.jobTitle}` : `Let's talk: ${a.jobTitle} at Tree Host`, [
      moved ? 'The call about your application has been moved.' : `We read your **${a.jobTitle}** application and we would like to talk to you.`,
      `**${iv.provider}**, ${whenText}.`,
      clean1000(iv.note),
      'If that time does not work, just reply to this email and we will find another.',
    ].filter(Boolean), { text: `Join the ${iv.provider} call`, url: iv.url }, { heading: 'Working at Tree Host', replyTo: EMAILS.support }).catch(() => {});
  }
  return jobs.full(a);
}, { perm: 'jobs.manage' });

route('DELETE', '/api/admin/jobs/:id/interview', async (req, res, p) => {
  const a = jobs.get(p.id);
  a.interview = null;
  await jobs.setStatus(a, 'reading', req.user.username);
  audit(req, `cancelled the interview with ${a.username} (${a.jobTitle})`);
  return jobs.full(a);
}, { perm: 'jobs.manage' });

// ---------- staff: the job list itself ----------
route('PUT', '/api/admin/jobs/openings/:id', async (req, res, p) => {
  const body = await readJson(req);
  const o = await jobs.saveOpening({ ...body, id: p.id }, req.user.username);
  audit(req, `saved the "${o.title}" job`);
  return o;
}, { perm: 'jobs.manage' });

route('DELETE', '/api/admin/jobs/openings/:id', async (req, res, p) => {
  const r = await jobs.removeOpening(p.id, req.user.username);
  audit(req, `removed the "${p.id}" job`);
  return r;
}, { perm: 'jobs.manage' });

route('POST', '/api/admin/jobs/:id/note', async (req, res, p) => {
  const a = jobs.get(p.id);
  const note = await jobs.addNote(a, (await readJson(req)).text, req.user.username);
  audit(req, `noted on the job application of ${a.username}`);
  return note;
}, { perm: 'jobs.manage' });

/**
 * Accepting gives the account the job's role; declining just closes it. Both are the same rule as
 * everywhere else: you cannot hand out a role at or above your own, so a Lead Developer can take on
 * a trial developer and cannot make somebody an Admin.
 */
route('POST', '/api/admin/jobs/:id/decide', async (req, res, p) => {
  const body = await readJson(req);
  const a = jobs.get(p.id);
  const accept = !!body.accept;
  const user = auth.userById(a.userId);
  if (!user) throw httpError(404, 'That account no longer exists.');

  if (accept) {
    requirePerm(req, 'users.roles');
    if (rbac.level(a.role) >= rbac.level(req.user.role) && req.user.role !== 'owner') {
      throw httpError(403, `${rbac.role(a.role).label} is at or above your own role, so you can't hand it out. Ask an Owner.`);
    }
    await auth.setRole(user.id, a.role);
    publicListCache = null;
    syncStaffListsSoon();
  }
  await jobs.setStatus(a, accept ? 'accepted' : 'declined', req.user.username);
  activity.log('people', req.user.username, `${accept ? 'accepted' : 'declined'} ${a.username} for ${a.jobTitle}${accept ? ` as ${rbac.role(a.role).label}` : ''}`);
  audit(req, `${accept ? 'accepted' : 'declined'} the ${a.jobTitle} application from ${a.username}`);

  // Told either way. Being left wondering is the thing people hate most about applying for anything.
  await moderation.message(user.id, {
    kind: 'job',
    title: accept ? `You're in: ${a.jobTitle} at Tree Host` : `About your ${a.jobTitle} application`,
    body: accept
      ? [`We'd like you on the team as ${rbac.role(a.role).label}.`,
        'Your account already has the role, so sign in and open the Staff Console.',
        clean1000(body.message) || 'Someone will be in touch on Discord to get you started.'].join(String.fromCharCode(10, 10))
      : [`Thanks for applying for ${a.jobTitle}. We're not taking it further this time.`,
        clean1000(body.message) || 'It is not a judgement on you: we are a very small team and there are not many places.',
        `You're welcome to apply again in ${REAPPLY_DAYS} days.`].join(String.fromCharCode(10, 10)),
  }).catch(() => {});
  if (a.email && mail.enabled()) {
    mail.send(a.email, accept ? `You're in: ${a.jobTitle} at Tree Host` : `About your Tree Host ${a.jobTitle} application`,
      accept
        ? [`We'd like you on the team as **${rbac.role(a.role).label}**.`, 'Your Tree Host account already has the role: sign in and open the Staff Console.', clean1000(body.message)].filter(Boolean)
        : [`Thanks for applying for ${a.jobTitle}. We're not taking it further this time.`, clean1000(body.message), `You're welcome to apply again in ${REAPPLY_DAYS} days.`].filter(Boolean),
      null, { heading: 'Working at Tree Host', replyTo: EMAILS.support }).catch(() => {});
  }
  return jobs.full(a);
}, { perm: 'jobs.manage' });

route('GET', '/api/creators/lookup', (req, res, p, q) => {
  creators.checkLookupRate(clientIp(req));
  return creators.lookup(q.get('code') || '');
}, { public: true });
// The creator's own full data (money included): session-tied, no code entry anywhere.
// Only the creator's OWN account (creator.ownerId): accounts that merely signed up through their
// link carry creatorCode too, and must never see the creator's money or change where it goes.
// Everything a creator uses (kit, payouts, Stripe) waits for the Creator Agreement; only signing it doesn't.
const ownCreator = (req, { beforeAgreement = false } = {}) => {
  const c = creators.claimFor(req.user);
  if (!c) throw httpError(403, 'This account is not linked to a creator. Ask Tree Host to link it.');
  if (!beforeAgreement && !creators.agreed(c)) throw httpError(403, 'Agree to the Creator Agreement on your dashboard first.', 'CREATOR_AGREEMENT');
  return c;
};
route('GET', '/api/creators/me', (req) => {
  const c = creators.claimFor(req.user);
  return c ? creators.me(c.code) : { found: false };
});

// Creator events (src/creator-events.js): the catalog with live spot counts. Public so the invite
// page can show "N spots left" to anonymous visitors; a signed-in session is picked up optionally
// so `joined` is right for them. Claiming a spot needs a real login (the routes below).
route('GET', '/api/creator-events', (req) => {
  let user = null;
  try { user = authenticate(req); } catch { /* anonymous */ }
  return { events: creatorEvents.listFor(user) };
}, { public: true });
route('POST', '/api/creator-events/:id/join', (req, res, p) => creatorEvents.join(p.id, req.user));
route('POST', '/api/creator-events/:id/leave', (req, res, p) => creatorEvents.leave(p.id, req.user));
// Staff view of who holds each spot (names only). Useful on the Admin side later; gated like the rest.
route('GET', '/api/admin/creator-events', () => ({ events: creatorEvents.adminList() }), { perm: 'creators.manage' });
// The creator kit (creator-kit/ in the repo: footage, overlays, logos, cards, the guide), downloaded from the
// creator dashboard one file at a time or all at once, so nobody has to send zips around. Creators only.
const KIT_DIR = path.join(__dirname, '..', 'creator-kit');
async function kitFiles() {
  const out = [];
  const walk = async (rel) => {
    for (const d of await fsp.readdir(path.join(KIT_DIR, rel), { withFileTypes: true }).catch(() => [])) {
      const r = rel ? `${rel}/${d.name}` : d.name;
      if (d.isDirectory()) await walk(r);
      else if (d.isFile() && !d.name.startsWith('.')) out.push({ path: r, size: (await fsp.stat(path.join(KIT_DIR, r))).size });
    }
  };
  await walk('');
  return out.sort((a, b) => a.path.localeCompare(b.path));
}
route('POST', '/api/creators/me/agreement', async (req) => {
  const c = ownCreator(req, { beforeAgreement: true });
  if (ageInfo(req.user).group === 'minor') throw httpError(403, "Your account's birthday says you're under 18, so you can't agree yourself: ask your parent or guardian to approve it.", 'UNDER_18');
  const r = await creators.acceptAgreement(c.code, await readJson(req), req.user);
  audit(req, `agreed to the Creator Agreement (version ${r.agreement.version}) for creator ${c.code}`);
  // A copy for their records: what they agreed to, when, and where to read it again.
  if (req.user.email && mail.enabled()) {
    const base = PUBLIC_URL || auth.settings.baseUrl || publicOrigin(req);
    mail.send(req.user.email, 'You agreed to the Tree Host Creator Agreement', [
      `You agreed to the Tree Host Creator Agreement (version **${r.agreement.version}**) for creator code **${c.code}** on ${new Date(r.agreement.acceptedAt).toUTCString()}.`,
      'In short: your stream card on screen for every whole live stream, the Tree Host description on every video, and an ad spot of at least 30 seconds in every video, always marked as sponsored.',
      `Read it any time: ${base}/creator-agreement`,
    ], null, { heading: 'Creator Agreement', replyTo: EMAILS.promo }).catch(() => {});
  }
  return r;
});
// An account adds its birthday (asked once on the dashboard): it decides "Under 18" and the day the limits lift.
route('POST', '/api/auth/birthday', async (req) => {
  const u = await auth.setBirthday(req.user.id, await readJson(req));
  audit(req, 'added their birthday');
  return auth.publicUser(u);
});
// Saying no to the Creator Agreement: they leave the creator program (code disabled; what they earned is still paid).
route('POST', '/api/creators/me/agreement/decline', async (req) => {
  const c = ownCreator(req, { beforeAgreement: true });
  const r = await creators.declineAgreement(c.code, req.user);
  audit(req, `declined the Creator Agreement and left the creator program (creator ${c.code})`);
  return r;
});
// Under 18 on the dashboard: email a parent or guardian to approve the agreement instead.
route('POST', '/api/creators/me/agreement/guardian', async (req) => {
  const c = ownCreator(req, { beforeAgreement: true });
  if (ageInfo(req.user).group === 'adult') throw httpError(400, "Your account's birthday says you're 18 or older, so you agree to it yourself.", 'ADULT');
  const r = await creators.requestGuardianConsent(c.code, await readJson(req), req.user, PUBLIC_URL || auth.settings.baseUrl || publicOrigin(req));
  audit(req, `asked a parent or guardian to approve the Creator Agreement for creator ${c.code}`);
  return r;
});
route('GET', '/api/creators/me/kit', async (req) => {
  ownCreator(req);
  const files = await kitFiles();
  return { files, totalBytes: files.reduce((n, f) => n + f.size, 0) };
});
// A deploy that leaves the kit out (a build that copies only some folders) shows creators an empty kit: say so in the log.
fsp.readdir(KIT_DIR).then((names) => {
  if (!names.length) console.error(`[creators] the creator kit folder is empty: ${KIT_DIR}`);
}, (e) => console.error(`[creators] the creator kit can't be read (${e.code || e.message}): ${KIT_DIR}`));
route('GET', '/api/creators/me/kit/file', async (req, res, p, q) => {
  ownCreator(req);
  const want = String(q.get('path') || '');
  const file = (await kitFiles()).find((f) => f.path === want); // only names the listing gave out: no path tricks
  if (!file) throw httpError(404, 'That file is not in the creator kit.');
  const inline = q.get('view') === '1' && /\.(html|png|jpe?g|pdf)$/i.test(file.path);
  res.writeHead(200, {
    'Content-Type': MIME[path.extname(file.path).toLowerCase()] || 'application/octet-stream',
    'Content-Length': file.size,
    'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename="${path.basename(file.path).replace(/[^\w.-]+/g, '-')}"`,
    'Cache-Control': 'private, max-age=3600',
  });
  fs.createReadStream(path.join(KIT_DIR, file.path)).on('error', () => res.end()).pipe(res);
  return HANDLED;
});
// The whole kit as one zip, built once into the data folder (again only when a kit file changes) and sent with
// its size: a download cut short shows as failed in the browser instead of a zip that opens empty, and the
// server doesn't redo 80 MB of work for every creator.
let kitZipBuild = null;
async function kitZip() {
  const files = await kitFiles();
  if (!files.length) throw new Error(`no kit files in ${KIT_DIR}`); // never hand out an empty zip
  const stamps =await Promise.all(files.map(async (f) => `${f.path}:${f.size}:${(await fsp.stat(path.join(KIT_DIR, f.path))).mtimeMs}`));
  const sig = crypto.createHash('sha256').update(stamps.join('\n')).digest('hex').slice(0, 16);
  const dir = path.join(DATA, 'cache');
  const file = path.join(dir, `creator-kit-${sig}.zip`);
  const st = await fsp.stat(file).catch(() => null);
  if (st) return { file, size: st.size };
  if (kitZipBuild && kitZipBuild.sig === sig) return kitZipBuild.done;
  const done = (async () => {
    await fsp.mkdir(dir, { recursive: true });
    for (const old of await fsp.readdir(dir)) if (old.startsWith('creator-kit-')) await fsp.rm(path.join(dir, old), { force: true });
    const tmp = `${file}.part`;
    const out = fs.createWriteStream(tmp);
    try {
      await writeZip(out, KIT_DIR, (await fsp.readdir(KIT_DIR)).filter((n) => !n.startsWith('.')));
      await new Promise((resolve, reject) => out.end((e) => (e ? reject(e) : resolve())));
    } catch (e) {
      out.destroy();
      await fsp.rm(tmp, { force: true });
      throw e;
    }
    await fsp.rename(tmp, file);
    return { file, size: (await fsp.stat(file)).size };
  })();
  kitZipBuild = { sig, done };
  try { return await done; } finally { if (kitZipBuild && kitZipBuild.done === done) kitZipBuild = null; }
}
route('GET', '/api/creators/me/kit.zip', async (req, res) => {
  ownCreator(req);
  let zip;
  try {
    zip = await kitZip();
  } catch (e) {
    console.error(`[creators] kit zip failed: ${e.message}`);
    throw httpError(500, "The creator kit couldn't be zipped right now. Download the files one at a time below, and tell us.");
  }
  res.writeHead(200, {
    'Content-Type': 'application/zip',
    'Content-Length': zip.size,
    'Content-Disposition': 'attachment; filename="Tree-Host-Creator-Kit.zip"',
    'Cache-Control': 'private, no-store',
  });
  fs.createReadStream(zip.file).on('error', () => res.destroy()).pipe(res);
  return HANDLED;
});
// Ready before the first creator asks for it.
setTimeout(() => kitZip().catch((e) => console.error(`[creators] kit zip failed: ${e.message}`)), 20000).unref();
route('PUT', '/api/creators/me/payout', async (req) => {
  const c = ownCreator(req);
  const r = await creators.setPayout(c.code, await readJson(req), req.user.username);
  audit(req, `${r.moved ? 'connected a payout account' : 'changed payout settings'} for creator ${c.code}`);
  // A new destination is the one change an account takeover would make: tell the account's own email.
  if (r.moved && req.user.email && mail.enabled()) {
    mail.send(req.user.email, 'Your creator payout account changed', [
      `Your Tree Host creator payouts (${c.code}) will now go to: **${r.payout.destination}**.`,
      `If this wasn't you, change your password and write to ${EMAILS.promo} right away.`,
    ], null, { heading: 'Payout account changed', replyTo: EMAILS.promo }).catch(() => {});
  }
  return r;
});
// Connect with Stripe: Stripe's own onboarding (identity and bank details stay with Stripe), then automatic payouts.
route('POST', '/api/creators/me/stripe/connect', async (req) => {
  const c = ownCreator(req);
  const body = await readJson(req);
  const r = await creators.stripeConnectStart(c.code, { country: body.country, email: req.user.email }, PUBLIC_URL || auth.settings.baseUrl || publicOrigin(req));
  audit(req, `opened Stripe onboarding for creator ${c.code}`);
  return r;
});
route('POST', '/api/creators/me/stripe/check', async (req) => {
  const c = ownCreator(req);
  const r = await creators.stripeConnectCheck(c.code, req.user.username);
  if (r.moved) {
    audit(req, `connected a Stripe account for creator ${c.code}`);
    // A new destination is the one change an account takeover would make: tell the account's own email.
    if (req.user.email && mail.enabled()) {
      mail.send(req.user.email, 'Your creator payout account changed', [
        `Your Tree Host creator payouts (${c.code}) now go to your connected Stripe account: **${r.payout.destination}**. They are sent automatically once your balance reaches your minimum.`,
        `If this wasn't you, change your password and write to ${EMAILS.promo} right away.`,
      ], null, { heading: 'Payout account changed', replyTo: EMAILS.promo }).catch(() => {});
    }
  }
  return r;
});
// Creators who haven't answered the Creator Agreement within 30 days: their code pauses (checked every hour).
// 18th birthdays (checked hourly): the "Under 18" tag goes (it's worked out from the birthday), and anyone who was
// a minor here is told once what changed. Creators waiting for a parent can now agree themselves.
async function checkTurned18() {
  let changed = false;
  for (const u of auth.users) {
    const group = ageInfo(u).group;
    if (group === 'minor' && !u.wasMinor) { u.wasMinor = true; changed = true; continue; }
    if (group !== 'adult' || !u.wasMinor || u.turned18At) continue;
    u.turned18At = Date.now();
    changed = true;
    try { activity.log('people', 'Tree Host', `${u.username} turned 18: their under-18 limits are lifted`); } catch {}
    const c = creators.ownedBy(u.id);
    const lines = [
      `Happy 18th birthday, ${u.username}! Your Tree Host account no longer has its under-18 limits.`,
      c && creators.agreed(c)
        ? 'In the creator program, the Creator Agreement your parent or guardian approved stays in place: nothing to do. From now on, you can manage your creator account and payouts yourself.'
        : c ? 'In the creator program, you can now agree to the Creator Agreement yourself: open your creator dashboard.' : '',
    ].filter(Boolean);
    await moderation.message(u.id, { title: "You're 18: your under-18 limits are lifted", body: lines.join('\n\n'), kind: 'message', from: 'Tree Host' }).catch(() => {});
    if (u.email && mail.enabled()) mail.send(u.email, "You're 18: your Tree Host account's under-18 limits are lifted", lines, null, { heading: 'Happy birthday', replyTo: EMAILS.support }).catch(() => {});
  }
  if (changed) await auth.save();
}
setInterval(() => checkTurned18().catch((e) => console.error(`18th birthday check failed: ${e.message}`)), 60 * 60 * 1000).unref();
setTimeout(() => checkTurned18().catch(() => {}), 30 * 1000).unref();
setInterval(() => creators.enforceAgreementDeadline().catch((e) => console.error(`Creator agreement check failed: ${e.message}`)), 60 * 60 * 1000).unref();
// Parent/guardian emails that couldn't be sent (creators under 18): retried every hour until they go out.
setInterval(() => creators.retryGuardianEmails().catch((e) => console.error(`Guardian email retry failed: ${e.message}`)), 60 * 60 * 1000).unref();
// Due payouts to connected Stripe accounts that didn't go through (most often: Stripe balance not available yet).
// Every hour: due automatic payouts that haven't gone out, PayPal/Wise payouts on their way, and payout desk reminders.
setInterval(() => creators.retryPayouts().catch((e) => console.error(`Creator payout retry failed: ${e.message}`)), 60 * 60 * 1000).unref();
route('DELETE', '/api/creators/me/payout', async (req) => {
  const c = ownCreator(req);
  const r = await creators.removePayout(c.code, req.user.username);
  audit(req, `disconnected the payout account of creator ${c.code}`);
  return r;
});
// Public (anyone can apply), but when signed in the application remembers the account: accepting links it.
route('POST', '/api/creators/apply', async (req) => {
  const user = authenticate(req);
  // Signed in: the account's birthday decides the age group, not what the form says.
  if (user && !user.local) {
    const group = ageInfo(user).group;
    const body = await readJson(req);
    if (group === 'minor' && body.age === 'adult') throw httpError(400, "Your account's birthday says you're under 18: choose 13 to 17, and your parent or guardian approves it.", 'UNDER_18');
    if (group === 'adult' && body.age === 'minor') throw httpError(400, "Your account's birthday says you're 18 or older: choose 18 or older.", 'ADULT');
    return creators.apply(body, clientIp(req), PUBLIC_URL || auth.settings.baseUrl || publicOrigin(req), user);
  }
  return creators.apply(await readJson(req), clientIp(req), PUBLIC_URL || auth.settings.baseUrl || publicOrigin(req), user && !user.local ? user : null);
}, { public: true });
// A parent or guardian approving the Creator Agreement for a creator under 18 (the link in their email).
// The token is the only key and works once; lookups share the creator lookup's per-IP limit.
route('GET', '/api/creators/consent', (req, res, p, q) => {
  creators.checkLookupRate(clientIp(req));
  return creators.consentInfo(q.get('t') || '');
}, { public: true });
route('POST', '/api/creators/consent', async (req) => {
  creators.checkLookupRate(clientIp(req));
  const b = await readJson(req);
  return creators.consentDecide(String(b.t || ''), { approve: b.approve === true, name: b.name, version: b.version });
}, { public: true });

route('GET', '/api/admin/metrics', () => ({
  ...metrics.adminSummary({ founding: billing.foundingUnitsLeft ? { sold: billing.foundingSold ? billing.foundingSold() : 0, capTotal: billing.foundingCap(), unitsLeft: billing.foundingUnitsLeft() } : null }),
}), { perm: 'console.access' });

route('GET', '/api/admin/donations', () => ({
  ...billing.donationSummary((id) => auth.userById(id)),
  goal: billing.settings.donationGoal || {},
  donations: billing.donations
    .filter((d) => d.status !== 'pending')
    .sort((a, b) => (b.paidAt || b.createdAt) - (a.paidAt || a.createdAt))
    .map((d) => ({ ...d, username: d.userId ? (auth.userById(d.userId) || {}).username || null : null })),
  // Founding Lifetime buyers who paid through the website: always on the wall unless hidden.
  foundingBuyers: (billing.settings.foundingCredits || []).map((c) => ({ id: `fc-${c.subId}`, username: (auth.userById(c.userId) || {}).username || null, at: c.at, hidden: !!c.hidden })),
}), { perm: 'billing.view' });
route('PUT', '/api/admin/donation-goal', async (req) => {
  const r = await billing.setDonationGoal(await readJson(req));
  audit(req, 'updated the launch fund goal');
  return r;
}, { perm: 'billing.manage' });
// "Compare your plan" (Why page): Tree Host's plans next to other hosts' prices for the same memory.
route('GET', '/api/compare', () => ({ ...billing.publicPlans(), competitors: billing.competitors() }), { public: true });
route('PUT', '/api/admin/competitors', async (req) => {
  const r = await billing.setCompetitors(await readJson(req));
  audit(req, 'updated the price comparison');
  return r;
}, { perm: 'billing.manage' });
route('PUT', '/api/admin/costs', async (req) => {
  const r = await billing.setCosts((await readJson(req)).items);
  audit(req, 'updated the costs on the donate page');
  return r;
}, { perm: 'billing.manage' });
route('PUT', '/api/admin/donations/:id', async (req, res, p) => {
  const body = await readJson(req);
  const d = await billing.setDonationHidden(p.id, body.hidden);
  audit(req, `${d.hidden ? 'hid' : 'showed'} a supporter on the contribute page`);
  return d;
}, { perm: 'billing.manage' });
// Supporters who paid outside the website (the Stripe payment link): staff copy them from Stripe onto the wall.
route('POST', '/api/admin/supporters', async (req) => {
  const d = await billing.addSupporter(await readJson(req), req.user.username);
  audit(req, `added ${d.name} to the supporters wall by hand (${d.kind === 'founding' ? 'Founding Lifetime' : `contribution of ${(d.amountCents / 100).toFixed(2)}`})`);
  return d;
}, { perm: 'billing.manage' });
route('DELETE', '/api/admin/supporters/:id', async (req, res, p) => {
  const r = await billing.removeSupporter(p.id);
  audit(req, 'removed a supporter added by hand from the supporters wall');
  return r;
}, { perm: 'billing.manage' });

// ---------- managed plugins (Staff Console #staff-plugin) ----------
// Every plugin Tree Host puts on servers by itself: the built-in staff plugin and any staff add. See src/managed-plugins.js.

/** Upload options come in the query string; the body is the jar itself. */
const pluginOpts = (q) => ({
  filename: q.get('filename'),
  name: q.get('name'),
  version: q.get('version'),
  description: q.get('description'),
  notes: q.get('notes'),
  locked: q.get('locked') !== '0',
  autoInstall: q.get('autoInstall') !== '0',
  serverTypes: q.get('types') || '',
});

/** Puts the staff plugin on every server that needs it now. */
async function pushStaffPlugin() {
  const r = { servers: 0, installed: 0, restored: 0, failed: 0 };
  for (const inst of manager.instances.values()) {
    if (!manager.protectedPlugin(inst)) continue;
    r.servers++;
    try {
      if (await syncStaffPlugin(inst)) r.restored++;
    } catch {
      r.failed++;
    }
  }
  return r;
}

route('GET', '/api/admin/managed-plugins', async () => ({
  types: PLUGIN_TYPES,
  plugins: await managedPlugins.list(),
}), { perm: 'system.view' });

route('GET', '/api/admin/managed-plugins/:id', (req, res, p) => managedPlugins.view(p.id, { servers: true }), { perm: 'system.view' });

route('GET', '/api/admin/managed-plugins/:id/jar', async (req, res, p) => {
  const { buf, filename } = await managedPlugins.jar(p.id);
  res.writeHead(200, {
    'Content-Type': 'application/java-archive',
    'Content-Disposition': `attachment; filename="${filename.replace(/"/g, '')}"`,
    'Content-Length': buf.length,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(buf);
  return HANDLED;
}, { perm: 'system.view' });

route('POST', '/api/admin/managed-plugins', async (req, res, p, q) => {
  const plugin = await managedPlugins.add(await readBytes(req, MAX_JAR), pluginOpts(q), req.user.username);
  audit(req, `added the managed plugin ${plugin.name} ${plugin.version} (${plugin.filename}${plugin.locked ? ', locked' : ''})`);
  return plugin;
}, { perm: 'system.manage' });

route('POST', '/api/admin/managed-plugins/:id/jar', async (req, res, p, q) => {
  const plugin = await managedPlugins.replace(p.id, await readBytes(req, MAX_JAR), pluginOpts(q), req.user.username);
  audit(req, `uploaded ${plugin.name} ${plugin.version} (managed plugin)`);
  return plugin;
}, { perm: 'system.manage' });

route('DELETE', '/api/admin/managed-plugins/:id/jar', async (req, res, p) => {
  if (p.id !== STAFF_ID) throw httpError(400, 'Only the staff plugin can go back to a bundled version.');
  const plugin = await managedPlugins.revertStaff();
  audit(req, 'put the Tree Host staff plugin back to the version bundled with Tree Host');
  return plugin;
}, { perm: 'system.manage' });

route('PUT', '/api/admin/managed-plugins/:id', async (req, res, p) => {
  if (p.id === STAFF_ID) throw httpError(400, "The staff plugin's settings can't be changed: it's required on every server.");
  const plugin = await managedPlugins.update(p.id, await readJson(req));
  audit(req, `changed the settings of the managed plugin ${plugin.name}`);
  return plugin;
}, { perm: 'system.manage' });

route('DELETE', '/api/admin/managed-plugins/:id', async (req, res, p, q) => {
  if (p.id === STAFF_ID) throw httpError(400, 'The staff plugin is built in and is required on every server.');
  const { name } = managedPlugins.get(p.id);
  const purge = q.get('purge') === '1';
  const r = await managedPlugins.remove(p.id, { purge });
  audit(req, `stopped managing the plugin ${name}${purge ? ` and removed it from servers (${r.removedFrom} file(s))` : ' (left on servers)'}`);
  return r;
}, { perm: 'system.manage' });

/** Installs one plugin everywhere it applies right now, including where an owner removed an unlocked one. */
route('POST', '/api/admin/managed-plugins/:id/push', async (req, res, p) => {
  const staff = p.id === STAFF_ID;
  const name = staff ? 'Tree Host Staff' : managedPlugins.get(p.id).name;
  const r = staff ? await pushStaffPlugin() : await managedPlugins.syncAll({ force: true, only: p.id });
  audit(req, `pushed the managed plugin ${name} to every server it belongs on`);
  return r;
}, { perm: 'system.manage' });

/** Checks every server for every managed plugin now (instead of waiting for the 30-second check). */
route('POST', '/api/admin/managed-plugins-sync', async (req) => {
  const staff = await pushStaffPlugin();
  const r = await managedPlugins.syncAll();
  audit(req, 'checked every server for its managed plugins');
  return { ...r, restored: r.restored + staff.restored, failed: r.failed + staff.failed };
}, { perm: 'system.manage' });

// ---------- the team page ----------
// Everyone with a role at Developer level or above (Owner, Admin, Developer, and custom roles that high) is shown,
// unless they turn it off. They set a title and a short bio in Account; the picture is their Minecraft head.
const TEAM_PAGE_LEVEL = 60;
const onTeamPage = (u) => !u.restriction && rbac.role(u.role).level >= TEAM_PAGE_LEVEL;
route('GET', '/api/team-page', () => {
  if (!TEAM) return { members: [] };
  return {
    members: auth.users
      .filter((u) => onTeamPage(u) && !(u.teamProfile && u.teamProfile.show === false))
      .map((u) => {
        const r = rbac.role(u.role);
        const tp = u.teamProfile || {};
        return { username: u.username, role: r.label, level: r.level, title: tp.title || '', bio: tp.bio || '', mcName: u.mcName || '', since: u.createdAt || null };
      })
      .sort((a, b) => b.level - a.level || (a.since || 0) - (b.since || 0))
      .map(({ level, ...m }) => m),
  };
}, { public: true });
route('PUT', '/api/account/staff-prefs', async (req) => {
  const creator = !rbac.isStaff(req.user) && (rbac.can(req.user, 'creator.announce') || rbac.can(req.user, 'creator.badge'));
  if (!rbac.isStaff(req.user) && !creator) throw httpError(403, 'Only Tree Host staff and creators have in-game settings.');
  const changes = await readJson(req);
  if (creator) setStaffPrefs(req.user, { announce: rbac.can(req.user, 'creator.announce') ? changes.announce : undefined, badge: rbac.can(req.user, 'creator.badge') ? changes.badge : undefined });
  else setStaffPrefs(req.user, changes);
  await auth.save();
  syncStaffListsSoon();
  return staffPrefsOf(req.user);
});
route('PUT', '/api/account/team-profile', async (req) => {
  if (!onTeamPage(req.user)) throw httpError(403, 'Only Owners, Admins and Developers are on the team page.');
  const body = await readJson(req);
  const clean = (v, n) => String(v || '').replace(/[\u0000-\u001f<>]/g, ' ').trim().slice(0, n);
  req.user.teamProfile = { show: body.show !== false, title: clean(body.title, 40), bio: clean(body.bio, 280) };
  await auth.save();
  return req.user.teamProfile;
});

// ---------- account data requests: export my data, delete my account ----------
// Customers file these on /account; staff work the queue in the console's Requests section. An
// export becomes a PDF of everything we store about them, emailed back within 14 days. A deletion
// request is approved by running the normal account-deletion action, so plans, servers, inbox and
// sign-in all end up exactly where a staff-initiated deletion leaves them.

route('GET', '/api/account/requests', (req) => accountRequests.forUser(req.user.id));

route('PUT', '/api/account/email-prefs', async (req) => {
  const body = await readJson(req);
  req.user.marketingOptOut = body.marketing !== true;
  await auth.save();
  return { marketingOptOut: req.user.marketingOptOut };
});

route('POST', '/api/account/data-request', (req) => accountRequests.create(req.user, 'export'));
route('POST', '/api/account/delete-request', (req) => accountRequests.create(req.user, 'delete'));

route('POST', '/api/account/requests/:id/cancel', (req, res, p) => accountRequests.cancel(req.user, p.id));

route('GET', '/api/admin/account-requests', () => accountRequests.list(), { perm: 'users.view' });

route('POST', '/api/admin/account-requests/:id/export', async (req, res, p) => {
  const r = accountRequests.get(p.id);
  if (!r || r.kind !== 'export') throw httpError(404, 'No open export request with that id.');
  if (r.status !== 'pending') throw httpError(400, 'That request was already handled.');
  const user = auth.userById(r.userId);
  if (!user) {
    accountRequests.resolve(r.id, 'cancelled', req.user, 'The account no longer exists.');
    throw httpError(404, 'That account no longer exists, so the request was closed.');
  }
  if (!user.email) throw httpError(400, 'This account has no email address to send the export to.');
  if (!mail.enabled()) throw httpError(503, 'Email sending is not set up on this site (RESEND_API_KEY).');
  const pdf = buildExportPdf({ auth, billing, activity, manager, waitlist, supportChat, moderation, creators, jobs, mailbox }, user);
  const sent = await sendEmail(user.email, [
    'Your Tree Host data export',
    [`Hi ${user.username}, here is a copy of the personal data Tree Host stores about your account, as a PDF attachment. It covers your profile, sign-in and security settings, plans and payments, servers, messages you sent us and your activity on the site.`],
    { text: 'Open your dashboard', url: `${siteUrl(req)}/dashboard` },
    { heading: 'Your data export', preheader: 'Everything Tree Host stores about your account, attached as a PDF.', community: false, files: [{ filename: `tree-host-data-${user.username}.pdf`, content: pdf.toString('base64') }] },
  ]);
  if (sent === false) throw httpError(503, 'The email could not be sent. Try again in a moment.');
  accountRequests.resolve(r.id, 'fulfilled', req.user);
  audit(req, `emailed ${user.username} their data export (${r.id})`);
  return accountRequests.view(accountRequests.get(r.id));
}, { perm: 'users.manage' });

// Someone who couldn't get past two-factor asked (from the sign-in page) for it to be turned off. Staff check it's
// really them first (Account support: verified email, Discord, Minecraft name, payments; the contact they gave).
route('POST', '/api/admin/account-requests/:id/disable-2fa', async (req, res, p) => {
  const r = accountRequests.get(p.id);
  if (!r || r.kind !== 'mfa') throw httpError(404, 'No two-factor reset request with that id.');
  if (r.status !== 'pending') throw httpError(400, 'That request was already handled.');
  const user = auth.userById(r.userId);
  if (!user) {
    accountRequests.resolve(r.id, 'cancelled', req.user, 'The account no longer exists.');
    throw httpError(404, 'That account no longer exists, so the request was closed.');
  }
  if (!(user.mfa && user.mfa.on)) {
    accountRequests.resolve(r.id, 'cancelled', req.user, 'Two-factor was already off.');
    return accountRequests.view(accountRequests.get(r.id));
  }
  await staffResetTwoFactor(req, user.id, 'their request');
  return accountRequests.view(accountRequests.get(r.id));
}, { perm: 'users.manage' });

route('POST', '/api/admin/account-requests/:id/decline', async (req, res, p) => {
  const r = accountRequests.get(p.id);
  if (!r) throw httpError(404, 'Request not found.');
  const body = await readJson(req).catch(() => ({}));
  const view = accountRequests.resolve(r.id, 'declined', req.user, body.note);
  const user = auth.userById(r.userId);
  if (user && user.email && mail.enabled()) {
    const what = { export: ['About your data request', 'data export'], delete: ['About your deletion request', 'account deletion'], mfa: ['About your two-factor request', 'two-factor reset'] }[r.kind] || ['About your request', 'account'];
    sendEmail(user.email, [
      what[0],
      [`Hi ${user.username}, your ${what[1]} request could not be completed${body.note ? `: ${String(body.note).slice(0, 200)}` : '.'} Reply to this email or write to support@treehost.online and we will sort it out.`],
      null,
      { community: false },
    ]).catch(() => {});
  }
  audit(req, `declined ${user ? user.username : r.email}'s ${r.kind} request (${r.id})`);
  return view;
}, { perm: 'users.manage' });

route('POST', '/api/admin/account-requests/:id/cancel', (req, res, p) => {
  const r = accountRequests.get(p.id);
  if (!r) throw httpError(404, 'Request not found.');
  const view = accountRequests.resolve(r.id, 'cancelled', req.user);
  audit(req, `cancelled ${r.username}'s ${r.kind} request (${r.id})`);
  return view;
}, { perm: 'users.manage' });

// ---------- Infrastructure (Staff Console → Infrastructure) ----------
// Two audiences: monitoring agents (the Windows PC today, future hosts later) authenticate with a
// bearer token and only push metrics / pull a whitelisted action queue; staff use the normal session
// plus infra.* permissions, and every change is audited.

const agentAuth = (req) => {
  const h = req.headers.authorization || '';
  const token = h.startsWith('Bearer ') ? h.slice(7).trim() : '';
  const host = infra.hostForToken(token);
  if (!host) throw httpError(401, 'Unknown agent token.', 'AGENT_AUTH');
  return host;
};

// Agent-facing. `public` only skips the user-session check — the token check above is the auth.
route('POST', '/api/agent/heartbeat', async (req) => {
  const host = agentAuth(req);
  return infra.heartbeat(host, await readJson(req, 512 * 1024));
}, { public: true });

route('GET', '/api/agent/actions', (req) => ({ actions: infra.pendingActions(agentAuth(req).id) }), { public: true });

route('POST', '/api/agent/actions/:id', async (req, res, p) => {
  const host = agentAuth(req);
  const b = await readJson(req);
  return infra.finishAction(host, p.id, b.ok !== false, b.output);
}, { public: true });

// Staff-facing. Reads need infra.view; every write needs its own manage permission and is audited.

route('GET', '/api/admin/infra/overview', () => {
  const hosts = infra.listHosts().map((h) => ({ ...h, snapshot: infra.snapshotFor(h.id) }));
  const mem = process.memoryUsage();
  const lastBackup = [...activity.events].reverse().find((e) => e.kind === 'backup');
  return {
    website: {
      uptimeSec: Math.round(process.uptime()),
      node: process.version,
      platform: `${process.platform}/${process.arch}`,
      memory: { rssBytes: mem.rss, heapUsedBytes: mem.heapUsed },
      checks: (status.checks || []).map((c) => ({ id: c.id, label: c.label, ok: c.ok, message: c.message, note: c.note })),
    },
    incidents: status.incidents.filter((i) => i.state !== 'resolved').slice(-10),
    lastBackup: lastBackup ? { at: lastBackup.t, text: lastBackup.text, who: lastBackup.who } : null,
    hosts,
    actions: infra.listActions(20),
    maintenance: infra.listMaintenance().slice(0, 30),
    cloudflare: cloudflareDns.enabled ? 'configured' : 'not-configured',
  };
}, { perm: 'infra.view' });

route('GET', '/api/admin/infra/hosts', () => infra.listHosts(), { perm: 'infra.view' });

route('GET', '/api/admin/infra/hosts/:id/snapshot', (req, res, p) => {
  const s = infra.snapshotFor(p.id);
  if (!s) throw httpError(404, 'That host has not reported in yet.');
  return s;
}, { perm: 'infra.view' });

route('POST', '/api/admin/infra/hosts', async (req) => {
  const b = await readJson(req);
  const r = infra.registerHost(b.name, req.user.username);
  audit(req, `registered infrastructure host "${r.host.name}"`);
  return r; // token is returned once; only its hash is stored
}, { perm: 'infra.hosts.manage' });

route('POST', '/api/admin/infra/hosts/:id/revoke', (req, res, p) => {
  const h = infra.revokeHost(p.id, req.user.username);
  audit(req, `revoked infrastructure host "${h.name}"`);
  return h;
}, { perm: 'infra.hosts.manage' });

route('POST', '/api/admin/infra/containers/restart', async (req, res, p) => {
  const b = await readJson(req);
  const a = infra.queueAction(String(b.hostId || ''), 'container.restart', { container: b.container }, req.user.username);
  audit(req, `queued a restart of container "${a.params.container}" on host ${a.hostId}`);
  return a;
}, { perm: 'infra.containers.manage' });

route('GET', '/api/admin/infra/actions', () => infra.listActions(100), { perm: 'infra.view' });

// Cloudflare: status and DNS records. Reads are infra.view; writes are infra.dns.manage + audit.

route('GET', '/api/admin/infra/cloudflare', () => cloudflareDns.apiStatus(), { perm: 'infra.view' });

// DNS zone/record reads are gated on the manage permission, not just infra.view: record contents
// (mail routes, verification tokens, targets) are sensitive, so trial admins can't load them.
route('GET', '/api/admin/infra/dns/zones', async () => {
  if (!cloudflareDns.enabled) throw httpError(503, 'Cloudflare is not configured (CLOUDFLARE_API_TOKEN is unset).');
  return { zones: await cloudflareDns.listZones() };
}, { perm: 'infra.dns.manage' });

const dnsZoneName = async (zoneId) => {
  const zones = await cloudflareDns.listZones();
  const z = zones.find((x) => x.id === zoneId);
  if (!z) throw httpError(404, 'No such zone.');
  return z.name;
};

route('GET', '/api/admin/infra/dns/records', async (req, res, p, q) => {
  if (!cloudflareDns.enabled) throw httpError(503, 'Cloudflare is not configured (CLOUDFLARE_API_TOKEN is unset).');
  const zoneId = q.get('zoneId');
  if (!zoneId) throw httpError(400, 'zoneId is required.');
  return { zone: zoneId, records: await cloudflareDns.listRecords(zoneId) };
}, { perm: 'infra.dns.manage' });

route('POST', '/api/admin/infra/dns/records', async (req, res, p, q) => {
  if (!cloudflareDns.enabled) throw httpError(503, 'Cloudflare is not configured.');
  const b = await readJson(req);
  if (!b.zoneId) throw httpError(400, 'zoneId is required.');
  const zoneName = await dnsZoneName(b.zoneId);
  const rec = await cloudflareDns.createZoneRecord(b.zoneId, zoneName, b.record || b);
  audit(req, `created DNS record ${rec.type} ${rec.name} -> ${rec.content || JSON.stringify(rec.data || '')}`);
  return rec;
}, { perm: 'infra.dns.manage' });

route('PUT', '/api/admin/infra/dns/records/:id', async (req, res, p) => {
  if (!cloudflareDns.enabled) throw httpError(503, 'Cloudflare is not configured.');
  const b = await readJson(req);
  if (!b.zoneId) throw httpError(400, 'zoneId is required.');
  const zoneName = await dnsZoneName(b.zoneId);
  const rec = await cloudflareDns.updateZoneRecord(b.zoneId, zoneName, p.id, b.record || b);
  audit(req, `updated DNS record ${p.id} (${rec.type} ${rec.name})`);
  return rec;
}, { perm: 'infra.dns.manage' });

route('DELETE', '/api/admin/infra/dns/records/:id', async (req, res, p, q) => {
  if (!cloudflareDns.enabled) throw httpError(503, 'Cloudflare is not configured.');
  const zoneId = q.get('zoneId');
  if (!zoneId) throw httpError(400, 'zoneId is required.');
  await dnsZoneName(zoneId);
  await cloudflareDns.deleteZoneRecord(zoneId, p.id);
  audit(req, `deleted DNS record ${p.id} in zone ${zoneId}`);
  return { ok: true };
}, { perm: 'infra.dns.manage' });

// Firewall custom rules (WAF). Same gate as DNS writes: infra.firewall.manage + audit, and the
// infraGuard same-site + rate-limit applies because these are /api/admin/infra/* routes.

const firewallZone = async (zoneId) => {
  if (!zoneId) throw httpError(400, 'zoneId is required.');
  await dnsZoneName(zoneId);
  return zoneId;
};

route('GET', '/api/admin/infra/firewall/rules', async (req, res, p, q) => {
  if (!cloudflareDns.enabled) throw httpError(503, 'Cloudflare is not configured (CLOUDFLARE_API_TOKEN is unset).');
  return { rules: await cloudflareDns.listFirewallRules(await firewallZone(q.get('zoneId'))) };
}, { perm: 'infra.firewall.manage' });

route('POST', '/api/admin/infra/firewall/rules', async (req) => {
  if (!cloudflareDns.enabled) throw httpError(503, 'Cloudflare is not configured.');
  const b = await readJson(req);
  const zoneId = await firewallZone(b.zoneId);
  const rule = await cloudflareDns.createFirewallRule(zoneId, b.rule || b);
  audit(req, `created firewall rule "${rule.description || rule.id}" (${rule.action}: ${String(rule.expression).slice(0, 120)})`);
  return rule;
}, { perm: 'infra.firewall.manage' });

route('PUT', '/api/admin/infra/firewall/rules/:id', async (req, res, p) => {
  if (!cloudflareDns.enabled) throw httpError(503, 'Cloudflare is not configured.');
  const b = await readJson(req);
  const zoneId = await firewallZone(b.zoneId);
  const rule = await cloudflareDns.updateFirewallRule(zoneId, p.id, b.rule || b);
  audit(req, `updated firewall rule ${p.id} (${rule.action}: ${String(rule.expression).slice(0, 120)})`);
  return rule;
}, { perm: 'infra.firewall.manage' });

route('DELETE', '/api/admin/infra/firewall/rules/:id', async (req, res, p, q) => {
  if (!cloudflareDns.enabled) throw httpError(503, 'Cloudflare is not configured.');
  const zoneId = await firewallZone(q.get('zoneId'));
  await cloudflareDns.deleteFirewallRule(zoneId, p.id);
  audit(req, `deleted firewall rule ${p.id} in zone ${zoneId}`);
  return { ok: true };
}, { perm: 'infra.firewall.manage' });

// Maintenance log: completed work, planned notices, and the change history around infrastructure.

route('GET', '/api/admin/infra/maintenance', () => infra.listMaintenance(), { perm: 'infra.view' });

route('POST', '/api/admin/infra/maintenance', async (req) => {
  const b = await readJson(req);
  const m = infra.addMaintenance(b, req.user.username);
  audit(req, `logged infrastructure maintenance "${m.title}" (${m.kind})`);
  return m;
}, { perm: 'infra.maintenance.manage' });

route('POST', '/api/admin/account-requests/:id/delete', async (req, res, p) => {
  const r = accountRequests.get(p.id);
  if (!r || r.kind !== 'delete') throw httpError(404, 'No open deletion request with that id.');
  if (r.status !== 'pending') throw httpError(400, 'That request was already handled.');
  const body = await readJson(req).catch(() => ({}));
  const user = auth.userById(r.userId);
  if (!user) {
    accountRequests.resolve(r.id, 'cancelled', req.user, 'The account no longer exists.');
    throw httpError(404, 'That account no longer exists, so the request was closed.');
  }
  if (user.id === req.user.id) throw httpError(400, "You can't delete your own account this way. Ask another staff member.");
  requireOutranks(req, user.id);
  if (user.role === 'owner') throw httpError(400, 'Owners cannot be deleted. Change their role first.');
  // The request itself is the reason on the action record, so the audit trail says who asked.
  const a = await moderation.create({
    type: 'delete',
    target: 'account',
    reason: 'request',
    message: `${user.username} asked for their account to be deleted from their account settings (request ${r.id}). Approved by ${req.user.username}.`,
    notes: `Account data request ${r.id}, filed ${new Date(r.createdAt).toLocaleString()}.${body.note ? ` Approver note: ${String(body.note).slice(0, 200)}` : ''}`,
    appealable: false,
    by: { id: req.user.id, username: req.user.username, role: req.user.role, roleLabel: rbac.role(req.user.role).label },
    customer: customerSnapshot(user),
    server: null,
  });
  await enforceAccountAction(a, user, req.user.username, { email: true });
  accountRequests.resolve(r.id, 'fulfilled', req.user);
  moderation.note(a, 'Tree Host', `Customer told by ${[a.notified.inbox && 'inbox', a.notified.email && 'email'].filter(Boolean).join(' and ') || 'nothing'}`);
  await moderation.save();
  audit(req, `deleted ${user.username}'s account (${a.id}: they asked for it, request ${r.id})`);
  return accountRequests.view(accountRequests.get(r.id));
}, { perm: 'users.manage' });

// ---------- the creator wall (on /creators) ----------
// Every creator is shown unless they turn it off in Account: anyone with a creator role (YouTuber, Streamer, TikToker,
// Creator), and anyone else with an active creator code of their own (e.g. staff who also make videos, like the owner).
// With their Minecraft head, a short bio, a link to their channel and their creator code. The same accounts get the
// creator profile pop-up and their profile on their stream card.
const ownsCreatorCode = (u) => { const c = creators.ownedBy(u.id); return !!c && c.status === 'active'; };
const onCreatorWall = (u) => !u.restriction && !u.disabled && (CREATOR_ROLES.includes(u.role) || ownsCreatorCode(u));
// Channel links only to the platforms creators post on, so the wall can't be used to link anywhere else.
const CHANNEL_HOSTS = /^(?:www\.|m\.)?(?:youtube\.com|youtu\.be|twitch\.tv|kick\.com|tiktok\.com|instagram\.com|x\.com|twitter\.com|facebook\.com)$/i;
function channelUrl(v) {
  try {
    const url = new URL(String(v || '').trim());
    return url.protocol === 'https:' && CHANNEL_HOSTS.test(url.hostname) && !url.username && !url.password ? url.href.slice(0, 200) : '';
  } catch {
    return '';
  }
}
/** A creator record's handle and platform as a channel link ("@Misfit" on YouTube → youtube.com/@Misfit), or ''. */
function channelFromHandle(handle, platform) {
  const h = String(handle || '').trim();
  if (/^https:\/\//i.test(h)) return channelUrl(h);
  const name = h.replace(/^@/, '');
  if (!/^[A-Za-z0-9._-]{2,40}$/.test(name)) return '';
  const base = { youtube: `https://www.youtube.com/@${name}`, twitch: `https://www.twitch.tv/${name}`, kick: `https://kick.com/${name}`, tiktok: `https://www.tiktok.com/@${name}`, instagram: `https://www.instagram.com/${name}`, x: `https://x.com/${name}`, facebook: `https://www.facebook.com/${name}` };
  const p = String(platform || '').trim().toLowerCase();
  return base[p === 'x' || p === 'twitter' ? 'x' : (p.match(/youtube|twitch|kick|tiktok|instagram|facebook/) || [])[0]] || '';
}
const creatorVideo = require('./creator-video');
const creatorHooks = require('./creator-hooks');

/**
 * Posts to a creator's own Discord webhook, if they set one up. Fire and forget: a creator's Discord
 * being down must never affect a sign-up or a commission.
 *
 * A webhook Discord says is gone is removed rather than retried forever - otherwise every sign-up
 * for the rest of time makes a request that can only fail.
 */
/**
 * A new account came in through a creator's link: tell that creator's Discord, if they set one up.
 * Called from both ways an account is made (password sign-up and the sign-in provider), because a
 * referral that only counts on one of them is a bug the creator finds before we do.
 */
function announceReferral(user) {
  try {
    if (!user || !user.creatorCode) return;
    const c = creators.byCode(user.creatorCode);
    if (!c || c.status !== 'active') return;
    tellCreatorDiscord(c, creatorHooks.signupMessage({
      username: user.username,
      code: c.code,
      total: creators.hooks.signupsFor ? creators.hooks.signupsFor(c.code) : 0,
    }));
  } catch {}
}

function tellCreatorDiscord(creator, payload) {
  try {
    if (!creator || !creator.ownerId) return;
    const owner = auth.userById(creator.ownerId);
    const hook = owner && owner.creatorProfile && owner.creatorProfile.webhook;
    if (!hook || !hook.url) return;
    creatorHooks.send(hook.url, payload).then(async (r) => {
      if (r.ok) return;
      if (r.gone) {
        delete owner.creatorProfile.webhook;
        await auth.save().catch(() => {});
        activity.log('creators', 'Tree Host', `removed the Discord webhook of creator ${creator.code}: Discord says it no longer exists`);
      }
    }).catch(() => {});
  } catch {}
}

function creatorProfileOf(u) {
  const own = creators.ownedBy(u.id);
  const cp = u.creatorProfile || {};
  return {
    show: cp.show !== false,
    name: cp.name || (own && own.name) || '',
    bio: cp.bio || '',
    channel: cp.channel || (own ? channelFromHandle(own.handle, own.platform) : ''),
    // The one video they want people to watch, played on their page (src/creator-video.js).
    video: cp.video && cp.video.url ? { url: cp.video.url, title: cp.video.title || '', platform: cp.video.platform || '', kind: cp.video.kind || 'video', at: cp.video.at || null } : null,
    // Where a sign-up through their link is announced. Never sent to the browser in full: the URL is
    // a bearer token for posting into someone's Discord server, so only whether one is set.
    webhook: !!(cp.webhook && cp.webhook.url),
    webhookChannel: (cp.webhook && cp.webhook.channel) || '',
  };
}
// ---------- creators live right now (src/live-status.js): YouTube, Twitch and Kick, read from their public channel ----------
const LIVE_CHECK = env('LIVE_CHECK', '1') === '1';
const liveStatus = require('./live-status').create({ log: (m) => console.warn(m) });
/** { live, platform, watch, title } for a channel (from what's known; refreshed in the background), or null. */
const liveOf = (channel) => (TEAM && LIVE_CHECK && channel ? liveStatus.get(channel) : null);
const liveTag = (l) => (l && l.live ? { platform: l.platform, watch: l.watch, title: l.title } : null);
route('GET', '/api/creator-wall', () => {
  if (!TEAM) return { creators: [] };
  return {
    creators: auth.users
      .filter((u) => onCreatorWall(u) && !(u.creatorProfile && u.creatorProfile.show === false))
      .map((u) => {
        const p = creatorProfileOf(u);
        const own = creators.ownedBy(u.id);
        return {
          name: p.name || u.username, role: CREATOR_ROLES.includes(u.role) ? rbac.role(u.role).label : 'Creator', roleId: CREATOR_ROLES.includes(u.role) ? u.role : 'creator', bio: p.bio, channel: p.channel,
          mcName: u.mcName || '', code: own && own.status === 'active' ? own.code : null, since: u.createdAt || null,
          // Their own page, for creators who have one (adults with an active code: see seoCreators).
          profile: own && own.status === 'active' && ageInfo(u).group === 'adult' ? `/creators/${own.code.toLowerCase()}` : null,
          live: liveTag(liveOf(p.channel)), // live right now on YouTube, Twitch or Kick
        };
      })
      .sort((a, b) => (a.since || 0) - (b.since || 0)),
  };
}, { public: true });
// ---------- creators and the team in search engines and AI assistants (src/creator-seo.js) ----------
const creatorSeo = require('./creator-seo');
/** Creators who get their own page (/creators/<code>) and appear in structured data, sitemap.xml and llms.txt: on the
 * wall, showing, with an active code, and adults only (a creator under 18 stays on the wall but is never indexed). */
function seoCreators() {
  if (!TEAM) return [];
  return auth.users
    .filter((u) => onCreatorWall(u) && !(u.creatorProfile && u.creatorProfile.show === false) && ageInfo(u).group === 'adult')
    .map((u) => {
      const own = creators.ownedBy(u.id);
      if (!own || own.status !== 'active') return null;
      const p = creatorProfileOf(u);
      const vp = own.viewerCode ? creators.lookup(own.code).viewerCode : null;
      return {
        name: String(p.name || u.username).slice(0, 40), code: own.code, path: `/creators/${own.code.toLowerCase()}`,
        // Staff or customers who also have a creator code show as "Creator", not as their account role.
        role: CREATOR_ROLES.includes(u.role) ? rbac.role(u.role).label : 'Creator', roleId: CREATOR_ROLES.includes(u.role) ? u.role : 'creator', bio: p.bio, channel: p.channel,
        mcName: u.mcName && /^[A-Za-z0-9_]{3,16}$/.test(u.mcName) ? u.mcName : '', since: u.createdAt || null,
        discount: vp && vp.active && vp.percentOff ? { code: vp.code, percentOff: vp.percentOff } : null,
        live: liveOf(p.channel),
        video: p.video, // the one video they chose, played on their page
      };
    })
    .filter(Boolean)
    .sort((a, b) => (a.since || 0) - (b.since || 0));
}
// Whether a creator is live now, for their page to update itself (it asks every minute while open).
route('GET', '/api/creators/live/:code', async (req, res, p) => {
  const c = seoCreators().find((x) => x.code.toLowerCase() === String(p.code || '').toLowerCase());
  if (!c) throw httpError(404, 'Not found');
  const l = LIVE_CHECK && c.channel ? await liveStatus.check(c.channel) : null;
  res.setHeader('Cache-Control', 'no-store');
  return l && l.live ? { live: true, platform: l.platform, watch: l.watch, title: l.title } : { live: false };
}, { public: true });
/** A creator's own page, for their account settings: { path } when they have one, or { reason } when they don't
 * ('code': no active code yet, 'hidden': hidden from the wall, 'age': no birthday saved (addBirthday: they can add it),
 * 'minor': under 18). */
function creatorPageOf(u) {
  const own = creators.ownedBy(u.id);
  if (!own || own.status !== 'active') return { path: null, reason: 'code' };
  if (u.creatorProfile && u.creatorProfile.show === false) return { path: null, reason: 'hidden' };
  if (ageInfo(u).group !== 'adult') return { path: null, reason: u.birthDate ? 'minor' : 'age', addBirthday: !u.birthDate };
  return { path: `/creators/${own.code.toLowerCase()}`, reason: null };
}
/** The team as search engines see it: everyone on the team page who isn't under 18. */
function seoTeam() {
  if (!TEAM) return [];
  return auth.users
    .filter((u) => onTeamPage(u) && !(u.teamProfile && u.teamProfile.show === false) && ageInfo(u).group !== 'minor')
    .map((u) => {
      const r = rbac.role(u.role);
      const tp = u.teamProfile || {};
      return { username: u.username, role: r.label, level: r.level, title: tp.title || '', bio: tp.bio || '', mcName: u.mcName && /^[A-Za-z0-9_]{3,16}$/.test(u.mcName) ? u.mcName : '', since: u.createdAt || null };
    })
    .sort((a, b) => b.level - a.level || (a.since || 0) - (b.since || 0));
}

// ---------- creator link previews ----------
// When a creator's link (treehost.online/CODE) is pasted into Discord, X, WhatsApp, Telegram, Slack..., the app's
// preview bot gets a card that says whose link it is ("Join Tree Host with Misfit Archives"), with their role,
// channel and viewer discount. People who click the link are redirected as before.
const LINK_PREVIEW_BOT = /discordbot|twitterbot|facebookexternalhit|facebot|whatsapp|telegrambot|slackbot|slack-imgproxy|linkedinbot|skypeuripreview|redditbot|embedly|iframely|pinterest|vkshare|mastodon|bluesky|snapchat|steam|zoom/i;
const CREATOR_EMBED_COLOR = { youtuber: '#ff0033', streamer: '#9146ff', tiktoker: '#25f4ee', creator: '#46c37b' };
const escAttr = (v) => String(v ?? '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
function creatorCardData(code) {
  const c = creators.byCode(code);
  if (!TEAM || !c || c.status !== 'active') return null;
  const owner = c.ownerId ? auth.users.find((u) => u.id === c.ownerId && onCreatorWall(u)) : null;
  const p = owner ? creatorProfileOf(owner) : { name: c.name, channel: channelFromHandle(c.handle, c.platform) };
  const name = String(p.name || c.name || c.code).slice(0, 40);
  const role = owner ? rbac.role(owner.role).label : 'Creator';
  const vp = c.viewerCode ? creators.lookup(c.code).viewerCode : null;
  const base = SEO_BASE || PUBLIC_URL || 'https://treehost.online';
  const title = `Join Tree Host with ${name}`;
  const description = [
    `${name}${role ? ` (${role} on Tree Host)` : ''} invited you to Tree Host: Minecraft servers that sleep when nobody's playing.`,
    'Every type and version, one-click plugins, automatic backups.',
    vp && vp.active && vp.percentOff ? `Code ${vp.code} gets you ${vp.percentOff}% off your first payment.` : '',
    prelaunchPromise() ? 'Launching soon: sign up through their link to be ready.' : '',
  ].filter(Boolean).join(' ');
  const card = {
    name, role, color: CREATOR_CARD_COLOR[owner && owner.role] || '#7beaa6',
    link: `${base.replace(/^https?:\/\//, '')}/${c.code}`,
    deal: vp && vp.active && vp.percentOff ? `${vp.percentOff}% off your first payment with code ${vp.code}` : prelaunchPromise() ? 'Launching soon: sign up now to be ready' : '',
    ...channelLabel(p.channel || ''),
    channelUrl: p.channel || '',
    mcName: owner && owner.mcName && /^[A-Za-z0-9_]{3,16}$/.test(owner.mcName) ? owner.mcName : '',
  };
  const version = crypto.createHash('sha256').update(JSON.stringify(card)).digest('hex').slice(0, 12);
  return { code: c.code, name, role, channel: p.channel || '', title, description, base, color: CREATOR_EMBED_COLOR[owner && owner.role] || '#3fb950', card, version };
}
/** "@MisfitArchives" and "YouTube" from a channel link, for the card. */
function channelLabel(url) {
  try {
    const u = new URL(url);
    const host = u.hostname.replace(/^(www\.|m\.)/, '');
    const platform = { 'youtube.com': 'YouTube', 'youtu.be': 'YouTube', 'twitch.tv': 'Twitch', 'kick.com': 'Kick', 'tiktok.com': 'TikTok', 'instagram.com': 'Instagram', 'x.com': 'X', 'twitter.com': 'X', 'facebook.com': 'Facebook' }[host] || '';
    const seg = u.pathname.split('/').filter(Boolean);
    const last = seg[0] === 'c' || seg[0] === 'user' || seg[0] === 'channel' ? seg[1] : seg[0];
    const handle = last && !/^UC[\w-]{20,}$/.test(last) ? (last.startsWith('@') ? last : '@' + last) : '';
    return { handle: decodeURIComponent(handle || '').slice(0, 40), platform };
  } catch {
    return { handle: '', platform: '' };
  }
}
// The creator's channel picture and audience, read from their public channel page (YouTube and Twitch: the others
// have no picture this server can read). YouTube's image server is asked for a PNG; kept a day.
const channelCache = new Map();
async function channelInfo(url) {
  const plat = channelLabel(url).platform;
  if (!url || !['YouTube', 'Twitch'].includes(plat)) return {};
  const hit = channelCache.get(url);
  if (hit && Date.now() - hit.at < (hit.info.avatar ? 86400000 : 3600000)) return hit.info;
  const info = {};
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(5000), headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36', 'Accept-Language': 'en-US,en;q=0.9', Cookie: 'CONSENT=YES+1; SOCS=CAI' } });
    const html = r.ok ? (await r.text()).slice(0, 3000000) : '';
    let pic = (html.match(/<meta property="og:image" content="([^"]+)"/) || [])[1] || '';
    if (plat === 'YouTube') {
      if (/^https:\/\/yt3\.(googleusercontent|ggpht)\.com\//.test(pic)) pic = pic.replace(/=s\d+[^/]*$/, '') + '=s400-c-rp';
      else pic = '';
      // The channel's own count is in the page header ("metadataParts"); the page also lists channels it features.
      const subs = (html.match(/"metadataParts":\[\{"text":\{"content":"([\d.,]+[KMB]?) subscribers?"/) || [])[1];
      if (subs) info.stat = `${subs} subscribers`;
    } else if (!/^https:\/\/static-cdn\.jtvnw\.net\/.+\.png$/i.test(pic)) pic = '';
    if (pic) {
      const ir = await fetch(pic, { signal: AbortSignal.timeout(5000) });
      if (ir.ok) info.avatar = creatorCard.decodeImage(Buffer.from(await ir.arrayBuffer()));
    }
  } catch {}
  channelCache.set(url, { info, at: Date.now() });
  return info;
}
// The card image: drawn on first request, then kept (a few dozen creators at most; a changed name or role is a new version).
const creatorCard = require('./creator-card');
const CREATOR_CARD_COLOR = { youtuber: '#ff4e5b', streamer: '#b38bff', tiktoker: '#25f4ee', creator: '#7beaa6' };
const cardCache = new Map();
// A player's current skin, as Mojang's texture id. mc-heads keeps its own copy of a name's skin for a long time (a
// changed skin can show as the old one, or as Steve), so heads are asked for by this id: it changes with the skin.
const skinCache = new Map();
async function skinHash(name) {
  // A gamertag has no Mojang profile to look up. Geyser keeps the Bedrock skin instead, under the
  // Xbox id, so that is a different chain entirely - and when it has nothing, the honest answer is
  // null (a default head) rather than a Java lookup that would return somebody else's skin.
  if (mcName.isGamertag(name) && !mcName.isJavaName(name)) return bedrockSkinHash(name);
  if (!mcName.isJavaName(name)) return null;
  const key = name.toLowerCase();
  const hit = skinCache.get(key);
  if (hit && Date.now() - hit.at < (hit.hash ? 600000 : 120000)) return hit.hash;
  let hash = null;
  try {
    const opt = { signal: AbortSignal.timeout(5000) };
    const prof = await (await fetch(`https://api.mojang.com/users/profiles/minecraft/${encodeURIComponent(name)}`, opt)).json();
    if (prof && /^[0-9a-f]{32}$/.test(prof.id || '')) {
      const sess = await (await fetch(`https://sessionserver.mojang.com/session/minecraft/profile/${prof.id}`, opt)).json();
      const tex = JSON.parse(Buffer.from(((sess.properties || []).find((x) => x.name === 'textures') || {}).value || '', 'base64').toString('utf8') || '{}');
      hash = ((tex.textures && tex.textures.SKIN && tex.textures.SKIN.url) || '').match(/\/texture\/([0-9a-f]{40,80})$/)?.[1] || null;
    }
  } catch {}
  if (skinCache.size > 2000) skinCache.clear();
  skinCache.set(key, { hash, at: Date.now() });
  return hash;
}
/** Gamertag -> Xbox id -> Geyser's copy of the Bedrock skin. Null whenever any step has nothing. */
async function bedrockSkinHash(name) {
  const key = `bedrock:${String(name).toLowerCase()}`;
  const hit = skinCache.get(key);
  if (hit && Date.now() - hit.at < (hit.hash ? 600000 : 120000)) return hit.hash;
  let hash = null;
  try {
    const opt = { signal: AbortSignal.timeout(5000) };
    const x = await (await fetch(`https://api.geysermc.org/v2/xbox/xuid/${encodeURIComponent(String(name).trim())}`, opt)).json();
    if (x && x.xuid) {
      const skin = await (await fetch(`https://api.geysermc.org/v2/skin/${encodeURIComponent(x.xuid)}`, opt)).json();
      if (skin && /^[0-9a-f]{40,80}$/.test(skin.texture_id || '')) hash = skin.texture_id;
    }
  } catch {}
  if (skinCache.size > 2000) skinCache.clear();
  skinCache.set(key, { hash, at: Date.now() });
  return hash;
}

/**
 * Does this Minecraft name belong to a real Java account, and what is its proper casing?
 *
 * Returns { ok: true, name } or { ok: false, reason }. `reason` is 'unknown' when Mojang says there
 * is no such account, and 'unreachable' when we could not ask - the two must not be confused:
 * refusing somebody's real name because Mojang was down for a minute is worse than accepting a
 * typo, and a typo is caught again next time they open the page.
 *
 * Why this exists: a name nobody owns is not an error anywhere. mc-heads answers every unknown name
 * with the same default Steve, so a mistyped name - or a Bedrock gamertag, which has no Java
 * account at all - quietly shows a head that is not yours and nothing says why.
 */
const mcNameCache = new Map();

/** Mojang: is this a real Java account, and what is its proper casing? */
async function javaProfile(name) {
  try {
    const r = await fetch(`https://api.mojang.com/users/profiles/minecraft/${encodeURIComponent(name)}`, { signal: AbortSignal.timeout(5000) });
    if (r.status === 404 || r.status === 204) return { ok: false, reason: 'unknown' };
    if (!r.ok) return { ok: false, reason: 'unreachable' };
    const prof = await r.json().catch(() => null);
    return prof && /^[0-9a-f]{32}$/.test(prof.id || '')
      ? { ok: true, edition: 'java', name: String(prof.name || name).slice(0, 16) }
      : { ok: false, reason: 'unknown' };
  } catch {
    return { ok: false, reason: 'unreachable' };
  }
}

/**
 * Geyser: is this a real Xbox gamertag?
 *
 * Geyser's lookup answers from a cache of gamertags it has seen, so a miss is NOT proof that the
 * gamertag is fake - it usually just means nobody with that name has used a Geyser server lately.
 * That is why a miss comes back as 'unverified' and never as 'unknown': refusing somebody's real
 * gamertag because a third-party cache has not heard of them would lock them out of the site over
 * nothing. Only a hit is treated as proof.
 */
async function bedrockProfile(name) {
  try {
    const r = await fetch(`https://api.geysermc.org/v2/xbox/xuid/${encodeURIComponent(name)}`, { signal: AbortSignal.timeout(5000) });
    if (r.ok) {
      const prof = await r.json().catch(() => null);
      if (prof && prof.xuid) return { ok: true, edition: 'bedrock', name: String(name).trim(), xuid: String(prof.xuid) };
    }
    return { ok: true, edition: 'bedrock', name: String(name).trim(), unverified: true };
  } catch {
    return { ok: true, edition: 'bedrock', name: String(name).trim(), unverified: true };
  }
}

/**
 * Does this Minecraft name belong to a real account, and what is its proper form?
 *
 * Returns { ok: true, edition, name, ... } or { ok: false, reason }. `reason` is 'unknown' when
 * Mojang says there is no such account, and 'unreachable' when we could not ask - the two must not
 * be confused: refusing somebody's real name because Mojang was down for a minute is worse than
 * accepting a typo, and a typo is caught again next time they open the page.
 *
 * Why this exists: a name nobody owns is not an error anywhere. mc-heads answers every unknown name
 * with the same default Steve, so a mistyped name quietly shows a head that is not yours and
 * nothing says why.
 *
 * A name with a space in it can only be a Bedrock gamertag, so it never goes to Mojang. A name that
 * could be either is tried as Java first and only falls back to Bedrock when Mojang says no, since
 * a Java account is the stricter, checkable claim.
 */
async function mcProfile(name) {
  const n = String(name || '').trim();
  if (!mcName.isMcName(n)) return { ok: false, reason: 'unknown' };
  const key = n.toLowerCase();
  const hit = mcNameCache.get(key);
  if (hit && Date.now() - hit.at < 600000) return hit.res;

  let res;
  if (!mcName.isJavaName(n)) {
    res = await bedrockProfile(n);
  } else {
    res = await javaProfile(n);
    // Could be either, and Mojang does not have it: a gamertag without spaces looks exactly like a
    // Java name, so this is the only way such a player gets in at all.
    if (!res.ok && res.reason === 'unknown') res = await bedrockProfile(n);
  }
  if (res.ok && res.edition === 'bedrock') res.serverName = mcName.floodgateName(res.name);

  if (mcNameCache.size > 2000) mcNameCache.clear();
  // Only a settled answer is worth keeping; "we could not ask" should be asked again, and so should
  // a gamertag we could not confirm - it may well be in Geyser's cache by tomorrow.
  if (res.reason !== 'unreachable' && !res.unverified) mcNameCache.set(key, { res, at: Date.now() });
  return res;
}

/** Used by the account form to say, as somebody types, whether the name is real. */
route('GET', '/api/mc/check/:name', async (req, res, p) => mcProfile(p.name));

// Every Minecraft head on the site loads through here: /api/mc/avatar/Name/96 → mc-heads by the current skin.
route('GET', '/api/mc/:kind/:name/:size', async (req, res, p) => {
  if (!['avatar', 'head', 'body'].includes(p.kind) || !mcName.isMcName(p.name)) throw httpError(404, 'Not found');
  const size = Math.min(512, Math.max(8, parseInt(p.size, 10) || 64));
  const hash = await skinHash(p.name);
  // No hash for a gamertag means Geyser had no skin for them. Falling back to the name would send
  // mc-heads a gamertag it cannot resolve and get back a default Steve dressed up as a real answer;
  // "MHF_Steve" at least says plainly that this is the default skin.
  const who = hash || (mcName.isJavaName(p.name) ? encodeURIComponent(p.name) : 'MHF_Steve');
  res.writeHead(302, { Location: `https://mc-heads.net/${p.kind}/${who}/${size}`, 'Cache-Control': 'public, max-age=600' });
  res.end();
  return HANDLED;
}, { public: true });

// ---------- in-game player reports ----------
// A player runs /report on a customer's server, the plugin posts here with that server's report
// token, and the report shows up in the Staff Console (#reports) and in the owner's Discord. No customer login
// is involved, so the token is the whole of the authentication: it is per server, it is only ever
// written into that server's own plugins/TreeHostStaff/staff.txt, and a server without one is simply
// unable to file reports.
route('POST', '/api/game-reports', async (req) => {
  const body = await readJson(req, 16 * 1024);
  const inst = gameReports.instanceForToken(body.token || req.headers['x-report-token'], manager.instances.values());
  // Same answer whether the token is wrong or missing: a probe learns nothing either way.
  if (!inst) throw httpError(401, 'That report token is not valid for any server.');
  const r = gameReports.create({
    inst,
    reporter: body.reporter,
    reporterUuid: body.reporterUuid,
    accused: body.accused,
    accusedUuid: body.accusedUuid,
    reason: body.reason,
    note: body.note,
    world: body.world,
    serverName: inst.cfg.name,
    serverAddress: (inst.toJSON ? inst.toJSON().publicAddress : '') || inst.cfg.publicAddress || inst.cfg.autoAddress || '',
    context: body.context,
  });
  // Neither of these may hold up the player's "report sent" message. The link goes to THIS
  // report in the Staff Console, so whoever clicks lands on the card that was just filed.
  if (PUBLIC_URL) {
    gameReports.notify(inst, r, {
      panelUrl: `${PUBLIC_URL}/admin#reports/${encodeURIComponent(r.id)}`,
      imageUrl: `${PUBLIC_URL}/api/mc/body/${encodeURIComponent(r.accused)}/128`,
      staffUrl: activity.staffWebhook(),
    });
  }
  inst.logActivity('moderation', r.reporter, `reported ${r.accused} (${(REPORT_REASONS[r.reason] || {}).label || r.reason}) - ${r.number}`);
  return { ok: true, number: r.number, openOnThem: gameReports.countAgainst(r.serverId, r.accused) };
}, { public: true });

// The accused player's answer, filed with /reportreply in game. Same trust model as the report
// itself: the server's token plus a player name that has to match the name on the report.
route('POST', '/api/game-reports/respond', async (req) => {
  const body = await readJson(req, 8 * 1024);
  const inst = gameReports.instanceForToken(body.token || req.headers['x-report-token'], manager.instances.values());
  if (!inst) throw httpError(401, 'That report token is not valid for any server.');
  const r = gameReports.respond({
    inst,
    number: body.number,
    player: body.player,
    contact: body.contact,
    message: body.message,
  });
  inst.logActivity('moderation', r.accused, `responded to ${r.number}`);
  return { ok: true, number: r.number };
}, { public: true });

/** The page: every report on the servers this person can see. */
route('GET', '/api/game-reports', (req, res, p, q) => {
  const mine = [...manager.instances.values()].filter((i) => canView(req.user, i));
  if (!mine.length) return { reports: [], servers: [], reasons: REPORT_REASONS, statuses: REPORT_STATUS };
  return {
    reports: gameReports.search({
      serverIds: mine.map((i) => i.cfg.id),
      status: q && REPORT_STATUS[q.status] ? q.status : null,
      accused: (q && q.player) || null,
    }),
    servers: mine.map((i) => ({ id: i.cfg.id, name: i.cfg.name })),
    reasons: REPORT_REASONS,
    statuses: REPORT_STATUS,
  };
});

/** Claim one, resolve it, or dismiss it. Anyone who can operate the server it came from. */
route('POST', '/api/game-reports/:id/status', async (req, res, p) => {
  const r = gameReports.get(p.id);
  if (!r) throw httpError(404, 'No report with that id.');
  const inst = manager.instances.get(r.serverId);
  if (!inst || !canView(req.user, inst)) throw httpError(404, 'No report with that id.');
  const body = await readJson(req, 8 * 1024);
  gameReports.setStatus(r, body.status, who(req), body.note);
  return { ok: true, report: r };
});

/**
 * The evidence behind one report - what staff look at instead of taking the reporter's word:
 * the accused's history on that server (first/last seen, sessions, playtime, ban/whitelist/op
 * status), their recent chat as the server's own console logged it, every console line naming
 * them, every other report involving them (as accused or reporter), and any Tree Host
 * moderation action on the matching account. Staff only: it includes staff-only moderation data.
 */
route('GET', '/api/game-reports/:id/evidence', async (req, res, p) => {
  const r = gameReports.get(p.id);
  if (!r) throw httpError(404, 'No report with that id.');
  const inst = manager.instances.get(r.serverId);
  if (!inst || !canView(req.user, inst)) throw httpError(404, 'No report with that id.');
  const who = r.accused.toLowerCase();
  const out = { history: r.history || [], player: null, chat: [], console: [], reports: [], actions: [] };

  const sum = await players.summary(inst).catch(() => null);
  if (sum) {
    const known = (sum.known || []).find((x) => x.name.toLowerCase() === who) || null;
    const online = (sum.online || []).find((x) => x.name.toLowerCase() === who);
    out.player = {
      online: !!online || !!(known && known.online),
      first: known ? known.first : null,
      last: known ? known.last : null,
      sessions: known ? known.sessions : 0,
      playMs: known ? known.playMs : 0,
      banned: (sum.bans || []).some((b) => String(b.name).toLowerCase() === who),
      whitelisted: (sum.whitelist || []).some((n) => String(n).toLowerCase() === who),
      op: (sum.ops || []).some((n) => String(n).toLowerCase() === who),
      serverRunning: sum.running,
    };
    out.chat = (sum.chat || []).filter((c) => c.name.toLowerCase() === who).slice(-60).reverse();
  }

  // Console lines naming them - joins, leaves, deaths, kicks: what the server itself recorded.
  const nameRe = new RegExp(`(^|[^A-Za-z0-9_])${r.accused.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^A-Za-z0-9_]|$)`, 'i');
  out.console = inst.logs
    .filter((l) => nameRe.test(require('./util').stripAnsi(l.t)))
    .slice(-80)
    .map((l) => ({ at: l.at, line: require('./util').stripAnsi(l.t).slice(0, 300) }));

  out.reports = gameReports.involving(r.accused);
  out.actions = [...moderation.actions.values()]
    .filter((a) => {
      const c = a.customer || {};
      return String(c.username || '').toLowerCase() === who || String(c.mcName || '').toLowerCase() === who;
    })
    .sort((a, b) => b.createdAt - a.createdAt)
    .slice(0, 20)
    .map((a) => moderation.summary(a));
  return out;
}, { perm: 'moderation.view' });

const headCache = new Map();
async function minecraftHead(name) {
  if (!name) return null;
  const hash = await skinHash(name);
  const key = hash || name.toLowerCase(); // a new skin is a new key
  const hit = headCache.get(key);
  if (hit && Date.now() - hit.at < (hit.img ? 86400000 : 600000)) return hit.img;
  let img = null;
  try {
    const r = await fetch(`https://mc-heads.net/head/${hash || encodeURIComponent(name)}/300`, { signal: AbortSignal.timeout(6000) });
    if (r.ok) img = creatorCard.decodeImage(Buffer.from(await r.arrayBuffer()));
  } catch {}
  if (!img) img = await faceFromMojang(name); // mc-heads down or slow: the face straight from the skin
  if (headCache.size > 500) headCache.clear();
  headCache.set(key, { img, at: Date.now() });
  return img;
}
/** The 8 x 8 face (with the hat layer) cut from the player's skin on Mojang's servers, or null. */
async function faceFromMojang(name) {
  try {
    const opt = { signal: AbortSignal.timeout(5000) };
    const prof = await (await fetch(`https://api.mojang.com/users/profiles/minecraft/${encodeURIComponent(name)}`, opt)).json();
    if (!prof || !/^[0-9a-f]{32}$/.test(prof.id || '')) return null;
    const sess = await (await fetch(`https://sessionserver.mojang.com/session/minecraft/profile/${prof.id}`, opt)).json();
    const tex = JSON.parse(Buffer.from(((sess.properties || []).find((x) => x.name === 'textures') || {}).value || '', 'base64').toString('utf8') || '{}');
    const url = tex.textures && tex.textures.SKIN && tex.textures.SKIN.url;
    if (!/^https?:\/\/textures\.minecraft\.net\/texture\/[0-9a-f]+$/.test(url || '')) return null;
    const skin = creatorCard.decodeImage(Buffer.from(await (await fetch(url.replace(/^http:/, 'https:'), opt)).arrayBuffer()));
    if (!skin || skin.width < 64) return null;
    const face = { width: 8, height: 8, data: Buffer.alloc(8 * 8 * 4) };
    for (let y = 0; y < 8; y++) {
      for (let x = 0; x < 8; x++) {
        const o = (y * 8 + x) * 4, f = ((8 + y) * skin.width + 8 + x) * 4, h = ((8 + y) * skin.width + 40 + x) * 4;
        const ha = skin.data[h + 3] / 255;
        for (let k = 0; k < 3; k++) face.data[o + k] = Math.round(skin.data[f + k] * (1 - ha) + skin.data[h + k] * ha);
        face.data[o + 3] = 255;
      }
    }
    return face;
  } catch {
    return null;
  }
}
route('GET', '/api/creator-card/:file', async (req, res, p) => {
  const d = creatorCardData(String(p.file).replace(/\.png$/i, ''));
  if (!d) throw httpError(404, 'Not found');
  const key = `${d.version}:${(await skinHash(d.card.mcName)) || ''}`; // a changed skin draws a new card
  const hit = cardCache.get(key);
  let buf = hit && Date.now() - hit.at < 86400000 ? hit.buf : null; // a day: a new channel picture shows up by then
  if (!buf) {
    const [head, ch] = await Promise.all([minecraftHead(d.card.mcName), channelInfo(d.card.channelUrl)]);
    buf = creatorCard.render({ ...d.card, head, avatar: ch.avatar || null, stat: ch.stat || '' });
    cardCache.delete(key);
    if (cardCache.size >= 60) cardCache.delete(cardCache.keys().next().value);
    cardCache.set(key, { buf, at: Date.now() });
  }
  res.writeHead(200, { 'Content-Type': 'image/png', 'Content-Length': buf.length, 'Cache-Control': 'public, max-age=3600' });
  res.end(buf);
  return HANDLED;
}, { public: true });
function creatorLinkCard(code) {
  const d = creatorCardData(code);
  if (!d) return null;
  const url = `${d.base}/${d.code}`;
  const image = `${d.base}/api/creator-card/${d.code}.png?v=${d.version}`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<title>${escAttr(d.title)}</title>
<meta name="description" content="${escAttr(d.description)}">
<meta name="theme-color" content="${d.color}">
<meta property="og:site_name" content="Tree Host · Creator link">
<meta property="og:type" content="website">
<meta property="og:title" content="${escAttr(d.title)}">
<meta property="og:description" content="${escAttr(d.description)}">
<meta property="og:url" content="${escAttr(url)}">
<meta property="og:image" content="${escAttr(image)}">
<meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">
<meta property="og:image:alt" content="${escAttr(`${d.name} × Tree Host: Official Tree Host Creator`)}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${escAttr(d.title)}">
<meta name="twitter:description" content="${escAttr(d.description)}">
<meta name="twitter:image" content="${escAttr(image)}">
<link rel="alternate" type="application/json+oembed" href="${escAttr(`${d.base}/api/oembed/creator?code=${encodeURIComponent(d.code)}`)}" title="${escAttr(d.title)}">
<meta http-equiv="refresh" content="0; url=/?ref=${encodeURIComponent(d.code)}">
</head><body><p><a href="/?ref=${encodeURIComponent(d.code)}">${escAttr(d.title)}</a></p></body></html>`;
}
// Discord reads the author line (name, role, channel link) from oEmbed.
route('GET', '/api/oembed/creator', (req, res, p, q) => {
  const d = creatorCardData(q.get('code'));
  if (!d) throw httpError(404, 'Not found');
  return {
    version: '1.0', type: 'link', title: d.title,
    provider_name: 'Tree Host', provider_url: `${d.base}/`,
    author_name: `${d.name} · ${d.role}`, ...(d.channel ? { author_url: d.channel } : {}),
  };
}, { public: true });

route('PUT', '/api/account/creator-profile', async (req) => {
  if (!onCreatorWall(req.user)) throw httpError(403, 'Only Tree Host creators are on the creator wall.');
  const body = await readJson(req);
  const clean = (v, n) => String(v || '').replace(/[\u0000-\u001f<>]/g, ' ').trim().slice(0, n);
  const channel = clean(body.channel, 200);
  if (channel && !channelUrl(channel)) throw httpError(400, 'Use the https:// link to your YouTube, Twitch, Kick, TikTok, Instagram, X or Facebook page.');
  const was = req.user.creatorProfile || {};
  // The featured video: a link they pasted, checked and turned into an id we build the player from.
  const v = creatorVideo.checkVideo(body.videoUrl);
  if (!v.ok) throw httpError(400, v.message);
  const video = v.video ? { ...v.video, title: clean(body.videoTitle, 100), at: (was.video && was.video.url === v.video.url && was.video.at) || Date.now() } : null;
  req.user.creatorProfile = {
    show: body.show !== false,
    name: clean(body.name, 40),
    bio: clean(body.bio, 200),
    channel: channel ? channelUrl(channel) : '',
    video,
    // The webhook URL itself is never sent back out, so an empty field means "leave it alone" and
    // only an explicit clear removes it.
    ...(was.webhook ? { webhook: was.webhook } : {}),
  };
  await auth.save();
  return creatorProfileOf(req.user);
});

// ---------- a creator's own Discord webhook: told when someone signs up through their link ----------
// The URL is a bearer token for posting into a Discord channel, so it is write-only from the
// browser's point of view: it is saved here, never read back, and only ever posted to by this server.
route('PUT', '/api/account/creator-webhook', async (req) => {
  if (!onCreatorWall(req.user)) throw httpError(403, 'Only Tree Host creators can do this.');
  const body = await readJson(req);
  const cp = req.user.creatorProfile || (req.user.creatorProfile = {});
  if (body.remove) {
    delete cp.webhook;
    await auth.save();
    audit(req, 'removed their creator Discord webhook');
    return creatorProfileOf(req.user);
  }
  const url = String(body.url || '').trim();
  const check = creatorHooks.checkWebhook(url);
  if (!check.ok) throw httpError(400, check.message);
  // Prove it works before saving it, so nobody wires it up and waits a month for a sign-up to find
  // out they pasted the wrong thing.
  const sent = await creatorHooks.send(check.url, creatorHooks.testMessage(req.user.username));
  if (!sent.ok) throw httpError(400, sent.message);
  cp.webhook = { url: check.url, channel: String(body.channel || '').replace(/[^\w #-]/g, '').slice(0, 60), at: Date.now() };
  await auth.save();
  audit(req, 'set up a creator Discord webhook');
  return creatorProfileOf(req.user);
});

/** "Send a test": proves the webhook still works without waiting for a real sign-up. */
route('POST', '/api/account/creator-webhook/test', async (req) => {
  if (!onCreatorWall(req.user)) throw httpError(403, 'Only Tree Host creators can do this.');
  const hook = req.user.creatorProfile && req.user.creatorProfile.webhook;
  if (!hook || !hook.url) throw httpError(400, 'Connect a Discord webhook first.');
  const r = await creatorHooks.send(hook.url, creatorHooks.testMessage(req.user.username));
  if (!r.ok) {
    // Discord says it is gone: take it off rather than leaving a creator pressing a button that can
    // only fail, and tell them in the same breath.
    if (r.gone) {
      delete req.user.creatorProfile.webhook;
      await auth.save();
    }
    throw httpError(400, r.message);
  }
  return { ok: true };
});

// ---------- linking a Discord account (src/discord-link.js; roles are given by discord-bot/src/rolesync.js) ----------
const DISCORD_LINK_COOKIE = 'th_discord_link';
const discordCallbackUrl = () => `${PUBLIC_URL || 'http://localhost:8080'}/api/account/discord/callback`;
// SameSite=Lax, unlike the session: it has to come back on the redirect from discord.com.
const discordLinkCookie = (req, value, maxAge) => `${DISCORD_LINK_COOKIE}=${value}; Path=/api/account/discord; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${isHttps(req) ? '; Secure' : ''}`;

route('GET', '/api/account/discord', (req) => ({
  available: discordLink.available(),
  linked: !!req.user.discordId,
  name: req.user.discordName || null,
  invite: DISCORD_INVITE || null,
}));

route('POST', '/api/account/discord/start', (req, res) => {
  if (!discordLink.available()) throw httpError(503, 'Discord linking is not set up on this site.');
  const { url, nonce, maxAge } = discordLink.start(req.user.id, discordCallbackUrl());
  sendJson(res, 200, { url }, { 'Set-Cookie': discordLinkCookie(req, nonce, maxAge) });
  return HANDLED;
});

// Public because the session cookie is SameSite=Strict and doesn't come back from discord.com: the state and the
// link cookie say who this is.
route('GET', '/api/account/discord/callback', async (req, res, p, q) => {
  const finish = (result) => {
    res.writeHead(302, { Location: `/dashboard?discord=${result}`, 'Set-Cookie': discordLinkCookie(req, '', 0), 'Cache-Control': 'no-store' });
    res.end();
    return HANDLED;
  };
  try {
    const userId = discordLink.claim(q.get('state'), getCookie(req, DISCORD_LINK_COOKIE));
    if (q.get('error') || !q.get('code')) return finish('cancelled');
    const user = auth.userById(userId);
    if (!user || user.restriction) return finish('failed');
    const { discordId, discordName } = await discordLink.identify(q.get('code'), discordCallbackUrl());
    if (auth.users.some((u) => u.discordId === discordId && u.id !== user.id)) return finish('taken');
    user.discordId = discordId;
    user.discordName = discordName;
    await auth.save();
    activity.log('account', user.username, 'linked a Discord account');
    return finish('linked');
  } catch (e) {
    console.error(`[Tree Host] Discord link failed: ${e.code || ''} ${e.message}`);
    return finish(e.code === 'expired' || e.code === 'browser' ? 'expired' : 'failed');
  }
}, { public: true });

route('DELETE', '/api/account/discord', async (req) => {
  delete req.user.discordId;
  delete req.user.discordName;
  await auth.save();
  activity.log('account', req.user.username, 'unlinked a Discord account');
  return { linked: false };
}, { restrictedOk: true });

route('GET', '/api/bot/linked', (req) => {
  const ip = clientIp(req);
  auth.checkRate([`botapi:${ip}`]);
  if (!discordLink.botSecretOk(req.headers.authorization)) {
    auth.recordFailure([`botapi:${ip}`], ip, 'botapi');
    throw httpError(401, 'Not allowed.');
  }
  return { links: discordLink.linkedRoles(auth.users, (id) => billing.forUser(id), (s) => billing.usable(s)) };
}, { public: true });

// ---------- the Tree Host staff plugin (Paper, Spigot, Purpur, Folia, CraftBukkit) ----------
// TreeHostStaff.jar goes on every customer server of these types when it's created, is checked before every start
// and every 30 seconds, and is put back if it was removed or changed. It can't be deleted, turned off or replaced
// from the dashboard. Tree Host keeps plugins/TreeHostStaff/staff.txt (who is staff) current.
// The jar is minecraft-plugin/TreeHostStaff.jar, unless staff uploaded a newer one in the Staff Console. Other
// plugins staff add there (src/managed-plugins.js) are synced right after it.

const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const managedEligible = (inst) => TEAM && (inst.isCustomer || inst.cfg.isDemo || inst.cfg.space === 'team') && ['bukkit', 'velocity', 'bungee'].includes(inst.provider.family);
const managedPlugins = new ManagedPlugins({
  manager,
  eligible: managedEligible,
  readMeta: readPluginMeta,
  log: (inst, text, p) => {
    inst.sysLog(text);
    activity.log('moderation', 'Tree Host', `put the managed plugin ${p.name} back on "${inst.cfg.name}" of ${manager.ownerName(inst.cfg.owner) || 'a customer'} (it had been removed or changed)`);
  },
}).load();
if (!managedPlugins.staffJar) console.error('  The Tree Host staff plugin (minecraft-plugin/TreeHostStaff.jar) is missing: run node minecraft-plugin/build.js');
// The version inside the jar, so a server running an older build can be told apart from one that is
// merely out of date on disk. Read once; a failure here costs the notice, not the boot.
managedPlugins.readStaffVersion().then((v) => {
  if (v) console.log(`[staff plugin] bundled version ${v}`);
}).catch(() => {});

manager.protectedPlugin = (inst) => managedPlugins.staffApplies(inst);
manager.lockedPluginFiles = (inst) => managedPlugins.lockedFiles(inst);
manager.managedPluginInfo = (inst, file) => managedPlugins.infoFor(inst, file);

function staffListText() {
  const lines = auth.users
    .filter((u) => u.mcName && /^[A-Za-z0-9_]{3,16}$/.test(u.mcName) && !u.restriction && rbac.isStaff(u))
    .map((u) => `${u.mcName}|${rbac.role(u.role).label}`)
    .sort();
  // Each staff member's choices (Account, or the in-game staff menu): operator while they're on a server (only when
  // their role may run console commands on any server anyway), a join announcement, the badge floating over their head.
  const flags = [];
  for (const u of auth.users) {
    if (!u.mcName || !/^[A-Za-z0-9_]{3,16}$/.test(u.mcName) || u.restriction || !rbac.isStaff(u)) continue;
    const prefs = staffPrefsOf(u);
    if (prefs.autoOp && prefs.canOp) flags.push(`#op=${u.mcName}`);
    if (!prefs.announce) flags.push(`#quiet=${u.mcName}`);
    if (!prefs.badge) flags.push(`#nobadge=${u.mcName}`);
    if (!prefs.glow) flags.push(`#noglow=${u.mcName}`);
    if (prefs.hideName) flags.push(`#hidename=${u.mcName}`);
    if (!prefs.tabTag) flags.push(`#notabtag=${u.mcName}`);
    if (prefs.alias) flags.push(`#alias=${u.mcName}=${String(prefs.alias).slice(0, 16)}`);
    if (u.role === 'owner' && prefs.glowScope === 'staff') flags.push(`#ownerglow=staff=${u.mcName}`);
  }
  flags.sort();
  return `# Official Tree Host staff. Managed by Tree Host: changes here are undone.\n${lines.join('\n')}\n${flags.length ? `${flags.join('\n')}\n` : ''}`;
}



function staffPrefsOf(u) {
  const p = u.staffPrefs || {};
  return { announce: p.announce !== false, badge: p.badge !== false, autoOp: p.autoOp !== false, canOp: rbac.can(u, 'servers.operate'), glow: p.glow !== false, glowScope: p.glowScope === 'staff' ? 'staff' : 'everyone', hideName: !!p.hideName, tabTag: p.tabTag !== false, alias: String(p.alias || '') };
}
function setStaffPrefs(u, changes) {
  const next = { ...(u.staffPrefs || {}) };
  for (const k of ['announce', 'badge', 'autoOp', 'glow', 'hideName', 'tabTag']) if (changes[k] !== undefined) next[k] = !!changes[k];
  if (changes.glowScope !== undefined) next.glowScope = changes.glowScope === 'staff' ? 'staff' : 'everyone';
  if (changes.alias !== undefined) next.alias = String(changes.alias || '').trim().slice(0, 16).replace(/[^\w ]/g, '');
  u.staffPrefs = next;
}

/**
 * Changes staff made in the in-game staff menu: the plugin writes "name|announce|off" lines to prefs-out.txt.
 * Only these choices (announce, badge, autoOp, glow, hideName, tabTag) can be changed this way, and "op" still needs the role's permission.
 */
async function readStaffPrefsOutbox(inst) {
  const file = path.join(inst.dir, inst.pluginDirName, 'TreeHostStaff', 'prefs-out.txt');
  const text = await fsp.readFile(file, 'utf8').catch(() => null);
  if (text == null) return;
  await fsp.rm(file, { force: true }).catch(() => {});
  let changed = false;
  for (const line of text.split(/\r?\n/)) {
    const [name, key, value] = line.trim().split('|');
    if (!name || !['announce', 'badge', 'autoOp', 'glow', 'hideName', 'tabTag'].includes(key) || !['on', 'off'].includes(value)) continue;
    const u = auth.users.find((x) => x.mcName && x.mcName.toLowerCase() === name.toLowerCase() && rbac.isStaff(x) && !x.restriction);
    if (!u) continue;
    setStaffPrefs(u, { [key]: value === 'on' });
    changed = true;
  }
  if (changed) {
    await auth.save();
    syncStaffListsSoon();
  }
}
const STAFF_PACK_HASH = (() => { try { return require('fs').readFileSync(require('path').join(__dirname, '..', 'public', 'res', 'staff-pack.sha1'), 'utf8').trim(); } catch { return ''; } })();
const staffFileFor = (inst) => {
  const base = PUBLIC_URL || 'https://treehost.online';
  const packLine = `#packurl=${base}/res/staff-pack.zip\n#packhash=${STAFF_PACK_HASH}\n`;
  // Where /report posts to, and this server's own token for doing it. The token is made on first
  // use; saving it is the caller's job (writeStaffFiles below calls manager.save()).
  const had = inst.cfg.reportToken;
  const reportLines = `#reports=${base}/api/game-reports\n#reporttoken=${gameReports.tokenFor(inst)}\n`;
  if (!had) manager.save();
  return `${packLine}${reportLines}${staffListText()}${manager.networkFor && manager.networkFor(inst) ? '#trust=proxy\n' : ''}`;
};

/** creators.txt for the staff plugin: "minecraftName|Role|perk,perk" for everyone (not staff) with creator perks. */
function creatorListText() {
  const lines = [];
  for (const u of auth.users) {
    if (!u.mcName || !/^[A-Za-z0-9_]{3,16}$/.test(u.mcName) || u.restriction || rbac.isStaff(u)) continue;
    const perks = Object.entries(CREATOR_PERKS).filter(([perm]) => rbac.can(u, perm)).map(([, perk]) => perk);
    if (perks.length) lines.push(`${u.mcName}|${rbac.role(u.role).label.replace(/[^A-Za-z0-9 ]/g, '').slice(0, 16) || 'Creator'}|${perks.join(',')}`);
  }
  const quiet = [];
  const notag = [];
  for (const u of auth.users) {
    if (!u.mcName || u.restriction || rbac.isStaff(u)) continue;
    if (rbac.can(u, 'creator.announce') && u.staffPrefs && u.staffPrefs.announce === false) quiet.push(`#quiet=${u.mcName}`);
    if (rbac.can(u, 'creator.badge') && u.staffPrefs && u.staffPrefs.badge === false) notag.push(`#notag=${u.mcName}`);
  }
  const directives = [...quiet, ...notag].sort();
  return `# Tree Host creators (YouTubers, streamers, TikTokers...) and their perks. Managed by Tree Host: changes here are undone.\n${directives.length ? `${directives.join('\n')}\n` : ''}${lines.sort().join('\n')}\n`;
}

/** founders.txt for the staff plugin: "minecraftName|tier" for everyone who backed the launch fund (badge on every server). */
function founderListText() {
  const lines = billing.founders((id) => auth.userById(id))
    .filter((f) => /^[A-Za-z0-9_]{3,16}$/.test(f.mcName))
    .map((f) => `${f.mcName}|${f.tier.id}`)
    .sort();
  return `# Tree Host launch fund supporters (badge on Tree Host servers that run plugins). Managed by Tree Host: changes here are undone.\n${lines.join('\n')}\n`;
}
billing.hooks.donated = (d) => {
  syncStaffListsSoon();
  const f = billing.founders((id) => auth.userById(id)).find((x) => (d.userId ? x.mcName === ((auth.userById(d.userId) || {}).mcName || d.mcName) : x.mcName === d.mcName));
  if (testSite) testSite.event('donation', { user: d.public ? d.name || 'Someone' : 'Someone', server: f ? f.tier.label : 'Supporter' });
};

/** Every server's staff and creator lists, now (after a role or its permissions change). */
const syncStaffListsSoon = () => setTimeout(() => {
  for (const i of manager.instances.values()) syncStaffPlugin(i).catch(() => {});
}, 100);


/**
 * True when the jar on disk is newer than the build this server is actually running.
 *
 * Only meaningful while it is up: a stopped server picks the new plugin up the moment it starts.
 */
function staffUpdateWaiting(inst) {
  if (!inst || !inst.proc || !managedPlugins.staffVersion) return false;
  if (!managedPlugins.staffApplies(inst)) return false;
  return !!inst.cfg.staffPluginRunningVersion && inst.cfg.staffPluginRunningVersion !== managedPlugins.staffVersion;
}

/** Puts the plugin and the staff list in place (if missing or changed). Returns true if the plugin had to be restored. */
async function syncStaffPlugin(inst) {
  if (!manager.protectedPlugin(inst)) return false;
  await readStaffPrefsOutbox(inst).catch((e) => console.error(`[staff plugin] ${inst.cfg.id} prefs: ${e.message}`));
  const dir = path.join(inst.dir, inst.pluginDirName);
  const jar = path.join(dir, 'TreeHostStaff.jar');
  await fsp.mkdir(path.join(dir, 'TreeHostStaff'), { recursive: true });
  let restored = false;
  await fsp.rm(`${jar}.disabled`, { force: true }).then(() => {}, () => {});
  const want = managedPlugins.staffHash;
  let current = (await managedPlugins.fileHash(jar)) === want;
  if (!current) {
    try {
      await fsp.writeFile(jar, managedPlugins.staffJar);
      console.log(`[staff plugin] ${inst.cfg.id}: installed TreeHostStaff.jar`);
      // Put back, not just updated to a newer build staff uploaded: the server had this exact version before.
      restored = !!inst.cfg.staffPluginInstalled && (!inst.cfg.staffPluginHash || inst.cfg.staffPluginHash === want);
      current = true;
    } catch (e) {
      // In use by the running server (Windows): it's loaded already, and gets replaced before the next start.
      if (!['EBUSY', 'EPERM'].includes(e.code)) throw e;
    }
  }
  // The owner's MOTD for the plugin to show (hex colors, and a new frame every few seconds when animated).
  const motdFile = path.join(dir, 'TreeHostStaff', 'motd.txt');
  const m = inst.cfg.motd;
  const motdText = m && m.frames && m.frames.length ? `#interval=${m.interval || 3}\n${m.frames.map((f) => MOTD.toSection(f)).join('\n---\n')}\n` : '';
  if ((await fsp.readFile(motdFile, 'utf8').catch(() => null)) !== motdText) await fsp.writeFile(motdFile, motdText);
  const list = path.join(dir, 'TreeHostStaff', 'staff.txt');
  const text = staffFileFor(inst);
  if ((await fsp.readFile(list, 'utf8').catch(() => null)) !== text) await fsp.writeFile(list, text);
  const foundersFile = path.join(dir, 'TreeHostStaff', 'founders.txt');
  const founders = founderListText();
  if ((await fsp.readFile(foundersFile, 'utf8').catch(() => null)) !== founders) await fsp.writeFile(foundersFile, founders);
  const creatorsFile = path.join(dir, 'TreeHostStaff', 'creators.txt');
  const creators = creatorListText();
  if ((await fsp.readFile(creatorsFile, 'utf8').catch(() => null)) !== creators) await fsp.writeFile(creatorsFile, creators);
  // Maintenance mode: the plugin kicks non-staff joins with this message while it's on.
  const maint = inst.cfg.maintenance && inst.cfg.maintenance.enabled
    ? `# Tree Host maintenance mode\n#message=${String(inst.cfg.maintenance.message || 'This server is under maintenance. Please check back soon.').replace(/[\r\n#]/g, ' ').slice(0, 300)}\n`
    : '';
  const maintFile = path.join(dir, 'TreeHostStaff', 'maintenance.txt');
  if ((await fsp.readFile(maintFile, 'utf8').catch(() => null)) !== maint) await fsp.writeFile(maintFile, maint);
  if (current && (!inst.cfg.staffPluginInstalled || inst.cfg.staffPluginHash !== want)) {
    inst.cfg.staffPluginInstalled = true;
    inst.cfg.staffPluginHash = want;
    manager.save();
  }
  // A running server has the old plugin loaded in memory no matter what is now on disk, and on
  // Windows the file cannot even be replaced while it holds it. Either way the update only lands on
  // the next restart, so say so once rather than letting the owner believe they are up to date.
  if (staffUpdateWaiting(inst) && !inst.staffPluginNoticeGiven) {
    inst.staffPluginNoticeGiven = true;
    inst.sysLog(
      `A newer Tree Host plugin (${managedPlugins.staffVersion}) is ready. This server is running `
      + `${inst.cfg.staffPluginRunningVersion || 'an older build'} until you restart it.`,
    );
  }
  if (restored) {
    inst.sysLog('The Tree Host staff plugin was removed or changed, so it was put back. It is required on every server.');
    activity.log('moderation', 'Tree Host', `put the Tree Host staff plugin back on "${inst.cfg.name}" of ${manager.ownerName(inst.cfg.owner) || 'a customer'} (it had been removed or changed)`);
  }
  return restored;
}

manager.beforeStart = async (inst) => {
  if (inst.cfg.sleeping || wakers.has(inst.cfg.id)) {
    inst.cfg.sleeping = false;
    manager.save();
    await closeWaker(inst);
  }
  await syncStaffPlugin(inst).catch((e) => console.error(`[staff plugin] ${inst.cfg.id}: ${e.message}`));
  await managedPlugins.syncInstance(inst).catch((e) => console.error(`[managed plugins] ${inst.cfg.id}: ${e.message}`));
  // Whatever is on disk at this moment is what this run will load, and it stays loaded until the
  // next restart. Recording it here is what makes "a newer plugin is waiting" a true statement
  // rather than a guess from the file's hash.
  if (managedPlugins.staffVersion && managedPlugins.staffApplies(inst)) {
    inst.cfg.staffPluginRunningVersion = managedPlugins.staffVersion;
    inst.staffPluginNoticeGiven = false;
    manager.save();
  }
};
setInterval(async () => {
  for (const inst of manager.instances.values()) {
    await syncStaffPlugin(inst).catch(() => {});
    await managedPlugins.syncInstance(inst).catch(() => {});
  }
}, 30 * 1000);

/** True if Minecraft version a is older than b (1.20.4 < 1.21.1 < 26.2). Snapshots and unknown formats: false. */
function olderMinecraft(a, b) {
  const parse = (v) => (/^\d+(\.\d+)*$/.test(String(v || '')) ? String(v).split('.').map(Number) : null);
  const x = parse(a);
  const y = parse(b);
  if (!x || !y) return false;
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) < (y[i] || 0);
  }
  return false;
}

// ---------- Tree Host staff in Minecraft ----------
// Staff (anyone who can open the Staff Console, with a Minecraft name in Account) get special treatment on customer
// servers, done with standard Minecraft commands so it works on Vanilla, Paper, Spigot, Purpur and Fabric:
// they can join even when the server is whitelisted, everyone sees a green-and-gold "Tree Host staff joined" notice,
// they wear a gold STAFF badge in chat and in the player list (hover: "Official Tree Host Staff"), and bans on them
// are undone at once. Only on online-mode servers, where Minecraft has checked that the name really is theirs.

const STAFF_TEAM = 'th_staff';
const staffFor = (name) => (TEAM && name ? auth.users.find((u) => u.mcName && u.mcName.toLowerCase() === name.toLowerCase() && rbac.isStaff(u)) : null);

function versionAtLeast(v, want) {
  const a = String(v || '').split(/[.-]/).map((x) => parseInt(x, 10) || 0);
  for (let i = 0; i < want.length; i++) {
    if ((a[i] || 0) !== want[i]) return (a[i] || 0) > want[i];
  }
  return true;
}

/** A chat component as a command argument, in the format this Minecraft version understands. */
function component(inst, parts) {
  const snbt = versionAtLeast(inst.cfg.version, [1, 21, 5]);
  const conv = (p) => {
    const o = { text: p.text };
    if (p.color) o.color = p.color;
    if (p.bold) o.bold = true;
    if (p.hover) {
      if (snbt) o.hover_event = { action: 'show_text', value: { text: p.hover, color: 'green' } };
      else if (versionAtLeast(inst.cfg.version, [1, 16])) o.hoverEvent = { action: 'show_text', contents: { text: p.hover, color: 'green' } };
      else o.hoverEvent = { action: 'show_text', value: { text: p.hover, color: 'green' } };
    }
    return o;
  };
  return JSON.stringify(['', ...parts.map(conv)]);
}

const supportsStaffFeatures = (inst) => inst.provider.kind !== 'proxy' && versionAtLeast(inst.cfg.version, [1, 13]);

function staffWelcome(inst, name, user) {
  const role = rbac.role(user.role).label;
  // The same badges as the staff plugin: TH | OWNER gold, TH | SECURITY blue, TH | DEV green, TH | STAFF gold.
  const [suffix, tag, color] = { Owner: ['_own', 'OWNER', 'gold'], Security: ['_sec', 'SECURITY', 'aqua'], Developer: ['_dev', 'DEV', 'green'] }[role] || ['', 'STAFF', 'gold'];
  const team = STAFF_TEAM + suffix;
  const badge = { text: `TH | ${tag} `, color, bold: true, hover: 'Official Tree Host Staff' };
  inst.write(`team add ${team}`);
  inst.write(`team modify ${team} color ${color}`);
  inst.write(`team modify ${team} prefix ${component(inst, [badge])}`);
  inst.write(`team join ${team} ${name}`);
  inst.write(`tellraw @a ${component(inst, [
    { text: 'Tree Host ', color: 'green', bold: true },
    { text: `» ${name} `, color: 'gold', bold: true },
    { text: `(${role}) joined. `, color: 'gold' },
    { text: `A Tree Host ${role} has joined your server.`, color: 'green', hover: 'Official Tree Host Staff' },
  ])}`);
  inst.sysLog(`Tree Host staff ${name} (${user.username}, ${role}) joined the server.`);
  inst.logActivity('staff', user.username, `joined "${inst.cfg.name}" in Minecraft as ${name} (${role})`);
}

manager.onConsoleLine = (inst, line) => {
  if (!TEAM || !inst.isCustomer || !supportsStaffFeatures(inst)) return;
  if (/\[TreeHostStaff\] Tree Host staff protection is active/.test(line)) inst.staffPluginLoaded = true;
  if (inst.staffPluginLoaded) return; // the plugin does it all (and better) on Paper, Spigot and friends
  inst.staffJoined = inst.staffJoined || new Set();
  inst.staffWhitelisted = inst.staffWhitelisted || new Set();
  let m = /: ([A-Za-z0-9_]{3,16}) joined the game/.exec(line);
  if (m) {
    const user = staffFor(m[1]);
    if (!user) return;
    if (inst.onlineMode === false) {
      inst.sysLog(`${m[1]} has a Tree Host staff name, but this server is in offline mode, so it can't be checked: no staff badge.`);
      return;
    }
    inst.staffJoined.add(m[1].toLowerCase());
    staffWelcome(inst, m[1], user);
    return;
  }
  // A staff member stopped by the whitelist: let them in for this visit (they just join again).
  // Vanilla: "Steve (/1.2.3.4:5678) lost connection: You are not white-listed", Paper: "Disconnecting Steve (/1.2.3.4:5678): You are
  // not whitelisted", older: "...GameProfile@...[...name=Steve,...] ... You are not white-listed".
  m = /: ([A-Za-z0-9_]{3,16}) \(\/[^)]*\) lost connection: .*not white-?listed/i.exec(line)
    || /Disconnecting ([A-Za-z0-9_]{3,16}) \(\/[^)]*\): .*not white-?listed/i.exec(line)
    || /name=([A-Za-z0-9_]{3,16})\b.*not white-?listed/i.exec(line);
  if (m && staffFor(m[1]) && inst.onlineMode !== false) {
    inst.write(`whitelist add ${m[1]}`);
    inst.staffWhitelisted.add(m[1].toLowerCase());
    inst.sysLog(`Tree Host staff ${m[1]} was let through the whitelist for this visit.`);
    return;
  }
  m = /: ([A-Za-z0-9_]{3,16}) left the game/.exec(line);
  if (m && inst.staffJoined.has(m[1].toLowerCase())) {
    inst.staffJoined.delete(m[1].toLowerCase());
    inst.write(`team leave ${m[1]}`);
    if (inst.staffWhitelisted.delete(m[1].toLowerCase())) inst.write(`whitelist remove ${m[1]}`);
    return;
  }
  // Staff can't be banned from customer servers: undo it straight away.
  m = /: (?:\[[A-Za-z0-9_]{1,16}: )?Banned ([A-Za-z0-9_]{3,16})[:,]/.exec(line); // console or op feedback, never chat
  if (m && staffFor(m[1])) {
    inst.write(`pardon ${m[1]}`);
    inst.write(`tellraw @a ${component(inst, [{ text: 'Tree Host ', color: 'green', bold: true }, { text: `» ${m[1]} is Tree Host staff and can't be banned.`, color: 'gold' }])}`);
    inst.sysLog(`Someone tried to ban Tree Host staff ${m[1]}; the ban was undone.`);
    return;
  }
  m = /: (?:\[[A-Za-z0-9_]{1,16}: )?Kicked ([A-Za-z0-9_]{3,16})[:,]/.exec(line);
  if (m && staffFor(m[1])) {
    inst.write(`tellraw @a ${component(inst, [{ text: 'Tree Host ', color: 'green', bold: true }, { text: `» ${m[1]} is Tree Host staff. Please don't kick staff while they help you.`, color: 'gold' }])}`);
    inst.sysLog(`Tree Host staff ${m[1]} was kicked. They can join again at any time.`);
    return;
  }
  m = /: (?:\[[A-Za-z0-9_]{1,16}: )?Removed ([A-Za-z0-9_]{3,16}) from the whitelist/.exec(line);
  if (m && inst.staffJoined.has(m[1].toLowerCase()) && staffFor(m[1])) inst.write(`whitelist add ${m[1]}`);
};

// "Join as staff": lets you through the whitelist and any ban, and gives you the address.
route('POST', '/api/servers/:id/staff-join', async (req, res, p) => {
  const inst = getFor(req, p.id);
  if (!inst.proc || inst.status !== 'running') throw httpError(400, 'Start the server first (or ask the owner to).');
  const name = req.user.mcName;
  if (!name || !mcName.isJavaName(name)) throw httpError(400, 'Set your Minecraft name first (Account → Minecraft name).');
  if (!supportsStaffFeatures(inst)) throw httpError(400, 'Staff joining works on Minecraft servers 1.13 and newer (not proxies).');
  if (!inst.staffPluginLoaded) {
    // Without the plugin (Vanilla, Fabric), let them through the whitelist and any ban with commands.
    inst.staffWhitelisted = inst.staffWhitelisted || new Set();
    inst.write(`pardon ${name}`);
    inst.write(`whitelist add ${name}`);
    inst.staffWhitelisted.add(name.toLowerCase());
  }
  audit(req, `joined the server "${inst.cfg.name}" in Minecraft as staff (${name})`, inst);
  return { ok: true, address: inst.toJSON().publicAddress, name, onlineMode: inst.onlineMode !== false };
}, { perm: 'console.access' });

// ---------- Networks: a customer's proxy (Velocity, BungeeCord, Waterfall) in front of their own servers ----------
// The owner ticks which of their servers join the proxy and where players start. Tree Host writes the proxy's server
// list and forwarding, and sets each server up to trust that proxy only (Paper: modern forwarding with a secret;
// Spigot/CraftBukkit: BungeeCord forwarding). Vanilla and Fabric servers can't sit behind a proxy this way.

const networkSlug = (v) => String(v || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 24) || 'server';
const canJoinNetwork = (inst) => inst.provider.kind !== 'proxy' && inst.provider.family === 'bukkit';

/** The proxy that has this server in its network (same owner), or null. */
function proxyOf(inst) {
  for (const p of manager.instances.values()) {
    if (p.provider.kind === 'proxy' && p.cfg.network && (p.cfg.network.servers || []).includes(inst.cfg.id) && p.cfg.owner === inst.cfg.owner) return p;
  }
  return null;
}

/** What the proxy needs: its servers (name, address it can reach them at), forwarding mode and secret. */
manager.networkOf = (proxy) => {
  const n = proxy.cfg.network;
  if (!n) return null;
  const used = new Set(['try']);
  const backends = (n.servers || [])
    .map((id) => manager.instances.get(id))
    .filter((i) => i && canJoinNetwork(i) && i.cfg.owner === proxy.cfg.owner)
    .sort((a, b) => (b.cfg.id === n.default) - (a.cfg.id === n.default))
    .map((i) => {
      let name = networkSlug(i.cfg.name);
      for (let k = 2; used.has(name); k++) name = `${networkSlug(i.cfg.name)}-${k}`;
      used.add(name);
      // A proxy in its own container reaches the others through the ports they publish on this machine.
      return { id: i.cfg.id, name, label: i.cfg.name, address: `${proxy.isolated ? 'host.docker.internal' : '127.0.0.1'}:${i.cfg.port}` };
    });
  return { backends, mode: networkMode(proxy), secret: n.secret };
};

/** Modern forwarding when every server is Paper/Purpur/Folia 1.13+ (and the proxy is Velocity), else legacy. */
function networkMode(proxy) {
  if (proxy.provider.family !== 'velocity') return 'legacy';
  const servers = (proxy.cfg.network.servers || []).map((id) => manager.instances.get(id)).filter(Boolean);
  return servers.every((i) => ['paper', 'purpur', 'folia'].includes(i.cfg.type) && versionAtLeast(i.cfg.version, [1, 13])) ? 'modern' : 'legacy';
}

manager.networkFor = (inst) => {
  const p = proxyOf(inst);
  if (!p) return null;
  return { proxyId: p.cfg.id, proxyName: p.cfg.name, proxyAddress: p.toJSON().publicAddress, mode: networkMode(p), secret: p.cfg.network.secret };
};

route('GET', '/api/servers/:id/network', (req, res, p) => {
  const proxy = getFor(req, p.id);
  if (proxy.provider.kind !== 'proxy') throw httpError(400, 'Only proxies have a network.');
  const n = proxy.cfg.network || { servers: [], default: null };
  const candidates = [...manager.instances.values()].filter((i) => i !== proxy && i.provider.kind !== 'proxy' && i.cfg.owner === proxy.cfg.owner);
  return {
    servers: candidates.map((i) => {
      const other = proxyOf(i);
      return {
        id: i.cfg.id, name: i.cfg.name, type: i.provider.label, version: i.cfg.version, status: i.status,
        selected: (n.servers || []).includes(i.cfg.id), compatible: canJoinNetwork(i),
        inOtherNetwork: other && other !== proxy ? other.cfg.name : null,
      };
    }),
    default: n.default || null,
    mode: proxy.cfg.network ? networkMode(proxy) : null,
    names: (manager.networkOf(proxy) || { backends: [] }).backends.map((b) => ({ id: b.id, name: b.name })),
  };
});

route('PUT', '/api/servers/:id/network', async (req, res, p) => {
  const proxy = getFor(req, p.id, 'settings');
  if (proxy.provider.kind !== 'proxy') throw httpError(400, 'Only proxies have a network.');
  const b = await readJson(req);
  const ids = [...new Set(Array.isArray(b.servers) ? b.servers : [])];
  const chosen = ids.map((id) => manager.instances.get(id));
  for (const [k, i] of chosen.entries()) {
    if (!i || i.cfg.owner !== proxy.cfg.owner || i.provider.kind === 'proxy') throw httpError(400, 'You can only connect your own servers.');
    if (!canJoinNetwork(i)) throw httpError(400, `"${i.cfg.name}" is ${i.provider.label}: only Paper, Purpur, Folia, Spigot and CraftBukkit servers can go behind a proxy.`);
    const other = proxyOf(i);
    if (other && other !== proxy) throw httpError(400, `"${i.cfg.name}" is already in the network of "${other.cfg.name}".`);
    void k;
  }
  const before = new Set((proxy.cfg.network && proxy.cfg.network.servers) || []);
  proxy.cfg.network = ids.length
    ? { servers: ids, default: ids.includes(b.default) ? b.default : ids[0], secret: (proxy.cfg.network && proxy.cfg.network.secret) || crypto.randomBytes(18).toString('base64url') }
    : null;
  manager.save();
  // Apply now: the proxy's config, and each server's (they take it on their next start).
  const touched = [...new Set([...before, ...ids])].map((id) => manager.instances.get(id)).filter(Boolean);
  for (const i of touched) await i.applyNetworkBackend().catch((e) => i.sysLog(`Could not update the network settings: ${e.message}`));
  for (const i of touched) await syncStaffPlugin(i).catch(() => {}); // the staff list knows when names are checked by the proxy
  if (proxy.cfg.network || before.size) await proxy.prepareConfigFiles().catch(() => {});
  if (proxy.proc && proxy.status === 'running' && proxy.provider.family === 'velocity') proxy.write('velocity reload');
  const restart = [proxy, ...touched].filter((i) => i.proc).map((i) => ({ id: i.cfg.id, name: i.cfg.name }));
  proxy.logActivity('server', who(req), `updated the network (${ids.length} server${ids.length === 1 ? '' : 's'})`);
  proxy.emitStatus();
  return { ok: true, restart, mode: proxy.cfg.network ? networkMode(proxy) : null };
});

// ---------- sleep when nobody is online, wake up when someone joins ----------
// A sleeping server uses no memory or CPU. Tree Host answers on its port meanwhile: the server list shows
// "Sleeping - join to wake it up", and joining starts the real server (players join again ~30 seconds later).

const { Waker } = require('./waker');
const wakers = new Map(); // server id -> Waker
const canSleep = (inst) => inst.provider.kind !== 'proxy';

function iconDataUrl(inst) {
  try {
    return `data:image/png;base64,${fs.readFileSync(path.join(inst.dir, 'server-icon.png')).toString('base64')}`;
  } catch {
    return null;
  }
}

async function closeWaker(inst) {
  const w = wakers.get(inst.cfg.id);
  if (!w) return;
  wakers.delete(inst.cfg.id);
  await w.close();
}

async function startWaker(inst) {
  if (wakers.has(inst.cfg.id) || inst.proc || !manager.instances.has(inst.cfg.id)) return;
  if (!inst.cfg.sleep || !inst.cfg.sleep.enabled) {
    inst.cfg.sleeping = false;
    manager.save();
    return;
  }
  const firstLine = inst.cfg.motd && inst.cfg.motd.frames && inst.cfg.motd.frames[0] ? MOTD.toClassic(inst.cfg.motd.frames[0].split('\n')[0]) : `§f${inst.cfg.name}`;
  const w = new Waker({
    port: inst.cfg.port,
    status: () => ({
      motd: `${firstLine}\n§7Zz Sleeping §8· §aJoin to wake it up!`,
      favicon: iconDataUrl(inst),
      maxPlayers: inst.maxPlayers || 20,
      versionName: `Sleeping · ${inst.cfg.version}`,
    }),
    onJoin: (name) => {
      const blocked = manager.startBlock(inst);
      if (blocked) return `§cThis server can't start right now: ${blocked}`;
      // Wake up just after the "waking up" reply has gone out to the player.
      setTimeout(() => wake(inst, name || 'A player').catch((e) => inst.sysLog(`Could not wake up: ${e.message}`)), 300);
      return '§a§lWaking the server up!\n\n§7It takes about 30 seconds. §fJoin again in a moment.';
    },
  });
  try {
    await w.start();
    wakers.set(inst.cfg.id, w);
  } catch (e) {
    inst.sysLog(`Sleeping, but could not answer on port ${inst.cfg.port} (${e.code || e.message}). Start the server from the dashboard.`);
  }
}

async function wake(inst, by) {
  inst.cfg.sleeping = false;
  manager.save();
  await closeWaker(inst);
  inst.sysLog(`${by} wants to play: waking up...`);
  inst.logActivity('start', by, 'woke the server up by joining');
  inst.crashTimes = [];
  inst.start();
}

function goToSleep(inst, minutes) {
  inst.cfg.sleeping = true;
  manager.save();
  inst.sysLog(`Nobody has been online for ${minutes} minutes, so the server is going to sleep. It wakes up when someone joins.`);
  inst.logActivity('stop', 'Tree Host', `put the server to sleep (empty for ${minutes} minutes)`);
  inst.stop();
}

// After a sleeping server has stopped, answer on its port.
manager.on('status', (inst) => {
  // Status updates come often (memory readings): only a fresh start resets the "empty since" clock.
  if (inst.status === 'running' && inst.lastSeenStatus !== 'running') inst.emptySince = Date.now();
  inst.lastSeenStatus = inst.status;
  if (inst.cfg.sleeping && inst.status === 'stopped' && !inst.proc) startWaker(inst).catch(() => {});
});

setInterval(() => {
  for (const inst of manager.instances.values()) {
    const sl = inst.cfg.sleep;
    if (!sl || !sl.enabled || !canSleep(inst) || inst.status !== 'running') continue;
    if (inst.players.size > 0) {
      inst.emptySince = Date.now();
      continue;
    }
    inst.emptySince = inst.emptySince || Date.now();
    if (Date.now() - inst.emptySince >= sl.minutes * 60000) goToSleep(inst, sl.minutes);
  }
  for (const id of wakers.keys()) if (!manager.instances.has(id)) closeWaker({ cfg: { id } }).catch(() => {});
}, 30 * 1000);

route('PUT', '/api/servers/:id/sleep', async (req, res, p) => {
  const inst = getFor(req, p.id, 'settings');
  if (!canSleep(inst)) throw httpError(400, "Proxies can't sleep (they don't know when your players leave).");
  const b = await readJson(req);
  const minutes = [5, 10, 15, 30, 60, 120].includes(Number(b.minutes)) ? Number(b.minutes) : 15;
  inst.cfg.sleep = { enabled: !!b.enabled, minutes };
  if (!b.enabled && inst.cfg.sleeping) {
    inst.cfg.sleeping = false;
    await closeWaker(inst);
  }
  manager.save();
  inst.emitStatus();
  inst.logActivity('server', who(req), b.enabled ? `turned on sleep when empty (${minutes} min)` : 'turned off sleep when empty');
  return inst.toJSON();
});

// ---------- scheduled tasks: restarts (with countdown warnings), stops, starts, backups, commands, messages ----------

const TASK_ACTIONS = { restart: 'Restart', stop: 'Stop', start: 'Start', backup: 'Back up', command: 'Run a command', broadcast: 'Send a message' };
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function localParts(tz, t = Date.now()) {
  let parts;
  try {
    parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz || 'UTC', hourCycle: 'h23', weekday: 'short', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
      .formatToParts(new Date(t)).map((x) => [x.type, x.value]));
  } catch {
    return localParts('UTC', t);
  }
  return { day: WEEKDAYS.indexOf(parts.weekday), time: `${parts.hour}:${parts.minute}`, date: `${parts.year}-${parts.month}-${parts.day}` };
}

function cleanTask(t) {
  const action = TASK_ACTIONS[t.action] ? t.action : null;
  if (!action) throw httpError(400, 'Pick what the task does.');
  const when = t.when && t.when.type === 'every'
    ? { type: 'every', hours: [1, 2, 3, 4, 6, 8, 12, 24].includes(Number(t.when.hours)) ? Number(t.when.hours) : 6 }
    : { type: 'daily', time: /^([01]\d|2[0-3]):[0-5]\d$/.test(t.when && t.when.time) ? t.when.time : '04:00', days: [...new Set((t.when && t.when.days) || [])].filter((d) => d >= 0 && d <= 6).sort() };
  const text = String(t.text || '').replace(/[\r\n]/g, ' ').trim().slice(0, 200);
  if ((action === 'command' || action === 'broadcast') && !text) throw httpError(400, action === 'command' ? 'Type the command to run.' : 'Type the message.');
  return { id: t.id && /^[a-z0-9]{6,16}$/.test(t.id) ? t.id : crypto.randomBytes(5).toString('hex'), action, when, text: text.replace(/^\//, ''), warn: t.warn !== false, enabled: t.enabled !== false, lastRun: t.lastRun || null, lastKey: t.lastKey || null };
}

/** A server process is running (or the demo's simulated one: src/demo-sim.js). */
const alive = (inst) => !!inst.proc || !!(inst.demo && inst.demo.alive);

const say = (inst, text) => {
  if (inst.demo) return inst.demo.alive && inst.demo.log(`[Server] ${text}`);
  if (inst.provider.kind === 'proxy' || !inst.proc) return;
  try {
    if (versionAtLeast(inst.cfg.version, [1, 13])) inst.write(`tellraw @a ${component(inst, [{ text: '[Server] ', color: 'gold', bold: true }, { text, color: 'yellow' }])}`);
    else inst.write(`say ${text}`);
  } catch {}
};

/** Restarts/stops warn players first: 60, 30, 10 and 5..1 seconds before. */
async function countdown(inst, verb) {
  for (const [left, wait] of [[60, 30], [30, 20], [10, 5], [5, 1], [4, 1], [3, 1], [2, 1], [1, 1]]) {
    if (!alive(inst)) return false;
    say(inst, `The server ${verb} in ${left} second${left === 1 ? '' : 's'}.`);
    await new Promise((r) => setTimeout(r, wait * 1000));
  }
  return alive(inst);
}

async function runTask(inst, task) {
  const label = TASK_ACTIONS[task.action];
  const running = alive(inst) && inst.status === 'running';
  switch (task.action) {
    case 'restart':
      if (!running) return inst.sysLog('Scheduled restart skipped: the server is not running.');
      if (task.warn && !(await countdown(inst, 'restarts'))) return;
      inst.sysLog('Scheduled restart.');
      inst.crashTimes = [];
      inst.restart();
      break;
    case 'stop':
      if (!running) return;
      if (task.warn && !(await countdown(inst, 'stops'))) return;
      inst.sysLog('Scheduled stop.');
      inst.stop();
      break;
    case 'start':
      if (alive(inst) || inst.cfg.sleeping) return;
      if (manager.startBlock(inst)) return inst.sysLog(`Scheduled start skipped: ${manager.startBlock(inst)}`);
      inst.sysLog('Scheduled start.');
      inst.start();
      break;
    case 'backup':
      await backups.create(inst, { label: 'Scheduled backup', by: 'Schedule', automatic: true }).catch((e) => inst.sysLog(`Scheduled backup failed: ${e.message}`));
      break;
    case 'command':
      if (!running) return;
      inst.command(task.text);
      break;
    case 'broadcast':
      if (running) say(inst, task.text);
      break;
    default:
      return;
  }
  inst.logActivity('server', 'Schedule', `ran the scheduled task "${label}${task.text ? `: ${task.text}` : ''}"`);
}

setInterval(() => {
  const now = Date.now();
  for (const inst of manager.instances.values()) {
    if (!inst.cfg.schedules || !inst.cfg.schedules.length) continue;
    const local = localParts(inst.cfg.timeZone);
    for (const task of inst.cfg.schedules) {
      if (!task.enabled) continue;
      let due = false;
      if (task.when.type === 'daily') {
        const key = `${local.date} ${task.when.time}`;
        due = local.time === task.when.time && (!task.when.days.length || task.when.days.includes(local.day)) && task.lastKey !== key;
        if (due) task.lastKey = key;
      } else {
        due = !task.lastRun ? false : now - task.lastRun >= task.when.hours * 3600000;
        if (!task.lastRun) task.lastRun = now; // "every N hours" counts from when it was set up
      }
      if (!due) continue;
      task.lastRun = now;
      manager.save();
      runTask(inst, task).catch((e) => inst.sysLog(`Scheduled task failed: ${e.message}`));
    }
  }
}, 20 * 1000);

route('PUT', '/api/servers/:id/schedules', async (req, res, p) => {
  const inst = getFor(req, p.id, 'settings');
  const b = await readJson(req);
  const list = (Array.isArray(b.schedules) ? b.schedules : []).slice(0, 20).map(cleanTask);
  inst.cfg.schedules = list;
  if (b.timeZone && typeof b.timeZone === 'string' && b.timeZone.length < 60) {
    try {
      new Intl.DateTimeFormat('en-US', { timeZone: b.timeZone });
      inst.cfg.timeZone = b.timeZone;
    } catch {}
  }
  manager.save();
  inst.emitStatus();
  inst.logActivity('server', who(req), `updated the scheduled tasks (${list.length})`);
  return inst.toJSON();
});

route('POST', '/api/servers/:id/schedules/:tid/run', async (req, res, p) => {
  const inst = getFor(req, p.id, 'settings');
  const task = (inst.cfg.schedules || []).find((t) => t.id === p.tid);
  if (!task) throw httpError(404, 'No such task.');
  runTask(inst, task).catch((e) => inst.sysLog(`Task failed: ${e.message}`));
  return { ok: true };
});

// ---------- performance history (memory, CPU, players) for the Performance tab ----------
// One sample a minute while a server runs, the last 24 hours, kept in memory.

const STATS_KEEP = 24 * 60;
setInterval(() => {
  const t = Date.now();
  for (const inst of manager.instances.values()) {
    if (!(inst.proc || (inst.demo && inst.demo.alive)) || inst.status !== 'running') continue;
    inst.stats = inst.stats || [];
    inst.stats.push({ t, mem: inst.memUsedMb || null, cpu: typeof inst.cpuPct === 'number' ? inst.cpuPct : null, players: inst.players.size });
    if (inst.stats.length > STATS_KEEP) inst.stats.splice(0, inst.stats.length - STATS_KEEP);
  }
}, 60 * 1000);

route('GET', '/api/servers/:id/stats', (req, res, p) => {
  const inst = getFor(req, p.id);
  const plan = manager.planInfo(inst);

  const live = !!inst.proc || !!(inst.demo && inst.demo.alive); // the demo's numbers come from src/demo-sim.js
  return {
    samples: inst.stats || [],
    memLimitMb: Number(inst.cfg.memoryMb) || null,
    cpuLimit: plan && plan.cpus ? plan.cpus * 100 : null,
    maxPlayers: inst.maxPlayers || null,
    lag: inst.lagReport || null,
    now: { mem: live ? inst.memUsedMb || null : null, cpu: live && typeof inst.cpuPct === 'number' ? inst.cpuPct : null, players: inst.players.size, running: live },
  };
});

// TPS/MSPT probe: Paper answers `tps` and `mspt` in the console. We send both, watch the log for
// ~4 seconds, and stash the result on the instance so the Performance tab can chart it over time.
// Only runs while someone is actually watching performance - no background console spam.
const TPS_RE = /TPS from last[^:]*:\s*([\d.]+)(?:,\s*([\d.]+))?(?:,\s*([\d.]+))?/i;
const MSPT_RE = /Tick times[^:]*:\s*([^\n(]+)/i;
route('POST', '/api/servers/:id/stats/probe', async (req, res, p) => {
  const inst = getFor(req, p.id, 'view');
  const live = !!inst.proc || !!(inst.demo && inst.demo.alive);
  if (!live || inst.status !== 'running' || inst.provider.family !== 'bukkit' || inst.isDemo) {
    return { ok: false, reason: 'TPS is only available on a running Paper/Spigot server.' };
  }
  if (inst.tpsProbe) return inst.tpsProbe.promise;
  const deadline = Date.now() + 6000;
  const seen = [];
  const onLine = (_id, line) => { if (_id === inst.cfg.id) seen.push(line.t); };
  manager.on('log', onLine);
  const promise = (async () => {
    try {
      inst.write('tps');
      inst.write('mspt');
      await new Promise((r) => setTimeout(r, 4200));
      const text = seen.join('\n');
      const tpsM = TPS_RE.exec(text);
      const msptM = MSPT_RE.exec(text);
      const tps = tpsM ? Number(tpsM[1]) : null;
      const mspt = msptM ? Number(String(msptM[1]).trim().split(/\s+/)[0]) : null;
      if (tps != null && Number.isFinite(tps)) {
        inst.stats = inst.stats || [];
        inst.stats.push({ t: Date.now(), tps, mspt: Number.isFinite(mspt) ? mspt : null, mem: inst.memUsedMb || null, cpu: typeof inst.cpuPct === 'number' ? inst.cpuPct : null, players: inst.players.size });
        if (inst.stats.length > STATS_KEEP) inst.stats.splice(0, inst.stats.length - STATS_KEEP);
      }
      return { ok: true, tps, mspt };
    } finally {
      manager.off('log', onLine);
      inst.tpsProbe = null;
    }
  })();
  inst.tpsProbe = { promise };
  return promise;
});

// ---------- per-server activity timeline ----------
// Merges the recorded activity events with player joins/leaves parsed from the console log,
// so the dashboard shows a real "what happened" feed without new instrumentation.
const JOIN_RE = /\b([A-Za-z0-9_]{3,16})\s+(?:joined the game|logged in|connected)/i;
const LEAVE_RE = /\b([A-Za-z0-9_]{3,16})\s+(?:left|disconnected|lost connection|quit)/i;
route('GET', '/api/servers/:id/activity', (req, res, p) => {
  const inst = getFor(req, p.id);
  const items = [];
  for (const e of activity.events) {
    if (e.serverId !== inst.cfg.id) continue;
    items.push({ t: e.t, kind: e.kind, text: `${e.who}: ${e.text}` });
  }
  // Joins/leaves aren't logged as activity events; mine the tail of the console log for them.
  for (const l of inst.logs.slice(-400)) {
    const t = l.t.replace(/\x1b\[[0-9;]*m/g, '');
    const jm = JOIN_RE.exec(t);
    if (jm) { items.push({ t: l.at || Date.now(), kind: 'join', text: `${jm[1]} joined` }); continue; }
    const lm = LEAVE_RE.exec(t);
    if (lm && !/logged in|joined/.test(t)) items.push({ t: l.at || Date.now(), kind: 'leave', text: `${lm[1]} left` });
  }
  items.sort((a, b) => b.t - a.t);
  return { items: items.slice(0, 80) };
});

// ---------- download / upload the world as a zip ----------

const { writeZip, extractZip } = require('./zip');

async function worldFolders(inst) {
  const level = (await inst.getProperties())['level-name'] || 'world';
  const out = [];
  for (const f of [level, `${level}_nether`, `${level}_the_end`]) if (await fsp.stat(path.join(inst.dir, f)).then((s) => s.isDirectory(), () => false)) out.push(f);
  return { level, folders: out };
}

route('GET', '/api/servers/:id/world.zip', async (req, res, p) => {
  const inst = getFor(req, p.id, 'files');
  if (inst.provider.kind === 'proxy') throw httpError(400, 'Proxies have no world.');
  const { folders } = await worldFolders(inst);
  if (!folders.length) throw httpError(404, 'This server has no world yet. Start it once to create one.');
  // A running server saves everything to disk first, and pauses saving while the zip is made.
  const running = inst.proc && inst.status === 'running';
  if (running) {
    inst.write('save-off');
    inst.write('save-all flush');
    await new Promise((r) => setTimeout(r, 3000));
  }
  res.writeHead(200, {
    'Content-Type': 'application/zip',
    'Content-Disposition': `attachment; filename="${(inst.cfg.name || 'world').replace(/[^\w.-]+/g, '-')}-world.zip"`,
    'Cache-Control': 'no-store',
  });
  let failed = false;
  try {
    await writeZip(res, inst.dir, folders);
  } catch (e) {
    failed = true;
    inst.sysLog(`World download failed: ${e.message}`);
  } finally {
    if (running && inst.proc) inst.write('save-on');
    failed ? res.destroy() : res.end(); // a cut connection, not a zip that ends early and looks finished
  }
  inst.logActivity('backup', who(req), 'downloaded the world');
  return HANDLED;
});

route('POST', '/api/servers/:id/world', async (req, res, p) => {
  const inst = getFor(req, p.id, 'files');
  if (inst.provider.kind === 'proxy') throw httpError(400, 'Proxies have no world.');
  if (inst.proc) throw httpError(400, 'Stop the server first, then upload the world.');
  const tmpZip = path.join(inst.dir, `.upload-world-${crypto.randomBytes(4).toString('hex')}.zip`);
  const tmpDir = path.join(inst.dir, `.upload-world-${crypto.randomBytes(4).toString('hex')}`);
  const LIMIT = 4 * 1024 ** 3;
  try {
    await new Promise((resolve, reject) => {
      let size = 0;
      const out = fs.createWriteStream(tmpZip);
      req.on('data', (c) => {
        size += c.length;
        if (size > LIMIT) {
          req.destroy();
          reject(httpError(413, 'That zip is too big (4 GB at most).'));
        }
      });
      req.pipe(out);
      out.on('finish', resolve);
      out.on('error', reject);
      req.on('error', reject);
    });
    await extractZip(tmpZip, tmpDir);
    // The world is the folder with level.dat in it (at the top of the zip, or one level down).
    const find = async (dir, depth) => {
      if (await fsp.stat(path.join(dir, 'level.dat')).then(() => true, () => false)) return dir;
      if (depth >= 3) return null;
      for (const e of await fsp.readdir(dir, { withFileTypes: true })) {
        if (!e.isDirectory() || e.name === '__MACOSX') continue;
        const hit = await find(path.join(dir, e.name), depth + 1);
        if (hit) return hit;
      }
      return null;
    };
    const worldDir = await find(tmpDir, 0);
    if (!worldDir) throw httpError(400, "That zip has no Minecraft world in it (there's no level.dat). Zip the world folder itself.");
    const { level, folders } = await worldFolders(inst);
    if (folders.length) await backups.create(inst, { label: 'Before uploading a world', by: who(req) });
    for (const f of folders) await fsp.rm(path.join(inst.dir, f), { recursive: true, force: true });
    await fsp.rename(worldDir, path.join(inst.dir, level));
    inst.cfg.worldVersion = null; // unknown until it runs once
    manager.save();
    inst.sysLog(`${who(req)} uploaded a world${folders.length ? ' (the old one is in Backups)' : ''}. Start the server to play it. Single-player nether and end are moved into place on the first start.`);
    inst.logActivity('backup', who(req), 'uploaded a world');
    return { ok: true, backedUp: folders.length > 0 };
  } finally {
    await fsp.rm(tmpZip, { force: true }).catch(() => {});
    await fsp.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
});

// ---------- modpacks from Modrinth (Fabric, Forge, NeoForge), installed in one click ----------
// A .mrpack is a zip with modrinth.index.json (Minecraft + loader versions, and the mod files to download) plus
// overrides/ and server-overrides/ folders (configs). We make a server of the pack's loader and version, download every
// file the server needs (checked against its SHA-1), and copy the overrides in.

const { readZipEntries } = require('./util');
const { scanJar } = require('./jarscan');
const curseforge = require('./curseforge');
const discordLink = require('./discord-link');
const { detectImport } = require('./importer');
const { importFiles, inspectFiles } = require('./import-files');
const MODRINTH = 'https://api.modrinth.com/v2';
const MR_HEADERS = { 'User-Agent': 'TreeHost/1.0 (treehost.online)' };
// Hosts the .mrpack format allows files to come from.
// The modpack loaders we can run: the name in a Modrinth listing, the name in a .mrpack's dependencies, and the server type.
const PACK_LOADERS = [
  { modrinth: 'fabric', dep: 'fabric-loader', type: 'fabric', label: 'Fabric' },
  { modrinth: 'forge', dep: 'forge', type: 'forge', label: 'Forge' },
  { modrinth: 'neoforge', dep: 'neoforge', type: 'neoforge', label: 'NeoForge' },
];
const PACK_HOSTS = ['cdn.modrinth.com', 'github.com', 'raw.githubusercontent.com', 'gitlab.com', 'objects.githubusercontent.com'];

async function mrJson(url) {
  const res = await fetch(url, { headers: MR_HEADERS, signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw httpError(502, `Modrinth didn't answer (${res.status}). Try again in a moment.`);
  return res.json();
}

// Which modpack sources this site offers: CurseForge needs an API key.
route('GET', '/api/modpacks/sources', () => ({ curseforge: curseforge.available() }));

route('GET', '/api/modpacks/search', async (req, res, p, q) => {
  if (q.get('source') === 'curseforge') return curseforge.search(q.get('q'));
  const facets = JSON.stringify([['project_type:modpack'], PACK_LOADERS.map((l) => `categories:${l.modrinth}`), ['server_side:required', 'server_side:optional']]);
  const d = await mrJson(`${MODRINTH}/search?limit=20&index=${q.get('q') ? 'relevance' : 'downloads'}&query=${encodeURIComponent(q.get('q') || '')}&facets=${encodeURIComponent(facets)}`);
  return d.hits.map((h) => ({
    id: h.project_id, slug: h.slug, title: h.title, description: h.description, icon: h.icon_url || null, author: h.author,
    downloads: h.downloads, gameVersions: (h.versions || []).slice(-3).reverse(),
  }));
});

route('GET', '/api/modpacks/:id/versions', async (req, res, p, q) => {
  if (q.get('source') === 'curseforge') return curseforge.versions(p.id);
  const loaders = PACK_LOADERS.map((l) => l.modrinth);
  const list = await mrJson(`${MODRINTH}/project/${encodeURIComponent(p.id)}/version?loaders=${encodeURIComponent(JSON.stringify(loaders))}`);
  // Only builds for one loader we run. Some packs tag a build with several loaders or name a different one, and the
  // .mrpack decides in the end, so those are left out instead of guessed at.
  const usable = list.filter((v) => {
    const tagged = (v.loaders || []).filter((l) => loaders.includes(l));
    if (tagged.length !== 1 || (v.loaders || []).includes('quilt')) return false;
    const named = `${v.name} ${v.version_number}`.toLowerCase();
    const others = { fabric: /forge|quilt/, forge: /neo ?forge|fabric|quilt/, neoforge: /(?<!neo ?)forge|fabric|quilt/ };
    return !others[tagged[0]].test(named);
  });
  return usable.slice(0, 30).map((v) => {
    const loader = v.loaders.find((l) => loaders.includes(l));
    return { id: v.id, name: v.name, number: v.version_number, gameVersions: v.game_versions, published: v.date_published, type: v.version_type, loader: PACK_LOADERS.find((l) => l.modrinth === loader).label };
  });
});

/** Downloads and reads a modpack version: what to create, and the files to fetch. */
async function readModpack(versionId) {
  const v = await mrJson(`${MODRINTH}/version/${encodeURIComponent(versionId)}`);
  const file = (v.files || []).find((f) => f.primary && f.filename.endsWith('.mrpack')) || (v.files || []).find((f) => f.filename.endsWith('.mrpack'));
  if (!file) throw httpError(400, "That modpack version has no .mrpack file, so it can't be installed automatically.");
  const project = await mrJson(`${MODRINTH}/project/${encodeURIComponent(v.project_id)}`);
  const tmp = path.join(DATA, 'cache', `modpack-${crypto.randomBytes(5).toString('hex')}.mrpack`);
  await fsp.mkdir(path.dirname(tmp), { recursive: true });
  // SSRF guard: modpack files come from Modrinth's CDN or the pack's own repo (GitHub/GitLab releases).
  // The list already exists for the index files — reuse it for the .mrpack download.
  const packUrl = new URL(file.url);
  if (packUrl.protocol !== 'https:' || !PACK_HOSTS.includes(packUrl.hostname)) throw httpError(502, 'That modpack file comes from an unexpected address.');
  const res = await fetch(file.url, { headers: MR_HEADERS, signal: AbortSignal.timeout(300000) });
  if (!res.ok) throw httpError(502, `Could not download the modpack (${res.status}).`);
  await fsp.writeFile(tmp, Buffer.from(await res.arrayBuffer()));
  const entries = await readZipEntries(tmp, ['modrinth.index.json']);
  if (!entries['modrinth.index.json']) throw httpError(400, "That file isn't a Modrinth modpack.");
  const index = JSON.parse(entries['modrinth.index.json'].toString('utf8'));
  const deps = index.dependencies || {};
  const loader = PACK_LOADERS.find((l) => deps[l.dep]);
  if (!loader) throw httpError(400, `This modpack uses ${Object.keys(deps).filter((k) => k !== 'minecraft').join(', ') || 'another loader'}. Tree Host installs Fabric, Forge and NeoForge modpacks.`);
  if (loader.type === 'forge' && !versionAtLeast(deps.minecraft, [1, 12, 2])) throw httpError(400, 'This modpack is for a Forge version older than Minecraft 1.12.2, which Tree Host does not run.');
  return { tmp, index, type: loader.type, minecraft: deps.minecraft, loader: deps[loader.dep], title: project.title, slug: project.slug, icon: project.icon_url || null, versionNumber: v.version_number, versionId: v.id };
}

/** Puts a CurseForge pack's files on a server, and remembers any mods its authors block, to show them in the Mods tab. */
async function installCurseForgePack(inst, pack) {
  const r = await curseforge.installPack(inst, pack, path.join(DATA, 'cache'));
  if (inst.cfg.modpack) {
    inst.cfg.modpack.blocked = r.blocked;
    manager.save();
    inst.emitStatus();
  }
  const blockedNote = r.blocked.length ? ` ${r.blocked.length} mod${r.blocked.length === 1 ? ' needs' : 's need'} a manual upload: see the Mods tab.` : '';
  inst.sysLog(`Modpack ${pack.title} installed${r.fromServerPack ? ' from its server pack' : ` (${r.files} files)`}.${blockedNote} ${inst.status === 'stopped' ? 'Press Start to play.' : `Press Start once ${inst.provider.label} has finished installing.`}`);
  inst.logActivity('deploy', 'Tree Host', `installed the modpack ${pack.title} ${pack.versionNumber}`);
}

/** Refuses a modpack jar with known Minecraft malware in it (src/jarscan.js). */
async function rejectInfectedJar(inst, file, buf) {
  if (!file.toLowerCase().endsWith('.jar')) return;
  const tmp = path.join(DATA, 'cache', `scan-${crypto.randomBytes(5).toString('hex')}.jar`);
  await fsp.mkdir(path.dirname(tmp), { recursive: true });
  await fsp.writeFile(tmp, buf);
  try {
    const r = await scanJar(tmp).catch(() => ({ infected: false }));
    if (!r.infected) return;
    inst.logActivity('security', 'Tree Host', `blocked the modpack jar ${path.basename(file)}: it contains ${r.family} malware`);
    throw new Error(`${path.basename(file)} contains code from known Minecraft malware (${r.family}), so the modpack was not installed.`);
  } finally {
    await fsp.rm(tmp, { force: true }).catch(() => {});
  }
}

/** Puts a modpack's files on a server (runs in the background after the server is created). */
async function installModpackFiles(inst, pack) {
  const marked = (pack.index.files || []).filter((f) => !f.env || f.env.server !== 'unsupported');
  const { keep: files, skipped } = await modrinth.withoutClientOnlyMods(marked);
  inst.sysLog(`Installing the modpack ${pack.title} ${pack.versionNumber}: ${files.length} files...`);
  if (skipped.length) inst.sysLog(`Left out ${skipped.length} client-only mod${skipped.length === 1 ? '' : 's'}, which players keep on their own computers: ${skipped.join(', ')}.`);
  let done = 0;
  let total = 0;
  for (const f of files) {
    const dest = path.resolve(inst.dir, f.path);
    if (!dest.startsWith(path.resolve(inst.dir) + path.sep)) throw new Error(`Unsafe path in the modpack: ${f.path}`);
    const url = (f.downloads || []).find((u) => {
      try {
        return PACK_HOSTS.includes(new URL(u).hostname);
      } catch {
        return false;
      }
    });
    if (!url) {
      inst.sysLog(`Skipped ${f.path}: it isn't hosted on a trusted site.`);
      continue;
    }
    const r = await fetch(url, { headers: MR_HEADERS, signal: AbortSignal.timeout(180000) });
    if (!r.ok) throw new Error(`Could not download ${path.basename(f.path)} (${r.status}).`);
    const buf = Buffer.from(await r.arrayBuffer());
    if (f.hashes && f.hashes.sha1 && crypto.createHash('sha1').update(buf).digest('hex') !== f.hashes.sha1) throw new Error(`${path.basename(f.path)} didn't match its checksum.`);
    total += buf.length;
    await rejectInfectedJar(inst, f.path, buf);
    if (total > 4 * 1024 ** 3) throw new Error('The modpack is too big (over 4 GB).');
    await fsp.mkdir(path.dirname(dest), { recursive: true });
    await fsp.writeFile(dest, buf);
    done++;
    if (done % 10 === 0 || done === files.length) inst.sysLog(`Modpack: ${done} of ${files.length} files`);
  }
  // Configs and other files the pack ships (overrides/ for everyone, server-overrides/ for servers).
  const tmpDir = `${pack.tmp}-x`;
  try {
    await extractZip(pack.tmp, tmpDir);
    for (const sub of ['overrides', 'server-overrides']) {
      const from = path.join(tmpDir, sub);
      if (await fsp.stat(from).then(() => true, () => false)) await curseforge.copyPackFiles(inst, from, inst.dir);
    }
  } finally {
    await fsp.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
    await fsp.rm(pack.tmp, { force: true }).catch(() => {});
  }
  // A loader with an installer (Forge, NeoForge) can still be installing, and Start does nothing until it finishes.
  inst.sysLog(`Modpack ${pack.title} installed (${done} files). ${inst.status === 'stopped' ? 'Press Start to play.' : `Press Start once ${inst.provider.label} has finished installing.`}`);
  inst.logActivity('deploy', 'Tree Host', `installed the modpack ${pack.title} ${pack.versionNumber}`);
}

// ---------- Bedrock crossplay: Geyser + Floodgate, installed in one click ----------

// On a proxy (Velocity, Waterfall, BungeeCord) Geyser goes on the proxy, so Bedrock players reach every server behind it.
const GEYSER_DL = 'https://download.geysermc.org/v2/projects';
const GEYSER = {
  bukkit: { 'Geyser-Spigot.jar': `${GEYSER_DL}/geyser/versions/latest/builds/latest/downloads/spigot`, 'floodgate-spigot.jar': `${GEYSER_DL}/floodgate/versions/latest/builds/latest/downloads/spigot` },
  velocity: { 'Geyser-Velocity.jar': `${GEYSER_DL}/geyser/versions/latest/builds/latest/downloads/velocity`, 'floodgate-velocity.jar': `${GEYSER_DL}/floodgate/versions/latest/builds/latest/downloads/velocity` },
  bungee: { 'Geyser-BungeeCord.jar': `${GEYSER_DL}/geyser/versions/latest/builds/latest/downloads/bungeecord`, 'floodgate-bungee.jar': `${GEYSER_DL}/floodgate/versions/latest/builds/latest/downloads/bungee` },
};
const geyserCache = path.join(DATA, 'cache', 'geyser');

/** The latest Geyser and Floodgate for a platform, downloaded at most once a day and shared by every server. */
async function geyserJars(family, log) {
  await fsp.mkdir(geyserCache, { recursive: true });
  const out = {};
  for (const [name, url] of Object.entries(GEYSER[family])) {
    const file = path.join(geyserCache, name);
    const st = await fsp.stat(file).catch(() => null);
    if (!st || Date.now() - st.mtimeMs > 86400000) {
      log(`Downloading ${name.replace('.jar', '')}...`);
      const res = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(180000) });
      if (!res.ok) throw httpError(502, `Could not download ${name} (HTTP ${res.status}). Try again in a minute.`);
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length < 100000 || buf[0] !== 0x50 || buf[1] !== 0x4b) throw httpError(502, `The ${name} download looks broken. Try again in a minute.`);
      await fsp.writeFile(`${file}.tmp`, buf);
      await fsp.rename(`${file}.tmp`, file);
    }
    out[name] = file;
  }
  return out;
}

route('POST', '/api/servers/:id/bedrock', async (req, res, p) => {
  const inst = getFor(req, p.id, 'plugins');
  const family = inst.provider.family;
  if (!GEYSER[family]) throw httpError(400, 'Bedrock crossplay works on Paper, Purpur, Folia and Spigot servers, and on Velocity, Waterfall and BungeeCord proxies.');
  if (family === 'bukkit' && !versionAtLeast(inst.cfg.version, [1, 16, 5])) throw httpError(400, 'Geyser needs Minecraft 1.16.5 or newer.');
  const { enabled } = await readJson(req);
  if (enabled && proxyOf(inst)) throw httpError(400, 'This server is behind your proxy: turn Bedrock crossplay on for the proxy instead, and Bedrock players reach every server in the network.');
  const dir = path.join(inst.dir, inst.pluginDirName);
  if (enabled) {
    const jars = await geyserJars(family, (m) => inst.sysLog(m));
    await fsp.mkdir(dir, { recursive: true });
    for (const [name, file] of Object.entries(jars)) await fsp.copyFile(file, path.join(dir, name));
    inst.cfg.bedrock = true;
    await inst.applyBedrock();
    inst.sysLog(`Bedrock crossplay is on: phones, consoles and Windows players join with the same address (port ${inst.cfg.port}).${inst.proc ? ' Restart the server to start it.' : ''}`);
  } else {
    for (const name of Object.keys(GEYSER[family])) await fsp.rm(path.join(dir, name), { force: true }).catch(() => {});
    inst.cfg.bedrock = false;
    inst.sysLog(`Bedrock crossplay is off.${inst.proc ? ' Restart the server to finish.' : ''}`);
  }
  manager.save();
  inst.logActivity('server', who(req), enabled ? 'turned on Bedrock crossplay (Geyser + Floodgate)' : 'turned off Bedrock crossplay');
  inst.emitStatus();
  return { ...inst.toJSON(), restartNeeded: !!inst.proc };
});

// ---------- people the owner shares a server with ----------

route('POST', '/api/servers/:id/members', async (req, res, p) => {
  const inst = getFor(req, p.id);
  if (TEAM && inst.cfg.owner !== req.user.id && !can(req.user, 'servers.edit')) throw httpError(403, 'Only the owner can share this server.');
  const b = await readJson(req);
  if (!MEMBER_ROLES[b.role]) throw httpError(400, 'Pick a role: Co-owner, Helper or Viewer.');
  const who2 = String(b.user || '').trim().toLowerCase();
  const user = auth.users.find((u) => u.username.toLowerCase() === who2 || (u.email && u.email === who2));
  if (!user) throw httpError(404, `No Tree Host account called "${b.user}". They need to sign up first (it's free).`);
  if (user.id === inst.cfg.owner) throw httpError(400, "That's the owner.");
  inst.cfg.members = (inst.cfg.members || []).filter((m) => auth.userById(m.userId));
  const existing = inst.cfg.members.find((m) => m.userId === user.id);
  if (!existing && inst.cfg.members.length >= 20) throw httpError(400, 'A server can be shared with up to 20 people.');
  if (existing) existing.role = b.role;
  else inst.cfg.members.push({ userId: user.id, role: b.role, addedAt: Date.now(), addedBy: req.user.id });
  manager.save();
  inst.emitStatus();
  inst.logActivity('server', who(req), `${existing ? 'changed' : 'shared the server with'} ${user.username} (${MEMBER_ROLES[b.role].label})`);
  if (!existing) {
    await moderation.message(user.id, {
      title: `${req.user.username} shared "${inst.cfg.name}" with you`,
      body: `You're now a ${MEMBER_ROLES[b.role].label} on ${inst.cfg.name}. Find it in your server list on the dashboard.`,
      kind: 'message',
      from: req.user.username,
    }).catch(() => {});
  }
  return inst.toJSON();
});

route('DELETE', '/api/servers/:id/members/:uid', async (req, res, p) => {
  const inst = getFor(req, p.id);
  const self = p.uid === req.user.id;
  if (TEAM && !self && inst.cfg.owner !== req.user.id && !can(req.user, 'servers.edit')) throw httpError(403, 'Only the owner can change who has access.');
  const before = (inst.cfg.members || []).length;
  inst.cfg.members = (inst.cfg.members || []).filter((m) => m.userId !== p.uid);
  if (inst.cfg.members.length === before) throw httpError(404, 'That person has no access to this server.');
  manager.save();
  inst.emitStatus();
  inst.logActivity('server', who(req), self ? 'left the server' : `removed ${manager.ownerName(p.uid) || 'someone'}'s access`);
  return { ok: true };
});

// ---------- SFTP (FileZilla, WinSCP): SFTPGo asks us who may log in (src/sftp.js, deploy/sftp-setup.sh) ----------

const SFTP_SECRET = env('SFTP_SECRET', '') || '';
const SFTP_HOST = env('SFTP_HOST', '') || (PUBLIC_URL ? `sftp.${new URL(PUBLIC_URL).hostname}` : 'localhost');
const SFTP_PORT = Number(env('SFTP_PORT', 2022)) || 2022;
const sftpOn = () => TEAM && !!SFTP_SECRET;
const sftpFailures = new sftp.FailureCounter();
const sftpPasswordResets = new Map(); // user id -> times they made a new SFTP password (10 per 15 minutes)
const sftpLoginsLogged = new Map(); // `${server}\0${user}` -> when the last "signed in over SFTP" line was written
const sftpEvents = new sftp.EventBatcher((inst, by, text) => inst.logActivity('server', by, text));

/**
 * The internal routes answer only SFTPGo: straight from this machine (not through Caddy, which adds
 * X-Forwarded-For and refuses /api/internal/ anyway), with the secret from /etc/tree-host.env. Anyone else gets 404.
 */
function sftpCaller(req, q) {
  const a = req.socket.remoteAddress || '';
  const local = a === '127.0.0.1' || a === '::1' || a === '::ffff:127.0.0.1';
  const key = Buffer.from(String(q.get('key') || ''));
  const secret = Buffer.from(SFTP_SECRET);
  const keyOk = key.length === secret.length && crypto.timingSafeEqual(key, secret);
  if (!sftpOn() || !local || req.headers['x-forwarded-for'] || req.headers['cf-connecting-ip'] || !keyOk) throw httpError(404, 'Not found');
}

/** 'write', 'read' or null: the same rules as the Files tab (permissionError), and anyone who can see it may read. */
function sftpAccess(user, inst) {
  if (!canView(user, inst) || (inst.cfg.isSharedDemo && !rbac.isStaff(user))) return null;
  return permissionError(user, 'files', inst) ? 'read' : 'write';
}

/** Why someone who may open the server still can't log in right now (suspended, unpaid...), or null. */
function sftpRefusal(user, inst) {
  if (user.disabled || user.restriction) return `the account ${user.username} is ${user.restriction ? user.restriction.type : 'disabled'}`;
  if (rbac.isStaff(user)) return null; // staff look into suspended servers too
  if (inst.cfg.moderation) return `the server is ${inst.cfg.moderation.type} (action ${inst.cfg.moderation.actionId})`;
  if (inst.cfg.suspended) return `the server's plan is ${inst.cfg.suspended === 'canceled' ? 'canceled' : 'unpaid'}`;
  const owner = inst.cfg.owner ? auth.userById(inst.cfg.owner) : null;
  if (owner && owner.restriction) return `the account that owns the server is ${owner.restriction.type}`;
  return null;
}

route('POST', '/api/internal/sftp-auth', async (req, res, p, q) => {
  sftpCaller(req, q);
  const b = await readJson(req, 64 * 1024);
  if (b.probe) return { probe: true }; // deploy/doctor.sh: never counts as a failed login
  const ip = String(b.ip || '').slice(0, 64) || 'unknown';
  const refuse = (status) => {
    res.writeHead(status, { 'Content-Type': 'application/json' }).end('{"username":""}');
    return HANDLED;
  };
  if (auth.isBlocked(ip)) return refuse(403);
  const r = await sftp.authorize(b, {
    findUser: (login) => auth.findByLogin(login),
    getServer: (id) => manager.instances.get(id) || null, // manager.get() throws a 404 for unknown ids
    verify: verifyPassword,
    access: sftpAccess,
    refusal: sftpRefusal,
    limitBytes: (inst) => {
      const plan = inst.isCustomer ? manager.planInfo(inst) : null;
      return plan && plan.diskGb ? plan.diskGb * 1024 ** 3 : 0;
    },
    diskUsed: (inst) => instSafety.dirSize(inst.dir),
  });
  if (!r.ok) {
    if (r.wrongPassword) {
      auth.recordFailure([`sftp:${ip}`], ip, 'sftp'); // Security dashboard: failed sign-ins by kind
      if (sftpFailures.record(ip, b.username, b.password) && !auth.isBlocked(ip)) {
        auth.blockIp(ip, `auto: ${sftp.FAIL_LIMIT} wrong SFTP passwords in 10 minutes`, null, sftp.BLOCK_HOURS);
        console.log(`[Tree Host] SFTP: blocked ${ip} for ${sftp.BLOCK_HOURS} hour after ${sftp.FAIL_LIMIT} wrong passwords`);
      }
    }
    return refuse(r.wrongPassword ? 401 : 403);
  }
  sftpFailures.clear(ip);
  // FileZilla opens several connections a session: one activity line per person and server every 10 minutes.
  const key = `${r.inst.cfg.id}\0${r.account.id}`;
  if (Date.now() - (sftpLoginsLogged.get(key) || 0) > 10 * 60000) {
    sftpLoginsLogged.set(key, Date.now());
    r.inst.logActivity('server', r.account.username, `signed in over SFTP${r.write ? '' : ' (read-only)'} from ${ip}`);
  }
  return r.user;
}, { public: true });

route('POST', '/api/internal/sftp-event', async (req, res, p, q) => {
  sftpCaller(req, q);
  const b = await readJson(req, 64 * 1024);
  const parsed = sftp.parseUsername(b.username);
  const inst = parsed && manager.instances.get(parsed.serverId);
  const account = parsed && auth.findByLogin(parsed.login);
  // status 1 = done; 2 = failed, 3 = over the disk quota (nothing changed, so nothing to log)
  if (inst && account && Number(b.status) === 1) {
    const file = b.action === 'rename' ? `${b.virtual_path} to ${b.virtual_target_path}` : b.virtual_path;
    sftpEvents.add(inst, account.username, String(b.action || ''), String(file || '').slice(0, 300));
  }
  return { ok: true };
}, { public: true });

/** What the SFTP card in a server's Settings shows: where to connect, the login name, and read or read-write. */
route('GET', '/api/servers/:id/sftp', (req, res, p) => {
  const inst = getFor(req, p.id);
  const user = req.user;
  return {
    enabled: sftpOn() && !user.local,
    host: SFTP_HOST,
    port: SFTP_PORT,
    username: `${user.username}.${inst.cfg.id}`,
    access: sftpOn() ? sftpAccess(user, inst) : null,
    hasPassword: !!(user.sftp && user.sftp.passHash),
    passwordSetAt: (user.sftp && user.sftp.setAt) || null,
  };
});

/** A new SFTP password for the account (all its servers), shown once. Doing it again replaces the old one. */
route('POST', '/api/account/sftp-password', async (req) => {
  if (!sftpOn() || req.user.local) throw httpError(400, 'SFTP is not available on this Tree Host.');
  const recent = (sftpPasswordResets.get(req.user.id) || []).filter((t) => Date.now() - t < 15 * 60000);
  if (recent.length >= 10) throw httpError(429, 'That was a lot of new SFTP passwords. Wait a few minutes and try again.');
  sftpPasswordResets.set(req.user.id, [...recent, Date.now()]);
  const password = sftp.newPassword();
  req.user.sftp = { passHash: await hashPassword(password), setAt: Date.now() };
  await auth.save();
  return { password, setAt: req.user.sftp.setAt };
});

// FileZilla from Tree Host (src/downloads.js): the official installers, kept in <data>/downloads/filezilla/.
const FILEZILLA_DIR = path.join(DATA, 'downloads', 'filezilla');
route('GET', '/api/downloads/filezilla', async () => ({ installers: await downloads.listInstallers(FILEZILLA_DIR) }));
route('GET', '/api/downloads/filezilla/:platform', async (req, res, p) => {
  // Only files the listing offers (matched by name in that folder): no path tricks.
  const it = (await downloads.listInstallers(FILEZILLA_DIR)).find((x) => x.id === p.platform);
  if (!it) throw httpError(404, "That FileZilla download isn't on Tree Host yet. Get it from filezilla-project.org instead.");
  res.writeHead(200, {
    'Content-Type': 'application/octet-stream',
    'Content-Length': it.size,
    'Content-Disposition': `attachment; filename="${it.file}"`,
    'Cache-Control': 'private, max-age=86400',
  });
  fs.createReadStream(path.join(FILEZILLA_DIR, it.file)).on('error', () => res.destroy()).pipe(res);
  return HANDLED;
});

/** Turns SFTP off for the account: the password stops working at the next login. */
route('DELETE', '/api/account/sftp-password', async (req) => {
  delete req.user.sftp;
  await auth.save();
  return { ok: true };
});

// ---------- MOTD (the message under the server's name in the server list) ----------

/** The owner's own Discord webhook for this server (src/server-webhooks.js). */
route('PUT', '/api/servers/:id/webhook', async (req, res, p) => {
  const inst = getFor(req, p.id, 'settings');
  const b = await readJson(req);
  const r = await serverWebhooks.setWebhook(inst, b.url);
  manager.save();
  inst.logActivity('server', who(req), r.connected ? 'connected a Discord channel to this server' : 'disconnected the Discord channel from this server');
  return r;
});
route('GET', '/api/servers/:id/share', (req, res, p) => {
  const inst = getFor(req, p.id, 'settings');
  const on = !!(inst.cfg.share && inst.cfg.share.token);
  return { enabled: on, url: on ? `${siteUrl(req)}/s/${inst.cfg.id}/${inst.cfg.share.token}` : null };
}); // getFor(..., 'settings') is the check, as for turning it on and off: owners have no servers.edit (that's staff, on anyone's server)

/** Shareable player-metrics link (src/share.js): enable (or re-show) and the public read. */
route('POST', '/api/servers/:id/share', (req, res, p) => {
  const inst = getFor(req, p.id, 'settings');
  const link = share.enable(inst);
  manager.save();
  publicListCache = null; // the server list's View stats button
  inst.logActivity('server', who(req), 'turned on the shareable stats page');
  return { ok: true, url: `${siteUrl(req)}${link}` };
});
route('DELETE', '/api/servers/:id/share', (req, res, p) => {
  const inst = getFor(req, p.id, 'settings');
  share.disable(inst);
  manager.save();
  publicListCache = null;
  inst.logActivity('server', who(req), 'turned off the shareable stats page');
  return { ok: true };
});
route('GET', '/api/public/share/:id/:token', (req, res, p) => {
  const inst = manager.instances.get(p.id);
  if (!share.check(inst, p.id, p.token)) throw httpError(404, 'This page does not exist or sharing was turned off.');
  return share.publicStats(inst);
}, { public: true });

route('POST', '/api/servers/:id/webhook/test', async (req, res, p) => {
  const inst = getFor(req, p.id, 'settings');
  if (!inst.cfg.serverWebhook) throw httpError(400, 'Add a webhook link first.');
  const r = await serverWebhooks.notify(inst, 'test', 'Notifications for this server are working. This is what a crash, a restart or a backup will look like.', {
    panelUrl: `${publicUrl()}/dashboard#server/${inst.cfg.id}`,
  });
  if (!r.ok) throw httpError(r.gone ? 400 : 502, r.message);
  return { ok: true };
});

route('PUT', '/api/servers/:id/motd', async (req, res, p) => {
  const inst = getFor(req, p.id, 'settings');
  const b = await readJson(req);
  inst.cfg.motd = b.clear ? null : MOTD.normalize(b);
  manager.save();
  // Paper/Spigot servers with the Tree Host plugin show it right away; the others on their next start.
  const live = !!inst.proc && manager.protectedPlugin(inst);
  await syncStaffPlugin(inst).catch(() => {});
  if (!inst.proc) await inst.prepareConfigFiles().catch(() => {});
  inst.logActivity('server', who(req), b.clear ? 'reset the MOTD' : `changed the MOTD${inst.cfg.motd.animated ? ` (animated, ${inst.cfg.motd.frames.length} frames)` : ''}`);
  inst.emitStatus();
  return { ...inst.toJSON(), motdLive: live, motdAnimates: manager.protectedPlugin(inst) };
});

// ---------- custom addresses (the owner's own domain instead of Tree Host's address) ----------

const dnsp = require('dns').promises;
const net = require('net');
const OWN_DOMAINS = ['treehost.online'];

function cleanDomain(input) {
  let d = String(input || '').trim().toLowerCase().replace(/^[a-z]+:\/\//, '').replace(/[/:].*$/, '').replace(/\.$/, '');
  if (!d) return '';
  if (d.length > 200 || !/^(?=.{4,200}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(d)) throw httpError(400, 'Enter a domain like play.yourserver.com (no http://, no port).');
  if (OWN_DOMAINS.some((o) => d === o || d.endsWith(`.${o}`))) throw httpError(400, "That's a Tree Host address. Use a domain you own.");
  return d;
}

/** Automatic play subdomain (feature: every server gets <slug>.play.<domain> for free):
 *  the wildcard DNS *.play.<game domain> points at Tree Host, so each server only needs the right
 *  SRV record — which we can check the same way checkDomain() does. Zero customer DNS work. */
function subdomainFor(inst) {
  const gameHost = manager.gameHost;
  if (!gameHost || net.isIP(gameHost) || gameHost === 'localhost') return null;
  const base = gameHost.replace(/^[^.]+\./, ''); // play.treehost.online -> treehost.online
  if (!base) return null;
  return `${inst.cfg.id.split('-')[0] || inst.cfg.id}.play.${base}`;
}

async function checkSubdomain(inst) {
  const host = subdomainFor(inst);
  if (!host) return { ok: false, message: 'Subdomains need a public game domain (TREEHOST_GAME_HOST), not an IP or localhost.' };
  const gameHost = manager.gameHost;
  const port = inst.cfg.port;
  const ours = new Set(await dnsp.resolve4(gameHost).catch(() => []));
  const pointsHere = async (name) => name.toLowerCase() === gameHost.toLowerCase() || (await dnsp.resolve4(name).catch(() => [])).some((ip) => ours.has(ip));
  const srv = await dnsp.resolveSrv(`_minecraft._tcp.${host}`).catch(() => []);
  for (const r of srv) if (r.port === port && (await pointsHere(r.name))) return { ok: true };
  if (port === 25565 && (await pointsHere(host))) return { ok: true };
  // The wildcard A record exists (any *.play resolves); the SRV record is ours to write. Tree Host
  // checks whether the wildcard already covers this host.
  const a = await dnsp.resolve4(host).catch(() => []);
  if (a.some((ip) => ours.has(ip)) && port === 25565) return { ok: true };
  return { ok: false, message: `The wildcard DNS for *.play.${base.replace(/^play\./, '')} isn't set up on this Tree Host yet (or this server uses a non-default port). Staff can add the SRV record.` };
}

/** The DNS records the owner adds at their domain provider so players can join with their own address. */
manager.domainRecords = (inst) => {
  const d = inst.cfg.customDomain;
  const host = manager.gameHost || 'play.treehost.online';
  if (!d) return [];
  const port = inst.cfg.port;
  const records = [];
  // If the game host is a bare IP, the domain itself gets an A record and the SRV record points at it.
  const target = net.isIP(host) ? d.host : host;
  if (net.isIP(host)) records.push({ type: 'A', name: d.host, value: host, note: 'Points your domain at the Tree Host machine.' });
  if (port === 25565 && !net.isIP(host)) records.push({ type: 'CNAME', name: d.host, value: host, note: 'Your server uses the default port, so this one record is enough.' });
  else records.push({ type: 'SRV', name: `_minecraft._tcp.${d.host}`, value: `0 5 ${port} ${target}`, priority: 0, weight: 5, port, target, note: 'Tells Minecraft which port to use, so players can type just your domain.' });
  return records;
};

/** Checks the owner's DNS: does their domain lead Minecraft to this server? */
async function checkDomain(inst) {
  const host = inst.cfg.customDomain.host;
  const gameHost = manager.gameHost;
  if (!gameHost || gameHost === 'localhost') return { ok: false, message: 'This Tree Host has no public game address yet, so custom domains can\'t be checked here.' };
  const port = inst.cfg.port;
  const ours = new Set(net.isIP(gameHost) ? [gameHost] : await dnsp.resolve4(gameHost).catch(() => []));
  const pointsHere = async (name) => name.toLowerCase() === gameHost.toLowerCase() || (await dnsp.resolve4(name).catch(() => [])).some((ip) => ours.has(ip));
  const srv = await dnsp.resolveSrv(`_minecraft._tcp.${host}`).catch(() => []);
  for (const r of srv) if (r.port === port && (await pointsHere(r.name))) return { ok: true };
  if (port === 25565 && (await pointsHere(host))) return { ok: true };
  if (srv.length) return { ok: false, message: `Found an SRV record, but it points to ${srv[0].name} port ${srv[0].port}. It should point to ${net.isIP(gameHost) ? host : gameHost} port ${port}.` };
  if (await pointsHere(host)) return { ok: false, message: `${host} points at Tree Host, but your server uses port ${port}, so the SRV record is needed too.` };
  return { ok: false, message: `No record found for ${host} yet. DNS changes usually take a few minutes (sometimes up to an hour). Check again later.` };
}

/** Automatic play subdomain (feature): <slug>.play.<domain>. GET returns the current address and
 *  whether it verifies; POST re-checks. The address is stored like a custom domain (verified flag)
 *  so the header shows it as a join address once DNS checks out. */
route('GET', '/api/servers/:id/subdomain', async (req, res, p) => {
  const inst = getFor(req, p.id);
  const host = subdomainFor(inst);
  if (!host) return { host: null, verified: false, message: 'Subdomains need a public game domain on this Tree Host.' };
  const cfg = inst.cfg.playSubdomain || {};
  return { host, verified: !!cfg.verified, checkedAt: cfg.checkedAt || null, message: cfg.message || null };
});
route('POST', '/api/servers/:id/subdomain/check', async (req, res, p) => {
  const inst = getFor(req, p.id, 'settings');
  const host = subdomainFor(inst);
  if (!host) throw httpError(400, 'Subdomains need a public game domain on this Tree Host.');
  const r = await checkSubdomain(inst).catch((e) => ({ ok: false, message: e.message }));
  const was = inst.cfg.playSubdomain && inst.cfg.playSubdomain.verified;
  inst.cfg.playSubdomain = { verified: r.ok, checkedAt: Date.now(), message: r.ok ? '' : r.message };
  inst.cfg.playSubdomainHost = host;
  manager.save();
  if (r.ok && !was) inst.sysLog(`Players can now join with ${host}.`);
  inst.emitStatus();
  return { host, ...inst.cfg.playSubdomain };
});

route('PUT', '/api/servers/:id/domain', async (req, res, p) => {
  const inst = getFor(req, p.id, 'settings');
  const host = cleanDomain((await readJson(req)).domain);
  if (!host) {
    inst.cfg.customDomain = null;
    manager.save();
    inst.emitStatus();
    return inst.toJSON();
  }
  const taken = [...manager.instances.values()].find((i) => i !== inst && i.cfg.customDomain && i.cfg.customDomain.host === host);
  if (taken) throw httpError(400, 'Another server already uses that domain.');
  inst.cfg.customDomain = { host, verified: false, addedAt: Date.now(), checkedAt: null, message: '' };
  const r = await checkDomain(inst).catch((e) => ({ ok: false, message: e.message }));
  Object.assign(inst.cfg.customDomain, { verified: r.ok, checkedAt: Date.now(), message: r.ok ? '' : r.message });
  manager.save();
  inst.logActivity('server', who(req), `set the custom address ${host}`);
  inst.emitStatus();
  return inst.toJSON();
});
route('POST', '/api/servers/:id/domain/check', async (req, res, p) => {
  const inst = getFor(req, p.id, 'settings');
  if (!inst.cfg.customDomain) throw httpError(400, 'Add your domain first.');
  const r = await checkDomain(inst).catch((e) => ({ ok: false, message: e.message }));
  const was = inst.cfg.customDomain.verified;
  Object.assign(inst.cfg.customDomain, { verified: r.ok, checkedAt: Date.now(), message: r.ok ? '' : r.message });
  manager.save();
  if (r.ok && !was) inst.sysLog(`Players can now join with ${inst.cfg.customDomain.host}.`);
  inst.emitStatus();
  return inst.toJSON();
});

// ---------- the public server list (servers whose owner turned it on) ----------

const LISTING_TAGS = ['Survival', 'SMP', 'Creative', 'Modded', 'PvP', 'Minigames', 'Skyblock', 'Roleplay', 'Factions', 'Economy', 'Parkour', 'Hardcore', 'Vanilla', 'Network'];

route('PUT', '/api/servers/:id/listing', async (req, res, p) => {
  const inst = getFor(req, p.id, 'settings');
  const b = await readJson(req);
  const discord = String(b.discord || '').trim();
  if (discord && !/^https:\/\/(discord\.gg|discord\.com\/invite)\/[\w-]{2,40}$/.test(discord)) throw httpError(400, 'The Discord link should look like https://discord.gg/abc123.');
  const website = String(b.website || '').trim();
  if (website && !/^https:\/\/[^\s"<>]{4,200}$/.test(website)) throw httpError(400, 'The website should start with https://.');
  inst.cfg.listing = {
    public: !!b.public,
    description: String(b.description || '').replace(/\s+/g, ' ').trim().slice(0, 200),
    tags: [...new Set((Array.isArray(b.tags) ? b.tags : []).filter((t) => LISTING_TAGS.includes(t)))].slice(0, 4),
    discord,
    website,
    since: (inst.cfg.listing && inst.cfg.listing.since) || (b.public ? Date.now() : null),
  };
  manager.save();
  publicListCache = null;
  inst.logActivity('server', who(req), b.public ? 'listed the server on the public server list' : 'updated the server list settings');
  inst.emitStatus();
  return inst.toJSON();
});

/** Servers shown on the public list: listed by their owner, with an active plan, not suspended or banned. */
function listedServers() {
  return [...manager.instances.values()].filter((i) => {
    if (!i.cfg.listing || !i.cfg.listing.public || i.cfg.moderation || i.cfg.suspended) return false;
    const owner = auth.userById(i.cfg.owner);
    if (TEAM && (!owner || owner.restriction)) return false;
    const plan = manager.planInfo(i);
    return !TEAM || !i.isCustomer || (plan && plan.usable);
  });
}

function maxPlayers(inst) {
  try {
    const m = /^max-players=(\d+)/m.exec(fs.readFileSync(path.join(inst.dir, 'server.properties'), 'utf8'));
    return m ? Number(m[1]) : null;
  } catch {
    return null;
  }
}

let publicListCache = null;
route('GET', '/api/public/servers', () => {
  if (publicListCache && Date.now() - publicListCache.at < 15000) return publicListCache.data;
  const data = {
    tags: LISTING_TAGS,
    servers: listedServers().map((i) => {
      const j = i.toJSON();
      const online = alive(i) && i.status === 'running';
      return {
        id: j.id,
        name: j.name,
        icon: j.icon ? `/api/public/servers/${encodeURIComponent(j.id)}/icon?v=${j.icon}` : null,
        description: i.cfg.listing.description,
        tags: i.cfg.listing.tags,
        discord: i.cfg.listing.discord || null,
        website: i.cfg.listing.website || null,
        // The owner turned on the public stats page (Settings): the list links to it.
        statsUrl: i.cfg.share && i.cfg.share.token ? `/s/${encodeURIComponent(i.cfg.id)}/${i.cfg.share.token}` : null,
        software: j.typeLabel,
        version: j.version,
        kind: j.kind,
        address: i.cfg.isDemo ? null : j.publicAddress || null,
        demo: !!i.cfg.isDemo,
        online,
        players: online ? (j.players || []).length : 0,
        maxPlayers: maxPlayers(i),
        listedSince: i.cfg.listing.since || null,
        // The owner's creator role (YouTuber, Streamer...) for the badge on their card, or false.
        creator: TEAM && CREATOR_ROLES.includes((auth.userById(i.cfg.owner) || {}).role) ? rbac.role(auth.userById(i.cfg.owner).role).label : false,
        featured: TEAM && !rbac.isStaff(auth.userById(i.cfg.owner)) && rbac.can(auth.userById(i.cfg.owner), 'creator.featured'),
      };
    }),
  };
  publicListCache = { at: Date.now(), data };
  return data;
}, { public: true });

route('GET', '/api/public/servers/:id/icon', async (req, res, p) => {
  const inst = listedServers().find((i) => i.cfg.id === p.id);
  const data = inst ? await fsp.readFile(path.join(inst.dir, 'server-icon.png')).catch(() => null) : null;
  if (!data) throw httpError(404, 'No icon.');
  res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=86400', 'X-Content-Type-Options': 'nosniff' });
  res.end(data);
  return HANDLED;
}, { public: true });

// Server icon: server-icon.png (a 64x64 PNG) in the server folder, shown next to the server in Minecraft's server
// list. Paper, Spigot, Fabric, Vanilla, Velocity, BungeeCord and Waterfall all read it when they start.
function pngSize(buf) {
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (!buf || buf.length < 24 || sig.some((b, i) => buf[i] !== b) || buf.toString('latin1', 12, 16) !== 'IHDR') return null;
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}
route('GET', '/api/servers/:id/icon', async (req, res, p) => {
  const inst = getFor(req, p.id);
  const data = await fsp.readFile(path.join(inst.dir, 'server-icon.png')).catch(() => null);
  if (!data) throw httpError(404, 'This server has no icon.');
  res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'private, max-age=31536000', 'X-Content-Type-Options': 'nosniff' });
  res.end(data);
  return HANDLED;
});
route('PUT', '/api/servers/:id/icon', async (req, res, p) => {
  const inst = getFor(req, p.id, 'settings');
  const png = await readBytes(req, 512 * 1024);
  const size = pngSize(png);
  if (!size) throw httpError(400, 'The icon must be a PNG picture.');
  if (size.width !== 64 || size.height !== 64) throw httpError(400, `Minecraft needs the icon to be exactly 64×64 pixels (this one is ${size.width}×${size.height}).`);
  await fsp.mkdir(inst.dir, { recursive: true });
  await fsp.writeFile(path.join(inst.dir, 'server-icon.png'), png);
  inst.cfg.iconAt = Date.now();
  manager.save();
  inst.sysLog(`${who(req)} changed the server icon.${inst.proc ? ' Restart the server to show it in Minecraft.' : ''}`);
  inst.logActivity('server', who(req), 'changed the server icon');
  inst.emitStatus();
  return { ok: true, icon: inst.cfg.iconAt, restartNeeded: !!inst.proc };
});
route('DELETE', '/api/servers/:id/icon', async (req, res, p) => {
  const inst = getFor(req, p.id, 'settings');
  await fsp.unlink(path.join(inst.dir, 'server-icon.png')).catch(() => {});
  inst.cfg.iconAt = null;
  manager.save();
  inst.sysLog(`${who(req)} removed the server icon.`);
  inst.emitStatus();
  return { ok: true, restartNeeded: !!inst.proc };
});

route('GET', '/api/servers/:id/log', (req, res, p, q) => {
  const since = Number(q.get('since')) || 0;
  const inst = getFor(req, p.id);
  const logs = since ? inst.logs.filter((l) => l.s > since) : inst.logs;
  if (q.get('raw')) {
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Content-Disposition': `attachment; filename="${String(inst.cfg.name).replace(/[^\w-]+/g, '-')}.log"` });
    res.end(logs.map((l) => l.t).join('\n') + '\n');
    return HANDLED;
  }
  return { lines: logs };
});
route('POST', '/api/servers/:id/command', async (req, res, p) => {
  const inst = getFor(req, p.id, 'command');
  inst.command((await readJson(req)).command);
  // Demo funnel: a command run inside the shared demo server means the visitor is really trying it.
  if (inst.cfg.isDemo) { try { metrics.count('demoCommand'); } catch {} }
  return { ok: true };
});

route('GET', '/api/servers/:id/plugins', (req, res, p) => getFor(req, p.id).listPlugins());
route('POST', '/api/servers/:id/plugins', async (req, res, p, q) => ({
  file: await getFor(req, p.id, 'plugins').savePluginUpload(q.get('name'), req),
}));
route('POST', '/api/servers/:id/plugins/:file/toggle', async (req, res, p) => {
  await getFor(req, p.id, 'plugins').togglePlugin(p.file);
  return { ok: true };
});
route('DELETE', '/api/servers/:id/plugins/:file', async (req, res, p) => {
  await getFor(req, p.id, 'plugins').deletePlugin(p.file);
  return { ok: true };
});

// Deploy a plugin build (used by the Gradle/Maven task or curl with an API token).
route('POST', '/api/servers/:id/deploy', async (req, res, p, q) =>
  getFor(req, p.id, 'deploy').deployPlugin(q.get('name'), req, {
    restart: q.get('restart') !== '0',
    by: req.user.username,
  }),
);
route('POST', '/api/servers/:id/team-access', async (req, res, p) => {
  const { op } = await readJson(req);
  return { names: getFor(req, p.id, 'command').teamAccess({ op: !!op }) };
});

route('POST', '/api/servers/:id/watches', async (req, res, p) => {
  if (HOSTED) throw httpError(400, 'Watching folders on the host is not available on a hosted Tree Host. Use the deploy API.');
  return manager.addWatch(p.id, (await readJson(req)).path);
}, { perm: 'servers.host' });
route(
  'PATCH',
  '/api/servers/:id/watches/:wid',
  async (req, res, p) => {
    manager.updateWatch(p.id, p.wid, await readJson(req));
    return { ok: true };
  },
  { perm: 'servers.host' },
);
route(
  'DELETE',
  '/api/servers/:id/watches/:wid',
  (req, res, p) => {
    manager.removeWatch(p.id, p.wid);
    return { ok: true };
  },
  { perm: 'servers.host' },
);

route('GET', '/api/servers/:id/properties', (req, res, p) => {
  const demo = manager.instances.get(p.id)?.cfg.isSharedDemo; // visitors may look at the demo's settings
  return getFor(req, p.id, demo ? 'view' : 'settings').getProperties();
});
route('PUT', '/api/servers/:id/properties', async (req, res, p) => {
  const inst = getFor(req, p.id, 'settings');
  await inst.setProperties(await readJson(req));
  inst.emitStatus();
  return { ok: true };
});

function isTreeHostStaffPath(inst, rel) {
  if (!rel) return false;
  const parts = rel.replace(/\\/g, '/').replace(/^\/+/, '').split('/');
  return parts[0].toLowerCase() === inst.pluginDirName.toLowerCase() &&
    parts.length >= 2 && parts[1].toLowerCase() === 'treehoststaff';
}
route('GET', '/api/servers/:id/files', async (req, res, p, q) => {
  const inst = getFor(req, p.id, 'files');
  const rel = q.get('path');
  if (!rbac.isStaff(req.user) && isTreeHostStaffPath(inst, rel))
    throw httpError(403, 'That folder is restricted to Tree Host staff.');
  const files = await inst.listFiles(rel);
  if (!rbac.isStaff(req.user))
    return files.filter(f => !isTreeHostStaffPath(inst, (rel ? rel + '/' : '') + f.name));
  return files;
});
route('GET', '/api/servers/:id/file', async (req, res, p, q) => {
  const inst = getFor(req, p.id, 'files');
  if (!rbac.isStaff(req.user) && isTreeHostStaffPath(inst, q.get('path')))
    throw httpError(403, 'That file is restricted to Tree Host staff.');
  return { content: await inst.readFile(q.get('path')) };
});
route('PUT', '/api/servers/:id/file', async (req, res, p, q) => {
  const inst = getFor(req, p.id, 'files');
  if (!rbac.isStaff(req.user) && isTreeHostStaffPath(inst, q.get('path')))
    throw httpError(403, 'That file is restricted to Tree Host staff.');
  await inst.writeFile(q.get('path'), (await readJson(req, 4 * 1024 * 1024)).content);
  return { ok: true };
});
route('DELETE', '/api/servers/:id/file', async (req, res, p, q) => {
  const inst = getFor(req, p.id, 'files');
  if (!rbac.isStaff(req.user) && isTreeHostStaffPath(inst, q.get('path')))
    throw httpError(403, 'That file is restricted to Tree Host staff.');
  await inst.deleteFile(q.get('path'));
  return { ok: true };
});
route('POST', '/api/servers/:id/folder', async (req, res, p) => {
  const inst = getFor(req, p.id, 'files');
  const rel = String((await readJson(req)).path || '');
  if (!rbac.isStaff(req.user) && isTreeHostStaffPath(inst, rel))
    throw httpError(403, 'That folder is restricted to Tree Host staff.');
  await inst.makeDir(rel);
  return { ok: true };
});
route('POST', '/api/servers/:id/file/rename', async (req, res, p) => {
  const inst = getFor(req, p.id, 'files');
  const b = await readJson(req);
  if (!rbac.isStaff(req.user) && (isTreeHostStaffPath(inst, b.from) || isTreeHostStaffPath(inst, b.to)))
    throw httpError(403, 'That file is restricted to Tree Host staff.');
  await inst.renameFile(b.from, b.to);
  return { ok: true };
});
route('POST', '/api/servers/:id/file/copy', async (req, res, p) => {
  const inst = getFor(req, p.id, 'files');
  const b = await readJson(req);
  if (!rbac.isStaff(req.user) && (isTreeHostStaffPath(inst, b.from) || isTreeHostStaffPath(inst, b.to)))
    throw httpError(403, 'That file is restricted to Tree Host staff.');
  await inst.copyFile(b.from, b.to);
  return { ok: true };
});
route('GET', '/api/servers/:id/folder.zip', async (req, res, p, q) => {
  const inst = getFor(req, p.id, 'files');
  const rel = String(q.get('path') || '');
  if (!rel || rel === '.') throw httpError(400, 'Pick a folder to download.');
  if (!rbac.isStaff(req.user) && isTreeHostStaffPath(inst, rel))
    throw httpError(403, 'That folder is restricted to Tree Host staff.');
  const dir = inst.resolvePath(rel);
  const st = await fsp.stat(dir).catch(() => null);
  if (!st || !st.isDirectory()) throw httpError(404, 'No such folder.');
  const base = path.basename(dir) || 'folder';
  res.writeHead(200, {
    'Content-Type': 'application/zip',
    'Content-Disposition': `attachment; filename="${base}.zip"`,
  });
  // Zip keeps the folder's path inside the archive (plugins/foo/bar.jar), like the world download does.
  try {
    await writeZip(res, inst.dir, [rel.split(path.sep).join('/')]);
    res.end();
  } catch (e) {
    res.destroy();
    throw e;
  }
  return HANDLED;
});

route('POST', '/api/servers/:id/launch-client', async (req, res, p) => {
  if (HOSTED) throw httpError(400, 'Playing on the host is not available on a hosted Tree Host.');
  return getFor(req, p.id).launchClient(await readJson(req));
}, {
  admin: true,
});

// ---------- backups ----------
route('GET', '/api/servers/:id/backups', (req, res, p) => backups.list(getFor(req, p.id)));
route('POST', '/api/servers/:id/backups/:bid/verify', async (req, res, p) => {
  const inst = getFor(req, p.id, 'files');
  if (inst.verifyingBackup) throw httpError(429, 'A backup integrity check is already running for this server.');
  inst.verifyingBackup = true;
  try {
    const result = await backups.verify(inst, p.bid);
    inst.sysLog(`Backup integrity check for ${p.bid}: ${result.status}.`);
    inst.logActivity('backup', who(req), `checked backup integrity: ${result.status}`);
    return result;
  } finally {
    inst.verifyingBackup = false;
  }
});
route('POST', '/api/servers/:id/backups', async (req, res, p) => {
  const inst = getFor(req, p.id, 'control');
  // The shared demo server is start/stop/command for everyone, but a backup copies the whole world (disk + CPU).
  // It resets on its own and is a shared resource, so backups there are meaningless to a visitor and are purely an
  // abuse surface (anyone could spam world copies). Only staff may back it up; everyone else is refused.
  if (inst.cfg.isSharedDemo && !rbac.isStaff(req.user)) throw httpError(403, "The demo server resets on its own, so backups aren't available on it.");
  const b = await backups.create(inst, { label: (await readJson(req)).label, by: who(req), maxManual: inst.isCustomer ? MAX_CUSTOMER_BACKUPS : 0 });
  inst.sysLog(
    `Backup made by ${who(req)}: ${b.label} (${(b.size / 1048576).toFixed(1)} MB).` +
      (b.skipped.length ? ` Skipped ${b.skipped.length} file(s) the server had locked: ${b.skipped.slice(0, 5).join(', ')}` : ''),
  );
  inst.logActivity('backup', who(req), `made a backup "${b.label}"`);
  return b;
});
/** Best-effort safety snapshot before a risky change (restore, plugin update). Never blocks the action. */
async function safetyBackup(inst, label, by) {
  if (inst.isDemo || inst.provider.kind === 'proxy' || inst.backingUp) return null;
  try {
    const b = await backups.create(inst, { label, by, automatic: true });
    inst.sysLog(`Took a safety backup ("${b.label}") first, so you can undo this.`);
    return b;
  } catch (e) {
    if (!/Nothing to back up|already/.test(e.message)) inst.sysLog(`Couldn't take a safety backup first: ${e.message}`);
    return null;
  }
}
route('POST', '/api/servers/:id/backups/:bid/restore', async (req, res, p) => {
  const inst = getFor(req, p.id, 'manage');
  const target = (await backups.list(inst)).find((x) => x.id === p.bid);
  await safetyBackup(inst, `Before restoring "${target ? target.label : p.bid}"`, who(req));
  const b = await backups.restore(inst, p.bid);
  inst.sysLog(`${who(req)} restored the backup "${b.label}" from ${new Date(b.createdAt).toLocaleString()}.`);
  inst.logActivity('backup', who(req), `restored the backup "${b.label}"`);
  return b;
});
// Browse a backup and restore one file or folder (needs the same access as the Files tab).
route('GET', '/api/servers/:id/backups/:bid/files', (req, res, p, q) => backups.listFiles(getFor(req, p.id, 'files'), p.bid, q.get('path') || ''));
route('GET', '/api/servers/:id/backups/:bid/download', async (req, res, p) => {
  const inst = getFor(req, p.id, 'files');
  const dir = backups.backupDir(inst, p.bid);
  if (!(await fsp.stat(path.join(dir, 'backup.json')).then((s) => s.isFile(), () => false))) throw httpError(404, 'Backup not found.');
  const meta = JSON.parse(await fsp.readFile(path.join(dir, 'backup.json'), 'utf8'));
  const name = `${(meta.label || 'backup').replace(/[^\w.-]+/g, '-')}.zip`;
  res.writeHead(200, { 'Content-Type': 'application/zip', 'Content-Disposition': `attachment; filename="${name}"`, 'Cache-Control': 'no-store' });
  try {
    await writeZip(res, path.dirname(dir), [path.basename(dir)]);
    res.end();
  } catch (e) {
    res.destroy();
    throw e;
  }
  return HANDLED;
});
/** "Restore to a new server": copy a backup into a fresh server under the same owner. Nothing on
 *  the current server is touched — the safe answer to "I broke my world". The new server starts
 *  stopped; its first start adopts the restored world. */
route('POST', '/api/servers/:id/backups/:bid/restore-to-new', async (req, res, p) => {
  const inst = getFor(req, p.id, 'manage');
  const b = await readJson(req);
  const name = String(b.name || `${inst.cfg.name} restored`).trim().slice(0, 40);
  // Same plan-slot rules as creating any server: on hosted plans, the caller must own a free slot.
  const createBody = {
    name,
    type: inst.cfg.type,
    version: inst.cfg.version,
    build: inst.cfg.build,
    memoryMb: inst.cfg.memoryMb,
    eula: true,
    ...(inst.isCustomer ? { subscriptionId: b.subscriptionId } : {}),
  };
  if (inst.isCustomer) {
    const sub = billing.sub(String(b.subscriptionId || ''));
    if (!sub || (sub.userId !== req.user.id && !can(req.user, 'billing.manage'))) throw httpError(400, 'Pick one of your plans for the new server.');
    if (!billing.usable(sub)) throw httpError(402, 'This plan is not active. Check Billing.');
    const full = billing.slotError(sub, inst.provider.kind);
    if (full) throw httpError(400, full);
    createBody.memoryMb = sub.ramMb;
  }
  const created = await manager.create(createBody, { space: inst.cfg.space, owner: inst.isCustomer ? inst.cfg.owner : req.user.id, createdBy: req.user.id, extra: inst.isCustomer ? { subscriptionId: String(b.subscriptionId || '') } : {} });
  if (inst.isCustomer) billing.attachServer(String(b.subscriptionId), inst.cfg.owner, created.cfg.id);
  try {
    const meta = await backups.restoreToNew(inst, p.bid, created.dir);
    created.cfg.worldVersion = meta.version ? inst.cfg.worldVersion : null;
    manager.save();
  } catch (e) {
    // The copy failed: don't leave a half-made server behind.
    await manager.remove(created.cfg.id).catch(() => {});
    throw e;
  }
  await syncStaffPlugin(created).catch(() => {});
  await managedPlugins.syncInstance(created).catch(() => {});
  created.logActivity('backup', who(req), `restored the backup "${(await backups.list(inst)).find((x) => x.id === p.bid)?.label || p.bid}" to the new server "${created.cfg.name}"`);
  inst.logActivity('backup', who(req), `restored a backup to a new server ("${created.cfg.name}")`);
  audit(req, `restored a backup of "${inst.cfg.name}" to the new server "${created.cfg.name}"`);
  return created.toJSON();
});
route('POST', '/api/servers/:id/backups/:bid/restore-file', async (req, res, p) => {
  const inst = getFor(req, p.id, 'files');
  const r = await backups.restoreFile(inst, p.bid, String((await readJson(req)).path || ''));
  inst.sysLog(`${who(req)} restored ${r.folder ? 'the folder' : ''} ${r.path} from the backup "${r.backup.label}" (${new Date(r.backup.createdAt).toLocaleString()}).`);
  inst.logActivity('backup', who(req), `restored ${r.path} from the backup "${r.backup.label}"`);
  if (TEAM && inst.cfg.owner !== req.user.id && rbac.isStaff(req.user)) audit(req, `restored ${r.path} on "${inst.cfg.name}" from a backup`, inst);
  return r;
});
route('DELETE', '/api/servers/:id/backups/:bid', async (req, res, p) => {
  await backups.remove(getFor(req, p.id, 'manage'), p.bid);
  return { ok: true };
});

// Players tab: who's online, playtime, chat, whitelist/ops/bans; actions run as console commands.
route('GET', '/api/servers/:id/players', (req, res, p) => players.summary(getFor(req, p.id)));
route('POST', '/api/servers/:id/players/action', async (req, res, p) => {
  const inst = getFor(req, p.id, 'command');
  const body = await readJson(req);
  const cmd = players.action(inst, body);
  inst.logActivity('audit', who(req), `ran "${cmd}" from the Players tab`);
  if (TEAM && inst.cfg.owner !== req.user.id && rbac.isStaff(req.user)) audit(req, `ran "${cmd}" on "${inst.cfg.name}" from the Players tab`, inst);
  return { ok: true, command: cmd };
});

// Local mode (Start-Local.bat): manage staff.txt for testing in-game staff features
route('GET', '/api/servers/:id/staff-list', async (req, res, p) => {
  if (TEAM) throw httpError(400, 'Staff list management is only available in local mode.');
  const inst = getFor(req, p.id);
  const staffFile = path.join(inst.dir, 'plugins', 'TreeHostStaff', 'staff.txt');
  const staff = [];
  try {
    const content = await fsp.readFile(staffFile, 'utf-8');
    for (const line of content.split('\n')) {
      const trimmed = line.trim();
      if (trimmed && !trimmed.startsWith('#')) {
        const parts = trimmed.split('|', 2);
        if (parts[0] && parts[0].match(/^[A-Za-z0-9_]{3,16}$/)) {
          staff.push({ name: parts[0], role: parts[1] || 'Staff' });
        }
      }
    }
  } catch (e) {
    // File doesn't exist yet, return empty list
  }
  return staff;
});
route('POST', '/api/servers/:id/staff-list', async (req, res, p) => {
  if (TEAM) throw httpError(400, 'Staff list management is only available in local mode.');
  const inst = getFor(req, p.id);
  const { name, role } = await readJson(req);
  if (!name || !name.match(/^[A-Za-z0-9_]{3,16}$/)) throw httpError(400, 'Invalid player name');
  const staffFile = path.join(inst.dir, 'plugins', 'TreeHostStaff', 'staff.txt');
  await fsp.mkdir(path.dirname(staffFile), { recursive: true });
  let content = '';
  try {
    content = await fsp.readFile(staffFile, 'utf-8');
  } catch {}
  const lines = content.split('\n');
  const lowerName = name.toLowerCase();
  // Remove existing entry for this player
  const filtered = lines.filter((l) => {
    const trimmed = l.trim();
    if (trimmed && !trimmed.startsWith('#')) {
      const parts = trimmed.split('|', 2);
      return parts[0].toLowerCase() !== lowerName;
    }
    return true;
  });
  // Add new entry
  filtered.push(`${name}|${role}`);
  await fsp.writeFile(staffFile, filtered.join('\n'));
  return { ok: true };
});
route('DELETE', '/api/servers/:id/staff-list', async (req, res, p) => {
  if (TEAM) throw httpError(400, 'Staff list management is only available in local mode.');
  const inst = getFor(req, p.id);
  const { name } = await readJson(req);
  if (!name) throw httpError(400, 'Player name required');
  const staffFile = path.join(inst.dir, 'plugins', 'TreeHostStaff', 'staff.txt');
  let content = '';
  try {
    content = await fsp.readFile(staffFile, 'utf-8');
  } catch { return { ok: true }; }
  const lines = content.split('\n');
  const lowerName = name.toLowerCase();
  const filtered = lines.filter((l) => {
    const trimmed = l.trim();
    if (trimmed && !trimmed.startsWith('#')) {
      const parts = trimmed.split('|', 2);
      return parts[0].toLowerCase() !== lowerName;
    }
    return true;
  });
  await fsp.writeFile(staffFile, filtered.join('\n'));
  return { ok: true };
});

// Lag doctor (src/lagdoctor.js): checks a running server for lag and explains it. The checks are console commands.
route('GET', '/api/servers/:id/lag-doctor', (req, res, p) => getFor(req, p.id).lagReport || null);
route('POST', '/api/servers/:id/lag-doctor', async (req, res, p) => {
  const inst = getFor(req, p.id, 'command');
  inst.sysLog(`${who(req)} ran the lag doctor: checking TPS, tick times and entities…`);
  const report = await lagdoctor.examine(inst);
  const worst = report.findings.find((f) => f.severity === 'bad') || report.findings[0];
  inst.sysLog(`Lag doctor: ${worst.title}.`);
  return report;
});

// Plugin updates and the upgrade assistant (Modrinth knows each jar by its hash).
route('GET', '/api/servers/:id/plugin-updates', (req, res, p) => pluginUpdates.check(getFor(req, p.id)));
route('POST', '/api/servers/:id/plugin-updates', async (req, res, p) => {
  const inst = getFor(req, p.id, 'plugins');
  const body = await readJson(req);
  const files = Array.isArray(body.files) ? body.files.map(String) : null;
  if (files && files.length) await safetyBackup(inst, `Before updating ${files.length} plugin${files.length === 1 ? '' : 's'}`, who(req));
  const done = await pluginUpdates.update(inst, files, who(req));
  if (done.length) {
    inst.sysLog(`${who(req)} updated ${done.map((d) => `${d.newFile} (${d.from} → ${d.to})`).join(', ')}.${inst.proc ? ' Restart to load the new version.' : ''} If the next start crashes, the old version comes back by itself.`);
    inst.logActivity('deploy', who(req), `updated ${done.length} plugin${done.length === 1 ? '' : 's'}`);
  }
  return { updated: done };
});
route('POST', '/api/servers/:id/plugin-updates/rollback', async (req, res, p) => {
  const inst = getFor(req, p.id, 'plugins');
  if (inst.proc) throw httpError(400, 'Stop the server first, then undo the update.');
  const back = pluginUpdates.rollback(inst);
  if (back.length) inst.sysLog(`${who(req)} undid the plugin update: ${back.map((i) => i.oldFile).join(', ')}.`);
  return { restored: back };
});
route('GET', '/api/servers/:id/upgrade-check', (req, res, p, q) => pluginUpdates.upgradeReport(getFor(req, p.id), String(q.get('version') || '')));

// Plugin / mod browser (Modrinth)
route('GET', '/api/servers/:id/modrinth/search', (req, res, p, q) => modrinth.search(getFor(req, p.id), q.get('q')));
route('POST', '/api/servers/:id/modrinth/install', async (req, res, p) => {
  const inst = getFor(req, p.id, 'plugins');
  const body = await readJson(req);
  const r = await modrinth.install(inst, body.project);
  const what = body.title || r.file;
  inst.sysLog(`${who(req)} installed ${what} ${r.version} from Modrinth${inst.proc ? ' (restart the server to load it)' : ''}.`);
  inst.logActivity('deploy', who(req), `installed ${what} ${r.version} from Modrinth`);
  return r;
});

route('POST', '/api/servers/:id/:action', async (req, res, p, q) => {
  // Staging blocks real servers; the shared demo is simulated (no Java runs), so visitors can try it before launch.
  if (['start', 'restart', 'install'].includes(p.action) && !(manager.instances.get(p.id) || { cfg: {} }).cfg.isDemo) stagingBlock();
  const needs = { install: 'settings', 'reset-worlds': 'manage' }[p.action] || 'control';
  const inst = getFor(req, p.id, needs);
  switch (p.action) {
    case 'start': {
      const blocked = manager.startBlock(inst);
      if (blocked) throw httpError(402, `Can't start: ${blocked}`);
      if (!inst.proc && !inst.cfg.isDemo) inst.logActivity('start', who(req), 'started the server');
      inst.crashTimes = [];
      inst.start();
      break;
    }
    case 'stop':
      if (inst.proc) inst.logActivity('stop', who(req), 'stopped the server');
      inst.stop();
      break;
    case 'restart':
      if (manager.startBlock(inst)) throw httpError(402, `Can't restart: ${manager.startBlock(inst)}`);
      if (!inst.cfg.isDemo) inst.logActivity('start', who(req), 'restarted the server');
      inst.crashTimes = [];
      inst.restart();
      break;
    case 'kill':
      if (inst.proc) inst.logActivity('stop', who(req), 'force-killed the server');
      inst.kill();
      break;
    case 'install':
      await inst.install({ force: true });
      break;
    case 'reset-worlds':
      await inst.resetWorlds();
      inst.logActivity('server', who(req), 'reset the world');
      break;
    case 'open-folder': {
      requirePerm(req, 'servers.host');
      if (HOSTED) throw httpError(400, 'Not available on a hosted Tree Host.');
      const sub = q.get('sub');
      const target = sub ? inst.resolvePath(sub) : inst.dir;
      await fsp.mkdir(target, { recursive: true });
      openInOs(target);
      break;
    }
    default:
      throw httpError(404, 'Unknown action');
  }
  return { ok: true };
});

// ---------- static files ----------

const STREAMED = new Set(['.mp4', '.webm', '.mp3', '.wav', '.ogg']);

/**
 * Static files other than pages. Scripts, styles, images and fonts carry an ETag, so a repeat visit is a 304
 * instead of the whole file again (app.js + team.js alone are ~350 KB per dashboard load). Audio and video are
 * streamed with Range support: no copy in memory per viewer, seeking works, and Safari plays MP4 (it insists on
 * ranges). Pages (.html) don't come here: they get per-request SEO and CSP. Returns false when there is no such
 * file, so the caller's 404 handling runs.
 */
// The website's scripts, styles and pages are served without developer comments (src/strip-comments.js), so "View
// source" shows no internal notes. On by default when hosted; TREEHOST_STRIP_COMMENTS=0 turns it off, =1 forces it on.
const stripComments = require('./strip-comments');
const STRIP_COMMENTS = env('STRIP_COMMENTS', HOSTED ? '1' : '0') === '1';
const strippedCache = new Map(); // file -> { etag, data }
function strippedAsset(file, etag, data) {
  const hit = strippedCache.get(file);
  if (hit && hit.etag === etag) return hit.data;
  const out = Buffer.from(stripComments.clean(data.toString('utf8'), path.extname(file)));
  strippedCache.set(file, { etag, data: out });
  return out;
}

async function serveAsset(req, res, file) {
  let st;
  try {
    st = await fsp.stat(file);
  } catch {
    return false;
  }
  if (!st.isFile()) return false;
  const ext = path.extname(file);
  const etag = `W/"${st.size.toString(36)}-${Math.floor(st.mtimeMs).toString(36)}"`;
  const streamed = STREAMED.has(ext);
  const headers = {
    'Content-Type': MIME[ext] || 'application/octet-stream',
    'Cache-Control': ext === '.woff2' ? 'public, max-age=604800' : 'no-cache', // no-cache = check the ETag first
    ETag: etag,
    'Last-Modified': st.mtime.toUTCString(),
    'X-Frame-Options': 'DENY',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    ...(streamed ? { 'Accept-Ranges': 'bytes' } : {}),
    ...(isHttps(req) ? { 'Strict-Transport-Security': 'max-age=31536000; includeSubDomains' } : {}),
  };
  const inm = req.headers['if-none-match'];
  if (inm && inm.split(',').some((t) => t.trim() === etag)) {
    res.writeHead(304, headers);
    res.end();
    return true;
  }
  if (!streamed) {
    let data = await fsp.readFile(file);
    if (STRIP_COMMENTS && (ext === '.js' || ext === '.css')) data = strippedAsset(file, etag, data);
    res.writeHead(200, { ...headers, 'Content-Length': data.length });
    res.end(req.method === 'HEAD' ? undefined : data);
    return true;
  }
  let start = 0;
  let end = st.size - 1;
  let status = 200;
  const range = /^bytes=(\d*)-(\d*)$/.exec(String(req.headers.range || '').trim());
  if (range && (range[1] !== '' || range[2] !== '')) {
    if (range[1] === '') start = Math.max(0, st.size - Number(range[2])); // "bytes=-500": the last 500
    else {
      start = Number(range[1]);
      if (range[2] !== '') end = Math.min(end, Number(range[2]));
    }
    if (start > end || start >= st.size) {
      res.writeHead(416, { 'Content-Range': `bytes */${st.size}` });
      res.end();
      return true;
    }
    status = 206;
    headers['Content-Range'] = `bytes ${start}-${end}/${st.size}`;
  }
  res.writeHead(status, { ...headers, 'Content-Length': end - start + 1 });
  if (req.method === 'HEAD') {
    res.end();
    return true;
  }
  fs.createReadStream(file, { start, end }).on('error', () => res.destroy()).pipe(res);
  return true;
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.md': 'text/markdown; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.mov': 'video/quicktime',
  '.mp3': 'audio/mpeg',
  '.pdf': 'application/pdf',
  '.jpeg': 'image/jpeg',
};

// Clean URLs: the website pages, and the dashboard (also at /app for older links).
const PAGES = {
  '/dashboard': 'dashboard.html',
  '/app': 'dashboard.html',
  '/admin': 'dashboard.html',
  '/account': 'dashboard.html',
  '/staff-docs': 'help.html', // the guides themselves come from /api/staff/docs (staff only)
  '/features': 'features.html',
  '/servers': 'servers.html',
  '/why': 'why.html',
  '/dmca': 'dmca.html',
  '/contribute': 'contribute.html',
  '/founding-lifetime': 'founding-lifetime.html',
  '/donate': 'contribute.html',
  '/waitlist': 'waitlist.html',
  '/team': 'team.html',
  '/updates': 'updates.html',
  '/copyright': 'dmca.html',
  '/pricing': 'pricing.html',
  '/support': 'support.html',
  '/about': 'about.html',
  '/investors': 'investors.html',
  '/creators': 'creators.html',
  '/jobs': 'jobs.html',
  '/careers': 'jobs.html',
  '/terms': 'terms.html',
  '/customer-protection': 'customer-protection.html',
  '/external-requests': 'customer-protection.html',
  '/transparency': 'customer-protection.html',
  '/legal': 'legal.html',
  // The stream overlays' list (OBS URLs and sizes), like the local overlay server's /overlay/.
  '/overlay': 'overlay/index.html',
  '/overlay/': 'overlay/index.html',
  '/creator-agreement': 'creator-agreement.html',
  '/creator-consent': 'creator-consent.html',
  '/creator-smp': 'creator-smp.html',
  '/privacy': 'privacy.html',
  '/security': 'security.html',
  '/security-policy': 'security.html',
  '/status': 'status.html',
  '/roadmap': 'roadmap.html',
  '/referral-terms': 'referral-terms.html',
  '/diagnostics': 'diagnostics.html',
  '/help': 'help.html',
  '/docs': 'help.html',
  '/guides': 'help.html',
};

// Shareable per-server stats page: /s/<serverId>/<token> (src/share.js).

const seo = require('./seo');
const seoSite = () => ({ company: env('COMPANY', 'Tree Host'), supportEmail: EMAILS.support, discord: env('DISCORD_INVITE', ''), youtube: env('YOUTUBE_URL', '') });

async function serveStatic(req, res, pathname) {
  pathname = pathname.length > 1 ? pathname.replace(/\/$/, '') : pathname;
  if (['/advertise', '/advertise.html', '/admin-ads', '/admin-ads.html'].includes(pathname)) {
    const viewer = authenticate(req);
    if (!viewer) {
      const next = encodeURIComponent(pathname + (req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : ''));
      res.writeHead(302, { Location: '/dashboard?next=' + next, 'Cache-Control': 'no-store' }).end();
      return;
    }
    if (viewer.restriction) {
      res.writeHead(302, { Location: '/dashboard', 'Cache-Control': 'no-store' }).end();
      return;
    }
  }
  // A creator's link is often shared as /?ref=CODE, the address it lands on, so it shows the same card as /CODE.
  if (pathname === '/' && LINK_PREVIEW_BOT.test(req.headers['user-agent'] || '')) {
    const ref = new URLSearchParams(req.url.split('?')[1] || '').get('ref');
    const embed = ref ? creatorLinkCard(ref) : null;
    if (embed) {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'public, max-age=600' });
      return res.end(embed);
    }
  }
  // Weekly updates: /updates (the list) and each /updates/<week start>, with the text in the page itself
  // (src/prerender.js) and each week's own search tags.
  if (pathname === '/updates' || /^\/updates\/\d{4}-\d{2}-\d{2}$/.test(pathname)) {
    const week = pathname === '/updates' ? null : publicWeek(pathname.slice('/updates/'.length));
    const data = week || pathname === '/updates' ? await fsp.readFile(path.join(PUBLIC, 'updates.html')).catch(() => null) : null;
    if (data) {
      let page = prerender.intoUpdatesShell(data.toString('utf8'), week ? prerender.weekHtml(week) : prerender.weekListHtml(updates.list()), !!week);
      if (HOSTED) {
        page = seo.injectSeo(page, { base: SEO_BASE, path: '/updates', canonicalPath: pathname, site: seoSite(), plans: billing.publicPlans(), prelaunch: prelaunchPromise(),
          post: week ? { title: `${week.title} | Tree Host updates`, description: week.description, updated: week.end, published: week.end, crumbs: [['Updates', '/updates']] } : null });
      }
      const html = Buffer.from(page);
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': pageCsp(html, req) });
      try { metrics.count('pageview', { path: pathname, host: req.headers.host }); } catch {}
      return res.end(html);
    }
  }
  // One job, on its own page: /jobs/<id>. Served from the same shell as /jobs, with the job's id in
  // the body - the page script reads it and shows that job's form instead of the list. A job needs
  // its own address: it is a thing people link to each other, and a careers page where every role
  // lives at /jobs is one that can never be shared.
  if (/^\/jobs\/[A-Za-z0-9-]{2,40}$/.test(pathname)) {
    const id = pathname.slice('/jobs/'.length).toLowerCase();
    const job = jobs.publicOpenings({ all: true }).find((o) => o.id === id);
    if (job) {
      if (pathname !== `/jobs/${id}`) { res.writeHead(301, { Location: `/jobs/${id}` }); return res.end(); }
      const shell = await fsp.readFile(path.join(PUBLIC, 'jobs.html')).catch(() => null);
      if (shell) {
        const base = SEO_BASE || PUBLIC_URL || `http://${req.headers.host}`;
        const title = `${job.title} at Tree Host`;
        const description = `${job.blurb} ${job.open ? `Apply at ${base.replace(/^https?:\/\//, '')}/jobs/${id}.` : 'This role is closed at the moment.'}`.slice(0, 300);
        let page = shell.toString('utf8')
          .replace('<body data-page="jobs">', `<body data-page="jobs" data-job="${escAttr(id)}">`)
          .replace(/<title>[^<]*<\/title>/, `<title>${escAttr(title)} | Tree Host</title>`);
        page = seo.injectSeo(page, { base, path: pathname, site: seoSite(), plans: billing.publicPlans(), prelaunch: prelaunchPromise(),
          profile: { title: `${title} | Tree Host`, description, url: `${base}/jobs/${id}`, graph: [jobPostingGraph(base, job)] } });
        if (STRIP_COMMENTS) page = stripComments.stripHtml(page);
        const html = Buffer.from(page);
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache', 'X-Frame-Options': 'DENY', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'strict-origin-when-cross-origin', 'Content-Security-Policy': pageCsp(html, req) });
        try { metrics.count('pageview', { path: '/jobs/detail', host: req.headers.host }); } catch {}
        return res.end(req.method === 'HEAD' ? undefined : html);
      }
    }
  }
  // A creator's own page: /creators/<code> (adults on the creator wall; everyone else gets the 404 page).
  if (/^\/creators\/[A-Za-z0-9_-]{2,40}$/.test(pathname)) {
    const list = seoCreators();
    const c = list.find((x) => x.path === pathname.toLowerCase());
    const shell = c ? await fsp.readFile(path.join(PUBLIC, 'legal.html')).catch(() => null) : null;
    if (c && shell) {
      if (pathname !== c.path) { res.writeHead(301, { Location: c.path }); return res.end(); } // one address per creator
      const base = SEO_BASE || PUBLIC_URL || `http://${req.headers.host}`;
      const d = creatorCardData(c.code);
      const pg = creatorSeo.profilePage(base, c, list.filter((x) => x !== c).slice(0, 24), { prelaunch: prelaunchPromise(), siteHost: String(req.headers.host || '').split(':')[0] });
      // The legal page is the plainest page shell (header, footer, site scripts): its content is swapped for the profile.
      let page = shell.toString('utf8')
        .replace(/<title>[^<]*<\/title>/, `<title>${escAttr(pg.title)} | Tree Host</title>`)
        .replace(/<section class="wrap legal"[\s\S]*?<\/section>/, () => pg.body);
      page = seo.injectSeo(page, { base, path: pathname, site: seoSite(), plans: billing.publicPlans(), prelaunch: prelaunchPromise(),
        profile: { title: `${pg.title} | Tree Host`, description: pg.description, url: pg.url, graph: pg.graph, image: d ? `${base}/api/creator-card/${d.code}.png?v=${d.version}` : null } });
      if (STRIP_COMMENTS) page = stripComments.stripHtml(page);
      const html = Buffer.from(page);
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache', 'X-Frame-Options': 'DENY', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'strict-origin-when-cross-origin', 'Content-Security-Policy': pageCsp(html, req) });
      try { metrics.count('pageview', { path: '/creators/profile', host: req.headers.host }); } catch {}
      return res.end(req.method === 'HEAD' ? undefined : html);
    }
  }
  // Help guides: each public guide at its own address (/help/<guide>), with its text in the page (src/prerender.js).
  // The old /help.html?doc=<guide> addresses move there for good (one address per guide for search engines).
  if (pathname === '/help.html' || pathname === '/help' || pathname === '/help/') {
    const doc = new URL(req.url, 'http://x').searchParams.get('doc');
    res.writeHead(301, { Location: `/help/${doc && seo.docFor(doc) ? doc : seo.DOCS[0][0]}`, 'Cache-Control': 'public, max-age=86400' });
    return res.end();
  }
  if (/^\/help\/[\w-]+$/.test(pathname)) {
    const doc = seo.docFor(pathname.slice('/help/'.length));
    const data = doc ? await fsp.readFile(path.join(PUBLIC, 'help.html')).catch(() => null) : null;
    if (data) {
      let html = prerender.helpHtml(data.toString('utf8'), doc.id, seo.DOCS);
      if (HOSTED) {
        html = seo.injectSeo(html, { base: SEO_BASE, path: '/help.html', canonicalPath: pathname, site: seoSite(), plans: billing.publicPlans(), prelaunch: prelaunchPromise(),
          post: { title: `${doc.title}: Minecraft server guide | Tree Host Help`, description: doc.description, type: 'TechArticle', crumbs: [['Help', '/help.html']] } });
      }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': pageCsp(html, req) });
      try { metrics.count('pageview', { path: pathname, host: req.headers.host }); } catch {}
      return res.end(Buffer.from(html));
    }
  }
  // The blog: /blog (index) and /blog/<slug> (post) both serve the same shell, with the post (or the list) already in
  // the page (src/prerender.js), so search engines and AI assistants read it without JavaScript. Each post is its own
  // canonical page with Article + FAQ schema.
  if (/^\/blog(\/[\w-]+)?$/.test(pathname)) {
    const data = await fsp.readFile(path.join(PUBLIC, 'blog.html')).catch(() => null);
    const post = pathname.startsWith('/blog/') ? blogPosts.get(pathname.slice('/blog/'.length)) : null;
    if (data && (post || pathname === '/blog')) {
      const list = blogPosts.all().map((p) => ({ slug: p.slug, title: p.title, description: p.description, updated: p.updated }));
      let html = prerender.intoBlogShell(data.toString('utf8'), post ? prerender.blogPostHtml(publicBlogPost(post), list) : prerender.blogListHtml(list), !!post);
      if (HOSTED) {
        html = seo.injectSeo(html, { base: SEO_BASE, path: '/blog', canonicalPath: pathname, site: seoSite(), plans: billing.publicPlans(), prelaunch: prelaunchPromise(),
          post: post ? { title: post.title, description: post.description, updated: post.updated, published: post.published, faq: post.faq, keywords: post.keywords, crumbs: [['Blog', '/blog']] } : null,
          list: post ? null : list.map((p) => `/blog/${p.slug}`) });
      }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      try { metrics.count('pageview', { path: pathname, host: req.headers.host }); } catch {}
      return res.end(Buffer.from(html));
    }
  }
  // Shareable per-server stats page (/s/<serverId>/<token>, src/share.js): the HTML is static, the
  // data comes from the public share API by the token in the URL.
  if (/^\/s\/[\w-]+\/[\w-]+$/.test(pathname)) {
    const data = await fsp.readFile(path.join(PUBLIC, 'share.html')).catch(() => null);
    if (data) {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      metrics.count('pageview', { path: '/s/…', host: req.headers.host });
      return res.end(data);
    }
  }
  // Creator links: treehost.online/CHANCSMP (a bare path segment, no file extension) is a
  // creator code — redirect to /?ref=CODE so the page capture and analytics work as usual.
  // Only for requests that would otherwise 404: real pages and files always win. Only real refs
  // (an active creator code or a known channel) redirect: a typo like /login or /pricng gets the 404
  // page instead of silently landing on the homepage with a junk ref.
  if (pathname.length > 1 && !path.extname(pathname) && !PAGES[pathname] && /^[A-Za-z0-9][A-Za-z0-9_-]{2,31}$/.test(pathname.slice(1))
      && !['other', null].includes(refValue(pathname.slice(1), { creatorCodes: creators.activeCodes() }))
      && !(await require('./util').exists(path.join(PUBLIC, `${pathname.slice(1)}.html`)))
      && !(await require('./util').exists(path.join(PUBLIC, pathname.slice(1))))) {
    const embed = LINK_PREVIEW_BOT.test(req.headers['user-agent'] || '') ? creatorLinkCard(pathname.slice(1)) : null;
    if (embed) {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'public, max-age=600' });
      return res.end(embed);
    }
    res.writeHead(302, { Location: `/?ref=${encodeURIComponent(pathname.slice(1).toUpperCase())}` });
    res.end();
    return;
  }
  // Search engines and AI assistants (the public website only)
  if (HOSTED && pathname === '/llms-full.txt') {
    // The full text of the site for AI assistants that ingest it whole: the summary, every help guide and every blog post.
    const parts = [seo.llmsTxt(SEO_BASE, { site: seoSite(), plans: billing.publicPlans(), prelaunch: prelaunchPromise(), posts: blogPosts.all(), people: creatorSeo.llmsSection(SEO_BASE, seoCreators(), seoTeam()) })];
    try {
      for (const [id, title] of seo.DOCS) {
        const text = prerender.helpText(id);
        if (text) parts.push(`\n\n---\n\n# Help: ${title}\n\nURL: ${SEO_BASE}/help/${id}\n\n${text.replace(/^# .*\n+/, '')}`);
      }
      for (const p of blogPosts.all()) {
        parts.push(`\n\n---\n\n# ${p.title}\n\nURL: ${SEO_BASE}/blog/${p.slug}\n\n${p.description}\n\n${p.body.map((b) => (b.h2 ? `## ${b.h2}` : b.p ? b.p : b.list ? b.list.map((li) => `- ${li}`).join('\n') : b.table ? [b.table.head.join(' | '), ...b.table.rows.map((r) => r.join(' | '))].join('\n') : b.cta ? b.cta.text : '')).join('\n\n')}`);
      }
    } catch {}
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=3600' });
    return res.end(parts.join(''));
  }
  // RFC 9116: where a security researcher looks first. Generated rather than kept as a file so the
  // Expires date is always a year ahead - a stale security.txt is treated as abandoned, and the
  // whole point of the file is to be trusted when someone has just found something.
  if (HOSTED && pathname === '/.well-known/security.txt') {
    const year = new Date(Date.now() + 365 * 86400000).toISOString().replace(/\.\d+Z$/, 'Z');
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=3600' });
    return res.end([
      `Contact: mailto:${EMAILS.security}`,
      `Expires: ${year}`,
      `Policy: ${SEO_BASE}/security`,
      'Preferred-Languages: en',
      `Canonical: ${SEO_BASE}/.well-known/security.txt`,
      '',
      '# Please read the policy before testing. In short: only your own account and servers,',
      '# no denial-of-service, no social engineering of our support staff, and stop at proof.',
      '',
    ].join('\n'));
  }
  if (HOSTED && ['/robots.txt', '/sitemap.xml', '/llms.txt'].includes(pathname)) {
    const body =
      pathname === '/robots.txt' ? seo.robotsTxt(SEO_BASE)
        : pathname === '/sitemap.xml' ? seo.sitemapXml(SEO_BASE, { posts: blogPosts.all().map((p) => ({ slug: p.slug, updated: p.updated })), weeks: updates.list(), docDates: helpDocDates(), creators: seoCreators() })
          : seo.llmsTxt(SEO_BASE, { site: seoSite(), plans: billing.publicPlans(), prelaunch: prelaunchPromise(), posts: blogPosts.all(), people: creatorSeo.llmsSection(SEO_BASE, seoCreators(), seoTeam()) });
    res.writeHead(200, { 'Content-Type': pathname.endsWith('.xml') ? 'application/xml; charset=utf-8' : 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=3600' });
    res.end(body);
    return;
  }
  // The homepage is the website; without hosting (local use) it is the dashboard.
  let rel = PAGES[pathname] || (pathname === '/' ? (HOSTED ? 'index.html' : 'dashboard.html') : decodeOrNull(pathname.slice(1)));
  if (rel === null) {
    res.writeHead(400, { 'Content-Type': 'text/plain' }).end('Bad request');
    return;
  }
  // Clean URLs for every page: /why serves why.html even without a PAGES entry.
  if (!path.extname(rel) && /^[a-z0-9-]+$/.test(rel) && (await require('./util').exists(path.join(PUBLIC, `${rel}.html`)))) rel += '.html';
  const file = path.resolve(PUBLIC, rel);
  if (!file.startsWith(PUBLIC + path.sep)) {
    res.writeHead(403).end();
    return;
  }
  // The stream overlays are the owner's. The control page and the overlay list need the owner signed in; the overlays
  // themselves the owner or their private key (OBS). The creator stream card (creator.html) is public: creators use it.
  const overlayDir = path.join(PUBLIC, 'overlay') + path.sep;
  if (file.startsWith(overlayDir) && file.endsWith('.html') && path.basename(file) !== 'creator.html' && !testerOverlay(req)) {
    const ownerOnly = ['control.html', 'index.html'].includes(path.basename(file));
    const key = new URL(req.url, 'http://x').searchParams.get('key');
    if (!(isStreamOwner(authenticate(req)) || (!ownerOnly && streamOverlay.checkKey(key)))) {
      res.writeHead(403, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Frame-Options': 'DENY', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'" });
      res.end(ownerOnly
        ? '<!doctype html><meta charset="utf-8"><title>Stream overlays</title><body style="font:16px system-ui;background:#0b110d;color:#e8efe9;padding:40px"><h1 style="font-size:20px">Only the owner can open this page.</h1><p>Sign in to Tree Host with the owner account in this browser, then open it again.</p><p><a href="/dashboard" style="color:#7beaa6">Open the dashboard to sign in</a></p></body>'
        : '<!doctype html><meta charset="utf-8"><title>Stream overlay</title><body style="font:16px system-ui;background:#0b110d;color:#e8efe9;padding:40px"><h1 style="font-size:20px">This overlay is private.</h1><p>Use its link from the owner\'s overlay list: the link has the key in it.</p></body>');
      return;
    }
  }
  if (!file.endsWith('.html') && (await serveAsset(req, res, file))) return;
  try {
    let data = await fsp.readFile(file);
    // Public pages get their search and link-preview tags; the dashboard is kept out of search results.
    const seoPage = HOSTED && file.endsWith('.html') ? seo.pageFor(pathname === '' ? '/' : pathname) : null;
    // Blog posts get Article + FAQ schema; the index gets its own page tags.
  const blogPost = pathname.startsWith('/blog/') ? blog.bySlug(pathname.slice('/blog/'.length)) : null;
  // /creators and /team: the people are written into the page (crawlers that don't run JavaScript see them too) and
  // into the structured data; the page's own script redraws them as before.
  let people = null;
  let peopleList = null;
  if (seoPage && seoPage.path === '/creators') {
    const list = seoCreators();
    if (list.length) {
      data = Buffer.from(data.toString('utf8')
        .replace('<div class="wall-grid" id="wall-grid"></div>', () => `<div class="wall-grid" id="wall-grid">${creatorSeo.wallHtml(list)}</div>`)
        .replace('<section id="wall" style="padding-top:16px" hidden>', '<section id="wall" style="padding-top:16px">'));
      people = list.map((c) => creatorSeo.creatorPerson(SEO_BASE, c));
      peopleList = list.map((c) => c.path);
    }
  } else if (seoPage && seoPage.path === '/team') {
    const team = seoTeam();
    if (team.length) {
      data = Buffer.from(data.toString('utf8').replace(/(<div[^>]*id="team"[^>]*>)[\s\S]*?(<\/div>)/, (m, a, b) => `${a}${creatorSeo.teamHtml(team)}${b}`));
      people = team.map((m) => creatorSeo.teamPerson(SEO_BASE, m));
    }
  }
  if (seoPage) data = Buffer.from(seo.injectSeo(data.toString('utf8'), { base: SEO_BASE, path: seoPage.path, site: seoSite(), plans: billing.publicPlans(), prelaunch: prelaunchPromise(), people, list: peopleList, post: blogPost ? { title: blogPost.title, description: blogPost.description, updated: blogPost.updated, faq: blogPost.faq } : null }));
    if (STRIP_COMMENTS && file.endsWith('.html')) data = Buffer.from(stripComments.stripHtml(data.toString('utf8')));
    const noindex = file.endsWith('dashboard.html') || file.endsWith('404.html');
    // The stream overlays may be framed by Tree Host's own pages (the creator card preview); nothing else may be framed.
    const frameable = file.endsWith('.html') && file.startsWith(path.join(PUBLIC, 'overlay') + path.sep);
    const csp = file.endsWith('.html') ? { 'Content-Security-Policy': pageCsp(data, req, { frameable }) } : {};
    // Public pages let the browser send origin-only referrers (cross-origin: origin only, no paths) so
    // the page-view beacon can attribute traffic; the dashboard keeps the stricter no-referrer.
    const referrerPolicy = file.endsWith('.html') && !noindex ? 'strict-origin-when-cross-origin' : 'no-referrer';
    res.writeHead(200, {
      ...(noindex ? { 'X-Robots-Tag': 'noindex' } : {}),
      'Content-Type': MIME[path.extname(file)] || 'application/octet-stream',
      'Cache-Control': file.endsWith('.woff2') ? 'public, max-age=604800' : 'no-cache', // fonts hardly ever change
      'X-Frame-Options': frameable ? 'SAMEORIGIN' : 'DENY',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': referrerPolicy,
      ...csp,
      ...(isHttps(req) ? { 'Strict-Transport-Security': 'max-age=31536000; includeSubDomains' } : {}),
    });
    // One page view per successful HTML response. Fire-and-forget: a broken counter store
    // must never stop the page from being served.
    if (file.endsWith('.html')) {
      try { metrics.count('pageview', { path: pathname, host: req.headers.host }); } catch {}
    }
    res.end(data);
  } catch {
    // Pages get the friendly 404 page; missing files (images, scripts) a plain 404.
    const page = !path.extname(file) || file.endsWith('.html');
    const body = page ? await fsp.readFile(path.join(PUBLIC, '404.html')).catch(() => null) : null;
    if (body) res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' }).end(body);
    else res.writeHead(404, { 'Content-Type': 'text/plain' }).end('Not found');
  }
}

/**
 * Content Security Policy for a page: scripts only from Tree Host itself (plus Google's Firebase sign-in SDK when
 * sign-in uses Firebase), and the page's own inline scripts by their exact hash, so an injected script can't run.
 * Images may come from any https site (Modrinth plugin icons, Minecraft heads); nothing may frame the page.
 */
const cspCache = new Map(); // page body hash -> header
/**
 * A page's Content-Security-Policy. opts.frameable: the stream overlays (/overlay/...), which Tree Host's own pages may
 * show in a frame (the creator card preview on the dashboard); every other page refuses to be framed at all.
 */
/** Which of the allowed embed hosts this page actually frames, as a frame-src fragment. */
function framedHosts(html) {
  const used = creatorVideo.FRAME_HOSTS.filter((h) => html.includes(`src="${h}/`));
  return used.length ? ` ${used.join(' ')}` : '';
}

/**
 * One job as a JobPosting, so a careers page can turn up in a job search rather than only to
 * somebody who already found the site. Only the fields we can answer honestly: no salary, because
 * these start unpaid and saying otherwise in structured data would be a lie told to a machine.
 */
function jobPostingGraph(base, job) {
  return {
    '@type': 'JobPosting',
    '@id': `${base}/jobs/${job.id}#posting`,
    title: job.title,
    description: [job.blurb, job.stack, job.access].filter(Boolean).join(' '),
    employmentType: 'VOLUNTEER',
    hiringOrganization: { '@id': `${base}/#organization` },
    jobLocationType: 'TELECOMMUTE',
    applicantLocationRequirements: { '@type': 'Country', name: 'Worldwide' },
    url: `${base}/jobs/${job.id}`,
    directApply: true,
    ...(job.minAge ? { experienceRequirements: `${job.minAge} or older` } : {}),
    ...(job.spots ? { totalJobOpenings: job.spots } : {}),
  };
}

function pageCsp(body, req, opts = {}) {
  const html = body.toString('utf8');
  const fb = TEAM ? firebase.publicConfig() : null;
  const key = `${crypto.createHash('sha1').update(html).digest('hex')}|${fb ? fb.authDomain : ''}|${isHttps(req)}|${!!opts.frameable}`; // the hash covers the iframes too, so framedHosts() needs no key of its own
  if (cspCache.has(key)) return cspCache.get(key);
  const hashes = [];
  for (const m of html.matchAll(/<script(\s[^>]*)?>([\s\S]*?)<\/script>/gi)) {
    const attrs = m[1] || '';
    if (/\ssrc\s*=/i.test(attrs) || /type\s*=\s*["']?application\/ld\+json/i.test(attrs)) continue; // files and data blocks
    // Browsers hash the script as parsed, with CRLF line endings turned into LF (files checked out on Windows have CRLF).
    hashes.push(`'sha256-${crypto.createHash('sha256').update(m[2].replace(/\r\n?/g, '\n'), 'utf8').digest('base64')}'`);
  }
  const google = fb ? ['https://www.gstatic.com', 'https://apis.google.com'] : []; // Firebase sign-in, and Google's sign-in pop-up helper
  // Cloudflare injects its Web Analytics beacon (static.cloudflareinsights.com) into pages on proxied
  // hostnames; it also posts results to cloudflareinsights.com. Allow both only when the site really
  // sits behind Cloudflare (TREEHOST_TRUST_CLOUDFLARE), same trust rule as clientIp().
  const cfAnalytics = TRUST_CLOUDFLARE ? ['https://static.cloudflareinsights.com'] : [];
  const header = [
    "default-src 'self'",
    `script-src 'self' ${[...google, ...cfAnalytics, ...hashes].join(' ')}`.trim(),
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https:",
    "font-src 'self'",
    "media-src 'self'",
    `connect-src 'self'${fb ? ' https://*.googleapis.com https://www.gstatic.com' : ''}${TRUST_CLOUDFLARE ? ' https://cloudflareinsights.com' : ''}`,
    // 'self': the dashboard shows the creator's own stream card in a preview (an overlay page, see frame-ancestors).
    // A creator page plays their stream and their featured video, which means framing YouTube, Twitch
    // or Kick. Those hosts are added only when the page actually carries such an iframe, and they come
    // from a list in src/creator-video.js rather than from the page - so a frame-src can never be
    // widened by something that got into the HTML.
    `frame-src 'self'${fb ? ` https://${fb.authDomain} https://accounts.google.com https://apis.google.com` : ''}${framedHosts(html)}`,
    opts.frameable ? "frame-ancestors 'self'" : "frame-ancestors 'none'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    ...(isHttps(req) ? ['upgrade-insecure-requests'] : []),
  ].join('; ');
  if (cspCache.size > 200) cspCache.clear();
  cspCache.set(key, header);
  return header;
}

// ---------- HTTP server ----------

async function handleRequest(req, res) {
  const host = req.headers.host || '';
  if (!TEAM) {
    // Personal mode: only this machine's browser may talk to us (blocks DNS rebinding).
    if (!LOCAL_HOSTS.has(host)) {
      res.writeHead(403).end('Forbidden');
      return;
    }
  }
  // Block cross-site requests: a browser request that changes something must come from our own page.
  // Behind a preview/deployment proxy the public host differs from the upstream host, so the
  // public URL's hostname is allowed too (TREEHOST_PUBLIC_URL). The proxy forwards its own Host
  // header, so a direct attack can't forge this — it must actually be our configured public host.
  const origin = req.headers.origin;
  const originHost = origin && origin.replace(/^https?:\/\//, '');
  const publicHost = PUBLIC_URL ? new URL(PUBLIC_URL).host : '';
  const seoHost = SEO_BASE ? new URL(SEO_BASE).host : '';
  // Render's own address (e.g. tree-host.onrender.com) keeps working when PUBLIC_URL is the custom domain.
  const renderHost = process.env.RENDER_EXTERNAL_HOSTNAME || '';
  if (req.method !== 'GET' && origin && originHost !== host && originHost !== publicHost && originHost !== seoHost && originHost !== renderHost) {
    res.writeHead(403).end('Forbidden');
    return;
  }
  // Host-header allowlist (blocks DNS rebinding and direct-IP probes in hosted mode): requests must
  // name one of our hosts. Behind Render/proxies the Host is the public host; locally it's localhost.
  if (HOSTED && host) {
    const allowedHosts = new Set([publicHost, seoHost, renderHost].filter(Boolean));
    allowedHosts.add('127.0.0.1:8080'); // Render's internal health checks hit the container directly
    // Our other names (treehost.online, www.) redirect to the site, keeping the path.
    if (REDIRECT_HOSTS.has(host.toLowerCase().replace(/:\d+$/, '')) && publicHost && (req.method === 'GET' || req.method === 'HEAD')) {
      res.writeHead(301, { Location: `${new URL(PUBLIC_URL).origin}${String(req.url || '/').startsWith('/') ? req.url : '/'}`, 'Cache-Control': 'public, max-age=3600' }).end();
      return;
    }
    if (!allowedHosts.has(host) && !LOCAL_HOSTS.has(host)) {
      console.error(`[Tree Host] request with unknown Host header: ${host}`);
      res.writeHead(403).end('Forbidden');
      return;
    }
  }

  let url;
  try {
    url = new URL(req.url, `http://${host || 'localhost'}`);
  } catch {
    res.writeHead(400).end('Bad request'); // e.g. 'GET http://[/': a full URL that doesn't parse
    return;
  }
  if (!url.pathname.startsWith('/api/')) {
    await serveStatic(req, res, url.pathname);
    return;
  }
  for (const r of routes) {
    if (r.method !== req.method) continue;
    const m = r.re.exec(url.pathname);
    if (!m) continue;
    const params = {};
    r.keys.forEach((k, i) => (params[k] = decodeOrNull(m[i + 1])));
    try {
      if (Object.values(params).includes(null)) throw httpError(400, 'That link is broken. Check the address and try again.', 'BAD_URL');
      if (!r.opts.public) {
        req.user = authenticate(req);
        if (!req.user) throw httpError(401, 'Please sign in.', 'AUTH');
        if (req.user.restriction && !r.opts.restrictedOk) {
          throw httpError(403, `Your account is ${req.user.restriction.type}. Open the dashboard to see why and to appeal.`, 'RESTRICTED');
        }
        if (r.opts.perm) requirePerm(req, r.opts.perm);
        if (url.pathname.startsWith('/api/admin/infra/')) infraGuard(req, req.method !== 'GET' && req.method !== 'HEAD');
      }
      const result = await r.handler(req, res, params, url.searchParams);
      if (result !== HANDLED) sendJson(res, 200, result === undefined ? { ok: true } : result);
    } catch (e) {
      // A TypeError/ReferenceError is a bug in Tree Host, not a bad request (e.g. a record loaded from the
      // Realtime Database without an empty array): log it with the route and answer 500, not a puzzling 400.
      if ((e instanceof TypeError || e instanceof ReferenceError) && !e.status) {
        console.error(`[Tree Host] ${req.method} ${url.pathname} crashed: ${e.stack || e.message}`);
        e.status = 500;
      }
      if (!res.headersSent) sendJson(res, e.status || 400, { error: publicMessage(e, req.user), code: e.code, ...(e.methods ? { methods: e.methods } : {}) });
    }
    return;
  }
  sendJson(res, 404, { error: 'Not found' });
}

// Whatever a request throws ends that request, not Tree Host: Node exits on an unhandled rejection, and the restart
// after a crash stops every customer's Minecraft server (docker.removeLeftovers).
const server = http.createServer((req, res) => {
  handleRequest(req, res).catch((e) => {
    console.error(`[Tree Host] ${req.method} ${String(req.url).slice(0, 200)} crashed: ${e.stack || e.message}`);
    if (!res.headersSent) res.writeHead(500).end();
    else res.destroy();
  });
});

function banner(lines) {
  const width = Math.max(...lines.map((l) => l.length)) + 6;
  console.log('  ' + '='.repeat(width));
  for (const l of lines) console.log(`  |  ${l.padEnd(width - 4)}|`);
  console.log('  ' + '='.repeat(width));
}

// ---------- live support chat (src/support-chat.js) ----------
// Customers chat from the bubble in the dashboard; staff with support.chat answer in Staff Console → Support chat.
// Every change goes out instantly over /api/events as a "chat" event to the customer and to every agent online.

const supportChat = new SupportChat();
const canAnswer = (u) => TEAM && rbac.can(u, 'support.chat');
const chatEmailed = new Map(); // chat id -> when we last emailed the customer about a reply

/** Sends one live event to the people it concerns (signed-in users whose id matches, or who can answer chats). */
function chatEvent(c, data, { toCustomer = true, toAgents = true } = {}) {
  const msg = `event: chat\ndata: ${JSON.stringify({ chatId: c.id, userId: c.userId, ...data })}\n\n`;
  for (const [res, user] of clients) {
    if (!user) continue;
    if ((toCustomer && user.id === c.userId) || (toAgents && canAnswer(user))) res.write(msg);
  }
}
const agentsOnline = () => {
  const ids = new Set();
  for (const user of clients.values()) if (user && canAnswer(user)) ids.add(user.id);
  return ids.size;
};
const customerOnline = (userId) => [...clients.values()].some((u) => u && u.id === userId);

/** A conversation the signed-in person may see: their own, or any if they answer chats. */
function chatFor(req, chatId) {
  const c = supportChat.get(chatId);
  if (c.userId !== req.user.id && !canAnswer(req.user)) throw httpError(404, 'That conversation no longer exists.');
  return c;
}
const sideOf = (req, c) => (c.userId === req.user.id ? 'customer' : 'staff');

/** Staff replied while the customer is away: one email (at most every 15 minutes per chat) so they come back. */
async function emailReply(req, c, m) {
  const u = auth.userById(c.userId);
  if (!u || !u.email || !mail.enabled() || customerOnline(u.id)) return;
  if (Date.now() - (chatEmailed.get(c.id) || 0) < 15 * 60000) return;
  chatEmailed.set(c.id, Date.now());
  const base = auth.settings.baseUrl || publicOrigin(req);
  await mail.send(u.email, 'Tree Host support replied to your chat', [
    `Hi ${u.username},`,
    `${m.name} from Tree Host support replied to "${c.subject}":`,
    `"${m.text.length > 400 ? `${m.text.slice(0, 400)}…` : m.text}"`,
  ], { text: 'Open the chat', url: `${base}/dashboard?chat=${c.id}` }).catch((e) => console.error(`[chat] reply email failed: ${e.message}`));
}

// Customers (and anyone with an account) ---------------------------------------------------------

/** Public support responsiveness (feature: trust through numbers, like the status page): median
 *  first-response time over the last 30 days, rounded so it never overpromises. */
route('GET', '/api/support/sla', () => {
  const s = supportChat.stats();
  return {
    answered: s.answered,
    // Round up to the nearest 5 minutes: "under 15 minutes" must always be true when shown.
    firstResponseMinutes: s.firstResponseMinMedian === null ? null : Math.ceil(s.firstResponseMinMedian / 5) * 5,
  };
}, { public: true });

route('GET', '/api/support/chats', (req) => {
  if (!TEAM) throw httpError(400, 'Support chat needs accounts.');
  return { agentsOnline: agentsOnline(), chats: supportChat.forUser(req.user.id).map((c) => supportChat.summary(c, 'customer')) };
});

route('POST', '/api/support/chats', async (req) => {
  if (!TEAM) throw httpError(400, 'Support chat needs accounts.');
  const b = await readJson(req);
  const serverId = b.serverId && manager.instances.get(b.serverId) && canView(req.user, manager.instances.get(b.serverId)) ? b.serverId : null;
  const c = await supportChat.create(req.user, { text: b.text, subject: b.subject, serverId, category: b.category });
  chatEvent(c, { type: 'new', chat: supportChat.summary(c, 'staff') }, { toCustomer: false });
  activity.log('people', req.user.username, `started a support chat: "${c.subject}"`);
  watchText(req, `${b.subject || ''}
${b.text || ''}`, { ref: c.id });
  staffNotices.add({ section: 'chat', perm: 'support.chat', title: 'New support chat', who: req.user.username, text: `${req.user.username}: "${c.subject}"`, link: `chat/${c.id}`, urgent: true });
  // A creator writing in is told to the people who run the program as well as to support, because
  // the answer is often theirs: a paused code, a payout that has not arrived, the Agreement.
  const cr = creators.ownedBy(req.user.id);
  if (cr) {
    staffNotices.add({
      section: 'chat', perm: 'creators.manage', title: `Creator ${cr.code} opened a support chat`,
      who: req.user.username, text: `"${c.subject}"`, link: `chat/${c.id}`,
    });
    activity.log('creators', req.user.username, `creator ${cr.code} started a support chat: "${c.subject}"`);
  }
  return supportChat.full(c, 'customer');
});

route('GET', '/api/support/chats/:id', (req, res, p) => {
  const c = chatFor(req, p.id);
  return { ...supportChat.full(c, sideOf(req, c)), agentsOnline: agentsOnline() };
});

route('POST', '/api/support/chats/:id/messages', async (req, res, p) => {
  const c = chatFor(req, p.id);
  const side = sideOf(req, c);
  if (c.status === 'closed' && side === 'customer') throw httpError(400, 'This chat is closed. Start a new one if you need more help.');
  const staff = side === 'staff' ? { roleLabel: rbac.role(req.user.role).label } : null;
  const wasUnassigned = !c.assignedTo;
  const body = await readJson(req);
  // Only the sender's own pending uploads can be attached, and only once: takePending removes them.
  const files = supportChat.takePending(c, Array.isArray(body.files) ? body.files.slice(0, 20) : []);
  const m = await supportChat.post(c, req.user, body.text, staff, files);
  // Customers only: staff quoting a payload back to explain it is not an attack on us.
  if (!staff) {
    watchText(req, m.text, { ref: c.id });
    // `from`, `userId`, `at` and `roleLabel` are built by the server and ignored here, so sending
    // them changes nothing - but trying to is sender spoofing and timestamp manipulation, and that
    // is worth knowing about.
    const tampering = inspectKeys(body, ['text', 'files']);
    if (tampering.hits.length) watchText(req, null, { ref: c.id, source: 'support-chat body', found: tampering });
  }
  chatEvent(c, { type: 'message', message: m, chat: supportChat.summary(c, 'staff') });
  if (staff) {
    if (wasUnassigned) audit(req, `answered the support chat of ${c.username}`);
    emailReply(req, c, m);
  }
  return m;
});

// Attaching a file to a support chat. The bytes are POSTed raw with the name in the query, the same
// way plugin jars are uploaded. src/attachments.js decides whether to accept them, from the BYTES -
// a .png that is really an SVG is refused, and the name we store is our own.
route('POST', '/api/support/chats/:id/attachments', async (req, res, p, q) => {
  const c = chatFor(req, p.id);
  const side = sideOf(req, c);
  if (c.status === 'closed' && side === 'customer') throw httpError(400, 'This chat is closed. Start a new one if you need more help.');

  const name = q.get('name') || 'attachment';
  const bytes = await readBytes(req, attachments.MAX_BYTES + 1);
  let accepted;
  try {
    accepted = attachments.accept({ bytes, name });
  } catch (e) {
    // A refusal is the customer's answer, not a server fault: pass the reason through as-is.
    if (e instanceof attachments.AttachmentError) throw httpError(e.status, e.message);
    throw e;
  }

  // The name they chose is still text we were sent, so it goes past the attack detection: a filename
  // is where traversal and double extensions show up, even though neither can reach the disk here.
  if (side === 'customer') watchText(req, name, { ref: c.id, source: 'attachment name' });

  const file = await supportChat.addAttachment(c, req.user, accepted);
  return { file, strippedBytes: accepted.strippedBytes };
});

// Serving one back. chatFor() already settles who may see this conversation, which is what keeps one
// customer out of another's attachments; everything else here is about the browser not being tricked
// into treating the file as something it is not.
route('GET', '/api/support/chats/:id/attachments/:fid', (req, res, p) => {
  const c = chatFor(req, p.id);
  const found = supportChat.findAttachment(c, p.fid);
  if (!found) throw httpError(404, 'That attachment is no longer here.');
  const { file } = found;

  let data;
  try {
    data = fs.readFileSync(supportChat.pathFor(c, file.id));
  } catch (e) {
    // The record is in the conversation but the bytes are not on disk. That is what a host with an
    // ephemeral data folder looks like after a deploy (TREEHOST_DATA on /tmp), so it gets a plain
    // answer rather than a 500 that reads like a bug.
    if (e.code === 'ENOENT') throw httpError(410, 'That attachment is no longer stored. Ask for it to be sent again.');
    throw e;
  }
  res.writeHead(200, {
    // Our sniffed type, never what the uploader claimed, and nosniff so the browser does not guess.
    'Content-Type': file.mime,
    'Content-Length': data.length,
    // Only real raster images are shown in the page; everything else downloads.
    'Content-Disposition': `${file.inline ? 'inline' : 'attachment'}; filename="${headerSafe(file.name)}"`,
    'X-Content-Type-Options': 'nosniff',
    // Someone else's support attachment must not sit in a shared cache.
    'Cache-Control': 'private, no-store',
    // Belt and braces: if anything ever did get served as HTML, it can do nothing.
    'Content-Security-Policy': "default-src 'none'; img-src 'self'; sandbox",
  });
  res.end(data);
  return HANDLED;
});

route('POST', '/api/support/chats/:id/read', async (req, res, p) => {
  const c = chatFor(req, p.id);
  const side = sideOf(req, c);
  await supportChat.read(c, side);
  chatEvent(c, { type: 'read', side, at: Date.now() });
  return { ok: true };
});

/** "is typing…" (not stored). */
route('POST', '/api/support/chats/:id/typing', (req, res, p) => {
  const c = chatFor(req, p.id);
  const side = sideOf(req, c);
  chatEvent(c, { type: 'typing', side, name: req.user.username }, { toCustomer: side === 'staff', toAgents: true });
  return { ok: true };
});

route('POST', '/api/support/chats/:id/close', async (req, res, p) => {
  const c = chatFor(req, p.id);
  const m = await supportChat.close(c, sideOf(req, c) === 'staff' ? `${req.user.username} (Tree Host support)` : req.user.username);
  if (m) chatEvent(c, { type: 'message', message: m, chat: supportChat.summary(c, 'staff') });
  return supportChat.full(c, sideOf(req, c));
});

// Staff ------------------------------------------------------------------------------------------

route('GET', '/api/admin/support/sla', () => supportChat.stats(), { perm: 'support.chat' });

route('GET', '/api/admin/support/chats', (req, res, p, q) => {
  const status = q.get('status') || 'active';
  const mine = supportChat.chats.filter((c) => (status === 'all' ? true : status === 'closed' ? c.status === 'closed' : c.status !== 'closed'));
  // Who is a creator, and who paid for priority support. Worked out once for the whole list: a
  // lookup per row would walk every creator and every subscription 200 times over.
  const marks = new Map();
  for (const c of mine) {
    if (marks.has(c.userId)) continue;
    const u = auth.userById(c.userId);
    const cr = u && creators.ownedBy(u.id);
    marks.set(c.userId, {
      creator: cr ? { code: cr.code, tier: tierFor(cr.stats.payingReferrals, creators.ladder()).label, paused: cr.status !== 'active' } : null,
      priority: prioritySupportFor(u),
    });
  }
  const list = mine
    // Waiting for an answer first, then priority support, then oldest-waiting - because "priority
    // support" was a plan feature and a badge that did not actually put anyone in front of anyone.
    .sort((a, b) => (b.status === 'open') - (a.status === 'open')
      || ((marks.get(b.userId) || {}).priority === true) - ((marks.get(a.userId) || {}).priority === true)
      || b.updatedAt - a.updatedAt)
    .slice(0, 200);
  // What makes a conversation urgent belongs in the list, where someone decides what to open first -
  // not only inside it once they already have. Built once for the whole list: profile() would rebuild
  // every profile and its timeline per row.
  const threats = new Map(threatWatch.profiles().filter((t) => t.userId).map((t) => [t.userId, t]));
  return {
    agentsOnline: agentsOnline(),
    chats: list.map((c) => {
      const t = threats.get(c.userId);
      const m = marks.get(c.userId) || {};
      return {
        ...supportChat.summary(c, 'staff'),
        ...(t ? { threat: { flag: t.flag, events: t.events, reviewed: !!t.reviewed } } : {}),
        ...(m.creator ? { creator: m.creator } : {}),
        ...(m.priority ? { priority: true } : {}),
      };
    }),
  };
}, { perm: 'support.chat' });

/** Who the customer is, next to the conversation: plans, servers, email. */
// Support escalating a conversation to Security. Deliberately available to anyone who answers
// chats, not just Security: the person reading the ticket is the one who notices, and making them
// ask someone with a bigger role first is how escalations do not happen.
route('POST', '/api/admin/support/chats/:id/flag-security', async (req, res, p) => {
  const c = supportChat.get(p.id);
  const body = await readJson(req);
  const reason = body.reason || '';
  if (!String(reason).trim()) throw httpError(400, 'Say what Security should look at.');
  const flag = await supportChat.flagSecurity(c, req.user, reason, { tell: !!body.tell, note: body.note });

  activity.log('security', 'Tree Host', `${req.user.username} flagged the support chat of ${c.username} for Security${flag.told ? ' and told them' : ' without telling them'}: "${flag.reason}"`);
  staffNotices.add({
    section: 'security', perm: 'security.view', title: 'Support flagged a chat',
    who: req.user.username,
    text: `${c.username}: ${flag.reason}${flag.told ? ' (the customer has been told)' : ' (the customer has NOT been told)'}`,
    link: `chat/${c.id}`, urgent: true,
  });
  // Whether the customer was told is in the audit log, not only on the ticket: it is the part of
  // this decision somebody may have to answer for later, either way round.
  audit(req, `flagged the support chat of ${c.username} for Security and ${flag.told ? 'told them' : 'did not tell them'}`);
  // The customer is told only when the person flagging chose it. Escalating somebody who is probing
  // the site and then announcing it teaches them to change approach before Security has read a word;
  // escalating somebody who reported a problem and saying nothing leaves them guessing. The UI
  // defaults to the safer of the two from what the attack detection already knows (see tellDefault).
  if (flag.told) chatEvent(c, { type: 'message', message: c.messages[c.messages.length - 1], chat: supportChat.summary(c, 'staff') });
  return flag;
}, { perm: 'support.chat' });

// Security signing it off. Kept separate from flagging, and behind security.act, so clearing a flag
// is a Security decision rather than something the reporter can undo.
route('POST', '/api/admin/support/chats/:id/resolve-security', async (req, res, p) => {
  const c = supportChat.get(p.id);
  const flag = await supportChat.resolveSecurity(c, req.user, (await readJson(req)).note || '');
  activity.log('security', 'Tree Host', `${req.user.username} cleared the Security flag on the support chat of ${c.username}`);
  audit(req, `cleared the Security flag on the support chat of ${c.username}`);
  return flag;
}, { perm: 'security.act' });

/**
 * Does this account get priority support? Three ways in, and the Creator Agreement (section 2)
 * promises the third, so it has to be true here and not only on the page that says it.
 */
function prioritySupportFor(u) {
  if (!u) return false;
  if (u.prioritySupport) return true; // given by staff
  if (billing.forUser(u.id).some((s) => s.prioritySupport && billing.usable(s))) return true; // bought with a plan
  const c = creators.ownedBy(u.id); // in the creator program, and still in good standing
  return !!(c && c.status === 'active' && creators.agreed(c));
}

/**
 * The creator behind an account, for the people answering its support chats: who they are, how they
 * are doing, and anything about their standing in the program that changes the answer. Returns null
 * for everyone else, including the accounts a creator referred.
 */
function creatorPanel(u) {
  const c = u && creators.ownedBy(u.id);
  if (!c) return null;
  const row = creators.row(c);
  return {
    code: c.code,
    name: c.name || '',
    handle: c.handle || '',
    platform: c.platform || '',
    status: c.status,
    tier: row.tier,
    payingReferrals: row.stats.payingReferrals || 0,
    signups: row.stats.signups || 0,
    earnedCents: row.stats.earnedCents || 0,
    balanceCents: row.stats.balanceCents || 0,
    // Two things that make a creator's question urgent in a way a plan never does: they are owed
    // money, or their code is paused and they may be writing in about exactly that.
    agreementStatus: row.agreementStatus,
    payoutDue: !!(row.payout && row.payout.due),
    paused: c.status !== 'active',
  };
}

route('GET', '/api/admin/support/chats/:id/customer', (req, res, p) => {
  const c = supportChat.get(p.id);
  const u = auth.userById(c.userId);
  if (!u) return { deleted: true, username: c.username };
  const servers = [...manager.instances.values()].filter((i) => i.cfg.owner === u.id).map((i) => ({ id: i.cfg.id, name: i.cfg.name, type: i.provider.label, version: i.cfg.version, running: !!i.proc || !!(i.demo && i.demo.alive) }));
  return {
    id: u.id,
    username: u.username,
    email: can(req.user, 'users.view') ? u.email || '' : '',
    role: u.role,
    roleLabel: rbac.role(u.role).label,
    mcName: u.mcName || '',
    createdAt: u.createdAt || null,
    restriction: u.restriction ? u.restriction.type : null,
    // What someone pays is billing data. Answering chats does not require knowing it, and the
    // Community role answers chats without ever seeing the People list, so it does not see this
    // either. Support and above still do.
    plans: can(req.user, 'users.view') || can(req.user, 'billing.view') ? billing.forUser(u.id).filter((s) => billing.usable(s)).map((s) => s.planName) : null,
    servers,
    otherChats: supportChat.forUser(u.id).filter((x) => x.id !== c.id).length,
    // What the attack detection has on them, so the agent reading the ticket is warned BEFORE they
    // are tempted to copy a "could you test this for me" snippet into their own session.
    threat: threatWatch.profile(u.id) || null,
    // Someone who brings Tree Host its customers, asking Tree Host for help. Support could not tell
    // before: a creator with 40 paying referrals and a new signup looked exactly the same.
    creator: creatorPanel(u),
    // Whether telling this person they have been escalated would be tipping them off. Used to pick
    // the default on the flag dialog, never to decide it on the agent's behalf.
    tellDefault: !(threatWatch.profile(u.id) || {}).flag,
    priority: prioritySupportFor(u),
  };
}, { perm: 'support.chat' });

route('POST', '/api/admin/support/chats/:id/claim', async (req, res, p) => {
  const c = supportChat.get(p.id);
  const m = await supportChat.claim(c, req.user);
  if (m) chatEvent(c, { type: 'message', message: m, chat: supportChat.summary(c, 'staff') });
  return supportChat.full(c, 'staff');
}, { perm: 'support.chat' });

route('POST', '/api/admin/support/chats/:id/reopen', async (req, res, p) => {
  const c = supportChat.get(p.id);
  const m = await supportChat.reopen(c, `${req.user.username} (Tree Host support)`);
  if (m) chatEvent(c, { type: 'message', message: m, chat: supportChat.summary(c, 'staff') });
  return supportChat.full(c, 'staff');
}, { perm: 'support.chat' });

// Team email (Staff Console → Mail) --------------------------------------------------------------
// support@, billing@, dmca@ and promotion@treehost.online arrive here through Resend receiving (see src/mailbox.js).
const mailbox = new Mailbox({ domain: env('MAIL_DOMAIN', 'treehost.online') });
const MAIL_INBOUND_SECRET = env('RESEND_INBOUND_SECRET', '');
let mailSaving = Promise.resolve();
const saveMailbox = () => (mailSaving = mailSaving.then(() => mailbox.save()).catch((e) => console.error(`[mail] couldn't save the mailbox: ${e.message}`)));
const staffSignature = (u, box = 'support') => { const p = u.staffEmailProfile || {}; return { firstName: p.firstName || u.username, lastName: p.lastName || '', avatarData: p.avatarData || '', role: rbac.role(u.role).label, contactEmail: mailbox.address(box || mailbox.accountOf(u.id) || 'support'), domain: mailbox.domain }; };
// Who is looking at the mail: their own work inbox (anyone on staff who has one), plus the team inboxes with mail.read.
// mail.staff.read (Owner by default) may also open any staff member's work inbox, read only and logged.
const mailViewer = (u) => ({
  userId: u.id,
  shared: can(u, 'mail.read'),
  all: can(u, 'mail.staff.read'),
  mine: mailbox.accountOf(u.id),
  // Restricted inboxes (security@) are not covered by mail.read: each needs its own permission, and
  // having it is enough on its own, so Security does not need Mail access to everything to answer a report.
  restricted: Object.entries(RESTRICTED_BOXES).filter(([, perm]) => can(u, perm)).map(([box]) => box),
});
const mayListAccounts = (u) => can(u, 'mail.accounts') || can(u, 'mail.accounts.view');
const mailGate = (u) => {
  const v = mailViewer(u);
  if (!v.shared && !v.mine && !v.all && !v.restricted.length) throw httpError(403, "You don't have a work email yet. Ask the Owner to make you one (Staff Console → Mail → Work emails).");
  return v;
};
const mailThread = (u, id, v = mailGate(u)) => {
  const t = mailbox.get(id);
  if (!mailbox.canSee(t, v.userId, v.shared, v.all, v.restricted)) throw httpError(404, 'That conversation no longer exists.');
  return { v, t };
};
// Personal inbox: only its owner may send. Team inbox: mail.send - except a restricted one (security@),
// where the permission that opens it is also the one that answers it. Someone with mail.send and no
// security.view cannot reply to a vulnerability report, and never sees it in the first place.
const mayAnswer = (u, t) => {
  if (t.owner) return t.owner === u.id;
  const perm = mailbox.restrictedPerm(t.box);
  return perm ? can(u, perm) : can(u, 'mail.send');
};
const deleteMailThread = (u, t) => {
  if (!mailbox.removeThread(t.id)) throw httpError(404, 'That conversation no longer exists.');
  activity.log('mail', u.username, `deleted thread ${t.subject} from ${t.box}@`);
};
const mailBulkActions = new Map([
  ['delete', deleteMailThread],
  ['read', (u, t) => mailbox.markRead(t)],
  ['unread', (u, t) => mailbox.markUnread(t)],
  ['close', (u, t) => mailbox.setStatus(t, 'closed')],
  ['reopen', (u, t) => mailbox.setStatus(t, 'open')],
]);
/**
 * Until 2026-11-10 the Mail settings name was cleaned with a regex that also removed every lowercase "r" and "n"
 * ("Jackson" was saved as "Jackso"). Repairs those names from the full name given when the work address was made, but
 * only when the saved name is exactly that name with its r/n letters taken out (never a guess). Runs at startup.
 */
const repairStrippedName = (profile, fullName) => {
  const full = String(fullName || '').trim().replace(/\s+/g, ' ');
  if (!full || !/[rn]/.test(full)) return null;
  const saved = [profile.firstName, profile.lastName].filter(Boolean).join(' ');
  if (!saved || saved === full || saved.toLowerCase() !== full.replace(/[rn]/g, '').toLowerCase()) return null;
  // Same number of words as before: first word(s) as the first name, the rest as the last name.
  const words = full.split(' ');
  const firstWords = String(profile.firstName || '').trim().split(/\s+/).filter(Boolean).length || 1;
  return { firstName: words.slice(0, firstWords).join(' '), lastName: words.slice(firstWords).join(' ') };
};
async function repairStrippedSignatureNames() {
  let fixed = 0;
  for (const a of mailbox.listAccounts()) {
    const u = auth.userById(a.userId);
    if (!u || !u.staffEmailProfile) continue;
    const r = repairStrippedName(u.staffEmailProfile, a.displayName);
    if (!r) continue;
    u.staffEmailProfile = { ...u.staffEmailProfile, ...r };
    fixed++;
  }
  if (fixed) {
    await auth.save();
    console.log(`  Repaired ${fixed} email signature name(s) that had lost their r/n letters.`);
  }
}

/** A staff member's name as they set it in Account → Mail settings ("" if they haven't). */
const signatureNameOf = (u) => {
  const p = (u && u.staffEmailProfile) || {};
  return [p.firstName, p.lastName].filter(Boolean).join(' ').trim();
};
// A work address as staff see it: its owner's current name, photo and role (not what was typed when it was made).
const accountView = (a) => {
  const u = auth.userById(a.userId);
  return {
    ...a,
    username: u ? u.username : a.username,
    role: u ? rbac.role(u.role).label : '',
    signatureName: (u && signatureNameOf(u)) || a.displayName || '',
    photo: (u && (u.staffEmailProfile || {}).avatarData) || a.avatarUrl || '',
    missing: !u,
  };
};
// From-name on work email: the sender's current signature name, else the name given when the address was made.
const outgoing = (u, d, t) => (t.owner ? { ...d.email, personal: true, fromName: signatureNameOf(u) || (mailbox.accounts[t.box] || {}).name || u.username } : d.email);

/// Mail settings (Account → Mail settings): the name and photo in your email signature, an out-of-office reply for your
// work inbox, and whether "close after sending" starts ticked. Role and address stay account-controlled.
const mailPrefsOf = (u) => {
  const p = u.staffEmailProfile || {};
  const ar = p.autoReply || {};
  return {
    firstName: p.firstName || '', lastName: p.lastName || '', avatarData: p.avatarData || '',
    role: rbac.role(u.role).label, contactEmail: mailbox.address(mailbox.accountOf(u.id) || 'support'), domain: mailbox.domain,
    hasWorkEmail: !!mailbox.accountOf(u.id),
    autoReply: { on: !!ar.on, subject: ar.subject || '', text: ar.text || '', until: ar.until || null },
    closeAfterSend: !!p.closeAfterSend,
  };
};
/** Is this person's out-of-office reply on right now? (It stops by itself after its end date.) */
const autoReplyActive = (u) => {
  const ar = (u && u.staffEmailProfile && u.staffEmailProfile.autoReply) || {};
  return !!(ar.on && ar.text && (!ar.until || Date.now() < ar.until));
};
const cleanName = (s) => String(s || '').replace(/[<>\r\n"\\]/g, '').trim().slice(0, 50);

route('GET', '/api/account/staff-email-profile', (req) => {
  if (!rbac.isStaff(req.user)) throw httpError(403, 'Staff only.');
  return mailPrefsOf(req.user);
}, { perm: 'console.access' });

// Every field is optional: send only what changed (a new photo doesn't need the name filled in first).
route('PUT', '/api/account/staff-email-profile', async (req) => {
  if (!rbac.isStaff(req.user)) throw httpError(403, 'Staff only.');
  const body = await readJson(req);
  const next = { ...(req.user.staffEmailProfile || {}) };
  if (body.firstName !== undefined) {
    next.firstName = cleanName(body.firstName);
    if (!next.firstName) throw httpError(400, 'Enter your first name.');
  }
  if (body.lastName !== undefined) next.lastName = cleanName(body.lastName); // optional: some people use one name
  if (body.avatarData !== undefined) {
    const avatarData = String(body.avatarData || '');
    if (avatarData && !/^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/.test(avatarData)) throw httpError(400, 'Upload a picture (your browser turns it into a JPG).');
    if (avatarData) {
      const imageBytes = Buffer.from(avatarData.slice(23), 'base64');
      if (imageBytes.length > 120 * 1024) throw httpError(413, 'Profile pictures must be under 120 KB after resizing.');
      if (imageBytes.length < 4 || imageBytes[0] !== 0xff || imageBytes[1] !== 0xd8 || imageBytes[imageBytes.length - 2] !== 0xff || imageBytes[imageBytes.length - 1] !== 0xd9) throw httpError(400, 'That file is not a valid JPEG image.');
    }
    next.avatarData = avatarData;
  }
  if (body.closeAfterSend !== undefined) next.closeAfterSend = !!body.closeAfterSend;
  if (body.autoReply !== undefined) {
    const a = body.autoReply || {};
    const text = String(a.text || '').replace(/\r/g, '').trim().slice(0, 2000);
    const until = a.until ? Date.parse(a.until) || Number(a.until) || null : null;
    if (a.on && !text) throw httpError(400, 'Write the out-of-office message first.');
    if (a.on && until && until < Date.now()) throw httpError(400, 'The end date is in the past.');
    next.autoReply = { on: !!a.on, subject: String(a.subject || '').replace(/[\r\n]/g, ' ').trim().slice(0, 120), text, until };
  }
  req.user.staffEmailProfile = next;
  await auth.save();
  return mailPrefsOf(req.user);
}, { perm: 'console.access' });

// The last time received email couldn't be read (e.g. a send-only Resend key): shown at the top of Mail until it works.
let mailProblem = null;

/** A personal inbox whose owner has an out-of-office reply on: answer once per sender every few days. */
async function sendAutoReply(t, email) {
  const a = mailbox.accounts[t.box];
  const owner = a && auth.userById(a.userId);
  if (!t.owner || !owner || !autoReplyActive(owner) || !mailbox.shouldAutoReply(t, email)) return;
  const ar = owner.staffEmailProfile.autoReply;
  const d = mailbox.draftReply(t, ar.text, staffSignature(owner, t.box));
  if (ar.subject) d.email.subject = ar.subject;
  try {
    await mail.sendReply({ ...outgoing(owner, d, t), autoReply: true, quote: null });
    d.message.by = `${owner.username} (auto-reply)`;
    d.message.auto = true;
    mailbox.recordSent(t, d.message);
    t.unread = Math.max(1, t.unread || 0); // an auto-reply doesn't mean they've read it
  } catch (e) {
    console.error(`[mail] out-of-office reply failed: ${e.message}`);
  }
}

const mailNotice = (t) => {
  const last = [...t.messages].reverse().find((m) => m.dir === 'in') || {};
  // A personal inbox's notice goes only to its owner; an assigned team email only to the person it's assigned to.
  const to = t.owner || (t.assignee && t.assignee.userId) || null;
  staffNotices.add({ section: 'mail', perm: t.owner ? 'console.access' : 'mail.read', to, title: t.assignee && !t.owner ? `New reply on your ${t.box}@ email` : `New email to ${t.box}@`, text: `${last.fromName || last.from}: "${t.subject}"`, link: `mail/${t.id}` });
};
// A conversation as sent to the Staff Console: each message's stored HTML is left out (it's shown in its own sandboxed
// frame from the route below) and replaced by hasHtml.
const threadOut = (t, extra = {}) => ({ ...t, messages: t.messages.map(({ html, ...m }) => ({ ...m, hasHtml: !!html, attachments: (m.attachments || []).map(({ content, contentThreadId, ...a }) => ({ ...a, downloadUrl: a.id ? '/api/admin/mail/' + encodeURIComponent(t.id) + '/attachment/' + encodeURIComponent(a.id) : null })) })), ...extra });

// One email's own design (images, buttons, links), as its own page for an <iframe>. The browser locks it down:
// no scripts at all, no forms, no plugins; only images, styles and fonts load; links open in a new tab without telling
// the site where they came from. ?images=0 blocks remote images (the default for emails that failed sender checks).
route('GET', '/api/admin/mail/:id/html/:mid', (req, res, p, q) => {
  const { t } = mailThread(req.user, p.id);
  const m = t.messages.find((x) => x.id === p.mid);
  if (!m || !m.html) throw httpError(404, 'That email has no HTML version.');
  const images = q.get('images') !== '0';
  const inner = m.html
    .replace(/<!doctype[^>]*>/gi, '')
    .replace(/<\/?(html|head|body)\b[^>]*>/gi, '');
  const doc = `<!doctype html><html><head><meta charset="utf-8"><base target="_blank"><meta name="referrer" content="no-referrer">
<style>html,body{margin:0;padding:0;background:#fff;color:#111}body{padding:14px;font:14px/1.5 -apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;overflow-wrap:anywhere}img{max-width:100%;height:auto}table{max-width:100%}a{color:#1a73e8}</style>
</head><body>${inner}</body></html>`;
  res.writeHead(200, {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'private, no-store',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'SAMEORIGIN',
    'Referrer-Policy': 'no-referrer',
    'Content-Security-Policy': `default-src 'none'; img-src ${images ? 'https: data:' : 'data:'}; style-src 'unsafe-inline'; font-src https: data:; script-src 'none'; form-action 'none'; base-uri 'self'; frame-ancestors 'self'; sandbox allow-same-origin allow-popups allow-popups-to-escape-sandbox`,
  });
  res.end(doc);
  return HANDLED;
}, { perm: 'console.access' });

// Who team email can be assigned to: staff who can read the team inboxes.
const mailAssignable = (box = '') => {
  // A restricted inbox can only be handed to someone who may open it. Assigning a vulnerability
  // report to a billing agent would mean telling them it exists.
  const perm = mailbox.restrictedPerm(box);
  return auth.users.filter((u) => rbac.isStaff(u) && !u.restriction && can(u, perm || 'mail.read'))
    .map((u) => ({ id: u.id, username: u.username, name: [((u.staffEmailProfile || {}).firstName) || '', ((u.staffEmailProfile || {}).lastName) || ''].join(' ').trim() }))
    .sort((a, b) => a.username.localeCompare(b.username));
};

// Assign a team-inbox email (support@, billing@...) to a staff member, or unassign it (userId: null). Needs mail.send.
route('POST', '/api/admin/mail/:id/assign', async (req, res, p) => {
  const body = await readJson(req);
  const { t } = mailThread(req.user, p.id);
  if (t.owner) throw httpError(400, "Work inbox email belongs to its owner and can't be assigned.");
  if (!can(req.user, 'mail.send')) throw httpError(403, "You can't assign team email.", 'PERM');
  let target = null;
  if (body.userId) {
    target = auth.userById(String(body.userId));
    const needs = mailbox.restrictedPerm(t.box);
    if (!target || !rbac.isStaff(target) || !can(target, needs || 'mail.read')) {
      throw httpError(400, needs
        ? `That person can't open ${t.box}@, so it can't be assigned to them.`
        : "That person can't read team email, so it can't be assigned to them.");
    }
  }
  if (mailbox.assign(t, target, req.user.username)) {
    await saveMailbox();
    activity.log('mail', req.user.username, target ? `assigned "${t.subject}" (${t.box}@) to ${target.username}` : `unassigned "${t.subject}" (${t.box}@)`);
    if (target && target.id !== req.user.id) {
      staffNotices.add({ section: 'mail', perm: mailbox.restrictedPerm(t.box) || 'mail.read', to: target.id, title: `${req.user.username} assigned you an email`, text: `${t.contactName || t.contact}: "${t.subject}" (${t.box}@)`, link: `mail/${t.id}` });
    }
  }
  return threadOut(t, { canReply: mayAnswer(req.user, t), canDelete: mayAnswer(req.user, t) });
}, { perm: 'console.access' });

// Resend posts `email.received` here (signed with the webhook's secret). Anything else is refused.
route('POST', '/api/mail/inbound', async (req) => {
  const raw = await readRaw(req, 512 * 1024);
  if (!MAIL_INBOUND_SECRET) throw httpError(404, 'Team email is not set up on this site.');
  if (!verifySvix(req.headers, raw, MAIL_INBOUND_SECRET)) throw httpError(401, 'Bad signature');
  let body;
  try { body = JSON.parse(raw); } catch { throw httpError(400, 'Bad JSON'); }
  if (body.type !== 'email.received' || !body.data || !body.data.email_id) return { ok: true, ignored: true };
  const id = String(body.data.email_id);
  let email;
  try {
    email = await mail.fetchReceived(id);
  } catch (e) {
    // Never lose an email: file it now from the webhook's own details (sender, subject, recipients), say why the
    // text is missing, and answer 503 so Resend tries again later; the retry fills the text in.
    mailProblem = { message: e.message, at: Date.now(), key: e.code === 'RESEND_KEY' };
    console.error(`[mail] couldn't read received email ${id}: ${e.message}`);
    if (!mailbox.isPending(id)) {
      const t = mailbox.ingest({ ...body.data, id, pending: true, pendingReason: e.message, headers: {} });
      if (t) {
        await saveMailbox();
        mailNotice(t);
      }
    }
    throw httpError(503, `Filed without its text for now: ${e.message}`);
  }
  mailProblem = null;
  const full = { ...email, id: email.id || id };
  if (mailbox.complete(full)) {
    await saveMailbox();
    return { ok: true, completed: true };
  }
  const t = mailbox.ingest(full);
  if (t) {
    await sendAutoReply(t, full);
    await saveMailbox();
    mailNotice(t);
  }
  return { ok: true };
}, { public: true });

// Mark as unread: stays bold (and counted) until it's opened again.
route('POST', '/api/admin/mail/:id/unread', async (req, res, p) => {
  const { t } = mailThread(req.user, p.id);
  if (mailbox.isOthers(t, req.user.id)) throw httpError(403, "You can read this inbox but not change it.");
  mailbox.markUnread(t);
  await saveMailbox();
  return { ok: true };
}, { perm: 'console.access' });

route('POST', '/api/admin/mail/bulk', async (req) => {
  const viewer = mailGate(req.user);
  const { action, ids } = (await readJson(req)) || {};
  const apply = mailBulkActions.get(action);
  if (!apply) throw httpError(400, 'Choose a mail action.');
  if (!Array.isArray(ids) || !ids.length || ids.length > MAIL_LIST_LIMIT ||
      ids.some((id) => typeof id !== 'string' || !id.trim() || id.length > 128)) {
    throw httpError(400, `Select between 1 and ${MAIL_LIST_LIMIT} conversations.`);
  }

  const updated = [];
  const skipped = [];
  for (const id of new Set(ids)) {
    try {
      const { t } = mailThread(req.user, id, viewer);
      if (!mayAnswer(req.user, t)) {
        skipped.push({ id, reason: 'read-only' });
        continue;
      }
      apply(req.user, t);
      updated.push(id);
    } catch (e) {
      if (e.status !== 404) throw e;
      skipped.push({ id, reason: 'unavailable' });
    }
  }
  if (updated.length) await saveMailbox();
  return { updated, skipped };
}, { perm: 'console.access' });

route('GET', '/api/admin/mail', (req, res, p, q) => {
  const v = mailGate(req.user);
  const boxUnread = (b, owner) => mailbox.threads.filter((t) => t.box === b && (t.owner || null) === owner && t.status === 'open').reduce((n, t) => n + (t.unread || 0), 0);
  return {
    configured: { receiving: !!MAIL_INBOUND_SECRET, sending: mail.enabled() },
    // Received email couldn't be read lately: everyone sees that mail may be missing its text; people who manage
    // work emails also see the reason (it's a setup problem they can fix).
    problem: mailProblem && Date.now() - mailProblem.at < 2 * 86400000
      ? { at: mailProblem.at, message: can(req.user, 'mail.accounts') ? mailProblem.message : 'Some new emails are missing their text. The Owner has been told how to fix it.' } : null,
    prefs: { closeAfterSend: !!(req.user.staffEmailProfile || {}).closeAfterSend, autoReplyOn: autoReplyActive(req.user), signatureName: [staffSignature(req.user).firstName, staffSignature(req.user).lastName].filter(Boolean).join(' ') },
    mine: v.mine ? { id: v.mine, address: mailbox.address(v.mine), unread: boxUnread(v.mine, req.user.id) } : null,
    boxes: mailbox.boxesFor(v.restricted)
      .filter((b) => v.shared || mailbox.restrictedPerm(b))
      .map((b) => ({ id: b, address: mailbox.address(b), unread: boxUnread(b, null), restricted: !!mailbox.restrictedPerm(b) })),
    canSend: can(req.user, 'mail.send') || v.restricted.length > 0,
    canManage: can(req.user, 'mail.accounts'),
    canBlock: can(req.user, 'mail.block'),
    canViewAccounts: mayListAccounts(req.user),
    blocked: mailbox.listBlocked(),
    // Other staff members' work inboxes (mail.staff.read): listed so they can be opened on purpose, never mixed in.
    staffBoxes: v.all ? mailbox.listAccounts().filter((a) => a.userId !== req.user.id).map((a) => { const x = accountView(a); return { id: a.name, address: a.address, username: x.username, name: x.signatureName }; }) : [],
    recipients: (v.mine || can(req.user, 'mail.send') || v.restricted.length) ? mailbox.listAccounts().filter((a) => a.userId !== req.user.id && auth.userById(a.userId)).map((a) => { const x = accountView(a); return { address: a.address, username: x.username, name: x.signatureName }; }) : [],
    unread: mailbox.unreadCount(v),
    // Assigning team email: who it can go to (for people who may assign), and how many open emails are mine.
    canAssign: (v.shared && can(req.user, 'mail.send')) || v.restricted.length > 0,
    assignable: v.shared && can(req.user, 'mail.send') ? mailAssignable() : [],
    // Each restricted inbox has its own shortlist, since mail.read is not what opens it.
    assignableIn: Object.fromEntries(v.restricted.map((b) => [b, mailAssignable(b)])),
    assignedToMe: v.shared || v.restricted.length ? mailbox.assignedCount(req.user.id) : 0,
    threads: mailbox.list({
      box: q.get('box') || '', status: q.get('status') || 'open', q: q.get('q') || '',
      assigned: ['me', 'none'].includes(q.get('assigned')) ? q.get('assigned') : '',
      viewer: v, canChange: (t) => mayAnswer(req.user, t),
    }),
  };
}, { perm: 'console.access' });

// Work emails: the Owner (and Admins) give staff accounts their own name@treehost.online.
route('GET', '/api/admin/mail/accounts', (req) => {
  if (!mayListAccounts(req.user)) throw httpError(403, "You don't have permission to see work emails.", 'PERM');
  return {
  domain: mailbox.domain,
  canManage: can(req.user, 'mail.accounts'),
  canBlock: can(req.user, 'mail.block'),
  accounts: mailbox.listAccounts().map(accountView),
  staff: auth.users.filter((u) => rbac.isStaff(u)).map((u) => ({ id: u.id, username: u.username, role: rbac.role(u.role).label, address: mailbox.accountOf(u.id) ? mailbox.address(mailbox.accountOf(u.id)) : null })),
  blocked: mailbox.listBlocked(),
  };
}, { perm: 'console.access' });

route('GET', '/api/admin/mail/blocked', (req) => {
  if (!can(req.user, 'mail.block')) throw httpError(403, 'You cannot block email senders.', 'PERM');
  return { blocked: mailbox.listBlocked() };
}, { perm: 'console.access' });

route('POST', '/api/admin/mail/block', async (req) => {
  if (!can(req.user, 'mail.block')) throw httpError(403, 'You cannot block email senders.', 'PERM');
  const body = await readJson(req);
  const address = String(body.address || body.sender || '').trim();
  const list = mailbox.blockSender(address);
  await saveMailbox();
  return { blocked: list, address };
}, { perm: 'console.access' });

route('DELETE', '/api/admin/mail/block/:address', async (req) => {
  if (!can(req.user, 'mail.block')) throw httpError(403, 'You cannot block email senders.', 'PERM');
  const list = mailbox.unblockSender(req.params.address);
  await saveMailbox();
  return { blocked: list };
}, { perm: 'console.access' });

route('POST', '/api/admin/mail/accounts', async (req) => {
  const body = await readJson(req);
  const u = auth.userById(String(body.userId || ''));
  if (!u || !rbac.isStaff(u)) throw httpError(400, 'Work emails are for staff accounts. Give them a staff role first.');
  const a = mailbox.addAccount(body.name, { ...u, displayName: String(body.displayName || '').trim() }, req.user.username, Date.now(), String(body.avatarUrl || '').trim());
  await saveMailbox();
  activity.log('mail', req.user.username, `made the work email ${a.address} for ${u.username}`);
  return a;
}, { perm: 'mail.accounts' });

route('DELETE', '/api/admin/mail/accounts/:name', async (req, res, p) => {
  const a = mailbox.accounts[String(p.name).toLowerCase()];
  mailbox.removeAccount(p.name);
  await saveMailbox();
  activity.log('mail', req.user.username, `removed the work email ${mailbox.address(String(p.name).toLowerCase())}${a ? ` (${a.username})` : ''}`);
  return { ok: true };
}, { perm: 'mail.accounts' });

route('GET', '/api/admin/mail/:id', (req, res, p) => {
  const { t } = mailThread(req.user, p.id);
  if (mailbox.isOthers(t, req.user.id)) {
    // Someone else's work inbox: leave it unread for them, and write down that it was opened.
    const a = mailbox.accounts[t.box];
    activity.log('mail', req.user.username, `opened ${a ? a.username : 'a former staff member'}'s work email (${mailbox.address(t.box)}): "${t.subject}"`);
    return threadOut(t, { unread: 0, canReply: false, canDelete: false, othersInbox: { address: mailbox.address(t.box), username: a ? a.username : '' } });
  }
  if (t.unread) { mailbox.markRead(t); saveMailbox(); }
  return threadOut(t, { canReply: mayAnswer(req.user, t), canDelete: mayAnswer(req.user, t) });
}, { perm: 'console.access' });

route('GET', '/api/admin/mail/:id/attachment/:aid', (req, res, p) => {
  const { t } = mailThread(req.user, p.id);
  const message = t.messages.find((m) => (m.attachments || []).some((a) => a.id === p.aid));
  let file = message && (message.attachments || []).find((a) => a.id === p.aid);
  if (file && !file.content && file.contentThreadId) {
    const source = mailbox.threads.find((item) => item.id === file.contentThreadId);
    file = source && source.messages.flatMap((m) => m.attachments || []).find((a) => a.id === p.aid);
  }
  if (!file || !file.content) throw httpError(404, 'That attachment is no longer available.');
  const bytes = Buffer.from(file.content, 'base64');
  const safeName = String(file.name || 'attachment').replace(/[\r\n"\\]/g, '_').slice(0, 160);
  res.writeHead(200, { 'Content-Type': file.type || 'application/octet-stream', 'Content-Length': bytes.length, 'Content-Disposition': 'attachment; filename="' + safeName.replace(/[^\x20-\x7E]/g, '_') + '"; filename*=UTF-8\'\'' + encodeURIComponent(safeName), 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, no-store' });
  res.end(bytes);
  return HANDLED;
}, { perm: 'console.access' });

route('DELETE', '/api/admin/mail/:id', async (req, res, p) => {
  const { t } = mailThread(req.user, p.id);
  if (!mayAnswer(req.user, t)) throw httpError(403, 'You can read this inbox but not delete it.');
  deleteMailThread(req.user, t);
  await saveMailbox();
  return { ok: true, id: t.id };
}, { perm: 'console.access' });

route('POST', '/api/admin/mail/:id/reply', async (req, res, p) => {
  const body = await readJson(req, 14 * 1024 * 1024);
  const { t } = mailThread(req.user, p.id);
  if (!mayAnswer(req.user, t)) throw httpError(403, "You can read this inbox but not answer from it.");
  const d = mailbox.draftReply(t, body.text, staffSignature(req.user, t.box), body.attachments || []);
  d.message.by = req.user.username;
  d.message.avatarUrl = (req.user.staffEmailProfile || {}).avatarData || '';
  let internalPeer = null;
  if (t.internal) {
    internalPeer = mailbox.deliverInternalReply(t, d.message, signatureNameOf(req.user) || req.user.username);
  } else {
    try { await mail.sendReply(outgoing(req.user, d, t)); } catch (e) { throw httpError(502, e.message); }
    mailbox.recordSent(t, d.message);
  }
  // Answering a team email nobody had taken makes it yours (like claiming a support chat).
  if (!t.owner && !t.assignee) mailbox.assign(t, req.user, req.user.username);
  if (body.close) mailbox.setStatus(t, 'closed');
  await saveMailbox();
  if (internalPeer) staffNotices.add({ section: 'mail', perm: 'console.access', to: internalPeer.owner, title: 'New internal email from ' + (signatureNameOf(req.user) || req.user.username), text: mailbox.address(t.box) + ': ' + JSON.stringify(t.subject), link: 'mail/' + internalPeer.id });
  activity.log('mail', req.user.username, `replied to ${t.contact} from ${t.box}@`);
  return threadOut(t, { canReply: true });
}, { perm: 'console.access' });

route('POST', '/api/admin/mail/send', async (req) => {
  const body = await readJson(req, 14 * 1024 * 1024);
  const v = mailGate(req.user);
  const d = mailbox.draftNew(body, staffSignature(req.user, body.box), { mine: v.mine, owner: req.user.id, shared: can(req.user, 'mail.send'), restricted: v.restricted });
  d.message.by = req.user.username;
  d.message.avatarUrl = (req.user.staffEmailProfile || {}).avatarData || '';
  if (d.internal) {
    if (d.internal.userId === req.user.id) throw httpError(400, 'You cannot send an internal email to your own work address.');
    const senderAddress = mailbox.address(d.thread.box);
    const senderName = signatureNameOf(req.user) || req.user.username;
    const recipientThread = mailbox.deliverInternal(d.thread, d.message, { name: d.internal.name, userId: d.internal.userId }, senderAddress, senderName);
    await saveMailbox();
    staffNotices.add({ section: 'mail', perm: 'console.access', to: d.internal.userId, title: 'New internal email from ' + senderName, text: senderAddress + ': ' + JSON.stringify(d.thread.subject), link: 'mail/' + recipientThread.id });
    activity.log('mail', req.user.username, 'sent internal email to ' + d.internal.name + '@');
    return threadOut(d.thread, { canReply: true });
  }
  try { await mail.sendReply(outgoing(req.user, d, d.thread)); } catch (e) { throw httpError(502, e.message); }
  mailbox.recordSent(d.thread, d.message);
  await saveMailbox();
  activity.log('mail', req.user.username, 'emailed ' + d.thread.contact + ' from ' + d.thread.box + '@');
  return threadOut(d.thread, { canReply: true });
}, { perm: 'console.access' });

route('POST', '/api/admin/mail/:id/status', async (req, res, p) => {
  const body = await readJson(req);
  const { t } = mailThread(req.user, p.id);
  if (!mayAnswer(req.user, t)) throw httpError(403, "You can read this inbox but not change it.");
  mailbox.setStatus(t, String(body.status || ''));
  await saveMailbox();
  return threadOut(t, { canReply: true });
}, { perm: 'console.access' });

async function main() {
  console.log('  Starting Tree Host...');
  if (TEAM) {
    await migrateTeamData();
    await auth.init();
    await rbac.init();
    // Local test sites (http://localhost...) make the first account the admin; real sites use TREEHOST_ADMIN_EMAILS.
    auth.signupCode = env('SIGNUP_CODE', '');
    auth.allowFirstAdmin = !auth.adminEmails.size && (!HOSTED || /^http:\/\/(localhost|127\.0\.0\.1)[:/]/.test(PUBLIC_URL + '/'));
    auth.defaultRole = env('DEFAULT_ROLE', '');
    await billing.init();
    await ads.init();
    await waitlist.init();
    if (waitlist.attachAll()) await waitlist.save();
    await creators.init();
    await streamOverlay.init().catch((e) => console.error(`[overlay] couldn't load the stream overlay state: ${e.message}`));
    await moderation.init();
    await gameReports.init();
    await supportChat.load();
    await jobs.load().catch((e) => console.error(`[jobs] couldn't load job applications: ${e.message}`));
    // Every job hands out a role when it is accepted. A job pointing at a role nobody defined would
    // be an accept button that cannot work, so it is caught here and not by the person pressing it.
    for (const j of JOBS) {
      if (!rbac.roles.some((r) => r.id === j.role)) console.error(`  ⚠️  Job "${j.id}" offers role "${j.role}", which does not exist (src/rbac.js).`);
    }
    await mailbox.load().catch((e) => console.error(`[mail] couldn't load the mailbox: ${e.message}`));
    await repairStrippedSignatureNames().catch((e) => console.error(`[mail] couldn't repair signature names: ${e.message}`));
    // The persisted staging switch (Staff Console → Settings) wins once the store is loaded;
    // the env var only seeds a fresh site (auth.settings defaults carry TREEHOST_STAGING).
    setStaging(auth.settings.staging);
    // Records used to be deleted without their files: a pruned action left its evidence folder behind,
    // a trimmed conversation left its attachments. Both are cleaned up as they go now; this clears
    // what earlier versions stranded. Each sweep refuses to run if its records failed to load.
    await sweepStrandedFiles().catch((e) => console.error(`[retention] file sweep failed: ${e.message}`));
    setInterval(() => expireActions().catch((e) => console.error(`Moderation check failed: ${e.message}`)), 60 * 1000);
    setInterval(() => billing.tick().catch((e) => console.error(`Billing check failed: ${e.message}`)), 5 * 60 * 1000);
    manager.defaultOwner = () => (auth.firstAdmin() || {}).id || null;
  }
  await activity.init();
  await retryPendingCustomerReferralRewards().catch((e) => console.error(`[referrals] Recovery check failed: ${e.message}`));
  const referralRewardTimer = setInterval(() => { retryPendingCustomerReferralRewards().catch((e) => console.error(`[referrals] Recovery check failed: ${e.message}`)); }, 60 * 60 * 1000);
  referralRewardTimer.unref?.();
  await userNotifications.load();
  await customerProtection.load();
  const protectionRetentionTimer = setInterval(() => {
    customerProtection.prune();
    customerProtection.save().catch((e) => console.error(`[protection] retention save failed: ${e.message}`));
  }, 24 * 60 * 60 * 1000);
  protectionRetentionTimer.unref?.();
  await metrics.init();
  // Analytics from before 2026-11 counted page views as creator signups: rebuilt once from the accounts.
  if (metrics.rebuildSignupRefs(auth.users, (creators.creators || []).map((c) => c.code))) console.log('  Rebuilt signup counts per link from the accounts (they used to count page views).');
  await status.init();
  await blogPosts.init();
  await accountRequests.init().catch((e) => console.error(`[account] couldn't load data requests: ${e.message}`));
  if (TEAM) await staffNotices.init();
  if (TEAM) await shifts.init();
  await manager.init();
  // playit.gg addresses for every server (the tester site on a PC without port forwarding: tools/Start-Testers.ps1).
  // There are no scheduled resets: testers keep their servers until they delete them themselves.
  if (TEST_SITE) {
    testSite = new TestSite({ manager });
    testSite.start();
    manager.on('status', (inst) => {
      if (inst.status === 'running' && inst._announcedRun !== inst.startedAt) {
        inst._announcedRun = inst.startedAt;
        if (inst.isCustomer) testSite.event('started', { user: manager.ownerName(inst.cfg.owner) || '', server: inst.cfg.name });
      }
    });
    console.log('  Test site: servers run on this PC and are never reset automatically.');
  }
  if (env('PLAYIT_SECRET_PATH', '')) {
    try {
      // Behind a proxy, players come in through the proxy; demo servers are for the tour.
      // No playit tunnels when the host has a real game address (TREEHOST_GAME_HOST): every server
      // gets host:port directly, so the free playit plan's handful of addresses can't run out.
      // Skipped servers have their tunnels deleted and autoAddress set to gameHost:port by Playit.ensure.
      playit = new Playit(env('PLAYIT_SECRET_PATH', ''), { skip: (inst) => !!inst.cfg.isDemo || !!proxyOf(inst) || !!manager.gameHost });
      const sync = () => playit.reconcile(manager).catch((e) => console.error(`[playit] ${e.message}`));
      sync();
      setInterval(sync, 5 * 60 * 1000);
      console.log(manager.gameHost
        ? `  Addresses: servers use ${manager.gameHost}:<port> directly; playit tunnels are released.`
        : '  Addresses: every server gets a free playit.gg address.');
    } catch (e) {
      console.error(`  playit is not set up: ${e.message}`);
    }
  }
  for (const inst of manager.instances.values()) if (inst.cfg.sleeping && !inst.proc) startWaker(inst).catch(() => {});
  // The demo server is set up again on every start (fresh settings, and demos made by older versions get tidied).
  for (const inst of manager.instances.values()) if (inst.cfg.isDemo) setUpDemoServer(inst).catch((e) => console.error(`[demo server] ${e.message}`));
  const url = `http://localhost:${PORT}`;
  server.on('error', (e) => {
    if (e.code === 'EADDRINUSE') {
      console.log(`Tree Host is already running at ${url} - opening it.`);
      if (!NO_OPEN) openBrowser(url);
      setTimeout(() => process.exit(0), 500);
    } else {
      console.error(e);
      process.exit(1);
    }
  });
  server.listen(PORT, HOST, () => {
    console.log('');
    console.log(`  Tree Host${HOSTED ? ` - ${PUBLIC_URL}` : TEAM ? ' - team mode' : ' - local mode'}`);
    console.log(`  Listening on ${HOST}:${PORT}`);
    if (HOSTED) {
      console.log(`  Payments: ${billing.mode}${billing.mode === 'off' ? ' (set STRIPE_SECRET_KEY to sell plans)' : ''}. Emails: ${mail.enabled() ? 'on' : 'off (set RESEND_API_KEY)'}.`);
      console.log(`  Sign-in: ${firebase.authEnabled() ? 'Firebase' : 'passwords'}. Database: ${firebase.dbEnabled() ? 'Firebase Realtime Database' : 'local files'}.`);
      if (!manager.gameHost) console.log('  Set TREEHOST_GAME_HOST to the address players use (a domain or this server\'s public IP).');
    } else if (TEAM && HOST !== '127.0.0.1') {
      console.log('  Dashboard from other PCs on your network:');
      for (const u of lanUrls()) console.log(`    ${u}`);
    }
    console.log(`  Data folder: ${DATA}`);
    // Rows are mirrored to Firebase and survive anything. FILES are not: moderation evidence and
    // support-chat attachments exist only in this folder. On a host that wipes it between deploys
    // they disappear silently, and the first anyone hears of it is a customer or an appeal. Say so
    // at boot instead, where it is cheap to notice.
    if (HOSTED && /^(\/tmp|\/var\/tmp|[A-Za-z]:\\+(Users\\+[^\\]+\\+AppData\\+Local\\+)?Temp)/i.test(DATA)) {
      console.warn(`  ⚠️  That folder is temporary, so files in it are lost when this service restarts or deploys.`);
      console.warn('      Moderation evidence and support-chat attachments live there. Point TREEHOST_DATA at a');
      console.warn('      persistent disk (on Render, the one mounted at /var/data) to keep them.');
    }
    console.log('');
    if (TEAM && !auth.hasOwner()) {
      banner(
        auth.defaultRole
          ? [`No Owner yet: new accounts will be created with role "${auth.defaultRole}" (local test mode).`]
          : auth.allowFirstAdmin
            ? ['No Owner yet: the first account you create becomes the Owner (local test mode).']
            : auth.adminEmails.size
              ? ['No Owner yet. Sign up on the website with one of these emails to become the Owner:', [...auth.adminEmails].join(', '), firebase.authEnabled() ? 'Verify the email (check your inbox), then sign in again.' : '']
              : ['No admin yet. Set TREEHOST_ADMIN_EMAILS=you@example.com in the settings and restart.'],
      );
      console.log('');
    }
    if (!HOSTED) console.log('  Keep this window open while you use it. Press Ctrl+C to stop all servers and quit.');
    console.log('');
    if (!NO_OPEN) openBrowser(url);
    if (TEAM && !HOSTED && keepAwake()) console.log('  This PC will not go to sleep while Tree Host runs (the screen can still turn off).');
  });
}

let shuttingDown = false;
async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`\n${signal} received - stopping all servers...`);
  await manager.shutdownAll();
  await store.flushAll().catch(() => {});
  process.exit(0);
}
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK']) process.on(sig, () => shutdown(sig));

// An error nothing caught (a timer, an event handler, a promise nobody awaited) is logged and Tree Host keeps running,
// for the same reason as in http.createServer above. Until the website is listening, it still stops startup.
for (const kind of ['uncaughtException', 'unhandledRejection']) {
  process.on(kind, (e) => {
    console.error(`[Tree Host] ${kind}: ${(e && e.stack) || e}`);
    if (!server.listening) process.exit(1);
  });
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
