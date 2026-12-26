export type GalleryFilters = {
  q?: string;
  visibility?: "all" | "published" | "unpublished";
  sort?: "newest" | "oldest" | "name_asc" | "name_desc";
};
export type PhotoFilters = {
  q?: string;
  status?: "all" | "active" | "processing" | "failed";
  selection?: "all" | "unselected";
  sort?: "position" | "newest" | "oldest" | "name_asc" | "name_desc";
};
export type ClientPhotoFilters = Omit<PhotoFilters, "status" | "selection">;

export function filterQuery(
  filters: GalleryFilters | PhotoFilters | ClientPhotoFilters,
) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (value && value !== "all") params.set(key, value);
  }
  const query = params.toString();
  return query ? `&${query}` : "";
}
