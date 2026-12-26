import { Download, Eye } from "lucide-react";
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
          {downloadPaused || canDownload ? (
            <StatusBadge tone={downloadPaused ? "warning" : "success"}>
              {downloadPaused ? "Downloads paused" : "Downloads allowed"}
            </StatusBadge>
          ) : null}
          {submitted || !selectionEnabled ? (
            <StatusBadge tone={submitted ? "success" : "neutral"}>
              {submitted ? "Selection sent" : "Selection closed"}
            </StatusBadge>
          ) : null}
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
        ) : canDownload || (verified && released) ? (
          <Link
            className="primary-button icon-only-button"
            to={`/client/gallery/${galleryId}/delivery`}
            aria-label={canDownload ? "Save final photos" : "View final photos"}
            title={canDownload ? "Save final photos" : "View final photos"}
          >
            <Icon icon={canDownload ? Download : Eye} size="sm" />
          </Link>
        ) : null}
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