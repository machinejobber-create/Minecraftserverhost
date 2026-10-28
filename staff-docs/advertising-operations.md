# Tree Host advertising: start-to-finish operations guide

This guide covers the advertiser journey and the staff workflow for reviewing, billing, troubleshooting and managing image campaigns.

## 1. Where to find advertising

- Public advertiser page and workspace: **https://demo.treehost.online/advertise** (use **https://treehost.online/advertise** on production).
- Staff review: sign in to **/admin**, then open **Ad review** in the left navigation. The queue requires the `billing.manage` permission.
- Credit grants: Staff Console → **Advertising** → **Grant credit** (or use **Give ad credit** from a campaign card when available). This requires `billing.manage`.
- Advertiser support: send customers to **/advertise**. Their advertiser profile is attached to their normal Tree Host login; there is no separate advertiser login.

## 2. Advertiser setup

1. The advertiser creates or signs in to a normal Tree Host account.
2. Advertising is limited to accounts Tree Host confirms are **18 or older**. If the age gate appears, the account birthday must be corrected in Account settings; staff must not bypass it.
3. Open **/advertise** and go to **Ad account**.
4. Save the advertiser profile: project/business name, website and contact email. This profile is linked to the existing Tree Host user ID.
5. In **Billing & credit**, review available credit and its ledger. The first-100 promotion is limited to the first 100 eligible adult customer accounts, one $100 claim per account. The claim button is available after the profile is saved; an eligible unclaimed account can also receive the credit automatically on its first campaign submission.
6. Adding a saved card is optional. **Add payment method** opens Stripe's secure setup flow. A customer can also enter payment details during campaign checkout.

## 3. Create and submit a campaign

1. Open **Create campaign**.
2. Upload a PNG, JPG or WebP banner (maximum 10 MB). The editor crops to a **4:1** banner. Source images must be at least **600 × 150** and no larger than **4800 × 1200**; 1200 × 300 is the recommended standard export.
3. Adjust zoom and horizontal/vertical crop. Choose 600 × 150, 1200 × 300 or 2400 × 600 output.
4. Add an optional tagline (up to 120 characters).
5. Enter the destination URL. Campaign destinations must be HTTPS.
6. Choose **1–90 days**. The standard rate is **$10 per day**; the page calculates the total before submission.
7. Read and accept the Ad Guidelines and ad removal/no-refund acknowledgement, then submit.
8. The campaign enters **Pending review**. Submission does not publish the ad and does not charge the advertiser.

Each upload receives its own unique image ID. Re-uploading the same picture creates a new ID; the campaign must point to the latest successful upload. New campaigns can only use banner uploads belonging to the submitting advertiser.

## 4. Staff review: approve, reject or remove

1. In **/admin → Ad review**, open the submitted campaign.
2. Check the image, tagline, destination, advertiser profile and campaign details. Open the destination yourself only when it is safe to do so; do not download unknown files.
3. Confirm that the creative and destination comply with the current Ad Guidelines, do not impersonate Tree Host, and do not contain deceptive, illegal, abusive or unsafe material.
4. **Approve** only when the campaign is acceptable. Approval changes it to **Approved — awaiting payment**; it does not make the ad live.
5. **Reject** when it cannot run. Enter a clear, specific reason so the advertiser knows what must change. The advertiser can edit eligible rejected campaigns and resubmit them for review.
6. **Remove** only a live campaign that must stop. A reason is required. Do not use rejection for an ad that has already run.
7. Review actions are permission-checked and recorded in the staff audit/activity history. The media repository also receives event logs on a best-effort basis.

## 5. Payment and activation

- After approval, the advertiser returns to **Campaigns** and chooses **Continue**.
- Available ad credit is applied first. If credit covers the full amount, the campaign activates without a Stripe charge.
- If a balance remains, Stripe Checkout collects the remainder. The campaign becomes active only after Stripe confirms payment.
- A campaign in **Payment pending** is not live yet. If checkout is cancelled or expires, reserved promotional credit is restored.
- Tree Host staff campaigns can be marked staff-free by the server. Do not manually change payment fields or mark a customer campaign free.
- Campaign duration begins when the campaign is activated, not when it is submitted for review.

## 6. Advertiser campaign management

- **Campaigns** shows status, duration, spend/credit, unique impressions, unique clicks and click rate.
- Campaigns that have not started can be edited. Editing sends the campaign back for review.
- Inactive campaigns can be hidden (archived) and restored from the **Archived** filter.
- Active and payment-pending campaigns cannot be hidden.
- Advertisers can permanently delete only removed, rejected or completed campaigns with no payment or checkout history.
- Staff force-delete is reserved for authorised staff with `site.publish`. It verifies/expires an unpaid Stripe checkout before deletion, restores reserved credit, and refuses to delete confirmed paid/compensated history. Enter a meaningful reason; the action is audited.
- Never delete a paid campaign to tidy the list. Archive it where allowed and retain billing history.

## 7. Staff promotional credit

1. Open Staff Console → **Advertising** → **Grant credit**, or use **Give ad credit** from the advertiser's campaign card.
2. Select the correct existing Tree Host customer account. Verify the account, not just the display name.
3. Enter a value in $10 increments ($10–$1,000 per grant) and a reason of at least five characters.
4. Submit. The endpoint requires `billing.manage`; the grant appears in the advertiser's credit balance/ledger and the staff audit log.
5. Promotional credit is not cash and is not refundable. Check the ledger and campaign history before correcting a disputed balance.

## 8. Image storage and common failures

Ad image bytes and upload records are stored in the private **Tree-Host/Tree-Host-Ad-Media-Storage** GitHub repository, separately from the main application repository.

Production configuration:
- Set **`AD_MEDIA_GITHUB_TOKEN`** in the Render service environment (server-side only).
- Use a fine-grained GitHub token restricted to the private media repository with **Contents: Read and write**.
- Redeploy after changing the environment variable. Never put this token in frontend code, a public repo, a support message or a screenshot.
- The application uses `images/` for image blobs, `records/` for upload metadata and `logs/` for submission/review/recovery events.

Troubleshooting:
- **503 on upload or image retrieval:** check that `AD_MEDIA_GITHUB_TOKEN` exists on the correct Render service, has access to the private media repo and has Contents read/write permission. Check server logs, then redeploy if the secret was changed.
- **404 for an image URL:** check that the campaign still references that exact ID, then check both `images/<id>` and `records/<id>.json` in the private media repo. The recovery path can rebuild missing metadata when the image blob exists, or migrate an image from the legacy persistent `DATA/ads-images` directory.
- **Both image and metadata missing:** the application cannot reconstruct the original picture from its ID. Ask the advertiser to replace the banner through the campaign editor; do not attach another advertiser's image.
- **A newly uploaded image has a different ID:** this is expected. IDs are generated per upload, not from the image contents. Confirm the campaign's saved `imageUrl` points to the new ID.
- **White/empty thumbnail:** hard refresh after deployment, inspect the image request and server logs, and verify the campaign's image ID has both a blob and metadata record. The UI fallback should display when a thumbnail cannot load.

## 9. Flow checklist

- [ ] Adult account and advertiser profile verified.
- [ ] Banner belongs to the submitting account and meets image requirements.
- [ ] HTTPS destination and correct duration/price.
- [ ] Current Ad Guidelines and removal acknowledgement accepted.
- [ ] Campaign appears in the staff review queue.
- [ ] Review decision and reason recorded.
- [ ] Approved campaign remains unpublished until payment/credit is confirmed.
- [ ] Stripe/credit result matches the campaign state and ledger.
- [ ] Active placement is visible and clicks/impressions are recording.
- [ ] Removal, archive or deletion uses the correct lifecycle action.
