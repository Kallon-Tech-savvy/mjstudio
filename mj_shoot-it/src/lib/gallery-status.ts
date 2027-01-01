import type { GalleryRecord } from "@/lib/api";

export type GalleryTurn = "photographer" | "client" | "none";

export type GalleryStatus = {
  /** Plain words shown to people, never a raw API value. */
  label: string;
  /** Whose move it is next. */
  turn: GalleryTurn;
  tone: "neutral" | "success" | "warning";
};

/**
 * One status per gallery, worked out from data the list already carries.
 * Later stages (revision, editing, change requests) join here as their data
 * reaches the list.
 */
export function galleryStatus(
  gallery: Pick<GalleryRecord, "status" | "selectionStatus" | "deliveredAt">,
): GalleryStatus {
  if (gallery.deliveredAt)
    return { label: "Released", turn: "client", tone: "success" };
  if (gallery.selectionStatus === "approved")
    return { label: "Editing", turn: "photographer", tone: "warning" };
  if (gallery.selectionStatus === "sent_back")
    return { label: "Needs your revision", turn: "client", tone: "neutral" };
  if (gallery.selectionStatus === "submitted")
    return { label: "Picks received", turn: "photographer", tone: "warning" };
  if (gallery.status === "published")
    return { label: "Waiting for client", turn: "client", tone: "neutral" };
  return { label: "Preparing", turn: "photographer", tone: "neutral" };
}
