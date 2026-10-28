'use strict';
// The whole Tree Host Discord server, described as data. `npm run setup` makes the server match this file,
// so to change the server: edit here, then run setup again (it updates what exists, creates what's missing).

const BRAND = 0x46c37b;
const SITE = 'https://treehost.online';
const DONATE_URL = 'https://buy.stripe.com/00wcN7cfK3Jh9lEgEf0oM00';
const YOUTUBE_URL = 'https://www.youtube.com/@TreeHost';
const EMAILS = { support: 'support@treehost.online', billing: 'billing@treehost.online', promo: 'promotion@treehost.online' };
// DISBOARD's bot (the server listing you /bump). Setup lets it see #bump; the bot reminds people 2 hours after a bump.
const DISBOARD_BOT_ID = '302050872383242240';
const BUMP_COOLDOWN_MS = 2 * 60 * 60 * 1000;

// Top to bottom, as they appear in the member list. Permissions are server-wide; channel access is below.
const ROLES = [
  // The order here is the order of the roles in Discord, top to bottom, which is the order people
  // read the team in: Owner, Admin, Lead Dev, Dev, Trial Dev, then Support Team and down. Setup
  // applies it, placing them directly below the bot's own role.
  { key: 'founder', name: 'Founder', color: 0xf5b50a, hoist: true, permissions: ['Administrator'] },
  { key: 'admin', name: 'Admin', color: 0xe74c3c, hoist: true, permissions: ['Administrator'] },
  // Tree Host staff roles, given to whoever links the account that holds them (src/rolesync.js).
  // Colours match the badges on the site, so somebody who is Lead Developer there looks like one here.
  // `aliases`: names this role has gone by on a server already. Setup matches on the name, so
  // without these it would not recognise "LEAD DEV" as the Lead Developer role - it would create a
  // SECOND one and leave the first with its members in it, looked after by nothing. Add the old
  // name here whenever a role is renamed, rather than renaming it by hand in Discord and hoping.
  { key: 'leadDeveloper', name: '⚙️ Lead Developer', aliases: ['LEAD DEV', 'Lead Dev', 'Lead Developer'], color: 0x816eff, hoist: true, permissions: ['ManageMessages', 'ManageThreads'] },
  { key: 'developer', name: '⚙️ Developer', aliases: ['Developer', 'Dev'], color: 0x4a9eff, hoist: true, permissions: ['ManageThreads'] },
  // A trial developer gets their own role rather than the plain Developer one. Not to label anybody:
  // it is so the staff channels a trial can see are a decision you make here, separately, instead of
  // being whatever a full Developer happens to have. Same colour family, no extra permissions.
  { key: 'developerTrial', name: '⚙️ Developer (trial)', aliases: ['Trial Dev', 'Developer Trial', 'TRIAL DEV'], color: 0x6f9fd8, hoist: true, permissions: [] },
  // Infrastructure/sysadmin. Kept deliberately narrow: they keep the servers running, they do not
  // moderate the community. The trial variant exists so a probationary sysadmin's Discord access is
  // a separate decision from a full one (same reasoning as developerTrial above).
  { key: 'sysadmin', name: '🖥️ SysAdmin', aliases: ['SysAdmin', 'Systems Administrator', 'SYSADMIN'], color: 0x5aa0ff, hoist: true, permissions: ['ViewAuditLog', 'ManageThreads'] },
  { key: 'sysadminTrial', name: '🖥️ SysAdmin (trial)', aliases: ['SysAdmin Trial', 'Systems Administrator Trial'], color: 0x7e93ad, hoist: true, permissions: [] },
  {
    key: 'support', name: 'Support Team', color: BRAND, hoist: true,
    permissions: ['ManageMessages', 'ModerateMembers', 'ManageThreads', 'MoveMembers'],
  },
  { key: 'security', name: '🛡️ Security', aliases: ['Security'], color: 0xe5534b, hoist: true, permissions: ['KickMembers', 'BanMembers', 'ModerateMembers', 'ManageMessages', 'ViewAuditLog'] },
  {
    key: 'moderator', name: 'Moderator', color: 0x4fa3f7, hoist: true,
    permissions: ['KickMembers', 'BanMembers', 'ModerateMembers', 'ManageMessages', 'ManageThreads', 'ManageNicknames',
      'MoveMembers', 'MuteMembers', 'DeafenMembers', 'ViewAuditLog'],
  },
  { key: 'marketing', name: '📣 Marketing', aliases: ['Marketing'], color: 0xf0963c, hoist: true, permissions: ['ManageMessages'] },
  // Every bot in the server gets this (setup assigns it), so bots are grouped together in the member list.
  { key: 'bots', name: 'Bots', color: 0x5865f2, hoist: true, permissions: [], bots: true },
  // One role for every creator, whatever they make videos on. The per-platform roles that used to
  // live here (YouTuber, Streamer, TikToker) are no longer created or handed out - they are still
  // in rolesync's MANAGED list so the bot can take them OFF anybody who still has one, and once
  // nobody does they can be deleted in Discord by hand.
  { key: 'creator', name: '🎥 Creator', aliases: ['Creator', 'Creators'], color: 0xff0033, hoist: true, permissions: [] },
  { key: 'foundingLifetime', name: '🌟 Founding Lifetime', aliases: ['Founding Lifetime'], color: 0xf5b50a, hoist: true, permissions: [] },
  { key: 'supporter', name: 'Supporter 💚', aliases: ['Supporter'], color: 0x7beaa6, hoist: true, permissions: [] },
  { key: 'customer', name: 'Customer', color: 0x2ecc71, hoist: true, permissions: [] },
  { key: 'member', name: 'Member', color: 0x93a398, hoist: false, permissions: [] },
  // Ping roles people pick themselves in #roles (not mentionable by members, so they can't be abused)
  { key: 'pingAnnouncements', name: '📢 Announcements', color: 0, hoist: false, permissions: [], ping: true },
  { key: 'pingYoutube', name: '🎬 YouTube', color: 0, hoist: false, permissions: [], ping: true },
  { key: 'pingStatus', name: '📊 Status Updates', color: 0, hoist: false, permissions: [], ping: true },
  { key: 'pingBump', name: '🔔 Bump Reminder', color: 0, hoist: false, permissions: [], ping: true },
];

// Who can see the staff side of the server. The Tree Host roles are in here too, so somebody hired
// as a Developer gets the staff channels by linking their account instead of waiting for a human.
const STAFF = ['founder', 'admin', 'moderator', 'support', 'leadDeveloper', 'developer', 'developerTrial', 'security', 'marketing', 'sysadmin', 'sysadminTrial'];

// What @everyone gets server-wide. Channel access is then opened/closed per category with `access`.
const EVERYONE_PERMISSIONS = [
  'ViewChannel', 'ReadMessageHistory', 'SendMessages', 'SendMessagesInThreads', 'CreatePublicThreads', 'AddReactions',
  'EmbedLinks', 'AttachFiles', 'UseExternalEmojis', 'UseExternalStickers', 'UseApplicationCommands', 'Connect', 'Speak',
  'Stream', 'UseVAD', 'UseSoundboard', 'ChangeNickname', 'CreateInstantInvite',
];

/**
 * Access presets (who can see / talk). Unverified people only see the INFORMATION category until they press Verify.
 *   open:             everyone (even unverified) reads + posts; Onboarding needs one such channel
 *   info:             everyone reads, only staff post
 *   members:          verified members read + post
 *   membersReadonly:  verified members read, only staff post
 *   membersForum:     verified members can open posts (forum) but not chat in the channel itself
 *   voice:            verified members join and talk
 *   afk:              verified members can join, nobody can talk
 *   staff:            staff only
 */
const CATEGORIES = [
  {
    key: 'info', name: '📌 INFORMATION', access: 'info',
    channels: [
      { key: 'welcome', name: '✅・verify', topic: 'Welcome to Tree Host! Press Verify to unlock the server.', embed: 'welcome' },
      { key: 'rules', name: '📜・rules', topic: 'Read these before chatting.', embed: 'rules' },
      { key: 'announcements', name: '📢・announcements', type: 'announcement', topic: 'News and updates about Tree Host.' },
      { key: 'youtube', name: '🎬・youtube', type: 'announcement', topic: 'New Tree Host videos are posted here automatically.', embed: 'youtube' },
      { key: 'roles', name: '🎭・roles', topic: 'Pick the pings you want.', embed: 'roles' },
      { key: 'faq', name: '❓・faq', topic: 'Common questions about Tree Host.', embed: 'faq' },
    ],
  },
  {
    key: 'treehost', name: '🌳 TREE HOST', access: 'info',
    channels: [
      { key: 'plans', name: '💰・plans', topic: 'Plans and pricing.', embed: 'plans' },
      { key: 'launchFund', name: '💚・launch-fund', topic: 'Help us get our first server and go live.', embed: 'launchFund' },
      { key: 'status', name: '📊・status', type: 'announcement', topic: 'Is Tree Host up? Outages and maintenance are posted here.', embed: 'status' },
      {
        key: 'suggestions', name: '💡・suggestions', type: 'forum', access: 'membersForum',
        topic: 'One post per idea. Upvote ideas you like with a reaction.',
        tags: [{ name: 'Feature', emoji: '✨' }, { name: 'Plugin / Mod', emoji: '🧩' }, { name: 'Website', emoji: '🌐' },
          { name: 'Planned', emoji: '🗓️', moderated: true }, { name: 'Done', emoji: '✅', moderated: true }],
      },
    ],
  },
  {
    key: 'community', name: '💬 COMMUNITY', access: 'members',
    channels: [
      { key: 'general', name: '💬・general', topic: 'Talk about anything (keep it friendly).' },
      { key: 'minecraft', name: '⛏️・minecraft', topic: 'Builds, mods, plugins, versions: all things Minecraft.' },
      { key: 'showcase', name: '🏗️・showcase', topic: 'Show off your builds and servers. Screenshots welcome!', slowmode: 30 },
      { key: 'offTopic', name: '🎲・off-topic', topic: 'Memes and everything else.' },
      // Open to everyone: Discord's Onboarding (Server Settings → Onboarding) needs one channel new people can talk in.
      { key: 'botCommands', name: '🤖・bot-commands', access: 'open', topic: 'Use bot commands here.' },
      { key: 'bump', name: '⏫・bump', topic: 'Run /bump every 2 hours to help people find Tree Host on DISBOARD.', embed: 'bump' },
    ],
  },
  {
    key: 'helpdesk', name: '🎫 SUPPORT', access: 'members',
    channels: [
      { key: 'getHelp', name: '🎫・get-help', access: 'membersReadonly', topic: 'Open a private ticket with the Tree Host team.', embed: 'getHelp' },
      { key: 'helpChat', name: '🆘・help-chat', topic: 'Quick questions: the community and staff can help here.', slowmode: 5 },
    ],
  },
  {
    key: 'voice', name: '🔊 VOICE', access: 'voice',
    channels: [
      { key: 'vcLounge', name: '🔊 Lounge', type: 'voice' },
      { key: 'vcMc1', name: '⛏️ Minecraft 1', type: 'voice' },
      { key: 'vcMc2', name: '⛏️ Minecraft 2', type: 'voice' },
      { key: 'vcChill', name: '🎧 Chill', type: 'voice', userLimit: 10 },
      { key: 'vcAfk', name: '💤 AFK', type: 'voice', access: 'afk' },
    ],
  },
  {
    key: 'staff', name: '🛠️ STAFF', access: 'staff',
    channels: [
      { key: 'staffChat', name: '💼・staff-chat', topic: 'Staff only.' },
      { key: 'modLog', name: '🧾・mod-log', topic: 'AutoMod alerts, joins and moderation logs.' },
      { key: 'ticketLog', name: '🗃️・ticket-log', topic: 'Transcripts of closed tickets.' },
      { key: 'vcStaff', name: '🔒 Staff', type: 'voice' },
    ],
  },
];

const SERVER = {
  name: 'Tree Host',
  icon: '../public/brand/tree-host-logo-512.png', // relative to the discord-bot folder
  verificationLevel: 'Medium',          // accounts must be registered for 5+ minutes
  explicitContentFilter: 'AllMembers',  // Discord scans images from everyone
  defaultMessageNotifications: 'OnlyMentions',
  afkChannel: 'vcAfk',
  afkTimeout: 300,
  systemChannel: 'modLog',              // Discord's join/boost messages go to the staff log, not chat
  community: { rulesChannel: 'rules', publicUpdatesChannel: 'staffChat' },
};

// The bot's own Discord profile (About Me + app tags). Setup applies it.
const BOT_PROFILE = {
  description: [
    '🌳 The official Tree Host bot.',
    'Tree Host is Minecraft server hosting, built from scratch.',
    '',
    '✅ Verification · 🎫 Support tickets · 🎬 YouTube alerts · ⏫ Bump reminders · 📊 Status updates',
    '',
    '🌐 treehost.online',
    '🎬 youtube.com/@TreeHost',
  ].join('\n'),
  tags: ['minecraft', 'server hosting', 'tickets', 'moderation', 'notifications'], // max 5, 20 characters each
};

// Custom statuses the bot rotates through (every 2 minutes). {goal} becomes the launch fund progress.
const STATUSES = [
  '🌳 Minecraft hosting, built from scratch',
  '{goal}',
  '⛏️ Type /help · treehost.online',
  '🎬 New videos land in #youtube',
  '🎫 Need help? Open a ticket',
];

// AutoMod. Staff roles and staff channels are exempt from every rule.
const AUTOMOD = [
  {
    name: 'Tree Host: slurs & sexual content', trigger: 'KeywordPreset', presets: ['Slurs', 'SexualContent'],
    block: 'That message was blocked: slurs and sexual content are not allowed here.', alert: true,
  },
  { name: 'Tree Host: spam', trigger: 'Spam', block: 'That message looks like spam.', alert: true },
  {
    name: 'Tree Host: mention spam', trigger: 'MentionSpam', mentionLimit: 5, raidProtection: true,
    block: 'Too many mentions in one message.', alert: true, timeoutSeconds: 600,
  },
  {
    name: 'Tree Host: invite links', trigger: 'Keyword',
    regex: ['(discord\\.gg|discord(app)?\\.com/invite|dsc\\.gg)/\\S+'],
    block: 'Server invites are not allowed. Ask staff if you want to share one.', alert: true,
  },
  {
    name: 'Tree Host: scams', trigger: 'Keyword',
    keywords: ['*free nitro*', '*nitro for free*', '*free discord nitro*', '*steam gift card*', '*claim your nitro*', '*airdrop*'],
    regex: [
      'd[i1l!]s[ck]{1,2}[o0]r[cdt]{1,2}[-.]?(gift|nitro|app|give)s?\\.(com|ru|gift|xyz|site|link|org|net)',
      'st[e3]am-?c[o0]m{1,2}un[i1l]t[yi]\\.(ru|xyz|gift|link|site|org|net|top)',
      'gift-?nitro\\.\\w+',
    ],
    block: 'That message was blocked because it looks like a scam. Staff have been told.', alert: true, timeoutSeconds: 3600,
  },
  {
    name: 'Tree Host: account safety', trigger: 'Keyword',
    keywords: ['*send me your password*', '*give me your password*', '*your login details*', '*send your token*'],
    block: 'Never share passwords or tokens. Tree Host staff will never ask for them.', alert: true,
  },
];

// The suggestions form (Google Forms): ideas and feature requests from anyone.
const SUGGEST_URL = 'https://forms.gle/tkGQGqU8ttQQx5mZ7';

module.exports = { SUGGEST_URL, BOT_PROFILE, STATUSES, BRAND, SITE, DONATE_URL, YOUTUBE_URL, EMAILS, DISBOARD_BOT_ID, BUMP_COOLDOWN_MS, ROLES, STAFF, EVERYONE_PERMISSIONS, CATEGORIES, SERVER, AUTOMOD };
