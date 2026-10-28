// The stress test video's graphics. Every number is read from data.js (the real test runs), not typed in.
// Scene length: window.DURS[id] (set by render.js from the narration), else the default given here.
const DUR = (id, d) => (window.DURS && window.DURS[id]) || d;
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
const fmt = (n) => Math.round(n).toLocaleString('en-US');
const def = (id, d, anim, html, render, setup) => (SCENES[id] = { get dur() { return DUR(id, d); }, get anim() { return anim === 'all' ? DUR(id, d) : anim; }, html, render, setup });
const lerp = (a, b, p) => a + (b - a) * p;

// ---------------------------------------------------------------- shared data helpers
function prep(run) {
  if (run._p) return run._p;
  const end = Math.max(...run.samples.map((s) => s.t));
  const perSec = run.counts; // players online each second, counted from the full server log by export_data.js
  const sampleAt = (t) => { let s = null; for (const x of run.samples) if (x.t <= t) s = x; return s || run.samples[0]; };
  return (run._p = { countAt: (t) => perSec[Math.max(0, Math.min(perSec.length - 1, Math.floor(t)))], sampleAt, end, perSec });
}
// Average over a stage's hold (all clients connected), from the samples
function stageStats(run, stage) {
  const sm = run.samples.filter((x) => x.stage === stage && x.n >= stage * 0.99 && x.mspt != null);
  const avg = (f) => { const v = sm.map(f).filter((v) => v != null && !isNaN(v)); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
  const min = (f) => Math.min(...sm.map(f).filter((v) => v != null));
  return { tps: avg((x) => x.tps), tpsMin: min((x) => x.tps), mspt: avg((x) => x.mspt), pc: Math.max(...sm.map((x) => x.pc || 0)) };
}
const tpsColor = (v) => (v == null ? 'var(--muted)' : v >= 19 ? 'var(--accent2)' : v >= 15 ? 'var(--warn)' : 'var(--red)');

// ---------------------------------------------------------------- the replay dashboard
const DASH_CSS = `<style>
  .mg { display: grid; grid-template-columns: repeat(2, 1fr); gap: 14px; margin-top: 18px; }
  .mt { background: var(--panel); border: 2px solid var(--border); border-radius: 20px; padding: 18px 24px; }
  .mt b { display: block; font: 900 50px var(--sans); font-variant-numeric: tabular-nums; letter-spacing: -1px; }
  .mt span { color: var(--muted); font: 700 20px var(--sans); text-transform: uppercase; letter-spacing: 1.5px; }
  .chart { margin-top: 14px; }
  .chart .lb { color: var(--muted); font: 700 20px var(--sans); text-transform: uppercase; letter-spacing: 1.5px; margin-bottom: 6px; display: flex; justify-content: space-between; }
  .con div { font: 19px/1.5 var(--mono); }
  .con .w { color: #f5c542; } .con .e { color: #ff7a6b; } .con .j { color: #9fd9b4; }
  .pill { display: inline-block; padding: 8px 18px; border-radius: 999px; background: rgba(70,195,123,.18); color: var(--accent2); font: 800 24px var(--sans); letter-spacing: 2px; }
</style>`;
function conHtml(run, t, n = 30, filter) {
  const ls = run.lines.filter((l) => l.t <= t && (!filter || filter(l)));
  return ls.slice(-n).map((l) => `<div class="${l.lvl === 'WARN' ? 'w' : l.lvl === 'ERROR' ? 'e' : /joined|left/.test(l.s) ? 'j' : ''}">${esc(l.s)}</div>`).join('');
}
function lineChart(points, x0, x1, y1, w, h, color) {
  if (points.length < 2) return '';
  const X = (x) => ((x - x0) / (x1 - x0)) * w, Y = (y) => h - 4 - (Math.min(y, y1) / y1) * (h - 8);
  return `<polyline fill="none" stroke="${color}" stroke-width="4" stroke-linejoin="round" points="${points.map(([x, y]) => `${X(x).toFixed(1)},${Y(y).toFixed(1)}`).join(' ')}"/>`;
}
function dash(id, defDur, run, a, b, { stage, title, run1 = false } = {}) {
  def(id, defDur, 'all', () => {
    const speed = Math.max(1, Math.round((b - a) / DUR(id, defDur)));
    return frame(`${DASH_CSS}
      <div class="term" style="left:64px;top:132px;width:930px;height:890px"><div class="term-bar"><i style="background:#ff5f57"></i><i style="background:#febc2e"></i><i style="background:#28c840"></i><span>Paper 1.21.4 server console (real log)</span></div>
        <div class="term-body con" id="con"></div></div>
      <div style="position:absolute;left:1030px;top:132px;width:826px">
        <span class="pill" id="stg"></span>
        <div style="display:flex;align-items:baseline;gap:18px;margin-top:14px"><b id="cnt" style="font:900 124px var(--sans);letter-spacing:-5px;line-height:1;color:var(--accent2);font-variant-numeric:tabular-nums">0</b><span class="sub" id="of"></span></div>
        <div class="mg">
          <div class="mt"><b id="m1">–</b><span id="l1">TPS (20 = perfect)</span></div>
          <div class="mt"><b id="m2">–</b><span id="l2">ms per tick (limit 50)</span></div>
          <div class="mt"><b id="m3">–</b><span id="l3">server CPU (cores)</span></div>
          <div class="mt"><b id="m4">–</b><span>whole PC CPU</span></div>
        </div>
        <div class="chart"><div class="lb"><span>Players online</span><span id="ymax"></span></div><svg id="c1" width="826" height="96"></svg></div>
        <div class="chart"><div class="lb"><span>${run1 ? 'Server RAM (GB)' : 'TPS'}</span><span>${run1 ? '' : '20 = perfect'}</span></div><svg id="c2" width="826" height="96"></svg></div>
        <div style="margin-top:14px;padding:10px 16px;border-radius:14px;background:rgba(70,195,123,.08);border:1px solid rgba(123,234,166,.25);font:600 19px var(--sans);color:var(--muted);line-height:1.5">
          <b style="color:var(--text)">i7-6700 (2015)</b> · 4 cores · 32 GB &nbsp;|&nbsp; <b style="color:var(--text)">Paper 1.21.4</b> · 8 GB · view 10<br>
          Test time <b id="clk" style="color:var(--accent2);font-family:var(--mono)">0:00</b> · each stage held 1 minute · simulated players</div>
      </div>`, { tag: 'Replay of recorded data', note: `${speed}× speed · numbers sampled every 5 seconds` });
  }, (t) => {
    const P = prep(run), dur = DUR(id, defDur);
    const td = lerp(a, b, clamp(t / Math.max(1, dur - .6)));
    const n = P.countAt(td), s = P.sampleAt(td);
    $('#stg').textContent = title || (s.stage ? `STAGE: ${fmt(s.stage)} PLAYERS` : 'BASELINE: NOBODY ONLINE');
    $('#cnt').textContent = fmt(n);
    $('#clk').textContent = `${Math.floor(td / 60)}:${String(Math.floor(td) % 60).padStart(2, '0')}`;
    $('#of').textContent = s.stage ? `of ${fmt(stage || s.stage)} connected` : 'connected';
    $('#con').innerHTML = conHtml(run, td, 30, run1 ? (l) => !/DO NOT REPORT|------|thread dump|Current Thread/.test(l.s) : null);
    if (run1) {
      const behind = run.lines.filter((l) => l.t <= td && /Running (\d+)ms/.test(l.s)).pop();
      const ms = behind ? Number(/Running (\d+)ms/.exec(behind.s)[1]) : null;
      $('#m1').textContent = ms ? `${(ms / 1000).toFixed(1)} s` : '–'; $('#m1').style.color = ms ? 'var(--red)' : '';
      $('#l1').textContent = 'server running behind';
      $('#m2').textContent = s.ram ? `${(s.ram / 1024).toFixed(1)} GB` : '–'; $('#l2').textContent = 'server RAM';
    } else {
      $('#m1').textContent = s.tps == null ? '–' : s.tps.toFixed(1); $('#m1').style.color = tpsColor(s.tps);
      $('#m2').textContent = s.mspt == null ? '–' : s.mspt.toFixed(1); $('#m2').style.color = s.mspt > 50 ? 'var(--red)' : '';
    }
    $('#m3').textContent = s.cpu == null ? '–' : (s.cpu / 100).toFixed(1);
    $('#m4').textContent = s.pc == null ? '–' : `${Math.round(s.pc)}%`; $('#m4').style.color = s.pc >= 95 ? 'var(--red)' : s.pc >= 85 ? 'var(--warn)' : '';
    const ymax = Math.max(100, ...P.perSec) * 1.08;
    $('#ymax').textContent = `up to ${fmt(Math.max(...P.perSec))}`;
    const pts = P.perSec.map((v, i) => [i, v]).filter(([x]) => x <= td);
    $('#c1').innerHTML = lineChart(pts, 0, P.end, ymax, 826, 96, '#7beaa6');
    const sm = run.samples.filter((x) => x.t <= td);
    $('#c2').innerHTML = run1 ? lineChart(sm.filter((x) => x.ram).map((x) => [x.t, x.ram / 1024]), 0, P.end, 8, 826, 96, '#5ee7ff')
      : `<line x1="0" x2="826" y1="4" y2="4" stroke="rgba(232,239,233,.25)" stroke-dasharray="8 8" stroke-width="2"/>` + lineChart(sm.filter((x) => x.tps != null).map((x) => [x.t, x.tps]), 0, P.end, 20, 826, 96, '#f5c542');
  });
}

// ---------------------------------------------------------------- intro
def('st-title', 9, 6, () => frame(`<div class="center"><div class="eyebrow" id="e">Stress test</div>
  <div id="n" class="huge" style="font-variant-numeric:tabular-nums">0</div><div class="h1" id="h" style="margin-top:10px">players. <span class="green">On one server?</span></div>
  <div class="sub" id="s" style="margin-top:34px">Simulated players vs. my home PC</div></div>`),
  (t) => { show($('#e'), k(t, 0)); $('#n').textContent = fmt(10000 * easeOut(clamp((t - .3) / 2.6))); show($('#h'), k(t, 2.2)); show($('#s'), k(t, 3.4)); });
def('st-hook', 8, 4, () => frame(`<div class="center"><div style="position:relative;display:inline-block"><div class="huge" id="n">10,000</div>
  <div id="x" style="position:absolute;left:-30px;right:-30px;top:50%;height:22px;background:var(--red);border-radius:12px;transform-origin:left;transform:scaleX(0)"></div></div>
  <div class="h1" id="h" style="margin-top:50px">Not even close. <span class="red">And it crashed.</span></div></div>`, { tag: 'Spoiler' }),
  (t) => { show($('#n'), k(t, 0)); $('#x').style.transform = `scaleX(${k(t, .8, .5)}) rotate(-4deg)`; show($('#h'), k(t, 1.6)); });
def('st-ai', 10, 10, () => frame(`<div class="center"><div class="eyebrow" id="e">Quick note</div><div class="h1" id="h" style="font-size:96px">The narration is an <span class="green">AI voice</span></div>
  <svg width="1100" height="180" viewBox="0 0 1100 180" style="margin-top:40px">${Array.from({ length: 60 }, (_, i) => `<rect class="wb" x="${i * 18 + 4}" y="90" width="10" height="2" rx="5" fill="#46c37b"/>`).join('')}</svg>
  <div class="h2" id="s" style="margin-top:30px">Every number comes from the <span class="green">real test runs</span>.</div></div>`),
  (t) => { show($('#e'), k(t, 0)); show($('#h'), k(t, .2)); show($('#s'), k(t, 1.5));
    document.querySelectorAll('.wb').forEach((r, i) => { const h = 8 + Math.abs(Math.sin(t * 6 + i * .55) * Math.sin(t * 2.3 + i * .21)) * 140 * k(t, .6, .6); r.setAttribute('height', h.toFixed(1)); r.setAttribute('y', (90 - h / 2).toFixed(1)); }); });
def('st-why', 11, 5, () => frame(`<div class="center"><img src="${LOGO}" id="lg" style="width:150px;height:150px"><div class="h1" id="h" style="margin-top:30px">Find the breaking point<br><span class="green">before launch</span></div>
  <div style="display:flex;gap:30px;margin-top:60px">${['Not launched yet', 'Testing everything', 'Breaking it on purpose'].map((x) => `<span class="card wy" style="padding:20px 34px;font:700 34px var(--sans)">${x}</span>`).join('')}</div></div>`),
  (t) => { pop($('#lg'), k(t, 0, .6)); show($('#h'), k(t, .4)); document.querySelectorAll('.wy').forEach((el, i) => pop(el, k(t, 1.4 + i * .5, .45))); });

// ---------------------------------------------------------------- the setup
const specRow = (ico, big, small, cls) => `<div class="tile ${cls}" style="width:100%"><div class="ico">${ICON[ico]}</div><div><b>${big}</b><span>${small}</span></div></div>`;
def('st-pc', 14, 6, () => frame(`<div style="position:absolute;left:260px;right:260px;top:150px"><div class="eyebrow" id="e">The test machine</div><div class="h1" id="h">My home PC</div>
  <div style="display:grid;grid-template-columns:1fr 1fr;gap:28px;margin-top:50px">
    ${specRow('cpu', 'Intel i7-6700', 'Released 2015', 'sp')}${specRow('scale', '4 cores', 'Shared by everything on the PC', 'sp')}
    ${specRow('ram', '32 GB memory', 'DDR4', 'sp')}${specRow('server', 'Also runs the tester site', 'Right now, for Tree Host testers', 'sp')}</div></div>`, { tag: 'The setup' }),
  (t) => { show($('#e'), k(t, 0)); show($('#h'), k(t, .2)); document.querySelectorAll('.sp').forEach((el, i) => pop(el, k(t, 1 + i * .9, .5))); });
def('st-paper', 11, 5, () => frame(`<div style="position:absolute;left:260px;right:260px;top:150px"><div class="eyebrow" id="e">The server</div><div class="h1" id="h">Paper 1.21.4, <span class="green">no special tuning</span></div>
  <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:28px;margin-top:60px">
    ${[['8 GB', 'memory'], ['10 chunks', 'view distance (default)'], ['10 chunks', 'simulation distance (default)']].map(([a, b]) => `<div class="card pp" style="text-align:center"><div class="big green" style="font-size:96px">${a}</div><div class="sub" style="margin-top:14px;font-size:30px">${b}</div></div>`).join('')}</div></div>`, { tag: 'The setup' }),
  (t) => { show($('#e'), k(t, 0)); show($('#h'), k(t, .2)); document.querySelectorAll('.pp').forEach((el, i) => pop(el, k(t, 1 + i * .7, .5))); });

// ---------------------------------------------------------------- the bots
const HEAD = (c = '#7beaa6') => `<svg width="150" height="150" viewBox="0 0 8 8" shape-rendering="crispEdges"><rect width="8" height="8" fill="${c}"/><rect x="1" y="3" width="2" height="1" fill="#0b110d"/><rect x="5" y="3" width="2" height="1" fill="#0b110d"/><rect x="3" y="5" width="2" height="1" fill="#0b110d"/><rect y="0" width="8" height="2" fill="rgba(0,0,0,.25)"/></svg>`;
const MSGS = [['→', 'Handshake: "I\'m a 1.21.4 client"'], ['→', 'Log in as Bot00042'], ['←', 'Login OK, here are the settings'], ['←', 'The world around spawn (chunks)'], ['→', 'Chunks received'], ['←', 'Keep-alive: still there?'], ['→', 'Still here!'], ['←', 'Ping'], ['→', 'Pong']];
def('st-bot', 22, 'all', () => frame(`<div style="position:absolute;left:0;right:0;top:120px;text-align:center"><div class="eyebrow" id="e">A simulated player</div><div class="h2" id="h">Joins exactly like a real Minecraft client</div></div>
  <div style="position:absolute;left:150px;top:380px;text-align:center" id="bot">${HEAD()}<div class="h2" style="font-size:38px;margin-top:12px">Bot</div></div>
  <div style="position:absolute;right:150px;top:380px;text-align:center" id="srv"><div style="width:150px;height:150px;border-radius:24px;background:var(--panel);border:2px solid var(--border);display:grid;place-items:center"><svg width="90" height="90" viewBox="0 0 24 24" style="stroke:#7beaa6;fill:none;stroke-width:1.6">${ICON.server.replace(/<\/?svg[^>]*>/g, '')}</svg></div><div class="h2" style="font-size:38px;margin-top:12px">Server</div></div>
  <div style="position:absolute;left:420px;right:420px;top:300px;height:700px;overflow:hidden" id="msgs"></div>`, { tag: 'How the test works' }),
  (t) => {
    show($('#e'), k(t, 0)); show($('#h'), k(t, .2)); pop($('#bot'), k(t, .4, .5)); pop($('#srv'), k(t, .6, .5));
    const dur = DUR('st-bot', 22), step = Math.max(1.1, (dur - 2) / (MSGS.length + 3));
    const shown = [];
    for (let i = 0; ; i++) {
      const at = 1.2 + i * step; if (at > t) break;
      const m = i < MSGS.length ? MSGS[i] : MSGS[5 + ((i - MSGS.length) % 4)];
      shown.push({ m, p: k(t, at, .45) });
    }
    $('#msgs').innerHTML = shown.slice(-8).map(({ m: [dir, txt], p }) => `<div style="display:flex;justify-content:${dir === '→' ? 'flex-start' : 'flex-end'};margin:14px 0;opacity:${p};transform:translateX(${(1 - p) * (dir === '→' ? -60 : 60)}px)">
      <div class="card" style="padding:16px 26px;border-radius:18px;font:600 30px var(--sans);${dir === '←' ? 'border-color:rgba(70,195,123,.5)' : ''}">${dir === '→' ? '' : '← '}${esc(txt)}${dir === '→' ? ' →' : ''}</div></div>`).join('');
  });
def('st-dont', 14, 6, () => frame(`<div style="position:absolute;left:0;right:0;top:140px;text-align:center"><div class="eyebrow" id="e">Be fair about it</div><div class="h1" id="h">What the bots do, and don't</div></div>
  <div style="position:absolute;left:250px;right:250px;top:390px;display:grid;grid-template-columns:1fr 1fr;gap:40px">
    <div class="card"><div class="h2 green">✓ They do</div>${['Join and log in', 'Stay connected', 'Receive the world', 'Answer every check'].map((x) => `<div class="dl sub" style="margin-top:18px;color:var(--text)">${x}</div>`).join('')}</div>
    <div class="card" style="border-color:rgba(255,122,107,.45)"><div class="h2 red">✗ They don't</div>${['Move or explore', 'Chat', 'Break or place blocks', 'Render anything'].map((x) => `<div class="dr sub" style="margin-top:18px">${x}</div>`).join('')}</div></div>
  <div class="sub" id="s" style="position:absolute;left:0;right:0;bottom:110px;text-align:center">So this measures <b style="color:var(--text)">connected players</b>, not a busy survival world.</div>`, { tag: 'How the test works' }),
  (t) => { show($('#e'), k(t, 0)); show($('#h'), k(t, .2)); document.querySelectorAll('.dl').forEach((el, i) => show(el, k(t, .9 + i * .35), 20)); document.querySelectorAll('.dr').forEach((el, i) => show(el, k(t, 2.6 + i * .35), 20)); show($('#s'), k(t, 4.4)); });
def('st-samepc', 9, 4, () => frame(`<div class="center"><div class="eyebrow" id="e">Keep in mind</div><div class="h1" id="h">Same PC, same four cores</div>
  <div class="card" id="box" style="margin-top:50px;width:1200px;display:flex;gap:30px;justify-content:center;padding:40px">
    <div class="card" style="flex:1;border-color:rgba(70,195,123,.5)"><div class="h2 green">Minecraft server</div></div><div class="card" style="flex:1;border-color:rgba(245,181,10,.5)"><div class="h2" style="color:var(--warn)">The bots</div></div></div>
  <div style="display:flex;gap:20px;margin-top:40px">${[0, 1, 2, 3].map((i) => `<div class="core" style="width:120px;height:120px;border-radius:18px;background:var(--panel);border:2px solid var(--border);display:grid;place-items:center;font:800 28px var(--mono);color:var(--muted)">CPU ${i + 1}</div>`).join('')}</div></div>`, { tag: 'How the test works' }),
  (t) => { show($('#e'), k(t, 0)); show($('#h'), k(t, .2)); pop($('#box'), k(t, .8, .5)); document.querySelectorAll('.core').forEach((el, i) => { pop(el, k(t, 1.6 + i * .25, .4)); const h = (Math.sin(t * 3 + i) * .5 + .5); el.style.background = `linear-gradient(0deg, rgba(70,195,123,${.25 + .35 * h}) ${40 + 50 * h}%, var(--panel) 0)`; }); });
def('st-stages', 13, 7, () => {
  const st = window.RUN2.stages.filter((s) => s.stage).map((s) => s.stage).concat([750, 1000]);
  return frame(`<div style="position:absolute;left:0;right:0;top:130px;text-align:center"><div class="eyebrow" id="e">The rules</div><div class="h1" id="h">Climb in stages</div></div>
  <div style="position:absolute;left:220px;right:220px;bottom:250px;height:420px;display:flex;align-items:flex-end;gap:26px">${st.map((v, i) => `<div class="stp" style="flex:1;height:${18 + i * 13}%;background:rgba(70,195,123,${.18 + i * .1});border:2px solid rgba(123,234,166,.5);border-radius:16px 16px 0 0;display:flex;align-items:flex-start;justify-content:center;padding-top:18px;font:900 44px var(--sans)">${fmt(v)}</div>`).join('')}</div>
  <div style="position:absolute;left:0;right:0;bottom:110px;display:flex;justify-content:center;gap:30px">${['+25 players a second', 'Hold each stage 1 minute', 'Stops itself if the server can\'t keep up'].map((x) => `<span class="card rl" style="padding:18px 30px;font:700 32px var(--sans)">${x}</span>`).join('')}</div>`, { tag: 'How the test works' });
}, (t) => { show($('#e'), k(t, 0)); show($('#h'), k(t, .2)); document.querySelectorAll('.stp').forEach((el, i) => { const p = k(t, .8 + i * .4, .5); el.style.opacity = p; el.style.transform = `scaleY(${p})`; el.style.transformOrigin = 'bottom'; }); document.querySelectorAll('.rl').forEach((el, i) => pop(el, k(t, 3.6 + i * .6, .45))); });
def('st-tps', 15, 'all', () => frame(`<div style="position:absolute;left:0;right:0;top:130px;text-align:center"><div class="eyebrow" id="e">The number to watch</div><div class="h1" id="h">TPS: <span class="green">20</span> ticks every second</div>
  <div class="sub" id="s" style="margin-top:16px">Each tick gets <b style="color:var(--text)">50 milliseconds</b>. Go over, and the whole game slows down.</div></div>
  <div style="position:absolute;left:160px;right:160px;top:540px"><div id="tk" style="position:relative;height:150px"></div>
  <div style="display:flex;justify-content:space-between;color:var(--muted);font:600 24px var(--mono);margin-top:16px"><span>0 s</span><span>1 second</span></div></div>
  <div id="cap" class="h2" style="position:absolute;left:0;right:0;bottom:120px;text-align:center"></div>`, { tag: 'How the test works' }),
  (t) => {
    show($('#e'), k(t, 0)); show($('#h'), k(t, .2)); show($('#s'), k(t, 1));
    const dur = DUR('st-tps', 15), slow = t > dur * .55;
    const W = 1600, slot = W / 20; let html = '';
    for (let i = 0; i < 20; i++) {
      const p = k(t, 1.6 + i * .08, .3), ms = slow ? (i % 3 === 1 ? 90 : 30) : [8, 12, 10, 14][i % 4];
      const w = Math.min(slot * 2.2, (ms / 50) * slot - 6), over = ms > 50;
      html += `<div style="position:absolute;left:${i * slot}px;top:0;width:${slot - 6}px;height:150px;border:2px dashed rgba(232,239,233,.18);border-radius:10px"></div>
        <div style="position:absolute;left:${i * slot}px;top:${over ? 0 : 0}px;width:${w * p}px;height:150px;border-radius:10px;background:${over ? 'rgba(255,122,107,.75)' : 'rgba(70,195,123,.7)'}"></div>`;
    }
    $('#tk').innerHTML = html;
    $('#cap').innerHTML = slow ? '<span class="red">A tick takes 90 ms</span> → fewer than 20 ticks fit in a second' : 'Ticks finish early → <span class="green">a perfect 20</span>';
    show($('#cap'), slow ? k(t, dur * .55, .4) : k(t, 3.2));
  });

// ---------------------------------------------------------------- the run (real data, run 2)
dash('st-run0', 8, RUN2, 0, 20, { title: 'BASELINE: NOBODY ONLINE' });
dash('st-run100', 11, RUN2, 19, 88, { stage: 100 });
dash('st-run250', 11, RUN2, 88, 156, { stage: 250 });
dash('st-run400', 14, RUN2, 156, 235, { stage: 400 });
dash('st-run500', 11, RUN2, 235, 280, { stage: 500 });

// ---------------------------------------------------------------- the crash (real data and log, run 1)
dash('st-crash1', 13, RUN1, 230, 318, { stage: 1000, title: 'RUN 1: AIMING FOR 1,000', run1: true });
def('st-crash2', 13, 'all', () => frame(`<div style="position:absolute;left:0;right:0;top:120px;text-align:center"><div class="eyebrow" id="e">Run 1, end of the stage</div><div class="h1" id="h">${fmt(prep(RUN1).countAt(318))} players leave <span class="red">at once</span></div></div>
  <div id="dots" style="position:absolute;left:120px;top:330px;width:700px;height:600px"></div>
  <div style="position:absolute;left:880px;top:560px;width:240px;height:110px;border-radius:20px;background:var(--panel);border:3px solid var(--red);display:grid;place-items:center;font:800 30px var(--sans);text-align:center" id="mt">main game<br>thread</div>
  <div style="position:absolute;left:1180px;top:360px;width:640px" id="q"></div>
  <div class="sub" id="s" style="position:absolute;left:0;right:0;bottom:80px;text-align:center">Each one: <b style="color:var(--text)">save that player's data</b>, one after another, while the game waits.</div>`, { tag: 'The crash' }),
  (t) => {
    show($('#e'), k(t, 0)); show($('#h'), k(t, .2)); pop($('#mt'), k(t, .8, .4)); show($('#s'), k(t, 2.5));
    const N = 300; let html = '';
    for (let i = 0; i < N; i++) {
      const x0 = (i % 20) * 34, y0 = Math.floor(i / 20) * 38, go = clamp((t - 1.4 - (i % 37) * .02) / 1.4);
      const x = lerp(x0, 780, easeInOut(go)), y = lerp(y0, 250, easeInOut(go));
      html += `<div style="position:absolute;left:${x}px;top:${y}px;width:24px;height:24px;border-radius:5px;background:#7beaa6;opacity:${go >= 1 ? 0 : 1}"></div>`;
    }
    $('#dots').innerHTML = html;
    const saved = Math.floor(clamp((t - 2.6) / 8) * 9);
    $('#q').innerHTML = Array.from({ length: 9 }, (_, i) => `<div style="font:22px/1.6 var(--mono);color:${i < saved ? '#93a398' : '#e8efe9'};opacity:${k(t, 2.2 + i * .15, .3)}">${i < saved ? '✓' : '…'} saving playerdata/Bot${String(600 + i * 13).padStart(5, '0')}.dat</div>`).join('') + `<div style="font:700 26px var(--sans);color:var(--red);margin-top:10px;opacity:${k(t, 4, .4)}">+ ${fmt(prep(RUN1).countAt(318) - 9)} more waiting</div>`;
  });
def('st-crash3', 14, 'all', () => frame(`<div class="term" style="left:100px;top:130px;width:1180px;height:880px"><div class="term-bar"><i style="background:#ff5f57"></i><i style="background:#febc2e"></i><i style="background:#28c840"></i><span>Run 1: the server console (real log)</span></div><div class="term-body con" id="con" style="font-size:22px"></div></div>
  <div style="position:absolute;left:1330px;top:300px;width:500px;text-align:center"><div class="sub">Not responding for</div><div id="sw" class="huge" style="font-size:200px;font-variant-numeric:tabular-nums">0s</div><div class="sub" id="lim">Watchdog limit: 60 s</div></div>${DASH_CSS}`, { tag: 'The crash' }),
  (t) => {
    const dur = DUR('st-crash3', 14), td = lerp(318, 386, clamp(t / (dur - 1.5)));
    $('#con').innerHTML = conHtml(RUN1, td, 32, (l) => /not responded for|stopped responding|Stopping server|Saving players|lost connection: Disconnected/.test(l.s));
    const lastWarn = RUN1.lines.filter((l) => l.t <= td && /not responded for (\d+)/.test(l.s)).pop();
    const dead = RUN1.lines.some((l) => l.t <= td && /stopped responding/.test(l.s));
    const sec = dead ? 60 : lastWarn ? Number(/not responded for (\d+)/.exec(lastWarn.s)[1]) : 0;
    $('#sw').textContent = `${sec}s`; $('#sw').style.color = dead ? 'var(--red)' : sec ? 'var(--warn)' : '';
    $('#lim').innerHTML = dead ? '<b class="red" style="font-size:44px">Shut down</b>' : 'Watchdog limit: 60 s';
  });
def('st-fix', 13, 6, () => frame(`<div style="position:absolute;left:0;right:0;top:140px;text-align:center"><div class="eyebrow" id="e">The fix</div><div class="h1" id="h">Let players leave gradually</div></div>
  <div style="position:absolute;left:220px;right:220px;top:400px;display:grid;grid-template-columns:1fr 1fr;gap:50px">
    <div class="card fx" style="border-color:rgba(255,122,107,.5)"><div class="h2 red">Run 1</div><div class="sub" style="margin-top:16px">${fmt(prep(RUN1).countAt(318))} leave in the same second<br><b class="red">Watchdog shut the server down</b></div></div>
    <div class="card fx" style="border-color:rgba(70,195,123,.6)"><div class="h2 green">Run 2</div><div class="sub" style="margin-top:16px">${fmt(prep(RUN2).countAt(280))} leave, 50 a second<br><b class="green">Ended cleanly ✓</b></div></div></div>
  <div class="sub" id="s" style="position:absolute;left:0;right:0;bottom:120px;text-align:center">Found before launch, <span class="green">not on a busy Friday night</span>.</div>`, { tag: 'The crash' }),
  (t) => { show($('#e'), k(t, 0)); show($('#h'), k(t, .2)); document.querySelectorAll('.fx').forEach((el, i) => pop(el, k(t, 1 + i * 1.2, .5))); show($('#s'), k(t, 4)); });

// ---------------------------------------------------------------- results
def('st-results', 16, 7, () => {
  const st = [0, ...window.RUN2.stages.filter((s) => s.stage).map((s) => s.stage)];
  const rows = st.map((s) => ({ s, ...stageStats(RUN2, s) }));
  return frame(`<div style="position:absolute;left:0;right:0;top:120px;text-align:center"><div class="eyebrow" id="e">The honest answer</div><div class="h1" id="h">Average TPS at each stage</div></div>
  <div style="position:absolute;left:260px;right:260px;top:330px;height:520px;display:flex;align-items:flex-end;gap:40px;border-bottom:3px solid rgba(232,239,233,.3)">
    <div style="position:absolute;left:0;right:0;bottom:${(20 / 20) * 480}px;border-top:3px dashed rgba(232,239,233,.35)"><span style="position:absolute;right:0;top:-40px;color:var(--muted);font:700 24px var(--sans)">20 = perfect</span></div>
    ${rows.map((r) => `<div style="flex:1;display:flex;flex-direction:column;align-items:center;justify-content:flex-end;height:100%">
      <div class="rv" style="font:900 46px var(--sans);margin-bottom:10px">${r.tps.toFixed(1)}</div>
      <div class="rb" data-h="${(r.tps / 20) * 480}" style="width:100%;height:0;border-radius:6px 6px 0 0;background:${tpsColor(r.tps)};box-shadow:0 0 0 2px var(--bg)"></div></div>`).join('')}
  </div>
  <div style="position:absolute;left:260px;right:260px;top:870px;display:flex;gap:40px">${rows.map((r) => `<div style="flex:1;text-align:center;font:800 34px var(--sans)">${r.s ? fmt(r.s) : 'none'}<div style="color:var(--muted);font:600 22px var(--sans)">players</div></div>`).join('')}</div>
  <div id="cl" class="card" style="position:absolute;right:300px;top:390px;padding:20px 30px;border-color:rgba(70,195,123,.6)"><div style="font:900 44px var(--sans)" class="green">250 players</div><div class="sub" style="font-size:26px">perfect TPS on this PC</div></div>`, { tag: 'Results' });
}, (t) => { show($('#e'), k(t, 0)); show($('#h'), k(t, .2)); document.querySelectorAll('.rb').forEach((el, i) => { el.style.height = `${Number(el.dataset.h) * k(t, .8 + i * .45, .6)}px`; }); document.querySelectorAll('.rv').forEach((el, i) => show(el, k(t, 1.2 + i * .45, .4), 10)); pop($('#cl'), k(t, 4, .5)); });
def('st-caveats', 13, 5, () => frame(`<div style="position:absolute;left:0;right:0;top:140px;text-align:center"><div class="eyebrow" id="e">Is 250 the limit?</div><div class="h1" id="h">Not exactly</div></div>
  <div style="position:absolute;left:220px;right:220px;top:400px;display:grid;grid-template-columns:1fr 1fr;gap:50px">
    <div class="card cv"><div class="h2">The bots used the <span class="green">same CPU</span></div><div class="sub" style="margin-top:16px">The whole PC hit ${Math.round(stageStats(RUN2, 250).pc)}% at 250 players</div></div>
    <div class="card cv"><div class="h2">A <span class="green">10-year-old desktop</span></div><div class="sub" style="margin-top:16px">Not server hardware</div></div></div>`, { tag: 'Results' }),
  (t) => { show($('#e'), k(t, 0)); show($('#h'), k(t, .2)); document.querySelectorAll('.cv').forEach((el, i) => pop(el, k(t, 1 + i * 1.4, .5))); });
def('st-measured', 11, 4, () => frame(`<div class="center"><div class="eyebrow" id="e">But</div><div class="h1" id="h">Measured, <span class="green">not guessed</span></div>
  <div class="card" id="c" style="margin-top:60px;padding:30px 50px;display:flex;gap:30px;align-items:center"><div class="ico" style="width:80px;height:80px;border-radius:20px;background:rgba(70,195,123,.14);display:grid;place-items:center"><svg width="46" height="46" viewBox="0 0 24 24" style="stroke:#7beaa6;fill:none;stroke-width:1.8">${ICON.server.replace(/<\/?svg[^>]*>/g, '')}</svg></div><div style="text-align:left"><div class="h2" style="font-size:44px">Next: the same test on proper hardware</div><div class="sub" style="font-size:30px">Same tool, same stages, compare the numbers</div></div></div></div>`, { tag: 'Results' }),
  (t) => { show($('#e'), k(t, 0)); show($('#h'), k(t, .2)); pop($('#c'), k(t, 1.4, .5)); });
def('st-proxy', 16, 6, () => frame(`<div style="position:absolute;left:0;right:0;top:120px;text-align:center"><div class="eyebrow" id="e">How big networks do it</div><div class="h1" id="h">Spread players across servers</div></div>
  <div style="position:absolute;left:0;right:0;top:360px;display:flex;justify-content:center;gap:16px" id="pl">${Array.from({ length: 16 }, () => HEAD('#7beaa6').replace(/150/g, '54')).join('')}</div>
  <div class="card" id="px" style="position:absolute;left:660px;width:600px;top:520px;text-align:center;padding:26px;border-color:rgba(70,195,123,.6)"><div class="h2" style="font-size:44px">Proxy</div><div class="sub" style="font-size:26px">Velocity or BungeeCord</div></div>
  <div style="position:absolute;left:0;right:0;top:760px;display:flex;justify-content:center;gap:40px">${['Lobby', 'Survival', 'Minigames'].map((x) => `<div class="card sv" style="width:380px;text-align:center;padding:30px"><div class="h2" style="font-size:44px">${x}</div></div>`).join('')}</div>
  <div class="note" id="s" style="font-style:normal;color:var(--accent2);font-weight:700;font-size:28px">Tree Host already supports proxies</div>`, { tag: 'Results' }),
  (t) => { show($('#e'), k(t, 0)); show($('#h'), k(t, .2)); show($('#pl'), k(t, .8)); pop($('#px'), k(t, 1.8, .5)); document.querySelectorAll('.sv').forEach((el, i) => pop(el, k(t, 2.6 + i * .5, .45))); show($('#s'), k(t, 4.5)); });

// ---------------------------------------------------------------- outro
def('st-end', 14, 5, () => frame(`<div class="center"><img src="${LOGO}" id="lg" style="width:140px;height:140px"><div class="eyebrow" id="e" style="margin-top:20px">Not launched yet: try the demo</div>
  <div class="card" id="c" style="padding:40px 70px;margin-top:10px"><div style="font:800 90px var(--mono)"><span class="green">demo</span>.treehost.online</div></div>
  <div class="h2" id="s" style="margin-top:50px">Watch the next test <span class="green">live on Twitch</span></div></div>`),
  (t) => { pop($('#lg'), k(t, 0, .6)); show($('#e'), k(t, .3)); pop($('#c'), k(t, .6, .6)); show($('#s'), k(t, 2)); });
def('st-question', 10, 4, () => frame(`<div class="center"><div class="eyebrow" id="e">Your guess</div><div class="h1" id="h" style="max-width:1500px">How many players on <span class="green">real server hardware</span>?</div>
  <div class="sub" id="s" style="margin-top:40px">Tell me in the comments · Subscribe to see the answer</div></div>`),
  (t) => { show($('#e'), k(t, 0)); show($('#h'), k(t, .3)); show($('#s'), k(t, 1.4)); });

// ---------------------------------------------------------------- thumbnails (stills)
def('th-a', 1, 0, () => frame(`<div style="position:absolute;right:60px;top:44px;font:900 30px var(--sans);letter-spacing:3px;padding:10px 20px;border-radius:12px;background:var(--warn);color:#2a1d00">SIMULATED · PRE-LAUNCH TEST</div><div style="position:absolute;left:90px;top:150px"><div style="position:relative;display:inline-block"><div style="font:950 300px var(--sans);letter-spacing:-12px;line-height:1">10,000</div>
  <div style="position:absolute;left:-20px;right:-20px;top:48%;height:34px;background:var(--red);border-radius:16px;transform:rotate(-5deg)"></div></div>
  <div style="font:950 120px var(--sans);letter-spacing:-4px;margin-top:10px">PLAYERS?</div></div>
  <div class="card" style="position:absolute;right:90px;top:230px;width:640px;padding:40px;border:4px solid var(--red);text-align:center"><div style="font:950 120px var(--sans);color:var(--red);line-height:1">CRASHED</div>
  <div style="font:800 46px var(--sans);margin-top:20px">when 750 players left</div></div>
  <div style="position:absolute;left:90px;bottom:90px;font:800 56px var(--sans)"><span class="green">250</span> players held a perfect 20 TPS</div>`), () => {});
def('th-b', 1, 0, () => frame(`<div style="position:absolute;right:60px;top:44px;font:900 30px var(--sans);letter-spacing:3px;padding:10px 20px;border-radius:12px;background:var(--warn);color:#2a1d00">SIMULATED · PRE-LAUNCH TEST</div><div class="center"><div style="font:900 64px var(--sans);color:var(--muted)">MY HOME PC vs</div>
  <div style="font:950 250px var(--sans);letter-spacing:-10px;line-height:1">10,000</div><div style="font:950 110px var(--sans);letter-spacing:-3px" class="green">MINECRAFT PLAYERS</div>
  <div style="margin-top:30px;font:900 70px var(--sans);color:#05200f;background:var(--red);padding:10px 40px;border-radius:18px;transform:rotate(-3deg)">IT CRASHED</div></div>`), () => {});
