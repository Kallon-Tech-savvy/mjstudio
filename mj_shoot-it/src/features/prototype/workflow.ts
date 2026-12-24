import { gallery } from "./mock-data";
import type { PhotoRow, Replacement, ReviewStatus } from "./types";

export function selectActive(photos: PhotoRow[]): PhotoRow[] {
  return photos.filter((photo) => !photo.archived);
}

export function selectSelected(photos: PhotoRow[]): PhotoRow[] {
  return photos.filter((photo) => !photo.archived && photo.selected);
}

export function selectUnselected(photos: PhotoRow[]): PhotoRow[] {
  return photos.filter((photo) => !photo.archived && !photo.selected);
}

export function selectApproved(photos: PhotoRow[]): PhotoRow[] {
  return photos.filter(
    (photo) =>
      !photo.archived &&
      photo.selected &&
      photo.reviewStatus === "approved_for_edit",
  );
}

export function selectExcluded(photos: PhotoRow[]): PhotoRow[] {
  return photos.filter(
    (photo) =>
      !photo.archived &&
      photo.selected &&
      photo.reviewStatus !== "approved_for_edit",
  );
}

export function archiveUnselected(photos: PhotoRow[]): PhotoRow[] {
  return photos.map((photo) =>
    !photo.archived && !photo.selected ? { ...photo, archived: true } : photo,
  );
}

function selectUpToPackageLimit(photos: PhotoRow[]): PhotoRow[] {
  let picked = 0;
  return photos.map((photo) => {
    if (photo.archived) return photo;
    const selected = picked < gallery.packageMaxPhotos;
    if (selected) picked += 1;
    return photo.selected === selected ? photo : { ...photo, selected };
  });
}

export function ensureSelection(photos: PhotoRow[]): PhotoRow[] {
  return selectSelected(photos).length > 0
    ? photos
    : selectUpToPackageLimit(photos);
}

// Stage-switcher shortcut: make sure the review stage has something coherent
// to show, without overriding decisions the studio already made.
export function prepareReview(photos: PhotoRow[]): PhotoRow[] {
  return ensureSelection(photos).map((photo): PhotoRow => {
    if (photo.archived || !photo.selected) return photo;
    const reviewStatus: ReviewStatus =
      photo.reviewStatus === "pending"
        ? "approved_for_edit"
        : photo.reviewStatus;
    const needsReplacement =
      reviewStatus === "approved_for_edit" && photo.replacement === null;
    if (reviewStatus === photo.reviewStatus && !needsReplacement) return photo;
    const replacement: Replacement | null = needsReplacement
      ? { kind: "mock" }
      : photo.replacement;
    return { ...photo, reviewStatus, replacement };
  });
}
