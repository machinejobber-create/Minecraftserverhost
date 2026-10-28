'use strict';
// Video on a creator's page: the one video they want people to watch, and their stream while it is
// running. Both are shown as a real player, not a link - a link off the page is a visit Tree Host
// sent away and a view the creator did not get.
//
// Everything here is built from a HOST ALLOWLIST and a parsed id. A creator types a link; what ends
// up in the page's src attribute is a URL this file constructs from an id it has matched against a
// strict pattern. A link that does not parse is refused with a reason, never embedded as typed - an
// iframe src is the one place on a creator page where a URL becomes code.
//
// Past broadcasts are deliberately not supported for the live slot. A channel that is offline shows
// that it is offline. Yesterday's stream dressed up as a player is worse than an honest "not live".

/** Every host a creator page is ever allowed to frame. Used here and by the page's CSP. */
const FRAME_HOSTS = [
  'https://www.youtube-nocookie.com',
  'https://www.youtube.com',
  'https://player.twitch.tv',
  'https://player.kick.com',
];

const YT_ID = /^[\w-]{11}$/;
const TWITCH_VIDEO = /^\d{6,12}$/;
const TWITCH_LOGIN = /^[a-z0-9_]{3,25}$/;
const KICK_SLUG = /^[a-z0-9_-]{2,40}$/;

function parseUrl(raw) {
  let u;
  try {
    u = new URL(String(raw || '').trim());
  } catch {
    return null;
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
  return { u, host: u.hostname.toLowerCase().replace(/^(www\.|m\.)/, ''), seg: u.pathname.split('/').filter(Boolean) };
}

/**
 * A creator's featured video, from the link they pasted.
 * Returns { platform, id, embed, watch, kind } or null when it is not a video we can show.
 * `kind` is 'video' or 'short' - a Short is portrait and needs a different frame shape.
 */
function videoEmbed(raw) {
  const p = parseUrl(raw);
  if (!p) return null;
  const { u, host, seg } = p;

  if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    // /watch?v=ID, /shorts/ID, /live/ID, /embed/ID
    const v = u.searchParams.get('v');
    if (seg[0] === 'watch' && v && YT_ID.test(v)) return youtube(v, 'video');
    if ((seg[0] === 'shorts' || seg[0] === 'live' || seg[0] === 'embed') && YT_ID.test(seg[1] || '')) {
      return youtube(seg[1], seg[0] === 'shorts' ? 'short' : 'video');
    }
    return null;
  }
  if (host === 'youtu.be') {
    return YT_ID.test(seg[0] || '') ? youtube(seg[0], 'video') : null;
  }
  if (host === 'twitch.tv') {
    // A past broadcast or a highlight: twitch.tv/videos/123456789
    if (seg[0] === 'videos' && TWITCH_VIDEO.test(seg[1] || '')) {
      return { platform: 'Twitch', id: seg[1], kind: 'video', watch: `https://www.twitch.tv/videos/${seg[1]}`, embed: `https://player.twitch.tv/?video=v${seg[1]}&autoplay=false` };
    }
    return null;
  }
  return null;
}

function youtube(id, kind) {
  return {
    platform: 'YouTube',
    id,
    kind,
    watch: `https://www.youtube.com/watch?v=${id}`,
    // -nocookie so a visitor who never pressed play is not handed a tracking cookie by us.
    embed: `https://www.youtube-nocookie.com/embed/${id}?rel=0`,
    thumb: `https://i.ytimg.com/vi/${id}/maxresdefault.jpg`,
  };
}

/**
 * The player for a stream that is running right now.
 * `channel` is the creator's channel link; `watch` is what src/live-status.js reported for this
 * broadcast (a YouTube live URL carries the video id, which is the only way to frame that stream).
 * Returns { platform, embed } or null when the platform cannot be framed.
 *
 * Twitch refuses to play unless the embedding domain is named in `parent`, so this needs the host
 * the page is being served from.
 */
function liveEmbed(channel, watch, siteHost) {
  const ch = parseUrl(channel);
  if (!ch) return null;
  const parent = String(siteHost || '').toLowerCase().replace(/:\d+$/, '').replace(/[^a-z0-9.-]/g, '');

  if (ch.host === 'youtube.com') {
    // The live URL names the actual broadcast; the channel alone cannot be framed.
    const w = parseUrl(watch);
    const id = w && w.host === 'youtube.com'
      ? (w.seg[0] === 'watch' ? w.u.searchParams.get('v') : w.seg[0] === 'live' || w.seg[0] === 'embed' ? w.seg[1] : null)
      : null;
    if (!id || !YT_ID.test(id)) return null;
    return { platform: 'YouTube', embed: `https://www.youtube-nocookie.com/embed/${id}?rel=0&autoplay=0` };
  }
  if (ch.host === 'twitch.tv') {
    const login = (ch.seg[0] || '').toLowerCase();
    if (!TWITCH_LOGIN.test(login) || !parent) return null;
    return { platform: 'Twitch', embed: `https://player.twitch.tv/?channel=${login}&parent=${parent}&autoplay=false` };
  }
  if (ch.host === 'kick.com') {
    const slug = (ch.seg[0] || '').toLowerCase();
    if (!KICK_SLUG.test(slug)) return null;
    return { platform: 'Kick', embed: `https://player.kick.com/${slug}?autoplay=false` };
  }
  return null;
}

/**
 * Checks a link a creator typed into the "best video" box, for the save to accept or refuse.
 * Returns { ok: true, video } or { ok: false, message } - the message is shown to the creator, so
 * it says what to paste rather than what was wrong with the parse.
 */
function checkVideo(raw) {
  const text = String(raw || '').trim();
  if (!text) return { ok: true, video: null }; // clearing the box is allowed
  if (text.length > 400) return { ok: false, message: 'That link is too long. Paste the address of one video.' };
  const v = videoEmbed(text);
  if (!v) {
    return {
      ok: false,
      message: 'Paste a link to one video: a YouTube video or Short (youtube.com/watch?v=..., youtu.be/..., youtube.com/shorts/...) or a Twitch video (twitch.tv/videos/...). A channel or playlist link will not work here.',
    };
  }
  return { ok: true, video: { url: v.watch, platform: v.platform, id: v.id, kind: v.kind } };
}

module.exports = { FRAME_HOSTS, videoEmbed, liveEmbed, checkVideo };
