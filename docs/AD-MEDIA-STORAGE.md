# Private ad media storage

Tree Host advertiser banner uploads are stored in the private `Tree-Host/Tree-Host-Ad-Media-Storage` GitHub repository, not on the web process filesystem.

## Required deployment secret

Set `TREEHOST_AD_MEDIA_GITHUB_TOKEN` on the Tree Host server deployment. Use a fine-grained GitHub token scoped only to `Tree-Host/Tree-Host-Ad-Media-Storage` with **Contents: Read and write** permission. Do not put this token in frontend configuration, HTML, JavaScript bundles, or client requests.

The storage repository must remain private and use its `main` branch. The application writes immutable files:

- `images/<uuid>.<ext>`: original validated PNG/JPG/WebP banner.
- `records/<uuid>.<ext>.json`: MIME type, dimensions, byte size, blob SHA, upload timestamp, and uploader account ID.
- `logs/<timestamp>-<uuid>*.json`: submission and staff review events.

The app serves image requests through `/api/ads/image/:id`. It checks that the image is associated with an ad record before retrieving the private Git blob and returning the bytes. The GitHub token is only used server-side.

## Important

If the deployment secret is missing or GitHub storage is unavailable, uploads fail with a clear server error rather than silently writing to ephemeral local disk. Existing ad records that only reference files in the old `DATA/ads-images` directory need a one-time migration before those older images can load from this new repository.
