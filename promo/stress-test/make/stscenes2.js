// The long version's extra graphics. Numbers come from data.js (RUN1, RUN2, EXTRA): the recorded test runs.
const pill = (t, c = 'var(--accent2)') => `<span style="display:inline-block;padding:8px 18px;border-radius:999px;background:rgba(70,195,123,.16);color:${c};font:800 24px var(--sans);letter-spacing:2px">${t}</span>`;
const cards = (cls, items, w = 1500, abs = false) => `<div style="display:flex;flex-wrap:wrap;gap:22px;justify-content:center;max-width:${w}px;${abs ? 'position:absolute;left:0;right:0;top:400px;margin:0 auto' : 'margin:50px auto 0'}">${items.map((x) => `<div class="card ${cls}" style="padding:26px 34px;max-width:460px;text-align:left">${x}</div>`).join('')}</div>`;
const popEach = (t, sel, start, step, len = .45) => document.querySelectorAll(sel).forEach((el, i) => pop(el, k(t, start + i * step, len)));
const showEach = (t, sel, start, step, dy = 24) => document.querySelectorAll(sel).forEach((el, i) => show(el, k(t, start + i * step), dy));
const topH = (eyebrow, h, extra = '') => `<div style="position:absolute;left:0;right:0;top:120px;text-align:center"><div class="eyebrow" id="e">${eyebrow}</div><div class="h1" id="h">${h}</div>${extra}</div>`;
const head = (t) => { show($('#e'), k(t, 0)); show($('#h'), k(t, .2)); };
const tick = '<span class="green" style="font-weight:900">✓</span>';

// ---------------------------------------------------------------- cold open: the real watchdog, from run 1
function crashTerm(id, d) {
  def(id, d, 'all', () => frame(`<div class="term" style="left:100px;top:130px;width:1180px;height:880px"><div class="term-bar"><i style="background:#ff5f57"></i><i style="background:#febc2e"></i><i style="background:#28c840"></i><span>Run 1: the server console (real log)</span></div><div class="term-body con" id="con" style="font-size:22px"></div></div>
    <div style="position:absolute;left:1330px;top:300px;width:500px;text-align:center"><div class="sub">Not responding for</div><div id="sw" class="huge" style="font-size:200px;font-variant-numeric:tabular-nums">0s</div><div class="sub" id="lim">Watchdog limit: 60 s</div></div>${DASH_CSS}`, { tag: 'Run 1 · simulated players' }),
  (t) => {
    const dur = DUR(id, d), td = lerp(318, 386, clamp(t / (dur - 1.2)));
    $('#con').innerHTML = conHtml(RUN1, td, 32, (l) => /not responded for|stopped responding|Stopping server|Saving players|lost connection: Disconnected/.test(l.s));
    const lastWarn = RUN1.lines.filter((l) => l.t <= td && /not responded for (\d+)/.test(l.s)).pop();
    const dead = RUN1.lines.some((l) => l.t <= td && /stopped responding/.test(l.s));
    const sec = dead ? 60 : lastWarn ? Number(/not responded for (\d+)/.exec(lastWarn.s)[1]) : 0;
    $('#sw').textContent = `${sec}s`; $('#sw').style.color = dead ? 'var(--red)' : sec ? 'var(--warn)' : '';
    $('#lim').innerHTML = dead ? '<b class="red" style="font-size:44px">Shut down</b>' : 'Watchdog limit: 60 s';
  });
}
crashTerm('st-cold', 12);

def('st-chapters', 12, 6, () => frame(`<div style="position:absolute;left:300px;right:300px;top:150px"><div class="eyebrow" id="e">In this video</div>
  <div style="display:grid;grid-template-columns:1fr 1fr;gap:22px 60px;margin-top:30px">${['A timed demo', 'The test machine', 'How the bots work', 'The full test, stage by stage', 'The crash', 'What I changed', 'What a real plan holds', 'What it all means'].map((x, i) => `<div class="cp" style="display:flex;gap:22px;align-items:center;font:700 44px var(--sans)"><span style="color:var(--accent2);font-family:var(--mono);width:64px">${String(i + 1).padStart(2, '0')}</span>${x}</div>`).join('')}</div></div>`),
  (t) => { show($('#e'), k(t, 0)); showEach(t, '.cp', .5, .4, 20); });

// ---------------------------------------------------------------- intro
def('st-homepc', 13, 5, () => frame(`${topH('The problem', 'Tree Host runs on <span class="green">my home PC</span>, for now')}
  <div style="position:absolute;left:260px;right:260px;top:430px;display:grid;grid-template-columns:1fr 120px 1fr;align-items:center">
    <div class="card hp" style="text-align:center"><div style="font-size:90px">🖥️</div><div class="h2" style="font-size:44px">Home PC</div><div class="sub" style="font-size:28px">Tester site · demos · this test</div></div>
    <div class="hp" style="text-align:center;font:900 70px var(--sans);color:var(--muted)">→</div>
    <div class="card hp" style="text-align:center;border-color:rgba(245,181,10,.5)"><div style="font-size:90px">🗄️</div><div class="h2" style="font-size:44px">Dedicated server</div><div class="sub" style="font-size:28px">Needed to launch · needs funding</div></div></div>`, { tag: 'Intro' }),
  (t) => { head(t); popEach(t, '.hp', 1, .7); });
def('st-simulated', 13, 5, () => frame(`<div class="center"><div id="b" style="font:900 40px var(--sans);letter-spacing:4px;padding:18px 34px;border-radius:18px;background:var(--warn);color:#2a1d00">SIMULATED PLAYERS · PRE-LAUNCH TEST</div>
  ${cards('sm', [`<div class="h2" style="font-size:40px">Bots, <span class="red">not</span> real people</div>`, `<div class="h2" style="font-size:40px">A dev test, <span class="red">not</span> a promise</div>`, `<div class="h2" style="font-size:40px">Every number <span class="green">recorded</span></div>`])}</div>`, { tag: 'To be clear' }),
  (t) => { pop($('#b'), k(t, 0, .5)); popEach(t, '.sm', 1.2, .8); });
def('st-reddit', 18, 8, () => frame(`<div style="position:absolute;left:220px;top:150px;width:1480px">
  <div class="card" id="rc" style="padding:34px 40px"><div style="display:flex;gap:16px;align-items:center;color:var(--muted);font:700 26px var(--sans)"><span style="width:44px;height:44px;border-radius:50%;background:#ff4500;display:inline-block"></span>From a Reddit thread about Tree Host</div>
  <div style="margin-top:26px;display:grid;gap:20px">${['A timed demo: create a server → a player joins → a restart', 'Tick rate, CPU, memory and disconnects, next to the server specs', 'How long each test ran: a short peak, or sustained?', 'Clearly labelled as simulated, and ask what you need to see'].map((x) => `<div class="rd" style="display:flex;gap:20px;align-items:center;font:700 38px var(--sans)"><span class="bx" style="width:46px;height:46px;flex:none;border-radius:12px;border:3px solid var(--accent2);display:grid;place-items:center;font:900 32px var(--sans);color:var(--accent2)"></span>${x}</div>`).join('')}</div></div></div>`, { tag: 'Your suggestions' }),
  (t) => { pop($('#rc'), k(t, 0, .5)); showEach(t, '.rd', .8, .6, 16); document.querySelectorAll('.bx').forEach((b, i) => (b.textContent = t > 3.8 + i * .8 ? '✓' : '')); });

// ---------------------------------------------------------------- timed demo: what it costs
def('st-cost', 15, 6, () => frame(`${topH('What it costs to run', 'The real numbers')}
  <div style="position:absolute;left:220px;right:220px;top:400px;display:grid;grid-template-columns:1fr 1fr;gap:50px">
    <div class="card co" style="text-align:center"><div class="sub">Sapling plan</div><div class="big green" style="font-size:150px">$5</div><div class="sub">a month · 1 core · 2 GB</div></div>
    <div class="card co" style="text-align:center;border-color:rgba(245,181,10,.5)"><div class="sub">The launch server</div><div class="big" style="font-size:150px;color:var(--warn)">$77</div><div class="sub">a month · Ryzen 7 9700X · 8 cores · 64 GB</div></div></div>
  <div class="sub" id="s" style="position:absolute;left:0;right:0;bottom:110px;text-align:center">The launch fund is for that machine.</div>`, { tag: 'Timed demo' }),
  (t) => { head(t); popEach(t, '.co', 1, 1.6, .5); show($('#s'), k(t, 4.5)); });

// ---------------------------------------------------------------- setup
def('st-cpucmp', 14, 5, () => frame(`${topH('Per-core speed matters', 'Old desktop vs. launch server')}
  <div style="position:absolute;left:260px;right:260px;top:420px;display:grid;grid-template-columns:1fr 1fr;gap:50px">
    <div class="card cc"><div class="h2">Intel i7-6700</div><div class="sub" style="margin-top:14px">Desktop · 2015 · 4 cores</div><div class="sub" style="margin-top:6px">This test</div></div>
    <div class="card cc" style="border-color:rgba(70,195,123,.6)"><div class="h2 green">Ryzen 7 9700X</div><div class="sub" style="margin-top:14px">2024 · 8 cores · much faster per core</div><div class="sub" style="margin-top:6px">The launch server</div></div></div>
  <div class="note" style="font-style:normal">Keep this in mind for every number in this video.</div>`, { tag: 'The setup' }),
  (t) => { head(t); popEach(t, '.cc', 1, 1.4, .5); });
def('st-metrics', 18, 8, () => frame(`${topH('What gets measured', 'Every five seconds')}
  ${cards('mx', ['<b style="font-size:40px">TPS</b><div class="sub" style="font-size:26px">ticks per second</div>', '<b style="font-size:40px">ms per tick</b><div class="sub" style="font-size:26px">out of 50</div>', '<b style="font-size:40px">Server CPU</b><div class="sub" style="font-size:26px">in cores</div>', '<b style="font-size:40px">Whole PC CPU</b><div class="sub" style="font-size:26px">everything on it</div>', '<b style="font-size:40px">Memory</b><div class="sub" style="font-size:26px">server RAM</div>', '<b style="font-size:40px">Joins</b><div class="sub" style="font-size:26px">in, failed, dropped</div>', '<b style="font-size:40px">The clock</b><div class="sub" style="font-size:26px">how long it lasted</div>'], 1500, true)}`, { tag: 'The setup' }),
  (t) => { head(t); popEach(t, '.mx', 1, .7); });
def('st-safety', 14, 6, () => frame(`${topH('Safety rules', 'Only my own server. Stop by itself.')}
  ${cards('sf', [`${tick} <b style="font-size:36px">TPS under 10 for 20 seconds</b>`, `${tick} <b style="font-size:36px">Half the new bots fail to join</b>`, `${tick} <b style="font-size:36px">The PC runs low on memory</b>`], 1600, true)}
  <div class="sub" id="s" style="position:absolute;left:0;right:0;bottom:120px;text-align:center">Any one of these ends the test.</div>`, { tag: 'The setup' }),
  (t) => { head(t); popEach(t, '.sf', 1, .8); show($('#s'), k(t, 3.6)); });
def('st-settings', 16, 6, () => frame(`${topH('Three settings changed', 'Nothing else touched')}
  <div style="position:absolute;left:300px;right:300px;top:390px;display:grid;gap:22px">${[['online-mode=false', 'Bots have no Minecraft accounts'], ['connection-throttle: 0', 'Every bot connects from the same address'], ['network-compression-threshold=-1', 'Bots don\'t spend the CPU unzipping']].map(([a, b]) => `<div class="card st" style="display:flex;justify-content:space-between;align-items:center;padding:26px 36px"><code style="font:700 34px var(--mono);color:var(--accent2)">${a}</code><span class="sub" style="font-size:28px">${b}</span></div>`).join('')}</div>`, { tag: 'The setup' }),
  (t) => { head(t); showEach(t, '.st', 1, 1.2); });

// ---------------------------------------------------------------- bots
def('st-botlibs', 16, 6, () => frame(`${topH('Why write my own bots?', 'Light enough for hundreds')}
  <div style="position:absolute;left:220px;right:220px;top:400px;display:grid;grid-template-columns:1fr 1fr;gap:50px">
    <div class="card bl" style="border-color:rgba(255,122,107,.45)"><div class="h2">Popular bot libraries</div><div class="sub" style="margin-top:14px">Simulate the world, physics and inventory for every bot</div><div class="red" style="font:800 34px var(--sans);margin-top:16px">A few hundred = PC maxed out</div></div>
    <div class="card bl" style="border-color:rgba(70,195,123,.6)"><div class="h2 green">My minimal client</div><div class="sub" style="margin-top:14px">Just the real 1.21.4 protocol: join, stay, answer</div><div class="green" style="font:800 34px var(--sans);margin-top:16px">The server does all the real work</div></div></div>`, { tag: 'How the bots work' }),
  (t) => { head(t); popEach(t, '.bl', 1, 1.4, .5); });

// ---------------------------------------------------------------- run: duration
def('st-duration', 18, 7, () => {
  const st = window.RUN2.stages.filter((s) => s.stage);
  return frame(`${topH('Test duration', 'Peak or sustained?')}
  <div style="position:absolute;left:180px;right:180px;top:440px"><div style="display:flex;gap:10px;height:120px">${['Baseline', ...st.map((s) => fmt(s.stage))].map((x, i) => `<div class="du" style="flex:${i ? 3 : 1};border-radius:14px;background:rgba(70,195,123,${.15 + i * .12});border:2px solid rgba(123,234,166,.5);display:grid;place-items:center;font:800 34px var(--sans)">${x}</div>`).join('')}</div>
  <div style="display:flex;justify-content:space-between;color:var(--muted);font:600 26px var(--mono);margin-top:14px"><span>0:00</span><span>each stage: ramp up, then hold 1:00</span><span>${Math.floor(st.at(-1).at / 60)}:${String(Math.round(st.at(-1).at) % 60).padStart(2, '0')}</span></div></div>
  <div class="sub" id="s" style="position:absolute;left:0;right:0;bottom:120px;text-align:center">Recorded every 5 seconds. Long enough to see a stage settle. <span class="green">Not hours, yet.</span></div>`, { tag: 'Run 2' });
}, (t) => { head(t); document.querySelectorAll('.du').forEach((el, i) => { const p = k(t, 1 + i * .5, .5); el.style.opacity = p; el.style.transform = `scaleX(${.6 + .4 * p})`; }); show($('#s'), k(t, 4.5)); });

// ---------------------------------------------------------------- crash: why the TPS rule didn't fire (illustration)
def('st-rule', 16, 'all', () => frame(`${topH('Why run 1 never stopped', 'A slow number')}
  <svg id="g" width="1500" height="420" style="position:absolute;left:210px;top:400px"></svg>
  <div style="position:absolute;left:210px;top:850px;display:flex;gap:40px;font:700 28px var(--sans)"><span><i style="display:inline-block;width:30px;height:5px;background:#f5c542;vertical-align:middle;margin-right:10px"></i>1-minute average (what run 1 read)</span><span><i style="display:inline-block;width:30px;height:5px;background:#7beaa6;vertical-align:middle;margin-right:10px"></i>Last 5 seconds (what it reads now)</span></div>
  <div class="note" style="font-style:normal">Illustration of the idea, not recorded data</div>`, { tag: 'The crash' }),
  (t) => {
    head(t);
    const dur = DUR('st-rule', 16), p = clamp((t - 1) / (dur * .7));
    const W = 1500, H = 420, Y = (v) => H - 10 - (v / 20) * (H - 20);
    const fast = (x) => (x < .35 ? 20 : x < .5 ? 20 - (x - .35) / .15 * 16 : 4);
    let slowV = 20; const sp = [], fp = [];
    for (let i = 0; i <= 200 * p; i++) { const x = i / 200; slowV += (fast(x) - slowV) * .02; sp.push(`${x * W},${Y(Math.max(slowV, 12.2))}`); fp.push(`${x * W},${Y(fast(x))}`); }
    $('#g').innerHTML = `<line x1="0" x2="${W}" y1="${Y(10)}" y2="${Y(10)}" stroke="rgba(255,122,107,.6)" stroke-dasharray="10 10" stroke-width="3"/><text x="${W - 10}" y="${Y(10) - 12}" text-anchor="end" fill="#ff7a6b" font-size="24" font-weight="700">stop below 10</text>
      <polyline fill="none" stroke="#f5c542" stroke-width="5" points="${sp.join(' ')}"/><polyline fill="none" stroke="#7beaa6" stroke-width="5" points="${fp.join(' ')}"/>`;
  });
def('st-friday', 12, 4, () => frame(`<div class="center"><div class="h1" id="h" style="max-width:1500px">Break it on purpose <span class="green">before launch</span></div><div class="sub" id="s" style="margin-top:40px">…not on a busy Friday night.</div></div>`, { tag: 'The crash' }),
  (t) => { show($('#h'), k(t, .2)); show($('#s'), k(t, 1.4)); });

// ---------------------------------------------------------------- view distance
def('st-viewdist', 18, 7, () => {
  const grid = (r, cls) => `<div style="display:grid;grid-template-columns:repeat(21,22px);gap:3px">${Array.from({ length: 441 }, (_, i) => { const x = (i % 21) - 10, y = Math.floor(i / 21) - 10, on = Math.abs(x) <= r && Math.abs(y) <= r; return `<i class="${on ? cls : ''}" style="display:block;width:22px;height:22px;border-radius:4px;background:${x === 0 && y === 0 ? '#fff' : on ? 'rgba(70,195,123,.75)' : 'rgba(255,255,255,.05)'}"></i>`; }).join('')}</div>`;
  return frame(`${topH('What I changed', 'View distance 10 → 6')}
    <div style="position:absolute;left:260px;right:260px;top:360px;display:grid;grid-template-columns:1fr 1fr;gap:80px;justify-items:center">
      <div style="text-align:center"><div id="ga">${grid(10, 'ca')}</div><div class="h2" style="margin-top:20px">${(21 * 21)} chunks</div><div class="sub">view distance 10 (default)</div></div>
      <div style="text-align:center"><div id="gb">${grid(6, 'cb')}</div><div class="h2 green" style="margin-top:20px">${13 * 13} chunks</div><div class="sub">view distance 6</div></div></div>
    <div class="note" style="font-style:normal">Chunks around each player · the white square is the player</div>`, { tag: 'What I changed' });
}, (t) => { head(t); pop($('#ga'), k(t, 1, .6)); pop($('#gb'), k(t, 2.4, .6)); });
function groupedBars(id, d, title, eyebrow, A, B, labelA, labelB, stages) {
  def(id, d, 7, () => {
    const get = (arr, s) => arr.find((x) => x.stage === s);
    return frame(`${topH(eyebrow, title)}
    <div style="position:absolute;left:300px;right:300px;top:330px;height:470px;display:flex;align-items:flex-end;gap:70px;border-bottom:3px solid rgba(232,239,233,.3)">
      <div style="position:absolute;left:0;right:0;bottom:${450}px;border-top:3px dashed rgba(232,239,233,.3)"><span style="position:absolute;right:0;top:-38px;color:var(--muted);font:700 22px var(--sans)">20 = perfect</span></div>
      ${stages.map((s) => { const a = get(A, s), b = get(B, s); return `<div style="flex:1;display:flex;gap:10px;align-items:flex-end;height:100%">${[[a, '#93a398'], [b, '#7beaa6']].map(([v, c]) => `<div style="flex:1;display:flex;flex-direction:column;align-items:center;justify-content:flex-end;height:100%"><div class="gv" style="font:900 40px var(--sans);margin-bottom:8px">${v.tps.toFixed(1)}</div><div class="gb" data-h="${(v.tps / 20) * 450}" style="width:100%;height:0;background:${c};border-radius:6px 6px 0 0;box-shadow:0 0 0 2px var(--bg)"></div></div>`).join('')}</div>`; }).join('')}
    </div>
    <div style="position:absolute;left:300px;right:300px;top:820px;display:flex;gap:70px">${stages.map((s) => `<div style="flex:1;text-align:center;font:800 34px var(--sans)">${fmt(s)} players<div style="font:600 22px var(--mono);color:var(--muted)">${get(A, s).mspt.toFixed(0)} → ${get(B, s).mspt.toFixed(0)} ms/tick</div></div>`).join('')}</div>
    <div style="position:absolute;left:0;right:0;top:960px;display:flex;justify-content:center;gap:40px;font:700 26px var(--sans)"><span><i style="display:inline-block;width:22px;height:22px;border-radius:5px;background:#93a398;vertical-align:middle;margin-right:10px"></i>${labelA}</span><span><i style="display:inline-block;width:22px;height:22px;border-radius:5px;background:#7beaa6;vertical-align:middle;margin-right:10px"></i>${labelB}</span></div>`, { tag: 'Average TPS · simulated players' });
  }, (t) => { head(t); document.querySelectorAll('.gb').forEach((el, i) => (el.style.height = `${Number(el.dataset.h) * k(t, .8 + i * .3, .6)}px`)); showEach(t, '.gv', 1.1, .3, 10); });
}
groupedBars('st-vdcmp', 24, 'Did it help?', 'View distance 10 vs 6', EXTRA.view10, EXTRA.view6, 'View distance 10', 'View distance 6', [250, 400, 500]);
def('st-tradeoff', 13, 5, () => frame(`${topH('The lesson', 'Settings buy headroom')}
  ${cards('to', ['<div class="h2 green" style="font-size:40px">✓ Less work per tick</div><div class="sub" style="font-size:28px">roughly 15–20% under heavy load</div>', '<div class="h2 red" style="font-size:40px">✗ Not a new limit</div><div class="sub" style="font-size:28px">still lags past 250</div>', '<div class="h2" style="font-size:40px;color:var(--warn)">↔ Players see less</div><div class="sub" style="font-size:28px">a trade-off, not free</div>'], 1500, true)}`, { tag: 'What I changed' }),
  (t) => { head(t); popEach(t, '.to', 1, 1); });

// ---------------------------------------------------------------- plans
def('st-containers', 16, 6, () => frame(`${topH('A real Tree Host plan', 'Every server in its own box')}
  <div style="position:absolute;left:0;right:0;top:420px;display:flex;justify-content:center;gap:40px">${[['Sapling', '1 core', '2 GB', '$5'], ['Oak', '2 cores', '4 GB', '$9'], ['Redwood', '3 cores', '8 GB', '$16']].map(([n, c, m, p]) => `<div class="card pl" style="width:400px;text-align:center;border-color:rgba(70,195,123,.5)"><div class="h2">${n}</div><div class="sub" style="margin-top:12px">${c} · ${m}</div><div class="green" style="font:900 48px var(--sans);margin-top:10px">${p}<span class="sub" style="font-size:24px">/mo</span></div></div>`).join('')}</div>
  <div class="sub" id="s" style="position:absolute;left:0;right:0;bottom:120px;text-align:center">Same server, same world, inside the exact limits a customer gets.</div>`, { tag: 'Real plans' }),
  (t) => { head(t); popEach(t, '.pl', 1, .6); show($('#s'), k(t, 3.4)); });
function planBars(id, d, name, specs, arr) {
  def(id, d, 7, () => frame(`${topH(`${name} · ${specs}`, 'Average TPS at each stage')}
    <div style="position:absolute;left:260px;right:260px;top:330px;height:470px;display:flex;align-items:flex-end;gap:40px;border-bottom:3px solid rgba(232,239,233,.3)">
      <div style="position:absolute;left:0;right:0;bottom:450px;border-top:3px dashed rgba(232,239,233,.3)"><span style="position:absolute;right:0;top:-38px;color:var(--muted);font:700 22px var(--sans)">20 = perfect</span></div>
      ${arr.map((r) => `<div style="flex:1;display:flex;flex-direction:column;align-items:center;justify-content:flex-end;height:100%"><div class="pv" style="font:900 44px var(--sans);margin-bottom:8px">${r.tps.toFixed(1)}</div><div class="pb" data-h="${(r.tps / 20) * 450}" style="width:100%;height:0;border-radius:6px 6px 0 0;background:${tpsColor(r.tps)};box-shadow:0 0 0 2px var(--bg)"></div></div>`).join('')}</div>
    <div style="position:absolute;left:260px;right:260px;top:820px;display:flex;gap:40px">${arr.map((r) => `<div style="flex:1;text-align:center;font:800 34px var(--sans)">${fmt(r.stage)}<div style="color:var(--muted);font:600 22px var(--sans)">players · low ${r.tpsMin.toFixed(1)}</div></div>`).join('')}</div>`, { tag: 'Real plans · simulated players' }),
  (t) => { head(t); document.querySelectorAll('.pb').forEach((el, i) => (el.style.height = `${Number(el.dataset.h) * k(t, .8 + i * .45, .6)}px`)); showEach(t, '.pv', 1.2, .45, 10); });
}
planBars('st-sapling', 20, 'Sapling', '1 core · 2 GB', EXTRA.sapling);
planBars('st-oak', 16, 'Oak', '2 cores · 4 GB', EXTRA.oak);
def('st-planlimits', 20, 7, () => {
  const sap = EXTRA.sapling.at(-1), oak = EXTRA.oak.at(-1);
  const bar = (label, used, limit, unit, color) => `<div class="lm" style="margin:26px 0"><div style="display:flex;justify-content:space-between;font:700 30px var(--sans)"><span>${label}</span><span style="color:var(--muted)">${used} of ${limit} ${unit}</span></div><div style="height:46px;border-radius:12px;background:rgba(255,255,255,.07);margin-top:10px;overflow:hidden"><div class="lf" data-w="${Math.min(100, (parseFloat(used) / parseFloat(limit)) * 100)}" style="height:100%;width:0;background:${color};border-radius:12px"></div></div></div>`;
  return frame(`${topH('What ran out first?', 'CPU, not memory')}
    <div style="position:absolute;left:300px;right:300px;top:350px">
      ${bar('Sapling CPU', Math.min(1, sap.cpu / 100).toFixed(2), '1', 'core', '#ff7a6b')}${bar('Sapling memory', (sap.ram / 1024).toFixed(1), '2', 'GB', '#7beaa6')}
      ${bar('Oak CPU', Math.min(2, oak.cpu / 100).toFixed(2), '2', 'cores', '#ff7a6b')}${bar('Oak memory', (oak.ram / 1024).toFixed(1), '4', 'GB', '#7beaa6')}</div>
    <div class="note" style="font-style:normal">At each plan's busiest stage (Sapling ${sap.stage}, Oak ${oak.stage} players)</div>`, { tag: 'Real plans' });
}, (t) => { head(t); showEach(t, '.lm', .8, .5, 16); document.querySelectorAll('.lf').forEach((el, i) => (el.style.width = `${Number(el.dataset.w) * k(t, 1.2 + i * .5, .8)}%`)); });
def('st-planpages', 18, 6, () => frame(`${topH('So, 100 players on Sapling?', '<span class="red">No.</span>')}
  <div style="position:absolute;left:260px;right:260px;top:400px;display:grid;grid-template-columns:1fr 1fr;gap:50px">
    <div class="card pp2" style="text-align:center"><div class="sub">Our plan page says</div><div class="h2" style="margin-top:10px">Sapling · about 1–5 players</div><div class="h2" style="margin-top:10px">Oak · about 5–20 players</div></div>
    <div class="card pp2" style="border-color:rgba(245,181,10,.5)"><div class="sub">Real players also</div><div style="font:700 34px/1.6 var(--sans);margin-top:10px">explore and load new chunks<br>build farms and redstone<br>run plugins</div></div></div>
  <div class="sub" id="s" style="position:absolute;left:0;right:0;bottom:110px;text-align:center">A bot standing still is far lighter. The plan sizes leave room for real play.</div>`, { tag: 'Real plans' }),
  (t) => { head(t); popEach(t, '.pp2', 1, 1.4, .5); show($('#s'), k(t, 4)); });
def('st-note', 13, 4, () => frame(`<div class="center"><div class="eyebrow" id="e">One honest note</div><div class="h1" id="h" style="max-width:1500px">The first Oak attempt <span class="red">froze</span></div>
  <div class="sub" id="s" style="margin-top:36px;max-width:1300px">The main thread waited on a network connection. Two more runs: it didn't happen again. On the watch list.</div></div>`, { tag: 'Real plans' }),
  (t) => { head(t); show($('#s'), k(t, 1.4)); });

// ---------------------------------------------------------------- meaning
def('st-allruns', 26, 8, () => {
  const rows = [['Run 2 · full server', '8 GB · no CPU limit · view 10', '250', '400: TPS ~13'], ['Run 3 · view distance 6', 'same server', '250', '400: TPS ~15'], ['Oak plan', '2 cores · 4 GB', '150', '250: TPS ~17'], ['Sapling plan', '1 core · 2 GB', '100', '150: TPS ~18'], ['Run 1 · first try', 'no gradual leaving', '—', 'crashed at the end']];
  return frame(`${topH('Every run, side by side', 'Simulated players, this PC')}
    <div style="position:absolute;left:180px;right:180px;top:340px"><div style="display:grid;grid-template-columns:1.3fr 1.3fr .8fr 1fr;gap:0;font:700 26px var(--sans);color:var(--muted);padding:0 24px 12px">${['Run', 'Setup', '~20 TPS up to', 'Then'].map((x) => `<span>${x}</span>`).join('')}</div>
    ${rows.map((r, i) => `<div class="ar card" style="display:grid;grid-template-columns:1.3fr 1.3fr .8fr 1fr;align-items:center;padding:20px 24px;margin-bottom:14px;border-radius:18px;${i === 4 ? 'border-color:rgba(255,122,107,.5)' : ''}"><b style="font-size:32px">${r[0]}</b><span class="sub" style="font-size:26px">${r[1]}</span><b class="${i === 4 ? 'red' : 'green'}" style="font-size:44px">${r[2]}</b><span style="font:700 28px var(--sans);color:${i === 4 ? 'var(--red)' : 'var(--warn)'}">${r[3]}</span></div>`).join('')}</div>`, { tag: 'What it means' });
}, (t) => { head(t); showEach(t, '.ar', .8, .6, 20); });
def('st-tug', 16, 6, () => frame(`${topH('Pulling both ways', 'Why there\'s no big promise')}
  <div style="position:absolute;left:260px;right:260px;top:400px;display:grid;grid-template-columns:1fr 1fr;gap:50px">
    <div class="card tg" style="border-color:rgba(70,195,123,.6)"><div class="h2 green">▲ Would hold more</div><div style="font:700 34px/1.7 var(--sans);margin-top:12px">a faster processor<br>bots on another machine</div></div>
    <div class="card tg" style="border-color:rgba(255,122,107,.5)"><div class="h2 red">▼ Would hold fewer</div><div style="font:700 34px/1.7 var(--sans);margin-top:12px">players who move and explore<br>plugins, farms, redstone</div></div></div>`, { tag: 'What it means' }),
  (t) => { head(t); popEach(t, '.tg', 1, 1.4, .5); });
def('st-tips', 24, 8, () => frame(`${topH('Running your own server?', 'What this test says')}
  <div style="position:absolute;left:300px;right:300px;top:380px;display:grid;gap:20px">${['Pick fast cores, not just lots of them', 'Pre-generate your world', 'Lower the view distance for headroom', 'Watch ms per tick, not just TPS'].map((x, i) => `<div class="card tp" style="display:flex;gap:26px;align-items:center;padding:24px 34px"><span style="font:900 44px var(--mono);color:var(--accent2)">${i + 1}</span><b style="font-size:40px">${x}</b></div>`).join('')}</div>`, { tag: 'Tips' }),
  (t) => { head(t); showEach(t, '.tp', 1, 1.6); });

// ---------------------------------------------------------------- launch
def('st-roadmap', 22, 8, () => frame(`${topH('The road to launch', 'Where Tree Host is now')}
  <div style="position:absolute;left:160px;right:160px;top:470px;display:flex;align-items:center">${['Finish development', 'Production server', 'Closed beta', 'Launch'].map((x, i) => `<div class="rm" style="flex:1;text-align:center"><div style="width:90px;height:90px;margin:0 auto;border-radius:50%;display:grid;place-items:center;font:900 40px var(--sans);background:${i === 0 ? 'var(--accent)' : 'var(--panel)'};border:3px solid ${i <= 1 ? 'var(--accent2)' : 'var(--border)'};color:${i === 0 ? '#05200f' : 'var(--text)'}">${i === 0 ? '✓' : i + 1}</div><div class="h2" style="font-size:38px;margin-top:20px">${x}</div></div>${i < 3 ? `<div class="rl" style="flex:.5;height:6px;border-radius:3px;background:${i === 0 ? 'linear-gradient(90deg,var(--accent2),var(--border))' : 'var(--border)'}"></div>` : ''}`).join('')}</div>
  <div id="you" style="position:absolute;left:0;right:0;top:720px;text-align:center">${pill('WE ARE HERE: BETWEEN STEPS 1 AND 2', 'var(--warn)')}</div>`, { tag: 'Launch' }),
  (t) => { head(t); showEach(t, '.rm', 1, .7, 20); document.querySelectorAll('.rl').forEach((el, i) => (el.style.opacity = k(t, 1.3 + i * .7))); pop($('#you'), k(t, DUR('st-roadmap', 22) * .45, .5)); });
def('st-fund', 16, 6, () => frame(`<div class="center"><div class="eyebrow" id="e">Help it launch</div><div class="h1" id="h">The launch fund</div>
  <div class="card" id="c" style="margin-top:50px;padding:34px 50px;display:flex;gap:36px;align-items:center"><span style="font:900 34px var(--sans);padding:10px 22px;border-radius:12px;background:linear-gradient(135deg,#f5c542,#e0a100);color:#2a1d00">✦ FOUNDER</span><div style="text-align:left"><div class="h2" style="font-size:44px">A badge on every Tree Host server</div><div class="sub" style="font-size:30px">Cosmetic. It just says you were here first.</div></div></div>
  <div style="font:800 56px var(--mono);margin-top:50px" id="u"><span class="green">demo</span>.treehost.online/donate</div></div>`, { tag: 'Launch' }),
  (t) => { head(t); pop($('#c'), k(t, 1, .5)); show($('#u'), k(t, 2.4)); });
def('st-partners', 18, 6, () => frame(`${topH('Work in hosting or infrastructure?', 'Let\'s talk')}
  ${cards('pt', ['<div class="h2" style="font-size:40px">Server credits</div>', '<div class="h2" style="font-size:40px">A discounted dedicated server</div>', '<div class="h2" style="font-size:40px">A partnership</div>'], 1500, true)}
  <div class="sub" id="s" style="position:absolute;left:0;right:0;bottom:120px;text-align:center">Links in the description.</div>`, { tag: 'Launch' }),
  (t) => { head(t); popEach(t, '.pt', 1, .9); show($('#s'), k(t, 3.6)); });
def('st-open', 10, 4, () => frame(`<div class="center"><div class="h1" id="h" style="max-width:1500px">Real numbers. <span class="green">Including the bad ones.</span></div></div>`, { tag: 'Launch' }),
  (t) => { show($('#h'), k(t, .3)); });

// ---------------------------------------------------------------- outro
def('st-trust', 18, 6, () => frame(`<div class="center"><div class="eyebrow" id="e">Your turn</div><div class="h1" id="h" style="max-width:1600px">What would you need to see before you'd <span class="green">trust Tree Host</span> with your server?</div>
  ${cards('tr', ['<b style="font-size:36px">A longer test?</b>', '<b style="font-size:36px">Real players?</b>', '<b style="font-size:36px">The real hardware?</b>'])}
  <div class="sub" id="s" style="margin-top:40px">Tell me in the comments. Your answers pick the next test.</div></div>`),
  (t) => { head(t); popEach(t, '.tr', 1.6, .7); show($('#s'), k(t, 4)); });
def('st-recap', 16, 7, () => frame(`${topH('Quick recap', 'What we found')}
  <div style="position:absolute;left:300px;right:300px;top:370px;display:grid;gap:18px">${[['250', 'players, perfect TPS, 10-year-old home PC'], ['150', 'players on the Oak plan'], ['100', 'players on Sapling'], ['1', 'crash, found and fixed']].map(([a, b]) => `<div class="card rc2" style="display:flex;gap:30px;align-items:center;padding:20px 34px"><b class="green" style="font:900 64px var(--sans);width:150px">${a}</b><span style="font:700 36px var(--sans)">${b}</span></div>`).join('')}</div>`, { tag: 'Recap · simulated players' }),
  (t) => { head(t); showEach(t, '.rc2', .8, .7); });
def('st-sub', 12, 5, () => frame(`<div class="center"><img src="${LOGO}" id="lg" style="width:160px;height:160px"><div class="h1" id="h" style="margin-top:30px">Thanks for watching</div>
  <div style="display:flex;gap:24px;margin-top:40px" id="b">${pill('SUBSCRIBE')}${pill('DEMO.TREEHOST.ONLINE')}${pill('LIVE ON TWITCH')}</div>
  <div class="sub" id="s" style="margin-top:40px">Next: the same test on real hardware.</div></div>`),
  (t) => { pop($('#lg'), k(t, 0, .6)); show($('#h'), k(t, .4)); show($('#b'), k(t, 1.2)); show($('#s'), k(t, 2)); });

// ---------------------------------------------------------------- chapter cards (transparent PNGs, overlaid by build.py)
window.ST_OVERLAYS = {};
[['i01', 'What Tree Host is'], ['t01', 'Timed demo'], ['s01', 'The test machine'], ['b01', 'The simulated players'], ['r01', 'The test, stage by stage'], ['c01', 'The crash'],
 ['v01', 'What I changed'], ['p01', 'Real plans'], ['m01', 'What it means'], ['l01', 'The road to launch'], ['e01', 'Your turn']].forEach(([id, title], i) => {
  window.ST_OVERLAYS[`chapter-${id}`] = `<div class="lower" style="bottom:170px"><img src="${LOGO}"><div><span style="font:800 26px var(--sans);letter-spacing:4px">CHAPTER ${i + 1}</span><b>${title}</b></div></div>`;
});
