import { Download } from "lucide-react";
import { Link } from "react-router-dom";
import { Badge as StatusBadge } from "@/design-system/Badge";
import { Icon } from "@/design-system/Icon";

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
                : "Downloads unavailable"}
          </StatusBadge>
          <StatusBadge tone={submitted ? "success" : "neutral"}>
            {released
              ? "Delivery released"
              : submitted
                ? "Selection sent"
                : selectionEnabled
                  ? "Selection open"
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
            className="primary-button icon-only-button"
            disabled={downloading}
            aria-label={
              downloading
                ? "Preparing"
                : released && verified
                  ? "Save final photos"
                  : "Save photos"
            }
            title="Save photos"
            onClick={onDownloadAll}
          >
            <Icon icon={Download} size="sm" />
          </button>
        ) : verified && released && canDownload ? (
          <p className="muted">Your final photographs are shown above.</p>
        ) : (
          <a className="primary-button" href="#gallery-photos">
            View photographs
          </a>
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
    </section>
  );
}
