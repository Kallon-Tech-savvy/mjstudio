# Client photo representation delivery

Client gallery thumbnails and previews are served through the application, not through provider-signed storage URLs.

## Request flow

1. The client browser requests the gallery/photo representation route with its HttpOnly gallery-session cookie.
2. Client authentication resolves the session and checks the gallery access grant.
3. `ClientPhotoRepresentationService` re-queries the database for the exact gallery, active photo, requested derivative, and current session/access records.
4. The query rejects revoked or expired sessions and grants, unpublished/archived/expired galleries, deleted/inactive photos, non-ready derivatives, and photos outside the released delivery set.
5. The storage key and MIME type come only from the matching database row. The route accepts only `thumbnail` or `preview`; original assets and arbitrary storage keys are not addressable.
6. The storage provider reads the object server-side. The response uses `Cache-Control: private, no-store`, inline disposition, and `X-Content-Type-Options: nosniff`.

Local and Supabase storage implement the server-only read operation. A provider without that operation fails closed.

## Revocation semantics

New client representation URLs are session-bound application routes. Each request revalidates the session, grant, gallery, photo and derivative, so a retained URL stops working after revocation or expiry.

Previously issued provider-signed image URLs cannot be recalled by this change. They remain valid until their own provider capability expires (currently at most 10 minutes for view capabilities). Deployments should allow that existing capability window to elapse when assessing revocation behaviour.

Direct provider capabilities remain in use for explicitly non-client workflows, including photographer-side asset views and upload/download operations. Those capabilities are bearer URLs and are not retroactively revoked when a client session or gallery access grant changes. Do not use them for client thumbnails or previews.
