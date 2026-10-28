'use strict';
// Is a creator live right now? Read from their public channel, with no API keys:
//   YouTube  <channel>/live: the page of the live stream says "isLiveNow":true and links the video
//   Twitch   the channel's live preview image exists only while they're live (offline, it redirects to a placeholder)
//   Kick     the public channel JSON has a livestream while they're live
// TikTok and the others have no public way to tell, so they're never shown as live.
//
// Only hosts on this list are ever fetched, at addresses built here from the handle (never the link as typed), so a
// channel link can't point this server at anything else. Results are kept two minutes (five after a failure) and
// refreshed in the background: get() answers at once with what's known and never waits on the network.

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36';
const FRESH = 2 * 60 * 1000;
const RETRY = 5 * 60 * 1000;

/** The channel's platform and where to check it, or null when it can't be checked. */
function target(channel) {
  let u;
  try {
    u = new URL(String(channel || ''));
  } catch {
    return null;
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
  const host = u.hostname.toLowerCase().replace(/^(www\.|m\.)/, '');
  const seg = u.pathname.split('/').filter(Boolean);
  if (host === 'youtube.com') {
    let path = '';
    if (seg[0] && /^@[\w.-]{1,100}$/.test(decodeURIComponent(seg[0]))) path = `/${seg[0]}`;
    else if (seg[0] === 'channel' && /^UC[\w-]{20,30}$/.test(seg[1] || '')) path = `/channel/${seg[1]}`;
    else if ((seg[0] === 'c' || seg[0] === 'user') && /^[\w.-]{1,100}$/.test(seg[1] || '')) path = `/${seg[0]}/${seg[1]}`;
    if (!path) return null;
    return { platform: 'YouTube', key: `yt:${path.toLowerCase()}`, check: `https://www.youtube.com${path}/live`, watch: `https://www.youtube.com${path}/live` };
  }
  if (host === 'twitch.tv') {
    const login = (seg[0] || '').toLowerCase();
    if (!/^[a-z0-9_]{3,25}$/.test(login)) return null;
    return { platform: 'Twitch', key: `tw:${login}`, check: `https://static-cdn.jtvnw.net/previews-ttv/live_user_${login}-80x45.jpg`, watch: `https://www.twitch.tv/${login}` };
  }
  if (host === 'kick.com') {
    const slug = (seg[0] || '').toLowerCase();
    if (!/^[a-z0-9_-]{2,40}$/.test(slug)) return null;
    return { platform: 'Kick', key: `kick:${slug}`, check: `https://kick.com/api/v2/channels/${slug}`, watch: `https://kick.com/${slug}` };
  }
  return null;
}

const decode = (s) => String(s || '').replace(/\\u0026/g, '&').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>');

/** Asks the platform; resolves { live, watch, title } (throws when the platform couldn't be reached). */
async function probe(t, fetchFn) {
  const signal = AbortSignal.timeout(8000);
  if (t.platform === 'YouTube') {
    const r = await fetchFn(t.check, { signal, headers: { 'User-Agent': UA, 'Accept-Language': 'en-US,en;q=0.9', Cookie: 'CONSENT=YES+1; SOCS=CAI' } });
    if (!r.ok) throw new Error(`YouTube ${r.status}`);
    const html = (await r.text()).slice(0, 4000000);
    const video = (html.match(/<link rel="canonical" href="https:\/\/www\.youtube\.com\/watch\?v=([\w-]{11})"/) || [])[1];
    // A scheduled stream's page also links a video, but only a running one says isLiveNow:true.
    if (!video || !/"isLiveNow":true/.test(html)) return { live: false };
    const title = decode((html.match(/<meta name="title" content="([^"]*)"/) || [])[1]);
    return { live: true, watch: `https://www.youtube.com/watch?v=${video}`, title: title.slice(0, 140) };
  }
  if (t.platform === 'Twitch') {
    const r = await fetchFn(t.check, { signal, redirect: 'manual', headers: { 'User-Agent': UA } });
    if (r.status >= 300 && r.status < 400) return { live: false }; // the "offline" placeholder
    if (r.status !== 200) throw new Error(`Twitch ${r.status}`);
    return { live: true, watch: t.watch, title: '' };
  }
  if (t.platform === 'Kick') {
    // Kick's bot shield turns away a full browser signature from a server, but lets the short one through.
    const r = await fetchFn(t.check, { signal, headers: { 'User-Agent': 'Mozilla/5.0', Accept: '*/*' } });
    if (r.status === 404) return { live: false };
    if (!r.ok) throw new Error(`Kick ${r.status}`);
    const j = await r.json();
    const s = j && j.livestream;
    if (!s || s.is_live === false) return { live: false };
    return { live: true, watch: t.watch, title: String(s.session_title || '').slice(0, 140) };
  }
  return { live: false };
}

/** A live-status checker. fetch and clock can be swapped for tests. */
function create({ fetch: fetchFn = globalThis.fetch, now = Date.now, log = () => {} } = {}) {
  const cache = new Map(); // key -> { at, ok, status }
  const busy = new Map(); // key -> Promise

  function refresh(t) {
    if (busy.has(t.key)) return busy.get(t.key);
    const p = probe(t, fetchFn)
      .then((s) => {
        cache.set(t.key, { at: now(), ok: true, status: s });
        return s;
      })
      .catch((e) => {
        log(`[live] ${t.platform} ${t.key}: ${e.message}`);
        const old = cache.get(t.key);
        // Keep what we knew (a blip shouldn't end someone's stream on the page), but don't ask again for a while.
        cache.set(t.key, { at: now(), ok: false, status: old ? old.status : { live: false } });
        return old ? old.status : { live: false };
      })
      .finally(() => busy.delete(t.key));
    busy.set(t.key, p);
    return p;
  }

  /** What's known now: { live, platform, watch, title } or null when the channel can't be checked. Refreshes when stale. */
  function get(channel) {
    const t = target(channel);
    if (!t) return null;
    const hit = cache.get(t.key);
    if (!hit || now() - hit.at > (hit.ok ? FRESH : RETRY)) refresh(t);
    const s = hit ? hit.status : { live: false };
    return s.live ? { live: true, platform: t.platform, watch: s.watch || t.watch, title: s.title || '' } : { live: false, platform: t.platform };
  }

  /** Like get(), but waits for a fresh answer when the one we have is stale (for the live API). */
  async function check(channel) {
    const t = target(channel);
    if (!t) return null;
    const hit = cache.get(t.key);
    if (!hit || now() - hit.at > (hit.ok ? FRESH : RETRY)) await refresh(t);
    return get(channel);
  }

  return { get, check, target };
}

module.exports = { create, target };
