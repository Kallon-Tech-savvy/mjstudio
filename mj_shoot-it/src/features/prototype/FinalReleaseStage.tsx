import {
  ChevronRight,
  Download,
  LockKeyhole,
  PackageCheck,
} from "lucide-react";
import { type CSSProperties, useState } from "react";
import { cx } from "./cx";
import { IconButton } from "./IconButton";
import { gallery } from "./mock-data";
import { PhotoImage } from "./PhotoImage";
import type { PhotoRow } from "./types";
import { selectApproved, selectExcluded } from "./workflow";

interface FinalReleaseStageProps {
  photos: PhotoRow[];
  isFinalReleased: boolean;
  allowDownloads: boolean;
  onDownload: (photo: PhotoRow) => void;
  onDownloadAll: () => void;
}

export function FinalReleaseStage({
  photos,
  isFinalReleased,
  allowDownloads,
  onDownload,
  onDownloadAll,
}: FinalReleaseStageProps) {
  const [excludedOpen, setExcludedOpen] = useState(false);
  const included = selectApproved(photos);
  const excluded = selectExcluded(photos);
  const canDownload = isFinalReleased && allowDownloads;
  const includedLabel = included.length === 1 ? "photograph" : "photographs";

  return (
    <section className="dr-stage" aria-labelledby="dr-final-title">
      <header className="dr-head">
        <div className="dr-head__copy">
          <p className="dr-eyebrow">Stage · final_released</p>
          <h1 id="dr-final-title" className="dr-title">
            Your final gallery.
          </h1>
          <p className="dr-sub">
            {gallery.client} — {gallery.session}. {included.length}{" "}
            {includedLabel} included in {gallery.packageName}.
          </p>
        </div>
        <div className="dr-head__aside">
          <span className={cx("dr-pill", canDownload && "dr-pill--emerald")}>
            {canDownload ? (
              <Download aria-hidden="true" />
            ) : (
              <LockKeyhole aria-hidden="true" />
            )}
            {canDownload ? "Downloads enabled" : "Downloads locked"}
          </span>
          {canDownload ? (
            <IconButton
              label={`Download all ${included.length} included photos`}
              tooltip="Download all included photos"
              icon={Download}
              variant="solid"
              tone="emerald"
              badge={included.length}
              disabled={included.length === 0}
              onClick={onDownloadAll}
            />
          ) : null}
        </div>
      </header>

      {included.length > 0 ? (
        <ul className="dr-grid dr-grid--final" aria-label="Final photographs">
          {included.map((photo, index) => (
            <li
              key={photo.id}
              className="dr-rise"
              style={{ "--i": index } as CSSProperties}
            >
              <figure className="dr-deliver">
                <div className="dr-deliver__media">
                  <PhotoImage photo={photo} clean alt="" />
                  {canDownload ? (
                    <IconButton
                      label={`Download ${photo.frame}, ${photo.title}`}
                      tooltip="Download photo"
                      icon={Download}
                      variant="glass"
                      className="dr-deliver__download"
                      onClick={() => onDownload(photo)}
                    />
                  ) : null}
                </div>
                <figcaption className="dr-deliver__caption">
                  <span className="dr-deliver__frame">{photo.frame}</span>
                  <span className="dr-deliver__title">{photo.title}</span>
                </figcaption>
              </figure>
            </li>
          ))}
        </ul>
      ) : (
        <div className="dr-empty">
          <PackageCheck aria-hidden="true" />
          <p>
            <strong>No approved photographs yet.</strong>
            Released photos will appear here once the studio approves at least
            one edit.
          </p>
        </div>
      )}

      {included.length > 0 && !canDownload ? (
        <p className="dr-banner dr-banner--calm">
          <LockKeyhole aria-hidden="true" />
          <span>
            Downloads are locked by the studio. Contact MJ Studio when
            you&apos;re ready for your files.
          </span>
        </p>
      ) : null}

      {excluded.length > 0 ? (
        <section className="dr-excluded" aria-labelledby="dr-excluded-title">
          <div className="dr-excluded__head">
            <IconButton
              label={
                excludedOpen
                  ? "Hide not included photos"
                  : "Show not included photos"
              }
              tooltip={excludedOpen ? "Hide not included" : "Show not included"}
              icon={ChevronRight}
              variant="surface"
              className={cx("dr-excluded__toggle", excludedOpen && "is-open")}
              aria-expanded={excludedOpen}
              aria-controls="dr-excluded-list"
              onClick={() => setExcludedOpen((current) => !current)}
            />
            <h2 id="dr-excluded-title" className="dr-excluded__title">
              Not included <span>· {excluded.length}</span>
            </h2>
            <p className="dr-excluded__sub">Unapproved by the studio</p>
          </div>

          {excludedOpen ? (
            <ul id="dr-excluded-list" className="dr-excluded__list">
              {excluded.map((photo) => (
                <li key={photo.id} className="dr-excluded__item">
                  <span className="dr-excluded__media">
                    <PhotoImage photo={photo} alt="" clean={false} />
                  </span>
                  <div className="dr-excluded__copy">
                    <p className="dr-excluded__name">
                      <span>{photo.frame}</span> {photo.title}
                    </p>
                    <p className="dr-excluded__note">
                      {photo.statusNote.trim() || "Not approved for editing."}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          ) : null}
        </section>
      ) : null}

      <footer className="dr-foot">
        <span>
          {gallery.studio} · {gallery.date}
        </span>
        <span>Released to {gallery.client}</span>
      </footer>
    </section>
  );
}
