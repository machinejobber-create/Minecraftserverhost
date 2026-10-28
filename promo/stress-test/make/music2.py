"""Original background music, synthesized from scratch (no samples, no copyright). Five different tracks, each with
its own tempo, key, instruments and an arrangement that changes as it goes (intro, verse, variation, fills, breakdown),
so nothing loops a short clip.

    python music2.py <style> <seconds> <out.wav>
    styles: dawn (mellow lo-fi), chillhop (jazzy, boom-bap), pluck (upbeat synth), tension (ambient, serious), warm (hopeful)
"""
import sys, wave
import numpy as np

SR = 44100
STYLE, LENGTH, OUT = sys.argv[1], float(sys.argv[2]), sys.argv[3]
rng = np.random.default_rng(abs(hash(STYLE)) % 2**32)
n = int(LENGTH * SR)
L = np.zeros(n); R = np.zeros(n)


def midi(m): return 440 * 2 ** ((m - 69) / 12)


def tt(dur): return np.arange(int(dur * SR)) / SR


def add(start, sig, pan=0.5, gain=1.0):
    i = int(start * SR)
    if i >= n or i < 0: return
    sig = sig[: n - i] * gain
    L[i:i + len(sig)] += sig * np.sqrt(1 - pan); R[i:i + len(sig)] += sig * np.sqrt(pan)


def lowpass(x, cutoff):
    X = np.fft.rfft(x); f = np.fft.rfftfreq(len(x), 1 / SR)
    X *= 1 / (1 + (f / cutoff) ** 4)
    return np.fft.irfft(X, len(x))


def bandnoise(dur, lo, hi, decay):
    x = rng.standard_normal(int(dur * SR))
    X = np.fft.rfft(x); f = np.fft.rfftfreq(len(x), 1 / SR); X[(f < lo) | (f > hi)] = 0
    x = np.fft.irfft(X, len(x)); t = tt(dur)
    return x / (np.abs(x).max() + 1e-9) * np.exp(-t * decay)

# ---------------------------------------------------------------- instruments

def epiano(f, dur, v=1.0):
    t = tt(dur); env = np.exp(-t * 1.5) * (1 - np.exp(-t * 300))
    return v * env * (np.sin(2*np.pi*f*t) + .35*np.sin(2*np.pi*2*f*t)*np.exp(-t*4) + .08*np.sin(2*np.pi*3*f*t)*np.exp(-t*7)) * (1 + .12*np.sin(2*np.pi*4.5*t))


def piano(f, dur, v=1.0):
    t = tt(dur); env = np.exp(-t * 2.4) * (1 - np.exp(-t * 900))
    tone = sum(a * np.sin(2*np.pi*f*h*t*(1 + .0004*h*h)) * np.exp(-t * (1.5 + h * .9)) for h, a in [(1, 1), (2, .5), (3, .28), (4, .14), (5, .07)])
    return v * env * tone


def pluck(f, dur, v=1.0, bright=1.0):
    """Karplus-Strong string: a bright, short synth/guitar pluck."""
    N = int(SR / f); buf = rng.uniform(-1, 1, N) * v
    out = np.zeros(int(dur * SR)); damp = .996 - .01 * (1 - bright)
    for i in range(len(out)):
        out[i] = buf[i % N]
        buf[i % N] = damp * .5 * (buf[i % N] + buf[(i + 1) % N])
    return lowpass(out, 2500 + 4000 * bright)


def pad(f, dur, v=1.0, cutoff=1800):
    t = tt(dur); env = np.minimum(t / 1.2, 1) * np.minimum((dur - t) / 1.0, 1).clip(0)
    saw = sum(np.sin(2*np.pi*f*d*h*t + h) / h for d in (1, 1.004, .996) for h in range(1, 8))
    return v * lowpass(saw, cutoff) * env * .25


def bell(f, dur, v=1.0):
    t = tt(dur)
    return v * sum(a * np.sin(2*np.pi*f*r*t) * np.exp(-t*d) for r, a, d in [(1, 1, 2.2), (2.76, .35, 4), (5.4, .15, 7)])


def bass(f, dur, v=1.0, sub=False):
    t = tt(dur); env = np.minimum(t * 80, 1) * np.exp(-t * (0.6 if sub else 1.3))
    return v * env * (np.sin(2*np.pi*f*t) + (0 if sub else .2*np.sin(2*np.pi*2*f*t)))


def kick(punch=1.0):
    t = tt(.45); fr = 46 + 100 * punch * np.exp(-t * 30)
    return np.sin(2*np.pi*np.cumsum(fr)/SR) * np.exp(-t * 8)


SNARE = bandnoise(.25, 900, 5000, 20)
CLAP = sum(np.roll(bandnoise(.3, 900, 3500, 18), int(i * .011 * SR)) for i in range(3)) / 3
HAT = bandnoise(.05, 6500, 13000, 70)
SHAKER = bandnoise(.09, 4000, 11000, 35)
RIM = bandnoise(.04, 1500, 4000, 90)
KICK, KICK_SOFT = kick(1.0), kick(.6)

# ---------------------------------------------------------------- styles
# chords as MIDI notes; A and B sections; each track arranges itself over its length.
STYLES = {
    "dawn":     dict(bpm=80, A=[[57,60,64,67,71],[53,57,60,64,67],[48,52,55,59,62],[55,59,62,64,67]],
                     B=[[50,53,57,60,64],[52,55,59,62],[53,57,60,64],[55,59,62,65]], keys="epiano", drums="lofi", lead="bell"),
    "chillhop": dict(bpm=88, A=[[52,55,59,62,66],[57,61,64,67,71],[50,54,57,61,64],[47,50,54,57]],
                     B=[[55,59,62,66],[54,57,61,64],[52,55,59,62],[57,61,64,67]], keys="epiano", drums="boombap", lead="pluck"),
    "pluck":    dict(bpm=112, A=[[48,52,55,60],[55,59,62,67],[57,60,64,69],[53,57,60,65]],
                     B=[[53,57,60,65],[55,59,62,67],[52,55,59,64],[57,60,64,69]], keys="arp", drums="four", lead="bell"),
    "tension":  dict(bpm=72, A=[[50,53,57,62],[46,50,53,58],[43,46,50,55],[45,49,52,57]],
                     B=[[46,50,53,58],[48,52,55,60],[50,53,57,62],[45,49,52,57]], keys="pad", drums="pulse", lead="piano"),
    "warm":     dict(bpm=92, A=[[53,57,60,65],[48,52,55,60],[50,53,57,62],[46,50,53,58]],
                     B=[[46,50,53,58],[48,52,55,60],[53,57,60,65],[48,52,55,60]], keys="piano", drums="shaker", lead="bell"),
}
S = STYLES[STYLE]
beat = 60 / S["bpm"]; bar = 4 * beat
bars = int(np.ceil(LENGTH / bar)) + 1

# Arrangement: intro (2 bars, no drums), then A, A, B, A' (with melody), breakdown, B', A'... until the end.
plan = ["intro", "intro"]
cycle = ["A", "A", "A", "A", "B", "B", "B", "B", "A2", "A2", "A2", "A2", "brk", "brk", "B2", "B2", "B2", "B2"]
while len(plan) < bars:
    plan += cycle
plan = plan[:bars]


def chord_for(i):
    sec = plan[i]
    prog = S["B"] if sec.startswith("B") or sec == "brk" else S["A"]
    return prog[i % 4], sec


melody_scale = sorted({m % 12 for c in S["A"] + S["B"] for m in c})
motif = [int(x) for x in rng.integers(0, 5, 8)]  # the track's melodic idea, varied as it goes

for i in range(bars):
    t0 = i * bar
    ch, sec = chord_for(i)
    full = sec not in ("intro", "brk")
    lead_on = sec in ("A2", "B2")
    # --- keys
    if S["keys"] == "epiano":
        for j, m in enumerate(ch):
            add(t0 + j * .018, epiano(midi(m), bar * 1.15, .15), .5 + (j - 2) * .08)
        if full:
            for m in ch[2:]:
                add(t0 + 2.5 * beat, epiano(midi(m + 12), beat * 1.4, .045), .5)
    elif S["keys"] == "piano":
        for j, m in enumerate(ch):
            add(t0 + j * .03, piano(midi(m), bar * 1.1, .16), .4 + j * .05)
        for k in (1.5, 2.5, 3.5):
            add(t0 + k * beat, piano(midi(ch[-1 - (int(k) % 2)] + 12), beat, .06), .6)
    elif S["keys"] == "pad":
        for j, m in enumerate(ch):
            add(t0, pad(midi(m), bar + .8, .5, 900 if sec == "intro" else 1500 + 400 * (i % 4)), .3 + j * .13)
    elif S["keys"] == "arp":
        for j, m in enumerate(ch):
            add(t0, pad(midi(m - 12 + 12), bar + .5, .25, 1200), .3 + j * .13)
        pattern = [0, 1, 2, 3, 2, 1, 3, 2] if sec.startswith("B") else [0, 2, 1, 3, 0, 2, 3, 1]
        for k in range(8 if full else 4):
            m = ch[pattern[k] % len(ch)] + 12
            add(t0 + k * beat / 2, pluck(midi(m), beat * .9, .55, .6 + .4 * (k % 2)), .25 + .5 * (k % 2), .5)
    # --- bass
    root = ch[0] - 12
    if S["drums"] == "pulse":
        for k in range(4):
            add(t0 + k * beat, bass(midi(root - 12), beat * .95, .45, sub=True))
    elif full or S["keys"] == "pad":
        add(t0, bass(midi(root), beat * 1.8, .34))
        add(t0 + 2.5 * beat, bass(midi(root + 7), beat * 1.1, .24))
        if S["drums"] == "four":
            for k in range(8):
                if k % 2: add(t0 + k * beat / 2, bass(midi(root + 12), beat * .4, .18))
    # --- drums (change every bar; a small fill every 4th bar)
    fill = (i % 4 == 3) and full
    d = S["drums"]
    if full:
        if d in ("lofi", "boombap"):
            swing = .06 if d == "lofi" else .04
            kicks = [0, 1.75, 2.5] if d == "lofi" else [0, .75, 2.25, 2.75]
            for k in kicks: add(t0 + k * beat, KICK, .5, .42)
            for k in (1, 3): add(t0 + k * beat + .01, SNARE, .5, .12 if d == "lofi" else .16)
            for k in range(8):
                add(t0 + k * beat / 2 + (swing if k % 2 else 0), HAT, .62, .06 if k % 2 else .085)
            if fill:
                for k in range(4): add(t0 + 3 * beat + k * beat / 4, RIM, .4, .1)
        elif d == "four":
            for k in range(4): add(t0 + k * beat, KICK, .5, .45)
            for k in (1, 3): add(t0 + k * beat, CLAP, .5, .16)
            for k in range(8): add(t0 + k * beat / 2 + beat / 4, HAT, .6, .07)
            if fill:
                for k in range(4): add(t0 + 3 * beat + k * beat / 4, SNARE, .5, .05 + .025 * k)
        elif d == "pulse":
            for k in range(8): add(t0 + k * beat / 2, HAT, .55 + .1 * (k % 2), .045)
            if sec.startswith("B"):
                add(t0, KICK_SOFT, .5, .35); add(t0 + 2 * beat, KICK_SOFT, .5, .3)
        elif d == "shaker":
            add(t0, KICK_SOFT, .5, .3); add(t0 + 2 * beat, KICK_SOFT, .5, .25)
            for k in range(8): add(t0 + k * beat / 2, SHAKER, .6, .05 if k % 2 else .075)
            add(t0 + beat, RIM, .4, .07); add(t0 + 3 * beat, RIM, .4, .07)
    # --- lead melody (only in the varied sections, so the track develops)
    if lead_on:
        notes = [m for m in range(60, 86) if m % 12 in melody_scale]
        base = notes.index(min(notes, key=lambda m: abs(m - (ch[1] + 12))))
        for k, step in enumerate(motif):
            if (k + i) % 3 == 2 and S["lead"] != "pluck":
                continue
            idx = min(len(notes) - 1, max(0, base + step - 2 + (1 if i % 8 >= 4 else 0)))
            st = t0 + k * beat / 2
            f = midi(notes[idx])
            if S["lead"] == "bell": add(st, bell(f, beat * 1.6, .07), .65)
            elif S["lead"] == "pluck": add(st, pluck(f, beat * .8, .3, .9), .4)
            elif S["lead"] == "piano": add(st, piano(f, beat * 1.5, .09), .6)
    if i % 8 == 7:  # the melody changes a little every 8 bars
        j = int(rng.integers(0, len(motif))); motif[j] = int(rng.integers(0, 6))

# vinyl texture for the lo-fi styles
if STYLE in ("dawn", "chillhop"):
    hiss = bandnoise(LENGTH, 300, 9000, 0) * .005
    clicks = np.zeros(n); idx = rng.integers(0, n - 50, int(LENGTH * 5)); clicks[idx] = rng.uniform(-1, 1, len(idx)) * .04
    L += hiss + clicks; R += hiss + np.roll(clicks, 37)

mix = np.stack([L, R], 1)
mix /= np.abs(mix).max() / .7
fade = int(min(2.5, LENGTH / 4) * SR)
mix[-fade:] *= np.linspace(1, 0, fade)[:, None]
mix[:int(.4 * SR)] *= np.linspace(0, 1, int(.4 * SR))[:, None]
with wave.open(OUT, "wb") as w:
    w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR)
    w.writeframes((np.clip(mix, -1, 1) * 32767).astype(np.int16).tobytes())
print(f"{OUT}: {STYLE} {LENGTH:.1f}s, {bars} bars at {S['bpm']} bpm")
