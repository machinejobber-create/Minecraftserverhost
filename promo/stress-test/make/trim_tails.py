"""Cuts anything the voice model added after a line's last scripted word (a stray word or syllable at the end of a
take), using Whisper's word timings.   SCRIPT_FILE / VO_DIR as in check_vo.py.   python trim_tails.py
"""
import json, os, re, subprocess

HERE = os.path.dirname(os.path.abspath(__file__))
VO = os.path.join(HERE, os.environ.get("VO_DIR", "vo"))
script = json.load(open(os.path.join(HERE, os.environ.get("SCRIPT_FILE", "script.json")), encoding="utf-8"))
norm = lambda x: re.sub(r"[^a-z0-9]", "", x.lower())
NUMBERY = re.compile(r"^(zero|one|two|three|four|five|six|seven|eight|nine|ten|\d+)$")

for line in script:
    mp3 = os.path.join(VO, line["id"] + ".mp3")
    wj = mp3[:-4] + ".words.json"
    if not os.path.exists(wj):
        continue
    words = json.load(open(wj))
    want = [norm(w) for w in line["text"].split() if norm(w)]
    last = want[-1]
    # The scripted ending as Whisper writes it: the last word, or (for numbers) a digit.
    hits = [i for i, w in enumerate(words) if norm(w["w"]) == last or (NUMBERY.match(last) and NUMBERY.match(norm(w["w"]) or "x"))]
    if not hits:
        continue
    end_i = hits[-1]
    # A number at the very end ("zero") can repeat as junk ("0"): keep the first match that closes the sentence.
    for i in hits:
        if words[i]["w"].strip()[-1:] in ".!?":
            end_i = i
            break
    extra = words[end_i + 1:]
    if not extra:
        continue
    # Cut only in real silence between the last scripted word and the junk (Whisper's word ends are often early).
    import numpy as np
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", mp3, "-f", "f32le", "-ac", "1", "-ar", "16000", "-"], capture_output=True, check=True).stdout
    a = np.frombuffer(raw, dtype=np.float32)
    lo, hi = int(words[end_i]["e"] * 16000), int((extra[0]["s"] + 0.25) * 16000)
    win = 320  # 20 ms
    energy = [(float(np.sqrt(np.mean(a[i:i + win] ** 2))), i) for i in range(lo, max(lo + win, hi - win), win // 2)]
    quiet = [(e, i) for e, i in energy if e < 0.004]
    if not quiet:
        print(f"{line['id']}: junk '{' '.join(w['w'] for w in extra)}' but no clean gap to cut: make this line again")
        continue
    # the start of the longest quiet run
    runs, cur = [], [quiet[0]]
    for q in quiet[1:]:
        if q[1] - cur[-1][1] <= win // 2: cur.append(q)
        else: runs.append(cur); cur = [q]
    runs.append(cur)
    best = max(runs, key=len)
    cut = best[0][1] / 16000 + 0.06
    tmp = mp3[:-4] + ".trim.mp3"
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", mp3, "-t", f"{cut:.3f}", "-af", "afade=t=out:st=%.3f:d=0.08" % max(0, cut - 0.08),
                    "-c:a", "libmp3lame", "-q:a", "1", tmp], check=True)
    os.replace(tmp, mp3)
    json.dump(words[: end_i + 1], open(wj, "w"))
    print(f"{line['id']}: cut '{' '.join(w['w'] for w in extra)}' after {cut:.2f}s")
print("tails checked")
