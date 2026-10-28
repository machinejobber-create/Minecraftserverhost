# The long version's edit plan: imported by build.py (exec'd in its namespace).
SCRIPT = json.load(open(os.path.join(HERE, "script.json"), encoding="utf-8"))
DRAFT = "--draft" in sys.argv  # lines not narrated yet: timed from word count and silent, to check the edit early
if DRAFT and os.environ.get("DRAFT_UPTO"):  # a short test build: only the lines up to this id
    SCRIPT = SCRIPT[: [l["id"] for l in SCRIPT].index(os.environ["DRAFT_UPTO"]) + 1]

# Chapters: a lower-third card when each starts, a riser + impact, and the YouTube chapter list.
CHAPTERS = [("o01", "Cold open", None), ("i01", "What Tree Host is", "What Tree Host is"), ("t01", "Timed demo", "Timed demo: create, join, restart"),
            ("s01", "The test machine", "The test machine"), ("b01", "The simulated players", "How the simulated players work"),
            ("r01", "The test, stage by stage", "The test: 0 to 500 players"), ("c01", "The crash", "The crash"),
            ("v01", "What I changed", "What I changed: view distance"), ("p01", "Real plans", "What a real Tree Host plan holds"),
            ("m01", "What it means", "What it all means"), ("l01", "The road to launch", "The road to launch"), ("e01", "Your turn", "Your turn")]
CHAPTERS = [c for c in CHAPTERS if c[0] in {l["id"] for l in SCRIPT}]
CHAPTER_IDS = {c[0] for c in CHAPTERS}
_ids = [l["id"] for l in SCRIPT]
CHAPTER_END = {_ids[_ids.index(c) - 1] for c in CHAPTER_IDS if c != _ids[0]}  # a longer pause before each chapter
MUSIC_ALL = [("o01", "tension"), ("i01", "dawn"), ("t01", "chillhop"), ("s01", "warm"), ("r01", "pluck"), ("c01", "tension"), ("v01", "chillhop"),
         ("p01", "warm"), ("m01", "dawn"), ("l01", "warm"), ("e01", "dawn")]
MUSIC = [m for m in MUSIC_ALL if m[0] in {l["id"] for l in SCRIPT}]

# What's on screen for each line: (kind, name, share, a, b)
#   g    = a graphic from stscenes*.js, rendered to exactly its length
#   clip = existing real footage (clips/<name>.mp4), sped up or slowed a little to fit
#   seg  = a stretch [a, b] seconds of real footage, sped up to fit (with a fast-forward badge)
G = lambda n: [("g", n, 1, 0, 0)]
VISUALS = {
    "o01": G("st-cold"), "o02": G("st-title"), "o03": G("st-chapters"),
    "i01": [("clip", "17-site-tree-host-home", .55, 0, 0), ("clip", "22-dashboard-tour", .45, 0, 0)],
    "i02": G("st-homepc"), "i03": G("st-why"), "i04": G("st-ai"), "i05": G("st-simulated"), "i06": G("st-reddit"),
    "t01": [("seg", "timed-demo", 1, 0, 12.5)], "t02": [("seg", "timed-demo", 1, 11.5, 69.8)], "t03": [("seg", "timed-demo", 1, 69.8, 196.2)],
    "t04": [("seg", "timed-demo", 1, 195.0, 211.5)], "t05": [("seg", "timed-demo", 1, 211.5, 293.0)], "t05b": [("seg", "timed-demo", 1, 289.0, 298.2)],
    "t06": G("st-cost"),
    "s01": G("st-pc"), "s02": G("st-cpucmp"), "s03": G("st-paper"), "s04": G("st-metrics"), "s05": G("st-tps"),
    "s06b": [("clip", "06-tick-loop-one-thread", 1, 0, 0)], "s07": G("st-safety"), "s07b": G("st-settings"),
    "b01": G("st-botlibs"), "b02": G("st-bot"), "b04": G("st-dont"), "b05": G("st-samepc"), "b06": G("st-stages"),
    "r01": G("st-run0"), "r03": G("st-run100"), "r05": G("st-run250"), "r07": G("st-run400"), "r09": G("st-run500"),
    "r11": G("st-results"), "r11b": G("st-duration"),
    "c01": G("st-rule"), "c02": G("st-crash1"), "c03": G("st-crash2"), "c06": G("st-crash3"), "c08": G("st-fix"), "c09": G("st-friday"),
    "v01": G("st-viewdist"), "v02": G("st-vdcmp"), "v04": G("st-tradeoff"),
    "p01": G("st-containers"), "p02": G("st-sapling"), "p03": G("st-oak"), "p04": G("st-planlimits"), "p05": G("st-planpages"), "p06": G("st-note"),
    "m01": G("st-allruns"), "m02": G("st-caveats"), "m03": G("st-tug"), "m04": G("st-measured"), "m04b": G("st-tips"), "m05": G("st-proxy"),
    "l01": G("st-roadmap"), "l03": G("st-fund"), "l04": G("st-partners"), "l05": G("st-open"),
    "e01": G("st-trust"), "e02": G("st-end"), "e02b": G("st-recap"), "e03": G("st-sub"),
}
# One visual across several lines
SPAN = {"s05": ["s05", "s06"], "b02": ["b02", "b03"], "r01": ["r01", "r02"], "r03": ["r03", "r04"], "r05": ["r05", "r06", "r06b"],
        "r07": ["r07", "r07b", "r08"], "r09": ["r09", "r10"], "c03": ["c03", "c04", "c05"], "c06": ["c06", "c07"], "v02": ["v02", "v03"],
        "m01": ["m01", "m01b"], "m05": ["m05", "m06"], "l01": ["l01", "l02"]}
SKIP = {x for v in SPAN.values() for x in v[1:]}
_missing = [i for i in _ids if i not in VISUALS and i not in SKIP]  # (checked against the lines being built)
assert not _missing, f"no visual for {_missing}"
# Busy screens (data, footage): captions go at the top so they never cover the numbers
TOP_CAPTIONS = {"st-cold", "st-run0", "st-run100", "st-run250", "st-run400", "st-run500", "st-crash1", "st-crash3"}
END_TAIL = 2.0


def ticks(a, b, step, jitter=0.0, gain=.14):
    out, t = [], a
    while t < b:
        out.append((t, "tick", gain)); t += step + random.uniform(0, jitter)
    return out


SFX = {
    "st-cold": [(0, "riser", .22)],
    "st-title": ticks(.3, 2.9, .09, 0, .08) + [(2.95, "impact", .45)],
    "st-chapters": [(.5 + i * .4, "blip", .16) for i in range(8)],
    "st-homepc": [(1, "pop", .3), (1.7, "whoosh_soft", .25), (2.4, "pop", .3)],
    "st-why": [(0, "pop", .3)] + [(1.4 + i * .5, "pop", .28) for i in range(3)],
    "st-ai": [(0, "whoosh_soft", .3)],
    "st-simulated": [(0, "impact", .3)] + [(1.2 + i * .8, "pop", .28) for i in range(3)],
    "st-reddit": [(0, "pop", .3)] + [(3.8 + i * .8, "ding", .2) for i in range(4)],
    "st-cost": [(1, "pop", .32), (2.6, "pop", .32), (4.5, "ding", .25)],
    "st-pc": [(1 + i * .9, "pop", .3) for i in range(4)],
    "st-cpucmp": [(1, "pop", .3), (2.4, "pop", .3)],
    "st-paper": [(1 + i * .7, "pop", .3) for i in range(3)],
    "st-metrics": [(1 + i * .7, "blip", .18) for i in range(7)],
    "st-safety": [(1 + i * .8, "pop", .28) for i in range(3)],
    "st-settings": [(1 + i * 1.2, "blip", .2) for i in range(3)],
    "st-botlibs": [(1, "pop", .3), (2.4, "pop", .3)],
    "st-dont": [(.9 + i * .35, "blip", .16) for i in range(4)] + [(2.6 + i * .35, "blip", .16) for i in range(4)],
    "st-samepc": [(.8, "pop", .3)] + [(1.6 + i * .25, "blip", .16) for i in range(4)],
    "st-stages": [(.8 + i * .4, "blip", .18) for i in range(6)] + [(3.6 + i * .6, "pop", .28) for i in range(3)],
    "st-results": [(.8 + i * .45, "blip", .2) for i in range(5)] + [(4, "ding", .28)],
    "st-duration": [(1 + i * .5, "blip", .18) for i in range(5)],
    "st-crash2": [(1.4, "whoosh", .35)],
    "st-fix": [(1, "pop", .3), (2.2, "pop", .3), (4, "ding", .28)],
    "st-friday": [(.2, "pop", .3)],
    "st-viewdist": [(1, "pop", .32), (2.4, "pop", .32)],
    "st-vdcmp": [(.8 + i * .3, "blip", .16) for i in range(6)],
    "st-tradeoff": [(1 + i, "pop", .28) for i in range(3)],
    "st-containers": [(1 + i * .6, "pop", .3) for i in range(3)],
    "st-sapling": [(.8 + i * .45, "blip", .18) for i in range(5)],
    "st-oak": [(.8 + i * .45, "blip", .18) for i in range(6)],
    "st-planlimits": [(1.2 + i * .5, "tick", .18) for i in range(4)],
    "st-planpages": [(.2, "impact", .3), (1, "pop", .3), (2.4, "pop", .3)],
    "st-note": [(.2, "pop", .28)],
    "st-allruns": [(.8 + i * .6, "blip", .18) for i in range(5)],
    "st-caveats": [(1, "pop", .3), (2.4, "pop", .3)],
    "st-tug": [(1, "pop", .3), (2.4, "pop", .3)],
    "st-measured": [(1.4, "pop", .32)],
    "st-tips": [(1 + i * 1.6, "pop", .28) for i in range(4)],
    "st-proxy": [(1.8, "pop", .3)] + [(2.6 + i * .5, "pop", .26) for i in range(3)],
    "st-roadmap": [(1 + i * .7, "pop", .28) for i in range(4)],
    "st-fund": [(1, "ding", .3), (2.4, "pop", .3)],
    "st-partners": [(1 + i * .9, "pop", .28) for i in range(3)],
    "st-open": [(.3, "pop", .28)],
    "st-trust": [(1.6 + i * .7, "pop", .28) for i in range(3)],
    "st-end": [(0, "pop", .3), (.6, "pop", .32)],
    "st-recap": [(.8 + i * .7, "pop", .28) for i in range(4)],
    "st-sub": [(0, "pop", .3), (1.2, "ding", .25)],
}
CHAPTER_SFX = [(-1.2, "riser", .22), (.05, "impact", .35)]
