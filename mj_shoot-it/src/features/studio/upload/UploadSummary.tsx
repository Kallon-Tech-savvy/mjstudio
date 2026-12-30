import { Trash2 } from "lucide-react";
import { IconLabel } from "@/design-system/Icon";
export type UploadCounts = {
  total: number;
  uploaded: number;
  waiting: number;
  problems: number;
  skipped: number;
};

export function summaryLine({
  total,
  uploaded,
  waiting,
  problems,
}: UploadCounts) {
  const parts = [`${uploaded} of ${total} uploaded`];
  if (waiting) parts.push(`${waiting} waiting`);
  if (problems) parts.push(`${problems} need attention`);
  return parts.join(", ");
}

export function UploadSummary({
  counts,
  running,
  stalled,
  heldInMemory,
  disabled,
  onContinue,
  onRemove,
}: {
  counts: UploadCounts;
  running: boolean;
  stalled: boolean;
  heldInMemory: boolean;
  disabled: boolean;
  onContinue: () => void;
  onRemove: () => void;
}) {
  if (!counts.total) return null;
  const idleWithWaiting = !running && counts.waiting > 0;
  return (
    <div className="upload-summary">
      <output className="upload-summary-line" aria-live="polite">
        {summaryLine(counts)}
      </output>
      {running ? (
        <progress
          value={counts.uploaded}
          max={counts.total}
          aria-label="Photos uploaded"
        />
      ) : null}
      {counts.skipped ? (
        <small>{counts.skipped} already in this gallery, skipped.</small>
      ) : null}
      {stalled ? (
        <small>Connection lost. Nothing was lost; press Continue.</small>
      ) : null}
      {idleWithWaiting && !heldInMemory ? (
        <small>Choose the same photos again. Finished ones are skipped.</small>
      ) : null}
      {idleWithWaiting ? (
        <div className="upload-summary-actions">
          <button
            className="primary-button"
            type="button"
            disabled={disabled}
            onClick={onContinue}
          >
            Continue
          </button>
          <button
            className="secondary-button"
            type="button"
            disabled={disabled}
            onClick={onRemove}
          >
            <IconLabel icon={Trash2} label="Remove" />
          </button>
        </div>
      ) : null}
    </div>
  );
}
