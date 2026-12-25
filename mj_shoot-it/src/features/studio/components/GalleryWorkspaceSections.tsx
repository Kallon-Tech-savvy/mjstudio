import { Image } from "lucide-react";
import { useState } from "react";
import { Icon } from "@/design-system/Icon";
import {
  distributeIntoColumns,
  useColumnCount,
} from "@/features/client-gallery/photo-wall";
import type {
  PhotoRecord,
  StudioDeliveryDetails,
  StudioFeedback,
  StudioSelectedPhoto,
} from "@/lib/api";

export function StudioSelectionReview({
  submittedAt,
  approvedAt,
  approving = false,
  onApprove,
  onWithdraw,
  selection,
  onSelect,
}: {
  submittedAt?: string | null;
  approvedAt?: string | null;
  approving?: boolean;
  onApprove?: () => void;
  onWithdraw?: () => void;
  selection: StudioSelectedPhoto[];
  onSelect: (index: number) => void;
}) {
  return (
    <section className="studio-selection-review">
      <div className="panel-header compact-header">
        <div>
          <p className="eyebrow">Client decision</p>
          <h2>
            {selection.length}{" "}
            {selection.length === 1 ? "photograph" : "photographs"} selected
          </h2>
          <p className="muted">
            Received
            {submittedAt ? ` · ${new Date(submittedAt).toLocaleString()}` : ""}.
            Review these choices before preparing delivery.
          </p>
        </div>
        <span className="tag">
          {approvedAt ? "Selection approved" : "Selection received"}
        </span>
      </div>

      <div className="inline-actions">
        {approvedAt ? (
          <>
            <p className="muted">
              Photographs the client did not choose are hidden from them. They
              stay here, marked “Not selected”.
            </p>
            {onWithdraw ? (
              <button
                type="button"
                className="secondary-button"
                disabled={approving}
                onClick={onWithdraw}
              >
                Withdraw approval
              </button>
            ) : null}
          </>
        ) : onApprove && selection.length > 0 ? (
          <button
            type="button"
            className="primary-button"
            disabled={approving}
            onClick={onApprove}
          >
            {approving ? "Approving…" : "Approve selection"}
          </button>
        ) : null}
      </div>

      {selection.length === 0 ? (
        <div className="empty-state">
          The client submitted an empty selection.
        </div>
      ) : (
        <div className="photo-grid studio-selection-grid">
          {selection.map((photo, index) => (
            <button
              type="button"
              key={photo.photoId}
              className="photo-card studio-selection-card"
              onClick={() => onSelect(index)}
              aria-label={`Inspect photograph ${photo.position + 1}`}
            >
              <div className="photo-thumb">
                <img
                  src={photo.preview.url}
                  alt={`Selected photograph ${photo.position + 1}`}
                  width={photo.preview.width}
                  height={photo.preview.height}
                  loading="lazy"
                  decoding="async"
                />
              </div>
              <div className="photo-meta">
                <div className="photo-meta-header">
                  <strong>Photograph {photo.position + 1}</strong>
                  <span
                    className={`status-tag status-${photo.reviewStatus || "pending"}`}
                  >
                    {photo.reviewStatus === "approved"
                      ? "Approved"
                      : photo.reviewStatus === "needs_revision"
                        ? "Revision"
                        : "Pending"}
                  </span>
                </div>
                <small>{photo.filename}</small>
              </div>
            </button>
          ))}
        </div>
      )}
    </section>
  );
}

export function StudioDeliverySection({
  delivery,
  isProcessing,
  processingAction,
  isRefreshing,
  refreshError,
  onRefresh,
  onPrepare,
  onRelease,
}: {
  delivery: StudioDeliveryDetails | null;
  isProcessing: boolean;
  processingAction: "prepare" | "release" | null;
  isRefreshing: boolean;
  refreshError: string;
  onRefresh: () => void;
  onPrepare: () => void;
  onRelease: () => void;
}) {
  const released = Boolean(delivery?.releasedAt);
  const prepared =
    (delivery?.status === "preparing" || delivery?.status === "ready") &&
    Boolean(delivery.items.length) &&
    delivery.items.every((item) => item.status === "ready");
  const blocked = isProcessing || isRefreshing || Boolean(refreshError);
  return (
    <section
      className="studio-delivery-section panel"
      aria-label="Final delivery"
    >
      <div className="panel-header compact-header">
        <div>
          <p className="eyebrow">Final delivery</p>
          <h2>Prepare the client’s photographs</h2>
          <p className="muted">
            {delivery?.approvedCount ?? 0} of{" "}
            {delivery?.totalSelectedCount ?? 0} selected photographs approved.
          </p>
        </div>
        <span className="tag">
          {released
            ? "Released"
            : prepared
              ? "Prepared · not released"
              : delivery?.canPrepare
                ? "Ready to prepare"
                : (delivery?.totalSelectedCount ?? 0) === 0
                  ? "Waiting for client selection"
                  : "Awaiting approval"}
        </span>
      </div>
      <details className="help-details">
        <summary>How final delivery works</summary>
        <ol className="delivery-flow-steps">
          <li>
            <strong>Approve</strong> each selected photograph in Proofing.
          </li>
          <li>
            <strong>Prepare</strong> the approved final set. This does not share
            files.
          </li>
          <li>
            <strong>Release</strong> the final set so the client can open it.
          </li>
        </ol>
      </details>
      <p className="muted">
        View-only links allow viewing. View + download links allow downloading
        published, ready photographs immediately. Final release is optional for
        downloads. Check the permission in{" "}
        <a href="#client-access">Client access</a>; a replacement invitation
        must be shared with the client.
      </p>
      {refreshError ? (
        <p className="error-box" role="alert">
          {refreshError}
        </p>
      ) : null}
      {released ? (
        <output className="success-box delivery-success" aria-live="polite">
          <strong>Final photographs released</strong>
          <span>
            Released on {new Date(delivery?.releasedAt ?? "").toLocaleString()}.
            The client can open their final photographs; download availability
            follows their invitation permission.
          </span>
        </output>
      ) : (
        <div className="studio-delivery-actions">
          <button
            type="button"
            className={prepared ? "secondary-button" : "primary-button"}
            disabled={blocked || !delivery?.canPrepare || prepared}
            onClick={onPrepare}
          >
            {processingAction === "prepare"
              ? "Preparing…"
              : "Prepare final photographs"}
          </button>
          <button
            type="button"
            className={prepared ? "primary-button" : "secondary-button"}
            disabled={blocked || !prepared}
            onClick={onRelease}
          >
            {processingAction === "release"
              ? "Releasing…"
              : "Release to client"}
          </button>
          {prepared ? (
            <output aria-live="polite">
              Final set prepared. It has not been released to the client.
            </output>
          ) : null}
          <p className="field-help">
            {prepared
              ? "Next: release this prepared set."
              : delivery?.canPrepare
                ? "All selected photographs are approved. Next: prepare the final set."
                : (delivery?.totalSelectedCount ?? 0) === 0
                  ? "Next: the client sends their favourites."
                  : "Approve each selected photograph in Proofing to prepare the final delivery."}
          </p>
        </div>
      )}
      <button
        type="button"
        className="secondary-button"
        disabled={isProcessing || isRefreshing}
        onClick={onRefresh}
      >
        {isRefreshing ? "Checking delivery…" : "Check delivery status"}
      </button>
      {delivery?.items?.length ? (
        <ul className="list-stack">
          {delivery.items.map((item) => (
            <li key={item.id} className="list-row">
              <div>
                <strong>Photograph {item.position + 1}</strong>
                <small>{item.filename}</small>
              </div>
              <span className="tag">
                {released ? "Released to client" : "Prepared · not released"}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}

export function StudioFeedbackReview({
  feedback,
  onRefresh,
  refreshing,
  error,
  status,
}: {
  feedback: StudioFeedback[];
  onRefresh: () => void;
  refreshing: boolean;
  error: string;
  status: string;
}) {
  return (
    <section className="studio-feedback-review" aria-label="Client feedback">
      <div className="panel-header compact-header">
        <div>
          <h2>Notes from the client</h2>
          <p className="muted">
            Review these notes alongside the selected photographs before
            delivery.
          </p>
        </div>
        <span className="tag">{feedback.length}</span>
        <button
          type="button"
          className="secondary-button"
          onClick={onRefresh}
          disabled={refreshing}
        >
          {refreshing ? "Checking requests…" : "Check new requests"}
        </button>
      </div>
      {error ? (
        <p className="error-box" role="alert">
          {error}
        </p>
      ) : null}
      {status ? (
        <output className="action-feedback" aria-live="polite">
          {status}
        </output>
      ) : null}
      {!feedback.length ? (
        <p className="muted">
          No client notes or retouch requests yet. Check again after the client
          responds.
        </p>
      ) : null}
      <ul className="list-stack">
        {feedback.map((item) => (
          <li key={item.id} className="list-row">
            <div>
              <strong>
                {item.feedbackType === "photo"
                  ? `Photograph ${Number(item.position ?? 0) + 1}`
                  : "Gallery note"}
              </strong>
              <small>
                {item.filename ?? "Gallery-wide feedback"} ·{" "}
                {new Date(item.createdAt).toLocaleString()}
              </small>
            </div>
            <div>
              <span className="tag">
                {item.requestType === "retouch"
                  ? "Retouch requested"
                  : item.requestType === "review"
                    ? "Review requested"
                    : "Client note"}
              </span>
              <p>{item.message}</p>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function StudioPhotoList({
  photos,
  busy = false,
  onCheck,
  onRemove,
  onOpenPhoto,
}: {
  photos: PhotoRecord[];
  busy?: boolean;
  onCheck?: (photo: PhotoRecord) => void;
  onRemove?: (photo: PhotoRecord) => void;
  onOpenPhoto?: (photo: PhotoRecord) => void;
}) {
  const [wallElement, setWallElement] = useState<HTMLDivElement | null>(null);
  const wallColumns = useColumnCount(wallElement);

  if (photos.length === 0) {
    return (
      <ul className="list-stack spaced-list">
        <li className="empty-state">
          No photos have been added to this gallery yet.
        </li>
      </ul>
    );
  }

  return (
    <div
      ref={setWallElement}
      className="photo-grid client-photo-grid photo-wall"
    >
      {distributeIntoColumns(photos, wallColumns, (photo) =>
        photo.thumbnail &&
        photo.thumbnail.width > 0 &&
        photo.thumbnail.height > 0
          ? photo.thumbnail.width / photo.thumbnail.height
          : 4 / 3,
      ).map((column, columnIndex) => (
        <div
          // biome-ignore lint/suspicious/noArrayIndexKey: columns are positional by design
          key={columnIndex}
          className="photo-wall-column"
        >
          {column.map((photo) => {
            const position = photo.position ?? 0;
            const aspect =
              photo.thumbnail &&
              photo.thumbnail.width > 0 &&
              photo.thumbnail.height > 0
                ? `${photo.thumbnail.width} / ${photo.thumbnail.height}`
                : "4 / 3";
            const isReady = photo.status === "active" || !photo.status;
            return (
              <article
                key={photo.photoId}
                className={`photo-card panel${photo.selectionState === "not_selected" ? " is-not-selected" : ""}`}
              >
                {photo.thumbnail && isReady ? (
                  <button
                    type="button"
                    className="photo-thumb"
                    style={{ aspectRatio: aspect }}
                    onClick={() => onOpenPhoto?.(photo)}
                    aria-label={`Open photograph ${position + 1} (${photo.filename})`}
                  >
                    <img
                      src={photo.thumbnail.url}
                      alt={photo.filename}
                      width={photo.thumbnail.width}
                      height={photo.thumbnail.height}
                      loading="lazy"
                      decoding="async"
                      draggable={false}
                      className="protected-image"
                      onContextMenu={(event) => event.preventDefault()}
                      onDragStart={(event) => event.preventDefault()}
                    />
                  </button>
                ) : (
                  <div
                    className="photo-thumb photo-placeholder"
                    style={{ aspectRatio: aspect }}
                  >
                    <Icon icon={Image} size="md" className="saved-photo-icon" />
                  </div>
                )}
                <div className="photo-meta">
                  <strong>{photo.filename}</strong>
                  {photo.selectionState === "not_selected" ? (
                    <span className="status-tag status-pending">
                      Not selected
                    </span>
                  ) : null}
                  <small>
                    {photo.status === "failed"
                      ? "Failed"
                      : photo.status === "processing"
                        ? "Processing"
                        : photo.status && photo.status !== "active"
                          ? "Check"
                          : `#${position + 1}`}
                  </small>
                </div>
                {photo.status === "failed" && onRemove ? (
                  <button
                    className="secondary-button"
                    type="button"
                    disabled={busy}
                    onClick={() => onRemove(photo)}
                  >
                    Remove incomplete upload
                  </button>
                ) : photo.status && photo.status !== "active" && onCheck ? (
                  <button
                    className="secondary-button"
                    type="button"
                    disabled={busy}
                    onClick={() => onCheck(photo)}
                  >
                    Check upload
                  </button>
                ) : null}
              </article>
            );
          })}
        </div>
      ))}
    </div>
  );
}
