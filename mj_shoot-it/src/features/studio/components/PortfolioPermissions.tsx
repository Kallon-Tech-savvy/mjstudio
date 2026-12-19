import { useCallback, useEffect, useState } from "react";
import {
  listStudioPortfolioConsent,
  type PortfolioConsentItem,
  withdrawStudioPortfolioConsent,
} from "../../../lib/api";

/**
 * Photographs this gallery's client has approved for portfolio use. This is a
 * private record of permission: nothing is published. The studio can withdraw
 * a permission (for example when the client asks) but never grant one.
 */
export function PortfolioPermissions({ galleryId }: { galleryId: string }) {
  const [items, setItems] = useState<PortfolioConsentItem[] | null>(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(() => {
    listStudioPortfolioConsent(galleryId)
      .then((rows) => setItems(Array.isArray(rows) ? rows : null))
      .catch(() => setItems(null)); // not the owner, or unavailable: no section
  }, [galleryId]);
  useEffect(load, [load]);

  if (!items) return null;

  const withdraw = async (photoId: string) => {
    setBusy(photoId);
    setError("");
    try {
      await withdrawStudioPortfolioConsent(galleryId, photoId);
      load();
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "Could not withdraw.",
      );
    } finally {
      setBusy("");
    }
  };

  return (
    <section
      className="panel portfolio-panel"
      aria-labelledby="portfolio-permissions-title"
    >
      <h2 id="portfolio-permissions-title">Portfolio permissions</h2>
      <p className="muted">
        Photographs your client has said you may show in your portfolio. This is
        permission only; nothing is published. Only the client can grant it.
      </p>
      {error ? (
        <p className="error-box" role="alert">
          {error}
        </p>
      ) : null}
      {items.length === 0 ? (
        <p className="muted">No photographs approved yet.</p>
      ) : (
        <ul className="plain-list">
          {items.map((item) => (
            <li key={item.photoId}>
              {item.filename ?? "Photograph"} · approved{" "}
              {new Date(item.decidedAt).toLocaleDateString()}{" "}
              <button
                type="button"
                className="secondary-button"
                disabled={busy === item.photoId}
                onClick={() => void withdraw(item.photoId)}
                aria-label={`Withdraw portfolio permission for ${item.filename ?? "photograph"}`}
              >
                {busy === item.photoId ? "Withdrawing…" : "Withdraw"}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
