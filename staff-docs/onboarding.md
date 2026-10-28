# Start here: onboarding

Welcome to the Tree Host team. This guide is for **every new staff member, whatever your role**: what Tree Host is,
your first day, how the week runs, what Tree Host does by itself on a schedule, and where to go next for your role.
Read it top to bottom once; after that, use it as a map.

These guides are for Tree Host staff only. Don't share them, or screenshots of the Staff Console, outside the team.

---

## 1. What Tree Host is, and where it stands

Tree Host is Minecraft server hosting. Customers buy a plan, create servers of any type and version (Paper, Purpur,
Folia, Spigot, CraftBukkit, Fabric, Vanilla, and the Velocity, Waterfall and BungeeCord proxies) and run them from a web
dashboard: console, plugins from Modrinth, files, backups, schedules and more.

| | Today |
|---|---|
| **Stage** | Pre-launch. The website runs in **staging**: accounts, the dashboard and the shared demo server work, but customers can't create their own servers or buy monthly plans yet. |
| **Team** | Started and run by one developer, Daniel (the Owner). You're part of the first team. |
| **Money** | No outside funding. The $2,000 **launch fund** (contributions and Founding Lifetime pre-sales) pays for the first machine. Pre-launch payments are refunded in full if Tree Host doesn't launch. |
| **Hardware** | Planned: one OVH RISE-S dedicated server (Ryzen 7 9700X, 64 GB). Not rented yet. |
| **Website** | demo.treehost.online for now. The staff dashboard and console are on the same site. |

What comes next is in the [roadmap](/docs/roadmap.md): raise the fund, rent the machine, switch payments on, first
paying customer.

**The one rule for anything public:** every word customers or creators read about Tree Host must be true and checkable
against the product. If you're not sure something is true (a feature, a time, a price, a promise), don't say it; ask.

---

## 2. Your first day (every role)

Work through this list. Ask the Owner in the staff channel if you get stuck on any step.

1. **Accept your invite.** The Owner or an Admin sends a one-time invite link (**Staff Console → People → Invite User**)
      with your role. Make your account with it, or sign in and press **Accept** if you already have one.
2. **Turn on two-factor sign-in.** On the real site (any `https://` address) staff can't open the Staff Console without
      it, and staff accounts can't turn it off. Press **Security** under your name in the dashboard: an authenticator app (best) or email codes. Store
      the recovery codes somewhere safe.
3. **Set your Minecraft name** in **Account**. You need it to join customers' servers as staff, and it's your picture
      on the team page.
4. **Team page** (Owner, Admin and Developer only appear there): set a title and a short bio in **Account → Team
      page**, or hide yourself.
5. **Join the Discord** and ask for your staff role and the staff channel.
6. **Open the Staff Console**: **🛠️ Staff Console** under your name in the dashboard, or `/admin`. You only see the parts
      your role is allowed to use (section 4).
7. **Read, in this order:** this guide → [Roles & permissions](/staff-docs?doc=roles) → the guides for your role
      (section 4).
8. **Try the product as a customer would:** open the demo server from the dashboard, start it, run `list` and `tps`,
      look at every tab. Most customer questions are about these screens.

---

## 3. Ground rules

- **Never ask anyone for their password**, and never share a customer's email, servers or payment details with anyone but
  that customer.
- **Check who you're talking to** before changing anything on an account ([Support playbook](/staff-docs?doc=support-playbook), step 1).
- **Everything you do is recorded.** Actions on customers' servers and accounts go into the **Audit log** under your name.
- **Never act on your own account or servers, or a friend's.** You can't act on people with a role equal to or above yours.
- **It's the customer's server.** When you join one in-game, say why you're there and don't change anything without asking.
- **Secrets stay secret.** Never paste Stripe or Firebase keys, server passwords or anyone's session into Discord, a
  ticket or a screenshot. Nobody on the team needs your password, and nobody will ask for it.
- **Ask before you promise.** Refunds, free plans, dates, features: if it isn't yours to decide, pass it on.
- **CSAM, police and legal requests** have exact steps. Follow them word for word
  ([Support playbook](/staff-docs?doc=support-playbook), section 5b).

---

## 4. Your role

The full permission table is in [Roles & permissions](/staff-docs?doc=roles). The Owner can change what each role can do,
so if a button in this guide isn't there for you, your role doesn't have it.

Each role has its own guide with the shift routine, tools and common tasks:
[Support](/staff-docs?doc=role-support), [Security](/staff-docs?doc=role-security),
[Developer](/staff-docs?doc=role-developer), [Admin](/staff-docs?doc=role-admin) and [Owner](/staff-docs?doc=role-owner).
You see the ones your role can use.

### Support

**Your job:** help customers with their servers and accounts, keep the inboxes and live chat answered, and spot rule
breakers.

**Your tools:** Support chat, Servers, People (view), Billing (view), Action logs, **🎮 Join as staff** on any server.
You can warn and suspend, start and stop any server and use its console. You can't open customers' files or settings,
delete anything or change billing.

**First week:**
1. Read the whole [Support playbook](/staff-docs?doc=support-playbook), including the saved replies.
2. Shadow a few chats or tickets before answering on your own.
3. Join the demo server in-game as staff and try `/thstaff`, `/sc` (staff chat), `/thv` (vanish) and `/thinfo`.

### Security

**Your job:** watch for attacks and abuse, and respond to them.

**Your tools:** the **Security** dashboard (risk checks, the attacker list, blocking IPs, force-sign-out), Servers and
their consoles, the Audit log, Action logs, warn and suspend. You can't touch billing, plans or roles, or delete servers.

**First week:**
1. Read the Security checklist in [Running Tree Host](/staff-docs?doc=hosting-guide) (section 10), if your role can open it.
2. Go through every risk check on the Security dashboard and learn what each one means.
3. Learn the in-game security tools: the plugin raises a threat level for hover (fly) hacks, hit spam, chat spam and
   command spam, and alerts Security staff.

### Developer

**Your job:** build and fix Tree Host: the website, dashboard, API, staff plugin and Discord bot.

**Your tools:** Servers and consoles (start, stop, commands), System, Audit log, Managed Plugins, Blog. You can't open
customers' files or settings, or manage money or people.

**First week:** read section 7 of this guide, then [CONTRIBUTING.md](https://github.com/Tree-Host/Tree-Host/blob/main/CONTRIBUTING.md)
and `docs/ARCHITECTURE.md` in the repo. Run Tree Host on your own PC and pick a task from **Good first tasks** in
`docs/ROADMAP.md`.

### Admin

**Your job:** run the business side with the Owner: people, billing, plans, promo codes, creators, appeals and settings.

**Your tools:** everything in the Staff Console except machine-level settings and editing roles. You can ban, decide
appeals, give free plans and manage every server, including files and settings.

**First week:**
1. Read the [Support playbook](/staff-docs?doc=support-playbook) (sections 4 to 6 are mostly yours) and
   [Legal: providers and DPA](/staff-docs?doc=legal).
2. Learn the recurring work in section 5 of this guide: most of the monthly checks are yours.
3. Creators: **Applications** (accept or deny) and **Creators** (codes, payouts due, the creator's own account).

### YouTuber (creators)

Not a staff role: a customer account with creator perks (an in-game badge, a join announcement, joining full servers).
Creators don't see the Staff Console. If you manage creators, see [Roles & permissions](/staff-docs?doc=roles) (Creator
perks) and section 5 below (payouts).

---

## 5. How the week runs

### Being available

- **Check in and out** in Staff Console → **Hours** (or the **Check in** button under Notifications), with a short note of
  what you did when you check out. That's how your hours are logged. A shift left open closes by itself after 12 hours
  and an Admin has to correct it; forgot to check in? Ask an Admin to add the shift.
- **Tell the team when you're on and off** in the staff channel. The Owner posts the team's schedule there; that's the
  one place to check who is covering when.
- **Live chat shows Tree Host as online** whenever someone who can answer chats has the dashboard or Staff Console open. Keep
  it open while you're covering, and close it when you're done, so customers aren't told someone is there when nobody is.
- **Reply targets:** every email, ticket and chat gets a reply **within 24 hours**; priority problems (a customer's server
  down, payments, security) **within 4 hours**. "I'm looking into it" counts as a first reply.
- **Hand over** anything unfinished in the staff channel before you go: who, what, and what's left.

### Recurring work

| How often | What | Who | Where |
|---|---|---|---|
| Every shift | Answer Support chat, support@, Discord tickets | Support and up | Staff Console → Support chat; the inboxes |
| Every shift | Check **Action logs** for appeals waiting | Admins | Staff Console → Action logs |
| Daily | Look at **Activity** for crashes, failed payments and new sign-ups | Admins | Staff Console → Overview / Activity |
| Daily | **Creators**: any **payout due**? Send it, then **Mark payout** | Admins | Staff Console → Creators |
| Daily | Glance at the **Security** dashboard and **/status** | Security, Developers | Staff Console → Security; /status |
| When it happens | Contributions or Founding Lifetime paid through the Stripe link: add them to the wall | Admins | Billing → Launch fund → Supporters wall |
| When it happens | A bill is paid or a price changes: update the costs receipt | Admins | Billing → Launch fund → Costs |
| End of the month | Export staff hours (Hours → **This month** → **CSV**) | Admins | Staff Console → Hours |
| First Monday of the month | **Monthly business check** (revenue, capacity, chargebacks, support load, cancellations) | Owner, Admins | [Running Tree Host](/staff-docs?doc=hosting-guide), section 8 |
| Every month or two | **Price comparison**: check other hosts' prices and set **Checked on**. Never guess a price. | Admins | Staff Console → Plans → Price comparison |
| Every 3 years | Renew the DMCA agent registration | Owner | U.S. Copyright Office |

### Releasing updates

1. Developers push to GitHub (see section 7).
2. The Owner (or someone they choose) runs `sudo bash /opt/tree-host/deploy/update.sh` on the machine. Running Minecraft
   servers are stopped cleanly, and the ones set to **Start automatically** come back.
3. **Tell customers before big updates**, and update when the fewest people are playing (avoid evenings and weekends in
   your customers' time zones).
4. After an update, check **/status** and a few servers, and watch the inboxes for an hour.

---

## 6. What Tree Host does by itself (the schedule)

Many "why did my server…?" questions are answered by this table. Times come from the code; a customer sees most of these
in their server's console or Activity.

### Customers' servers

| What | When | What the customer sees |
|---|---|---|
| **Sleep when empty** | After **15 minutes** with nobody online (on by default for new servers; the owner can pick 5 minutes to 2 hours, or turn it off). Checked every 30 seconds. Proxies never sleep. | The server stops cleanly. The server list shows it sleeping; the first player to join gets a "starting" message and can join about 30 seconds later. |
| **Restart after a crash** | Right after a crash (on by default for new servers). | The server comes back by itself; the crash doctor explains the error in the console. |
| **Automatic backups** | Every **6 hours, 12 hours or day**, if the owner turned them on (checked every 10 minutes). Customer servers keep the **3** newest automatic backups and up to **5** of their own. | Backups appear in the Backups tab. |
| **Scheduled tasks** | Set by the owner: daily at a time (in the server's time zone, on chosen days) or every N hours. Checked every 20 seconds. Up to 20 tasks per server. | Restarts count down in chat: 60, 30, 10, 5, 4, 3, 2, 1 seconds. |
| **Performance graphs** | One sample a minute while the server runs; the last 24 hours, kept in memory (a restart of Tree Host clears them). | The Performance tab. |
| **Memory and disk** | Memory every 15 seconds; disk every 30 minutes. | Live numbers on the server page. Over the plan's disk allowance, the server can't start until files are removed. |
| **Staff plugin** | Kept up to date on every plugin server every 30 seconds. Customers can't remove it; it comes back. | Nothing, until staff join. |

### Billing and accounts (every 5 minutes)

| What | When |
|---|---|
| **Failed payment** | The server keeps running for **3 days**, then stops until the payment goes through. |
| **Plan ended** (canceled, or a free plan's time ran out) | Servers stop. They and their backups are **deleted 14 days** after the plan ends. |
| **Checkout records** | The buyer's IP and browser are removed **3 years** after the plan ends (Privacy Policy). |

### Moderation (every minute)

| What | When |
|---|---|
| **Suspensions with an end date** | End by themselves; the customer is told. |
| **Moderation records** | Deleted **3 years** after the action ends. Actions still in force (a permanent ban) are kept. |
| **Repeat copyright infringers** | On a third valid copyright notice within 12 months, staff get a notice: the Terms say the account is closed. |

### The site and the machine

| What | When |
|---|---|
| **Staff shifts left open** | Closed by themselves after 12 hours (checked every 5 minutes) and flagged; Admins get a notice to correct them. |
| **Status checks** for /status | Every minute. |
| **Attack detection** (auto-block, failure spikes) | Every 5 minutes; Discord alerts for staff who turned on security notifications. |
| **Whole-machine backup** | Every night at **04:30** (machine time); the newest 3 are kept on the machine. |
| **Page-view counts** | Kept 180 days. |
| **Shared demo server** | If someone stops it, it starts again by itself a few minutes later, so the next visitor finds it running. |

---

## 7. For developers

### Getting access to the code

The code is in a **private** GitHub repository, `Tree-Host/Tree-Host`. Access is given person by person.

**You (the new developer):**

1. Make a GitHub account if you don't have one, and **turn on two-factor sign-in** on it (GitHub → Settings → Password
   and authentication). You won't be added without it.
2. Send your GitHub **username** to the Owner in the staff channel. Never send a password or a token.
3. Accept the invite GitHub emails you (or open github.com/Tree-Host/Tree-Host and accept the banner).
4. Install [Git](https://git-scm.com) and [Git LFS](https://git-lfs.com) (videos, sounds and `.zip` files are stored with
   LFS), then:
   ```bash
   git lfs install
   git clone https://github.com/Tree-Host/Tree-Host.git tree-host
   cd tree-host
   ```
   GitHub asks you to sign in the first time; the [GitHub CLI](https://cli.github.com) (`gh auth login`) or Git
   Credential Manager does this for you.

**The Owner (adding someone):**

- GitHub → the repo → **Settings → Collaborators and teams → Add people** → their username → role **Write**.
  Or from a terminal: `gh api -X PUT repos/Tree-Host/Tree-Host/collaborators/USERNAME -f permission=push`.
- **Write** lets them push branches and open pull requests. Don't give **Admin** or **Maintain**: those can change repo
  settings, add people or delete the repo.
- Add them as a repo collaborator, not as a member of the Tree-Host organization: organization members can read every
  repo in it.
- When someone leaves: remove them the same day (**Collaborators and teams → Remove**), and change any secret they ever saw.

**What developers don't get:** the production machine (SSH), the Stripe, Firebase and Resend dashboards, the
`.env` files with keys, and the deploy key. Only the Owner deploys (section 5). Work locally with fake payments
(below), or with your own Stripe **test** keys in `test-site.env`, which is never committed.

**Never commit a secret.** No keys, tokens, webhook secrets or passwords in code, docs or commit messages, even test-mode
ones: once pushed, they stay in the history. Write `set as TREEHOST_STRIPE_SECRET_KEY` instead. If you commit one by
mistake, tell the Owner right away so it can be changed.

**Pushing to `main`:** the repo is on GitHub's free plan, which can't lock `main` on a private repo. So it's a team
rule instead: **never push to `main`.** Push a branch, open a pull request, and the Owner reviews and merges it.

### Run it on your PC

You need Node.js 20 or newer. The main app has no npm dependencies.

```bash
TREEHOST_PUBLIC_URL=http://localhost:8766 BILLING_DEMO=1 node src/server.js
```

Open http://localhost:8766: the whole site with fake payments, and the first account becomes the Owner. On Windows:

| Script | What it's for |
|---|---|
| `Start.bat` | The full test site on your PC (its own `test-site-data` folder). |
| `Start-Local.bat` | Your own PC only, no logins, a role switcher in the sidebar to test what each role sees. |
| `Start-Share.bat` | The site shared on your local network (data in `share-data/`). |
| `Start-Testers.bat` | A private copy for invited testers through a Cloudflare tunnel. |

Real Minecraft servers download Java and the server jar the first time. For container isolation on Windows or macOS,
run Docker Desktop and set `TREEHOST_ISOLATION=docker`.

### How we work

- Branch from `main`, one topic per branch, small pull requests that say what changed and how you tested it.
- Commit messages: `feat:`, `fix:`, `docs:`, `perf:`, `style:` and a short summary, then why.
- **Run the checks** before pushing:
  - `npm run check` (syntax) and `npm run test:unit` (no server needed)
  - end-to-end suites start a demo server first; the exact settings are at the top of each `test/*.e2e.js` file
- **Code rules:** no npm dependencies in `src/` and `public/`; CommonJS, `'use strict'`, 2 spaces, single quotes;
  comments explain why. Anything touching files, accounts, billing or containers needs extra care. Never commit secrets.
- **Writing for users:** plain, friendly English that says what to do next, and true (section 1).

### Where things are

| Path | What |
|---|---|
| `src/server.js` | The web server, every API route, permissions, and the scheduled jobs in section 6 |
| `src/instances.js` | One Minecraft server: files, process or container, backups timer, memory and disk polling |
| `src/billing.js` | Plans, Stripe, the 5-minute billing tick, donations and the supporters wall |
| `src/creators.js` | The creator program: codes, commission, payouts |
| `src/moderation.js` | Actions, appeals, record retention, copyright strikes |
| `src/store.js` | Saving collections to Firebase (only what changed) and the local copy |
| `public/` | The website and dashboard (`app.js` dashboard, `team.js` Staff Console, `site.js` public pages) |
| `minecraft-plugin/` | The staff plugin. Build with `node minecraft-plugin/build.js` (needs a JDK; the built jar is committed) |
| `discord-bot/` | The Discord bot (its own package, see its README) |
| `staff-docs/` | These guides (served only to staff) |
| `docs/` | `ARCHITECTURE.md`, `ROADMAP.md`, `SCALING.md` |
| `deploy/` | Install, update, backup and health-check scripts for the machine |

### Adding something that runs on a schedule

Follow the jobs already in `src/server.js`:

- Use `setInterval` with the interval written as a sum (`5 * 60 * 1000`), and say in a comment what it does and why that
  interval.
- Catch every error inside the job and log it; a scheduled job must never crash the process.
- Be cheap: jobs run for every server, so check the quick condition first (`if (!task.enabled) continue;`).
- Don't save on every tick. Save only when something changed (the stores throttle writes for you).
- If customers see the result, add a line to section 6 of this guide.

---

## 8. When something goes wrong

| Problem | Who | First step |
|---|---|---|
| A customer's server won't start or keeps crashing | Support | The console's red lines and the crash doctor ([playbook](/staff-docs?doc=support-playbook), section 3) |
| Many servers down at once, or the site is slow or down | Developers, Owner | Post in the staff channel right away; check /status and `journalctl -u tree-host -f` |
| Hacked account, leaked data, someone probing the site | Security, Owner | Tell the Owner right away; the Security dashboard |
| Refunds, disputes, billing errors | Admins | billing@ |
| Copyright notices | Support, Admins | [Playbook](/staff-docs?doc=support-playbook), section 5b |
| Anything that might be CSAM | Owner, immediately | Don't open the files ([playbook](/staff-docs?doc=support-playbook), section 5b) |
| Police or legal requests | Owner only | Don't reply yourself |

---

## 9. Words you'll hear

| Word | Meaning |
|---|---|
| **Plan** | What a customer pays for: Sapling (2 GB), Oak (4 GB), Redwood (8 GB) monthly, or Lifetime / Founding Lifetime once. A monthly plan holds any number of servers; one can always run, more when the machine has room. |
| **Sleeping** | A server stopped because nobody was online. It starts again when someone joins. |
| **Staging** | The pre-launch mode: everything works except creating servers and buying monthly plans. |
| **Demo server** | One shared, simulated server anyone signed in can try. No real Minecraft runs on it. |
| **Launch fund** | The $2,000 being raised to rent the first machine (/contribute). |
| **Action number** | `TH-000012`: the number of a warning, suspension, ban or deletion. Customers quote it in appeals. |
| **Staff plugin** | The Tree Host plugin on every plugin server: staff badges, staff chat, vanish, kick protection. |
| **Creator code** | A creator's referral code (`demo.treehost.online/CODE`). |
| **Payout due** | A creator's balance reached their minimum: an Admin sends the money and marks it. |

---

## 10. All the staff guides

| Guide | For |
|---|---|
| **Start here: onboarding** (this page) | Everyone |
| Your role's guide: [Support](/staff-docs?doc=role-support), [Security](/staff-docs?doc=role-security), [Developer](/staff-docs?doc=role-developer), [Admin](/staff-docs?doc=role-admin), [Owner](/staff-docs?doc=role-owner) | Each role (and the roles above it) |
| [Support playbook](/staff-docs?doc=support-playbook) | Support and up: requests, common fixes, taking action, copyright, escalation, saved replies |
| [Roles & permissions](/staff-docs?doc=roles) | Everyone: what each role can do, creator perks, adding staff |
| [Running Tree Host](/staff-docs?doc=hosting-guide) | Developers, Admins, Owner: the machine, payments, email, day-to-day, updates, security |
| [Legal: providers and DPA](/staff-docs?doc=legal) | Admins, Owner |

Something here wrong or missing? Say so in the staff channel, or fix it: it's `staff-docs/onboarding.md` in the repo.
