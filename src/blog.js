'use strict';
// The Traffic Engine (public/blog + src/blog.js): Google-friendly articles written for the exact
// people who back pre-launch Minecraft hosting projects. Server owners, plugin devs and YouTubers
// researching how to host a server.
//
// How it drives traffic:
//   - Each post is a real answer to a searched question ("how much RAM does a Minecraft server
//     need", "best cheap Minecraft server hosting", "how to make a SMP for friends"), so it ranks
//     and gets cited by AI assistants (ChatGPT, Perplexity, Google AI Overview).
//   - Every post ends on the money pages: the demo server, the pricing table and the pre-launch
//     buyer-protection promise (the thing that converts researchers into supporters).
//   - Structured data (Article + FAQPage + BreadcrumbList) is injected for rich results.
//   - Posts are plain data here; the HTML shell (public/blog/post.html) renders them, so the site
//     needs no build step and no dependencies (the house rule).

const { PAGES } = require('./seo');

// ---- the data: one post = one searched question ----
// Structure per post:
//   slug, title, description, keywords, updated (ISO date), faq: [{q, a}] (also JSON-LD),
//   body: array of blocks: { h2 } | { p } | { list: [...] } | { table: { head, rows } } | { cta }
const POSTS = [
  {
    slug: 'how-to-move-your-server-to-tree-host',
    title: 'How to Move Your Minecraft Server to Tree Host',
    description: 'Move a Minecraft world or server ZIP to Tree Host: prepare your files, check the detected software and version, and verify your worlds, plugins and backups.',
    keywords: ['move minecraft server to tree host', 'minecraft server migration', 'import minecraft server', 'move aternos world', 'transfer paper server', 'transfer fabric server'],
    updated: '2026-11-02',
    faq: [
      { q: 'Can I import a server while Tree Host is in staging?', a: 'No. While the site shows its staging banner, customer server creation and imports are blocked. You can prepare your ZIP now; follow the import steps once server creation is available to your account.' },
      { q: 'Can I move my Aternos server to Tree Host?', a: 'You can download a world ZIP from the Worlds page on Aternos. A world-only export does not include your plugins, mods or host settings, and may not identify the old server software. Choose the correct server type during review and install any missing plugins or mods separately.' },
      { q: 'Will my plugins, mods and settings come across?', a: 'The importer keeps the worlds, plugins, mods, configs, whitelist, ops and ban lists included in your ZIP. It installs a clean server, replaces the old network address and port, and drops old startup scripts, logs, libraries and top-level dotfiles. JARs identified as known malware are disabled. Check the result before retiring your old server.' },
      { q: 'How large can my import ZIP be?', a: 'Both the upload and unpacked files must fit the selected plan\'s disk allowance. ZIP64 archives, including ZIPs over 4 GB, are not supported, even if the plan has more disk space. Contact Support if your export cannot fit these limits.' },
      { q: 'Can I import into an older Minecraft version?', a: 'The importer refuses a version older than the world version it detects. Start with the same Minecraft version and server software as your old host. Upgrading is a separate change to make after checking the move and keeping a backup.' },
    ],
    body: [
      { p: 'You do not have to start a new world when you change hosts. Tree Host\'s **Move my server here** flow reads one ZIP, shows what it found, and creates a new server after you confirm. It works with a world on its own or a server export containing worlds, plugins or mods, and settings.' },
      { p: '**Before you begin:** while Tree Host shows its staging banner, customers cannot create servers or import them. You can prepare your files now. The steps below apply once server creation is available to your account.' },
      { h2: '1. Stop the old server and keep a backup' },
      { list: [
        'Stop the old server before downloading its files so the world is not changing during the export.',
        'Keep an untouched backup on your own computer. Do not delete or cancel the old server until you have checked the move.',
        'Write down the server software and Minecraft version, such as Paper 1.21.1 or Fabric 1.21.4. For a modded server, keep the loader and mod versions too.',
        'Check that your Tree Host plan is active, has room for another server, and has enough disk space for the unpacked files.',
      ] },
      { h2: '2. Get one ZIP from your old host' },
      { table: { head: ['Where the server is now', 'What to prepare'], rows: [
        ['Aternos', 'Open Worlds, select your world and download its ZIP. This is a world export, not a complete server export.'],
        ['Minehut', 'Use the world or file download options your panel provides. Check which files are actually included before importing.'],
        ['Apex, Shockbyte, BisectHosting or another host', 'Use your host\'s export or file-download tools. If you download files individually, put the server files together in one ZIP.'],
        ['Your own PC', 'Stop the server and ZIP its server folder. For a Java single-player world, ZIP that world\'s folder instead.'],
      ] } },
      { p: 'For a full server, include all world folders, including separate **_nether** and **_the_end** folders, plus the plugins or mods, their configs, server.properties, whitelist, ops and ban lists you want to keep. One enclosing folder is fine. A world-only ZIP needs its level.dat and the rest of that world\'s files.' },
      { p: '**Aternos users:** the world download does not bring over missing plugin or mod JARs and host settings. Note what your old server used so you can install or configure what is missing. If Nether or End files are downloaded separately, keep them too; check all dimensions after the move.' },
      { p: 'Use a regular, unencrypted ZIP without symbolic links. Both the ZIP and its unpacked contents must fit the plan\'s disk allowance. **ZIP64, including ZIPs over 4 GB, is not supported yet.** A smaller ZIP can also use ZIP64. If your export needs it, contact Support before moving.' },
      { h2: '3. Upload and check what Tree Host found' },
      { list: [
        'Sign in to the dashboard and open the create-server window. Choose **Move my server here**.',
        'Choose your old host and your Tree Host plan, select **Your zip**, then press **Upload and check**.',
        'Wait for **Is this your server?**. This review shows the detected software and version, worlds and sizes, plugin or mod counts, whitelist status, and any warnings. No server has been created yet.',
        'Check **Server type** and **Minecraft version** against your notes. If the type is unknown, choose it yourself; a world alone may not say which software ran it. Give the new server a name.',
      ] },
      { p: 'Use the same software and Minecraft version for the first move. A folder of plugins alone cannot reliably distinguish Paper, Purpur and Spigot. If the warnings mention conflicting versions or software, check your old panel before continuing. Do not choose an older version to bypass a warning.' },
      { p: 'An unconfirmed upload is kept for about 30 minutes. It can also be lost if Tree Host restarts, and a new upload replaces your previous waiting upload. If it expires, upload the ZIP again.' },
      { h2: '4. Confirm the move and watch the console' },
      { p: 'Read and accept the Minecraft EULA, then press **Make my server**. Tree Host installs clean server software and copies the files it keeps from your export. Watch the console and wait for the message that the move has finished before pressing **Start**.' },
      { table: { head: ['Kept when included in the ZIP', 'Replaced or left out'], rows: [
        ['Worlds, plugins, mods and their configs', 'The old server JAR, libraries, versions and cache'],
        ['server.properties, whitelist, ops and ban lists', 'Old server-ip and server-port values; Tree Host sets its own'],
        ['Other server files not excluded by the importer', 'Top-level dotfiles, old startup scripts and logs, crash reports, and world locks'],
      ] } },
      { p: 'Imported JARs are checked for known Minecraft malware. Matches are kept with a **.jar.disabled** suffix and listed in the review or console, so they will not load. This check is not a guarantee that every plugin or mod is safe. Only keep code from sources you trust.' },
      { p: 'After copying the files, Tree Host attempts a backup labelled **Imported from Aternos** or your selected host. Check the console and the **Backups** tab to confirm it succeeded. The backup covers worlds and the plugin or mod folder; it is not a complete copy of every server setting. Keep your original export too.' },
      { h2: '5. Test the new server before inviting everyone' },
      { list: [
        'Start the server and read the console for missing plugins, mods, dependencies or other errors.',
        'Join with a compatible client and check the spawn, builds, player inventories and permissions. For modded servers, use the matching client modpack.',
        'Visit the Nether and End, and check any extra worlds. Test important plugin features such as claims, homes and ranks.',
        'Check the whitelist, ops and ban lists, and confirm the import backup is visible. If anything is missing, stop and contact Support with the console error and what your export contained.',
        'Once you are happy with the result, give players the new server address from the dashboard. Keep the old backup before retiring the old host.',
      ] },
      { h2: 'If the move does not finish' },
      { p: 'For an expired upload, send the ZIP again. For an unknown type or version, check the old server\'s panel and choose the matching values. For a size, ZIP64 or archive error, keep the original backup and contact Support if you cannot make a supported export. If installation or copying fails, leave the new server stopped and share the console message with Support. Never send passwords, tokens or private keys.' },
      { cta: { text: 'Check the available plans and disk allowances, or explore the demo first. Customer imports remain blocked while the site is in staging. Pre-launch payments are covered by Tree Host\'s refund promise if it does not launch.', primary: 'See plans and disk space', demo: 'Explore the demo server' } },
    ],
  },
  {
    slug: 'how-much-ram-does-a-minecraft-server-need',
    title: 'How Much RAM Does a Minecraft Server Need? (2026 Guide)',
    description: 'Exact RAM numbers for vanilla, plugins and modded Minecraft servers: how many players 2 GB, 4 GB and 8 GB really fit, and what actually eats memory.',
    keywords: ['how much ram does a minecraft server need', 'minecraft server ram', 'minecraft server 2gb', 'minecraft modpack ram'],
    keywords: ['how much ram does a minecraft server need', 'minecraft server ram', 'minecraft server 2gb', 'minecraft modpack ram'],
    updated: '2026-10-22',
    faq: [
      { q: 'Is 2 GB enough for a Minecraft server?', a: 'For vanilla or a few light plugins with up to 5 players, yes. 2 GB is where most friend groups should start. And you can move to a bigger plan later without losing the world.' },
      { q: 'How much RAM for a modpack?', a: 'Most modpacks want 4-6 GB, with 8 GB comfortable for the heavy ones. The pack itself usually states a minimum; double it for headroom.' },
      { q: 'Does more RAM mean better TPS?', a: 'Only up to a point. Past ~8 GB, TPS is almost always limited by a single plugin, entity count or chunk loading, not total memory. Tree Host\'s lag doctor names the likely cause.' },
    ],
    body: [
      { p: 'The short answer: **most small Minecraft servers need less RAM than people expect**. Here is what the memory does, plan-size by plan-size.' },
      { table: { head: ['Setup', 'Players', 'RAM that works', 'Notes'], rows: [
        ['Vanilla / Paper, no plugins', '1-5', '2 GB', 'Paper uses less than Vanilla: it optimizes chunk loading'],
        ['Paper + plugins (Essentials, claims)', '5-20', '4 GB', 'Plugins add memory: from a few MB to a few hundred MB each'],
        ['Light modpack (Fabulously Optimized)', '3-10', '4 GB', 'Client mods barely matter; server mods add up'],
        ['Heavy modpack (Better MC, Cobblemon)', '3-10', '6-8 GB', 'The pack states a minimum. Add 2 GB headroom'],
        ['Big community server', '20-50+', '8 GB+', 'At this size the bottleneck is usually a plugin, not RAM'],
      ] } },
      { h2: 'What actually eats RAM' },
      { list: [
        '**Loaded chunks.** The world grows as players explore. Paper prunes aggressively; Vanilla mostly does not.',
        '**Entities.** Item frames, armor stands, mobs from spawners. A farm gone wild can eat gigabytes.',
        '**Plugins and mods.** From a few MB to a few hundred MB each, more if they cache worlds or keep leaderboards.',
        '**The Java garbage collector.** Too little RAM causes GC thrash, which looks exactly like lag from RAM starvation. But the fix is often reducing entity counts, not adding memory.',
      ] },
      { h2: 'How to know if you actually need more' },
      { p: 'Watch the live memory graph on your server\'s Performance tab for a day. If the "used" line sits pinned at the plan\'s ceiling and TPS dips below 18, you need more memory. If TPS is fine but memory is high, you don\'t. Minecraft holds memory on purpose and gives it back when needed.' },
      { cta: { text: 'Try it: start a 2 GB server, watch the graph, move up only if the numbers say so. A Tree Host monthly plan holds as many servers as you like (one always running), and pre-launch purchases are protected by a 100% refund promise.', primary: 'See plans', demo: 'Try the demo server' } },
    ],
  },
  {
    slug: 'how-to-make-a-minecraft-server-for-friends',
    title: 'How to Make a Minecraft Server for Friends (4 Ways, Ranked)',
    description: 'Four ways to run a Minecraft server for your friends, from free self-hosting to managed hosting, with the real cost, work and limits of each.',
    keywords: ['how to make a minecraft server', 'minecraft server for friends', 'free minecraft server hosting', 'play minecraft with friends'],
    keywords: ['how to make a minecraft server', 'minecraft server for friends', 'free minecraft server hosting', 'play minecraft with friends'],
    updated: '2026-10-22',
    faq: [
      { q: 'Can my friends join my Minecraft server for free?', a: 'Yes, if you self-host on your PC or use a free plan. Self-hosting costs nothing but your PC must stay on; free tiers exist but are usually tiny or queue-gated.' },
      { q: 'What is the cheapest way to run a server 24/7?', a: 'A small managed plan (about $5/month) is usually cheaper than a home server\'s electricity, and it does not tie up your gaming PC.' },
      { q: 'Do my friends need the same Minecraft version?', a: 'They need a version compatible with the server. Java Edition players join Java servers; phones, consoles and Windows Bedrock players need Geyser crossplay enabled.' },
    ],
    body: [
      { p: 'There are four realistic ways to get you and your friends onto the same world. Ranked by how much they will actually annoy you:' },
      { h2: '1. Open to LAN (free, but your PC is the server)' },
      { list: [
        'Cost: $0. Setup: 2 minutes. The catch: your PC must be on and in the world for anyone to play.',
        'Good for: an afternoon. Not good for: a world you keep.',
      ] },
      { h2: '2. Self-host on your PC or an old laptop (free, medium work)' },
      { list: [
        'You download the server jar, forward a port (or use a tunnel), and keep the machine running. Your home upload speed is now everyone\'s lag.',
        'Good for: learning how servers work. Watch out: a home IP on the internet means strangers can find and attack it. Isolate it.',
      ] },
      { h2: '3. Free hosting tiers (free, small and slow)' },
      { list: [
        'Real, but free tiers tend to be small, and some have queues to start, limited versions or no backups. Fine for testing a plugin; check the limits before building a survival world.',
      ] },
      { h2: '4. Managed hosting (about $5/month, zero work)' },
      { list: [
        'The host runs the hardware, updates Java, isolates your server from everyone else\'s, and keeps automatic backups. You get a web dashboard with console, plugins and file manager.',
        'This is what Tree Host does, with two differences: **servers sleep when empty and start again when someone joins**, and **you can create as many servers as you like on one plan**.',
      ] },
      { cta: { text: 'Pre-launch right now: the first 25 buyers get the whole Lifetime plan for $199 once instead of the later price. And every pre-launch payment is covered by a 100% refund promise if we don\'t launch.', primary: 'See the Lifetime plan', demo: 'Try the demo first' } },
    ],
  },
  {
    slug: 'best-cheap-minecraft-server-hosting',
    title: 'Cheap Minecraft Server Hosting: What $5-16 a Month Actually Gets You',
    description: 'A buyer\'s guide to budget Minecraft hosting: what to check before paying (RAM honesty, backups, isolation, refunds) and how Tree Host compares.',
    keywords: ['cheap minecraft server hosting', 'best budget minecraft hosting', 'minecraft hosting $5', 'affordable minecraft server'],
    keywords: ['cheap minecraft server hosting', 'best budget minecraft hosting', 'minecraft hosting $5', 'affordable minecraft server'],
    updated: '2026-10-22',
    faq: [
      { q: 'What is the cheapest good Minecraft host?', a: 'Plans with 2 GB cost about $5-8 a month at most hosts. Whatever the price, check that the memory is really yours: ask whether each server gets its plan\'s memory in its own container.' },
      { q: 'Is cheap hosting bad?', a: 'Not necessarily. Cheap becomes bad when RAM is shared or oversold. Ask whether your server gets its plan\'s memory in its own isolated container. That is the single biggest factor.' },
      { q: 'Should I buy a lifetime plan?', a: 'It is a good deal if the host survives. Look for a refund promise and a visible cost breakdown. A host that publishes its bills is one that plans to stay.' },
    ],
    body: [
      { p: '"Cheap" Minecraft hosting ranges from genuinely good to RAM-oversold junk. Four questions separate them:' },
      { h2: '1. Is the RAM yours or shared?' },
      { p: 'The number on the plan should be memory your server can actually use, in its own container with its own CPU limits. If a host will not say, assume oversold.' },
      { h2: '2. Can you get your world out?' },
      { p: 'Full world download from a button, and automatic backups you can restore yourself. A host that makes exporting hard is a host you cannot leave.' },
      { h2: '3. What happens when it crashes?' },
      { p: 'A crash doctor that tells you *why* (which plugin, out of memory) beats a generic "your server restarted" email. Auto-restart should be a setting, not a support ticket.' },
      { h2: '4. What does the money pay for?' },
      { p: 'A host that shows its costs, the machine, the RAM, the backups, is a host that priced honestly. It is also the only kind of host where a lifetime plan is a safe bet: you can see whether the money buys real hardware.' },
      { cta: { text: 'Tree Host publishes every bill on the contribute page, prices plans at $5/$9/$16, lets you create as many servers as you like on a plan, and protects pre-launch payments with a 100% refund promise. Compare the prices.', primary: 'See the comparison', demo: 'Try the demo' } },
    ],
  },
  {
    slug: 'minecraft-server-sleep-when-empty',
    title: 'Minecraft Servers That Sleep When Empty (and Wake on Join)',
    description: 'How sleep-on-empty hosting works: the server stops when nobody is online, starts again when a player joins, and why it makes hosting cheaper.',
    keywords: ['minecraft server sleep when empty', 'minecraft server auto start on join', 'idle minecraft server', 'minecraft hosting sleep'],
    keywords: ['minecraft server sleep when empty', 'minecraft server auto start on join', 'idle minecraft server', 'minecraft hosting sleep'],
    updated: '2026-10-22',
    faq: [
      { q: 'How fast does a sleeping server wake?', a: 'On Tree Host, the first player to join gets a message that the server is starting and can join about 30 seconds later. The world is already on disk, so nothing is generated again.' },
      { q: 'Does sleeping lose my world?', a: 'No. The world is saved to disk before the server sleeps. Exactly like a normal stop. Sleep is a stopped server that wakes on demand.' },
      { q: 'Why is this cheaper?', a: 'A sleeping server uses no memory, so the machine has room for other servers. Fewer idle servers means the same hardware serves more people.' },
    ],
    body: [
      { p: 'Most Minecraft servers are empty most of the time. Your group plays evenings and weekends; the server "runs" 24/7 anyway, and somebody pays for that idle time.' },
      { h2: 'How sleep-on-empty works' },
      { list: [
        'Nobody is online and the idle timer runs out → the server saves the world and stops cleanly.',
        'A player tries to join → Tree Host answers on the server\'s port, tells them it\'s starting, and starts the server. They join again about 30 seconds later.',
        'On Tree Host it\'s on for new servers after 15 minutes empty. It is a setting per server: on, off, or a delay from 5 minutes to 2 hours.',
      ] },
      { h2: 'The catch (and how to avoid it)' },
      { p: 'Sleep only works for servers people join by address. Anything that must always be live, a proxy hub, a plugin license server, a bot, should be set to never sleep. Tree Host never puts proxies to sleep and lets you turn sleep off per server.' },
      { h2: 'Why hosts that do this can charge less' },
      { p: 'A sleeping server uses no memory, so a machine whose servers sleep has room for more of them. On Tree Host that room is what lets extra servers on a plan run alongside the first one.' },
      { cta: { text: 'Look around the dashboard on the demo server, then compare the plan prices.', primary: 'See plans', demo: 'Try the demo' } },
    ],
  },
  {
    slug: 'free-minecraft-server-templates',
    title: '5 Server Templates That Start Your Minecraft World in One Click',
    description: 'Ready-made Minecraft server setups: vanilla SMP, essentials SMP, minigames hub, Fabric modded and creative plots. What each includes and when to pick it.',
    keywords: ['minecraft server template', 'minecraft smp setup', 'minecraft minigames server setup', 'minecraft modded server'],
    keywords: ['minecraft server template', 'minecraft smp setup', 'minecraft minigames server setup', 'minecraft modded server'],
    updated: '2026-10-22',
    faq: [
      { q: 'What is a Minecraft server template?', a: 'A pre-configured starting point: the right server software, a set of starter plugins and a welcome message, applied at creation. You click one card instead of installing five plugins by hand.' },
      { q: 'Can I change everything later?', a: 'Yes. Templates only fill in the beginning. Plugins are normal plugins and you can remove any of them from the plugin manager.' },
    ],
    body: [
      { p: 'The first hour of a new server is always the same: pick Paper, hunt down Essentials, fix the spawn, set the MOTD. Templates do that for you. Here are the five Tree Host ships, and when each is the right pick.' },
      { h2: '1. Vanilla SMP. "just us"' },
      { p: 'Paper (so the management tools work) with no plugins. The world is the game. Pick it when your group wants the pure survival experience.' },
      { h2: '2. SMP with essentials. "the classic"' },
      { p: 'EssentialsX (homes, warps, kits), EssentialsX Spawn, EssentialsX Chat and Towny for land protection. The setup most friend groups end up building by hand anyway.' },
      { h2: '3. Minigames hub. "what next?"' },
      { p: 'MultiVerse for multiple worlds, PlaceholderAPI and PacketEvents as the base most minigame plugins expect. Good for bigger groups who burn out of survival.' },
      { h2: '4. Modded Fabric. "the modpack people"' },
      { p: 'Fabric with Fabric API and the server-side performance mods Lithium and FerriteCore already installed. Add a full modpack any time from the Modrinth browser.' },
      { h2: '5. Creative building. "the builders"' },
      { p: 'FastAsyncWorldEdit and WorldGuard, with the game mode set to creative: fast building tools and region protection, ready for a build team.' },
      { cta: { text: 'Every template works on every plan. Pick one when you create a server. And pre-launch payments are covered by the 100% refund promise.', primary: 'See plans', demo: 'Try the demo' } },
    ],
  },
  {
    slug: 'paper-vs-purpur-vs-fabric',
    title: 'Paper vs Purpur vs Fabric vs Folia: Which Minecraft Server Should You Run?',
    description: 'What Paper, Purpur, Fabric, Folia and Vanilla servers are, which ones run plugins and which run mods, and how to pick the right one for your group.',
    keywords: ['paper vs purpur', 'paper vs fabric', 'minecraft server software', 'folia minecraft', 'best minecraft server type'],
    updated: '2026-10-28',
    faq: [
      { q: 'Can a Paper server run Fabric mods?', a: 'No. Paper runs plugins (Bukkit, Spigot and Paper plugins); Fabric runs mods. They are different systems, so pick the one your add-ons are made for.' },
      { q: 'Is Purpur better than Paper?', a: 'Purpur is Paper with extra settings for tweaking gameplay. It runs the same plugins. If you don\'t need those settings, Paper is the simpler choice.' },
      { q: 'Do players need mods to join a Fabric server?', a: 'Only if the server uses mods that add new blocks, items or mobs. Server-side mods such as Lithium (performance) need nothing on the player\'s side.' },
      { q: 'Can I switch server type later?', a: 'You can, but plugins and mods don\'t carry over between the two systems, and the world may need converting. Back up first, or make a new server for the new type.' },
    ],
    body: [
      { p: 'The first choice when you create a Minecraft server is the **server type**: the software that runs the world. It decides whether you can add **plugins**, **mods**, or neither. Here is the short version.' },
      { table: { head: ['Type', 'Adds', 'Pick it when'], rows: [
        ['Paper', 'Plugins', 'You are not sure. Fast, stable and runs the most plugins'],
        ['Purpur', 'Plugins', 'You want Paper plus extra gameplay settings (rideable mobs, tweaks)'],
        ['Fabric', 'Mods', 'You want modpacks or mods that add new content'],
        ['Folia', 'Plugins (few)', 'A very busy server needs several CPU cores. Many plugins don\'t support it yet'],
        ['Vanilla', 'Nothing', 'You want the official Mojang server, or snapshots'],
      ] } },
      { h2: 'Plugins or mods?' },
      { p: '**Plugins** run only on the server. Players join with a normal Minecraft client. They add commands, protection, economies and minigames: EssentialsX, WorldGuard, LuckPerms. **Mods** can change the game itself: new blocks, mobs, dimensions. Players usually need the same mods installed, which is why modpacks come with a launcher.' },
      { p: 'Rule of thumb: a survival server for friends with homes, land claims and a shop is a **plugin** server (Paper). A Create, Cobblemon or tech-modpack world is a **mod** server (Fabric, or Forge for packs made for Forge).' },
      { h2: 'Paper: the default' },
      { p: 'Paper is a faster version of the Spigot server and runs Bukkit, Spigot and Paper plugins. It fixes many Vanilla bugs and loads chunks more efficiently, so it uses less memory for the same world. Most public servers run Paper or something built on it.' },
      { h2: 'Purpur: Paper with more switches' },
      { p: 'Purpur takes Paper and adds hundreds of extra settings: rideable mobs, configurable mob behaviour, gameplay tweaks. Every Paper plugin runs on it. Pick Purpur only if you\'ll use those settings.' },
      { h2: 'Fabric: for mods' },
      { p: 'Fabric is a lightweight mod loader. Most modern modpacks on Modrinth are Fabric packs. Server-side performance mods such as Lithium and FerriteCore make it run well even with many mods.' },
      { h2: 'Folia: for very busy servers' },
      { p: 'Folia splits the world into regions that run on different CPU cores. It helps huge servers with players spread far apart, but plugins must be written for it, and many popular ones are not. Small and medium servers should stay on Paper.' },
      { h2: 'What Tree Host runs' },
      { p: 'Tree Host can create Paper, Purpur, Folia, Spigot, CraftBukkit, Vanilla, Fabric, Forge and NeoForge servers, plus Velocity, Waterfall and BungeeCord proxies for linking servers into a network. Plugin and mod search uses Modrinth and only shows versions that fit your server.' },
      { cta: { text: 'Not sure? Start with Paper. You can make a second server of another type on the same plan.', primary: 'See plans', demo: 'Try the demo server' } },
    ],
  },
  {
    slug: 'how-to-install-a-minecraft-modpack-on-a-server',
    title: 'How to Install a Minecraft Modpack on a Server (Step by Step)',
    description: 'How to put a modpack on a Minecraft server: picking a server-ready pack, the memory it needs, installing it, and getting your friends connected with the same mods.',
    keywords: ['how to install a modpack on a minecraft server', 'minecraft modpack server', 'modrinth modpack server', 'fabric modpack server'],
    updated: '2026-10-28',
    faq: [
      { q: 'How much RAM does a modpack server need?', a: 'Light packs run in 4 GB; heavy packs with hundreds of mods want 6-8 GB. Check the pack\'s page for its minimum and add some headroom.' },
      { q: 'Do my friends need the modpack too?', a: 'Yes, for almost every modpack. Each player installs the same pack and version in a launcher (the Modrinth App, Prism Launcher or similar), then joins your server address.' },
      { q: 'Why does my modpack server crash on start?', a: 'Usually a client-only mod in the server\'s mods folder, a mismatched Minecraft or loader version, or too little memory. The crash log names the mod that failed.' },
    ],
    body: [
      { p: 'A modpack server needs three things to match: the **Minecraft version**, the **mod loader** (Fabric, Forge, NeoForge) and the **list of mods**. Get those right and the rest is easy.' },
      { h2: '1. Pick a pack that supports servers' },
      { p: 'Not every modpack is meant for multiplayer. On Modrinth, a pack\'s page says whether it supports servers. Packs made only for single player (shader packs, client optimisation packs) won\'t run as a server.' },
      { h2: '2. Give it enough memory' },
      { p: 'Modpacks use far more memory than plugin servers. Use 4 GB for a light pack and 6-8 GB for a big one. Too little memory shows up as long pauses and "Can\'t keep up!" in the console.' },
      { h2: '3. Install the server side' },
      { p: 'Doing it by hand means downloading the pack\'s server files (or the mod loader installer), placing every mod in the mods folder, removing mods marked client-only, and accepting the EULA. Packs list their server files on the download page.' },
      { p: 'On Tree Host, press **Install a modpack instead** when you create a server and search Modrinth. The panel reads the pack\'s .mrpack file, sets up the right loader (Fabric, Forge or NeoForge) and Minecraft version, and downloads the mods the server needs.' },
      { h2: '4. Get your friends in' },
      { list: [
        'Each player installs the **same pack and version** in a launcher such as the Modrinth App or Prism Launcher.',
        'They start the pack, choose Multiplayer, and add your server address.',
        'If someone gets "mismatched mods", their pack version differs from the server\'s. Update both to the same version.',
      ] },
      { h2: '5. If it crashes' },
      { p: 'Read the last lines of the crash log: it usually names the mod. Common fixes are removing a client-only mod, updating one mod, or adding memory. Tree Host\'s crash doctor reads the log and names the likely cause in plain words.' },
      { cta: { text: 'Look at the modpack browser on the demo, then pick a plan with the memory your pack needs.', primary: 'See plans', demo: 'Try the demo server' } },
    ],
  },
  {
    slug: 'how-to-add-plugins-to-a-minecraft-server',
    title: 'How to Add Plugins to a Minecraft Server (and Which Ones to Start With)',
    description: 'How to install Minecraft server plugins safely: the server type you need, where to download plugins, how to install and update them, and a starter list.',
    keywords: ['how to add plugins to a minecraft server', 'minecraft server plugins', 'install plugins minecraft', 'best minecraft plugins'],
    updated: '2026-10-28',
    faq: [
      { q: 'Can I add plugins to a Vanilla server?', a: 'No. Plugins need a server type that loads them, such as Paper or Purpur. Paper keeps Vanilla gameplay, so switching costs you nothing.' },
      { q: 'Where is it safe to download plugins?', a: 'Use well-known sites such as Modrinth, Hangar (PaperMC) and SpigotMC, and plugins with many downloads and recent updates. Never run a jar someone sent you in a DM.' },
      { q: 'Do I need to restart after adding a plugin?', a: 'Yes. Restart the server so it loads the new plugin. Avoid /reload: many plugins break when reloaded.' },
    ],
    body: [
      { p: 'Plugins are how most servers get homes, land claims, ranks and minigames. Adding them is quick once the server is the right type.' },
      { h2: '1. Use a plugin server' },
      { p: 'Plugins run on **Paper** or **Purpur** (Bukkit and Spigot plugins work on both). Vanilla can\'t load plugins, and Fabric uses mods instead. See our guide to server types if you are unsure.' },
      { h2: '2. Download from a trusted place' },
      { p: 'Modrinth, Hangar and SpigotMC are the usual places. Check that the plugin supports your Minecraft version and was updated recently. A plugin jar is code that runs on your server, so only use sources you trust.' },
      { h2: '3. Install it' },
      { list: [
        'By hand: stop the server, put the .jar file in the **plugins** folder, start the server again.',
        'Check the console for errors mentioning the plugin. Most create a config folder inside plugins on first start.',
        'Edit the config, then restart (not /reload) to apply it.',
      ] },
      { p: 'On Tree Host, the **Plugins** tab searches Modrinth and only shows versions that fit your server type and Minecraft version, with one click to install. You can also upload a jar, switch a plugin off without deleting it, and check for updates. When you update, the old jars are kept, and if the server crashes while starting they are put back automatically.' },
      { h2: 'A starter list' },
      { table: { head: ['Plugin', 'What it does'], rows: [
        ['EssentialsX', 'Homes, warps, kits, /tpa and many small commands'],
        ['LuckPerms', 'Ranks and permissions'],
        ['WorldGuard + WorldEdit', 'Protected regions and fast building'],
        ['GriefPrevention', 'Players claim their own land with a golden shovel'],
        ['Geyser + Floodgate', 'Lets Bedrock players (phone, console) join a Java server'],
      ] } },
      { p: 'Start small. Every plugin uses memory and can slow the server, so add what your players will use and remove what they don\'t.' },
      { cta: { text: 'Try the plugin browser on the demo server, then pick a plan.', primary: 'See plans', demo: 'Try the demo server' } },
    ],
  },
];

// Posts kept as files (content/blog/<slug>.json, see src/blog-content.js): the daily blog agent adds one by pull
// request. A file never replaces a built-in post with the same slug.
for (const p of require('./blog-content').loadPosts()) if (!POSTS.some((x) => x.slug === p.slug)) POSTS.push(p);

const bySlug = (slug) => POSTS.find((p) => p.slug === slug) || null;

// ---------- staff-authored posts (store-backed) ----------
// Staff write posts in the Staff Console; they are saved with store.save('blog-posts') and merged
// with the built-in POSTS above (staff posts win on slug collisions). Same validation rules as the
// built-ins: slug, title, description required; body is the same block shape the client renders.

const crypto = require('crypto');
const store = require('./store');

class BlogPosts {
  constructor() {
    this.custom = [];
  }

  async init() {
    const d = (await store.load('blog-posts')) || {};
    this.custom = Array.isArray(d.posts) ? d.posts : Object.values(d.posts || {});
    return this;
  }

  save() {
    return store.save('blog-posts', { posts: this.custom });
  }

  all() {
    const custom = [...this.custom];
    for (const p of POSTS) if (!custom.some((x) => x.slug === p.slug)) custom.push(p);
    return custom.sort((a, b) => (b.updated || '').localeCompare(a.updated || ''));
  }

  get(slug) {
    return this.all().find((p) => p.slug === slug) || null;
  }

  /** Whitelisted block validation: keeps garbage out of the store and the public page. */
  cleanBody(body) {
    if (!Array.isArray(body)) throw Object.assign(new Error('The post body must be a list of blocks.'), { status: 400 });
    const out = [];
    for (const b of body.slice(0, 120)) {
      if (b.h2) out.push({ h2: String(b.h2).slice(0, 200) });
      else if (b.p) out.push({ p: String(b.p).slice(0, 4000) });
      else if (Array.isArray(b.list)) out.push({ list: b.list.slice(0, 20).map((li) => String(li).slice(0, 600)) });
      else if (b.table && Array.isArray(b.table.rows)) {
        out.push({ table: { head: (b.table.head || []).slice(0, 6).map((h) => String(h).slice(0, 80)), rows: b.table.rows.slice(0, 30).map((r) => (Array.isArray(r) ? r.slice(0, 6).map((c) => String(c).slice(0, 200)) : [])) } });
      } else if (b.cta) out.push({ cta: { text: String(b.cta.text || '').slice(0, 500), primary: String(b.cta.primary || 'See plans').slice(0, 60), demo: String(b.cta.demo || 'Try the demo').slice(0, 60) } });
    }
    if (!out.length) throw Object.assign(new Error('Write at least one block (a heading or paragraph).'), { status: 400 });
    return out;
  }

  async create({ slug, title, description, keywords, faq, body, updated }, who) {
    slug = String(slug || '').trim().toLowerCase().replace(/[^\w-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80);
    if (!/^[\w-]{3,80}$/.test(slug)) throw Object.assign(new Error('Pick a URL slug (letters, numbers, dashes).'), { status: 400 });
    if (this.get(slug)) throw Object.assign(new Error(`A post with the slug "${slug}" already exists.`), { status: 400 });
    title = String(title || '').trim().slice(0, 140);
    if (!title) throw Object.assign(new Error('Give the post a title.'), { status: 400 });
    description = String(description || '').trim().slice(0, 300);
    if (!description) throw Object.assign(new Error('Write a short description (shows in Google results).'), { status: 400 });
    const post = {
      slug,
      title,
      description,
      keywords: (Array.isArray(keywords) ? keywords : String(keywords || '').split(',')).map((k) => String(k).trim().toLowerCase().slice(0, 40)).filter(Boolean).slice(0, 10),
      faq: (Array.isArray(faq) ? faq : []).slice(0, 10).map((f) => ({ q: String(f.q || '').slice(0, 200), a: String(f.a || '').slice(0, 2000) })).filter((f) => f.q && f.a),
      body: this.cleanBody(body),
      updated: new Date().toISOString().slice(0, 10),
      by: who,
      custom: true,
    };
    this.custom.push(post);
    await this.save();
    return post;
  }

  async update(slug, patch) {
    const post = this.custom.find((p) => p.slug === slug);
    if (!post) throw Object.assign(new Error('Built-in posts cannot be edited. Write a new one with a different slug.'), { status: 400 });
    if (patch.title !== undefined) post.title = String(patch.title).trim().slice(0, 140) || post.title;
    if (patch.description !== undefined) post.description = String(patch.description).trim().slice(0, 300) || post.description;
    if (patch.keywords !== undefined) post.keywords = (Array.isArray(patch.keywords) ? patch.keywords : String(patch.keywords).split(',')).map((k) => String(k).trim().toLowerCase().slice(0, 40)).filter(Boolean).slice(0, 10);
    if (patch.faq !== undefined) post.faq = (Array.isArray(patch.faq) ? patch.faq : []).slice(0, 10).map((f) => ({ q: String(f.q || '').slice(0, 200), a: String(f.a || '').slice(0, 2000) })).filter((f) => f.q && f.a);
    if (patch.body !== undefined) post.body = this.cleanBody(patch.body);
    post.updated = new Date().toISOString().slice(0, 10);
    await this.save();
    return post;
  }

  async remove(slug) {
    const before = this.custom.length;
    this.custom = this.custom.filter((p) => p.slug !== slug);
    if (this.custom.length === before) throw Object.assign(new Error('No such staff post (built-ins cannot be deleted here).'), { status: 404 });
    await this.save();
    return { ok: true };
  }
}

module.exports = { POSTS, bySlug, BlogPosts };
