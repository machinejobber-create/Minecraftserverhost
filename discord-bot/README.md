# Tree Host Discord bot

Builds the whole Tree Host Discord server and keeps its interactive parts running.

- **`npm run setup`** (run once, safe to re-run): server name and icon, 10 roles, 6 categories, 26 text/voice/forum
  channels, every permission, 8 info embeds with buttons, 6 AutoMod rules, safety settings, Community mode.
- **`npm start`** (keep running): the **Verify** button, self-assigned ping roles, private **support tickets** with
  transcripts, welcome messages, new **YouTube** uploads as embeds, **DISBOARD bump reminders**, a rotating
  custom status, and **slash commands**:

  | Command | Who | What it does |
  |---|---|---|
  | `/help` | everyone | Lists commands |
  | `/stats` | everyone | Approximate members, open tickets, public servers online and launch-fund progress |
  | `/announce`, `/say` | admins | Post an announcement embed / any message |
  | `/status` | admins | Online · maintenance · problems · outage · pre-launch in #status (with ping) |
  | `/goal` | admins | Launch fund progress bar ("$15 of $2,000") |
  | `/supporter` | admins | Supporter 💚 role + thank-you |
  | `/youtube-check`, `/youtube-post` | admins | Check for / post a video embed now |
  | `/setup` | admins | Re-run the server setup from Discord |
  | `/customer`, `/ticket add·remove·close`, `/purge`, `/slowmode` | staff | Support and moderation |

The layout lives in [`src/config.js`](src/config.js) and the embed text in [`src/embeds.js`](src/embeds.js).
To change the server, edit those and run `npm run setup` again: it updates what exists and creates what's missing.

`/stats` refreshes Discord's approximate member count and counts open ticket channels without showing their names
or contents. It reads publicly listed servers and launch-fund totals from the website. The simulated demo is excluded
from servers online; private/unlisted servers are not counted. Failed sources show **Unavailable**, while the other
figures remain visible. The fund uses the website's currency, amount and goal, not the manually entered `/goal` value.

## 1. Create the bot (once, about 5 minutes)

1. Go to the [Discord Developer Portal](https://discord.com/developers/applications) → **New Application** → name it
   `Tree Host` → Create.
2. **General Information:** copy the **Application ID**. Upload the Tree Host logo as the app icon if you like.
3. **Bot** (left menu): **Reset Token** → copy the token. Turn **Public Bot** off (only you can add it).
   No privileged intents are needed.
4. In this folder, copy `.env.example` to `.env` and fill in:
   - `DISCORD_TOKEN`: the token. **Never share it or paste it anywhere**; anyone with it controls the bot.
   - `DISCORD_CLIENT_ID`: the Application ID.
   - `DISCORD_GUILD_ID`: in Discord, **Settings → Advanced → Developer Mode** on, then right-click your server
     icon → **Copy Server ID**.
   - `TREEHOST_PUBLIC_URL`: the website `/stats`, outage posts and the launch fund bar read. Use
     `https://demo.treehost.online` during staging and `https://treehost.online` after launch. For local tests, use
     your local website URL. If it's missing, `/stats` uses the launch address and the bot doesn't watch for outages
     or update the fund bar.

## 2. Build the server

```bash
npm install
npm run check     # validates the layout offline
npm run invite    # prints the link to add the bot: open it, pick your server, approve
npm run setup     # builds everything (about a minute)
```

Use a **new, empty server** you own (Discord → **+** → Create My Own). Setup also works on an existing server: it
reuses channels and roles with the same names and leaves everything else alone.

After setup, in **Server Settings → Roles**, make sure the bot's own role (`Tree Host`) is at the **top**, and give
yourself the **Founder** role.

## 3. Keep the bot running

The buttons only work while `npm start` runs.

Restart the bot after updating it: slash commands, including `/stats`, register automatically when it connects.
You do not need to rerun server setup just to register a new command.

- **On your PC:** double-click `Start-Bot.bat`. It restarts the bot if it crashes, keeps the PC awake, and won't start
  a second copy. `Install-Autostart.bat` starts it with Windows (`Remove-Autostart.bat` undoes that).
- **24/7 on Render** (recommended — nothing of yours has to stay switched on): it rides along in the
  website's service, so there is nothing extra to pay for. See below.
- **24/7 on the Tree Host server** (once it's rented):
  ```bash
  cd /opt/tree-host/discord-bot && sudo -u treehost npm install --omit=dev
  sudo cp tree-host-discord.service /etc/systemd/system/
  sudo systemctl daemon-reload && sudo systemctl enable --now tree-host-discord
  ```
  Copy `.env` and `state.json` from your PC into `/opt/tree-host/discord-bot/` first (`state.json` remembers which
  channels and messages setup created).

Run the bot in **one** place at a time. Two copies on the same server answer every button twice.

### Hosting it on Render

The bot runs **inside the website's own service** (`tree-host-web` in [`render.yaml`](../render.yaml)) — not
as a service of its own. Render bills per service and the bot listens on no port, so a second service would
only have added cost. [`deploy/render-start.js`](../deploy/render-start.js) starts both in the one container:

- The **website** is what Render health-checks. If it stops, the launcher stops too and Render restarts
  the service.
- The **bot** is secondary. If it crashes it is restarted on its own — 5s, 10s, 20s, 60s, 120s — and the
  website is never interrupted. If it exits instantly five times in a row, that is a configuration problem
  rather than a crash, so the launcher stops retrying and says so in the log instead of looping forever.
  The website keeps serving throughout.
- Its output is prefixed **`[discord]`** in the Render log, so you can tell the two apart.

Leave `DISCORD_TOKEN` unset and the service runs the website only, with one line in the log saying the bot
is not starting. Nothing else changes.

The service mounts a 1 GB disk at `/var/data` and the bot's state lives at `/var/data/state.json`. That
matters: everything outside the disk is wiped on every deploy, and the bot stops on purpose when it can't
find that state (*"Run npm run setup first"*), so without the disk it would stop working after the first
redeploy. A service with a disk runs a single instance, which the bot needs anyway — two copies answer
every button twice.

**Moving the bot over:**

1. Point the service at the launcher.
   - **Docker runtime** (what `treehost.online` uses): the [`Dockerfile`](../Dockerfile) already installs
     discord.js, copies the bot's source and starts the launcher as its `CMD`. The only thing to change is
     **Settings → Deploy → Docker Command**: it overrides `CMD`, so while it says `node src/server.js` the
     bot never starts. Clear it, or set it to `node deploy/render-start.js`.
   - **Node runtime:** re-sync the Blueprint (the bot is part of the same `render.yaml`), or set the
     **Build Command** to `npm install && npm install --prefix discord-bot --omit=dev` and the
     **Start Command** to `node deploy/render-start.js`.

   Then add the disk (**Settings → Disks**), mounted at `/var/data`.
2. On **`tree-host-web` → Environment**, add the bot's variables. Everything marked `sync: false` has to
   be typed in:
   - `DISCORD_TOKEN`, `DISCORD_CLIENT_ID`, `DISCORD_GUILD_ID` — the same values as your local `.env`
   - `BOT_STATE_JSON` — paste the contents of [`state.seed.json`](state.seed.json), which is that
     snapshot kept in the repo so you do not need the file from a particular PC. It is deliberately
     one line, so you can open it, select all and paste
   - `BOT_API_SECRET` — role sync now runs in the same process as the site, but still set it: the bot
     calls the site over HTTP and both sides compare this value.
3. Deploy. On the first run the bot writes `BOT_STATE_JSON` to `/var/data/state.json` and adopts the
   server you already built, instead of asking you to run setup again. The log says
   `Seeded /var/data/state.json from BOT_STATE_JSON.`
4. **Stop the old copy** — `Remove-Autostart.bat` on your PC, or
   `sudo systemctl disable --now tree-host-discord` on the server.
5. Once it's running, clear `BOT_STATE_JSON`. The disk has the file now and the bot keeps saving there;
   leaving a stale copy in an env var only risks confusion (the file on disk always wins).

`npm run setup` on Render: open the service's **Shell** tab and run `node discord-bot/src/setup.js`. It
writes to the same disk, so the running bot picks the new IDs up.

#### `state.seed.json`

`state.json` itself is gitignored: the bot rewrites it while it runs (bump timers, the last YouTube
video it saw, the fund total), so committing it would mean constant noise and the risk of committing
a half-second of runtime state. [`state.seed.json`](state.seed.json) is a committed **snapshot** of it
for exactly one purpose — pasting into `BOT_STATE_JSON` on a host, from the repo rather than from
whichever machine last ran setup.

Refresh it after anything that changes the server's structure (`npm run setup`, a new channel or role):

```bash
npm run seed        # rewrites state.seed.json from state.json
```

It holds Discord IDs and the invite link — no token, nothing secret. The live file always wins: the
seed is only ever read when a host has no state at all.

#### What the bot can and cannot read

Sharing a container does not mean sharing secrets. The launcher hands the bot an **allowlist** - only
the eight variables it actually reads - so the payment, email and Firebase credentials on the service
(`STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `FIREBASE_SERVICE_ACCOUNT`, `RESEND_API_KEY`) are not in
its environment at all. This matters because the bot is the only part of Tree Host with npm
dependencies: discord.js and its tree. A bad release anywhere in that tree runs with what the bot can
read, and that is now a Discord token and a site URL.

It runs the other way too: the website never reads `DISCORD_TOKEN`, so it is not given it. A flaw in
the website cannot be turned into control of the Discord server.

Because it is an allowlist, a credential added to the service later is withheld by default - nobody has
to remember to exclude it. `npm run test:launcher` (in the repo root) checks all of this, including by
spawning a real child process and confirming it cannot read the Stripe key.

**Env vars the bot uses:** `BOT_STATE_FILE` (set to `/var/data/state.json`), `BOT_STATE_JSON` (one-time
seed), `DISCORD_TOKEN`, `DISCORD_CLIENT_ID`, `DISCORD_GUILD_ID`, `BOT_API_SECRET`, `TREEHOST_PUBLIC_URL`,
`YOUTUBE_CHANNEL_ID`. Locally none of this changes: without `BOT_STATE_FILE` the state stays in
`discord-bot/state.json` exactly as before, and `.env` still works.

## What's in the server

| Category | Channels | Who |
|---|---|---|
| 📌 INFORMATION | welcome (Verify), rules, announcements, youtube, roles (ping buttons), faq | Everyone reads, staff posts |
| 🌳 TREE HOST | plans, launch-fund, status, suggestions (forum with tags) | Everyone reads; members post suggestions |
| 💬 COMMUNITY | general, minecraft, showcase, off-topic, bot-commands | Verified members |
| 🎫 SUPPORT | get-help (Open a ticket), help-chat; tickets appear here | Verified members |
| 🔊 VOICE | Lounge, Minecraft 1, Minecraft 2, Chill (10 max), AFK | Verified members |
| 🛠️ STAFF | staff-chat, mod-log, ticket-log, Staff voice | Staff only |

**Roles:** Founder, Admin (both administrator), Moderator (kick, ban, timeout, manage messages), Support Team
(manage messages, timeout), Supporter 💚 (donors), Customer, Member (from Verify), and the ping roles
📢 Announcements, 🎬 YouTube, 📊 Status Updates.

**AutoMod** (staff and staff channels exempt; alerts go to #mod-log): slurs and sexual content, spam, mention spam
(5+ mentions → 10 min timeout, raid protection on), Discord invite links, scam links and "free Nitro" phrases
(1 hour timeout), and password/token phishing.

**Safety settings:** members need an account older than 5 minutes, images from everyone are scanned, notifications
default to @mentions only, and Discord's join messages go to #mod-log instead of chat.

## Outages and the launch fund

The bot checks the website every minute. If it can't reach the site, or a service on the status page fails, on two
checks in a row, it posts in #status and pings 📊 Status Updates, then posts again when things recover. Use `/status`
for planned maintenance: while it says Maintenance, the bot posts nothing. Before launch, #status goes back to
Pre-launch after a recovery. The bot stays quiet if its own connection is the problem, including when an internet
provider's filter blocks the site.

Every 5 minutes it also copies the raised total and goal from the website to the #launch-fund bar. A number typed with
`/goal` only lasts until then, so count money raised outside the site with "Raised elsewhere" in the Staff Console.

## Linked accounts

Customers link their Discord account from the Account page. With `BOT_API_SECRET` set here and on the website, the
bot checks `/api/bot/linked` every minute for changes and checks everyone linked every 5 minutes. It gives and removes
Customer, Founding Lifetime, YouTuber, Streamer, TikToker and Creator, and it only removes a role from someone who
linked. `/customer` still works for anyone else. Run `npm run setup` once after updating to create the new roles, and
keep the bot's role above them in Server Settings → Roles.

The website also needs `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET` and `BOT_API_SECRET`, and
`<website>/api/account/discord/callback` added as a redirect under OAuth2 in the Discord Developer Portal. If the
site's list can't be read, no roles change, and a list that would strip most people at once is refused.

## Tests

Run `npm test` in this folder after `npm ci`. `test/watch.test.js` covers outage detection and the fund. The `/stats` tests cover command registration and reply handling,
ticket filtering, website totals, zero values, source failures and request timeouts. They use Discord fixtures and
a local HTTP server, so no bot token, live Discord messages or payment credentials are needed. CI runs them with the
bot's existing `npm run check` validation.
