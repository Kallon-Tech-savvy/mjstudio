import { useCallback, useEffect, useState } from "react";
import { ImageOff, ShieldCheck } from "lucide-react";
import { Icon } from "@/design-system/Icon";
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
      className="panel portfolio-panel post-share-card"
      aria-labelledby="portfolio-permissions-title"
    >
      <div className="post-share-card-header">
        <div>
          <p className="eyebrow">Client permission</p>
          <h2 id="portfolio-permissions-title">Portfolio permissions</h2>
          <p className="muted">
            Approved photographs the client has allowed you to use in your
            portfolio.
          </p>
        </div>
        <span className="post-share-count">
          {items.length} approved
        </span>
      </div>
      {error ? (
        <p className="error-box" role="alert">
          {error}
        </p>
      ) : null}
      {items.length === 0 ? (
        <div className="post-share-empty">
          <Icon icon={ImageOff} size="lg" />
          <div>
            <strong>No portfolio approvals yet</strong>
            <p className="muted">
              The client can approve photographs from their gallery.
            </p>
          </div>
        </div>
      ) : (
        <ul className="plain-list post-share-list">
          {items.map((item) => (
            <li key={item.photoId}>
              <div>
                <strong>{item.filename ?? "Photograph"}</strong>
                <small className="muted">
                  <Icon icon={ShieldCheck} size="xs" />
                  Approved {new Date(item.decidedAt).toLocaleDateString()}
                </small>
              </div>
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
