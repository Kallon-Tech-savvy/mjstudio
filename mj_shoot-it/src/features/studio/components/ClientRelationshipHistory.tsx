import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  type ClientHistory,
  getClientHistory,
  inquirySourceLabels,
} from "@/lib/api";

const day = (value: string | null) =>
  value ? new Date(value).toLocaleDateString() : null;

function stageOf(engagement: ClientHistory["engagements"][number]) {
  if (engagement.archivedAt) return "Archived";
  if (engagement.deliveredAt) return "Delivered";
  if (engagement.selectionSubmittedAt) return "Selection received";
  if (engagement.publishedAt) return "Shared with client";
  return "In preparation";
}

/**
 * The studio's history with one client, built from existing records. It is
 * read-only and grants no access: you only see galleries you can already open.
 */
export function ClientRelationshipHistory({
  clientId,
  canBook = false,
}: {
  clientId: string;
  /** Owner/admin only: offers a new gallery for this client. */
  canBook?: boolean;
}) {
  const [history, setHistory] = useState<ClientHistory | null>(null);

  useEffect(() => {
    let active = true;
    setHistory(null);
    getClientHistory(clientId)
      .then((result) => {
        if (active && result && Array.isArray(result.engagements))
          setHistory(result);
      })
      .catch(() => undefined); // no reliable history: show nothing
    return () => {
      active = false;
    };
  }, [clientId]);

  if (!history) return null;
  const { summary, engagements } = history;

  return (
    <section className="mt-8 space-y-3" aria-labelledby="client-history-title">
      <h3 id="client-history-title" className="text-lg font-semibold">
        Relationship history
      </h3>
      <p className="text-sm text-ma-muted">
        {summary.galleryCount === 0
          ? "No galleries you can open yet."
          : `${summary.galleryCount} ${summary.galleryCount === 1 ? "gallery" : "galleries"}, ${summary.deliveredCount} delivered${summary.isRepeatClient ? " · returning client" : ""}${day(summary.firstGalleryAt) ? ` · first gallery ${day(summary.firstGalleryAt)}` : ""}`}
      </p>
      {summary.inquirySource ? (
        <p className="text-sm text-ma-muted">
          Found you through: {inquirySourceLabels[summary.inquirySource]}
        </p>
      ) : null}
      {canBook ? (
        <p>
          <Link
            className="secondary-button"
            to={`/photographer/galleries?client=${encodeURIComponent(clientId)}`}
          >
            {summary.isRepeatClient ? "Book another shoot" : "Start a gallery"}
          </Link>
        </p>
      ) : null}
      <p className="text-xs text-ma-muted">
        Only galleries you already have access to are counted.
      </p>
      {engagements.length > 0 ? (
        <ol className="space-y-2">
          {engagements.map((engagement) => (
            <li key={engagement.id} className="text-sm">
              <strong>{engagement.name}</strong> · {stageOf(engagement)} ·
              created {day(engagement.createdAt)}
              {engagement.deliveredAt
                ? ` · delivered ${day(engagement.deliveredAt)}`
                : ""}
            </li>
          ))}
        </ol>
      ) : null}
    </section>
  );
}
