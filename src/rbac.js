'use strict';
// Role-based access control. Every staff action checks a permission (e.g. "billing.manage"), never a role name.
// Roles are lists of permissions, stored with the rest of the business data (Firebase Realtime Database + local
// copy, see store.js), so the Owner can change what each role may do from the Staff Console without a deploy.
const store = require('./store');

const httpError = (status, message, code) => Object.assign(new Error(message), { status, code });

/** Every permission, grouped for the Staff Console. Customers never need any: they act on their own servers. */
const PERMISSIONS = [
  { id: 'console.access', group: 'Staff Console', label: 'Open the Staff Console', description: 'See the /admin page and its overview.' },
  { id: 'hours.log', group: 'Staff Console', label: 'Log my hours', description: 'Check in and out in Staff Console → Hours, see your own hours and who is on now.' },
  { id: 'servers.viewAll', group: 'Servers', label: "See every customer's server", description: 'The "All servers" list, any server\'s console output, files and settings.' },
  { id: 'servers.operate', group: 'Servers', label: 'Start, stop and run commands', description: "On anyone's server: start, stop, restart, kill and console commands." },
  { id: 'servers.edit', group: 'Servers', label: 'Change files, plugins and settings', description: "On anyone's server: files, plugins, game settings, backups, deploys." },
  { id: 'servers.destroy', group: 'Servers', label: 'Delete servers, reset worlds, change versions', description: "On anyone's server. These can't be undone." },
  { id: 'servers.host', group: 'Servers', label: 'Host-level settings', description: 'Custom Java paths, custom server jars, ports and other settings that touch the machine itself.' },
  { id: 'servers.transfer', group: 'Servers', label: 'Transfer server ownership', description: "Hand a server to another account: they become the owner and the plan follows the server. Audited; both accounts are notified." },
  { id: 'users.view', group: 'People', label: 'See accounts', description: 'The People list: names, emails, plans and server counts.' },
  { id: 'users.manage', group: 'People', label: 'Manage accounts', description: 'Suspend, send password resets, set temporary passwords, delete accounts.' },
  { id: 'hours.manage', group: 'People', label: 'Manage staff hours', description: "See everyone's hours, correct shifts, add missed ones and export them." },
  { id: 'users.roles', group: 'People', label: 'Change roles and invite staff', description: 'Only up to your own role: nobody can hand out more access than they have.' },
  { id: 'billing.view', group: 'Billing', label: 'See billing', description: 'Revenue, every subscription, capacity.' },
  { id: 'billing.manage', group: 'Billing', label: 'Manage billing', description: 'Cancel subscriptions, give free plans, edit plans and prices, set capacity.' },
  { id: 'moderation.view', group: 'Moderation', label: 'See actions taken', description: 'The Actions Taken page: every warning, suspension, ban and deletion, its evidence and PDF report.' },
  { id: 'moderation.act', group: 'Moderation', label: 'Warn and suspend', description: 'Warn or suspend accounts and servers (with a reason and evidence), add evidence, lift suspensions.' },
  { id: 'moderation.ban', group: 'Moderation', label: 'Ban', description: 'Ban accounts and servers, and lift bans.' },
  { id: 'moderation.appeals', group: 'Moderation', label: 'Decide appeals', description: 'Accept or deny appeals from customers.' },
  { id: 'messages.send', group: 'Moderation', label: 'Message customers', description: "Send a message to someone's Tree Host inbox (and email)." },
  { id: 'support.chat', group: 'Support', label: 'Answer support chats', description: 'Staff Console → Support chat: see and answer live chats from customers, claim and close them.' },
  { id: 'mail.read', group: 'Email', label: 'Read team email', description: 'Staff Console → Mail: read email sent to support@, billing@, dmca@ and promotion@treehost.online. Not security@ — that one needs "See the Security dashboard".' },
  { id: 'mail.send', group: 'Email', label: 'Answer team email', description: 'Staff Console → Mail: reply from those addresses, write new emails, close and reopen conversations.' },
  { id: 'mail.block', group: 'Email', label: 'Block email senders', description: 'Staff Console → Mail: stop unwanted email from specific senders.' },
  { id: 'mail.accounts.view', group: 'Email', label: 'See work emails', description: 'Staff Console → Mail → Work emails: see which staff member has which @treehost.online address. Read only.' },
  { id: 'mail.accounts', group: 'Email', label: 'Make and remove work emails', description: 'Staff Console → Mail → Work emails: give staff their own name@treehost.online, or take it away. Includes seeing the list.' },
  { id: 'mail.staff.read', group: 'Email', label: "Read staff work inboxes", description: "Open any staff member's work inbox (read only, can't send as them). Every inbox opened is written to the Action logs. Owner only unless you give it out." },
  { id: 'promos.manage', group: 'Billing', label: 'Manage promo codes', description: 'Create and disable codes for free plans (creators, partners, giveaways).' },
  { id: 'creators.manage', group: 'Billing', label: 'Manage creators', description: 'Create and disable creator codes, mark payouts, see creator earnings.' },
  { id: 'activity.viewAll', group: 'Platform', label: 'See all activity', description: 'Including sign-ups and payments, not just server events.' },
  { id: 'audit.view', group: 'Platform', label: 'See the audit log', description: 'Every staff action: who did what, when.' },
  { id: 'system.view', group: 'Platform', label: 'See system info', description: 'Memory, Java versions, data folder, full error details.' },
  { id: 'site.publish', group: 'Platform', label: 'Publish on the site', description: 'Write and change blog posts and status-page incidents: public on the website.' },
  { id: 'security.view', group: 'Platform', label: 'See the Security dashboard', description: 'Security posture, risk checks, attacker list, blocked IPs, brute-force traffic. Also opens and answers security@treehost.online in Mail, where vulnerability reports arrive — nobody without this sees that inbox.' },
  { id: 'security.act', group: 'Platform', label: 'Respond to attacks', description: 'Block and unblock IPs, force-sign-out accounts, review attackers during an incident.' },
  { id: 'system.manage', group: 'Platform', label: 'Manage required plugins', description: 'Add, edit, delete, and distribute required plugins to all servers.' },
  { id: 'settings.manage', group: 'Platform', label: 'Change site settings', description: 'Open or close sign-ups, Discord notifications.' },
  { id: 'roles.manage', group: 'Platform', label: 'Edit roles', description: 'Change what each role can do (this page).' },
  { id: 'jobs.manage', group: 'People', label: 'Read job applications', description: 'Staff Console → Jobs: read who applied to work at Tree Host, their answers and links, and accept or decline them. Applications carry dates of birth and contact details, so this is deliberately separate from the rest of People.' },
  // Perks for creators (the YouTuber role). They work on every Tree Host Paper/Spigot/Purpur/Folia server through the
  // Tree Host staff plugin, and only for people who aren't staff (staff wear the STAFF badge instead).
  { id: 'creator.badge', group: 'Creator perks', label: 'Creator badge in-game', description: 'A rainbow tag with their role (TH | YOUTUBER, TH | STREAMER…) above their head, in chat and in the player list on every Tree Host server.' },
  { id: 'creator.announce', group: 'Creator perks', label: 'Join announcement', description: 'Everyone on the server is told when they join.' },
  { id: 'creator.joinFull', group: 'Creator perks', label: 'Join full servers', description: 'They can still join when a server is full.' },
  { id: 'creator.joinWhitelist', group: 'Creator perks', label: 'Skip whitelists', description: "They can join servers that have a whitelist on, even if they're not on it. Bans still apply." },
  { id: 'creator.vanish', group: 'Creator perks', label: 'Vanish in-game', description: 'Can use /thcreator vanish on Tree Host servers: players cannot see them until they unvanish.' },
  { id: 'creator.nick', group: 'Creator perks', label: 'Nick in-game', description: 'Can use /thcreator nick to set a display name and /thcreator reset to clear it on Tree Host servers.' },
  { id: 'creator.fly', group: 'Creator perks', label: 'Fly in-game', description: 'Can use /thcreator fly on Tree Host servers to toggle flight.' },
  { id: 'creator.featured', group: 'Creator perks', label: 'Featured on the server list', description: 'Their listed servers are shown first on the public Servers page, with a Featured badge.' },
  // Infrastructure: the Systems Administrator role. Read perms show the dashboard; manage perms change
  // things, and every one of them is audited. None of these touch billing, customer accounts or servers.
  { id: 'infra.view', group: 'Infrastructure', label: 'See the Infrastructure dashboard', description: 'Staff Console → Infrastructure: host status, metrics, containers, DNS records (read), maintenance log.' },
  { id: 'infra.dns.manage', group: 'Infrastructure', label: 'Change DNS records', description: 'Add, edit and delete DNS records in the Cloudflare zone. Destructive: every change is audited.' },
  { id: 'infra.firewall.manage', group: 'Infrastructure', label: 'Change firewall rules', description: 'Add, edit and delete Cloudflare custom firewall rules (block, challenge, log) in the zone. Destructive: every change is audited.' },
  { id: 'infra.containers.manage', group: 'Infrastructure', label: 'Restart containers', description: 'Queue a restart of a container on a registered host through the host agent. The agent only runs whitelisted operations.' },
  { id: 'infra.hosts.manage', group: 'Infrastructure', label: 'Manage host agents', description: 'Register and revoke monitoring agents (the Windows PC today, future VPS/dedicated hosts later).' },
  { id: 'infra.maintenance.manage', group: 'Infrastructure', label: 'Record maintenance', description: 'Log completed maintenance, schedule notices and keep the infrastructure change history.' },
];
/** Creator perks, and what the staff plugin calls them in creators.txt. */
const CREATOR_PERKS = { 'creator.badge': 'badge', 'creator.announce': 'announce', 'creator.joinFull': 'joinfull', 'creator.joinWhitelist': 'whitelist', 'creator.vanish': 'vanish', 'creator.nick': 'nick', 'creator.fly': 'fly' };
const PERMISSION_IDS = new Set(PERMISSIONS.map((p) => p.id));
// The permissions that existed before roles remembered which ones they knew (for adding new ones on upgrade).
const FIRST_PERMISSIONS = ['console.access', 'servers.viewAll', 'servers.operate', 'servers.edit', 'servers.destroy', 'servers.host', 'users.view', 'users.manage',
  'users.roles', 'billing.view', 'billing.manage', 'promos.manage', 'creators.manage', 'activity.viewAll', 'audit.view', 'system.view', 'system.manage', 'settings.manage', 'roles.manage'];

/**
 * Roles from most to least access. `level` decides who may manage whom: you can only assign roles below your
 * own level (Owners can assign anything). Owner always has every permission; Customer never has any.
 */
// Admins run the business but don't touch the machine itself or what roles can do.
const ADMIN_EXCLUDED = ['roles.manage', 'servers.host', 'mail.staff.read', ...PERMISSIONS.filter((p) => p.group === 'Creator perks').map((p) => p.id)];
// Taken away from saved roles once (the Owner can give them back in Roles & permissions).
const REVOKED = { 2: { staff: ['servers.edit', 'servers.host'], developer: ['servers.edit', 'servers.host'], admin: ['servers.host'] } };

const DEFAULT_ROLES = [
  { id: 'owner', label: 'Owner', level: 100, locked: true, description: 'Runs Tree Host. Every permission, always.' },
  {
    id: 'admin', label: 'Admin', level: 80, description: 'Runs day-to-day business: people, billing, servers. No machine-level settings or role editing.',
    permissions: PERMISSIONS.map((p) => p.id).filter((id) => !ADMIN_EXCLUDED.includes(id)),
  },
  {
    id: 'lead-developer', label: 'Lead Developer', level: 70,
    description: 'Runs the development side: everything a Developer can do, plus the hiring pipeline for developers, '
      + 'staff hours, and the Security dashboard so a report can be acted on without waiting for an Owner. '
      + 'Not billing, not plans, not roles.',
    permissions: ['console.access', 'hours.log', 'hours.manage', 'servers.viewAll', 'servers.operate', 'servers.edit', 'users.view',
      'audit.view', 'system.view', 'system.manage', 'activity.viewAll', 'moderation.view', 'site.publish',
      'security.view', 'jobs.manage'],
  },
  {
    id: 'developer', label: 'Developer', level: 60, description: "Builds and fixes Tree Host: sees every server and its console, system info. Can't open customers' files or settings.",
    permissions: ['console.access', 'hours.log', 'servers.viewAll', 'servers.operate', 'users.view', 'audit.view', 'system.view', 'system.manage', 'moderation.view', 'site.publish'],
  },
  {
    id: 'developer-trial', label: 'Developer (trial)', level: 55,
    description: 'A developer on a trial period. They can read everything a Developer reads - every server, its console '
      + 'output, system info, the audit log - and run a server to test with. What they cannot do is change anything '
      + 'that outlives the trial: no customer files or settings, no required plugins pushed to every server, nothing '
      + 'published on the website. Move them to Developer when the trial ends, or take the role away.',
    permissions: ['console.access', 'hours.log', 'servers.viewAll', 'servers.operate', 'users.view', 'audit.view', 'system.view'],
  },
  {
    id: 'sysadmin', label: 'Systems Administrator', level: 75,
    description: 'Keeps the machines and the network running: the Infrastructure dashboard, DNS records in the '
      + 'Cloudflare zone, container restarts through the host agent, host registration and the maintenance log. '
      + 'No customer data, no billing, no account management — infrastructure only.',
    permissions: ['console.access', 'hours.log', 'infra.view', 'infra.dns.manage', 'infra.firewall.manage', 'infra.containers.manage',
      'infra.hosts.manage', 'infra.maintenance.manage', 'system.view', 'audit.view'],
  },
  {
    id: 'sysadmin-trial', label: 'Systems Administrator (trial)', level: 74,
    description: 'A systems administrator on trial. They can WATCH infrastructure — hosts, metrics, containers, '
      + 'DNS records, Cloudflare status — but cannot change anything: no DNS edits, no restarts, no host or '
      + 'maintenance changes. Promote to Systems Administrator when the trial ends, or take the role away.',
    permissions: ['console.access', 'hours.log', 'infra.view', 'system.view'],
  },
  {
    id: 'security', label: 'Security', level: 50,
    description: 'Investigates attacks and abuse: the Security dashboard, risk checks, IP blocking, action logs and moderation. Sees any server and its console; protects customers and the platform. Cannot change billing, plans or roles.',
    permissions: ['console.access', 'hours.log', 'servers.viewAll', 'servers.operate', 'users.view', 'audit.view', 'system.view', 'security.view', 'security.act', 'moderation.view', 'moderation.act', 'messages.send', 'support.chat'],
  },
  {
    id: 'staff', label: 'Support', level: 40, description: "Helps customers: sees any server and its console, starts and stops it, sees accounts and plans. Can't open customers' files or settings, or delete anything.",
    permissions: ['console.access', 'hours.log', 'servers.viewAll', 'servers.operate', 'users.view', 'billing.view', 'moderation.view', 'moderation.act', 'messages.send', 'support.chat', 'mail.read', 'mail.send', 'mail.block'],
  },
  {
    id: 'marketing', label: 'Marketing', level: 30,
    description: 'Gets Tree Host in front of people: the blog, the status page, the socials, creator partnerships. '
      + 'Deliberately sees NO customer data - no accounts, no emails, no billing, no servers, no support chats. '
      + 'Marketing does not need any of it, so it does not get any of it.',
    permissions: ['console.access', 'hours.log', 'site.publish'],
  },
  {
    id: 'community', label: 'Community', level: 30,
    description: 'Runs the Discord and the in-game community, and answers players in support chat. '
      + 'Can see and answer chats, but NOT the People list, billing or email - so a customer\'s address and '
      + 'what they pay stay hidden even while helping them. Add "See accounts" only if the job really needs it.',
    permissions: ['console.access', 'hours.log', 'support.chat'],
  },
  {
    id: 'assistant', label: 'Assistant', level: 20,
    description: 'A connected assistant or integration, not a person: it signs in with an API token, reads team email and drafts replies for someone to send. '
      + 'It cannot send email and has no other staff powers. To let it send, tick "Answer team email" below — that tick is the approval.',
    permissions: ['console.access', 'mail.read'],
  },
  {
    id: 'youtuber', label: 'YouTuber', level: 10, customer: true, creator: true,
    description: 'Content creators. A customer account with creator perks: a YouTuber badge on their profile, on their listed servers and above their head in-game. No staff powers unless you add some here.',
    permissions: ['creator.badge', 'creator.announce', 'creator.joinFull', 'creator.joinWhitelist', 'creator.vanish', 'creator.nick', 'creator.fly', 'creator.featured'],
  },
  {
    id: 'streamer', label: 'Streamer', level: 10, customer: true, creator: true,
    description: 'Creators who mostly stream live (YouTube Live, Twitch, Kick). The same perks as YouTuber, with a Streamer badge.',
    permissions: ['creator.badge', 'creator.announce', 'creator.joinFull', 'creator.joinWhitelist', 'creator.vanish', 'creator.nick', 'creator.fly', 'creator.featured'],
  },
  {
    id: 'tiktoker', label: 'TikToker', level: 10, customer: true, creator: true,
    description: 'Creators on TikTok and Instagram Reels. The same perks as YouTuber, with a TikToker badge.',
    permissions: ['creator.badge', 'creator.announce', 'creator.joinFull', 'creator.joinWhitelist', 'creator.vanish', 'creator.nick', 'creator.fly', 'creator.featured'],
  },
  {
    id: 'creator', label: 'Creator', level: 10, customer: true, creator: true,
    description: 'Any other creator: blogs, podcasts, Discord communities. The same perks as YouTuber, with a Creator badge.',
    permissions: ['creator.badge', 'creator.announce', 'creator.joinFull', 'creator.joinWhitelist', 'creator.vanish', 'creator.nick', 'creator.fly', 'creator.featured'],
  },
  { id: 'customer', label: 'Customer', level: 0, locked: true, customer: true, description: 'Everyone who signs up. Manages only their own servers.' },
];
/** Roles that are customers (their own servers and plans) rather than staff, whatever badge they wear. */
const CUSTOMER_ROLES = DEFAULT_ROLES.filter((r) => r.customer).map((r) => r.id);
/** Creator roles: customers with creator perks. They differ only in the badge (the role's label). */
// Every creator role (creator: true above): the creator wall, the creator profile pop-up, creator invites and the
// creator badge on servers all use this list, so a new creator role only needs adding above.
const CREATOR_ROLES = DEFAULT_ROLES.filter((r) => r.creator).map((r) => r.id);

class Rbac {
  constructor() {
    this.roles = DEFAULT_ROLES.map((r) => ({ ...r, permissions: r.permissions ? [...r.permissions] : [] }));
  }

  /** Loads role permissions saved from the Staff Console (Firebase), on top of the defaults. */
  async init() {
    const saved = (await store.load('roles')) || {};
    // Permissions added after the roles were saved get their default setting (saved roles list what they knew).
    const known = new Set(saved._known ? Object.values(saved._known) : FIRST_PERMISSIONS);
    let added = false;
    // The Realtime Database drops empty arrays (and then the empty object around them): a role
    // saved with every permission removed loads back as missing. Roles listed in _roles were
    // saved, so a missing entry there means "no permissions" — not "use the defaults".
    const savedIds = new Set(saved._roles ? Object.values(saved._roles) : []);
    for (const r of this.roles) {
      const s = r.locked ? null : saved[r.id] && saved[r.id].permissions ? saved[r.id] : savedIds.has(r.id) ? { permissions: [] } : null;
      if (!s) continue;
      const def = DEFAULT_ROLES.find((d) => d.id === r.id).permissions || [];
      const fresh = def.filter((p) => !known.has(p));
      r.permissions = [...new Set([...Object.values(s.permissions).filter((p) => PERMISSION_IDS.has(p)), ...fresh])];
      if (fresh.length) added = true;
    }
    // Tightened defaults (e.g. Support and Developer no longer open customers' files and settings).
    let rev = Number(saved._rev) || 1;
    if (Object.keys(saved).length) {
      for (const [n, byRole] of Object.entries(REVOKED)) {
        if (rev >= Number(n)) continue;
        for (const r of this.roles) if (byRole[r.id]) r.permissions = r.permissions.filter((p) => !byRole[r.id].includes(p));
        added = true;
      }
    }
    if (added || (Object.keys(saved).length && !saved._known)) await this.save();
  }

  save() {
    const out = { _known: [...PERMISSION_IDS], _rev: Math.max(...Object.keys(REVOKED).map(Number)), _roles: this.roles.filter((r) => !r.locked).map((r) => r.id) };
    for (const r of this.roles) if (!r.locked) out[r.id] = { permissions: r.permissions };
    return store.save('roles', out);
  }

  role(id) {
    return this.roles.find((r) => r.id === id) || this.roles.find((r) => r.id === 'customer');
  }

  level(roleId) {
    return this.role(roleId).level;
  }

  isRole(id) {
    return this.roles.some((r) => r.id === id);
  }

  /** Everything this user may do (Owner: all). */
  permissionsOf(user) {
    if (!user || user.restriction) return [];
    if (user.role === 'owner') return [...PERMISSION_IDS];
    return [...this.role(user.role).permissions];
  }

  can(user, permission) {
    if (!PERMISSION_IDS.has(permission)) throw new Error(`Unknown permission "${permission}"`);
    if (!user || user.disabled || user.restriction) return false; // suspended or banned staff lose their powers
    if (user.role === 'owner') return true;
    return this.role(user.role).permissions.includes(permission);
  }

  /** A customer account (Customer or YouTuber), not staff. */
  isCustomer(user) {
    return !!user && CUSTOMER_ROLES.includes(user.role);
  }

  /** Staff = anyone who can open the Staff Console. */
  isStaff(user) {
    return this.can(user, 'console.access');
  }

  /** Who may give `target` the role `newRole`: you need users.roles, and both roles must be below yours. */
  checkRoleChange(actor, target, newRole) {
    if (!this.isRole(newRole)) throw httpError(400, 'Unknown role.');
    if (actor.role === 'owner') return;
    if (!this.can(actor, 'users.roles')) throw httpError(403, "You can't change roles.");
    const mine = this.level(actor.role);
    if (target && this.level(target.role) >= mine) throw httpError(403, `Only someone above ${this.role(target.role).label} can change this person's role.`);
    if (this.level(newRole) >= mine) throw httpError(403, `You can only give roles below your own (${this.role(actor.role).label}).`);
  }

  /** Changes what a role can do (Owner/Customer are fixed). */
  async setPermissions(roleId, permissions) {
    const r = this.roles.find((x) => x.id === roleId);
    if (!r) throw httpError(404, 'Unknown role.');
    if (r.locked) throw httpError(400, `${r.label} can't be changed: it always has ${r.id === 'owner' ? 'every' : 'no'} permission.`);
    const list = [...new Set((permissions || []).filter((p) => PERMISSION_IDS.has(p)))];
    r.permissions = list;
    await this.save();
    return this.publicRoles();
  }

  async resetDefaults() {
    this.roles = DEFAULT_ROLES.map((r) => ({ ...r, permissions: r.permissions ? [...r.permissions] : [] }));
    await this.save();
    return this.publicRoles();
  }

  publicRoles() {
    return {
      permissions: PERMISSIONS,
      roles: this.roles.map((r) => ({
        id: r.id, label: r.label, level: r.level, locked: !!r.locked, customer: !!r.customer, description: r.description,
        permissions: r.id === 'owner' ? [...PERMISSION_IDS] : r.permissions,
      })),
    };
  }
}

module.exports = { Rbac, PERMISSIONS, DEFAULT_ROLES, CUSTOMER_ROLES, CREATOR_ROLES, CREATOR_PERKS };
