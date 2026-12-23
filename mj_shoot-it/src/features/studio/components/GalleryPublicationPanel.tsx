type Props = {
  published: boolean;
  hasPhotos: boolean;
  hasAccess: boolean;
  busy: boolean;
  waitingForPhotos: boolean;
  error: string;
  onPublish: () => void;
};

export function GalleryPublicationPanel({
  published,
  hasPhotos,
  hasAccess,
  busy,
  waitingForPhotos,
  error,
  onPublish,
}: Props) {
  const requirementHint =
    !published && (!hasPhotos || !hasAccess || waitingForPhotos)
      ? [
          !hasPhotos && "Add at least one photograph",
          !hasAccess && "Prepare an access link and PIN",
          waitingForPhotos && "Resolve uploads still being checked",
        ]
          .filter(Boolean)
          .join(" · ")
      : undefined;

  return (
    <section
      className="gallery-publication-panel"
      aria-labelledby="publication-title"
      aria-busy={busy}
    >
      <h2
        id="publication-title"
        title={
          published
            ? "Clients with an active link and PIN can review this gallery."
            : "Your draft stays private until you publish it."
        }
      >
        {published ? "Published" : "Publish gallery"}
      </h2>
      {error ? (
        <p className="error-box" role="alert">
          {error}
        </p>
      ) : null}
      {!published ? (
        <button
          className="primary-button"
          type="button"
          title={requirementHint}
          disabled={busy || !hasPhotos || !hasAccess || waitingForPhotos}
          onClick={onPublish}
        >
          {busy ? "Publishing…" : "Publish"}
        </button>
      ) : (
        <output>Live</output>
      )}
    </section>
  );
}
