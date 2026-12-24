import type { PhotoRow } from "./types";

function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");
}

export function photoFileName(photo: PhotoRow): string {
  if (photo.replacement?.kind === "upload") {
    return `mjstudio-${photo.frame.toLowerCase()}-${photo.replacement.fileName}`;
  }
  return `mjstudio-${photo.frame.toLowerCase()}-${slugify(photo.title)}.jpg`;
}

export function sourceForDownload(photo: PhotoRow): string {
  return photo.replacement?.kind === "upload"
    ? photo.replacement.url
    : photo.src;
}

export function downloadPhotos(photos: PhotoRow[]): void {
  photos.forEach((photo, index) => {
    window.setTimeout(() => {
      const link = document.createElement("a");
      link.href = sourceForDownload(photo);
      link.download = photoFileName(photo);
      link.rel = "noopener";
      document.body.append(link);
      link.click();
      link.remove();
    }, index * 300);
  });
}
