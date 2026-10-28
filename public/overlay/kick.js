'use strict';
// Shared code for the Kick overlays (kick-chat, kick-alerts, kick-bar): reads /api/overlay/kick every 1.5 s (chat,
// follows, subs, gifts and Kicks that Kick sent the site, and whether we're live) and hands them to the page.
// ?demo=1 makes up chat and alerts, to place the sources in OBS before the channel is connected.
const KickFeed = (() => {
  const p = Overlay.params;
  const DEMO = p.get('demo') === '1';
  const on = { chat: [], event: [], state: [], reset: [] };
  let since = 0;
  let chatSeq = 0;
  let first = true;

  // A rude username or message never reaches the stream (Kick's own filters run first; this is the backstop).
  // Rude words never reach the stream. Messages are checked word by word ("night", "Essex" and "Dickens" are fine);
  // usernames have no spaces, so only the strongest slurs are looked for inside them.
  const BAD_WORD = /^(?:f+u+c+k+\w*|m+o+t+h+e+r+f+u+c+k+\w*|s+h+i+t+(?:s|t?y|t?er|head|hole|show|post|bag)?|b+i+t+c+h+\w*|c+u+n+t+s?|d+i+c+k+s?|c+o+c+k+s?|p+u+s+s+y+|a+s+s+h+o+l+e+s?|n+[i1]+g+g+(?:e+r+|a+h?)s?|n+[i1]+g+e+r+s?|f+a+g+s?|f+a+g+g+o+t+s?|r+e+t+a+r+d+s?|p+o+r+n+\w*|s+e+x+|n+a+z+i+s?|k+y+s+|w+h+o+r+e+s?|s+l+u+t+s?)$/i;
  const BAD_PHRASE = /k+i+l+l+\s*y+o+u+r+\s*s+e+l+f+/i;
  const BAD_IN_NAME = /n+[i1]+g+g+(?:e+r|a)|f+a+g+g+o+t|f+u+c+k|c+u+n+t|r+e+t+a+r+d|k+i+l+l+y+o+u+r+s+e+l+f/i;
  const cleanText = (s) => { const t = String(s || '').replace(/[^a-z0-9\s]/gi, ' '); return !BAD_PHRASE.test(t) && !t.split(/\s+/).some((w) => w && BAD_WORD.test(w.replace(/[0-9]/g, (d) => ({ 1: 'i', 3: 'e', 0: 'o', 4: 'a', 5: 's' })[d] || d))); };
  const cleanName = (s) => !BAD_IN_NAME.test(String(s || '').replace(/[^a-z0-9]/gi, ''));
  const clean = cleanText;
  const name = (n, fallback = 'Someone') => (n && cleanName(n) && p.get('names') !== '0' ? n : fallback);

  /** A chat message's words and Kick emotes, as DOM nodes (text is never parsed as HTML). */
  function parts(list) {
    const frag = document.createDocumentFragment();
    for (const x of list || []) {
      if (x.e && /^\d+$/.test(x.e)) {
        const img = document.createElement('img');
        img.className = 'k-emote';
        img.alt = x.n || 'emote';
        img.src = `https://files.kick.com/emotes/${x.e}/fullsize`;
        img.addEventListener('error', () => img.replaceWith(document.createTextNode(x.n || '')));
        frag.append(img);
      } else frag.append(document.createTextNode(x.t || ''));
    }
    return frag;
  }

  const emit = (kind, v) => on[kind].forEach((fn) => fn(v));

  async function poll() {
    try {
      const r = await fetch(`/api/overlay/kick?since=${since}${Overlay.key}`, { cache: 'no-store' });
      if (r.ok) {
        const d = await r.json();
        // The site restarted (its numbers went backwards): start over, or every new message would look "already seen".
        if (!first && typeof d.seq === 'number' && (d.seq < since || d.seq < chatSeq)) {
          chatSeq = 0; // show the restarted site's chat
          emit('reset', d); // (alerts carry on from here: since becomes d.seq below, so no old ones replay)
        }
        emit('state', d);
        for (const m of d.chat || []) {
          if (m.seq <= chatSeq) continue;
          chatSeq = m.seq;
          if (cleanName(m.user) && clean((m.parts || []).map((x) => x.t || '').join(' '))) emit('chat', m);
        }
        // Alerts only for what happens after the overlay opened, not the history.
        if (!first) for (const e of d.events || []) emit('event', e);
        since = d.seq || since;
        first = false;
      }
    } catch {}
    setTimeout(poll, 1500);
  }

  function demo() {
    const people = [['TreeFan99', '#53fc18', ['subscriber']], ['MinerMia', '#ff7ab2', []], ['RedstoneRob', '#9cc4ff', ['moderator']], ['Cubey', '#f5c542', ['sub_gifter']], ['PixelPat', '#7beaa6', ['og']]];
    const lines = [[{ t: 'yo is this the server that sleeps?' }], [{ t: 'GG ' }, { e: '37226', n: 'KEKW' }], [{ t: 'what plugins are you adding next' }], [{ t: 'hi from Germany!' }], [{ t: '!discord' }], [{ t: 'can we try break my server again' }], [{ t: 'lets gooo ' }, { e: '39251', n: 'beeBobble' }]];
    let n = 0;
    emit('state', { configured: true, channel: 'tree-host', url: 'https://kick.com/tree-host', live: true, viewers: 128, followers: 2417, title: 'Building a Minecraft host live', category: 'Minecraft' });
    setInterval(() => {
      const [user, color, badges] = people[n % people.length];
      emit('chat', { seq: ++n, user, color, badges, parts: lines[n % lines.length], userId: n % people.length });
    }, 1800);
    const evs = [{ type: 'follow', user: 'MinerMia' }, { type: 'sub', user: 'TreeFan99', months: 1 }, { type: 'gift', user: 'Cubey', count: 5 }, { type: 'kicks', user: 'PixelPat', amount: 100, name: 'Rage Quit', message: 'for the server fund!' }, { type: 'resub', user: 'RedstoneRob', months: 6 }, { type: 'reward', user: 'MinerMia', title: 'Ask a question on screen ❓', cost: 800, input: 'how do sleeping servers wake up so fast?' }];
    let i = 0;
    setTimeout(() => { emit('event', evs[i++ % evs.length]); setInterval(() => emit('event', evs[i++ % evs.length]), 7000); }, 1200);
  }

  setTimeout(DEMO ? demo : poll, 0);
  return {
    onChat: (fn) => on.chat.push(fn),
    onEvent: (fn) => on.event.push(fn),
    onState: (fn) => on.state.push(fn),
    onReset: (fn) => on.reset.push(fn),
    parts, name, clean,
  };
})();
