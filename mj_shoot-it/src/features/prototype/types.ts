export type WorkflowStage =
  | "proofing"
  | "selection_submitted"
  | "studio_queue"
  | "client_review"
  | "final_released";

export type ReviewStatus = "pending" | "approved_for_edit" | "unapproved";

export type Replacement =
  | { kind: "mock" }
  | { kind: "upload"; url: string; fileName: string };

export interface PhotoRow {
  id: string;
  frame: string;
  title: string;
  src: string;
  alt: string;
  selected: boolean;
  archived: boolean;
  reviewStatus: ReviewStatus;
  statusNote: string;
  replacement: Replacement | null;
  revisionNote: string;
}

export interface GalleryMeta {
  studio: string;
  client: string;
  session: string;
  date: string;
  packageName: string;
  packageMaxPhotos: number;
}
