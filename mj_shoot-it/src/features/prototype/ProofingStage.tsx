import {
  Check,
  CircleCheck,
  Info,
  LayoutGrid,
  RefreshCw,
  Send,
  SquareCheck,
} from "lucide-react";
import { type CSSProperties, useState } from "react";
import { cx } from "./cx";
import { IconButton } from "./IconButton";
import { gallery } from "./mock-data";
import { PhotoImage } from "./PhotoImage";
import type { PhotoRow, WorkflowStage } from "./types";
import { selectActive } from "./workflow";

type ProofingWorkflowStage = Extract<
  WorkflowStage,
  "proofing" | "selection_submitted"
>;

interface ProofingStageProps {
  stage: ProofingWorkflowStage;
  photos: PhotoRow[];
  onToggleSelect: (photoId: string) => void;
  onSubmit: () => void;
}

export function ProofingStage({
  stage,
  photos,
  onToggleSelect,
  onSubmit,
}: ProofingStageProps) {
  const [filter, setFilter] = useState<"all" | "selected">("all");
  const active = selectActive(photos);
  const selectedCount = active.filter((photo) => photo.selected).length;
  const overLimit = selectedCount > gallery.packageMaxPhotos;
  const submitted = stage === "selection_submitted";
  const visible =
    filter === "selected" ? active.filter((photo) => photo.selected) : active;

  return (
    <section className="dr-stage" aria-labelledby="dr-proofing-title">
      <header className="dr-head">
        <div className="dr-head__copy">
          <p className="dr-eyebrow">Stage · {stage}</p>
          <h1 id="dr-proofing-title" className="dr-title">
            Choose your favourites.
          </h1>
          <p className="dr-sub">
            {gallery.client} — {gallery.session}. {active.length} proofs from{" "}
            {gallery.packageName}; {gallery.packageMaxPhotos} are included.
          </p>
        </div>
        <output
          className={cx("dr-count", overLimit && "dr-count--over")}
          aria-live="polite"
        >
          <strong>{selectedCount}</strong>
          <span>/ {gallery.packageMaxPhotos} selected</span>
        </output>
      </header>

      {submitted ? (
        <output className="dr-banner dr-banner--calm" aria-live="polite">
          <CircleCheck aria-hidden="true" />
          <span>
            Selection sent. You can keep adjusting and send an update whenever
            you&apos;re ready.
          </span>
        </output>
      ) : null}

      {overLimit ? (
        <output className="dr-banner dr-banner--amber" aria-live="polite">
          <Info aria-hidden="true" />
          <span>
            You&apos;ve selected {selectedCount} of {gallery.packageMaxPhotos}{" "}
            included photos. Please contact the studio off-platform before final
            approval.
          </span>
        </output>
      ) : null}

      {visible.length === 0 ? (
        <div className="dr-empty">
          <SquareCheck aria-hidden="true" />
          <p>
            <strong>No photos selected yet.</strong>
            Tap any proof to start your selection, or bring the full set back.
          </p>
          <IconButton
            label="Show all photos"
            tooltip="Show all photos"
            icon={LayoutGrid}
            variant="surface"
            onClick={() => setFilter("all")}
          />
        </div>
      ) : (
        <ul className="dr-grid dr-grid--proof" aria-label="Proofs">
          {visible.map((photo, index) => (
            <li
              key={photo.id}
              className="dr-rise"
              style={{ "--i": index } as CSSProperties}
            >
              <button
                type="button"
                className={cx("dr-tile", photo.selected && "is-selected")}
                aria-pressed={photo.selected}
                aria-label={`${photo.selected ? "Deselect" : "Select"} ${photo.frame}, ${photo.title}`}
                title={
                  photo.selected
                    ? `Deselect ${photo.frame}`
                    : `Select ${photo.frame}`
                }
                onClick={() => onToggleSelect(photo.id)}
              >
                <span className="dr-tile__media">
                  <PhotoImage photo={photo} alt="" clean={false} />
                  <span className="dr-tile__frame">{photo.frame}</span>
                  <span className="dr-tile__mark" aria-hidden="true">
                    {photo.selected ? <Check /> : null}
                  </span>
                </span>
                <span className="dr-tile__caption">
                  <span className="dr-tile__title">{photo.title}</span>
                  <span className="dr-tile__meta">
                    {photo.selected ? "Selected" : "Not selected"}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}

      <div className="dr-dock" role="toolbar" aria-label="Selection controls">
        <IconButton
          label="Show all photos"
          tooltip="Show all photos"
          icon={LayoutGrid}
          variant="glass"
          pressed={filter === "all"}
          onClick={() => setFilter("all")}
        />
        <IconButton
          label="Show selected photos only"
          tooltip="Show selected only"
          icon={SquareCheck}
          variant="glass"
          pressed={filter === "selected"}
          onClick={() => setFilter("selected")}
        />
        <span className="dr-dock__rule" aria-hidden="true" />
        <IconButton
          label={
            submitted
              ? `Update selection, ${selectedCount} selected`
              : `Submit selection, ${selectedCount} selected`
          }
          tooltip={submitted ? "Update selection" : "Submit selection"}
          icon={submitted ? RefreshCw : Send}
          variant="solid"
          badge={selectedCount}
          badgeAlert={overLimit}
          disabled={selectedCount === 0}
          onClick={onSubmit}
        />
      </div>
    </section>
  );
}
