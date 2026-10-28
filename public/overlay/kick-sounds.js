'use strict';
// The Kick alerts' sounds: a different one for each kind of alert, made in the page (Web Audio), so there are no sound
// files to load or license. KickSounds.play(type, { count }) plays one; KickSounds.render(ctx, type, opts) builds it
// on any AudioContext (an OfflineAudioContext in tests). Each is under 1.6 s, so alerts in a row don't pile up.
//   follow  a soft two-note bell ding          sub     a bright rising sparkle arpeggio
//   resub   the sparkle plus a "level up" chord gift    a bouncy pluck per gifted sub (up to 8)
//   kicks   a power-up sweep and a hit          reward  a magical wobbly chime
const KickSounds = (() => {
  // One note: an oscillator through an envelope (fast attack, exponential fade).
  function note(ctx, out, { f, t, len = 0.35, type = 'sine', vol = 0.2, attack = 0.012, glideTo, vibrato }) {
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f, t);
    if (glideTo) o.frequency.exponentialRampToValueAtTime(glideTo, t + len * 0.8);
    if (vibrato) {
      const lfo = ctx.createOscillator();
      const depth = ctx.createGain();
      lfo.frequency.value = vibrato;
      depth.gain.value = f * 0.025;
      lfo.connect(depth).connect(o.frequency);
      lfo.start(t);
      lfo.stop(t + len + 0.05);
    }
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    o.connect(g).connect(out);
    o.start(t);
    o.stop(t + len + 0.05);
  }
  // A bell: a sine with a quieter, higher partial on top.
  const bell = (ctx, out, f, t, len, vol) => {
    note(ctx, out, { f, t, len, vol });
    note(ctx, out, { f: f * 2.76, t, len: len * 0.5, vol: vol * 0.25 });
  };
  // A short burst of noise (for the Kicks hit).
  function noise(ctx, out, t, len, vol) {
    const buf = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * len), ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length);
    const src = ctx.createBufferSource();
    const g = ctx.createGain();
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 1800;
    g.gain.value = vol;
    src.buffer = buf;
    src.connect(hp).connect(g).connect(out);
    src.start(t);
  }

  const SOUNDS = {
    follow(ctx, out, t) {
      bell(ctx, out, 1318.5, t, 0.55, 0.22); // E6
      bell(ctx, out, 1975.5, t + 0.13, 0.8, 0.2); // B6
    },
    sub(ctx, out, t) {
      [523.3, 659.3, 784, 1046.5, 1318.5].forEach((f, i) => note(ctx, out, { f, t: t + i * 0.07, len: 0.42, type: 'triangle', vol: 0.18 }));
      [2093, 2637, 3136].forEach((f, i) => note(ctx, out, { f, t: t + 0.38 + i * 0.05, len: 0.3, vol: 0.06 })); // sparkle
    },
    resub(ctx, out, t) {
      SOUNDS.sub(ctx, out, t);
      [523.3, 659.3, 784, 1046.5].forEach((f) => note(ctx, out, { f, t: t + 0.55, len: 0.9, type: 'sawtooth', vol: 0.035 })); // the chord
      note(ctx, out, { f: 261.6, t: t + 0.55, len: 0.9, type: 'triangle', vol: 0.12 });
    },
    gift(ctx, out, t, { count = 1 } = {}) {
      const scale = [784, 880, 988, 1175, 1318.5, 1568, 1760, 2093];
      const n = Math.max(2, Math.min(8, count));
      for (let i = 0; i < n; i++) note(ctx, out, { f: scale[i], t: t + i * 0.085, len: 0.16, type: 'square', vol: 0.09, attack: 0.004 });
      bell(ctx, out, scale[n - 1] * 1.5, t + n * 0.085, 0.6, 0.18);
    },
    kicks(ctx, out, t) {
      note(ctx, out, { f: 180, glideTo: 1400, t, len: 0.45, type: 'sawtooth', vol: 0.07, attack: 0.02 });
      note(ctx, out, { f: 90, glideTo: 700, t, len: 0.45, type: 'square', vol: 0.04, attack: 0.02 });
      noise(ctx, out, t + 0.42, 0.25, 0.18);
      note(ctx, out, { f: 1046.5, t: t + 0.44, len: 0.6, type: 'triangle', vol: 0.16 });
      note(ctx, out, { f: 1568, t: t + 0.44, len: 0.6, vol: 0.1 });
    },
    reward(ctx, out, t) {
      [1568, 1318.5, 1046.5, 1318.5, 2093].forEach((f, i) => note(ctx, out, { f, t: t + i * 0.1, len: 0.5, vol: 0.13, vibrato: 7 }));
    },
  };

  /** Builds one alert's sound on ctx, starting at `at` (default: now). Returns its length in seconds. */
  function render(ctx, type, { count = 1, volume = 1, at } = {}) {
    const make = SOUNDS[type];
    if (!make) return 0;
    const out = ctx.createGain();
    out.gain.value = Math.max(0, Math.min(2, volume));
    // a gentle limiter so stacked notes never clip on stream
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -10;
    comp.ratio.value = 8;
    out.connect(comp).connect(ctx.destination);
    make(ctx, out, at ?? ctx.currentTime + 0.02, { count });
    return 1.6;
  }

  let ctx = null;
  /** Plays an alert's sound now (one AudioContext for the page; quietly does nothing if audio isn't available). */
  function play(type, opts) {
    try {
      ctx = ctx || new (window.AudioContext || window.webkitAudioContext)();
      if (ctx.state === 'suspended') ctx.resume();
      return render(ctx, type, opts);
    } catch {
      return 0;
    }
  }

  return { play, render, types: Object.keys(SOUNDS) };
})();
if (typeof module !== 'undefined') module.exports = KickSounds;
