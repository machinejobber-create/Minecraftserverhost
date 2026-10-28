"""Fills the result lines of script.json with the real numbers, and adds the extra lines. Run once."""
import json, os
HERE = os.path.dirname(os.path.abspath(__file__))
p = os.path.join(HERE, "script.json")
s = json.load(open(p, encoding="utf-8"))

FILL = {
 "t01": "Let's start with that timed demo. This is a throwaway copy of Tree Host on my PC. I'm making a Paper server, version one point twenty one point four, with two gigabytes of memory, the same as the Sapling plan. I'm turning online mode off, so my simulated player can join, because bots don't have Minecraft accounts. The clock starts the moment I click create.",
 "t02": "First, Tree Host downloads Paper, and gets the right version of Java ready. That took just under a minute.",
 "t03": "Then the very first start. Minecraft has to generate a brand new world, and on this ten year old PC, that took about two minutes. You can watch it count up in the console.",
 "t04": "Three minutes and six seconds after clicking create, the server is up, and my simulated player is in. You can see it join, right there in the console.",
 "t05": "Now, a restart. Tree Host stops the server safely, saving the world first, and starts it again. Stopping took about seventeen seconds, starting took about a minute, and the player was back in after one minute and twenty seconds.",
 "v02": "With the view distance at six, two hundred and fifty players still averaged almost twenty TPS, though it dipped once to sixteen. At four hundred players, ticks took about sixty seven milliseconds instead of eighty one, so TPS averaged about fifteen, instead of thirteen.",
 "v03": "At five hundred, it was still too slow, averaging just under ten TPS. So the lower view distance made the server work roughly fifteen to twenty percent less hard under heavy load. It helped. But it didn't move the line where the server stops being playable.",
 "v04": "That's a useful lesson. Settings can buy you some headroom, but they can't replace a faster processor. And for players, a shorter view distance means seeing less of the world. So it's a trade off, not free performance.",
 "p02": "First, Sapling. One CPU core and two gigabytes of memory. Up to fifty players, a perfect twenty TPS. At a hundred, it averaged nineteen point eight. At a hundred and fifty, it averaged eighteen, but dipped as low as eleven. And at two hundred and fifty, it fell to around eleven.",
 "p03": "Then Oak. Two cores and four gigabytes. A perfect twenty TPS, all the way to a hundred and fifty players. At two hundred and fifty, it averaged about seventeen, with dips to eight. And at four hundred, it collapsed to around five.",
 "p04": "Here's the interesting part. On both plans, memory was nowhere near the limit. Sapling used about one point two gigabytes out of two, and Oak used about two and a half out of four. The CPU limit is what ran out. From a hundred and fifty players on, Sapling sat at exactly one full core, the most it's allowed.",
 "p05": "So should you put a hundred players on a Sapling server? No. Our plan pages say about one to five players for Sapling, and five to twenty for Oak, and that's on purpose. Real players explore, generate new chunks, build farms, and run plugins. Each of those costs far more than a bot standing still. The plan sizes leave room for all of that.",
}
EXTRA_AFTER = {
 "t05": [{"id": "t05b", "ch": "timed", "text": "Both of those should be a lot faster on a modern server. But these are the real numbers from this machine, and now there's a baseline to beat. The whole time, the server ran in its own container, and everything you saw, the console, the restart button, the live status, is the same dashboard customers use."}],
 "s06": [{"id": "s06b", "ch": "setup", "text": "Why does the speed of each core matter so much? A Minecraft server does almost all of its game work on one main thread. Extra cores help with things like loading chunks and networking, but every tick still runs on one core. So a processor with lots of slow cores can still lag, while fewer, faster cores run smoothly."}],
 "r06": [{"id": "r06b", "ch": "run", "text": "And memory? It's not the problem. Even at five hundred players, this server used about six and a half gigabytes, out of eight. The CPU runs out long before memory does."}],
 "r07": [{"id": "r07b", "ch": "run", "text": "That message means the server has fallen behind. It wanted to run twenty ticks every second, but it couldn't fit them in, so it gives up on the ticks it missed and carries on. For players, that feels like lag spikes and rubber banding."}],
 "p05": [{"id": "p06", "ch": "plans", "text": "One honest note. My first Oak attempt froze partway through, because the server's main thread got stuck waiting on a network connection. I ran it twice more, and it didn't happen again. But it's on my list to keep an eye on."}],
 "m01": [{"id": "m01b", "ch": "meaning", "text": "The full server: two hundred and fifty players at a perfect twenty. With a lower view distance: about the same line, with a bit more headroom under heavy load. The Oak plan: a hundred and fifty. Sapling: a hundred. And the crash run showed that how players leave matters just as much as how they join."}],
 "l04": [{"id": "l05", "ch": "launch", "text": "Whatever happens, I'll keep sharing the real numbers as we go, including the bad ones. That's the whole point of building this in the open."}],
}
out = []
for l in s:
    if l["id"] in FILL:
        l["text"] = FILL[l["id"]]
    out.append(l)
    out += EXTRA_AFTER.get(l["id"], [])
left = [l["id"] for l in out if "{{" in l["text"]]
assert not left, left
assert len({l["id"] for l in out}) == len(out)
json.dump(out, open(p, "w", encoding="utf-8"), indent=1, ensure_ascii=False)
words = sum(len(l["text"].split()) for l in out)
print(f"{len(out)} lines, {words} words, about {words / 3.6 / 60 + len(out) * .3 / 60:.1f} minutes")
