import { Link } from "react-router-dom";
import { StatusBadge } from "./StatusBadge";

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
  selectedCount = 0,
  selectionEnabled = true,
  selectionSaving = false,
}: {
  galleryId: string;
  canDownload: boolean;
  downloadPaused?: boolean;
  released: boolean;
  submitted: boolean;
  loading: boolean;
  error: string;
  onRefresh: () => void;
  selectedCount?: number;
  selectionEnabled?: boolean;
  selectionSaving?: boolean;
}) {
  const verified = !loading && !error;
  const reviewNext =
    selectedCount > 0 &&
    selectionEnabled &&
    !submitted &&
    !(verified && released);
  return (
    <section
      className="panel client-delivery-status"
      aria-label="Final photograph downloads"
    >
      <div className="panel-header compact-header">
        <div>
          <p className="eyebrow">Your next step</p>
          <h2>
            {reviewNext
              ? "Your favourites, ready for a final look"
              : downloadPaused
                ? "Downloads paused by your photographer"
                : verified && released
                  ? "Your final photographs are ready"
                  : canDownload
                    ? "Keep the photos you love"
                    : "Review your photographs"}
          </h2>
        </div>
        <div className="session-status-group">
          <StatusBadge
            tone={
              downloadPaused ? "warning" : canDownload ? "success" : "neutral"
            }
          >
            {downloadPaused
              ? "Downloads paused"
              : canDownload
                ? "Downloads allowed"
                : "View-only link"}
          </StatusBadge>
          <StatusBadge tone={submitted ? "success" : "neutral"}>
            {submitted
              ? "Selection sent"
              : selectionEnabled
                ? "Selection optional"
                : "Selection closed"}
          </StatusBadge>
        </div>
      </div>
      <div className="inline-actions">
        {reviewNext ? (
          selectionSaving ? (
            <output className="session-saving">Saving your choice…</output>
          ) : (
            <Link
              className="primary-button"
              to={`/client/gallery/${galleryId}/selection`}
            >
              Review {selectedCount}{" "}
              {selectedCount === 1 ? "choice" : "choices"}
              <span aria-hidden="true"> →</span>
            </Link>
          )
        ) : canDownload || (verified && released) ? (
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
        {error ? (
          <button
            className="button-ghost"
            type="button"
            onClick={onRefresh}
            disabled={loading}
          >
            Check delivery again
          </button>
        ) : null}
      </div>
      {reviewNext ? (
        <p className="session-next-help">
          Your choices save automatically. Review them before sending; sending
          locks the shortlist. Downloading never sends it.
        </p>
      ) : null}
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
                  ? selectionEnabled && !submitted
                    ? "Download individual files now. Photographer review is optional."
                    : "Download individual files now. Photo notes remain available."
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
        {!error ? (
          <button
            className="button-ghost"
            type="button"
            onClick={onRefresh}
            disabled={loading}
          >
            {loading ? "Checking delivery…" : "Refresh delivery status"}
          </button>
        ) : null}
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
