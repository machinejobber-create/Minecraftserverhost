"""Checks each narrated line against the script using its Whisper transcript, and deletes takes that went wrong
(extra words or gibberish at the end, repeated sentences), so narrate.py makes them again.

    python check_vo.py          -> prints the bad lines and deletes their audio; exit code 1 if any were bad
"""
import json, os, re, sys

HERE = os.path.dirname(os.path.abspath(__file__))
# SCRIPT_FILE / VO_DIR pick another script (the Short uses short-script.json and vo-short).
VO = os.path.join(HERE, os.environ.get("VO_DIR", "vo"))
script = json.load(open(os.path.join(HERE, os.environ.get("SCRIPT_FILE", "script.json")), encoding="utf-8"))

# Number words (Whisper writes "seventy-seven dollars" as "$77"), ignored where they can't be compared.
NUMWORDS = set("zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen "
               "eighteen nineteen twenty thirty forty fifty sixty seventy eighty ninety hundred thousand dollar dollars cents "
               "and a gigabyte gigabytes point gigahertz percent".split())
NUM = {"zero": "0", "one": "1", "two": "2", "three": "3", "four": "4", "six": "6", "nine": "9", "ten": "10", "thirty": "30"}


def words(text):
    text = text.lower().replace("-", " ")
    return [NUM.get(w, w) for w in re.findall(r"[a-z0-9']+", text)]


bad = []
for line in script:
    wpath = os.path.join(VO, line["id"] + ".words.json")
    if not os.path.exists(wpath):
        bad.append(line["id"])  # no take yet (or narration failed): not good
        print(f"{line['id']}: no narration yet")
        continue
    said = words(" ".join(w["w"] for w in json.load(open(wpath))))
    want = words(line["text"])
    problems = []
    # Spoken numbers become digits in the transcript ("seventy-seven dollars" -> "$77"), so allow it to be shorter,
    # never much longer.
    if len(said) > len(want) * 1.12 + 2:
        problems.append(f"too long ({len(said)} words for {len(want)})")
    # The take must end on the script's last words, not on something made up.
    tail_want = [w for w in want[-3:] if not w.isdigit() and w not in NUMWORDS]
    ends_ok = any(w in said[-4:] for w in tail_want[-2:]) if tail_want else (said and said[-1][:1].isdigit())
    if not ends_ok:
        problems.append(f"ends with '{' '.join(said[-3:])}' instead of '{' '.join(want[-3:])}'")
    # Anything after the scripted ending is junk the model added ("...from zero. 0 drawer.").
    last = want[-1]
    pos = [i for i, w in enumerate(said) if w == last or (last in NUMWORDS and w[:1].isdigit())]
    if pos and len(said) - 1 - pos[-1] >= 1 and said[pos[-1] + 1:] != [last]:
        first_end = next((i for i in pos), pos[-1])
        if len(said) - 1 - first_end >= 1 and not all(w == last for w in said[first_end + 1:]):
            problems.append(f"extra words after the ending: '{' '.join(said[first_end + 1:])}'")
    # Words the script doesn't have (gibberish anywhere in the line). A few are normal: Whisper mishears names.
    vocab = set(want) | NUMWORDS
    extra = [w for w in said if w not in vocab and not w[:1].isdigit()]
    if len(extra) > 4:
        problems.append(f"{len(extra)} words not in the script: {' '.join(extra[:10])}")
    # A sentence said twice
    text = " ".join(said)
    for k in range(6, 3, -1):
        grams = [" ".join(said[i:i + k]) for i in range(len(said) - k + 1)]
        dup = {g for g in grams if grams.count(g) > 1 and g not in " ".join(want)}
        if dup:
            problems.append(f"repeats '{sorted(dup)[0]}'"); break
    if problems:
        bad.append(line["id"])
        print(f"{line['id']}: {'; '.join(problems)}\n    said: {' '.join(said)}")
        for ext in (".mp3", ".words.json"):
            f = os.path.join(VO, line["id"] + ext)
            if os.path.exists(f) and "--dry" not in sys.argv:
                os.remove(f)
print(f"{len(bad)} bad take(s)" + (f": {', '.join(bad)}" if bad else ", all lines match the script"))
sys.exit(1 if bad else 0)
