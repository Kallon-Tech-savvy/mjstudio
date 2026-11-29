import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { CollectionControls } from "@/components/CollectionControls";
import {
  ApiError,
  type ClientRecord,
  type GalleryRecord,
  getPhotographerMe,
  listGalleries,
} from "@/lib/api";
import type { GalleryFilters } from "@/lib/collection-filters";
import { loadStudioClients } from "@/lib/load-studio-clients";
import { NewGalleryForm } from "../components/NewGalleryForm";

export default function PhotographerGalleriesPage() {
  const navigate = useNavigate();
  const [galleries, setGalleries] = useState<GalleryRecord[]>([]);
  const [clients, setClients] = useState<ClientRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [collectionEmpty, setCollectionEmpty] = useState(false);
  const requestVersion = useRef(0);
  const retryPage = useRef(1);
  const [creating, setCreating] = useState(false);

  const startGallery = () => {
    setCreating(true);
    requestAnimationFrame(() => {
      const input = document.getElementById("new-gallery-name");
      input?.scrollIntoView({ block: "center" });
      input?.focus({ preventScroll: true });
    });
  };
  const [filters, setFilters] = useState<GalleryFilters>({});
  const [appliedFilters, setAppliedFilters] = useState<GalleryFilters>({});
  const hasFilters = Boolean(
    appliedFilters.q ||
      (appliedFilters.visibility && appliedFilters.visibility !== "all"),
  );

  const load = useCallback(
    async (targetPage = 1) => {
      const version = ++requestVersion.current;
      retryPage.current = targetPage;
      setLoading(true);
      setError("");
      try {
        const me = await getPhotographerMe();
        if (version !== requestVersion.current) return;
        if (!me?.user) {
          navigate("/photographer/login", { replace: true });
          return;
        }
        const [response, clientResponse] = await Promise.all([
          listGalleries(targetPage, 20, filters),
          loadStudioClients(),
        ]);
        if (version !== requestVersion.current) return;
        const lastPage = Math.max(1, Math.ceil(response.total / 20));
        if (targetPage > lastPage) {
          void load(lastPage);
          return;
        }
        setGalleries(response.items ?? []);
        setAppliedFilters(filters);
        setTotal(response.total);
        if (!filters.q && (!filters.visibility || filters.visibility === "all"))
          setCollectionEmpty(response.total === 0);
        setPage(targetPage);
        setLoaded(true);
        setClients(clientResponse);
      } catch (caught) {
        if (version !== requestVersion.current) return;
        if (caught instanceof ApiError && caught.status === 401) {
          navigate("/photographer/login", { replace: true });
          return;
        }
        setError(
          caught instanceof Error
            ? caught.message
            : "Unable to load galleries.",
        );
      } finally {
        if (version === requestVersion.current) setLoading(false);
      }
    },
    [navigate, filters],
  );

  useEffect(() => {
    void load();
    return () => {
      requestVersion.current += 1;
    };
  }, [load]);

  const showCreator = creating || (loaded && collectionEmpty && !hasFilters);

  return (
    <main className="page-shell studio-library">
      <nav className="studio-masthead" aria-label="Studio navigation">
        <Link to="/photographer/dashboard" className="studio-wordmark">
          mj<span>studio / workspace</span>
        </Link>
        <Link to="/photographer/dashboard" className="tiny-link">
          ← Dashboard
        </Link>
      </nav>
      <header className="library-heading">
        <div>
          <p className="eyebrow">The studio / Galleries</p>
          <h1>
            {showCreator
              ? "Make space for the story."
              : "Your work. Their memories."}
          </h1>
          <p className="muted">
            {showCreator
              ? "A few details, then you’re ready to add photographs."
              : "Prepare a gallery, gather their favourites, deliver something personal."}
          </p>
        </div>
        {!loading && !error && !showCreator ? (
          <button
            type="button"
            className="primary-button"
            aria-expanded={false}
            onClick={startGallery}
          >
            + New gallery
          </button>
        ) : creating && galleries.length > 0 ? (
          <button
            type="button"
            className="button-ghost"
            onClick={() => setCreating(false)}
          >
            Back to collection
          </button>
        ) : null}
      </header>

      {loading && !loaded ? (
        <output className="panel library-message">
          Getting your studio ready…
        </output>
      ) : null}
      {error ? (
        <div className="error-box" role="alert">
          {error}
          <button
            className="secondary-button"
            type="button"
            onClick={() => void load(retryPage.current)}
          >
            Try again
          </button>
        </div>
      ) : null}
      {loaded ? (
        <>
          <section
            id="gallery-creator"
            className="gallery-creator"
            aria-label="Create a gallery"
            hidden={!showCreator}
          >
            <NewGalleryForm
              clients={clients}
              onCreated={(gallery) =>
                navigate(
                  `/photographer/galleries/${encodeURIComponent(gallery.galleryId)}?created=1#photo-upload`,
                )
              }
            />
          </section>
          <section
            className="gallery-library"
            hidden={showCreator}
            aria-labelledby="gallery-library-title"
          >
            <header className="library-toolbar">
              <div>
                <p className="eyebrow">The collection</p>
                <h2 id="gallery-library-title">
                  Galleries <span className="library-count">{total}</span>
                </h2>
              </div>
            </header>
            <CollectionControls
              kind="galleries"
              value={appliedFilters}
              busy={loading}
              onApply={setFilters}
            />
            {galleries.length === 0 && hasFilters ? (
              <output className="library-message" aria-live="polite">
                No galleries match these filters. Clear filters to see all
                galleries.
              </output>
            ) : galleries.length === 0 ? (
              <div className="library-empty">
                <span aria-hidden="true">01 /</span>
                <div>
                  <h3>Your first story starts above.</h3>
                  <p className="muted">
                    Create a private gallery, add your photographs, then prepare
                    client access.
                  </p>
                </div>
              </div>
            ) : (
              <ul className="gallery-card-grid">
                {galleries.map((gallery, index) => (
                  <li key={gallery.galleryId}>
                    <Link
                      className="gallery-library-card"
                      to={`/photographer/galleries/${gallery.galleryId}`}
                    >
                      <div className="gallery-card-top">
                        <span className="gallery-index">
                          {String(index + 1).padStart(2, "0")}
                        </span>
                        <span className="tag">
                          {gallery.selectionStatus === "submitted"
                            ? "Selection received"
                            : (gallery.status ?? "draft")}
                        </span>
                      </div>
                      <h3>{gallery.name}</h3>
                      <p>{gallery.clientName ?? "Client gallery"}</p>
                      <div className="gallery-card-bottom">
                        <span>
                          {gallery.selectionStatus === "submitted"
                            ? `${gallery.selectedCount ?? 0} selected · Review selections`
                            : "Open workspace"}
                        </span>
                        <span aria-hidden="true">↗</span>
                      </div>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
            <nav
              className="photo-library-pagination"
              aria-label="Gallery pages"
            >
              <button
                type="button"
                className="button-ghost"
                disabled={loading || Boolean(error) || page <= 1}
                onClick={() => void load(page - 1)}
              >
                Previous page
              </button>
              <output aria-live="polite">
                {loading
                  ? "Loading galleries…"
                  : `Page ${page} of ${Math.max(1, Math.ceil(total / 20))} · ${total} galleries`}
              </output>
              <button
                type="button"
                className="button-ghost"
                disabled={loading || Boolean(error) || page * 20 >= total}
                onClick={() => void load(page + 1)}
              >
                Next page
              </button>
              <button
                type="button"
                className="button-ghost"
                disabled={loading}
                onClick={() => void load(page)}
              >
                Refresh
              </button>
            </nav>
          </section>
        </>
      ) : null}
    </main>
  );
}
