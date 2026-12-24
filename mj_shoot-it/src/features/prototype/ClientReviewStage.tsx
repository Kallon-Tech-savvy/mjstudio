import {
  ArrowLeft,
  Check,
  ChevronLeft,
  ChevronRight,
  Columns2,
  GripVertical,
  MessageSquarePlus,
  ScanEye,
  X,
} from "lucide-react";
import {
  type CSSProperties,
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { cx } from "./cx";
import { IconButton } from "./IconButton";
import { gallery } from "./mock-data";
import { PhotoImage } from "./PhotoImage";
import { ProofWatermark } from "./ProofWatermark";
import type { PhotoRow } from "./types";
import { selectApproved } from "./workflow";

interface ClientReviewStageProps {
  photos: PhotoRow[];
  onSaveRevision: (photoId: string, revisionNote: string) => void;
  onGoStudioQueue: () => void;
}

export function ClientReviewStage({
  photos,
  onSaveRevision,
  onGoStudioQueue,
}: ClientReviewStageProps) {
  const reviewPhotos = selectApproved(photos);
  const portalHost =
    typeof document === "undefined"
      ? null
      : document.getElementById("dr-prototype-root");
  const [openIndex, setOpenIndex] = useState<number | null>(null);
  const [compare, setCompare] = useState(false);
  const [split, setSplit] = useState(50);
  const [noteOpen, setNoteOpen] = useState(false);
  const [noteDraft, setNoteDraft] = useState("");

  const reviewPhotosRef = useRef(reviewPhotos);
  const openerRef = useRef<HTMLElement | null>(null);
  const compareRef = useRef<HTMLDivElement | null>(null);
  const draggingRef = useRef(false);
  const closeRef = useRef<HTMLButtonElement>(null);
  const noteButtonRef = useRef<HTMLButtonElement>(null);
  const noteInputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    reviewPhotosRef.current = reviewPhotos;
  });

  const openPhoto = (index: number, trigger: HTMLElement) => {
    const next = reviewPhotos[index];
    if (!next) return;
    openerRef.current = trigger;
    setOpenIndex(index);
    setCompare(false);
    setSplit(50);
    setNoteOpen(false);
    setNoteDraft(next.revisionNote);
  };

  const goToPhoto = useCallback((nextIndex: number) => {
    const list = reviewPhotosRef.current;
    if (list.length === 0) return;
    const next = Math.min(list.length - 1, Math.max(0, nextIndex));
    setOpenIndex(next);
    setSplit(50);
    setNoteOpen(false);
    setNoteDraft(list[next].revisionNote);
    setCompare((current) => current && list[next].replacement !== null);
  }, []);

  const closeLightbox = useCallback(() => {
    setOpenIndex(null);
    setCompare(false);
    setNoteOpen(false);
    window.requestAnimationFrame(() => openerRef.current?.focus());
  }, []);

  const closeNote = useCallback(() => {
    setNoteOpen(false);
    window.requestAnimationFrame(() => noteButtonRef.current?.focus());
  }, []);

  const isOpen = openIndex !== null;

  useEffect(() => {
    if (!isOpen) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [isOpen]);

  useEffect(() => {
    if (openIndex === null) return;
    closeRef.current?.focus({ preventScroll: true });
  }, [openIndex]);

  useEffect(() => {
    if (noteOpen) noteInputRef.current?.focus();
  }, [noteOpen]);

  useEffect(() => {
    if (openIndex === null) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        if (noteOpen) closeNote();
        else closeLightbox();
        return;
      }
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (target?.closest('[role="slider"]')) return;
      if (event.key === "ArrowLeft") {
        event.preventDefault();
        goToPhoto(openIndex - 1);
      } else if (event.key === "ArrowRight") {
        event.preventDefault();
        goToPhoto(openIndex + 1);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [openIndex, noteOpen, goToPhoto, closeLightbox, closeNote]);

  const seekToClientX = (clientX: number) => {
    const frame = compareRef.current;
    if (!frame) return;
    const rect = frame.getBoundingClientRect();
    if (rect.width <= 0) return;
    const percent = ((clientX - rect.left) / rect.width) * 100;
    setSplit(Math.min(100, Math.max(0, percent)));
  };

  const handleComparePointerDown = (
    event: ReactPointerEvent<HTMLDivElement>,
  ) => {
    if (!event.isPrimary) return;
    event.preventDefault();
    draggingRef.current = true;
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Pointer capture is best-effort; dragging still works while the pointer stays over the frame.
    }
    seekToClientX(event.clientX);
  };

  const handleComparePointerMove = (
    event: ReactPointerEvent<HTMLDivElement>,
  ) => {
    if (!draggingRef.current) return;
    seekToClientX(event.clientX);
  };

  const handleComparePointerEnd = (
    event: ReactPointerEvent<HTMLDivElement>,
  ) => {
    draggingRef.current = false;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  const handleSliderKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    let next: number | null = null;
    if (event.key === "ArrowLeft" || event.key === "ArrowDown") {
      next = split - 4;
    } else if (event.key === "ArrowRight" || event.key === "ArrowUp") {
      next = split + 4;
    } else if (event.key === "Home") {
      next = 0;
    } else if (event.key === "End") {
      next = 100;
    }
    if (next === null) return;
    event.preventDefault();
    event.stopPropagation();
    setSplit(Math.min(100, Math.max(0, next)));
  };

  const photo = openIndex !== null ? reviewPhotos[openIndex] : undefined;

  const handleSaveNote = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!photo) return;
    onSaveRevision(photo.id, noteDraft.trim());
    setNoteOpen(false);
    window.requestAnimationFrame(() => noteButtonRef.current?.focus());
  };

  const hasReplacement = photo ? photo.replacement !== null : false;
  const uploaded =
    photo?.replacement?.kind === "upload" ? photo.replacement.url : null;
  const mockGrade = photo?.replacement?.kind === "mock";
  const afterSrc = uploaded ?? photo?.src ?? "";
  const showingCompare = compare && hasReplacement;

  return (
    <section className="dr-stage" aria-labelledby="dr-review-title">
      <header className="dr-head">
        <div className="dr-head__copy">
          <p className="dr-eyebrow">Stage · client_review</p>
          <h1 id="dr-review-title" className="dr-title">
            Your edits are ready.
          </h1>
          <p className="dr-sub">
            {gallery.client} — {gallery.session}. Open any photo to compare the
            proof with the edited frame, and leave a tweak note if something
            needs another pass.
          </p>
        </div>
        <p className="dr-pill">
          <ScanEye aria-hidden="true" />
          {reviewPhotos.length} {reviewPhotos.length === 1 ? "edit" : "edits"}{" "}
          to review
        </p>
      </header>

      {reviewPhotos.length === 0 ? (
        <div className="dr-empty">
          <ScanEye aria-hidden="true" />
          <p>
            <strong>Nothing to review yet.</strong>
            The studio hasn&apos;t approved any edits for this gallery.
          </p>
          <IconButton
            label="Go to studio queue"
            tooltip="Go to studio queue"
            icon={ArrowLeft}
            variant="surface"
            onClick={onGoStudioQueue}
          />
        </div>
      ) : (
        <ul className="dr-grid dr-grid--review" aria-label="Edits to review">
          {reviewPhotos.map((item, index) => {
            const edited = item.replacement !== null;
            return (
              <li
                key={item.id}
                className="dr-rise"
                style={{ "--i": index } as CSSProperties}
              >
                <button
                  type="button"
                  className="dr-tile dr-tile--review"
                  aria-label={`Open ${item.frame}, ${item.title} in the reviewer`}
                  title="Open in reviewer"
                  onClick={(event) => openPhoto(index, event.currentTarget)}
                >
                  <span className="dr-tile__media">
                    <PhotoImage photo={item} alt="" clean={edited} />
                    <span className="dr-tile__frame">{item.frame}</span>
                    <span
                      className={cx("dr-tile__kind", edited && "is-edited")}
                    >
                      {edited ? "Edited" : "Proof"}
                    </span>
                  </span>
                  <span className="dr-tile__caption">
                    <span className="dr-tile__title">{item.title}</span>
                    <span className="dr-tile__meta">
                      {item.revisionNote
                        ? "Tweak note saved"
                        : edited
                          ? "Before / after ready"
                          : "Original only"}
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {photo && openIndex !== null && portalHost
        ? createPortal(
            <div
              className="dr-lightbox"
              role="dialog"
              aria-modal="true"
              aria-label={`Reviewing ${photo.frame}: ${photo.title}`}
            >
              <div className="dr-lightbox__top">
                <div className="dr-lightbox__caption">
                  <span className="dr-lightbox__frame">{photo.frame}</span>
                  <span className="dr-lightbox__title">{photo.title}</span>
                </div>
                <span className="dr-lightbox__count">
                  {openIndex + 1} / {reviewPhotos.length}
                </span>
                <IconButton
                  ref={closeRef}
                  label="Close photo reviewer"
                  tooltip="Close (Esc)"
                  icon={X}
                  variant="glass"
                  className="dr-lightbox__close"
                  onClick={closeLightbox}
                />
              </div>

              <div className="dr-lightbox__stage">
                {showingCompare ? (
                  <div
                    ref={compareRef}
                    className="dr-compare"
                    onPointerDown={handleComparePointerDown}
                    onPointerMove={handleComparePointerMove}
                    onPointerUp={handleComparePointerEnd}
                    onPointerCancel={handleComparePointerEnd}
                  >
                    <img
                      className={cx(
                        "dr-compare__img",
                        mockGrade && "dr-graded",
                      )}
                      src={afterSrc}
                      alt={photo.alt}
                      draggable={false}
                    />
                    <div
                      className="dr-compare__before"
                      style={{ clipPath: `inset(0 ${100 - split}% 0 0)` }}
                    >
                      <img
                        className="dr-compare__img"
                        src={photo.src}
                        alt=""
                        draggable={false}
                      />
                      <ProofWatermark />
                    </div>
                    <span className="dr-compare__tag dr-compare__tag--before">
                      Proof
                    </span>
                    <span className="dr-compare__tag dr-compare__tag--after">
                      Edited
                    </span>
                    <div
                      className="dr-compare__handle"
                      style={{ left: `${split}%` }}
                      role="slider"
                      tabIndex={0}
                      aria-label="Before and after divider"
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={Math.round(split)}
                      aria-valuetext={`${Math.round(split)}% proof visible`}
                      onKeyDown={handleSliderKeyDown}
                    >
                      <span className="dr-compare__line" aria-hidden="true" />
                      <span className="dr-compare__grip" aria-hidden="true">
                        <GripVertical />
                      </span>
                    </div>
                  </div>
                ) : hasReplacement ? (
                  <div className="dr-lightbox__photo">
                    <img
                      className={cx(
                        "dr-lightbox__img",
                        mockGrade && "dr-graded",
                      )}
                      src={afterSrc}
                      alt={photo.alt}
                      draggable={false}
                    />
                  </div>
                ) : (
                  <div className="dr-lightbox__photo">
                    <img
                      className="dr-lightbox__img"
                      src={photo.src}
                      alt={`Watermarked proof of ${photo.title}`}
                      draggable={false}
                    />
                    <ProofWatermark />
                  </div>
                )}
              </div>

              <IconButton
                label="Previous photo"
                tooltip="Previous photo (←)"
                icon={ChevronLeft}
                variant="glass"
                className="dr-lightbox__prev"
                disabled={openIndex === 0}
                onClick={() => goToPhoto(openIndex - 1)}
              />
              <IconButton
                label="Next photo"
                tooltip="Next photo (→)"
                icon={ChevronRight}
                variant="glass"
                className="dr-lightbox__next"
                disabled={openIndex === reviewPhotos.length - 1}
                onClick={() => goToPhoto(openIndex + 1)}
              />

              <div className="dr-lightbox__bottom">
                <div
                  className="dr-lightbox__toolbar"
                  role="toolbar"
                  aria-label="Review tools"
                >
                  <IconButton
                    label="Compare proof with edited"
                    tooltip={
                      hasReplacement
                        ? "Compare before and after"
                        : "No edited replacement to compare yet"
                    }
                    icon={Columns2}
                    variant="glass"
                    pressed={showingCompare}
                    disabled={!hasReplacement}
                    onClick={() => setCompare((current) => !current)}
                  />
                  <IconButton
                    ref={noteButtonRef}
                    label={noteOpen ? "Close tweak note" : "Add a tweak note"}
                    tooltip={noteOpen ? "Close tweak note" : "Add a tweak note"}
                    icon={MessageSquarePlus}
                    variant="glass"
                    tone="amber"
                    pressed={noteOpen}
                    onClick={() => setNoteOpen((current) => !current)}
                  />
                </div>

                {photo.revisionNote && !noteOpen ? (
                  <p className="dr-lightbox__note">
                    <MessageSquarePlus aria-hidden="true" />
                    <span>Your tweak note: “{photo.revisionNote}”</span>
                  </p>
                ) : null}

                {noteOpen ? (
                  <form className="dr-pop" onSubmit={handleSaveNote}>
                    <label className="dr-field dr-pop__field">
                      <span className="dr-field__label">
                        Tweak note for {photo.frame}
                      </span>
                      <textarea
                        rows={2}
                        value={noteDraft}
                        ref={noteInputRef}
                        maxLength={200}
                        placeholder="e.g. Warm the skin tones a little"
                        onChange={(event) => setNoteDraft(event.target.value)}
                      />
                    </label>
                    <div className="dr-pop__actions">
                      <IconButton
                        type="submit"
                        label="Save tweak note"
                        tooltip="Save tweak note"
                        icon={Check}
                        variant="solid"
                        tone="emerald"
                        disabled={
                          noteDraft.trim() === photo.revisionNote.trim()
                        }
                      />
                      <IconButton
                        label="Discard tweak note"
                        tooltip="Discard tweak note"
                        icon={X}
                        variant="ghost"
                        onClick={closeNote}
                      />
                    </div>
                  </form>
                ) : null}
              </div>
            </div>,
            portalHost,
          )
        : null}
    </section>
  );
}
