import type {
  ClientPhotoFilters,
  GalleryFilters,
  PhotoFilters,
} from "./collection-filters";
import { filterQuery } from "./collection-filters";
export type ApiEnvelope<T> = {
  data: T;
  meta?: Record<string, unknown>;
};

export type PhotographerUser = {
  userId: string;
  email: string;
  displayName: string;
  studioId: string | null;
  role: string | null;
};

export type StudioMembership = {
  studioId: string;
  name: string;
  membershipId: string;
  role: string;
};

export type PhotographerSession = {
  user: PhotographerUser | null;
  authenticated: boolean;
  studios: StudioMembership[];
  selectionRequired: boolean;
  isPlatformAdmin?: boolean;
};

export type StudioSummary = {
  studioId: string;
  name: string;
  ownerId?: string;
  memberCount?: number;
  clientCount?: number;
  galleryCount?: number;
  defaultSelectionEnabled?: boolean;
  defaultDownloadsEnabled?: boolean;
  defaultLinkExpiryDays?: number | null;
  defaultContactCountryCode?: string;
  updatedAt?: string;
  [key: string]: unknown;
};

export type UpdateStudioSettingsInput = {
  name?: string;
  defaultSelectionEnabled?: boolean;
  defaultDownloadsEnabled?: boolean;
  defaultLinkExpiryDays?: number | null;
  defaultContactCountryCode?: string;
};

export type GalleryRecord = {
  galleryId: string;
  clientId: string;
  projectId?: string | null;
  name: string;
  status?: string;
  publishState?: string;
  selectionStatus?: "draft" | "submitted" | "approved" | "sent_back" | null;
  selectionSubmittedAt?: string | null;
  selectedCount?: number;
  deliveredAt?: string | null;
  clientName?: string;
  expiresAt?: string | null;
  permission?: "view" | "view_download";
  selectionEnabled?: boolean;
  downloadsEnabled?: boolean;
  deliveryReleased?: boolean;
  selectionLimit?: number | null;
  watermarkEnabled?: boolean;
  createdAt?: string;
  [key: string]: unknown;
};

export type ProjectStatus = "active" | "completed" | "archived";

export type ProjectGallery = {
  galleryId: string;
  name: string;
  workflowStatus?: string;
  publicationStatus?: string;
  createdAt?: string;
};

export type ProjectActivityType =
  | "project_created"
  | "project_renamed"
  | "project_status_changed"
  | "gallery_linked"
  | "gallery_unlinked";

export type ProjectActivity = {
  id: string;
  eventType: ProjectActivityType;
  galleryId?: string;
  details: { from?: string; to?: string; name?: string };
  createdAt: string;
  actorName?: string;
};

export type ProjectDelivery = {
  state: "not_started" | "in_progress" | "delivered";
  releasedCount: number;
  galleryCount: number;
};

export type ProjectRecord = {
  projectId: string;
  studioId: string;
  clientId: string;
  clientName?: string;
  name: string;
  status: ProjectStatus;
  galleryCount?: number;
  createdAt?: string;
  updatedAt?: string;
  galleries?: ProjectGallery[];
  activity?: ProjectActivity[];
  delivery?: ProjectDelivery;
};

export const inquirySourceLabels = {
  client_referral: "Referral from a client",
  partner_referral: "Referral from a partner",
  whatsapp: "WhatsApp",
  instagram: "Instagram",
  facebook: "Facebook",
  walk_in: "Walk-in",
  website: "Website",
  other: "Other",
} as const;
export type InquirySource = keyof typeof inquirySourceLabels;

export type ClientRecord = {
  clientId: string;
  name: string;
  email?: string | null;
  phone?: string | null;
  preferredContactChannel?: "none" | "whatsapp" | "email";
  contactConsentStatus?: "unknown" | "opted_in" | "opted_out";
  contactConsentRecordedAt?: string | null;
  contactConsentSource?: string | null;
  inquirySource?: InquirySource | null;
  studioId?: string;
  [key: string]: unknown;
};

export type PhotoRepresentation = {
  url: string;
  expiresAt?: string;
  width: number;
  height: number;
  mimeType: string;
};

export type ClientPhoto = {
  photoId: string;
  filename?: string;
  position: number;
  recommended: boolean;
  thumbnail: PhotoRepresentation;
  /** "#rrggbb" shown behind the photo while it loads. */
  averageColor?: string;
};

export type ClientPhotoDetail = {
  photoId: string;
  position: number;
  recommended: boolean;
  preview: PhotoRepresentation;
  thumbnail?: PhotoRepresentation;
};

export type StudioFeedback = {
  id: string;
  feedbackType: "gallery" | "photo";
  requestType?: "note" | "review" | "retouch";
  photoId?: string | null;
  filename?: string | null;
  position?: number | null;
  message: string;
  createdAt: string;
};

export type EditingRequestRecord = {
  id: string;
  galleryId?: string;
  photoId: string;
  position?: number | null;
  filename?: string | null;
  requestType: "note" | "review" | "retouch";
  message: string;
  status: "submitted" | "approved" | "rejected" | "completed";
  decisionNote?: string | null;
  decidedAt?: string | null;
  completedAt?: string | null;
  resultVersionId?: string | null;
  createdAt: string;
  updatedAt: string;
};

export type StudioSelectedPhoto = {
  photoId: string;
  position: number;
  filename: string;
  reviewStatus: "pending" | "approved" | "needs_revision";
  reviewNote?: string | null;
  reviewedAt?: string | null;
  preview: PhotoRepresentation;
};

export type PhotoRecord = {
  photoId: string;
  galleryId: string;
  filename: string;
  mimeType?: string;
  status?: string;
  position?: number;
  thumbnail?: PhotoRepresentation;
  preview?: PhotoRepresentation;
  hiddenFromClient?: boolean;
  [key: string]: unknown;
};

export type ClientSelectionItem = {
  photoId: string;
  selected: boolean;
  updatedAt?: string;
};

export type StudioSelectionPhoto = {
  photoId: string;
  position: number;
  filename: string;
  preview: PhotoRepresentation;
};

export type StudioSelection = {
  id: string | null;
  status: "draft" | "submitted" | "approved" | "sent_back" | null;
  submittedAt: string | null;
  items: StudioSelectionPhoto[];
};

export type ClientSelection = {
  id: string;
  status: "draft" | "submitted" | "sent_back";
  submittedAt?: string | null;
  voterCount?: number;
  approvedAt?: string | null;
  sentBackAt?: string | null;
  sentBackReason?: string | null;
  selectionLimit?: number | null;
  createdAt: string;
  updatedAt: string;
  items: ClientSelectionItem[];
};

// Same-origin by default; Vite proxies /api to the backend during development.
// Set VITE_API_BASE_URL only when the deployed API uses a separate origin.
const API_BASE_URL = import.meta.env.VITE_API_BASE_URL ?? "/api";

function apiResourceUrl(url: string): string {
  // Preserve data/blob URLs used by browser fixtures and locally generated assets.
  if (/^[a-z][a-z0-9+.-]*:/i.test(url) || url.startsWith("//")) return url;
  const apiRoot = API_BASE_URL.replace(/\/+$/, "");
  const suffix = url.startsWith("/api/")
    ? url.slice(4)
    : url.startsWith("/")
      ? url
      : `/${url}`;
  return `${apiRoot}${suffix}`;
}

export class ApiError extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly status: number,
    readonly requestId?: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

async function apiRequestWithMeta<T>(
  path: string,
  init: RequestInit = {},
): Promise<{ data: T; meta?: Record<string, unknown> }> {
  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      ...init,
      credentials: "include",
      headers: {
        Accept: "application/json",
        ...(init.body ? { "Content-Type": "application/json" } : {}),
        ...(init.headers ?? {}),
      },
    });
  } catch (cause) {
    const message =
      cause instanceof Error && cause.name === "AbortError"
        ? "The request was cancelled."
        : "Cannot reach MJ Shoot_it. Check your connection and try again.";
    throw new ApiError(message, "NETWORK_ERROR", 0);
  }

  if (response.status === 204) {
    return { data: undefined as T };
  }

  const payload = await response.json().catch(() => null);

  if (!response.ok) {
    const error = payload?.error;
    const message =
      typeof error?.message === "string" ? error.message : "Request failed";
    const code =
      typeof error?.code === "string" ? error.code : "REQUEST_FAILED";
    const requestId =
      typeof error?.request_id === "string"
        ? error.request_id
        : (response.headers.get("X-Request-ID") ?? undefined);
    throw new ApiError(message, code, response.status, requestId);
  }

  return {
    data: (payload?.data ?? payload) as T,
    meta: payload?.meta as Record<string, unknown> | undefined,
  };
}

async function apiRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  return (await apiRequestWithMeta<T>(path, init)).data;
}

async function apiCollectionRequest<T>(
  path: string,
  normalize: (item: Record<string, unknown>) => T,
): Promise<{ items: T[]; total: number }> {
  const { data, meta } =
    await apiRequestWithMeta<Record<string, unknown>[]>(path);
  return {
    items: data.map(normalize),
    total: typeof meta?.total === "number" ? meta.total : data.length,
  };
}

function normalizeGallery(item: Record<string, unknown>): GalleryRecord {
  return {
    ...item,
    galleryId: String(item.galleryId ?? item.id ?? ""),
    clientId: String(item.clientId ?? ""),
    projectId: typeof item.projectId === "string" ? item.projectId : null,
    status: String(
      item.status ?? item.publicationStatus ?? item.workflowStatus ?? "draft",
    ),
  } as GalleryRecord;
}

function normalizeClient(item: Record<string, unknown>): ClientRecord {
  return {
    ...item,
    clientId: String(item.clientId ?? item.id ?? ""),
  } as ClientRecord;
}

function normalizePhoto(
  item: Record<string, unknown>,
  galleryId = "",
): PhotoRecord {
  return {
    ...item,
    photoId: String(item.photoId ?? item.id ?? ""),
    galleryId: String(item.galleryId ?? galleryId),
  } as PhotoRecord;
}

export async function getPhotographerMe(): Promise<PhotographerSession> {
  return apiRequest<PhotographerSession>("/auth/me");
}

export async function photographerLogin(
  input: {
    email: string;
    password: string;
    rememberMe?: boolean;
  },
  signal?: AbortSignal,
): Promise<PhotographerSession> {
  return apiRequest<PhotographerSession>("/auth/login", {
    method: "POST",
    signal,
    body: JSON.stringify(input),
  });
}

export async function selectPhotographerStudio(
  studioId: string,
): Promise<{ user: PhotographerUser }> {
  return apiRequest<{ user: PhotographerUser }>("/auth/studio/select", {
    method: "POST",
    body: JSON.stringify({ studioId }),
  });
}

export async function photographerLogout(): Promise<void> {
  await apiRequest<void>("/auth/logout", { method: "POST" });
}

/** Change your own display name. Email and role are not editable. */
export async function updateMyDisplayName(
  displayName: string,
): Promise<{ displayName: string }> {
  return apiRequest<{ displayName: string }>("/auth/me", {
    method: "PATCH",
    body: JSON.stringify({ displayName }),
  });
}

/** Ask to change your sign-in email. The link goes to the new address only. */
export async function requestEmailChange(
  newEmail: string,
  password: string,
): Promise<{ accepted: boolean }> {
  return apiRequest<{ accepted: boolean }>("/auth/email/change", {
    method: "POST",
    body: JSON.stringify({ newEmail, password }),
  });
}

/** Apply the change from the emailed link. Must be signed in as the same user. */
export async function confirmEmailChange(
  token: string,
): Promise<{ changed: boolean; email: string }> {
  return apiRequest<{ changed: boolean; email: string }>(
    "/auth/email/confirm",
    {
      method: "POST",
      body: JSON.stringify({ token }),
    },
  );
}

export async function getStudioSummary(): Promise<StudioSummary> {
  return apiRequest<StudioSummary>("/studio");
}

export async function updateStudioSettings(
  input: UpdateStudioSettingsInput,
): Promise<StudioSummary> {
  return apiRequest<StudioSummary>("/studio", {
    method: "PATCH",
    body: JSON.stringify(input),
  });
}

export async function revokeAllClientLinks(): Promise<{
  revokedLinks: number;
}> {
  return apiRequest<{ revokedLinks: number }>("/studio/access/revoke-all", {
    method: "POST",
    body: JSON.stringify({ confirm: "revoke-all" }),
  });
}

export async function listClients(
  page = 1,
  limit = 20,
): Promise<{ items: ClientRecord[]; total: number }> {
  return apiCollectionRequest(
    `/clients?page=${page}&limit=${limit}`,
    normalizeClient,
  );
}

export async function getClient(clientId: string): Promise<ClientRecord> {
  return normalizeClient(
    await apiRequest<Record<string, unknown>>(
      `/clients/${encodeURIComponent(clientId)}`,
    ),
  );
}

export type ClientEngagement = {
  id: string;
  name: string;
  publicationStatus: string;
  workflowStatus: string;
  createdAt: string;
  publishedAt: string | null;
  archivedAt: string | null;
  selectionSubmittedAt: string | null;
  deliveredAt: string | null;
};

export type ClientHistory = {
  summary: {
    galleryCount: number;
    deliveredCount: number;
    firstGalleryAt: string | null;
    lastDeliveredAt: string | null;
    isRepeatClient: boolean;
    inquirySource: InquirySource | null;
  };
  engagements: ClientEngagement[];
};

/** What the studio has done with this client (read-only, grants nothing). */
export async function getClientHistory(
  clientId: string,
): Promise<ClientHistory> {
  return apiRequest<ClientHistory>(
    `/clients/${encodeURIComponent(clientId)}/history`,
  );
}

export type UpdateClientInput = {
  name?: string;
  email?: string | null;
  phone?: string | null;
  preferredContactChannel?: "none" | "whatsapp" | "email";
  contactConsentStatus?: "unknown" | "opted_in" | "opted_out";
  contactConsentSource?: string | null;
  inquirySource?: InquirySource | null;
};

export async function updateClient(
  clientId: string,
  input: UpdateClientInput,
): Promise<ClientRecord> {
  return normalizeClient(
    await apiRequest<Record<string, unknown>>(
      `/clients/${encodeURIComponent(clientId)}`,
      { method: "PATCH", body: JSON.stringify(input) },
    ),
  );
}

function normalizeProject(item: Record<string, unknown>): ProjectRecord {
  const galleries = Array.isArray(item.galleries)
    ? item.galleries.map((gallery) => {
        const record = gallery as Record<string, unknown>;
        return {
          galleryId: String(record.galleryId ?? record.id ?? ""),
          name: String(record.name ?? "Untitled gallery"),
          workflowStatus:
            typeof record.workflowStatus === "string"
              ? record.workflowStatus
              : undefined,
          publicationStatus:
            typeof record.publicationStatus === "string"
              ? record.publicationStatus
              : undefined,
          createdAt:
            typeof record.createdAt === "string" ? record.createdAt : undefined,
        };
      })
    : undefined;
  const activity = Array.isArray(item.activity)
    ? item.activity.map((event) => {
        const record = event as Record<string, unknown>;
        const details = (record.details ?? {}) as Record<string, unknown>;
        return {
          id: String(record.id ?? ""),
          eventType: String(record.eventType ?? "") as ProjectActivityType,
          galleryId:
            typeof record.galleryId === "string" ? record.galleryId : undefined,
          details: {
            from: typeof details.from === "string" ? details.from : undefined,
            to: typeof details.to === "string" ? details.to : undefined,
            name: typeof details.name === "string" ? details.name : undefined,
          },
          createdAt: String(record.createdAt ?? ""),
          actorName:
            typeof record.actorName === "string" ? record.actorName : undefined,
        };
      })
    : undefined;
  const rawDelivery = item.delivery as Record<string, unknown> | undefined;
  const delivery =
    rawDelivery &&
    (rawDelivery.state === "not_started" ||
      rawDelivery.state === "in_progress" ||
      rawDelivery.state === "delivered")
      ? {
          state: rawDelivery.state,
          releasedCount: Number(rawDelivery.releasedCount ?? 0),
          galleryCount: Number(rawDelivery.galleryCount ?? 0),
        }
      : undefined;
  return {
    ...item,
    projectId: String(item.projectId ?? item.id ?? ""),
    studioId: String(item.studioId ?? ""),
    clientId: String(item.clientId ?? ""),
    name: String(item.name ?? ""),
    status:
      item.status === "completed" || item.status === "archived"
        ? item.status
        : "active",
    galleryCount:
      typeof item.galleryCount === "number"
        ? item.galleryCount
        : galleries?.length,
    galleries,
    activity,
    delivery,
  } as ProjectRecord;
}

export async function listProjects(
  page = 1,
  limit = 100,
): Promise<{ items: ProjectRecord[]; total: number }> {
  return apiCollectionRequest(
    `/projects?page=${page}&limit=${limit}`,
    normalizeProject,
  );
}

export async function createProject(input: {
  clientId: string;
  name: string;
}): Promise<ProjectRecord> {
  return normalizeProject(
    await apiRequest<Record<string, unknown>>("/projects", {
      method: "POST",
      body: JSON.stringify(input),
    }),
  );
}

export async function getProject(projectId: string): Promise<ProjectRecord> {
  return normalizeProject(
    await apiRequest<Record<string, unknown>>(
      `/projects/${encodeURIComponent(projectId)}`,
    ),
  );
}

export async function updateProject(
  projectId: string,
  input: { name?: string; status?: ProjectStatus },
): Promise<ProjectRecord> {
  return normalizeProject(
    await apiRequest<Record<string, unknown>>(
      `/projects/${encodeURIComponent(projectId)}`,
      { method: "PATCH", body: JSON.stringify(input) },
    ),
  );
}

export async function linkProjectGallery(
  projectId: string,
  galleryId: string,
): Promise<void> {
  await apiRequest(
    `/projects/${encodeURIComponent(projectId)}/galleries/${encodeURIComponent(galleryId)}`,
    { method: "PUT" },
  );
}

export async function unlinkProjectGallery(
  projectId: string,
  galleryId: string,
): Promise<void> {
  await apiRequest(
    `/projects/${encodeURIComponent(projectId)}/galleries/${encodeURIComponent(galleryId)}`,
    { method: "DELETE" },
  );
}

export async function listGalleries(
  page = 1,
  limit = 20,
  filters: GalleryFilters = {},
): Promise<{ items: GalleryRecord[]; total: number }> {
  return apiCollectionRequest(
    `/galleries?page=${page}&limit=${limit}${filterQuery(filters)}`,
    normalizeGallery,
  );
}

export type NewClientInput = {
  name: string;
  email?: string;
  phone?: string;
  preferredContactChannel?: "none" | "whatsapp" | "email";
  contactConsentStatus?: "unknown" | "opted_in" | "opted_out";
  contactConsentSource?: string;
  inquirySource?: InquirySource;
};

/** Provide exactly one of `clientId` (existing client) or `newClient` (created together with the gallery). */
export async function createGallery(input: {
  requestId?: string;
  clientId?: string;
  newClient?: NewClientInput;
  name: string;
  expiresAt?: string | null;
}): Promise<GalleryRecord> {
  return normalizeGallery(
    await apiRequest<Record<string, unknown>>("/galleries", {
      method: "POST",
      body: JSON.stringify(input),
    }),
  );
}

export async function getGallery(galleryId: string): Promise<GalleryRecord> {
  return normalizeGallery(
    await apiRequest<Record<string, unknown>>(`/galleries/${galleryId}`),
  );
}

export async function updateGallery(
  galleryId: string,
  input: {
    name?: string;
    expiresAt?: string | null;
    selectionEnabled?: boolean;
    downloadsEnabled?: boolean;
    watermarkEnabled?: boolean;
    selectionLimit?: number | null;
  },
): Promise<GalleryRecord> {
  return normalizeGallery(
    await apiRequest<Record<string, unknown>>(
      `/galleries/${encodeURIComponent(galleryId)}`,
      {
        method: "PATCH",
        body: JSON.stringify(input),
      },
    ),
  );
}

/** Publishing explicitly makes a prepared gallery available for client review. */
export async function publishGallery(
  galleryId: string,
): Promise<Partial<GalleryRecord>> {
  return apiRequest<Partial<GalleryRecord>>(`/galleries/${galleryId}/publish`, {
    method: "POST",
  });
}

export async function getStudioSelection(
  galleryId: string,
): Promise<StudioSelection> {
  return apiRequest<StudioSelection>(`/galleries/${galleryId}/selection`);
}

export async function listGalleryPhotos(
  galleryId: string,
  page = 1,
  limit = 20,
  filters: PhotoFilters = {},
): Promise<{ items: PhotoRecord[]; total: number }> {
  return apiCollectionRequest(
    `/galleries/${galleryId}/photos?page=${page}&limit=${limit}${filterQuery(filters)}`,
    (item) => normalizePhoto(item, galleryId),
  );
}

export async function getStudioPhotoStatus(
  photoId: string,
): Promise<{ status: string }> {
  return apiRequest<{ status: string }>(`/photos/${photoId}`);
}

type PhotoUploadCapability = {
  duplicate?: undefined;
  photo: { id: string; position: number; status: string };
  upload: {
    method: "PUT" | "POST";
    url: string;
    headers?: Record<string, string>;
    expiresAt: string;
  };
};

export async function createPhotoUpload(
  galleryId: string,
  file: { name: string; size: number; type: string },
  mimeType: string = file.type,
  contentHash?: string,
): Promise<PhotoUploadCapability | { duplicate: true; photo: { id: string } }> {
  return apiRequest<
    PhotoUploadCapability | { duplicate: true; photo: { id: string } }
  >(`/galleries/${galleryId}/photos`, {
    method: "POST",
    body: JSON.stringify({
      filename: file.name,
      mimeType,
      ...(file.size > 0 ? { fileSize: file.size } : {}),
      ...(contentHash ? { contentHash } : {}),
    }),
  });
}

/** A failed transfer to photo storage. `status` is 0 for network failures and timeouts. */
export class UploadTransferError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly kind: "network" | "timeout" | "http" | "cancelled",
  ) {
    super(message);
    this.name = "UploadTransferError";
  }
}

export function uploadPhotoFile(
  capability: PhotoUploadCapability["upload"],
  file: Blob,
  onProgress: (progress: number) => void,
  options: { mimeType?: string; signal?: AbortSignal } = {},
): Promise<void> {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open(capability.method, capability.url);
    request.withCredentials = false;
    request.timeout = 120_000;
    request.setRequestHeader("Content-Type", options.mimeType ?? file.type);
    for (const [name, value] of Object.entries(capability.headers ?? {})) {
      request.setRequestHeader(name, value);
    }
    request.upload.onprogress = (event) => {
      if (event.lengthComputable)
        onProgress(Math.round((event.loaded / event.total) * 100));
    };
    request.onload = () => {
      if (request.status >= 200 && request.status < 300) {
        onProgress(100);
        resolve();
      } else {
        reject(
          new UploadTransferError(
            `Photo storage rejected the upload (HTTP ${request.status}). Try selecting the photo again.`,
            request.status,
            "http",
          ),
        );
      }
    };
    request.onerror = () =>
      reject(
        new UploadTransferError(
          "Photo upload failed. Check your connection and try again.",
          0,
          "network",
        ),
      );
    request.ontimeout = () =>
      reject(
        new UploadTransferError(
          "Photo upload timed out. Try selecting the photo again.",
          0,
          "timeout",
        ),
      );
    request.onabort = () =>
      reject(
        new UploadTransferError("Photo upload was cancelled.", 0, "cancelled"),
      );
    options.signal?.addEventListener("abort", () => request.abort(), {
      once: true,
    });
    request.send(file);
  });
}

export async function completePhotoUpload(photoId: string): Promise<void> {
  await apiRequest(`/photos/${photoId}/upload-complete`, { method: "POST" });
}

export async function deletePhoto(photoId: string): Promise<void> {
  await apiRequest(`/photos/${photoId}`, { method: "DELETE" });
}

export async function listStudioFeedback(
  galleryId: string,
): Promise<StudioFeedback[]> {
  return apiRequest<StudioFeedback[]>(`/galleries/${galleryId}/feedback`);
}

export async function listSelectedPhotos(
  galleryId: string,
): Promise<StudioSelectedPhoto[]> {
  return apiRequest<StudioSelectedPhoto[]>(
    `/galleries/${galleryId}/selected-photos`,
  );
}

export async function setStudioPhotoReview(
  galleryId: string,
  photoId: string,
  status: "approved" | "needs_revision",
  note?: string | null,
): Promise<{
  id: string;
  galleryId: string;
  photoId: string;
  status: "approved" | "needs_revision";
  note?: string | null;
  reviewedBy?: string | null;
  reviewedAt?: string | null;
  updatedAt?: string;
}> {
  return apiRequest<{
    id: string;
    galleryId: string;
    photoId: string;
    status: "approved" | "needs_revision";
    note?: string | null;
    reviewedBy?: string | null;
    reviewedAt?: string | null;
    updatedAt?: string;
  }>(`/galleries/${galleryId}/selected-photos/${photoId}/review`, {
    method: "PUT",
    body: JSON.stringify({ status, note }),
  });
}

export type GalleryAccessCredentials = {
  clientAccessUrl?: string;
  id: string;
  permission: "view" | "view_download";
  expiresAt: string | null;
  secretToken: string;
  pin: string;
};

export type GalleryAccessSummary = {
  id: string;
  permission: "view" | "view_download";
  expiresAt: string | null;
  revokedAt: string | null;
};

export async function getGalleryAccess(
  galleryId: string,
): Promise<GalleryAccessSummary[]> {
  const { items } = await apiCollectionRequest<GalleryAccessSummary>(
    `/galleries/${galleryId}/access`,
    (item) => ({
      id: String(item.id ?? ""),
      permission:
        item.permission === "view_download" ? "view_download" : "view",
      expiresAt: typeof item.expiresAt === "string" ? item.expiresAt : null,
      revokedAt: typeof item.revokedAt === "string" ? item.revokedAt : null,
    }),
  );
  return items;
}

export async function createGalleryAccess(
  galleryId: string,
  input: { permission: "view" | "view_download"; expiresAt?: string | null },
): Promise<GalleryAccessCredentials> {
  return apiRequest<GalleryAccessCredentials>(
    `/galleries/${galleryId}/access`,
    {
      method: "POST",
      body: JSON.stringify(input),
    },
  );
}

export async function resetGalleryAccess(
  galleryId: string,
  input: { permission: "view" | "view_download"; expiresAt?: string | null },
): Promise<GalleryAccessCredentials> {
  return apiRequest<GalleryAccessCredentials>(
    `/galleries/${galleryId}/access/reset`,
    {
      method: "POST",
      body: JSON.stringify(input),
    },
  );
}

export type EmailedClientInvitation = {
  sent: boolean;
  accessId: string;
  pin: string;
  permission: "view" | "view_download";
  expiresAt: string | null;
  sentTo: string;
};

/** Emails the client a fresh private link; the PIN is returned only here. */
export async function emailClientInvitation(
  galleryId: string,
): Promise<EmailedClientInvitation> {
  return apiRequest<EmailedClientInvitation>(
    `/galleries/${encodeURIComponent(galleryId)}/access/resend`,
    { method: "POST", body: JSON.stringify({}) },
  );
}

export type ShareChannel =
  | "copy_link"
  | "qr_code"
  | "whatsapp"
  | "text_message"
  | "email_draft"
  | "native_share";

/** Notes which channel the owner used for the current client link. */
export async function recordClientLinkShare(
  galleryId: string,
  channel: ShareChannel,
): Promise<{ recorded: boolean }> {
  return apiRequest<{ recorded: boolean }>(
    `/galleries/${encodeURIComponent(galleryId)}/access/shared`,
    { method: "POST", body: JSON.stringify({ channel }) },
  );
}

export type ReferralLink = {
  id: string;
  code: string;
  name: string;
  source: InquirySource;
  createdAt: string;
  revokedAt: string | null;
  inquiryCount: number;
  /** True while this link has hit its 24-hour limit and is not taking new messages. */
  paused?: boolean;
};

export type InquiryRecord = {
  id: string;
  createdAt: string;
  message: string | null;
  clientId: string;
  clientName: string;
  clientEmail: string | null;
  clientPhone: string | null;
  linkName: string;
  source: InquirySource;
};

export async function listReferralLinks(): Promise<ReferralLink[]> {
  return apiRequest<ReferralLink[]>("/referrals/links");
}

export async function createReferralLink(input: {
  name: string;
  source: InquirySource;
}): Promise<ReferralLink> {
  return apiRequest<ReferralLink>("/referrals/links", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function revokeReferralLink(
  linkId: string,
): Promise<{ revoked: boolean }> {
  return apiRequest<{ revoked: boolean }>(
    `/referrals/links/${encodeURIComponent(linkId)}`,
    { method: "DELETE" },
  );
}

export async function removeInquiry(
  inquiryId: string,
): Promise<{ removed: boolean; clientRemoved: boolean }> {
  return apiRequest<{ removed: boolean; clientRemoved: boolean }>(
    `/referrals/inquiries/${encodeURIComponent(inquiryId)}`,
    { method: "DELETE" },
  );
}

export type RelationshipAnalytics = {
  totals: {
    inquiries: number;
    clients: number;
    repeatClients: number;
    deliveredClients: number;
  };
  sources: Array<{
    source: InquirySource | "unrecorded";
    inquiries: number;
    clients: number;
    repeatClients: number;
    deliveredClients: number;
  }>;
};

export async function getRelationshipAnalytics(
  range?: "30" | "90" | "365",
): Promise<RelationshipAnalytics> {
  return apiRequest<RelationshipAnalytics>(
    `/referrals/analytics${range ? `?range=${range}` : ""}`,
  );
}

export async function listInquiries(): Promise<InquiryRecord[]> {
  return apiRequest<InquiryRecord[]>("/referrals/inquiries");
}

/** Public: the studio this inquiry form belongs to. */
export async function getInquiryForm(
  code: string,
): Promise<{ studioName: string }> {
  return apiRequest<{ studioName: string }>(
    `/public/inquiry/${encodeURIComponent(code)}`,
  );
}

/** Public: send an inquiry. `website` is a honeypot real visitors leave empty. */
export async function submitInquiry(
  code: string,
  input: {
    name: string;
    email?: string;
    phone?: string;
    message?: string;
    website?: string;
  },
): Promise<{ received: boolean }> {
  return apiRequest<{ received: boolean }>(
    `/public/inquiry/${encodeURIComponent(code)}`,
    { method: "POST", body: JSON.stringify(input) },
  );
}

export type PortfolioConsentItem = {
  photoId: string;
  decidedAt: string;
  filename?: string;
};

/** Photos this client has approved for the studio's portfolio (default: none). */
export async function listClientPortfolioConsent(
  galleryId: string,
): Promise<PortfolioConsentItem[]> {
  return apiRequest<PortfolioConsentItem[]>(
    `/client/galleries/${encodeURIComponent(galleryId)}/portfolio-consent`,
  );
}

export async function setClientPortfolioConsent(
  galleryId: string,
  photoId: string,
  approved: boolean,
): Promise<{ photoId: string; approved: boolean }> {
  return apiRequest<{ photoId: string; approved: boolean }>(
    `/client/galleries/${encodeURIComponent(galleryId)}/photos/${encodeURIComponent(photoId)}/portfolio-consent`,
    { method: "PUT", body: JSON.stringify({ approved }) },
  );
}

export async function listStudioPortfolioConsent(
  galleryId: string,
): Promise<PortfolioConsentItem[]> {
  return apiRequest<PortfolioConsentItem[]>(
    `/galleries/${encodeURIComponent(galleryId)}/portfolio-consent`,
  );
}

export async function withdrawStudioPortfolioConsent(
  galleryId: string,
  photoId: string,
): Promise<{ photoId: string; approved: boolean }> {
  return apiRequest<{ photoId: string; approved: boolean }>(
    `/galleries/${encodeURIComponent(galleryId)}/portfolio-consent/${encodeURIComponent(photoId)}`,
    { method: "DELETE" },
  );
}

export async function verifyClientAccess(input: {
  secret: string;
  pin: string;
}): Promise<{ authenticated: boolean; galleryId: string; expiresAt?: string }> {
  return apiRequest<{
    authenticated: boolean;
    galleryId: string;
    expiresAt?: string;
  }>("/client/access/verify", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function getClientGallery(
  galleryId: string,
): Promise<GalleryRecord> {
  return normalizeGallery(
    await apiRequest<Record<string, unknown>>(`/client/galleries/${galleryId}`),
  );
}

export async function listClientPhotos(
  galleryId: string,
  page = 1,
  limit = 20,
  filters: ClientPhotoFilters = {},
): Promise<{ items: ClientPhoto[]; total: number }> {
  return apiCollectionRequest<ClientPhoto>(
    `/client/galleries/${galleryId}/photos?page=${page}&limit=${limit}${filterQuery(filters)}`,
    (item) => ({
      photoId: String(item.photoId ?? item.id ?? ""),
      position: Number(item.position ?? 0),
      filename: typeof item.filename === "string" ? item.filename : undefined,
      recommended: Boolean(item.recommended),
      thumbnail: {
        ...(item.thumbnail as PhotoRepresentation),
        url: apiResourceUrl(
          String((item.thumbnail as PhotoRepresentation)?.url ?? ""),
        ),
      },
      averageColor:
        typeof item.averageColor === "string" &&
        /^#[0-9a-f]{6}$/i.test(item.averageColor)
          ? item.averageColor
          : undefined,
    }),
  );
}

export async function getClientPhoto(
  galleryId: string,
  photoId: string,
): Promise<ClientPhotoDetail> {
  const photo = await apiRequest<ClientPhotoDetail>(
    `/client/galleries/${galleryId}/photos/${photoId}`,
  );
  return {
    ...photo,
    preview: { ...photo.preview, url: apiResourceUrl(photo.preview.url) },
    ...(photo.thumbnail
      ? {
          thumbnail: {
            ...photo.thumbnail,
            url: apiResourceUrl(photo.thumbnail.url),
          },
        }
      : {}),
  };
}

export async function getClientSelection(
  galleryId: string,
): Promise<ClientSelection> {
  return apiRequest<ClientSelection>(
    `/client/galleries/${galleryId}/selection`,
  );
}

export async function setSelection(
  galleryId: string,
  photoId: string,
  selected: boolean,
): Promise<ClientSelectionItem & { status: "draft" | "submitted" }> {
  return apiRequest<ClientSelectionItem & { status: "draft" | "submitted" }>(
    `/client/galleries/${galleryId}/photos/${photoId}/selection`,
    {
      method: "PUT",
      body: JSON.stringify({ selected }),
    },
  );
}

export async function submitSelection(galleryId: string): Promise<{
  id: string;
  status: "submitted";
  submittedAt: string;
  selectedCount: number;
  voterCount?: number;
}> {
  return apiRequest<{
    id: string;
    status: "submitted";
    submittedAt: string;
    selectedCount: number;
    voterCount?: number;
  }>(`/client/galleries/${galleryId}/selection/submit`, {
    method: "POST",
  });
}

export async function reopenSelection(galleryId: string): Promise<{
  id: string;
  status: "draft" | "submitted";
}> {
  return apiRequest<{ id: string; status: "draft" | "submitted" }>(
    `/client/galleries/${galleryId}/selection/reopen`,
    { method: "POST" },
  );
}

export async function approveStudioSelection(
  galleryId: string,
): Promise<{ id: string; status: "approved"; approvedAt: string }> {
  return apiRequest<{ id: string; status: "approved"; approvedAt: string }>(
    `/galleries/${galleryId}/selection/approve`,
    { method: "POST" },
  );
}

export async function sendBackStudioSelection(
  galleryId: string,
  reason: string,
): Promise<{
  id: string;
  status: "sent_back";
  sentBackAt: string;
  reason: string;
}> {
  return apiRequest<{
    id: string;
    status: "sent_back";
    sentBackAt: string;
    reason: string;
  }>(`/galleries/${galleryId}/selection/send-back`, {
    method: "POST",
    body: JSON.stringify({ reason }),
  });
}

export async function createDownload(
  galleryId: string,
  photoId: string,
): Promise<{ download_url: string; expires_at?: string }> {
  return apiRequest<{ download_url: string; expires_at?: string }>(
    `/client/galleries/${galleryId}/photos/${photoId}/download`,
    {
      method: "POST",
    },
  );
}

export async function createRevision(
  photoId: string,
  input: {
    editingRequestId: string;
    mimeType: string;
    fileSize?: number;
  },
): Promise<{
  versionId: string;
  versionNumber: number;
  assetId: string;
  upload: {
    method: "PUT" | "POST";
    url: string;
    headers?: Record<string, string>;
    expiresAt: string;
  };
}> {
  return apiRequest(`/photos/${photoId}/revisions`, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function completeRevision(
  photoId: string,
  versionId: string,
  editingRequestId: string,
): Promise<{
  photoId: string;
  versionId: string;
  status: "processing";
}> {
  return apiRequest(
    `/photos/${photoId}/revisions/${versionId}/upload-complete`,
    {
      method: "POST",
      body: JSON.stringify({ editingRequestId }),
    },
  );
}

export async function createGalleryFeedback(
  galleryId: string,
  message: string,
): Promise<{ message: string }> {
  return apiRequest<{ message: string }>(
    `/client/galleries/${galleryId}/feedback`,
    {
      method: "POST",
      body: JSON.stringify({ message }),
    },
  );
}

export async function createPhotoFeedback(
  galleryId: string,
  photoId: string,
  message: string,
  requestType: "note" | "review" | "retouch" = "note",
): Promise<{ message: string }> {
  return apiRequest<{ message: string }>(
    `/client/galleries/${galleryId}/photos/${photoId}/feedback`,
    {
      method: "POST",
      body: JSON.stringify({ message, requestType }),
    },
  );
}

export async function createEditingRequest(
  galleryId: string,
  photoId: string,
  message: string,
  requestType: "note" | "review" | "retouch" = "retouch",
): Promise<EditingRequestRecord> {
  return apiRequest<EditingRequestRecord>(
    `/client/galleries/${galleryId}/photos/${photoId}/editing-requests`,
    {
      method: "POST",
      body: JSON.stringify({ message, requestType }),
    },
  );
}

export async function listClientEditingRequests(
  galleryId: string,
): Promise<EditingRequestRecord[]> {
  return apiRequest<EditingRequestRecord[]>(
    `/client/galleries/${galleryId}/editing-requests`,
  );
}

export async function listStudioEditingRequests(
  galleryId: string,
): Promise<EditingRequestRecord[]> {
  return apiRequest<EditingRequestRecord[]>(
    `/galleries/${galleryId}/editing-requests`,
  );
}

export async function approveStudioEditingRequest(
  galleryId: string,
  requestId: string,
): Promise<EditingRequestRecord> {
  return apiRequest<EditingRequestRecord>(
    `/galleries/${galleryId}/editing-requests/${requestId}/approve`,
    { method: "POST" },
  );
}

export async function rejectStudioEditingRequest(
  galleryId: string,
  requestId: string,
  reason: string,
): Promise<EditingRequestRecord> {
  return apiRequest<EditingRequestRecord>(
    `/galleries/${galleryId}/editing-requests/${requestId}/reject`,
    {
      method: "POST",
      body: JSON.stringify({ reason }),
    },
  );
}

export interface ClientDeliveryItem {
  id: string;
  photoId: string;
  position: number;
  filename: string;
  preview?: PhotoRepresentation;
}

export interface ClientDeliveryResponse {
  isReleased: boolean;
  releasedAt?: string | null;
  items: ClientDeliveryItem[];
}

export async function getClientDelivery(
  galleryId: string,
): Promise<ClientDeliveryResponse> {
  return apiRequest<ClientDeliveryResponse>(
    `/client/galleries/${galleryId}/delivery`,
  );
}

export async function downloadDeliveryPhoto(
  galleryId: string,
  photoId: string,
  signal?: AbortSignal,
): Promise<{ download_url: string; expires_at?: string }> {
  return apiRequest<{ download_url: string; expires_at?: string }>(
    `/client/galleries/${galleryId}/photos/${photoId}/download`,
    {
      method: "POST",
      signal,
    },
  );
}

export interface StudioDeliveryDetails {
  id: string;
  galleryId: string;
  clientId: string;
  status: "pending" | "preparing" | "ready" | "completed";
  createdAt: string;
  updatedAt: string;
  readyAt?: string | null;
  releasedAt?: string | null;
  completedAt?: string | null;
  items: Array<{
    id: string;
    deliveryId: string;
    photoId: string;
    assetId?: string | null;
    filename: string;
    position: number;
    status: "preparing" | "ready" | "failed";
  }>;
  approvedCount: number;
  totalSelectedCount: number;
  canPrepare: boolean;
}

export async function getStudioDelivery(
  galleryId: string,
): Promise<StudioDeliveryDetails> {
  return apiRequest<StudioDeliveryDetails>(`/galleries/${galleryId}/delivery`);
}

export async function prepareStudioDelivery(
  galleryId: string,
): Promise<StudioDeliveryDetails> {
  return apiRequest<StudioDeliveryDetails>(
    `/galleries/${galleryId}/delivery/prepare`,
    { method: "POST" },
  );
}

export async function releaseStudioDelivery(
  galleryId: string,
): Promise<StudioDeliveryDetails> {
  return apiRequest<StudioDeliveryDetails>(
    `/galleries/${galleryId}/delivery/release`,
    { method: "POST" },
  );
}

export type AccountContext = {
  email: string;
  expiresAt: string;
  purpose: "signup" | "password_reset";
  state: "ready" | "existing_account" | "no_reset_account";
};
export function accountAction<T = { accepted: boolean }>(
  action: string,
  body: Record<string, unknown>,
  signal?: AbortSignal,
): Promise<T> {
  return apiRequest<T>(`/auth/${action}`, {
    method: "POST",
    body: JSON.stringify(body),
    signal,
  });
}

export type SignupApplication = {
  id: string;
  email: string;
  displayName: string;
  studioName: string;
  about: string;
  status: "pending" | "approved" | "denied";
  source: "application" | "invitation";
  decidedBy: string | null;
  decidedAt: string | null;
  createdAt: string;
  notificationStatus?: "not_configured" | "pending" | "sent" | "failed";
  notificationAttempts?: number;
  notificationLastAttemptAt?: string | null;
};
export type AdminStudio = {
  id: string;
  name: string;
  status: "active" | "suspended";
  createdAt: string;
  members: number;
};
export const applyForStudio = (input: {
  email: string;
  displayName: string;
  studioName: string;
  about: string;
}) => accountAction("signup/apply", input);
export const listSignupApplications = (status: SignupApplication["status"]) =>
  apiRequest<{ applications: SignupApplication[] }>(
    `/admin/signup-applications?status=${status}`,
  );
export const retrySignupApplicationAlert = (id: string) =>
  apiRequest<{ sent: number; failed: number }>(
    `/admin/signup-applications/${encodeURIComponent(id)}/retry-alert`,
    { method: "POST" },
  );
export const decideSignupApplication = (
  id: string,
  action: "approve" | "deny" | "resend",
) =>
  apiRequest<{ emailSent?: boolean }>(
    `/admin/signup-applications/${id}/${action}`,
    { method: "POST" },
  );
export const inviteStudio = (input: {
  email: string;
  studioName: string;
  displayName: string;
}) =>
  apiRequest<{ emailSent: boolean }>("/admin/invitations", {
    method: "POST",
    body: JSON.stringify(input),
  });
export const listAdminStudios = () =>
  apiRequest<{ studios: AdminStudio[] }>("/admin/studios");
export const setStudioStatus = (id: string, action: "suspend" | "reactivate") =>
  apiRequest(`/admin/studios/${id}/${action}`, { method: "POST" });

export type InvitableRole = "admin" | "photographer" | "assistant";
export type StudioMemberRecord = {
  id: string;
  userId: string;
  email: string;
  displayName: string;
  role: string;
};
export type StudioInvitationRecord = {
  id: string;
  email: string;
  role: InvitableRole;
  status: "pending" | "accepted" | "revoked" | "expired";
  createdAt: string;
  expiresAt: string;
  invitedByName: string | null;
};
export type InvitationContext = {
  email: string;
  role: InvitableRole;
  studioName: string;
  expiresAt: string;
  state: "new_account" | "existing_account";
};

export function listStudioMembers(): Promise<StudioMemberRecord[]> {
  return apiRequest<StudioMemberRecord[]>("/studio/members?limit=100");
}

export function listStudioInvitations(): Promise<StudioInvitationRecord[]> {
  return apiRequest<StudioInvitationRecord[]>("/studio/invitations");
}

export function createStudioInvitation(input: {
  email: string;
  role: InvitableRole;
}): Promise<{ id: string; email: string; role: InvitableRole }> {
  return apiRequest("/studio/invitations", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function revokeStudioInvitation(
  id: string,
): Promise<{ revoked: boolean }> {
  return apiRequest(`/studio/invitations/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}

export type ShareableRole = "collaborator" | "uploader";
export type GalleryMemberRecord = {
  userId: string;
  displayName: string;
  email: string;
  role: "owner" | ShareableRole;
  sharedAt: string;
};

export function listGalleryMembers(
  galleryId: string,
): Promise<GalleryMemberRecord[]> {
  return apiRequest(`/galleries/${encodeURIComponent(galleryId)}/members`);
}

export function shareGallery(
  galleryId: string,
  input: { userId: string; role: ShareableRole },
): Promise<{ userId: string; role: ShareableRole }> {
  return apiRequest(`/galleries/${encodeURIComponent(galleryId)}/members`, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function changeGalleryMemberRole(
  galleryId: string,
  userId: string,
  role: ShareableRole,
): Promise<{ userId: string; role: ShareableRole }> {
  return apiRequest(
    `/galleries/${encodeURIComponent(galleryId)}/members/${encodeURIComponent(userId)}`,
    { method: "PATCH", body: JSON.stringify({ role }) },
  );
}

export function unshareGallery(
  galleryId: string,
  userId: string,
): Promise<{ removed: boolean }> {
  return apiRequest(
    `/galleries/${encodeURIComponent(galleryId)}/members/${encodeURIComponent(userId)}`,
    { method: "DELETE" },
  );
}

export type AccessHistoryEvent = {
  id: string;
  eventType: string;
  occurredAt: string;
  actorName: string | null;
  subjectName: string | null;
  subjectEmail: string | null;
  role: string | null;
  details: Record<string, unknown>;
};

export function listAccessHistory(
  galleryId: string,
): Promise<AccessHistoryEvent[]> {
  return apiRequest(
    `/galleries/${encodeURIComponent(galleryId)}/access/history`,
  );
}

export type GalleryDownloadSummary = {
  totalDownloads: number;
  distinctPhotos: number;
  downloadsLast24Hours: number;
  lastDownloadedAt: string | null;
  photoCount: number;
};

export type GalleryDownloadEvent = {
  id: string;
  filename: string;
  downloadedAt: string;
};

export function listGalleryDownloadHistory(
  galleryId: string,
): Promise<GalleryDownloadEvent[]> {
  return apiRequest(
    `/galleries/${encodeURIComponent(galleryId)}/access/download-history`,
  );
}

export function getGalleryDownloadSummary(
  galleryId: string,
): Promise<GalleryDownloadSummary> {
  return apiRequest(
    `/galleries/${encodeURIComponent(galleryId)}/access/downloads`,
  );
}
