import { Link } from "react-router-dom";

/** Permission and release are independent, server-reported boundaries. */
export function ClientDeliveryStatus({
  galleryId,
  canDownload,
  released,
  submitted,
  loading,
  error,
  onRefresh,
}: {
  galleryId: string;
  canDownload: boolean;
  released: boolean;
  submitted: boolean;
  loading: boolean;
  error: string;
  onRefresh: () => void;
}) {
  const verified = !loading && !error;
  return (
    <section
      className="panel client-delivery-status"
      aria-label="Final photograph downloads"
    >
      <div className="panel-header compact-header">
        <div>
          <p className="eyebrow">Final photographs / Downloads</p>
          <h2>
            {verified && released
              ? "Your final photographs are ready"
              : "When can I download?"}
          </h2>
        </div>
        <span className="tag">
          {canDownload ? "Downloads allowed" : "View-only link"}
        </span>
      </div>
      <div className="inline-actions">
        {verified && released ? (
          <Link
            className="primary-button"
            to={`/client/gallery/${galleryId}/delivery`}
          >
            {canDownload ? "Download final photos" : "View final photos"}
            <span aria-hidden="true"> ↓</span>
          </Link>
        ) : (
          <>
            <button
              type="button"
              className="primary-button"
              disabled
              aria-describedby="download-boundary-help"
            >
              Download final photos
            </button>
            <Link
              className="secondary-button"
              to={`/client/gallery/${galleryId}/delivery`}
            >
              View delivery status
            </Link>
          </>
        )}
        <button
          className="button-ghost"
          type="button"
          onClick={onRefresh}
          disabled={loading}
        >
          {error ? "Check delivery again" : "Refresh delivery status"}
        </button>
      </div>
      <dl className="delivery-boundaries">
        <div>
          <dt>Your link permits</dt>
          <dd>
            {canDownload
              ? "Downloading released final photographs"
              : "Viewing photographs only"}
          </dd>
        </div>
        <div>
          <dt>Photographer release</dt>
          <dd>
            {loading
              ? "Checking…"
              : error
                ? "Could not be checked"
                : released
                  ? "Released"
                  : "Not released yet"}
          </dd>
        </div>
      </dl>
      <output aria-live="polite">
        {loading
          ? "Checking final photo availability…"
          : error
            ? ""
            : released
              ? canDownload
                ? "Final photographs are ready to download."
                : "Final photographs are ready to view. This link is view only."
              : "Waiting for your photographer to release the final photographs."}
      </output>
      {loading ? null : error ? (
        <p role="alert">
          We couldn’t check whether your final photos are ready. Your saved
          choices are unchanged by this check. Retry below; if access has
          expired, reopen your latest invitation.
        </p>
      ) : released ? (
        <p>
          {canDownload
            ? "Open your final photographs to download all files or choose individual photographs. Your browser may ask to allow multiple downloads."
            : "Your final photographs are ready to view. This link does not permit downloads. Ask your photographer for download access."}
        </p>
      ) : (
        <p>
          {submitted
            ? "Your selection has been sent. Next, your photographer reviews and releases the final photographs."
            : "Next, choose your favourites and send your selection. Your photographer then reviews and releases the final photographs."}{" "}
          Download permission alone does not release files.
        </p>
      )}

      <p id="download-boundary-help" className="field-help">
        {!canDownload
          ? "Downloads require a download-enabled invitation and released final photographs. Contact your photographer for access."
          : released && verified
            ? "On the next page, use Download all or Download beside a photograph. The browser confirms whether files were saved."
            : "Downloads unlock here when your photographer releases the final set. Selecting favourites and sending them are separate steps."}
      </p>
    </section>
  );
}
