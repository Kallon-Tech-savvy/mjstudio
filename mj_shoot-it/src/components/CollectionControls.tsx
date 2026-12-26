import { useEffect, useState } from "react";
import type {
  ClientPhotoFilters,
  GalleryFilters,
  PhotoFilters,
} from "@/lib/collection-filters";

type Props = { busy?: boolean } & (
  | {
      kind: "galleries";
      value: GalleryFilters;
      onApply: (filters: GalleryFilters) => void;
    }
  | {
      kind: "studioPhotos";
      value: PhotoFilters;
      allowUnselected?: boolean;
      onApply: (filters: PhotoFilters) => void;
    }
  | {
      kind: "clientPhotos";
      value: ClientPhotoFilters;
      onApply: (filters: ClientPhotoFilters) => void;
    }
);

const fieldClass =
  "flex min-w-0 flex-col gap-2 text-sm font-semibold text-ma-forest";
const controlClass =
  "min-h-[44px] w-full min-w-0 rounded-[var(--radius-control)] border border-ma-border bg-ma-panel px-3 py-2 text-sm font-normal text-ma-forest outline-none transition-colors placeholder:text-ma-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ma-earth disabled:cursor-not-allowed disabled:opacity-60";

export function CollectionControls(props: Props) {
  const gallery = props.kind === "galleries";
  const [query, setQuery] = useState(props.value.q ?? "");
  const [sort, setSort] = useState<string>(
    props.value.sort ?? (gallery ? "newest" : "position"),
  );
  const [status, setStatus] = useState<string>(
    "visibility" in props.value
      ? (props.value.visibility ?? "all")
      : "status" in props.value
        ? (props.value.status ?? "all")
        : "all",
  );
  const [selection, setSelection] = useState<"all" | "unselected">(
    props.kind === "studioPhotos" ? (props.value.selection ?? "all") : "all",
  );
  const selectedCollection =
    props.kind === "studioPhotos" ? props.value.selection : undefined;
  useEffect(() => {
    setSelection(selectedCollection ?? "all");
  }, [selectedCollection]);

  function apply(clear = false) {
    if (props.busy) return;
    const q = clear ? "" : query.trim();
    const order = clear ? (gallery ? "newest" : "position") : sort;
    const state = clear ? "all" : status;
    const photoSelection = clear ? "all" : selection;
    if (clear) {
      setQuery("");
      setSort(order);
      setStatus("all");
      setSelection("all");
    }
    if (props.kind === "galleries")
      props.onApply({
        q,
        sort: order as GalleryFilters["sort"],
        visibility: state as GalleryFilters["visibility"],
      });
    else if (props.kind === "studioPhotos")
      props.onApply({
        q,
        sort: order as PhotoFilters["sort"],
        status: state as PhotoFilters["status"],
        selection: photoSelection,
      });
    else props.onApply({ q, sort: order as ClientPhotoFilters["sort"] });
  }

  const hasActiveFilters =
    Boolean(props.value.q) ||
    ("status" in props.value && props.value.status !== "all") ||
    (props.kind === "studioPhotos" && props.value.selection === "unselected") ||
    ("visibility" in props.value && props.value.visibility !== "all") ||
    Boolean(
      props.value.sort &&
        props.value.sort !== (gallery ? "newest" : "position"),
    );

  // Closed until needed: content comes before controls. Opens itself when filters
  // are active so the person can always see why the list looks the way it does.
  const [open, setOpen] = useState(hasActiveFilters);
  useEffect(() => {
    if (hasActiveFilters) setOpen(true);
  }, [hasActiveFilters]);

  return (
    <details
      className="collection-controls-panel overflow-hidden rounded-[var(--radius-panel)] border border-ma-border bg-ma-panel"
      open={open}
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 text-sm font-semibold text-ma-forest outline-none transition-colors hover:bg-ma-stone/40 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ma-earth [&::-webkit-details-marker]:hidden">
        <span>
          {gallery
            ? "Filter and sort galleries"
            : "Filter and sort photographs"}
        </span>
        {hasActiveFilters ? (
          <span className="shrink-0 rounded-full bg-ma-stone px-2.5 py-1 text-xs font-medium text-ma-forest">
            Filters applied
          </span>
        ) : (
          <span className="shrink-0 text-xs font-normal text-ma-muted">
            {props.kind === "clientPhotos" ? null : "Refine results"}
          </span>
        )}
      </summary>
      <form
        className="collection-controls grid grid-cols-1 gap-4 border-t border-ma-border px-4 py-4 sm:grid-cols-2 xl:grid-cols-4"
        aria-label={gallery ? "Gallery filters" : "Photo filters"}
        aria-busy={props.busy}
        onSubmit={(event) => {
          event.preventDefault();
          apply();
        }}
      >
        <label className={`${fieldClass} collection-search`}>
          <span>{gallery ? "Search galleries" : "Search photographs"}</span>
          <input
            className={controlClass}
            type="search"
            value={query}
            maxLength={200}
            disabled={props.busy}
            placeholder={gallery ? "Gallery or client name" : "Filename"}
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
        {props.kind !== "clientPhotos" ? (
          <label className={fieldClass}>
            <span>{gallery ? "Gallery visibility" : "Photo status"}</span>
            <select
              className={controlClass}
              value={status}
              disabled={props.busy}
              onChange={(event) => setStatus(event.target.value)}
            >
              <option value="all">
                {gallery ? "All visibility" : "All statuses"}
              </option>
              {gallery ? (
                <>
                  <option value="published">Published</option>
                  <option value="unpublished">Unpublished</option>
                </>
              ) : (
                <>
                  <option value="active">Ready</option>
                  <option value="processing">Processing</option>
                  <option value="failed">Failed</option>
                </>
              )}
            </select>
          </label>
        ) : null}
        {props.kind === "studioPhotos" && props.allowUnselected ? (
          <label className={fieldClass}>
            <span>Photo group</span>
            <select
              className={controlClass}
              value={selection}
              disabled={props.busy}
              onChange={(event) =>
                setSelection(event.target.value as "all" | "unselected")
              }
            >
              <option value="all">All photographs</option>
              <option value="unselected">Unselected photos</option>
            </select>
          </label>
        ) : null}
        <label className={fieldClass}>
          <span>{gallery ? "Sort galleries" : "Sort photographs"}</span>
          <select
            className={controlClass}
            value={sort}
            disabled={props.busy}
            onChange={(event) => setSort(event.target.value)}
          >
            {!gallery ? <option value="position">Gallery order</option> : null}
            <option value="newest">
              {gallery ? "Newest first" : "Newest uploads first"}
            </option>
            <option value="oldest">
              {gallery ? "Oldest first" : "Oldest uploads first"}
            </option>
            <option value="name_asc">
              {gallery ? "Name A–Z" : "Filename A–Z"}
            </option>
            <option value="name_desc">
              {gallery ? "Name Z–A" : "Filename Z–A"}
            </option>
          </select>
        </label>
        <div className="collection-control-actions flex flex-wrap items-end gap-2 sm:col-span-2 xl:col-span-1">
          <button
            type="submit"
            className="secondary-button inline-flex min-h-11 flex-1 items-center justify-center rounded-[var(--radius-control)] border border-ma-border px-4 py-2 text-sm font-semibold text-ma-forest transition-colors hover:bg-ma-stone/50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ma-earth disabled:cursor-not-allowed disabled:opacity-60"
            disabled={props.busy}
          >
            {props.busy ? "Updating…" : "Apply filters"}
          </button>
          <button
            type="button"
            className="button-ghost inline-flex min-h-11 items-center justify-center rounded-[var(--radius-control)] px-3 py-2 text-sm font-medium text-ma-muted transition-colors hover:bg-ma-stone/50 hover:text-ma-forest focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ma-earth disabled:cursor-not-allowed disabled:opacity-60"
            aria-label="Clear filters"
            disabled={props.busy}
            onClick={() => apply(true)}
          >
            Clear
          </button>
        </div>
        <p className="field-help m-0 text-xs font-normal leading-relaxed text-ma-muted sm:col-span-2 xl:col-span-4">
          Search and sorting apply to the full collection. Saved choices are
          unchanged.
        </p>
      </form>
    </details>
  );
}
