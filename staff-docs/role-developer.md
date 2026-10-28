# Developer: your guide

You build and fix Tree Host: the website, the dashboard and Staff Console, the API, the staff plugin and the Discord
bot. Read [Start here: onboarding](/staff-docs?doc=onboarding) first; its section 7 covers getting access to the code,
running it on your PC and how we work. This page is your day-to-day.

---

## Your working session

1. **Check in** in Staff Console → **Hours** with what you're working on ("Fixing the backup restore bug").
2. Pull the latest `main` and branch from it (`fix/backup-restore`).
3. Work, test, push your branch, open a pull request.
4. **Check out** with what you did and the pull request link. Hours count while you work on Tree Host, whether or not
   you're in the Staff Console.

## Getting into the code

Tree Host's code lives in the private `Tree-Host/Tree-Host` repository on GitHub. Access comes from a **team**, not
from being added to the repo by hand, so the role you have on the site and the access you have to the code are the
same decision made once.

| Team | Who | What it can do |
|---|---|---|
| **Leads** | Lead Developer | Push, review, merge, and change repository settings |
| **Developers** | Developer | Push branches, open pull requests, review |
| **Developers (trial)** | Developer on a trial period | Read everything, take part in issues and pull requests. **No push** |
| **Security** | Security | Read the code, triage issues and reports. No push |

Ask the Owner to add you to the right team. Nobody should be added to the repository directly: a direct collaborator
is invisible to everyone reading the team list, and gets forgotten when they leave.

### On a trial

You can read every line, comment on anything, and review pull requests. You cannot push a branch. That is the same
line the site draws for the Developer (trial) role — read and run everything, change nothing that outlives the trial.
It is not a comment on you.

How you send work in while on a trial depends on what the Owner has turned on, so **ask before your first change**
rather than writing a day's work with nowhere to put it. See [Known gaps](#known-gaps-in-how-this-is-enforced).

## Known gaps in how this is enforced

Worth saying plainly, because the [Security Policy](/staff-docs?doc=security-policy) says everything ships through a
pull request and you should know exactly how much of that is a rule and how much is a habit:

- **`main` is not protected.** Branch protection and rulesets need a paid GitHub plan on a private repository, and the
  organisation is on the free plan. Anyone with push can commit straight to `main` and force-push over history.
  Nothing stops them but this sentence. Until that changes, *you* are the enforcement: branch, open a pull request,
  get it reviewed.
- **Private forks are off**, so somebody on Developers (trial) has no way to send code in by themselves yet. Turning
  forking on would let any member copy the whole private repository to a personal account, which is the Owner's call
  to make, not a default to drift into.
- **Access is not reviewed on a schedule.** When somebody leaves or changes role, take them out of the team the same
  day, the same way their Tree Host role changes the same day.

## Picking work

- **The roadmap:** `docs/ROADMAP.md` → **Good first tasks** to start, **Bigger features** after. Say which one you're
  taking in the staff channel so nobody builds it twice.
- **Bugs from Support:** they arrive in the staff channel with the server, the time and what the customer saw.
- **Crashes:** Staff Console → **Servers** and the bell. The console and the crash doctor show the error.

## Before you open a pull request

| Check | Command |
|---|---|
| Syntax | `npm run check` |
| Unit tests | `npm run test:unit` |
| End-to-end, for what you touched | Start a demo server with the settings at the top of the `test/*.e2e.js` file, then run it |
| The plugin, if you changed it | `node minecraft-plugin/build.js` (needs a JDK) and test on a local Paper server |
| By hand | Click through what you changed on your local copy, as a customer **and** as staff |

In the pull request: what changed, why, and how you tested it. Keep it to one topic.

## Rules that matter most

- **Never push to `main`.** Branch, pull request, the Owner merges.
- **Never commit a secret**, not even a test-mode key. If you do, tell the Owner at once.
- **No npm dependencies** in `src/` and `public/`.
- **Security-sensitive code** (files, accounts, billing, containers, permissions): read the existing helpers first, and
  point them out in the pull request.
- **Text customers read** must be plain, friendly, and true. If you change how something works, update every page and
  guide that describes it (search the repo for the old wording).
- **A new scheduled job:** follow the rules in onboarding section 7, and add it to the schedule table in section 6.

## Your Staff Console tools

| Tool | Use |
|---|---|
| **Servers** | Every customer's server, console, start, stop, commands. Not their files or settings: ask an Admin if a fix needs them. |
| **System** | Memory, Java versions, the data folder, full error details |
| **Managed Plugins** | The plugins Tree Host puts on every server (the staff plugin and any added by staff) |
| **Audit log** | What staff did and when, to understand a bug report |
| **Blog** | Posts on /blog |

## Releases

Only the Owner deploys: `sudo bash /opt/tree-host/deploy/update.sh` on the machine. Tell them what's in the merge and
anything customers will notice. After a release, help watch /status, the inboxes and the bell for an hour.

## Escalate

| What | To |
|---|---|
| The site or many servers are down | The Owner, right away, in the staff channel |
| You found a security hole | The Owner, privately. Don't open a public issue. |
| A change needs customers' files, or production settings | The Owner or an Admin |
