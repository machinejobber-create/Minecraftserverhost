# Tree Host — Growth & Funding Plan
**Updated:** November 16, 2026  
**Stage:** Pre-launch; website and shared demo are available, but no production Minecraft game-host machine has been purchased or rented.  
**Initial funding target:** $2,000. **Raised:** $0 as of this update.

This document tracks what is already implemented versus what still needs work. Do not describe code in the repository as a live production service until the deployed configuration and behavior have been verified.

## Current foundation — implemented in the repository

- Cookie-free page and funnel metrics exist in `src/metrics.js`, with server routes for public social metrics and the permission-gated Staff Console funnel.
- Funnel events cover page views, demo launches/commands, signups, checkout starts/completions, donations, and server creation.
- Referral-source capture is implemented for signup attribution.
- The homepage has a demo-first call to action and social proof.
- The pricing page has a player-count/modpack plan recommender.
- The contribution page has the launch-fund display, supporter wall, budget receipt, and Founding Lifetime pre-sale.
- Founding Lifetime is a one-time $199 offer, capped server-side at 25 purchases, with four 4 GB servers, two proxies, priority support, and the FOUNDER badge.
- The public status page and automated test suites are in the repository.

**Verification still required:** confirm the production Render deployment is running the expected commit, the Firebase/Stripe/Resend production connections are configured correctly, the live metrics are collecting, and the displayed fundraising and founding counts match the authoritative records.

## Phase 1 — Public website accuracy and trust

- [x] Clarify pre-launch status on the pricing and contribution pages.
- [x] State that the planned game-host machine is not yet purchased or rented.
- [x] Explain that listed infrastructure costs are planning estimates, not paid invoices or current provider quotes.
- [x] Show the Founding Lifetime cap and remaining spots on the pricing page.
- [x] Correct the fundraising one-pager's status, repository link, and unverified claims.
- [ ] Review every public feature claim against current code and deployed configuration.
- [ ] Complete mobile accessibility checks: contrast, keyboard focus, labels, and responsive layout.
- [ ] Confirm support and billing contact details, Terms, Privacy, refund wording, and DMCA information.
- [ ] Verify the demo, signup, contribution checkout, founding checkout, and supporter wall end to end.

## Phase 2 — Fundraising readiness

1. Keep the public goal at $2,000 and display actual received contributions, not pledges.
2. Publish a clear line-item budget. Reconfirm all provider prices before presenting them as quotations.
3. Preserve the Founding Lifetime offer: $199 once, first 25 buyers only. Its gross maximum is $4,975 if all 25 purchases complete; this is not guaranteed funding and creates ongoing service obligations.
4. Keep the pre-launch refund promise visible and maintain enough funds to honor refunds.
5. Prepare a short sponsor pitch and approach hosting providers for discounts, credits, or in-kind hardware support.
6. Promote the demo and contribution page through Tree Host Discord and development updates.
7. Do not pay for advertising, buy infrastructure, or promise creator payouts until funding and operating costs support it.

## Phase 3 — Measurement and conversion

- [x] Implement privacy-conscious metrics and the Staff Console funnel in code.
- [x] Implement referral-source attribution.
- [x] Implement the player-count/modpack plan recommender.
- [ ] Verify metrics against live production data before using them in investor or sponsor materials.
- [ ] Review demo-to-signup and signup-to-paid conversion after real visitors arrive.
- [ ] Run a mobile performance and accessibility pass.
- [ ] Decide whether a separate email waitlist is needed. There is no verified dedicated waitlist endpoint in the current implementation; do not add an email collection form until storage, consent, unsubscribe, and privacy handling are implemented.

## Phase 4 — Production infrastructure and launch

Only after funding and owner approval:

- [ ] Obtain a current written provider quote and confirm the server location/specifications.
- [ ] Approve the spend and maintain a reserve for setup, recurring hosting, backups, and refunds.
- [ ] Provision the first game-host machine separately from the Render website.
- [ ] Configure Linux, Docker isolation, firewall, DDoS protection, monitoring, and backups.
- [ ] Verify Firebase production credentials, Stripe live keys/webhooks, and transactional email.
- [ ] Test restore procedures, resource limits, server provisioning, payment failures, cancellations, and refunds.
- [ ] Complete legal/compliance launch requirements, including DMCA agent registration and Terms/Privacy review.
- [ ] Invite a small controlled group, monitor service health, and then open public signups.

## Success measures

- Funding received versus the $2,000 target.
- Founding Lifetime purchases completed versus the 25-spot cap.
- Demo launches and demo engagement.
- New signups and referral sources.
- Production server provisioning success and startup time.
- First paying customers, support volume, uptime, and refund rate.

## Operating rule

**Build trust → demonstrate the product → raise funds → provision one reliable machine → test carefully → launch gradually → reinvest revenue.**

Keep claims evidence-based. A feature in source code is not proof that its production integration is configured or that the public service is live.
