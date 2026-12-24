import {
  ArrowLeft,
  BadgeCheck,
  CheckCheck,
  CircleCheck,
  CircleX,
  Download,
  Images,
  LockKeyhole,
  MessageSquarePlus,
  Send,
  Upload,
  Wand2,
} from "lucide-react";
import { type CSSProperties, useRef } from "react";
import { cx } from "./cx";
import { IconButton } from "./IconButton";
import { gallery } from "./mock-data";
import { PhotoImage } from "./PhotoImage";
import type { PhotoRow, ReviewStatus } from "./types";
import { selectActive, selectSelected, selectUnselected } from "./workflow";

interface StudioQueueStageProps {
  photos: PhotoRow[];
  allowDownloads: boolean;
  onApproveSelection: () => void;
  onSetReview: (photoId: string, reviewStatus: ReviewStatus) => void;
  onSetStatusNote: (photoId: string, statusNote: string) => void;
  onToggleMockEdit: (photoId: string) => void;
  onUploadReplacement: (photoId: string, file: File) => void;
  onToggleAllowDownloads: () => void;
  onSendForReview: () => void;
  onFinalRelease: () => void;
  onGoProofing: () => void;
}

export function StudioQueueStage({
  photos,
  allowDownloads,
  onApproveSelection,
  onSetReview,
  onSetStatusNote,
  onToggleMockEdit,
  onUploadReplacement,
  onToggleAllowDownloads,
  onSendForReview,
  onFinalRelease,
  onGoProofing,
}: StudioQueueStageProps) {
  const active = selectActive(photos);
  const selected = selectSelected(photos);
  const unselected = selectUnselected(photos);
  const decidedCount = selected.filter(
    (photo) => photo.reviewStatus !== "pending",
  ).length;
  const approvedCount = selected.filter(
    (photo) => photo.reviewStatus === "approved_for_edit",
  ).length;
  const allDecided = selected.length > 0 && decidedCount === selected.length;
  const ready = allDecided && approvedCount > 0;
  const remaining = selected.length - decidedCount;
  const blockedHint =
    selected.length === 0
      ? "No selected photos to work on"
      : !allDecided
        ? `Decide the remaining ${remaining} selected ${remaining === 1 ? "photo" : "photos"} first`
        : approvedCount === 0
          ? "Approve at least one photo first"
          : null;

  return (
    <section className="dr-stage" aria-labelledby="dr-queue-title">
      <header className="dr-head">
        <div className="dr-head__copy">
          <p className="dr-eyebrow">Stage · studio_queue</p>
          <h1 id="dr-queue-title" className="dr-title">
            Studio queue.
          </h1>
          <p className="dr-sub">
            {gallery.client} picked {selected.length} of {active.length} proofs.
            Approve the edit list, swap in retouched frames, then send it back
            or release it.
          </p>
        </div>
        <ul className="dr-facts" aria-label="Selection summary">
          <li>
            <strong>{selected.length}</strong> selected
          </li>
          <li>
            <strong>{unselected.length}</strong> unselected
          </li>
          <li>
            <strong>
              {decidedCount}/{selected.length}
            </strong>{" "}
            decided
          </li>
        </ul>
      </header>

      {selected.length === 0 ? (
        <div className="dr-empty">
          <Images aria-hidden="true" />
          <p>
            <strong>No photos selected yet.</strong>
            The client hasn&apos;t picked any favourites, so there&apos;s
            nothing to review.
          </p>
          <IconButton
            label="Go to client proofing"
            tooltip="Go to proofing"
            icon={ArrowLeft}
            variant="surface"
            onClick={onGoProofing}
          />
        </div>
      ) : (
        <>
          <section className="dr-section" aria-labelledby="dr-selected-title">
            <div className="dr-section__head">
              <div>
                <h2 id="dr-selected-title" className="dr-section__title">
                  Selected by client <span>{selected.length}</span>
                </h2>
                <p className="dr-section__hint">
                  Approve, replace or exclude each frame. Anything left
                  undecided blocks the release.
                </p>
              </div>
            </div>
            <ul className="dr-queue">
              {selected.map((photo, index) => (
                <li
                  key={photo.id}
                  className="dr-rise"
                  style={{ "--i": index } as CSSProperties}
                >
                  <ReviewCard
                    photo={photo}
                    onSetReview={onSetReview}
                    onSetStatusNote={onSetStatusNote}
                    onToggleMockEdit={onToggleMockEdit}
                    onUploadReplacement={onUploadReplacement}
                  />
                </li>
              ))}
            </ul>
          </section>

          {unselected.length > 0 ? (
            <section
              className="dr-section"
              aria-labelledby="dr-unselected-title"
            >
              <div className="dr-section__head">
                <div>
                  <h2 id="dr-unselected-title" className="dr-section__title">
                    Not selected <span>{unselected.length}</span>
                  </h2>
                  <p className="dr-section__hint">
                    Approving the selection archives these proofs. They
                    disappear from the client&apos;s gallery.
                  </p>
                </div>
                <IconButton
                  label="Approve selection and archive unselected photos"
                  tooltip="Approve selection — archive unselected"
                  icon={CheckCheck}
                  variant="surface"
                  tone="emerald"
                  onClick={onApproveSelection}
                />
              </div>
              <ul className="dr-strip" aria-label="Unselected proofs">
                {unselected.map((photo) => (
                  <li key={photo.id} className="dr-strip__item">
                    <span className="dr-strip__media">
                      <PhotoImage photo={photo} alt="" clean={false} />
                    </span>
                    <span className="dr-strip__frame">{photo.frame}</span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          <div
            className="dr-releasebar"
            role="toolbar"
            aria-label="Release controls"
          >
            <p className="dr-releasebar__status">
              <strong>
                {decidedCount}/{selected.length}
              </strong>{" "}
              decided · downloads {allowDownloads ? "on" : "off"}
            </p>
            <div className="dr-releasebar__actions">
              <IconButton
                label="Allow client downloads at release"
                tooltip={
                  allowDownloads
                    ? "Downloads allowed — click to lock"
                    : "Downloads locked — click to allow"
                }
                icon={allowDownloads ? Download : LockKeyhole}
                variant="glass"
                tone="emerald"
                pressed={allowDownloads}
                onClick={onToggleAllowDownloads}
              />
              <IconButton
                label="Send approved edits for client re-review"
                tooltip={blockedHint ?? "Send for client re-review"}
                icon={Send}
                variant="glass"
                disabled={!ready}
                onClick={onSendForReview}
              />
              <IconButton
                label="Release final gallery to client"
                tooltip={blockedHint ?? "Final release"}
                icon={BadgeCheck}
                variant="solid"
                tone="emerald"
                disabled={!ready}
                onClick={onFinalRelease}
              />
            </div>
          </div>
        </>
      )}
    </section>
  );
}

interface ReviewCardProps {
  photo: PhotoRow;
  onSetReview: (photoId: string, reviewStatus: ReviewStatus) => void;
  onSetStatusNote: (photoId: string, statusNote: string) => void;
  onToggleMockEdit: (photoId: string) => void;
  onUploadReplacement: (photoId: string, file: File) => void;
}

function ReviewCard({
  photo,
  onSetReview,
  onSetStatusNote,
  onToggleMockEdit,
  onUploadReplacement,
}: ReviewCardProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const hasReplacement = photo.replacement !== null;
  const replacement = photo.replacement;
  const statusLabel =
    photo.reviewStatus === "approved_for_edit"
      ? "Approved for edit"
      : photo.reviewStatus === "unapproved"
        ? "Unapproved"
        : "Awaiting review";
  const statusTone =
    photo.reviewStatus === "approved_for_edit"
      ? "emerald"
      : photo.reviewStatus === "unapproved"
        ? "amber"
        : "neutral";

  return (
    <article
      className={cx(
        "dr-card",
        photo.reviewStatus === "unapproved" && "is-unapproved",
      )}
    >
      <figure className="dr-card__media">
        <PhotoImage photo={photo} alt="" clean={hasReplacement} />
        <span className="dr-card__frame">{photo.frame}</span>
        <span
          className={cx(
            "dr-chip dr-card__chip",
            hasReplacement && "dr-chip--emerald",
          )}
        >
          {hasReplacement ? "Edited" : "Proof"}
        </span>
      </figure>

      <div className="dr-card__body">
        <div className="dr-card__headline">
          <h3 className="dr-card__title">{photo.title}</h3>
          <span className={cx("dr-status", `dr-status--${statusTone}`)}>
            {statusLabel}
          </span>
        </div>

        <fieldset className="dr-card__controls">
          <legend className="dr-visually-hidden">
            Edit decisions for {photo.frame}
          </legend>
          <IconButton
            label={`Approve ${photo.frame} for edit`}
            tooltip="Approve for edit"
            icon={CircleCheck}
            variant="surface"
            tone="emerald"
            pressed={photo.reviewStatus === "approved_for_edit"}
            onClick={() => onSetReview(photo.id, "approved_for_edit")}
          />
          <IconButton
            label={`Mark ${photo.frame} unapproved`}
            tooltip="Unapproved — not included"
            icon={CircleX}
            variant="surface"
            tone="amber"
            pressed={photo.reviewStatus === "unapproved"}
            onClick={() => onSetReview(photo.id, "unapproved")}
          />
          <IconButton
            label={`Use mock edited preview for ${photo.frame}`}
            tooltip={
              replacement?.kind === "mock"
                ? "Remove mock edited preview"
                : "One-click mock edited preview"
            }
            icon={Wand2}
            variant="surface"
            tone="emerald"
            pressed={replacement?.kind === "mock"}
            onClick={() => onToggleMockEdit(photo.id)}
          />
          <IconButton
            label={`Upload edited replacement for ${photo.frame}`}
            tooltip="Upload edited replacement"
            icon={Upload}
            variant="surface"
            tone="emerald"
            pressed={replacement?.kind === "upload"}
            onClick={() => fileInputRef.current?.click()}
          />
          <input
            ref={fileInputRef}
            className="dr-visually-hidden"
            type="file"
            accept="image/*"
            tabIndex={-1}
            aria-hidden="true"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) onUploadReplacement(photo.id, file);
              event.target.value = "";
            }}
          />
        </fieldset>

        {photo.reviewStatus === "unapproved" ? (
          <label className="dr-field">
            <span className="dr-field__label">
              Status note · shown to the client
            </span>
            <input
              type="text"
              value={photo.statusNote}
              maxLength={120}
              placeholder="e.g. Eyes closed — frame 07A is sharper"
              onChange={(event) =>
                onSetStatusNote(photo.id, event.target.value)
              }
            />
          </label>
        ) : null}

        {replacement ? (
          <p className="dr-card__note dr-card__note--emerald">
            <Wand2 aria-hidden="true" />
            <span>
              {replacement.kind === "upload"
                ? `Replacement uploaded · ${replacement.fileName}`
                : "Mock edit applied · ready for comparison"}
            </span>
          </p>
        ) : null}

        {photo.revisionNote ? (
          <p className="dr-card__note dr-card__note--amber">
            <MessageSquarePlus aria-hidden="true" />
            <span>Client tweak note: “{photo.revisionNote}”</span>
          </p>
        ) : null}
      </div>
    </article>
  );
}
