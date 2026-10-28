# Owner: your guide

Everything only the Owner does: the team, access, money, legal duties and releases. The Owner has every permission.
Day to day, the [Admin guide](/staff-docs?doc=role-admin) applies to you too.

---

## The team

- **Hiring:** People → **Invite User** with the lowest role that does the job. Raise it later.
- **Onboarding:** send them [Start here: onboarding](/staff-docs?doc=onboarding) and their role guide, and post the
  team's schedule (who covers when) in the staff channel. The guides tell staff to check it there.
- **Roles:** Staff Console → **Roles & permissions**. Only Owners can change what a role can do.
- **Hours:** Hours → Team hours, or the monthly CSV from an Admin. Corrections show who made them and why.
- **Someone leaves:** change their role to Customer or suspend the account, remove them from the GitHub repo and the
  Discord staff role the same day, and change any secret they ever saw.

## Access to the code

- **Add a developer:** GitHub → the repo → **Settings → Collaborators and teams → Add people** → role **Write**. Not
  Admin or Maintain, and as a collaborator, not an organization member (members can read every repo).
- They need two-factor sign-in on their GitHub account first.
- Developers never get the production machine, the Stripe, Firebase or Resend dashboards, the `.env` files or the
  deploy key.
- The free GitHub plan can't lock `main` on a private repo, so you're the one who merges pull requests.

## Releases

1. Merge the pull request.
2. On the machine: `sudo bash /opt/tree-host/deploy/update.sh` (running servers stop cleanly; ones set to start
   automatically come back).
3. Tell customers before big updates; update when the fewest people are playing.
4. Watch /status, the inboxes and the bell for an hour.

## Money

- **Monthly business check**, first Monday: [Running Tree Host](/staff-docs?doc=hosting-guide), section 8.
- **Pre-launch promise:** if Tree Host doesn't launch, every pre-launch payment is refunded in full within 14 days
  (Terms, section 3). Nothing does this automatically: you'd refund each payment in Stripe.
- **Keys:** Stripe live keys and the webhook secret, Firebase's service account and Resend live only in the machine's
  environment. Never in the repo, Discord or a document.

## Legal duties only you handle

| What | How |
|---|---|
| **Possible child sexual abuse material** | Report to NCMEC's CyberTipline (report.cybertip.org), preserve the data for at least a year, tell the customer only "illegal content" (playbook 5b) |
| **Police and legal requests** | Check they're genuine (call the agency's published number), give only what's covered, keep a copy (playbook 5b) |
| **DMCA agent** | Register with the U.S. Copyright Office before launch and renew every 3 years; set `TREEHOST_DMCA_AGENT` and the mailing address |
| **Repeat copyright infringers** | Staff are told when an account reaches 3 valid notices in 12 months; the Terms say it's closed |
| **Provider DPAs** | Accept each provider's DPA and note the date ([Legal](/staff-docs?doc=legal)) |
| **Terms and Privacy** | Have them reviewed before launch; tell customers before important changes |

## Before launch

The launch checklist is in `docs/ROADMAP.md`: raise the fund, rent the machine, set up keys, register the DMCA agent,
test a real contribution, time a new server on the real machine, then turn staging off.
