# What to do: every kind of request

Every situation that comes through support, what to check, what to do, and what not to do. Use the filter at the top
to narrow it down — by what the request is about, by what you yourself are allowed to do, or just by typing a word.

This is the "what do I do right now" page. The [Support playbook](/staff-docs?doc=support-playbook) is the one to read
end to end when you start, and it has the detail on live chat, taking action, DMCA and the rest. Where a situation here
needs that detail, it links to it.

> **Three rules that never bend.** Never ask anyone for their password. Never give anyone a password over chat or
> email. Never change an email address, hand over a server, or give access because somebody says they lost their email —
> that is the single most common way an account gets stolen, and it is always an Admin's call.

Each situation is tagged like this:

- **About** — `Access` `Account` `Billing` `Server` `Safety` `Creator` `Data`
- **Who** — the lowest role that can finish it on their own: `Support` `Admin` `Security` `Owner`
- **When** — `Now` means stop what you are doing. `Today` means do not let it sit overnight. `Normal` is the rest.

---

## Access: they cannot get in

### They forgot their password
`Access` `Support` `Normal`

1. Check **which way they signed up** — People → their account. Google sign-in has no password to reset; tell them to
   press *Continue with Google*.
2. Otherwise: **People → Actions (⋯) → Send password reset email**. It goes to the address on the account, which is the
   point — you are not deciding who they are, their mailbox is.
3. If the account has no email, or the email bounces, that is a recovery case, not a reset. See below.

Sending a reset **signs the account out everywhere**. Say so, or they will write back confused about being logged out
on their phone.

### They cannot get the reset email
`Access` `Support` `Today`

Before treating it as recovery, rule out the dull causes — they are usually it:

- Spam folder, and the exact address on the account (not the one they are writing from).
- A typo in the address when they signed up. You can see it in People.
- A school or work address that blocks outside mail.

If the address is simply wrong or dead, it is recovery. Do not change the address to "the one they are writing from" to
make the reset work. That is the attack.

### Account recovery: they have lost the email on the account
`Access` `Admin` `Today`

This is the one worth being slow about. The person asking may be the owner, and may not be.

**Ask them to prove the account is theirs.** Open their account in People and look at what it can confirm — the support
panel lists it. Ask for **two** things they would know and a stranger would not:

- The name of one of their servers, and roughly when they made it.
- The date they bought a plan, and the last four digits of the card.
- Their Minecraft name as set on the account.
- Their Discord, if it is linked — ask them to message from that account.
- A backup filename, a plugin they installed, the world seed.

**What is not proof:** knowing the username (public), knowing the email (it was in their inbox, and if it was stolen the
attacker has it too), or sounding upset. An attacker sounds upset too.

**If they prove it:** an Admin changes the email, then sends a reset to the new address. Both go in the audit log with
what was checked. Put what they confirmed in the staff notes — the next person to read this needs to know what was
actually verified, not that somebody was satisfied.

**If they cannot:** say no, kindly and without a hint of what would have worked. *"I'm sorry — I can't move an account
without being able to confirm it belongs to you. If you can get into the email address on the account, a password reset
will get you straight back in."* Never list the things you would have accepted; that is a recipe handed to the next
attacker.

### Two-factor: they have lost their phone
`Access` `Admin` `Today`

Same bar as recovery — turning 2FA off is handing over the account. Confirm they own it the same way, then an Admin
turns it off and tells them to set it up again straight away. If they can still get into the account's email, prefer
a password reset: it proves more than anything you can ask them.

### They are signed in but the dashboard is empty
`Access` `Support` `Normal`

Usually two accounts: they signed up with Google once and email another time, and are looking at the empty one. Search
People by their email and by their name — if there are two, say so plainly and ask which they want to keep. Merging
accounts is not something we can do; moving a plan is an Admin's call.

---

## Account: somebody else has got in

### A hacked or stolen account
`Access` `Admin` `Now`

Treat *"this wasn't me"* as true until it is not. The cost of being wrong the other way is their servers.

1. **Lock it down before anything else.** Send a password reset, or set a temporary password: either **signs out every
   session**. While an attacker is holding a live session, changing anything underneath them does nothing.
2. **Check whether the email was changed.** The account panel shows if it moved and when. If it did, and the owner says
   it was not them, it goes back to the old address — and the reset goes there, not to the address the attacker set.
3. **Check what is linked.** If Discord is linked and the attacker had the account, they may be able to sign back in
   with it. Unlink it.
4. **Then look at the damage.** Servers deleted, plans cancelled, backups removed, a payment method added. Note what you
   find before you fix anything.
5. **Tell the Owner** if money moved, data left, or more than one account is involved.

Say clearly what you did and what they must do: change the password on their email account too, because that is usually
where it started.

### They say a charge was not them
`Billing` `Admin` `Today`

Do not refund to make it go away and do not promise one. Get the date, the amount and the last four digits, pass it to
an Admin, and treat the account as possibly compromised — work the list above. A stolen card on somebody else's account
is a different problem from a stolen Tree Host account, and the first few questions are the same either way.

### A chargeback has come in
`Billing` `Admin` `Today`

Admins only, and never a surprise to the customer: the first move is to ask them what happened. Most chargebacks are a
person who did not recognise a line on a statement. Evidence is the invoice, the account email, and the server having
run. Do not take moderation action over a chargeback without an Admin saying so.

---

## Account: changes people ask for

### Change the email on an account
`Account` `Admin` `Normal`

Fine when the request comes **from the address currently on the account**. Anything else is recovery — see above.

### Change a username
`Account` `Support` `Normal`

They can do it themselves in **Account → Username**. Old names stay on their record so moderation history and old chats
still read correctly, and the old name is held for a while so nobody can grab it to impersonate them. If they are asking
because somebody is impersonating them, that is `Safety`.

### Their Minecraft name is wrong, or the head is not theirs
`Account` `Support` `Normal`

Almost always the name, not the picture. Check **Account → Minecraft name**:

- A **Java** username is letters, numbers and underscores. If it is not a real Java account, the site now says so.
- A **Bedrock** gamertag can contain spaces. Those work, and the site shows the name a server will see them under
  (`.Their_Gamertag`) — that is what whitelisting uses, and it is normal.
- If the name is right and the skin is still wrong, it is the skin Mojang has for that account, and the fix is on
  minecraft.net. There is a short cache, so a skin changed minutes ago can lag.

### Delete my account / delete my data
`Data` `Admin` `Today`

Ask what they actually want, because the two requests look identical and are not: *"stop charging me"* is a cancellation,
*"remove me"* is a deletion. Deletion removes the account and its servers, cancels plans, and cannot be undone.

Confirm it is them, say plainly what will be destroyed, and get a yes to that. An account with an open moderation action
or an unpaid balance goes to the Owner first. Records we have to keep — invoices, moderation reports — survive the
account; say so rather than implying everything disappears.

### Send me my data
`Data` `Admin` `Normal`

Pass to the Owner. They send what the account holds, to the address on the account, never anywhere else.

### Transfer a server to someone else
`Server` `Admin` `Normal`

Both people have to ask, each from their own account's email. Without that it is somebody giving away a server that is
not theirs. Plans do not transfer with it.

---

## Server: it is broken

### It will not start
`Server` `Support` `Normal`

Open the server → **Console**, read the red lines. Nine times in ten they name the plugin, the mod or the version.

- Names a plugin or mod → **Plugins** tab, disable it, start again.
- Wrong Java or Minecraft version → **Settings → Version**. **Ask before changing a version**; it cannot always be undone.
- Out of memory → the plan is too small for what they are running, or one plugin is eating it. Say which.

### It is laggy
`Server` `Support` `Normal`

Console → **TPS**; 20 is perfect. Below that it is usually a heavy plugin, a mod pack bigger than the plan, or more
players than the memory allows. Give them the actual cause before suggesting a bigger plan — recommending an upgrade
without one reads as a sales pitch and they will notice.

### They cannot join
`Server` `Support` `Normal`

Check it is **Running**, that they are using the address on the server's page, and the whitelist. **Whitelist me** needs
their Minecraft name set in Account. Bedrock players join under their Floodgate name, so a whitelist entry that looks
odd is usually right. Public guide: [Troubleshooting](/help.html?doc=troubleshooting).

### The world is gone, or files are broken
`Server` `Support` `Today`

**Backups → restore the latest good one — and make a fresh backup first**, always, so the restore itself can be undone.
If there is no good backup, say so straight away. Do not go looking for a miracle while they wait in silence.

### Everything is down, or the site is slow
`Server` `Support` `Now`

Not a support ticket. Post in the staff channel and get a Developer or the Owner, immediately. Then tell the customers
who have written in that you know and are on it — a holding message beats silence.

---

## Billing

### They paid and the plan is not active
`Billing` `Support` `Today`

Usually seconds — ask them to refresh. Still nothing after a few minutes: account email, the time they paid and the
amount, to an Admin. **Do not hand out a free plan to paper over it** without an Admin agreeing.

### A payment failed
`Billing` `Support` `Normal`

The server keeps running for three days. They update the card in **Billing → Payment method & invoices**. Tell them the
deadline; it is the useful part.

### They want a refund
`Billing` `Admin` `Normal`

Admins decide, under the [Terms](/terms). Collect the account email, the plan and the reason, pass it on, and **never
promise one** — not "I'm sure that'll be fine", not "that should be no problem".

### They want to cancel
`Billing` `Support` `Normal`

Tell them exactly what happens and when: the plan runs to the end of what they paid for, then the server stops. Ask once
whether something went wrong, because the answer is often fixable and worth knowing either way. Do not ask twice.

---

## Safety and abuse

### One customer reporting another
`Safety` `Support` `Normal`

Get the server, the names and the evidence. What happens **on** a customer's server between players is theirs to run
unless it breaks our rules or the law. What we act on is what crosses into Tree Host: illegal content, attacks on the
platform, abuse of staff.

### Being impersonated
`Safety` `Support` `Today`

Get both names. Impersonating staff or another customer is a rules matter — [Take action](/staff-docs?doc=support-playbook#5-rule-breakers-taking-action).
If somebody is pretending to be Tree Host staff, tell the Owner: that is a problem bigger than one account.

### Threats, self-harm, or someone in danger
`Safety` `Support` `Now`

You are not a crisis service and should not pretend to be. Be kind, be brief, point them at a real one (in the UK,
Samaritans 116 123; in the US, 988), and tell the Owner. If somebody is threatening another person, keep what they
wrote and pass it up — do not argue with them.

### Illegal content, copyright, police requests
`Safety` `Owner` `Now`

All of these have exact steps and they matter more than being friendly:
[Copyright notices, child safety and police](/staff-docs?doc=support-playbook#5b-copyright-notices-child-safety-and-police).

**If anything might be child sexual abuse material: do not open it, do not screenshot it, do not forward it — not even
to staff.** Suspend, preserve, tell the Owner directly. Checking is itself the crime.

### Someone is probing the site, or a chat is full of payloads
`Safety` `Security` `Now`

A chat marked ⚠ **Attack attempts** means they have sent payloads, not questions. Never run, open or paste what they
send. Flag it to Security and carry on answering normally — [Security: your guide](/staff-docs?doc=role-security).

---

## Creators

### A creator's question about money, tiers or a paused code
`Creator` `Admin` `Normal`

Do not answer it yourself unless you run the program. **Open in Creators** shows their code, tier, referrals and
balance. The three usual causes are on the panel before you ask: the code is paused, they have not signed the current
agreement, or a payout is waiting. Anything about money or agreements goes to whoever has **Manage creators**.

### Someone wants to join the creator program
`Creator` `Support` `Normal`

Point them at the creator page. Do not promise a tier, a rate, or that they will be accepted.

---

## When you are not sure

Not knowing is fine. Guessing is not, and a wrong answer costs more than a slow one.

| If it involves | Go to |
|---|---|
| Refunds, disputes, billing errors | Admin |
| Changing an email, or any recovery | Admin |
| The site or many servers down | Developer or Owner, **now** |
| A hacked account, leaked data, probing | Owner, **now** |
| Police, legal requests, copyright | Owner only — do not reply yourself |
| Anything that might be CSAM | Owner, **now** — do not open the files |
| Creators, partnerships, payouts | Whoever has Manage creators |

Saying *"let me check with someone and come back to you"* is a complete, professional answer. Then actually come back.

---

## Things to never say

- *"I'll just reset that for you"* — before you know who you are talking to.
- *"That should be fine"* — about a refund, an exception or a free month that is not yours to give.
- *"Your account was flagged by the system"* — we do not have a system that flags people, and it reads as a brush-off.
- *"Can you send me your password so I can check?"* — never, in any form, for any reason.
- Anything about another customer's account. Not that it exists, not who owns it.


## Advertising: advertiser profile or credit issue
`Billing` `Admin` `Normal`

1. Ask the customer to use their existing Tree Host login and open `/advertise`; there is no separate advertiser login.
2. Confirm their advertiser profile is saved against that account. Profile setup is required before campaign submission, first-100 credit claims and billing setup.
3. Check the Ad Manager credit balance and ledger. The first-100 $100 promotion is limited to the first 100 eligible adult customer accounts and is one-time.
4. If a staff adjustment is appropriate, use Staff Console → Advertising → Grant credit. Grants must be in $10 increments and include a meaningful reason. The route requires `billing.manage`.
5. If the profile is saved but a route still reports `AD_PROFILE_REQUIRED`, capture the account username, exact endpoint and timestamp, then escalate to a Developer. Do not ask for payment-card details or a password.


## Advertising: advertiser profile or credit issue
`Billing` `Admin` `Normal`

1. Ask the customer to use their existing Tree Host login and open `/advertise`; there is no separate advertiser login.
2. Confirm their advertiser profile is saved against that account. Profile setup is required before campaign submission, first-100 credit claims and billing setup.
3. Check the Ad Manager credit balance and ledger. The first-100 $100 promotion is limited to the first 100 eligible adult customer accounts and is one-time.
4. If a staff adjustment is appropriate, use Staff Console → Advertising → Grant credit. Grants must be in $10 increments and include a meaningful reason. The route requires `billing.manage`.
5. If the profile is saved but a route still reports `AD_PROFILE_REQUIRED`, capture the account username, exact endpoint and timestamp, then escalate to a Developer. Do not ask for payment-card details or a password.
