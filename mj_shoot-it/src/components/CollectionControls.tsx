import { useState } from "react";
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
      onApply: (filters: PhotoFilters) => void;
    }
  | {
      kind: "clientPhotos";
      value: ClientPhotoFilters;
      onApply: (filters: ClientPhotoFilters) => void;
    }
);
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
  function apply(clear = false) {
    if (props.busy) return;
    const q = clear ? "" : query.trim();
    const order = clear ? (gallery ? "newest" : "position") : sort;
    const state = clear ? "all" : status;
    if (clear) {
      setQuery("");
      setSort(order);
      setStatus("all");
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
      });
    else props.onApply({ q, sort: order as ClientPhotoFilters["sort"] });
  }
  return (
    <details
      className="collection-controls-panel"
      open={gallery ? true : undefined}
    >
      <summary>
        {gallery ? "Filter and sort galleries" : "Filter and sort photographs"}
        {props.value.q ||
        ("status" in props.value && props.value.status !== "all") ||
        ("visibility" in props.value && props.value.visibility !== "all") ||
        (props.value.sort &&
          props.value.sort !== (gallery ? "newest" : "position"))
          ? " · Filters applied"
          : ""}
      </summary>
      <form
        className="collection-controls"
        aria-label={gallery ? "Gallery filters" : "Photo filters"}
        aria-busy={props.busy}
        onSubmit={(event) => {
          event.preventDefault();
          apply();
        }}
      >
        <label className="field collection-search">
          <span>{gallery ? "Search galleries" : "Search photographs"}</span>
          <input
            type="search"
            value={query}
            maxLength={200}
            disabled={props.busy}
            placeholder={gallery ? "Gallery or client name" : "Filename"}
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
        {props.kind !== "clientPhotos" ? (
          <label className="field">
            <span>{gallery ? "Gallery visibility" : "Photo status"}</span>
            <select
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
        <label className="field">
          <span>{gallery ? "Sort galleries" : "Sort photographs"}</span>
          <select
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
        <div className="collection-control-actions">
          <button
            type="submit"
            className="secondary-button"
            disabled={props.busy}
          >
            {props.busy ? "Updating…" : "Apply filters"}
          </button>
          <button
            type="button"
            className="button-ghost"
            disabled={props.busy}
            onClick={() => apply(true)}
          >
            Clear filters
          </button>
        </div>
        <p className="field-help">
          Search and sorting apply to the full collection. Saved choices are
          unchanged.
        </p>
      </form>
    </details>
  );
}
