import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { LoadingScreen } from "@/components/LoadingScreen";
import { StudioShell } from "@/components/StudioShell";
import { GalleryAccessHistory } from "@/features/studio/components/GalleryAccessHistory";
import {
  type GalleryRecord,
  type PhotographerUser,
  getGallery,
  getPhotographerMe,
} from "@/lib/api";

export default function GalleryAccessHistoryPage() {
  const { galleryId } = useParams();
  const navigate = useNavigate();
  const [user, setUser] = useState<PhotographerUser | null>(null);
  const [gallery, setGallery] = useState<GalleryRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!galleryId) {
      setError("Gallery not found.");
      setLoading(false);
      return;
    }
    let active = true;
    void (async () => {
      try {
        const session = await getPhotographerMe();
        if (!session.authenticated || !session.user) {
          navigate("/photographer/login", { replace: true });
          return;
        }
        if (session.selectionRequired || !session.user.studioId) {
          navigate("/photographer/select-studio", { replace: true });
          return;
        }
        const detail = await getGallery(galleryId);
        if (!active) return;
        setUser(session.user);
        setGallery(detail);
      } catch (caught) {
        if (active) {
          setError(
            caught instanceof Error
              ? caught.message
              : "Unable to load this gallery.",
          );
        }
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [galleryId, navigate]);

  if (loading) return <LoadingScreen />;
  if (!galleryId || !gallery) {
    return (
      <StudioShell user={user}>
        <main className="page-shell">
          <section className="panel" role="alert">
            <h1>Access history unavailable</h1>
            <p>{error || "This gallery could not be found."}</p>
            <Link
              className="secondary-button"
              to="/photographer/galleries"
            >
              Back to galleries
            </Link>
          </section>
        </main>
      </StudioShell>
    );
  }

  return (
    <StudioShell user={user}>
      <main className="page-shell studio-gallery-access-history">
        <header className="panel gallery-access-history-header">
          <Link
            className="tiny-link"
            to={`/photographer/galleries/${encodeURIComponent(galleryId)}`}
          >
            ← Back to gallery
          </Link>
          <p className="eyebrow">Gallery activity</p>
          <h1>{gallery.name}</h1>
          <p className="muted">
            A record of access changes, invitations, sharing activity and
            aggregate downloads.
          </p>
        </header>
        <GalleryAccessHistory galleryId={galleryId} />
      </main>
    </StudioShell>
  );
}
