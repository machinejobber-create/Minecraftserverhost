import json
p = "script.json"; s = json.load(open(p, encoding="utf-8"))
ADD = {
 "s07": {"id": "s07b", "ch": "setup", "text": "To make the test possible, I changed exactly three settings on the test server. Online mode off, because bots don't have Minecraft accounts. The connection throttle off, because every bot connects from the same address. And network compression off, so the bots don't spend the PC's CPU unzipping data. Nothing else was touched."},
 "r11": {"id": "r11b", "ch": "run", "text": "And since someone asked about test duration: each stage was held for one full minute, and the numbers were recorded every five seconds. That's long enough to see whether a stage settles or keeps getting worse, but it isn't hours. A long soak test, with players connected for an hour or more, is on the list for the real hardware."},
 "m04": {"id": "m04b", "ch": "meaning", "text": "And if you run a Minecraft server yourself, here's what this test says. Pick hardware with fast cores, not just lots of them. Pre-generate your world, so the server isn't building new chunks while people play. Lower the view distance if you need a little headroom. And watch the milliseconds per tick, not just TPS, because tick time warns you before TPS starts to drop."},
 "e02": {"id": "e02b", "ch": "outro", "text": "Quick recap. Two hundred and fifty connected players on a ten year old home PC, with a perfect tick rate. A hundred and fifty on our Oak plan, and a hundred on Sapling. One crash, found and fixed. And a test I can now run again on real hardware."},
}
out = []
for l in s:
    out.append(l)
    if l["id"] in ADD: out.append(ADD[l["id"]])
json.dump(out, open(p, "w", encoding="utf-8"), indent=1, ensure_ascii=False)
w = sum(len(l["text"].split()) for l in out)
print(len(out), "lines", w, "words", round(w / 3.6 / 60 + len(out) * .3 / 60, 1), "min")
