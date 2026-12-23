import { Link } from "react-router-dom";
import { Badge as StatusBadge } from "@/design-system/Badge";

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
  onDownloadAll,
  downloading = false,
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
  onDownloadAll?: () => void;
  downloading?: boolean;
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
          <h2>
            {reviewNext
              ? "Shortlist"
              : downloadPaused
                ? "Downloads paused"
                : verified && released
                  ? "Final photos"
                  : canDownload
                    ? "Downloads"
                    : "Gallery"}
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
        ) : canDownload && onDownloadAll ? (
          <button
            type="button"
            className="primary-button"
            disabled={downloading}
            onClick={onDownloadAll}
          >
            {downloading
              ? "Downloading…"
              : released && verified
                ? "Download final photos"
                : "Download photos"}
            <span aria-hidden="true"> ↓</span>
          </button>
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
      {error ? <p role="alert">Retry above.</p> : null}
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
            ? "Selection sent. You can still leave photo notes."
            : "Choices save as you go. Sending is optional and locks your shortlist."}
        </p>
        <p id="download-boundary-help">
          {downloadPaused
            ? "Existing download links may work for up to two minutes."
            : canDownload
              ? "Save photos one at a time, or all ready or selected photos as separate files."
              : "Downloads aren’t enabled for this invitation. Ask your photographer for access."}
        </p>
      </details>
    </section>
  );
}
