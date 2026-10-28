# Render Deployment Configuration - Summary

Your Tree Host project is now configured for Render.com deployment with your existing Firebase and Stripe setup.

## What's Been Configured

### ✅ Pre-Configured in render.yaml

**Firebase Web Config (Public)**
- API Key: `AIzaSyD5v_6ym4g60Hu5UwEt8pe-ZjRHxN5_FkI`
- Project ID: `tree-host`
- Auth Domain: `tree-host.firebaseapp.com`
- Database URL: `https://tree-host-default-rtdb.firebaseio.com`
- App ID: `1:840029330018:web:96c8dbdde3990b3fdccf3b`

**Stripe Billing (Test Mode)**
- Secret Key: set in Render as `TREEHOST_STRIPE_SECRET_KEY` (never write it here)
- Webhook Secret: set in Render as `TREEHOST_STRIPE_WEBHOOK_SECRET` (never write it here)
- Currency: `usd`

**Tree Host Configuration**
- Team mode: Enabled
- Public URL: `https://tree-host.onrender.com`
- Game host: `demo.treehost.online`
- Admin email: `daniel@treehost.online`
- Staging mode: Enabled (disable when ready for production)
- Isolation: Off (free tier limitation)

### 🔧 What You Need to Add

**Firebase Service Account (Required)**
You need to add ONE of these in Render's environment variables:

**Option A (Recommended):**
```
FIREBASE_SERVICE_ACCOUNT={"type":"service_account","project_id":"tree-host","private_key":"-----BEGIN PRIVATE KEY-----\n...\n-----END PRIVATE KEY-----\n","client_email":"firebase-adminsdk-xxxxx@tree-host.iam.gserviceaccount.com",...}
```

**Option B (Individual fields):**
```
TREEHOST_FIREBASE_CLIENT_EMAIL=firebase-adminsdk-xxxxx@tree-host.iam.gserviceaccount.com
TREEHOST_FIREBASE_PRIVATE_KEY=-----BEGIN PRIVATE KEY-----\n...\n-----END PRIVATE KEY-----\n
```

See [RENDER_FIREBASE_SETUP.md](RENDER_FIREBASE_SETUP.md) for detailed instructions.

## Deployment Steps

### 1. Push to GitHub
```bash
git add render.yaml RENDER_*.md DEPLOY.md FREE_TIER_LIMITATIONS.md
git commit -m "Add Render deployment configuration"
git push origin main
```

### 2. Deploy to Render
1. Go to [render.com](https://render.com)
2. New + > Blueprint
3. Connect your GitHub repo
4. Click "Apply"

### 3. Add Firebase Service Account
In Render dashboard > Environment:
- Add `FIREBASE_SERVICE_ACCOUNT` with your service account JSON (single line)
- Or add the individual fields

### 4. Update Public URL
After deployment:
- Note your service URL (e.g., `https://tree-host-web.onrender.com`)
- Update `TREEHOST_PUBLIC_URL` environment variable
- Redeploy

### 5. Test
- Visit your service URL
- Sign up for an account
- Test the dashboard

## File Overview

- **render.yaml** - Render blueprint configuration
- **DEPLOY.md** - Quick 5-minute deployment guide
- **RENDER_SETUP.md** - Comprehensive setup documentation
- **RENDER_FIREBASE_SETUP.md** - Firebase service account setup
- **FREE_TIER_LIMITATIONS.md** - Platform limitations and alternatives

## Limitations

⚠️ **Render Free Tier:**
- ✅ Web dashboard, auth, billing interface
- ❌ Actual Minecraft server execution
- ❌ Persistent storage (data lost on redeploy)
- ❌ Background processes (service sleeps after 15min)

## Production Options

To run actual Minecraft servers:

**Option 1: Render Starter ($15-25/mo)**
- Web service ($7/mo)
- Worker service ($7/mo)
- Persistent disk ($5-10/mo)

**Option 2: VPS ($5-20/mo) ⭐ Recommended**
- DigitalOcean, Linode, or Hetzner
- Full control, can run both web app and MC servers
- Best performance and value

**Option 3: Dedicated MC Hosting ($5-40/mo)**
- Apex, MCProHosting, etc.
- Best MC experience but most expensive

See [FREE_TIER_LIMITATIONS.md](FREE_TIER_LIMITATIONS.md) for detailed comparison.

## Next Steps

1. Deploy to Render free tier (test web interface)
2. Configure email service (Resend) for user emails
3. Test Stripe billing in test mode
4. Decide on MC server infrastructure (VPS vs Render Starter vs dedicated)
5. Disable staging mode when ready (`TREEHOST_STAGING=0`)
6. Consider custom domain

## Support

- Render docs: [docs.render.com](https://docs.render.com)
- Firebase docs: [firebase.google.com/docs](https://firebase.google.com/docs)
- Tree Host documentation: Check project README
