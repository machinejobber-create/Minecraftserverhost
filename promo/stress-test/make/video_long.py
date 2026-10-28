# The long version's picture: exec'd by build.py after the timeline is laid out (uses lines, by_id, end_total, ...).
FONT = "C\\:/Windows/Fonts/segoeuib.ttf"
pieces = []          # clip, kind, start (timeline), dur, a, b, chapter
for l in lines:
    sid = l["id"]
    if sid in SKIP:
        continue
    span = SPAN.get(sid, [sid])
    a0 = 0.0 if sid == SCRIPT[0]["id"] else by_id[span[0]]["start"]
    b0 = end_total if sid == SCRIPT[-1]["id"] else by_id[span[-1]]["end"]
    tt, plan = a0, VISUALS[sid]
    for i, (kind, name, share, a, b) in enumerate(plan):
        d = (b0 - a0) * share if i < len(plan) - 1 else b0 - tt
        pieces.append({"clip": name, "kind": kind, "start": tt, "dur": d, "a": a, "b": b, "offset": 0, "chapter": sid in CHAPTER_IDS and i == 0 and sid != SCRIPT[0]["id"]})
        tt += d
pieces.sort(key=lambda p: p["start"])
pieces[0]["start"] = 0.0
for i in range(len(pieces) - 1):
    pieces[i]["dur"] = pieces[i + 1]["start"] - pieces[i]["start"]
pieces[-1]["dur"] = end_total - pieces[-1]["start"]
print(f"Timeline: {end_total:.1f}s ({int(end_total // 60)}:{int(end_total % 60):02d}), {len(pieces)} shots")

# Graphics are rendered at exactly their length (the replays fit their recorded data to the narration)
durs = {p["clip"]: round(p["dur"] + .2, 2) for p in pieces if p["kind"] == "g"}
json.dump(durs, open(os.path.join(HERE, "durs.json"), "w"))
if "--no-render" not in sys.argv:
    only = [x for x in sys.argv if x.startswith("st-")]
    run(["node", os.path.join(HERE, "render.js"), *only] if only else ["node", os.path.join(HERE, "render.js"), *sorted(durs), "overlays"])
cut_files = []
for i, p in enumerate(pieces):
    f = os.path.join(WORK, f"shot{i:03d}.mp4")
    d = p["dur"]
    if p["kind"] == "g":
        # A slow push-in (3%) keeps every graphic gently moving; supersampled so it doesn't wobble
        n = max(1, int(d * FPS))
        vf = (f"tpad=stop_mode=clone:stop_duration=2,scale=3840:2160:flags=lanczos,"
              f"zoompan=z='1+0.03*on/{n}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=1:s=1920x1080:fps={FPS},format=yuv420p")
        args = ["-i", clip(p["clip"])]
    elif p["kind"] == "seg":
        avail = p["b"] - p["a"]
        speed = max(.7, avail / d)
        vf = f"setpts=(PTS-STARTPTS)/{speed:.4f},tpad=stop_mode=clone:stop_duration={d + 1:.2f},fps={FPS},format=yuv420p"
        if speed >= 1.4:
            vf += (f",drawbox=x=40:y=ih-114:w=330:h=74:color=0x09120D@0.92:t=fill,"
                   f"drawtext=fontfile='{FONT}':text='FAST-FORWARD  {speed:.0f}x':x=62:y=h-94:fontsize=32:fontcolor=0x7BEAA6")
        args = ["-ss", f"{p['a']:.3f}", "-i", clip(p["clip"])]
    else:  # clip: whole real clip, sped up or slowed a little to fit
        length = probe(clip(p["clip"]))
        speed = max(.7, min(1.6, length / d))
        vf = f"setpts=(PTS-STARTPTS)/{speed:.4f},tpad=stop_mode=clone:stop_duration={d + 1:.2f},fps={FPS},scale=1920:1080,format=yuv420p"
        args = ["-i", clip(p["clip"])]
    run(["ffmpeg", "-v", "error", "-y", *args, "-vf", vf, "-t", f"{d:.3f}", "-an", "-c:v", "libx264", "-preset", "veryfast", "-crf", "16", "-r", str(FPS), f])
    cut_files.append(f)
    print(f"  shot {i + 1}/{len(pieces)} {p['clip']} {d:.1f}s", flush=True)
with open(os.path.join(WORK, "shots.txt"), "w") as fh:
    fh.writelines(f"file '{os.path.basename(x)}'\n" for x in cut_files)
silent = os.path.join(WORK, "video.mp4")
run(["ffmpeg", "-v", "error", "-y", "-f", "concat", "-safe", "0", "-i", os.path.join(WORK, "shots.txt"), "-c", "copy", silent])


def visual_at(t):
    cur = pieces[0]
    for p in pieces:
        if p["start"] <= t:
            cur = p
    return cur
