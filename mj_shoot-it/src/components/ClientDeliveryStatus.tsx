import { Link } from "react-router-dom";

/** Keep the next action visible; progressively disclose policy details. */
export function ClientDeliveryStatus({
  galleryId,
  canDownload,
  downloadPaused = false,
  released,
  submitted,
  loading,
  error,
  onRefresh,
}: {
  galleryId: string;
  canDownload: boolean;
  downloadPaused?: boolean;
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
          <p className="eyebrow">Your next step</p>
          <h2>
            {downloadPaused
              ? "Downloads paused by your photographer"
              : verified && released
                ? "Your final photographs are ready"
                : canDownload
                  ? "Keep the photos you love"
                  : "Review your photographs"}
          </h2>
        </div>
        <span className="tag">
          {downloadPaused
            ? "Downloads paused"
            : canDownload
              ? "Downloads allowed"
              : "View-only link"}
        </span>
      </div>
      <div className="inline-actions">
        {canDownload || (verified && released) ? (
          <Link
            className="primary-button"
            to={`/client/gallery/${galleryId}/delivery`}
          >
            {canDownload
              ? released && verified
                ? "Download final photos"
                : "Download photos"
              : "View final photos"}
            <span aria-hidden="true"> ↓</span>
          </Link>
        ) : (
          <>
            <a className="primary-button" href="#gallery-photos">
              View photos
            </a>
            <button
              type="button"
              className="secondary-button"
              disabled
              aria-describedby="download-boundary-help"
            >
              Download final photos
            </button>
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
      <output aria-live="polite">
        {downloadPaused
          ? "Your photographer has paused new download links. You can still browse and send a photo note."
          : loading
            ? "Checking final photo availability…"
            : error
              ? ""
              : released
                ? canDownload
                  ? "Final photographs are ready to download."
                  : "Final photographs are ready to view. This link is view only."
                : canDownload
                  ? "Download a photo now, or select favourites for review. No final release is required."
                  : "Your invitation permits viewing only. Ask your photographer for download access."}
      </output>
      {error ? (
        <p role="alert">
          We couldn’t check whether your final photos are ready. Your saved
          choices are unchanged by this check. Retry above; if access has
          expired, reopen your latest invitation.
        </p>
      ) : null}
      <details className="action-details">
        <summary>Permissions and delivery details</summary>
        {!released ? (
          <Link
            className="button-ghost"
            to={`/client/gallery/${galleryId}/delivery`}
          >
            View delivery status
          </Link>
        ) : null}
        <dl className="delivery-boundaries">
          <div>
            <dt>Your link permits</dt>
            <dd>
              {downloadPaused
                ? "Downloads blocked by photographer"
                : canDownload
                  ? "Downloading published, ready photographs"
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
        <p>
          {submitted
            ? "Your selection has been sent. Sending locks the shortlist; photo notes remain available."
            : "Choices save as you go. Sending a selection for review is optional and locks that shortlist."}
        </p>
        <p id="download-boundary-help">
          {downloadPaused
            ? "The photographer controls downloads for this gallery. Existing links can remain valid for up to two minutes; saved files cannot be recalled."
            : canDownload
              ? "Save all, selected, or individual ready photos as separate files. No ZIP. Your browser confirms whether files were saved."
              : "Downloads require a download-enabled invitation and the photographer’s gallery download setting. Contact your photographer for access."}
        </p>
      </details>
    </section>
  );
}
