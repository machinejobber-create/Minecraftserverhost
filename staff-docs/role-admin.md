# Admin: your guide

You run the business side with the Owner: people, billing, plans, creators, appeals, staff hours and settings. Read
[Start here: onboarding](/staff-docs?doc=onboarding), the [Support playbook](/staff-docs?doc=support-playbook)
(sections 4 to 6 are mostly yours) and [Legal: providers and DPA](/staff-docs?doc=legal).

---

## Your shift

1. **Check in** in Staff Console → **Hours**.
2. Work **the daily list** below, then help with the support queue.
3. **Check out** with a note of what you decided and anything waiting on someone.

## The daily list

| What | Where | Do |
|---|---|---|
| **Appeals** | Action logs ("Appeal waiting") | Accept (it lifts the action) or deny, with an answer the customer sees. One appeal per action. |
| **Refunds and billing problems** | billing@ and Billing | Decide refunds (see the Terms), fix plans, answer failed-payment questions |
| **Creator applications** | Applications | Accept or deny. On accept, attach their Tree Host account if they have one: that makes it their own account and gives them the Creator earnings panel. |
| **Creator payouts due** | Creators ("payout due" / **Pay now**) | Send the money to the account shown (copy it from the payout window), then **Mark payout** with the reference. Changed in the last 48 hours? Check with the creator first. |
| **Staff hours** | Hours → Team hours | Fix shifts **closed by itself** (someone forgot to check out), add missed shifts, always with a reason |
| **Supporters wall** | Billing → Launch fund | Add anyone who paid through the Stripe payment link (copy the name from Stripe) |
| **Bell** | Notifications | Failed payments, new plans, sign-ups, appeals |

## Regular work

| When | What | Where |
|---|---|---|
| When a bill is paid or a price changes | Update the costs receipt (mark it **Paid**) | Billing → Launch fund → Costs |
| First Monday of the month | The monthly business check (revenue, capacity, chargebacks, support load, cancellations) | [Running Tree Host](/staff-docs?doc=hosting-guide), section 8 |
| End of each month | Export staff hours (Hours → **This month** → **CSV**) for the Owner | Hours |
| Every month or two | Check other hosts' prices and set **Checked on**. Never guess a price; remove a host you can't check. | Plans → Price comparison |

## Advertising operations

Advertising review is part of the billing workflow. Open Staff Console → **Ad review** to review submitted campaigns; the queue requires `billing.manage`. Use the [Advertising operations guide](/staff-docs?doc=advertising-operations) for the full review, payment, credit, campaign lifecycle and image-storage procedure. Staff credit grants are also covered there.

## Your tools

Everything in the Staff Console except machine-level settings and editing roles: People (suspend, ban, delete,
password help, roles up to your own level, invites), Billing and Plans (free plans, prices, capacity), Promo codes,
Applications and Creators, Action logs (ban, appeals), Hours (everyone's), Settings (sign-ups, Discord alerts, site
mode), and every server including files and settings.

## Common tasks

- **Give someone a free plan:** People → **Actions (⋯) → Give a free plan** (with a note: it goes in the audit log). Or a
  one-time code for that account only.
- **Invite User:** People → **Invite User** → pick the role → send the link. Then follow onboarding section 2 with
  them. Developers also need repo access from the Owner.
- **Correct hours:** Hours → Team hours → **Correct** on the shift, or **+ Add a missed shift**. A reason is required and
  kept with the shift.
- **Link a creator to their own account:** Creators → **Edit** → **Creator's own account**.
- **Close the site in an emergency:** Settings → Site mode → staging (closes sign-ups and server creation).

## You don't

- Promise refunds or credits outside the Terms without the Owner.
- Give anyone more access than they need. Nobody can give a role above their own.
- Send payouts to an account that changed recently without checking with the creator.

## Escalate

| What | To |
|---|---|
| Chargebacks, legal letters, anything over a few hundred dollars | The Owner |
| Security incidents | Security and the Owner |
| A change to roles or machine settings | The Owner |
