import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  type AccessHistoryEvent,
  ApiError,
  type GalleryAccessSummary as GalleryAccessRecord,
  type GalleryDownloadEvent,
  type GalleryDownloadSummary,
  getGalleryAccess,
  getGalleryDownloadSummary,
  listAccessHistory,
  listGalleryDownloadHistory,
} from "@/lib/api";

const permissionLabel = (value: unknown) =>
  value === "view_download" ? "view and download" : "view only";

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
    case "client_access_replaced": {
      const previous = event.details.oldPermission;
      const next = event.details.newPermission ?? event.details.permission;
      const change =
        previous === "view" || previous === "view_download"
          ? `from ${permissionLabel(previous)} to ${permissionLabel(next)}`
          : `with ${permissionLabel(next)}`;
      return `${who} replaced the client link and PIN, changing permission ${change}. The old link stopped working.`;
    }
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

/** Download reporting is aggregate-only: never identifies a client or device. */
export function describeDownloads(summary: GalleryDownloadSummary): string {
  if (summary.totalDownloads === 0) {
    return "Nothing has been downloaded yet.";
  }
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
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

/** Compact overview only; the complete audit trail lives on its own page. */
export function GalleryAccessSummary({
  galleryId,
  refreshKey,
}: {
  galleryId?: string;
  refreshKey?: unknown;
}) {
  const [access, setAccess] = useState<GalleryAccessRecord[] | null>(null);
  const [downloads, setDownloads] = useState<GalleryDownloadSummary | null>(
    null,
  );
  const [latestActivity, setLatestActivity] =
    useState<AccessHistoryEvent | null>(null);

  useEffect(() => {
    if (!galleryId) return;
    if (refreshKey !== undefined) {
      setAccess(null);
      setDownloads(null);
    }
    let active = true;
    getGalleryAccess(galleryId)
      .then((items) => active && setAccess(items))
      .catch(() => active && setAccess(null));
    getGalleryDownloadSummary(galleryId)
      .then((summary) => active && isSummary(summary) && setDownloads(summary))
      .catch(() => active && setDownloads(null));
    listAccessHistory(galleryId)
      .then((events) => active && setLatestActivity(events[0] ?? null))
      .catch(() => active && setLatestActivity(null));
    return () => {
      active = false;
    };
  }, [galleryId, refreshKey]);

  if (!galleryId) return null;
  const now = Date.now();
  const activeLinks =
    access?.filter(
      (item) =>
        !item.revokedAt &&
        (!item.expiresAt || new Date(item.expiresAt).getTime() > now),
    ) ?? [];
  const permissions =
    activeLinks.length === 0
      ? "No active client links"
      : `${activeLinks.filter((item) => item.permission === "view_download").length} view + download · ${activeLinks.filter((item) => item.permission === "view").length} view only`;

  return (
    <section
      className="panel gallery-access-summary"
      aria-labelledby="gallery-access-summary-heading"
    >
      <div className="panel-header compact-header">
        <div>
          <h2 id="gallery-access-summary-heading">Access overview</h2>
          <p className="muted">
            {access === null
              ? "Access details unavailable"
              : `${activeLinks.length} active client ${activeLinks.length === 1 ? "link" : "links"} · ${permissions}`}
          </p>
        </div>
        <Link
          className="tiny-link"
          to={`/photographer/galleries/${encodeURIComponent(galleryId)}/access-history`}
        >
          View access history
        </Link>
      </div>
      {latestActivity ? (
        <p className="muted" data-testid="latest-access-activity">
          Last activity: {describeAccessEvent(latestActivity)}{" "}
          {when(latestActivity.occurredAt)}
        </p>
      ) : null}
      {downloads ? (
        <p className="muted" data-testid="download-summary">
          {describeDownloads(downloads)}
          {downloads.lastDownloadedAt
            ? ` Last download ${when(downloads.lastDownloadedAt)}.`
            : ""}
        </p>
      ) : null}
    </section>
  );
}

/** Full access audit page section. Server authorization remains authoritative. */
export function GalleryAccessHistory({ galleryId }: { galleryId?: string }) {
  const [events, setEvents] = useState<AccessHistoryEvent[] | null>(null);
  const [error, setError] = useState("");
  const [downloads, setDownloads] = useState<GalleryDownloadSummary | null>(
    null,
  );
  const [downloadEvents, setDownloadEvents] = useState<
    GalleryDownloadEvent[] | null
  >(null);
  const [downloadHistoryUnavailable, setDownloadHistoryUnavailable] =
    useState(false);

  useEffect(() => {
    if (!galleryId) return;
    let active = true;
    setEvents(null);
    setError("");
    setDownloads(null);
    setDownloadEvents(null);
    setDownloadHistoryUnavailable(false);
    listAccessHistory(galleryId)
      .then((items) => {
        if (active && Array.isArray(items)) setEvents(items);
      })
      .catch((caught) => {
        if (!active) return;
        if (caught instanceof ApiError && [403, 404].includes(caught.status)) {
          setEvents([]);
          setError(
            "You do not have permission to view this gallery's access history.",
          );
          return;
        }
        setError("Access history could not be loaded.");
      });
    getGalleryDownloadSummary(galleryId)
      .then((summary) => {
        if (active && isSummary(summary)) setDownloads(summary);
      })
      .catch(() => undefined);
    listGalleryDownloadHistory(galleryId)
      .then(
        (items) => active && Array.isArray(items) && setDownloadEvents(items),
      )
      .catch(() => active && setDownloadHistoryUnavailable(true));
    return () => {
      active = false;
    };
  }, [galleryId]);

  if (!galleryId) return null;
  return (
    <section
      id="access-history"
      className="panel"
      aria-labelledby="access-history-heading"
    >
      <h2 id="access-history-heading">Access activity</h2>
      {downloads && downloads.totalDownloads > 0 ? (
        <p className="muted" data-testid="download-summary">
          {describeDownloads(downloads)}
          {downloads.lastDownloadedAt
            ? ` Last download ${when(downloads.lastDownloadedAt)}.`
            : ""}
        </p>
      ) : null}
      <section
        className="gallery-download-history"
        aria-labelledby="gallery-download-history-heading"
      >
        <h3 id="gallery-download-history-heading">Download history</h3>
        <p className="muted">
          Recent download records show the photograph and time. Client identity
          and device details are not collected here.
        </p>
        {downloadHistoryUnavailable ? (
          <p className="muted">Download history could not be loaded.</p>
        ) : downloadEvents === null ? (
          <p className="muted">Loading download history…</p>
        ) : downloadEvents.length === 0 ? (
          <p className="muted">Nothing has been downloaded yet.</p>
        ) : (
          <ol className="plain-list">
            {downloadEvents.map((item) => (
              <li key={item.id}>
                <strong>{item.filename}</strong> · {when(item.downloadedAt)}
              </li>
            ))}
          </ol>
        )}
      </section>
      <section
        role="region"
        aria-label="Who changed access"
        aria-labelledby="who-changed-access-heading"
      >
        <h3 id="who-changed-access-heading">Who changed access</h3>
        {error ? (
          <output className="muted">{error}</output>
        ) : events === null ? (
          <p className="muted">Loading access history…</p>
        ) : events.length === 0 ? (
          <p className="muted">
            No access changes have been recorded for this gallery yet.
          </p>
        ) : (
          <ol className="plain-list">
            {events.map((event) => (
              <li key={event.id}>
                <time dateTime={event.occurredAt}>
                  {when(event.occurredAt)}
                </time>{" "}
                · {describeAccessEvent(event)}
              </li>
            ))}
          </ol>
        )}
      </section>
    </section>
  );
}
