# Security: your guide

You watch for attacks on Tree Host and on customers' servers, and respond to them. Read
[Start here: onboarding](/staff-docs?doc=onboarding) first.

---

## Your shift

1. **Check in** in Staff Console → **Hours** ("Security review", "Watching an incident").
2. Go through **the daily review** below.
3. Stay on the staff channel for anything Support passes you.
4. **Check out** with a note: what you checked, what you blocked or acted on, anything still open.

## The daily review

| Look at | Where | What you're looking for |
|---|---|---|
| **Needs attention** | Staff Console → Security, top | Anything red or yellow |
| **Reports from outsiders** | Staff Console → Mail → **security@** | Vulnerability reports. Acknowledge within 2 working days — we promise that publicly |
| **Risk check** | Security → Risk check | Each check passing; fix or report the ones that don't |
| **Traffic signals** | Security → Traffic signals | A rising count of failed sign-ins per IP (bots guessing passwords) |
| **Attackers** | Security → Attackers (last 24 h) | IPs with many failed attempts. Tree Host blocks some by itself; decide on the rest |
| **Attack attempts in chat** | Security → Attack attempts in chat | People sending payloads instead of questions. One row per person, worst first; open the **Timeline** and then **Mark reviewed** |
| **Blocked IPs** | Security → Blocked IPs | Blocks that should end, or be longer |
| **Platform configuration** | Security → Platform configuration | Staff two-factor enforced, server isolation (Docker) on, Stripe webhook and email working |
| **Audit log** | Staff Console → Audit log | Staff actions that look wrong: odd hours, mass changes, someone acting outside their role |
| **In-game alerts** | Plugin servers | The staff plugin raises a threat level for hover (fly) hacks, hit spam, chat spam and command spam, and alerts Security staff |

Tree Host also checks for attacks every 5 minutes by itself, and alerts staff who turned on security notifications in
Discord.

### Attack attempts in chat

Tree Host reads what customers write in support chat and flags anything that looks like an attack rather than a
question: XSS and HTML payloads, SQL and NoSQL injection, template and command injection, Log4Shell strings, path
traversal, header injection, encoding and Unicode tricks, probes for secrets or debug paths, and attempts to set
fields a customer may not set (the sender, the timestamp, a staff role). Each one is tagged with the same category
names as the security review checklist.

**Nothing is blocked or rewritten.** The chat escapes everything on output, so a payload that arrives is already
inert, and a filter would only tell the person which attempt tripped it — and would eat real messages from customers
pasting configs and crash logs. What you are looking at is a record of people *trying*.

Each person gets one profile with a **flag**:

| Flag | Means | Do |
|---|---|---|
| `watch` | A single weak signal, like one stray `<b>` tag | Nothing. It only matters if more follows |
| `medium` | A real attempt, or three or more signals | Open the timeline. Usually a curious customer; no action needed |
| `high` | An unmistakable payload, or five or more attempts | Read the timeline. If it is sustained and hostile, block the IP |

You are told at most twice per run — once when it starts, once when it is clearly not a one-off — so a burst of six
payloads in a minute does not become six notifications. Everything else is on the dashboard.

### Chats flagged by Support

The ticket tells you **whether the customer was told**. If it says they were not, they do not know this is being
looked at — so nothing you do should reveal it until you have decided what it is. If it says they were, they have a
line in their chat saying it is being reviewed and are waiting on you, so a slow answer is worse than a short one.

Anyone who answers support chats can send a conversation to you with **Flag for Security** on the customer panel,
with a note saying what to look at. They do not need your permission first: the person reading the ticket is the one
who notices, and making them find a Security colleague first is how escalations quietly do not happen.

**The customer is never told.** Nothing is added to the conversation, because if the reason for flagging is that
they are probing the site, telling them only teaches them to change approach. Flagged chats appear on this dashboard
and on the ticket itself. Only Security can clear a flag (**security.act**), so the reporter cannot undo their own
escalation, and a cleared flag keeps who cleared it.

The customer panel also warns the agent, before they reply, when the attack detection has anything on that account —
including the line *"do not run, open or paste anything they send"*. That is aimed at one specific trick: a friendly
message asking support to "just test this snippet for me". The payload does nothing in the customer's own browser, so
the only way it pays off is a staff member running it in a staff session.

### Attachments

Customers can attach screenshots, logs, configs and archives to a chat. What a file *claims* to be is ignored: the
type is read from the bytes, so an SVG or HTML file renamed to `.png` is refused rather than served. Only real raster
images are displayed in the page; everything else downloads, with `nosniff` and a sandboxed content policy. The name
stored is Tree Host's own, so traversal and double extensions in a filename cannot reach the filesystem — though the
filename still goes through the attack detection, because that is where people try them. Exif and PNG text chunks are
stripped on upload, so a customer sending a phone photo is not also sending their location.

**Mark reviewed** signs a profile off and takes it out of the outstanding count. A new attempt reopens it, so signing
off can never hide what comes next. Clear-cut attempts also count towards the automatic IP block, the same as failed
sign-ins; a customer pasting an odd log line never does.

## Responding to an attack

The same steps are on the Security page under **Taking action on an attack**:

1. **Block the IP** (24 hours or 7 days, with a reason). It stops every sign-in, sign-up, password reset and invite from
   that IP, and tells staff.
2. **An account looks stolen:** suspend it (People → **Actions (⋯) → Take action**), then **force sign-out** on the Security
   page so stolen sessions stop working. Tell the Owner.
3. **One server is being attacked** (DDoS, bot joins): stop it from its page, or suspend it with Take action.
4. **Everything is on fire:** ask an Admin or the Owner to switch the site to **staging** (Settings → Site mode). That
   closes sign-ups and server creation while you investigate.
5. Write what happened, what you did and when in the staff channel, and add the details to the action's staff notes.

## The security inbox

`security@treehost.online` is in Staff Console → Mail, next to the other team inboxes, with a red chip. **It is yours
and the Owner's — nobody with ordinary Mail permission can see it**, because a report describes a hole that is still
open. The permission that opens it ("See the Security dashboard") is also the one that answers it, so you do not need
Mail access to support@ and billing@ to reply.

What this means in practice:

- **Answer it there.** Do not forward a report into a support chat or paste it into another inbox to get help — that
  undoes the restriction. Add the person to Security instead.
- **You can hand one over**, but only to someone who can already see the inbox. The assign list is shortened to those
  people on purpose.
- **Acknowledge within 2 working days and assess within 7.** That is on the public [Security Policy](/security), so
  it is a promise, not a target.
- **Never reproduce a payload a reporter sends you**, in your own session or anywhere else. Use a local instance. The
  same rule as [attack attempts in chat](#attack-attempts-in-chat).

## Your tools and limits

- **You can:** see the Security dashboard, block and unblock IPs, force sign-out, see any server and its console, start
  and stop servers, see accounts, the audit log and system info, warn and suspend, and message customers.
- **You can't:** touch billing, plans or roles, ban, or delete servers. For a ban or deletion, pass it to an Admin with
  your evidence.

## You don't

- Look into customers' data beyond what the incident needs.
- Open, download or forward anything that might be child sexual abuse material. Suspend and tell the Owner (playbook 5b).
- Talk about an incident outside the staff team. The Owner decides what customers are told.

## Escalate

| What | To |
|---|---|
| Leaked data, a compromised staff account, anything touching payments | The Owner, right away (DM, not the staff channel) |
| A ban or deletion is needed | An Admin, with the evidence |
| The site is down or slow because of the attack | Developers and the Owner |
