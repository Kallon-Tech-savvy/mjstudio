import { useEffect, useState } from "react";
import {
  type AccessHistoryEvent,
  ApiError,
  type GalleryDownloadSummary,
  getGalleryDownloadSummary,
  listAccessHistory,
} from "@/lib/api";

const permissionLabel = (value: unknown) =>
  value === "view_download" ? "view and download" : "view only";

/** One plain sentence per recorded event. Never shows credentials. */
const shareChannelLabel = (channel: unknown) => {
  switch (channel) {
    case "whatsapp":
      return "opened a WhatsApp message with the client link";
    case "text_message":
      return "opened a text message with the client link";
    case "email_draft":
      return "opened an email draft with the client link";
    case "native_share":
      return "opened the device share sheet with the client link";
    case "qr_code":
      return "showed the client link as a QR code";
    default:
      return "copied the client link";
  }
};

export function describeAccessEvent(event: AccessHistoryEvent): string {
  const who = event.actorName ?? "The system";
  const target = event.subjectName ?? event.subjectEmail ?? "someone";
  switch (event.eventType) {
    case "client_access_issued":
      return `${who} created the client link (${permissionLabel(event.details.permission)}).`;
    case "client_access_replaced":
      return `${who} replaced the client link and PIN (${permissionLabel(event.details.permission)}). The old link stopped working.`;
    case "client_access_revoked":
      return `${who} turned off the client link.`;
    case "client_access_expired":
      return "The client link expired.";
    case "client_invitation_sent":
      return `${who} emailed the client invitation to ${event.subjectEmail ?? "the client"}.`;
    case "client_link_shared":
      return `${who} ${shareChannelLabel(event.details.channel)}.`;
    case "gallery_shared":
      return `${who} gave ${target} access as ${event.role === "collaborator" ? "an editor" : "an assistant"}.`;
    case "gallery_role_changed":
      return `${who} changed ${target} to ${event.role === "collaborator" ? "editor" : "assistant"}.`;
    case "gallery_unshared":
      return `${who} removed ${target} from this gallery.`;
    default:
      return `${who} changed access.`;
  }
}

/** One plain sentence about downloads. Counts only; never who or which device. */
export function describeDownloads(summary: GalleryDownloadSummary): string {
  if (summary.totalDownloads === 0) return "Nothing has been downloaded yet.";
  const photos = `${summary.distinctPhotos} of ${summary.photoCount} photo${summary.photoCount === 1 ? "" : "s"}`;
  const recent =
    summary.downloadsLast24Hours > 0
      ? ` ${summary.downloadsLast24Hours} download${summary.downloadsLast24Hours === 1 ? "" : "s"} in the last 24 hours.`
      : "";
  return `The client has downloaded ${photos}.${recent}`;
}

const isSummary = (value: unknown): value is GalleryDownloadSummary =>
  typeof value === "object" &&
  value !== null &&
  typeof (value as GalleryDownloadSummary).totalDownloads === "number" &&
  typeof (value as GalleryDownloadSummary).distinctPhotos === "number" &&
  typeof (value as GalleryDownloadSummary).photoCount === "number";

const when = (value: string) =>
  new Date(value).toLocaleString(undefined, {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });

/**
 * Access history for the gallery owner. The server decides who may read it;
 * for everyone else this renders nothing.
 */
export function GalleryAccessHistory({
  galleryId,
  refreshKey,
}: {
  galleryId?: string;
  refreshKey?: unknown;
}) {
  const [events, setEvents] = useState<AccessHistoryEvent[] | null>(null);
  const [error, setError] = useState("");
  const [downloads, setDownloads] = useState<GalleryDownloadSummary | null>(
    null,
  );

  // biome-ignore lint/correctness/useExhaustiveDependencies: refreshKey reloads after access changes.
  useEffect(() => {
    if (!galleryId) return;
    let active = true;
    listAccessHistory(galleryId)
      .then((items) => {
        if (active && Array.isArray(items)) setEvents(items);
      })
      .catch((caught) => {
        if (!active) return;
        if (caught instanceof ApiError && [403, 404].includes(caught.status)) {
          setEvents(null);
          return;
        }
        setError("Access history could not be loaded.");
      });
    // Optional extra: a failure here never hides the history.
    getGalleryDownloadSummary(galleryId)
      .then((summary) => {
        if (active && isSummary(summary)) setDownloads(summary);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [galleryId, refreshKey]);

  if (!galleryId || (events === null && !error)) return null;

  return (
    <section
      id="access-history"
      className="panel"
      aria-labelledby="access-history-heading"
    >
      <p className="eyebrow">History</p>
      <h2 id="access-history-heading">Who changed access</h2>
      {downloads ? (
        <p className="muted" data-testid="download-summary">
          {describeDownloads(downloads)}
          {downloads.lastDownloadedAt
            ? ` Last download ${when(downloads.lastDownloadedAt)}.`
            : ""}
        </p>
      ) : null}
      {error ? (
        <output className="muted">{error}</output>
      ) : events && events.length === 0 ? (
        <p className="muted">Nothing has been recorded for this gallery yet.</p>
      ) : (
        <ol className="plain-list">
          {events?.map((event) => (
            <li key={event.id}>
              <time dateTime={event.occurredAt}>{when(event.occurredAt)}</time>{" "}
              · {describeAccessEvent(event)}
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
