'use strict';
/**
 * Everything Tree Host sends to a Discord webhook goes through here.
 *
 * There are four places that post to Discord - staff activity, a customer's own server, a creator's
 * referrals, and staff hours - and they had drifted into four different shapes, four copies of the
 * URL rule, and four opinions on whether the text going out needed escaping. Two of them had no
 * opinion at all.
 *
 * That mattered most in server-webhooks, which announced a new connection with a `content` field
 * holding the server name. Content DOES ping - so a server named "@everyone" would have pinged the
 * customer's channel on connect. (Mentions inside an embed do not fire notifications, so the embed
 * paths were never a ping risk; unescaped markdown in a name could still mangle the message, which
 * is worth fixing but is not the same thing.) Everything here posts embeds now, and setting
 * allowed_mentions centrally means the guard is already in place the next time somebody adds a
 * content field.
 *
 * So: one escaper, one URL check, one `message()` that always sets allowed_mentions, and one embed
 * shape so a Tree Host post looks like a Tree Host post wherever it lands.
 */

/** Discord's own webhook hosts. Anything else would turn a settings box into a way to make our server call it. */
const HOSTS = ['discord.com', 'discordapp.com', 'canary.discord.com', 'ptb.discord.com'];
const PATH_RE = /^\/api\/webhooks\/\d{5,25}\/[\w-]{30,120}$/;
const TIMEOUT = 8000;

/** The site's palette, so an embed's stripe means the same thing in every server it lands in. */
const COLOR = {
  green: 0x46c37b,  // it worked, it started, it came back
  gold: 0xe8c27a,   // money, milestones, something to celebrate
  red: 0xe5534b,    // it crashed, it failed, it needs a person
  amber: 0xf39c12,  // it needs attention but nothing is broken yet
  purple: 0xa970ff, // backups and other scheduled machinery
  blue: 0x4a9eff,   // neutral information
  grey: 0x8b939e,   // it stopped, on purpose
};

/**
 * Checks a webhook URL somebody pasted. Returns { ok: true, url } rebuilt from its own parts (query
 * and fragment dropped), or { ok: false, message } saying what to do about it.
 */
function checkWebhook(raw) {
  const text = String(raw || '').trim();
  if (!text) return { ok: false, message: 'Paste the webhook URL from Discord.' };
  if (text.length > 300) return { ok: false, message: 'That does not look like a Discord webhook URL.' };
  let u;
  try {
    u = new URL(text);
  } catch {
    return { ok: false, message: 'That is not a URL. In Discord: Server Settings, Integrations, Webhooks, New Webhook, Copy Webhook URL.' };
  }
  if (u.protocol !== 'https:') return { ok: false, message: 'The webhook URL has to start with https://.' };
  const host = u.hostname.toLowerCase().replace(/^www\./, '');
  if (!HOSTS.includes(host)) return { ok: false, message: 'Only a Discord webhook URL works here (it starts https://discord.com/api/webhooks/).' };
  if (!PATH_RE.test(u.pathname)) return { ok: false, message: 'That is a Discord link, but not a webhook URL. In Discord: Server Settings, Integrations, Webhooks, New Webhook, Copy Webhook URL.' };
  return { ok: true, url: `https://${host}${u.pathname}` };
}

/** True for a URL we are willing to post to. */
const valid = (url) => checkWebhook(url).ok;

/**
 * Text going into a Discord message.
 *
 * Everything here was typed by somebody else - a username, a server name - and ends up rendered in
 * a server we do not control. Markdown is escaped so a name cannot bold or spoiler half the embed,
 * and @everyone/@here get a zero-width space so they read the same but can never be live. In an
 * embed that second part is belt and braces (embeds do not ping); in a content field it is the
 * thing that matters, and this function cannot tell which it is being used for.
 */
function plain(s, max = 100) {
  return String(s ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/@(everyone|here)/gi, '@​$1')
    .replace(/[\\`*_~|<>]/g, (ch) => `\\${ch}`)
    .slice(0, max);
}

/**
 * Text for an embed TITLE or author line.
 *
 * Discord does not render markdown in either, so plain()'s backslashes would be shown to the
 * reader - a server called **Survival** would appear as \\*\\*Survival\\*\\*. Here the markdown
 * characters are left alone and only the things that could still do harm are handled: control
 * characters, and @everyone/@here.
 */
function plainTitle(s, max = 100) {
  return String(s ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/@(everyone|here)/gi, '@\u200b$1')
    .slice(0, max);
}

/** One field of an embed. Discord refuses an empty value, so an absent one becomes a dash. */
const field = (name, value, inline = false) => ({ name: String(name).slice(0, 256), value: String(value || '–').slice(0, 1024), inline });

/** Drops fields with nothing in them, so an embed never shows a row of dashes. */
const fields = (list) => list.filter((f) => f && f.value && f.value !== '–').slice(0, 25);

/**
 * An embed with the house style already on it: author line, footer, timestamp, brand colour.
 * Pass `color` as a COLOR key ('green') or a number.
 */
function embed({ title, description, color = 'green', url, author, authorIcon, thumbnail, image, fields: f, footer, timestamp = Date.now() }) {
  // Filtered before the key is decided, not after: a list of fields that are all empty should
  // leave no fields key at all, rather than an empty array Discord has to be asked to ignore.
  const rows = fields(f || []);
  return {
    ...(title ? { title: String(title).slice(0, 256) } : {}),
    ...(description ? { description: String(description).slice(0, 4096) } : {}),
    color: typeof color === 'number' ? color : (COLOR[color] || COLOR.green),
    // A title that links straight to the thing it is about: the panel, the server, the payout.
    ...(url ? { url } : {}),
    ...(author ? { author: { name: String(author).slice(0, 256), ...(authorIcon ? { icon_url: authorIcon } : {}) } } : {}),
    ...(thumbnail ? { thumbnail: { url: thumbnail } } : {}),
    ...(image ? { image: { url: image } } : {}),
    ...(rows.length ? { fields: rows } : {}),
    ...(footer ? { footer: { text: String(footer).slice(0, 2048) } } : {}),
    ...(timestamp ? { timestamp: new Date(timestamp).toISOString() } : {}),
  };
}

/**
 * A whole webhook payload. allowed_mentions is set here and not left to callers: embeds do not
 * ping, but the moment anyone adds a `content` field to a call site it matters, and that is exactly
 * the change nobody thinks to pair with a mentions guard.
 */
function message(embeds, extra = {}) {
  return {
    username: 'Tree Host',
    allowed_mentions: { parse: [] },
    embeds: (Array.isArray(embeds) ? embeds : [embeds]).slice(0, 10),
    ...extra,
  };
}

/**
 * Posts to a webhook. Never throws: returns { ok } or { ok: false, gone?, status?, message }.
 *
 * `gone` means Discord says the webhook itself is finished - deleted, or the channel is gone. That
 * is worth telling the owner about and worth switching off, which is different from a timeout or a
 * rate limit, where the right answer is to shrug and try again next time.
 *
 * No message ever repeats the URL back: it is a bearer token, and these messages reach browsers
 * and logs. `fetchFn` is for tests, which need to drive every status without a network.
 */
async function post(url, payload, { fetchFn = fetch } = {}) {
  if (!valid(url)) return { ok: false, message: 'That is not a Discord webhook URL.' };
  let r;
  try {
    r = await fetchFn(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(TIMEOUT),
    });
  } catch (e) {
    return { ok: false, message: `Discord could not be reached (${e.name === 'TimeoutError' ? 'it timed out' : 'network error'}). Try again in a moment.` };
  }
  if (r.status === 404 || r.status === 401 || r.status === 403) {
    return { ok: false, gone: true, status: r.status, message: 'Discord says that webhook no longer exists. Make a new one in Discord and paste it again.' };
  }
  if (r.status === 429) return { ok: false, status: 429, message: 'Discord is rate-limiting that channel. Try again in a minute.' };
  if (!r.ok) return { ok: false, status: r.status, message: `Discord refused it (${r.status}). Check the webhook still exists.` };
  return { ok: true };
}

module.exports = { HOSTS, PATH_RE, COLOR, checkWebhook, valid, plain, plainTitle, field, fields, embed, message, post };
