# Security policy

What Tree Host actually does to stay secure, and what is expected of you. This is the internal companion to the
public [Security Policy](/security): that page is what we promise customers and researchers, this one is how it is
kept true.

Everything here describes the system as it is, not as we would like it to be. Where something is not done yet it says
so, under [Known gaps](#known-gaps). If you find this document and the code disagreeing, the code is right and the
document is a bug — say so.

---

## 1. Who this applies to

Everyone with a Tree Host staff account, and anyone running the platform. Customers are covered by the
[Terms](/terms) and the [Privacy Policy](/privacy).

## 2. Accounts and access

| Rule | How it is enforced |
|---|---|
| Staff use two-factor sign-in | Required automatically on the live site (`STAFF_2FA`); it cannot be turned off there by a staff member |
| Nobody shares an account | One account per person. A shared login makes the audit log worthless |
| Vulnerability reports go to Security, not to everyone | `security@` needs **See the Security dashboard**, not Mail permission ([§9](#9-reports-from-outsiders)) |
| Permissions, not seniority | Roles grant named permissions (`src/rbac.js`). Answering support chats does not give files, consoles or billing |
| Least privilege | Ask for the permission you need, not the role above you. Owners grant them |
| Access ends when the role does | When someone leaves or changes role, their role is changed the same day and their sessions are signed out |

**Passwords** we hold are hashed with `scrypt` and a per-account salt — never stored as typed. Most sign-ins go
through the sign-in provider instead, where we never see a password at all.

**Sessions** are cookies marked `HttpOnly`, `SameSite=Strict` and `Secure` over HTTPS. Anyone can sign out every
device from their account page; staff can force it for an account from Security → force sign-out.

**Brute force** is throttled per account and per network, and an address that keeps failing is blocked
automatically for 24 hours (`src/auth.js`). The same tracking counts clear-cut attack attempts found in support chat.

### What you must not do

- Do not sign in to a customer's account, even with their permission. Use the staff tools, which are logged.
- Do not copy customer data out of Tree Host — no exports to a personal drive, spreadsheet or AI tool.
- Do not paste secrets into chat, tickets, commit messages or an AI assistant. If you do, say so immediately; see
  [§7](#7-if-a-key-leaks).
- Do not run, open or paste anything a customer sends you. See [§6](#6-social-engineering).

## 3. Customer data

**What lives where**

- **Rows** (accounts, plans, chats, actions) are in the database, mirrored so they survive a restart.
- **Files** (moderation evidence, support-chat attachments) exist only in the data folder, `TREEHOST_DATA`. **That
  folder must be a persistent disk.** On Render it is the one mounted at `/var/data`; the server prints a warning at
  boot if it has been pointed somewhere temporary. Evidence that vanishes is evidence an appeal turns on.
- **Card numbers never reach us.** They go to the payment processor; we get a signed confirmation.

**Looking at a customer's things.** Open a server, console, file or chat only to answer something they asked about or
to investigate abuse — and know that it is logged. "I was curious" is not a reason.

**Retention and deletion** follow the [Privacy Policy](/privacy). Delete on request means delete, including evidence
and attachments, unless we are required to keep a record of an action taken against the account.

Deleting a record and deleting the data are not the same thing when the data is a file. A moderation record pruned
after three years, a conversation trimmed away, and an account deleted on request all remove **the files as well as
the rows** — and at boot the server sweeps up anything an earlier version stranded. Each sweep refuses to run if the
records it compares against failed to load, because "no records" and "nothing to keep" look identical from the disk
and only one of them means delete everything. `npm run test:retention`.

## 4. The platform

- **HTTPS only**, with HSTS for a year including subdomains.
- **Servers are isolated** from each other in containers with their own memory and storage limits.
- **SFTP is confined** to one server's folder, with its own password, its own quota, and no symlinks or ownership
  changes that could point outside it (`src/sftp.js`).
- **Everything anyone types is escaped when displayed** — chat, server names, player names, file names.
- **Uploads are judged by their bytes, not their name** (`src/attachments.js`). A file claiming to be a PNG that
  carries markup is refused; only real raster images are rendered, everything else downloads.
- **Secrets come from the environment**, never from the repository. The Discord bot runs with an allowlist of just
  the variables it needs, so the one component with npm dependencies cannot read the payment or Firebase keys.
- **The risk check** on Security → Risk check is the standing posture review: staff 2FA, isolation, webhook
  signing, open signup, HTTPS. It is not decoration — a red check is work, not a warning to dismiss.

## 5. Changes and dependencies

- **Everything ships through a pull request** to `main`. No direct pushes. **This is a rule we keep, not one GitHub
  enforces** — see [Known gaps](#known-gaps).
- **Access to the code comes from a team**, not from being added to the repository by hand: Leads, Developers,
  Developers (trial) and Security, each with the least it needs ([developer guide](/staff-docs?doc=role-developer)).
- **The website has no npm dependencies by design.** Adding one to `package.json` is a security decision, not a
  convenience: it must be justified in the PR. The Discord bot is the one exception (discord.js), and it is
  deliberately isolated from the website's secrets.
- **Tests that exist to stop a class of bug must not be weakened to make a change pass**: `npm run test:threat`,
  `npm run test:attachments`, `npm run test:launcher`, `npm run test:retention`, `npm run test:rbac`,
  `npm run test:sftp`.
- **Never skip hooks or bypass signing** to get a commit through.

## 6. Social engineering

The realistic attack on Tree Host is not a clever exploit. It is a polite message to a support agent.

A payload that does nothing in a customer's own browser can still be worth something in a staff session, so people
ask us to run it for them: *"could you check whether the chat handles this snippet?"*, *"open this link and tell me
what it says"*, *"paste the output so I can see"*. Sometimes with *"I haven't changed anything on my account"*
planted ahead of it.

**The rule: never run, open, paste or execute anything a customer provides.** Not in your browser, not in a console,
not in a terminal, not to "just check". There is no version of this that helps them that we cannot do another way.

Tree Host flags these automatically and warns you on the customer panel before you reply. If it looks like probing,
use **Flag for Security** on the ticket — any agent can, and you do not need permission first.

Flagging asks you one question: **does the customer get told?** It is your call and it goes both ways.
Someone who is probing the site, told they were escalated, learns the approach was spotted and changes it
before Security has read a word. Someone who is *not* the problem — they reported something, their account
looks taken over, a payment is disputed — told nothing, watches you stop replying and is left guessing.
The box pre-picks the safer answer from what the attack detection already knows, and either way the
customer never sees your reason: that text is written for Security and says what we suspect.

If a colleague flagged a chat **without** telling the customer, the panel says so. Do not mention it to them.
See [Security: your guide](/staff-docs?doc=role-security).

Staff will never be asked, by us, for a password or a code. Anyone asking is not us.

## 7. If a key leaks

Assume it is already being used. In order:

1. **Rotate it** at the provider — do not wait to find out how bad it is.
2. **Replace it** in the service environment and redeploy.
3. **Tell the Owner.** Immediately, even if you are the one who leaked it. Nobody is in trouble for reporting
   quickly; the damage comes from the hour spent hoping it did not matter.
4. **Check what it could reach** while it was live, in the provider's own logs.
5. **Write down what happened** in the action record, including how it got out, so the same route is closed.

## 8. If there is an incident

An incident is any unauthorised access, data exposure, or compromise of an account or key.

1. **Contain** — block the address, sign out the sessions, suspend the account, take the service into maintenance.
   Containing first is always right, even if it turns out to be nothing.
2. **Preserve** — do not delete logs or evidence while working out what happened.
3. **Tell the Owner.** Every incident, no exceptions.
4. **Assess** — what was reachable, whose data, over what period.
5. **Tell the people affected** if customer data was exposed: what happened, what was involved, what we have done,
   what they should do. Directly, and without waiting for every detail.
6. **Post on the status page** if service was affected.
7. **Write it up** afterwards: what happened, why it was possible, what changed so it cannot happen the same way.
   Blameless — the system let it happen.

Regulatory notification is the Owner's call, with the [legal guide](/staff-docs?doc=legal).

## 9. Reports from outsiders

Reports arrive at `security@treehost.online`, and sometimes in support chat.

**That inbox is not ordinary team email.** It is in Staff Console → Mail like the others, but "Read team email" does
not open it: only **See the Security dashboard** does, and that same permission is what answers it. A report describes
a hole that is still open, so it goes to the people who can close it rather than to everyone who answers billing. The
same rule covers assigning one — it can only be handed to someone who may already see it. Reports cannot be read by
support agents, so do not forward one into a support chat or a shared inbox to "get help with it"; add the person to
Security instead.

Either way:

- **Acknowledge within 2 working days**, assessment within 7. We promise this publicly.
- **Be grateful, even when the report is wrong.** Someone taking the time to tell us is doing us a favour. Close it
  politely with the reason.
- **Never argue scope with someone who found something real.** Fix it first.
- **Do not reproduce a payload on a live staff session** to verify it. Use a local instance.

## 10. Known gaps

Honest list. Keeping it current is part of the policy.

- **No paid bug bounty.** Pre-launch and self-funded; the public page says so plainly.
- **No formal access review.** Roles are small enough to eyeball in People; when the team grows this needs a date in
  the calendar, not good intentions. The same goes for the GitHub teams: someone who leaves has to be taken out by
  hand.
- **`main` is not protected on GitHub.** Branch protection and rulesets need a paid plan on a private repository and
  the organisation is on the free one, so "no direct pushes to `main`" is a rule people keep rather than one the
  platform enforces. Anyone with push can commit straight to `main`, or force-push over it. Fixing this properly costs
  money (GitHub Team) or means making the repository public; until one of those happens, the honest statement is that
  this is a habit.
- **Nobody on a trial can contribute code yet.** Developers (trial) deliberately cannot push, and private forks are
  off, so there is no third route. Turning forks on would let any member copy the whole private repository to a
  personal account — a real decision, not a default.
- **No centralised log retention.** Logs live with the host and the audit log. An incident older than the host's
  retention would be hard to reconstruct.
- **Backups are not yet tested by restoring them.** A backup nobody has restored is a hope, not a backup.
- **Dependency scanning is not automated.** With one dependency this is manageable by hand; it should not stay that
  way if the count grows.

---

**Questions, or something here that is wrong:** tell the Owner. A policy nobody corrects stops describing reality,
and then it is just paperwork.
