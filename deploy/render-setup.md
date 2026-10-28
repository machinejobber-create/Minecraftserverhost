# Deploying the Tree Host demo site on Render.com

Render hosts **the website** (sign-up, dashboard, billing, staff console) at demo.treehost.online.
It does **not** run Minecraft servers: Render services have no Docker-in-service, no ports for game
traffic, and ephemeral disk that's wiped on every deploy. The production host — the machine that
actually runs customers' Minecraft servers — is a dedicated server set up with
[`deploy/install.sh`](install.sh) (see the [hosting guide](../staff-docs/hosting-guide.md)).

## Prerequisites

- This repository on GitHub
- A [Render.com](https://render.com) account
- The Firebase web config and service account, Stripe keys, and a Resend API key

## Step 1: Deploy from the Blueprint

1. Render Dashboard → **New +** → **Blueprint**
2. Pick this repository — Render reads [`render.yaml`](../render.yaml) and creates `tree-host-web`
3. Render prompts once for the `sync: false` secrets:
   - `FIREBASE_API_KEY`, `FIREBASE_APP_ID` (the Firebase **web** config — public by design)
   - `FIREBASE_SERVICE_ACCOUNT` (the whole service-account JSON as one line — this one is a secret)
   - `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`
   - `RESEND_API_KEY`
4. Deploy. The health check is `/api/health`.

## Step 2: Point the domain

1. Add a custom domain in Render → tree-host-web → Settings (e.g. `demo.treehost.online`)
2. Create the CNAME at your DNS provider
3. `TREEHOST_SEO_BASE` in render.yaml must match the public domain — that's what sitemap.xml,
   robots.txt and every canonical tag point at. (The Render URL stays `TREEHOST_PUBLIC_URL`.)

## Step 3: Verify

- `https://<your-domain>/api/health` → `{"ok":true}`
- Sign up — the first account becomes the Owner
- Staff Console → System shows Firebase connected and the Stripe webhook configured

## Limits (why this is the demo, not production)

| Limit | Effect |
|---|---|
| Ephemeral disk (`/tmp/treehost`) | Accounts' local file data resets on deploy; the real store is Firebase |
| No Docker-in-service | Minecraft servers can't run isolated here |
| No game ports | Players can't join a server on Render |
| Free plan spins down | 15 min idle → cold start (starter plan avoids it) |

For the real host: a dedicated server (OVH/Hetzner) with `deploy/install.sh` — Docker isolation,
game ports, nightly backups and systemd units are all set up for you.
