'use strict';
// Applying to work at Tree Host. One page, /jobs, listing what is open and what each one actually
// involves, and a form that asks the questions that job turns on.
//
// You need a Tree Host account to apply, whatever the job. Not as a hurdle: an application carries a
// date of birth, an email and links to someone's real life, and tying it to an account means we know
// who sent it, they can see what they sent, and nobody can paper the form from a script. It also
// means accepting someone is changing a role on an account that already exists rather than inviting
// a stranger by email.
//
// Dates of birth are kept because some of these jobs reach customer data and some of them have a
// minimum age. They are not shown in the applications list, only on the one being read, and only to
// someone with jobs.manage.

const crypto = require('crypto');
const store = require('./store');

const MAX_APPLICATIONS = 2000;
const MAX_OPEN_PER_USER = 2; // two live applications at once; apply for everything is not an application
const REAPPLY_DAYS = 60; // after a decline, on the same job
const RATE_WINDOW = 15 * 60 * 1000;
const APPLY_MAX = 5; // per IP per window
const ANSWER_MAX = 2000;
const LINKS_MAX = 5;

const err = (status, message, code) => Object.assign(new Error(message), { status, code });
const newId = () => `ja_${crypto.randomBytes(6).toString('hex')}`;
const clean = (v, n) => String(v ?? '').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').trim().slice(0, n);

/**
 * The jobs. `role` is the staff role someone gets if they are accepted - a job that hands out a role
 * nobody has defined would be an accept button that cannot work, so every one of these is checked
 * against src/rbac.js at startup.
 *
 * `minAge` is in years. 18 where the job can see customer accounts, emails, payments or moderation
 * records; 16 where it cannot. This is checked from the date of birth on the form and again from the
 * account's own birthday, and it is not a thing staff can wave through.
 */
const JOBS = [
  {
    id: 'developer',
    title: 'Developer',
    role: 'developer-trial',
    blurb: 'Build and fix Tree Host itself: the website, the dashboard, the control plane that runs customer servers.',
    stack: 'Node.js with no framework and almost no dependencies, plain JavaScript on the front end, Docker, Firebase, Stripe.',
    access: 'You start on Developer (trial): you can read every server, its console and the system, and run a server to test with. Changing customer files, pushing plugins to every server and publishing on the site come with the full role when the trial ends.',
    minAge: 18,
    trial: true,
    questions: [
      { id: 'built', label: 'Tell us about something you built', hint: 'What it was, what was hard about it, and what you would do differently. A link is good; what you say about it matters more.', min: 120 },
      { id: 'debug', label: 'A customer says their Minecraft server will not start. You have the console output and nothing else. What do you do first, and why?', hint: 'We are not looking for the right answer. We are looking at how you narrow things down.', min: 100 },
      { id: 'dependency', label: 'The website has almost no npm dependencies on purpose. What do you think that buys, and what does it cost?', hint: 'Disagreeing with it is a perfectly good answer.', min: 80 },
      { id: 'hours', label: 'Roughly how many hours a week, and which days?', min: 10 },
    ],
  },
  {
    id: 'support',
    title: 'Support',
    role: 'staff',
    blurb: 'Answer the people using Tree Host: live chat, email, and the awkward ones nobody else wants.',
    stack: 'Minecraft server knowledge matters more than code here: plugins, mods, why a world will not load.',
    access: 'Accounts, plans, servers and team email - this job needs them. Every customer record you open is written to the audit log, and that is the deal.',
    minAge: 18,
    questions: [
      { id: 'minecraft', label: 'How well do you know running a Minecraft server?', hint: 'Plugins, mods, proxies, what you have actually run and for how many people.', min: 80 },
      { id: 'angry', label: 'Someone writes in furious that their world is gone, and they are not being polite about it. Write what you would actually send back.', hint: 'Write the message itself, not a description of it.', min: 100 },
      { id: 'unknown', label: 'A customer asks you something you do not know the answer to. What happens next?', min: 60 },
      { id: 'hours', label: 'Which hours and which timezone?', min: 10 },
    ],
  },
  {
    id: 'security',
    title: 'Security',
    role: 'security',
    blurb: 'Watch for attacks and abuse, read the reports that come in to security@, and decide what to do about them.',
    stack: 'Web security, log reading, and the patience to tell a bored teenager apart from a real problem.',
    access: 'The Security dashboard, the security@ inbox nobody else can open, IP blocking and moderation. Not billing, not plans, not roles.',
    minAge: 18,
    questions: [
      { id: 'background', label: 'What have you done that is relevant?', hint: 'CTFs, bug bounty, a job, or reading things in your own time. Be honest about the level.', min: 80 },
      { id: 'report', label: 'Somebody emails saying they found a way to read other customers’ files. What do you do, in order?', min: 100 },
      { id: 'chat', label: 'A customer in support chat asks an agent to paste a snippet into their browser console to "test" something. What is going on, and what should the agent do?', min: 80 },
      { id: 'hours', label: 'Which hours and which timezone?', min: 10 },
    ],
  },
  {
    id: 'marketing',
    title: 'Marketing',
    role: 'marketing',
    blurb: 'Get Tree Host in front of people who run Minecraft servers, without being annoying about it.',
    stack: 'Creator partnerships, the Discord, the blog, the socials. Tree Host has not launched yet, which is most of the job.',
    access: 'No customer data at all: no accounts, no emails, no billing, no servers. You do not need it for this job, so you do not get it.',
    minAge: 16,
    questions: [
      { id: 'first', label: 'Tree Host has no customers yet and about $0 of budget. What would you do in your first month?', hint: 'Specific beats clever.', min: 120 },
      { id: 'done', label: 'What have you grown before?', hint: 'A channel, a server, a Discord, a shop. Numbers if you have them, honestly.', min: 80 },
      { id: 'why', label: 'Why would someone pick Tree Host over a host they have already heard of?', hint: 'Read the site first. Say if you think the answer is weak.', min: 80 },
      { id: 'hours', label: 'Roughly how many hours a week?', min: 10 },
    ],
  },
  {
    id: 'community',
    title: 'Community and moderation',
    role: 'community',
    blurb: 'Run the Discord and the in-game community: keep it friendly, keep it safe, and deal with the people who make that hard.',
    stack: 'Discord moderation, Minecraft communities, writing rules people actually read.',
    access: 'Support chats, so you can help players. Not the account list, not billing, not anyone\'s email address.',
    minAge: 16,
    questions: [
      { id: 'moderated', label: 'What have you moderated, and how big was it?', min: 80 },
      { id: 'call', label: 'Two people are arguing in the Discord and both think they are right. One of them is a paying customer. What do you do?', min: 100 },
      { id: 'line', label: 'Where is the line between a joke and something you remove?', min: 80 },
      { id: 'hours', label: 'Which hours and which timezone?', min: 10 },
    ],
  },
];

/** Links we recognise and label. Anything else is allowed as "other" as long as it is a real URL. */
const LINK_KINDS = [
  { id: 'github', label: 'GitHub', hosts: ['github.com', 'gitlab.com', 'codeberg.org', 'bitbucket.org'] },
  { id: 'linkedin', label: 'LinkedIn', hosts: ['linkedin.com'] },
  { id: 'portfolio', label: 'Website', hosts: [] },
  { id: 'youtube', label: 'YouTube', hosts: ['youtube.com', 'youtu.be'] },
  { id: 'twitch', label: 'Twitch', hosts: ['twitch.tv'] },
  { id: 'x', label: 'X', hosts: ['x.com', 'twitter.com'] },
  { id: 'other', label: 'Link', hosts: [] },
];

const DISCORD_RE = /^(?!.*\.\.)[a-z0-9._]{2,32}$/; // the modern username; the old name#1234 is accepted and converted
const LEGACY_DISCORD_RE = /^([^\s#@:]{2,32})#\d{4}$/;
const { isMcName } = require('./mc-name');
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

const jobById = (id) => JOBS.find((j) => j.id === String(id || '').toLowerCase()) || null;

/** Whole years between a date of birth and now. */
function ageFrom(dob, now = Date.now()) {
  const d = new Date(`${dob}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return null;
  const n = new Date(now);
  let age = n.getUTCFullYear() - d.getUTCFullYear();
  const m = n.getUTCMonth() - d.getUTCMonth();
  if (m < 0 || (m === 0 && n.getUTCDate() < d.getUTCDate())) age -= 1;
  return age;
}

/** A Discord username, old-style names converted. Returns null when it is not one. */
function discordName(raw) {
  const t = clean(raw, 40).replace(/^@/, '');
  if (!t) return null;
  const legacy = t.match(LEGACY_DISCORD_RE);
  if (legacy) return legacy[1].toLowerCase();
  const low = t.toLowerCase();
  return DISCORD_RE.test(low) ? low : null;
}

/** One link: { kind, label, url } with the URL rebuilt, or null when it is not a usable address. */
function linkOf(raw) {
  const text = clean(raw, 300);
  if (!text) return null;
  // People paste links without a scheme, so one is added - but only to something that does not
  // already carry one. Without this check "mailto:alex@example.com" becomes
  // "https://mailto:alex@example.com", which parses perfectly well as example.com with the username
  // "mailto" and the password "alex": a link in somebody's application with credentials in it.
  const hasScheme = /^[a-z][a-z0-9+.-]*:/i.test(text);
  if (hasScheme && !/^https?:\/\//i.test(text)) return null;
  let u;
  try {
    u = new URL(hasScheme ? text : `https://${text}`);
  } catch {
    return null;
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
  if (u.username || u.password) return null; // never keep a link that carries a sign-in
  const host = u.hostname.toLowerCase().replace(/^www\./, '');
  if (!host.includes('.')) return null;
  const kind = LINK_KINDS.find((k) => k.hosts.some((h) => host === h || host.endsWith(`.${h}`)));
  return {
    kind: kind ? kind.id : 'other',
    label: kind ? kind.label : 'Link',
    url: `https://${host}${u.pathname.replace(/\/+$/, '')}${u.search}`.slice(0, 300),
  };
}

/**
 * Where a video call for an interview may be held. The link goes in an email and an inbox message
 * with Tree Host's name on it, so it is not allowed to be any URL somebody types: "join this call"
 * from a company you applied to is exactly the kind of message people click without thinking.
 */
const MEET_HOSTS = {
  'meet.google.com': 'Google Meet',
  'zoom.us': 'Zoom',
  'teams.microsoft.com': 'Microsoft Teams',
  'teams.live.com': 'Microsoft Teams',
  'discord.gg': 'Discord',
  'discord.com': 'Discord',
  'whereby.com': 'Whereby',
};

/** A meeting link, or { ok: false, message }. The URL is rebuilt from its own parts. */
function meetLink(raw) {
  const text = clean(raw, 400);
  if (!text) return { ok: false, message: 'Paste the meeting link.' };
  let u;
  try {
    u = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    return { ok: false, message: 'That is not a link. Paste the whole https:// address of the call.' };
  }
  if (u.protocol !== 'https:') return { ok: false, message: 'The meeting link has to start with https://.' };
  if (u.username || u.password) return { ok: false, message: 'That link carries a sign-in. Use the plain meeting link.' };
  const host = u.hostname.toLowerCase().replace(/^www\./, '');
  const provider = MEET_HOSTS[host] || Object.entries(MEET_HOSTS).find(([h]) => host.endsWith(`.${h}`));
  if (!provider) {
    return { ok: false, message: `Use a link from ${[...new Set(Object.values(MEET_HOSTS))].join(', ')}. We will not email an applicant a call link from anywhere else.` };
  }
  return { ok: true, url: `https://${host}${u.pathname}${u.search}`.slice(0, 400), provider: typeof provider === 'string' ? provider : provider[1] };
}

/** A CV is a PDF. See the comment on acceptCv(). */
const PDF_MAGIC = [0x25, 0x50, 0x44, 0x46, 0x2d]; // %PDF-
const CV_MAX_BYTES = 5 * 1024 * 1024;

/**
 * Checks an uploaded CV. PDF only, decided by the BYTES and not the filename.
 *
 * Not .docx on purpose: a .docx is a zip, and accepting zips from strangers means accepting whatever
 * is inside one, macros included. "Export to PDF" is one click in every word processor and it is
 * what employers ask for anyway. A PDF is only ever served back as a download, never rendered, so a
 * PDF that contains scripts has nothing to run in.
 */
function acceptCv(bytes, name) {
  if (!bytes || !bytes.length) return { ok: false, message: 'That file is empty.' };
  if (bytes.length > CV_MAX_BYTES) return { ok: false, message: `That file is ${(bytes.length / 1048576).toFixed(1)} MB. A CV has to be under 5 MB.` };
  const isPdf = PDF_MAGIC.every((b, i) => bytes[i] === b);
  if (!isPdf) {
    const ext = (String(name || '').match(/\.(\w{1,8})$/) || [, ''])[1].toLowerCase();
    const known = { doc: 'Word', docx: 'Word', odt: 'OpenDocument', pages: 'Pages', rtf: 'RTF', txt: 'plain text' }[ext];
    return {
      ok: false,
      message: known
        ? `That is ${known}, not a PDF. Export it as a PDF and upload that - it is one click, and it means your layout survives.`
        : 'A CV has to be a PDF. Export it as a PDF and upload that.',
    };
  }
  return { ok: true, mime: 'application/pdf', size: bytes.length };
}

class Jobs {
  constructor() {
    this.applications = [];
    this.openings = [];
    this.attempts = new Map();
    this.hooks = { notice: () => {}, activity: () => {}, email: async () => {}, dropCvs: () => {} };
  }

  async load() {
    const d = (await store.load('job-applications')) || {};
    this.applications = Array.isArray(d.applications) ? d.applications : Object.values(d.applications || {});
    const saved = Array.isArray(d.openings) ? d.openings : Object.values(d.openings || {});
    // The jobs in this file are the starting set, not the permanent one: a site with no openings
    // saved yet gets them, and from then on they are whatever staff have made them.
    this.openings = saved.length ? saved.map((o) => this.normalizeOpening(o)) : JOBS.map((j) => this.normalizeOpening(j));
    return this;
  }

  save() {
    return store.save('job-applications', { applications: this.applications, openings: this.openings });
  }

  normalizeOpening(o) {
    return {
      id: String(o.id || '').toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 40),
      title: clean(o.title, 60),
      role: String(o.role || 'staff'),
      blurb: clean(o.blurb, 400),
      stack: clean(o.stack, 400),
      access: clean(o.access, 400),
      minAge: Math.max(13, Math.min(99, Math.round(Number(o.minAge)) || 18)),
      trial: !!o.trial,
      // null: open until somebody closes it. A number: that many places, and it closes itself when
      // they are filled, so a page cannot go on inviting applications for a job that is gone.
      spots: o.spots === null || o.spots === undefined || o.spots === '' ? null : Math.max(1, Math.min(99, Math.round(Number(o.spots)) || 1)),
      closed: !!o.closed,
      questions: (Array.isArray(o.questions) ? o.questions : []).slice(0, 10).map((q, i) => ({
        id: String(q.id || `q${i + 1}`).toLowerCase().replace(/[^a-z0-9_]/g, '').slice(0, 30) || `q${i + 1}`,
        label: clean(q.label, 300),
        hint: clean(q.hint, 300),
        min: Math.max(0, Math.min(1000, Math.round(Number(q.min)) || 0)),
      })).filter((q) => q.label),
    };
  }

  /** How many people have been accepted for this job. */
  filledFor(id) {
    return this.applications.filter((a) => a.jobId === id && a.status === 'accepted').length;
  }

  /** A job is takeable when it is not closed and its places are not all gone. */
  isOpen(o) {
    if (o.closed) return false;
    return o.spots === null || this.filledFor(o.id) < o.spots;
  }

  openingById(id) {
    return this.openings.find((o) => o.id === String(id || '').toLowerCase()) || null;
  }

  /** The jobs as the public page sees them, with how many places are left. */
  publicOpenings({ all = false } = {}) {
    return this.openings
      .map((o) => {
        const filled = this.filledFor(o.id);
        return {
          ...o,
          filled,
          left: o.spots === null ? null : Math.max(0, o.spots - filled),
          open: this.isOpen(o),
        };
      })
      .filter((o) => all || o.open);
  }

  async saveOpening(patch, by) {
    const id = String(patch.id || '').toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 40);
    if (!id || id.length < 2) throw err(400, 'Give the job a short id, like "developer" or "video-editor".');
    const next = this.normalizeOpening({ ...patch, id });
    if (!next.title) throw err(400, 'Give the job a title.');
    if (!next.blurb) throw err(400, 'Say what the job is, in a sentence or two.');
    if (!next.questions.length) throw err(400, 'Add at least one question for applicants to answer.');
    const at = this.openings.findIndex((o) => o.id === id);
    if (at === -1) this.openings.push(next);
    else this.openings[at] = next;
    await this.save();
    this.hooks.activity('people', by || '', `${at === -1 ? 'added' : 'updated'} the "${next.title}" job`);
    return this.publicOpenings({ all: true }).find((o) => o.id === id);
  }

  async removeOpening(id, by) {
    const o = this.openingById(id);
    if (!o) throw err(404, 'No such job.');
    // The applications stay: somebody applied for this, and deleting the job is not a reason to
    // lose what they wrote or the record of what was decided.
    this.openings = this.openings.filter((x) => x.id !== o.id);
    await this.save();
    this.hooks.activity('people', by || '', `removed the "${o.title}" job`);
    return { removed: o.id, applications: this.applications.filter((a) => a.jobId === o.id).length };
  }

  forUser(userId) {
    return this.applications.filter((a) => a.userId === userId).sort((a, b) => b.at - a.at);
  }

  get(id) {
    const a = this.applications.find((x) => x.id === id);
    if (!a) throw err(404, 'That application no longer exists.');
    return a;
  }

  checkRate(ip) {
    const now = Date.now();
    const key = `apply:${ip || ''}`;
    const recent = (this.attempts.get(key) || []).filter((t) => now - t < RATE_WINDOW);
    if (recent.length >= APPLY_MAX) throw err(429, 'That is a lot of applications. Try again in 15 minutes.');
    recent.push(now);
    this.attempts.set(key, recent);
  }

  /**
   * A new application from a signed-in account.
   *
   * `user` is the account; `accountAge` is the age from the account's own birthday when it has one,
   * which has to agree with the date of birth typed here. Someone whose account says they are 15
   * cannot type 1990 into this form.
   */
  async apply(user, body, { ip = '', accountAge = null, now = Date.now() } = {}) {
    const job = this.openingById(body.jobId);
    if (!job) throw err(400, 'Pick which job you are applying for.');
    if (!this.isOpen(job)) {
      throw err(400, job.spots !== null && this.filledFor(job.id) >= job.spots
        ? `${job.title} has been filled. Thank you for looking - there may be more later.`
        : `${job.title} is closed at the moment.`);
    }
    this.checkRate(ip);

    const open = this.forUser(user.id).filter((a) => a.status === 'new' || a.status === 'reading' || a.status === 'interview');
    if (open.length >= MAX_OPEN_PER_USER) {
      throw err(400, `You already have ${MAX_OPEN_PER_USER} applications with us. Wait to hear about those first.`);
    }
    if (open.some((a) => a.jobId === job.id)) throw err(400, `You have already applied for ${job.title}. We will get back to you.`);

    const declined = this.forUser(user.id).find((a) => a.jobId === job.id && a.status === 'declined');
    if (declined && now - declined.decidedAt < REAPPLY_DAYS * 86400000) {
      const days = Math.ceil((REAPPLY_DAYS * 86400000 - (now - declined.decidedAt)) / 86400000);
      throw err(400, `We looked at an application from you for ${job.title} recently. You can apply again in ${days} day${days === 1 ? '' : 's'}.`);
    }

    const discord = discordName(body.discord);
    if (!discord) throw err(400, 'Enter your Discord username (the new kind, like yourname, not a display name).');

    const mcName = clean(body.mcName, 16);
    if (!isMcName(mcName)) throw err(400, 'Enter your Minecraft name: a Java username (letters, numbers and _) or a Bedrock gamertag.');

    const email = clean(body.email, 254).toLowerCase();
    if (!EMAIL_RE.test(email)) throw err(400, 'Enter an email address we can reach you on.');

    const dob = clean(body.dob, 10);
    const age = /^\d{4}-\d{2}-\d{2}$/.test(dob) ? ageFrom(dob, now) : null;
    if (age === null || age < 0 || age > 120) throw err(400, 'Enter your date of birth.');
    if (age < job.minAge) {
      throw err(400, `You have to be ${job.minAge} or older for ${job.title}.${job.minAge > 16 ? ' This job can see customer accounts and payments.' : ''}`);
    }
    // The account already knows how old they are. The two have to agree, or one of them is a lie and
    // we do not get to pick which.
    if (accountAge !== null && Math.abs(accountAge - age) > 1) {
      throw err(400, 'The date of birth here does not match the one on your Tree Host account. Fix whichever is wrong.', 'DOB_MISMATCH');
    }

    const links = [];
    for (const raw of (Array.isArray(body.links) ? body.links : []).slice(0, LINKS_MAX)) {
      const l = linkOf(raw);
      if (raw && String(raw).trim() && !l) throw err(400, `"${clean(raw, 60)}" is not a link we can open. Use the full https:// address.`);
      if (l && !links.some((x) => x.url === l.url)) links.push(l);
    }

    const answers = {};
    for (const q of job.questions) {
      const text = clean((body.answers || {})[q.id], ANSWER_MAX);
      if (text.length < (q.min || 0)) {
        throw err(400, `"${q.label}" needs a bit more than that${q.min ? ` (at least ${q.min} characters)` : ''}.`);
      }
      answers[q.id] = text;
    }

    const a = {
      id: newId(),
      jobId: job.id,
      jobTitle: job.title,
      role: job.role,
      userId: user.id,
      username: user.username,
      at: now,
      discord,
      mcName,
      email,
      dob,
      age,
      links,
      answers,
      status: 'new',
      notes: [],
      cv: null, // { name, size, at } - the bytes live in the data folder, see server.js
      interview: null, // { at, url, provider, note, by, setAt }
      decidedBy: null,
      decidedAt: null,
    };
    this.applications.push(a);
    const dropped = this.trim();
    await this.save();
    if (dropped.length && this.hooks.dropCvs) this.hooks.dropCvs(dropped);
    return a;
  }

  /** Drops the oldest decided applications. Returns their ids, because each may have a CV on disk. */
  trim() {
    if (this.applications.length <= MAX_APPLICATIONS) return [];
    const decided = this.applications.filter((a) => a.status === 'declined' || a.status === 'accepted').sort((x, y) => (x.decidedAt || x.at) - (y.decidedAt || y.at));
    const drop = new Set(decided.slice(0, this.applications.length - MAX_APPLICATIONS).map((a) => a.id));
    this.applications = this.applications.filter((a) => !drop.has(a.id));
    return [...drop];
  }

  /**
   * Everything this account sent us goes when the account does. Returns the ids so their CVs can be
   * taken off the disk too: deleting the row is not deleting the data when the data is a file.
   */
  async removeUser(userId) {
    const mine = this.applications.filter((a) => a.userId === userId);
    if (!mine.length) return [];
    this.applications = this.applications.filter((a) => a.userId !== userId);
    await this.save();
    return mine.map((a) => a.id);
  }

  /** Application ids on file, for a sweep of CVs whose application is gone. */
  ids() {
    return this.applications.map((a) => a.id);
  }

  /** The list for staff: enough to triage, without the answers or the date of birth. */
  list({ status = 'open', jobId = '' } = {}) {
    return this.applications
      .filter((a) => (status === 'all' ? true : status === 'open' ? a.status === 'new' || a.status === 'reading' || a.status === 'interview' : a.status === status))
      .filter((a) => !jobId || a.jobId === jobId)
      .sort((a, b) => b.at - a.at)
      .slice(0, 300)
      .map((a) => ({
        id: a.id, jobId: a.jobId, jobTitle: a.jobTitle, role: a.role, userId: a.userId, username: a.username,
        at: a.at, status: a.status, links: a.links.length, decidedBy: a.decidedBy, decidedAt: a.decidedAt,
        cv: !!a.cv, // that there is one, not what is in it
        interviewAt: a.interview ? a.interview.at : null,
      }));
  }

  /** What the applicant sees about their own application: the state, never the staff notes. */
  mine(a) {
    return {
      id: a.id, jobId: a.jobId, jobTitle: a.jobTitle, at: a.at, status: a.status, decidedAt: a.decidedAt,
      cv: a.cv ? { name: a.cv.name, size: a.cv.size, at: a.cv.at } : null,
      // Their own call: the time, the link and whatever they were told. Not who set it up or the
      // staff note next to it.
      interview: a.interview ? { at: a.interview.at, url: a.interview.url, provider: a.interview.provider, note: a.interview.note } : null,
    };
  }

  /** Books (or moves) the call. Returns the interview as stored. */
  async setInterview(a, { url, at, note }, by) {
    const link = meetLink(url);
    if (!link.ok) throw err(400, link.message);
    const when = Number(at);
    if (!when || Number.isNaN(when)) throw err(400, 'Pick a date and time for the call.');
    if (when < Date.now() - 60 * 60 * 1000) throw err(400, 'That time has already passed.');
    if (when > Date.now() + 365 * 86400000) throw err(400, 'That is more than a year away.');
    a.interview = { at: when, url: link.url, provider: link.provider, note: clean(note, 500), by: by || '', setAt: Date.now() };
    a.status = 'interview';
    await this.save();
    return a.interview;
  }

  async setCv(a, cv) {
    a.cv = cv ? { name: clean(cv.name, 120) || 'cv.pdf', size: cv.size, at: Date.now() } : null;
    await this.save();
    return a.cv;
  }

  async setStatus(a, status, by) {
    if (!['new', 'reading', 'interview', 'accepted', 'declined'].includes(status)) throw err(400, 'Unknown status.');
    a.status = status;
    if (status === 'accepted' || status === 'declined') {
      a.decidedBy = by || '';
      a.decidedAt = Date.now();
    }
    await this.save();
    return a;
  }

  async addNote(a, text, by) {
    const note = clean(text, 1000);
    if (!note) throw err(400, 'Write something.');
    a.notes = [...(a.notes || []), { at: Date.now(), by: by || '', text: note }].slice(-50);
    await this.save();
    return a.notes[a.notes.length - 1];
  }

  /** Everything about one application, for staff. */
  full(a) {
    return { ...a, job: this.publicOpenings({ all: true }).find((j) => j.id === a.jobId) || null };
  }

  stats() {
    const by = (s) => this.applications.filter((a) => a.status === s).length;
    return {
      new: by('new'), reading: by('reading'), interview: by('interview'), accepted: by('accepted'),
      declined: by('declined'), total: this.applications.length,
    };
  }
}

module.exports = { Jobs, JOBS, LINK_KINDS, MEET_HOSTS, jobById, ageFrom, discordName, linkOf, meetLink, acceptCv, CV_MAX_BYTES, MAX_OPEN_PER_USER, REAPPLY_DAYS };
