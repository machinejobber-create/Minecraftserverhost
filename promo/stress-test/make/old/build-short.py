"""Edits the stress test video: narration + graphics (rendered to the narration's timing) + sound effects + music + captions.

    python build.py [--no-render]     (every line must be narrated first: bash narrate.sh)

Writes ../Tree-Host-Stress-Test.mp4 and ../youtube.txt.
"""
import difflib, json, os, random, re, subprocess, sys, wave
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
CLIPS = os.path.join(HERE, "..", "clips")
WORK = os.path.join(HERE, "work")
OUT = os.path.join(HERE, "..")
SR = 44100
FPS = 30
os.makedirs(WORK, exist_ok=True)
random.seed(5)


def run(args):
    subprocess.run(args, check=True)


def probe(path):
    return float(subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", path],
                                capture_output=True, text=True, check=True).stdout.strip())


def clip(name):
    return os.path.join(CLIPS, name + ".mp4")


# ---------------------------------------------------------------- the edit plan
SCRIPT = json.load(open(os.path.join(HERE, "script.json"), encoding="utf-8"))
CHAPTER_END = {"a03", "b03", "b09", "c05", "d04", "e04"}  # a longer pause after these lines
MUSIC = [("a01", "dawn"), ("b04", "chillhop"), ("c01", "pluck"), ("d01", "tension"), ("e01", "warm"), ("f01", "dawn")]
# Every visual is a graphic from stscenes.js, rendered to exactly the length of its narration.
VISUALS = {"a01": "st-title", "a02": "st-hook", "a03": "st-ai", "b01": "st-why", "b02": "st-pc", "b03": "st-paper", "b04": "st-bot",
           "b06": "st-dont", "b07": "st-samepc", "b08": "st-stages", "b09": "st-tps", "c01": "st-run0", "c02": "st-run100",
           "c03": "st-run250", "c04": "st-run400", "c05": "st-run500", "d01": "st-crash1", "d02": "st-crash2", "d03": "st-crash3",
           "d04": "st-fix", "e01": "st-results", "e02": "st-caveats", "e03": "st-measured", "e04": "st-proxy", "f01": "st-end", "f02": "st-question"}
SPAN = {"b04": ["b04", "b05"]}  # the bot conversation covers both lines
SKIP = {"b05"}
END_TAIL = 1.5


def ticks(a, b, step, jitter=0.0, gain=.14):
    out, t = [], a
    while t < b:
        out.append((t, "tick", gain)); t += step + random.uniform(0, jitter)
    return out


SFX = {
    "st-title": [(.2, "riser", .25)] + ticks(.3, 2.9, .09, 0, .08) + [(2.95, "impact", .45)],
    "st-hook": [(.85, "whoosh", .3), (1.7, "impact", .35)],
    "st-ai": [(0, "whoosh_soft", .3)],
    "st-why": [(0, "pop", .3)] + [(1.4 + i * .5, "pop", .28) for i in range(3)],
    "st-pc": [(1 + i * .9, "pop", .3) for i in range(4)],
    "st-paper": [(1 + i * .7, "pop", .3) for i in range(3)],
    "st-dont": [(.9 + i * .35, "blip", .16) for i in range(4)] + [(2.6 + i * .35, "blip", .16) for i in range(4)],
    "st-samepc": [(.8, "pop", .3)] + [(1.6 + i * .25, "blip", .16) for i in range(4)],
    "st-stages": [(.8 + i * .4, "blip", .18) for i in range(6)] + [(3.6 + i * .6, "pop", .28) for i in range(3)],
    "st-crash2": [(1.4, "whoosh", .35)],
    "st-fix": [(1, "pop", .3), (2.2, "pop", .3), (4, "ding", .28)],
    "st-results": [(.8 + i * .45, "blip", .2) for i in range(5)] + [(4, "ding", .28)],
    "st-caveats": [(1, "pop", .3), (2.4, "pop", .3)],
    "st-measured": [(1.4, "pop", .32)],
    "st-proxy": [(1.8, "pop", .3)] + [(2.6 + i * .5, "pop", .26) for i in range(3)],
    "st-end": [(0, "pop", .3), (.6, "pop", .32)],
    "st-question": [(.3, "pop", .3)],
}
CHAPTER_SFX = []


# ---------------------------------------------------------------- narration and timing
def vo_path(sid): return os.path.join(HERE, "vo", sid + ".mp3")


lines = []
for s in SCRIPT:
    p = vo_path(s["id"])
    ok = os.path.exists(p)
    dur = probe(p) if ok else len(s["text"].split()) / 2.6
    words = json.load(open(p[:-4] + ".words.json")) if ok and os.path.exists(p[:-4] + ".words.json") else []
    lines.append({**s, "dur": dur, "voiced": ok, "words": words})
missing = [l["id"] for l in lines if not l["voiced"]]
if missing:
    # Every second of the video must have a voice: never build with silent stand-ins.
    raise SystemExit(f"Not narrated yet: {', '.join(missing)}. Run narrate.py first; the video needs a voice on every line.")

# Lay out the timeline: every line in order (the title and chapter cards are narrated too), then the end card.
t = 0.3
voice_at = []        # (start, line)
for l in lines:
    sid = l["id"]
    l["start"] = t
    voice_at.append((t, l))
    t += l["dur"] + (0.5 if sid in CHAPTER_END else 0.25)
    l["end"] = t
total_voice_end = t
end_total = t + END_TAIL

# Visual pieces
pieces = []          # dicts: clip, start (timeline), dur, mode, offset
by_id = {l["id"]: l for l in lines}
for l in lines:
    sid = l["id"]
    if sid in SKIP:
        continue
    span = SPAN.get(sid, [sid])
    a = 0.0 if sid == SCRIPT[0]["id"] else by_id[span[0]]["start"]
    pieces.append({"clip": VISUALS[sid], "start": a, "dur": 0, "mode": "hold", "offset": 0})
pieces.sort(key=lambda p: p["start"])
for i in range(len(pieces) - 1):
    pieces[i]["dur"] = pieces[i + 1]["start"] - pieces[i]["start"]
pieces[-1]["dur"] = end_total - pieces[-1]["start"]
print(f"Timeline: {end_total:.1f}s, {len(pieces)} shots")

# ---------------------------------------------------------------- video
# Render every graphic at exactly its length (the replays fit their recorded data to the narration).
durs = {p["clip"]: round(p["dur"] + .2, 2) for p in pieces}
json.dump(durs, open(os.path.join(HERE, "durs.json"), "w"))
if "--no-render" not in sys.argv:
    run(["node", os.path.join(HERE, "render.js")])
cut_files = []
for i, p in enumerate(pieces):
    f = os.path.join(WORK, f"shot{i:03d}.mp4")
    run(["ffmpeg", "-v", "error", "-y", "-i", clip(p["clip"]), "-vf", f"tpad=stop_mode=clone:stop_duration=1,fps={FPS},format=yuv420p",
         "-t", f"{p['dur']:.3f}", "-an", "-c:v", "libx264", "-preset", "veryfast", "-crf", "16", "-r", str(FPS), f])
    cut_files.append(f)
with open(os.path.join(WORK, "shots.txt"), "w") as fh:
    fh.writelines(f"file '{os.path.basename(x)}'\n" for x in cut_files)
silent = os.path.join(WORK, "video.mp4")
run(["ffmpeg", "-v", "error", "-y", "-f", "concat", "-safe", "0", "-i", os.path.join(WORK, "shots.txt"), "-c", "copy", silent])

# ---------------------------------------------------------------- audio
n = int((end_total + 1) * SR)
voice = np.zeros(n); fx = np.zeros(n)


def load_audio(path):
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", path, "-f", "f32le", "-ac", "1", "-ar", str(SR), "-"],
                         capture_output=True, check=True).stdout
    return np.frombuffer(raw, dtype=np.float32).astype(np.float64)


def place(buf, at, sig, gain=1.0):
    i = int(at * SR)
    if i < 0:
        sig = sig[-i:]; i = 0
    if i >= len(buf):
        return
    sig = sig[: len(buf) - i]
    buf[i: i + len(sig)] += sig * gain


for st, l in voice_at:
    if l["voiced"]:
        place(voice, st, load_audio(vo_path(l["id"])))
sfx_cache = {}
def sfx(name):
    if name not in sfx_cache:
        sfx_cache[name] = load_audio(os.path.join(HERE, "sfx", name + ".wav"))
    return sfx_cache[name]

for i, p in enumerate(pieces):
    if p["clip"].startswith("ch"):
        for at, name, g in CHAPTER_SFX:
            place(fx, p["start"] + at, sfx(name), g)
    elif i > 0:
        place(fx, p["start"] - .12, sfx("whoosh_soft"), .3)
    events_for = SFX.get(p["clip"], [])
    for at, name, g in events_for:
        rel = at - p["offset"]
        if 0 <= rel < p["dur"]:
            place(fx, p["start"] + rel, sfx(name), g)

# Music: a different song for each part, crossfaded over 2 seconds where parts meet; generated to length.
XF = 2.0
bounds = [0.0] + [by_id[sid]["start"] - .4 for sid, _ in MUSIC[1:]] + [end_total + 1]
mus = np.zeros(n)
for k, (sid, style) in enumerate(MUSIC):
    a = max(0.0, bounds[k] - XF / 2)
    b = bounds[k + 1] + (XF / 2 if k < len(MUSIC) - 1 else 0)
    wav = os.path.join(WORK, f"music-{k}-{style}.wav")
    subprocess.run(["python", os.path.join(HERE, "music2.py"), style, f"{b - a:.2f}", wav], check=True)
    seg = load_audio(wav)
    m = len(seg); fx_len = int(XF * SR)
    env = np.ones(m)
    if k > 0:
        env[:fx_len] = np.sin(np.linspace(0, np.pi / 2, fx_len)) ** 2
    if k < len(MUSIC) - 1:
        env[-fx_len:] = np.cos(np.linspace(0, np.pi / 2, fx_len)) ** 2
    place(mus, a, seg * env)
win = int(.03 * SR)
env = np.sqrt(np.convolve(voice ** 2, np.ones(win) / win, mode="same"))
talking = (env > .01).astype(float)
# Smooth: duck quickly (80 ms) and come back up slowly (600 ms)
sm = np.zeros(n); a_up, a_dn = np.exp(-1 / (.08 * SR)), np.exp(-1 / (1.1 * SR)); v = 0.0
for j in range(0, n, 64):
    target = talking[j]
    coef = a_up if target > v else a_dn
    v = target + (v - target) * coef ** 64
    sm[j: j + 64] = v
music_gain = .22 - .15 * sm   # about -10 dB under the voice, back up gently between lines
mix = voice * 1.0 + mus * music_gain + fx
mix /= max(1e-9, np.abs(mix).max() / .89)
pcm = (np.clip(mix, -1, 1) * 32767).astype(np.int16)
mix_wav = os.path.join(WORK, "mix.wav")
with wave.open(mix_wav, "wb") as w:
    w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR); w.writeframes(pcm.tobytes())

# ---------------------------------------------------------------- captions (the word being said lights up)


def caption_words(line):
    """The words to show for a line: the script's spelling, on Whisper's timing. Whisper is only trusted for timing and for
    numbers it wrote as digits ("seventy-seven dollars" -> "$77"); anything it misheard takes the script's word."""
    ws = []
    for w in line["words"]:  # join Whisper's split tokens: "high" "-performance", "$77" ".17"
        tok = w["w"].strip()
        if ws and (tok.startswith("-") or (tok.startswith(".") and ws[-1]["w"][-1:].isdigit())):
            ws[-1] = {"w": ws[-1]["w"] + tok, "s": ws[-1]["s"], "e": w["e"]}
        elif tok:
            ws.append({"w": tok, "s": w["s"], "e": w["e"]})
    script = line["text"].split()
    norm = lambda x: re.sub(r"[^a-z0-9]", "", x.lower())
    a = [norm(w["w"]) for w in ws]
    b = [norm(x) for x in script]
    out = []
    for op, i1, i2, j1, j2 in difflib.SequenceMatcher(None, a, b, autojunk=False).get_opcodes():
        if op == "equal":
            out += [{"w": script[j1 + k], "s": ws[i1 + k]["s"], "e": ws[i1 + k]["e"]} for k in range(i2 - i1)]
        elif op == "replace":
            if any(re.search(r"\d", ws[i]["w"]) for i in range(i1, i2)):
                out += ws[i1:i2]  # a number Whisper wrote as digits: show the digits
            else:
                s0, e0 = ws[i1]["s"], ws[i2 - 1]["e"]
                n = j2 - j1
                out += [{"w": script[j1 + k], "s": s0 + (e0 - s0) * k / n, "e": s0 + (e0 - s0) * (k + 1) / n} for k in range(n)]
        elif op == "insert":  # script words Whisper didn't hear: share the time around them
            prev_e = out[-1]["e"] if out else (ws[0]["s"] if ws else 0)
            next_s = ws[i1]["s"] if i1 < len(ws) else prev_e + .3 * (j2 - j1)
            n = j2 - j1
            out += [{"w": script[j1 + k], "s": prev_e + (next_s - prev_e) * k / n, "e": prev_e + (next_s - prev_e) * (k + 1) / n} for k in range(n)]
        # "delete": words Whisper heard that aren't in the script are left out
    return out

def ass_time(x):
    cs = int(round(x * 100)); h, cs = divmod(cs, 360000); m, cs = divmod(cs, 6000); s, cs = divmod(cs, 100)
    return f"{h}:{m:02d}:{s:02d}.{cs:02d}"

ass = ["[Script Info]", "ScriptType: v4.00+", "PlayResX: 1920", "PlayResY: 1080", "WrapStyle: 0", "",
       "[V4+ Styles]",
       "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
       "Style: Cap,Segoe UI,56,&H00FFFFFF,&H00FFFFFF,&H50080C0A,&H00000000,-1,0,0,0,100,100,0,0,3,14,0,2,120,120,54,1", "",
       "[Events]", "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text"]
for st, l in voice_at:
    ws = caption_words(l)
    if not ws:
        continue
    chunks, cur = [], []
    for j, w in enumerate(ws):
        cur.append(w)
        nxt = ws[j + 1] if j + 1 < len(ws) else None
        if len(cur) >= 6 or not nxt or w["w"][-1:] in ".?!," or (nxt["s"] - w["e"] > .35):
            chunks.append(cur); cur = []
    for ci, ch in enumerate(chunks):
        end_chunk = (chunks[ci + 1][0]["s"] if ci + 1 < len(chunks) else ch[-1]["e"] + .3)
        for wi, w in enumerate(ch):
            a = st + w["s"]
            b = st + (ch[wi + 1]["s"] if wi + 1 < len(ch) else end_chunk)
            text = " ".join(("{\\c&H7BEAA6&}" + x["w"] + "{\\c&HFFFFFF&}") if k == wi else x["w"] for k, x in enumerate(ch))
            ass.append(f"Dialogue: 0,{ass_time(a)},{ass_time(b)},Cap,,0,0,0,,{text}")
cap = os.path.join(WORK, "captions.ass")
open(cap, "w", encoding="utf-8").write("\n".join(ass) + "\n")

# ---------------------------------------------------------------- final
final = os.path.join(OUT, "Tree-Host-Stress-Test.mp4")
tmp_final = os.path.join(WORK, "final-tmp.mp4")
cap_filter = "subtitles=captions.ass"
# Loudness to YouTube's -14 LUFS: measure first, then correct precisely (two-pass loudnorm).
meas = subprocess.run(["ffmpeg", "-hide_banner", "-i", mix_wav, "-af", "loudnorm=I=-14:TP=-1.5:LRA=11:print_format=json", "-f", "null", "-"],
                      capture_output=True, text=True).stderr
m = json.loads(meas[meas.rindex("{"): meas.rindex("}") + 1])
norm = (f"loudnorm=I=-14:TP=-1.5:LRA=11:measured_I={m['input_i']}:measured_TP={m['input_tp']}:measured_LRA={m['input_lra']}"
        f":measured_thresh={m['input_thresh']}:offset={m['target_offset']}:linear=true")
subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", "video.mp4", "-i", "mix.wav", "-vf", cap_filter,
                "-af", norm, "-c:v", "libx264", "-preset", "slow", "-crf", "19", "-pix_fmt", "yuv420p",
                "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-movflags", "+faststart", "-shortest", tmp_final], cwd=WORK, check=True)
os.replace(tmp_final, final)  # only appears once it is complete
def ts(x): return f"{int(x // 60)}:{int(x % 60):02d}"
marks = [("a01", "10,000 players?"), ("b01", "The test machine"), ("b04", "How the simulated players work"), ("b08", "The rules and TPS"),
         ("c01", "The test: 0 to 500 players"), ("d01", "The crash"), ("e01", "Results: the honest answer"), ("f01", "Try Tree Host")]
chap = []
for sid, label in marks:
    at = 0.0 if sid == "a01" else by_id[sid]["start"]
    if not chap or at - chap[-1][0] >= 10:
        chap.append((at, label))
NL = chr(10)
open(os.path.join(OUT, "youtube.txt"), "w", encoding="utf-8").write(NL.join([
    "Title options (A/B test):",
    "1. I Tried to Fit 10,000 Players on My Minecraft Server. It Crashed.",
    "2. How Many Players Can My Home PC Minecraft Server Handle? (Real Test)",
    "3. I Stress-Tested My Minecraft Hosting Startup Until It Broke",
    "",
    "Description:",
    "I'm building Tree Host, a Minecraft server host, and before it launches I wanted to know where it breaks. "
    "So I wrote simulated players and flooded a Paper 1.21.4 server on my home PC (Intel i7-6700, 4 cores, 32 GB), "
    "in stages: 100, 250, 400, 500. 250 players held a perfect 20 TPS. At 400 it lagged badly. And when 750 players "
    "left at once, the server froze for a full minute and Paper's watchdog shut it down.",
    "",
    "How it was tested: the simulated players join like real 1.21.4 clients and stay connected (they answer keep-alives "
    "and receive chunks), but they don't move, chat, break blocks or render. They ran on the same PC as the server. "
    "So this measures connected players on a 10-year-old desktop, not a busy survival server on server hardware. "
    "Every number in the video comes from the recorded test runs.",
    "",
    "Try the demo: https://demo.treehost.online",
    "Help Tree Host launch: https://demo.treehost.online/donate",
    "Discord: https://discord.gg/a37pbwajKd",
    "Twitch: [your Twitch link]",
    "",
    "Chapters",
    *[f"{ts(a)} {b}" for a, b in chap],
    "",
    "Narration: AI voice (said in the video).",
    "",
    "#minecraft #minecraftserver #stresstest #serverhosting #buildinpublic",
    "",
    "Tags: minecraft server stress test, minecraft server hosting, how many players can a minecraft server handle, "
    "paper minecraft, minecraft tps, minecraft lag, minecraft bots, minecraft 1.21.4, tree host, treehost, devlog, indie dev",
    "",
]))
print(f"Done: {final}  ({ts(end_total)})")
