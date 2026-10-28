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


# ---------------------------------------------------------------- the edit plan (plan_long.py)
exec(open(os.path.join(HERE, "plan_long.py"), encoding="utf-8").read())


# ---------------------------------------------------------------- narration and timing
def vo_path(sid): return os.path.join(HERE, "vo", sid + ".mp3")


lines = []
for s in SCRIPT:
    p = vo_path(s["id"])
    ok = os.path.exists(p)
    dur = probe(p) if ok else len(s["text"].split()) / 3.6
    words = json.load(open(p[:-4] + ".words.json")) if ok and os.path.exists(p[:-4] + ".words.json") else []
    lines.append({**s, "dur": dur, "voiced": ok, "words": words})
missing = [l["id"] for l in lines if not l["voiced"]]
if missing and not DRAFT:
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

# ---------------------------------------------------------------- video (video_long.py)
by_id = {l["id"]: l for l in lines}
exec(open(os.path.join(HERE, "video_long.py"), encoding="utf-8").read())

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
    if p.get("chapter"):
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
       "Style: Cap,Segoe UI,56,&H00FFFFFF,&H00FFFFFF,&H50080C0A,&H00000000,-1,0,0,0,100,100,0,0,3,14,0,2,120,120,54,1",
       "Style: CapTop,Segoe UI,50,&H00FFFFFF,&H00FFFFFF,&H50080C0A,&H00000000,-1,0,0,0,100,100,0,0,3,12,0,8,380,380,46,1", "",
       "[Events]", "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text"]
for li, (st, l) in enumerate(voice_at):
    ws = caption_words(l)
    if not ws:
        continue
    next_start = voice_at[li + 1][0] - st - .05 if li + 1 < len(voice_at) else 1e9  # never overlap the next line's caption
    chunks, cur = [], []
    for j, w in enumerate(ws):
        cur.append(w)
        nxt = ws[j + 1] if j + 1 < len(ws) else None
        if len(cur) >= 6 or not nxt or w["w"][-1:] in ".?!," or (nxt["s"] - w["e"] > .35):
            chunks.append(cur); cur = []
    for ci, ch in enumerate(chunks):
        end_chunk = (chunks[ci + 1][0]["s"] if ci + 1 < len(chunks) else min(ch[-1]["e"] + .3, next_start))
        for wi, w in enumerate(ch):
            a = st + w["s"]
            b = st + (ch[wi + 1]["s"] if wi + 1 < len(ch) else end_chunk)
            text = " ".join(("{\\c&H7BEAA6&}" + x["w"] + "{\\c&HFFFFFF&}") if k == wi else x["w"] for k, x in enumerate(ch))
            style = "CapTop" if visual_at(a)["clip"] in TOP_CAPTIONS else "Cap"
            ass.append(f"Dialogue: 0,{ass_time(a)},{ass_time(b)},{style},,0,0,0,,{text}")
cap = os.path.join(WORK, "captions.ass")
open(cap, "w", encoding="utf-8").write("\n".join(ass) + "\n")

# ---------------------------------------------------------------- checks: talking the whole way through, 15-20 minutes
gaps = [(voice_at[i + 1][0] - (st + l["dur"]), l["id"]) for i, (st, l) in enumerate(voice_at[:-1])]
longest = max(gaps) if gaps else (0, "")
print(f"Length {int(end_total // 60)}:{int(end_total % 60):02d}; longest pause between lines {longest[0]:.2f}s (after {longest[1]})")
if not DRAFT:
    assert 15 * 60 <= end_total <= 20 * 60, f"video is {end_total / 60:.1f} minutes: it must be 15-20"
    assert longest[0] <= 2.0, f"a {longest[0]:.1f}s gap without talking after {longest[1]}"
    quiet = [l["id"] for l in lines if l["dur"] < .8]
    assert not quiet, f"lines with (almost) no audio: {quiet}"

# ---------------------------------------------------------------- final
final = os.path.join(OUT, "Tree-Host-Stress-Test-DRAFT.mp4" if DRAFT else "Tree-Host-Stress-Test.mp4")
tmp_final = os.path.join(WORK, "final-tmp.mp4")
cap_filter = "subtitles=captions.ass"
# Loudness to YouTube's -14 LUFS: measure first, then correct precisely (two-pass loudnorm).
meas = subprocess.run(["ffmpeg", "-hide_banner", "-i", mix_wav, "-af", "loudnorm=I=-14:TP=-1.5:LRA=11:print_format=json", "-f", "null", "-"],
                      capture_output=True, text=True).stderr
m = json.loads(meas[meas.rindex("{"): meas.rindex("}") + 1])
norm = (f"loudnorm=I=-14:TP=-1.5:LRA=11:measured_I={m['input_i']}:measured_TP={m['input_tp']}:measured_LRA={m['input_lra']}"
        f":measured_thresh={m['input_thresh']}:offset={m['target_offset']}:linear=true")
# Chapter cards: fade in just after each chapter starts, out 3.5 s later; captions on top of everything
ins, chains, last = [], [], "0:v"
for k, (sid, title, _) in enumerate([c for c in CHAPTERS if c[0] != SCRIPT[0]["id"]]):
    png = os.path.join(CLIPS, "overlays", f"chapter-{sid}.png")
    if not os.path.exists(png):
        continue
    t0 = by_id[sid]["start"] + .3
    ins += ["-loop", "1", "-t", f"{t0 + 4.5:.2f}", "-i", png]
    idx = 2 + len(ins) // 6 - 1
    chains.append(f"[{idx}:v]format=rgba,fade=in:st={t0:.2f}:d=0.4:alpha=1,fade=out:st={t0 + 3.5:.2f}:d=0.5:alpha=1[o{k}];"
                  f"[{last}][o{k}]overlay=0:0:enable='between(t,{t0:.2f},{t0 + 4.1:.2f})'[v{k}]")
    last = f"v{k}"
fc = ";".join(chains) + (";" if chains else "") + f"[{last}]subtitles=captions.ass[vout]"
subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", "video.mp4", "-i", "mix.wav", *ins, "-filter_complex", fc, "-map", "[vout]", "-map", "1:a",
                "-af", norm, "-c:v", "libx264", "-preset", "slow", "-crf", "19", "-pix_fmt", "yuv420p",
                "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-movflags", "+faststart", "-shortest", tmp_final], cwd=WORK, check=True)
os.replace(tmp_final, final)  # only appears once it is complete
def ts(x): return f"{int(x // 60)}:{int(x % 60):02d}"
chap = [(0.0, "Cold open: the crash")]
for sid, _, label in CHAPTERS:
    if label:
        chap.append((by_id[sid]["start"], label))
NL = chr(10)
open(os.path.join(OUT, "youtube.txt"), "w", encoding="utf-8").write(NL.join([
    "Title options (A/B test):",
    "1. I Tried to Stress-Test My Minecraft Hosting Startup With 10,000 Simulated Players",
    "2. I Tried to Fit 10,000 Players on My Minecraft Server. It Crashed.",
    "3. How Many Players Can a Minecraft Server Really Handle? (Real Test, Real Numbers)",
    "",
    "Description:",
    "I'm building Tree Host, a Minecraft server host, and before it launches I wanted to know where it breaks. "
    "So I wrote my own simulated players and ran five real tests on my home PC (Intel i7-6700 from 2015, 4 cores, 32 GB) "
    "with Paper 1.21.4. Here's what happened.",
    "",
    "Results (simulated players, this PC):",
    "- Full server (8 GB, view distance 10): 250 players at a perfect 20 TPS. 400 lagged (TPS ~13), 500 was barely playable.",
    "- View distance 6: about 15-20% less work per tick under heavy load, but the same playable limit.",
    "- Oak plan limits (2 cores, 4 GB): 150 players at 20 TPS.",
    "- Sapling plan limits (1 core, 2 GB): 100 players at ~20 TPS.",
    "- Run 1 crashed: 750 players left at once, the server froze for a full minute, and Paper's watchdog shut it down. Fixed.",
    "- Timed demo: create a server to a player joining in 3:06 (first start generates the world), restart in 1:20.",
    "",
    "How it was tested: the simulated players join like real 1.21.4 clients and stay connected (they answer keep-alives "
    "and receive chunks), but they don't move, chat, break blocks or render. They ran on the same PC as the server. "
    "Each stage was held for one minute and measured every five seconds. So this is a pre-launch test of a "
    "development setup, not a promise of production capacity. Real players are much heavier than bots standing still.",
    "",
    "Thanks to the Reddit commenter who suggested the timed demo and showing specs, disconnects and test duration.",
    "",
    "We're looking for funding and infrastructure partners (server credits, discounted dedicated servers, partnerships) "
    "to get Tree Host onto its real launch server. If that's you, get in touch on Discord.",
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
    "Pinned comment:",
    "This was a simulated-player test on my development setup, not real players, and not a promise of what the launch "
    "server will handle. All the numbers are in the description. What would you need to see before you'd trust Tree Host "
    "with your own server? Your answers decide the next test.",
    "",
    "Tags: minecraft server stress test, minecraft server hosting, how many players can a minecraft server handle, "
    "paper minecraft, minecraft tps, minecraft lag, minecraft bots, minecraft 1.21.4, tree host, treehost, devlog, indie dev",
    "",
]))
print(f"Done: {final}  ({ts(end_total)})")
