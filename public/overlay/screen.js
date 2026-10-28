'use strict';
// Full-screen scenes: ?mode=starting (default), brb or ending.
// The words come from, in order: ?kicker=, ?title= and ?tag= on the URL; then the control page (Scenes); then the
// look's own defaults. The last word of the title is drawn in the accent color.
// The starting scene can also count down ("starting in 4:59") and list what's on today's stream, both from the control page.
(() => {
  const p = Overlay.params;
  const mode = ['starting', 'brb', 'ending'].includes(p.get('mode')) ? p.get('mode') : 'starting';
  const DEFAULTS = {
    default: {
      starting: ['Starting soon', 'Making Minecraft servers', 'Make your own server while you wait'],
      brb: ['Be right back', 'Keep it busy', 'Make a server while you wait'],
      ending: ['Stream over', 'Thanks for watching', 'Your server stays up until the next reset'],
    },
    kick: {
      starting: ['Live on Kick', 'Starting soon', "Say hi in chat · hit Follow so you don't miss the next one"],
      brb: ['Be right back', 'Server nap', 'Keep chat warm for us'],
      ending: ['Stream over', 'GG thanks for watching', 'Follow on Kick so you know when we wake up'],
    },
    devlog: {
      starting: ['starting soon', 'Making a Minecraft host', 'Live dev talk · ask me anything'],
      brb: ['git stash', 'Be right back', 'Grabbing a drink, not fixing a bug'],
      ending: ['git commit -m "thanks"', 'Thanks for watching', 'See what ships next: demo.treehost.online/updates'],
    },
  };
  const $ = (id) => document.getElementById(id);
  document.body.classList.add(`mode-${mode}`);
  if (mode === 'ending') $('tag').querySelector('.dots').remove();

  const theme = () => (document.body.className.match(/theme-([a-z]+)/) || [])[1] || 'kick';
  const clock = (ms) => {
    const s = Math.max(0, Math.ceil(ms / 1000));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  };
  let shown = '';

  function render() {
    const d = Overlay.last() || {};
    const own = (d.scenes && d.scenes[mode]) || {};
    const base = (DEFAULTS[theme()] || DEFAULTS.default)[mode];
    let kicker = p.get('kicker') || own.kicker || base[0];
    const title = p.get('title') || own.title || base[1];
    const tag = p.get('tag') || own.tag || base[2];
    // The countdown replaces the kicker until the stream starts, then says so for a minute.
    if (mode === 'starting' && d.countdownAt) {
      const left = d.countdownAt - Date.now();
      if (left > 0) kicker = `starting in ${clock(left)}`;
      else if (left > -60000) kicker = 'starting now';
    }
    const agenda = mode === 'starting' && Array.isArray(d.agenda) ? d.agenda.slice(0, 8) : [];
    const key = JSON.stringify([kicker, title, tag, agenda]);
    if (key === shown) return;
    shown = key;
    $('kicker').textContent = kicker;
    const h1 = $('title');
    const words = title.trim().split(/\s+/);
    const last = words.pop();
    h1.textContent = words.length ? `${words.join(' ')} ` : '';
    const b = document.createElement('b');
    b.textContent = last;
    h1.appendChild(b);
    $('tag').firstChild.textContent = tag;
    // On today's stream: the segments, in place of the numbers.
    const list = $('agenda');
    list.replaceChildren(...agenda.map((t) => Object.assign(document.createElement('li'), { textContent: t })));
    $('agenda-wrap').classList.toggle('hidden', !agenda.length);
    document.querySelector('.scene-left .stats').classList.toggle('hidden', agenda.length > 0);
    document.body.classList.toggle('has-agenda', agenda.length > 0);
  }
  render();
  setInterval(render, 500);
})();
