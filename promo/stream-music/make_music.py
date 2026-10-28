"""Makes long, seamlessly looping stream music from the same original synthesizer as the Tree Host videos
(../demo/make/music2.py: synthesized from scratch, no samples, no copyright, so it's safe on Twitch and YouTube).

    python make_music.py              # every style, 10 minutes each
    python make_music.py dawn 900     # one style, 15 minutes

Each track is cut on a bar line and its extra bars are crossfaded over the start, so when a player loops it the beat
keeps going with no gap or jump. Output: <style>.mp3 here (and the .wav while it works).
"""
import os, subprocess, sys, wave
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
GEN = os.path.join(HERE, '..', 'demo', 'make', 'music2.py')
BPM = {'dawn': 80, 'chillhop': 88, 'warm': 92, 'pluck': 112, 'tension': 72,
       'midnight': 76, 'sunset': 84, 'blocks': 120, 'rain': 66, 'builder': 100}
TITLE = {'dawn': 'Dawn (lo-fi)', 'chillhop': 'Chillhop', 'warm': 'Warm', 'pluck': 'Pluck (upbeat)', 'tension': 'Tension (ambient)',
         'midnight': 'Midnight (lo-fi piano)', 'sunset': 'Sunset (jazzy)', 'blocks': 'Blocks (upbeat)', 'rain': 'Rain (ambient)',
         'builder': 'Builder (focus)'}
SR = 44100


def read(path):
    with wave.open(path, 'rb') as w:
        a = np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16).astype(np.float32) / 32767
    return a.reshape(-1, 2)


def write(path, a):
    with wave.open(path, 'wb') as w:
        w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR)
        w.writeframes((np.clip(a, -1, 1) * 32767).astype(np.int16).tobytes())


def make(style, seconds):
    bar = 4 * 60 / BPM[style]
    bars = max(8, round(seconds / bar))
    loop = bars * bar  # the loop is a whole number of bars
    xf = 4 * bar  # crossfade the next 4 bars over the start
    raw = os.path.join(HERE, f'.{style}-raw.wav')
    # Extra time past the loop: the crossfade bars, plus room for the generator's own fade-out at the very end.
    subprocess.run([sys.executable, GEN, style, f'{loop + xf + 4:.3f}', raw], check=True)
    a = read(raw)
    n, f = int(round(loop * SR)), int(round(xf * SR))
    out = a[:n].copy()
    # Equal-power crossfade: the bars after the loop point fade out while the start fades in.
    t = np.linspace(0, 1, f)[:, None]
    out[:f] = a[:f] * np.sin(t * np.pi / 2) + a[n:n + f] * np.cos(t * np.pi / 2)
    out *= 0.7 / max(1e-6, np.abs(out).max())
    wav = os.path.join(HERE, f'{style}.wav')
    write(wav, out)
    os.remove(raw)
    mp3 = os.path.join(HERE, f'{style}.mp3')
    subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', wav, '-codec:a', 'libmp3lame', '-b:a', '192k',
                    '-metadata', f'title=Tree Host - {TITLE[style]}', '-metadata', 'artist=Tree Host (original music)',
                    '-metadata', 'comment=Synthesized from scratch: no samples, no copyright', mp3], check=True)
    os.remove(wav)
    print(f'{style}.mp3: {loop / 60:.1f} min, {bars} bars at {BPM[style]} bpm, loops seamlessly')


if __name__ == '__main__':
    if len(sys.argv) > 1:
        make(sys.argv[1], float(sys.argv[2]) if len(sys.argv) > 2 else 600)
    else:
        for s in BPM:
            make(s, 600)
