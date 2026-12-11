import { useEffect, useState } from "react";
import {
  listClientPortfolioConsent,
  setClientPortfolioConsent,
} from "../../lib/api";

/**
 * The client's own, per-photograph permission for the studio to show this
 * photo in its portfolio. Off by default. It records permission only: nothing
 * is published from here, and it can be turned off at any time.
 */
export function PortfolioConsentControl({
  galleryId,
  photoId,
}: {
  galleryId: string;
  photoId: string;
}) {
  const [approved, setApproved] = useState<Set<string> | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    listClientPortfolioConsent(galleryId)
      .then((items) => {
        if (active && Array.isArray(items))
          setApproved(new Set(items.map((item) => item.photoId)));
      })
      .catch(() => undefined); // without a reliable answer, offer no control
    return () => {
      active = false;
    };
  }, [galleryId]);

  if (!approved) return null;
  const checked = approved.has(photoId);

  const change = async (next: boolean) => {
    if (saving) return;
    setSaving(true);
    setError("");
    try {
      await setClientPortfolioConsent(galleryId, photoId, next);
      setApproved((current) => {
        const copy = new Set(current);
        if (next) copy.add(photoId);
        else copy.delete(photoId);
        return copy;
      });
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : "Your choice could not be saved.",
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="portfolio-consent">
      <label className="portfolio-consent-label">
        <input
          type="checkbox"
          checked={checked}
          disabled={saving}
          onChange={(event) => void change(event.target.checked)}
        />
        <span>The studio may show this photograph in its portfolio</span>
      </label>
      <p className="field-help">
        Off unless you turn it on. This only gives permission; nothing is
        published from here. You can turn it off at any time.
      </p>
      {error ? (
        <p className="error-box" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
