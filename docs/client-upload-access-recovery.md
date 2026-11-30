# Recover photo uploads and client access

Use the stable production application at https://mjstudio-tau.vercel.app. Old deployment-specific URLs keep running old code and frozen environment settings; a successful new deployment does not update them.

## Photo creation returns 503

`SERVICE_UNAVAILABLE` with `Private photo storage is unavailable` is a storage readiness failure, not a bad gallery ID. Apply [the complete private bucket setup/repair](sql/repair_private_photo_bucket.sql) in the intended Supabase project's SQL Editor. It configures `mjstudio-photos` without deleting objects or granting browser access.

Expected bucket metadata: `public=false`, `file_size_limit=26214400`, and supported image MIME types including `image/webp`. If this is correct but readiness still fails, verify that Vercel's `SUPABASE_URL` points to this same project and that `SUPABASE_SERVICE_ROLE_KEY` is its server-only service-role credential. Both legacy JWT service-role keys and modern `sb_secret_` server keys are supported; modern secret keys are sent on `apikey` only. Never use an anon/publishable key or a Resend key there. Save credentials directly in Vercel and redeploy; do not paste them into support messages.

`GET /api/readiness` now includes safe diagnostic categories when configured storage cannot be checked:

| Diagnostic | Operator action |
| --- | --- |
| `bucket_not_found` | Verify the configured bucket exists in the project selected by `SUPABASE_URL`. |
| `credentials_rejected` | Verify the server credential and project match, then redeploy. |
| `provider_unavailable` | Check provider reachability and the configured project/bucket; no raw provider message is exposed. |
| `bucket_public` | Make the dedicated photo bucket private. |
| `file_limit_invalid` | Set a positive bucket limit no greater than 25 MiB. |
| `mime_policy_invalid` | Allow supported raster types including `image/webp`; do not allow unrestricted `image/*`. |

Storage being ready is separate from processing being ready. A working scheduled worker is required for processing/reconciliation/cleanup. `worker_secret_missing`, `heartbeat_stale` and `worker_check_failed` identify that boundary. Do not publish a gallery until its photos finish processing. Do not bypass readiness or make the bucket public to hide an error.

## Client verification returns 404

`INVALID_GALLERY_ACCESS` means the API route exists but it cannot verify that invitation and PIN against a currently available gallery. The public response deliberately does not disclose whether the secret, PIN, publication or expiration check failed.

1. Sign in as photographer on the stable production URL.
2. Confirm photos have uploaded and processed; issue a client invitation and publish the gallery.
3. Share the complete private link and its matching six-digit PIN separately. New issuance/reset responses generate the link from configured `APP_BASE_URL`, rather than the deployment hostname.
4. Clients open that link or paste the complete invitation/private key on the access screen. A gallery ID or photographer account is not client authorization.
5. After resetting access, use the new link/PIN pair; previous sessions are revoked. Expired, revoked, unpublished and archived galleries remain unavailable.

The secret lives in the URL fragment and is removed after opening. The Network tab's Referer therefore does not show it. Do not conclude that an invitation lacks its secret solely from a Referer containing `?galleryId=...`.

For support, send only the JSON error code/message/request ID and non-sensitive bucket settings. Omit cookies, passwords, PINs, private invitation keys and signed storage URLs. Browser extension message-channel errors are separate from the verified API responses and need their own reproduction if they persist.
