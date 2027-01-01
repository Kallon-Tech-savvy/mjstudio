import {
  ArrowDown,
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  ImagePlus,
  X,
} from "lucide-react";
import type { FormEvent } from "react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Link,
  Navigate,
  useNavigate,
  useParams,
  useSearchParams,
} from "react-router-dom";
import { ActionButton } from "@/components/ActionButton";
import { CollectionControls } from "@/components/CollectionControls";
import { LoadingScreen } from "@/components/LoadingScreen";
import { ModalDialog } from "@/components/ModalDialog";
import { Icon } from "@/design-system/Icon";
import { useViewerGestures } from "@/features/client-gallery/viewer-gestures";
import {
  StudioDeliverySection,
  StudioFeedbackReview,
  StudioEditingRequestReview,
  StudioPhotoList,
  StudioSelectionReview,
} from "@/features/studio/components/GalleryWorkspaceSections";
import {
  ApiError,
  approveStudioEditingRequest,
  approveStudioSelection,
  type ClientRecord,
  completePhotoUpload,
  completeRevision,
  createGalleryAccess,
  createRevision,
  deletePhoto,
  type EmailedClientInvitation,
  emailClientInvitation,
  type GalleryAccessCredentials,
  type EditingRequestRecord,
  getClient,
  getGallery,
  getGalleryAccess,
  getPhotographerMe,
  getStudioDelivery,
  getStudioPhotoStatus,
  listStudioEditingRequests,
  listGalleryPhotos,
  listSelectedPhotos,
  listStudioFeedback,
  type PhotoRecord,
  prepareStudioDelivery,
  publishGallery,
  recordClientLinkShare,
  releaseStudioDelivery,
  resetGalleryAccess,
  rejectStudioEditingRequest,
  sendBackStudioSelection,
  type ShareChannel,
  type StudioDeliveryDetails,
  type StudioFeedback,
  type StudioSelectedPhoto,
  setStudioPhotoReview,
  updateGallery,
} from "@/lib/api";
import type { PhotoFilters } from "@/lib/collection-filters";
import { useRetryableLoad } from "@/lib/use-retryable-load";
import { useSuccessFeedback } from "@/lib/use-success-feedback";
import { ClientLinkQr } from "../components/ClientLinkQr";
import { GalleryAccessSummary } from "../components/GalleryAccessHistory";
import { GalleryPublicationPanel } from "../components/GalleryPublicationPanel";
import { GalleryTeamAccess } from "../components/GalleryTeamAccess";
import { GalleryWorkflowOverview } from "../components/GalleryWorkflowOverview";
import { PortfolioPermissions } from "../components/PortfolioPermissions";
import { type UploadCounts, UploadSummary } from "../upload/UploadSummary";
import { apiUploadDeps, uploadTuning } from "../upload/upload-deps";
import { type EngineItem, runUploads } from "../upload/upload-engine";
import {
  browserManifestStore,
  type ManifestEntry,
} from "../upload/upload-manifest";
import { checkUploadFile, fileFingerprintKey } from "../upload/upload-rules";

type GalleryDetail = Record<string, unknown> & {
  name?: string;
  selectionStatus?: string | null;
  selectionSubmittedAt?: string | null;
};

type PhotoUploadItem = EngineItem;

const STUDIO_PHOTO_PAGE_SIZE = 8;

/** The list shows problems only; finished and waiting photos are in the summary. */
function needsAttention(item: PhotoUploadItem) {
  return (
    item.status === "failed" ||
    item.status === "unconfirmed" ||
    (item.status === "processing" && Boolean(item.error))
  );
}

function toLocalDateTimeInput(value?: string | null): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  date.setMinutes(date.getMinutes() - date.getTimezoneOffset());
  return date.toISOString().slice(0, 16);
}

function StudioPhotoViewerModal({
  galleryId,
  selectedPhoto,
  selectedPhotoIndex,
  totalPhotos,
  feedbackList,
  onClose,
  onNavigate,
  onReviewUpdate,
}: {
  galleryId: string;
  selectedPhoto: StudioSelectedPhoto;
  selectedPhotoIndex: number;
  totalPhotos: number;
  feedbackList: StudioFeedback[];
  onClose: () => void;
  onNavigate: (index: number) => void;
  onReviewUpdate: (
    updated: Awaited<ReturnType<typeof setStudioPhotoReview>>,
  ) => Promise<void>;
}) {
  const [status, setStatus] = useState<"approved" | "needs_revision">(
    selectedPhoto.reviewStatus === "needs_revision"
      ? "needs_revision"
      : "approved",
  );
  const [note, setNote] = useState(selectedPhoto.reviewNote ?? "");
  const [isSaving, setIsSaving] = useState(false);
  const [saveStatus, setSaveStatus] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    setStatus(
      selectedPhoto.reviewStatus === "needs_revision"
        ? "needs_revision"
        : "approved",
    );
    setNote(selectedPhoto.reviewNote ?? "");
    setError("");
  }, [selectedPhoto.reviewStatus, selectedPhoto.reviewNote]);

  const saveReview = async () => {
    if (status === "needs_revision" && !note.trim()) {
      setError("Add a revision note before requesting changes.");
      return;
    }

    setIsSaving(true);
    setSaveStatus("");
    setError("");
    try {
      const updated = await setStudioPhotoReview(
        galleryId,
        selectedPhoto.photoId,
        status,
        note.trim() || null,
      );
      await onReviewUpdate(updated);
      setSaveStatus("Review saved. Delivery readiness refreshed.");
    } catch (caughtError) {
      setError(
        caughtError instanceof Error
          ? caughtError.message
          : "Unable to save the review.",
      );
    } finally {
      setIsSaving(false);
    }
  };

  const photoFeedback = feedbackList.filter(
    (item) =>
      item.feedbackType === "photo" && item.photoId === selectedPhoto.photoId,
  );

  return (
    <ModalDialog
      className="panel studio-photo-review-modal"
      label={`Review photograph ${selectedPhoto.position + 1}`}
      closeDisabled={isSaving}
      onRequestClose={onClose}
    >
      <div className="panel-header compact-header">
        <div>
          <p className="eyebrow">Proofing</p>
          <h2>Photograph {selectedPhoto.position + 1}</h2>
          <p className="muted">{selectedPhoto.filename}</p>
        </div>
        <button
          type="button"
          className="secondary-button"
          disabled={isSaving}
          onClick={onClose}
        >
          <span title="Close">
            <Icon icon={X} />
          </span>
          <span className="visually-hidden">Close</span>
        </button>
      </div>

      <div className="studio-photo-viewer-image-wrap">
        <img
          src={selectedPhoto.preview.url}
          alt={`Selected photograph ${selectedPhoto.position + 1}`}
          width={selectedPhoto.preview.width}
          height={selectedPhoto.preview.height}
        />
      </div>

      {photoFeedback.length > 0 ? (
        <div className="studio-feedback-review">
          <p className="eyebrow">Client feedback</p>
          {photoFeedback.map((item) => (
            <p key={item.id}>{item.message}</p>
          ))}
        </div>
      ) : null}

      <div className="toolbar-stack">
        <label className="field">
          <span>Review decision</span>
          <select
            value={status}
            disabled={isSaving}
            onChange={(event) => setStatus(event.target.value as typeof status)}
          >
            <option value="approved">Approved</option>
            <option value="needs_revision">Needs revision</option>
          </select>
        </label>

        {status === "needs_revision" ? (
          <label className="field">
            <span>Revision note</span>
            <textarea
              value={note}
              disabled={isSaving}
              onChange={(event) => setNote(event.target.value)}
              rows={4}
              maxLength={2000}
            />
          </label>
        ) : null}
      </div>

      {error ? (
        <div className="error-box" role="alert">
          {error}
        </div>
      ) : null}

      {saveStatus ? <output aria-live="polite">{saveStatus}</output> : null}
      <div className="inline-actions">
        <button
          type="button"
          className="secondary-button"
          disabled={isSaving || selectedPhotoIndex === 0}
          onClick={() => onNavigate(selectedPhotoIndex - 1)}
        >
          <span title="Previous">
            <Icon icon={ChevronLeft} />
          </span>
          <span className="visually-hidden">Previous</span>
        </button>
        <button
          type="button"
          className="primary-button"
          disabled={isSaving}
          onClick={saveReview}
        >
          {isSaving ? "Saving..." : "Save review"}
        </button>
        <button
          type="button"
          className="secondary-button"
          disabled={isSaving || selectedPhotoIndex >= totalPhotos - 1}
          onClick={() => onNavigate(selectedPhotoIndex + 1)}
        >
          <span title="Next">
            <Icon icon={ChevronRight} />
          </span>
          <span className="visually-hidden">Next</span>
        </button>
      </div>
    </ModalDialog>
  );
}

function PhotographerGalleryDetailPage() {
  // Async completions belong to this gallery instance, including active uploads.
  const { galleryId } = useParams();
  return <PhotographerGalleryWorkspace key={galleryId} />;
}

export default PhotographerGalleryDetailPage;

function PhotographerGalleryWorkspace() {
  const { galleryId } = useParams();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const [gallery, setGallery] = useState<GalleryDetail | null>(null);
  const [settingsName, setSettingsName] = useState("");

  const [selectionEnabled, setSelectionEnabled] = useState(true);
  const [downloadsEnabled, setDownloadsEnabled] = useState(true);
  const [watermarkEnabled, setWatermarkEnabled] = useState(true);
  const [selectionLimitText, setSelectionLimitText] = useState("");
  const [galleryExpiry, setGalleryExpiry] = useState("");
  const [linkExpiry, setLinkExpiry] = useState("");
  const settingsFeedback = useSuccessFeedback();
  const [isSavingSettings, setIsSavingSettings] = useState(false);
  const [settingsError, setSettingsError] = useState("");
  const [settingsStatus, setSettingsStatus] = useState("");

  useEffect(() => {
    if (!gallery || searchParams.get("created") !== "1") return;
    const heading = document.getElementById("photo-upload-heading");
    heading?.scrollIntoView({ block: "start" });
    heading?.focus({ preventScroll: true });
  }, [gallery, searchParams]);
  const [photos, setPhotos] = useState<PhotoRecord[]>([]);
  const [photoPage, setPhotoPage] = useState(1);
  const [photoFilters, setPhotoFilters] = useState<PhotoFilters>({});
  const [photoTotal, setPhotoTotal] = useState(0);
  const [galleryPhotoCount, setGalleryPhotoCount] = useState(0);
  const [photoLibraryError, setPhotoLibraryError] = useState("");
  const photoLibraryRequest = useRef(0);
  const photoLibraryLock = useRef(false);
  const [selection, setSelection] = useState<StudioSelectedPhoto[]>([]);
  const [feedback, setFeedback] = useState<StudioFeedback[]>([]);
  const [editingRequests, setEditingRequests] = useState<EditingRequestRecord[]>([]);
  const [editingRequestsRefreshing, setEditingRequestsRefreshing] =
    useState(false);
  const [editingRequestsRefreshError, setEditingRequestsRefreshError] =
    useState("");
  const [editingRequestsRefreshStatus, setEditingRequestsRefreshStatus] =
    useState("");
  const [feedbackRefreshing, setFeedbackRefreshing] = useState(false);
  const [feedbackRefreshError, setFeedbackRefreshError] = useState("");
  const [feedbackRefreshStatus, setFeedbackRefreshStatus] = useState("");
  const feedbackRefreshLock = useRef(false);
  // Filters, refresh and paging act on a list, so they appear only once there is
  // a list (or an active filter that may have emptied it).
  const hasSavedPhotoView =
    photos.length > 0 ||
    photoTotal > 0 ||
    photoFilters.selection === "unselected" ||
    Boolean(photoFilters.q) ||
    Boolean(photoFilters.status && photoFilters.status !== "all");

  async function refreshClientFeedback() {
    if (!galleryId || feedbackRefreshLock.current) return;
    feedbackRefreshLock.current = true;
    setFeedbackRefreshing(true);
    setFeedbackRefreshError("");
    setFeedbackRefreshStatus("");
    try {
      const latest = await listStudioFeedback(galleryId);
      setFeedback(latest);
      setFeedbackRefreshStatus(
        "Client feedback refreshed. Receipt does not mark a request completed.",
      );
    } catch {
      setFeedbackRefreshError(
        "Could not check new requests. Existing notes are unchanged. Try again.",
      );
    } finally {
      feedbackRefreshLock.current = false;
      setFeedbackRefreshing(false);
    }
  }
  const [permission, setPermission] = useState<"view" | "view_download">(
    "view_download",
  );
  const [emailedInvitation, setEmailedInvitation] =
    useState<EmailedClientInvitation | null>(null);
  const [isEmailingInvitation, setIsEmailingInvitation] = useState(false);
  const [accessCredentials, setAccessCredentials] =
    useState<GalleryAccessCredentials | null>(null);
  const [hasActiveAccess, setHasActiveAccess] = useState(false);
  const [accessStatus, setAccessStatus] = useState<
    "loading" | "available" | "forbidden" | "error"
  >("loading");
  const [accessError, setAccessError] = useState("");
  const [isIssuingAccess, setIsIssuingAccess] = useState(false);
  const [accessCopyStatus, setAccessCopyStatus] = useState("");
  const [shareNotes, setShareNotes] = useState(0);
  const [clientContact, setClientContact] = useState<ClientRecord | null>(null);
  const [clientContactStatus, setClientContactStatus] = useState<
    "loading" | "ready" | "error"
  >("loading");
  const [error, setError] = useState("");
  const [selectedPhotoIndex, setSelectedPhotoIndex] = useState<number | null>(
    null,
  );
  const [viewingPhotoIndex, setViewingPhotoIndex] = useState<number | null>(
    null,
  );
  const viewingGalleryPhoto =
    viewingPhotoIndex === null ? null : (photos[viewingPhotoIndex] ?? null);
  const galleryViewerGestures = useViewerGestures({
    disabled: viewingPhotoIndex === null,
    resetKey: viewingGalleryPhoto?.photoId ?? "closed",
    onNext: () =>
      setViewingPhotoIndex((current) =>
        current !== null && current < photos.length - 1 ? current + 1 : current,
      ),
    onPrevious: () =>
      setViewingPhotoIndex((current) =>
        current !== null && current > 0 ? current - 1 : current,
      ),
    onClose: () => setViewingPhotoIndex(null),
  });
  const [delivery, setDelivery] = useState<StudioDeliveryDetails | null>(null);
  const [isProcessingDelivery, setIsProcessingDelivery] = useState(false);
  const [selectionActionBusy, setSelectionActionBusy] = useState(false);
  const [deliveryAction, setDeliveryAction] = useState<
    "prepare" | "release" | null
  >(null);
  const [isRefreshingDelivery, setIsRefreshingDelivery] = useState(false);

  const handleApproveSelection = async () => {
    if (!galleryId || selectionActionBusy) return;
    setSelectionActionBusy(true);
    setError("");
    try {
      await approveStudioSelection(galleryId);
      setGallery((current) =>
        current ? { ...current, selectionStatus: "approved" } : current,
      );
    } catch (caughtError) {
      setError(
        caughtError instanceof Error
          ? caughtError.message
          : "The selection could not be approved.",
      );
      throw caughtError;
    } finally {
      setSelectionActionBusy(false);
    }
  };

  const handleSendBackSelection = async (reason: string) => {
    if (!galleryId || selectionActionBusy) return;
    setSelectionActionBusy(true);
    setError("");
    try {
      await sendBackStudioSelection(galleryId, reason);
      setGallery((current) =>
        current ? { ...current, selectionStatus: "sent_back" } : current,
      );
    } catch (caughtError) {
      setError(
        caughtError instanceof Error
          ? caughtError.message
          : "The selection could not be sent back.",
      );
      throw caughtError;
    } finally {
      setSelectionActionBusy(false);
    }
  };

  const handleApproveEditingRequest = async (requestId: string) => {
    if (!galleryId) return;
    const updated = await approveStudioEditingRequest(galleryId, requestId);
    setEditingRequests((current) =>
      current.map((request) =>
        request.id === requestId ? { ...request, ...updated } : request,
      ),
    );
  };

  const handleRejectEditingRequest = async (
    requestId: string,
    reason: string,
  ) => {
    if (!galleryId) return;
    const updated = await rejectStudioEditingRequest(
      galleryId,
      requestId,
      reason,
    );
    setEditingRequests((current) =>
      current.map((request) =>
        request.id === requestId ? { ...request, ...updated } : request,
      ),
    );
  };
  const handleUploadRevision = async (
    requestId: string,
    photoId: string,
    file: File,
  ) => {
    if (!galleryId) return;
    const started = await createRevision(photoId, {
      editingRequestId: requestId,
      mimeType: file.type,
      fileSize: file.size,
    });
    const headers = new Headers(started.upload.headers ?? {});
    headers.set("Content-Type", file.type);
    const uploaded = await fetch(started.upload.url, {
      method: started.upload.method ?? "PUT",
      headers,
      body: file,
    });
    if (!uploaded.ok) {
      throw new Error(
        "The revised photograph could not be uploaded. Please try again.",
      );
    }
    await completeRevision(photoId, started.versionId, requestId);
    setEditingRequestsRefreshStatus(
      "Revision processing. Refresh to check completion.",
    );
  };
  const refreshEditingRequests = async () => {
    if (!galleryId || editingRequestsRefreshing) return;
    setEditingRequestsRefreshing(true);
    setEditingRequestsRefreshError("");
    setEditingRequestsRefreshStatus("");
    try {
      const latest = await listStudioEditingRequests(galleryId);
      setEditingRequests(latest);
      setEditingRequestsRefreshStatus("Editing requests refreshed.");
    } catch {
      setEditingRequestsRefreshError(
        "Could not check new editing requests. Existing requests are unchanged.",
      );
    } finally {
      setEditingRequestsRefreshing(false);
    }
  };
  const [deliveryRefreshError, setDeliveryRefreshError] = useState("");
  const refreshDeliveryStatus = async () => {
    if (!galleryId) return false;
    setIsRefreshingDelivery(true);
    setDeliveryRefreshError("");
    try {
      const updated = await getStudioDelivery(galleryId);
      setDelivery(updated);
      return true;
    } catch {
      setDeliveryRefreshError(
        "Couldn’t check delivery readiness. Your saved reviews are unchanged. Retry before preparing or releasing files.",
      );
      return false;
    } finally {
      setIsRefreshingDelivery(false);
    }
  };

  const [photoUploads, setPhotoUploads] = useState<PhotoUploadItem[]>([]);
  const [isUploadingPhotos, setIsUploadingPhotos] = useState(false);
  const [photoUploadError, setPhotoUploadError] = useState("");
  const [isPublishing, setIsPublishing] = useState(false);
  const [publishError, setPublishError] = useState("");
  const [checkingUploadId, setCheckingUploadId] = useState<string | null>(null);
  const uploadLock = useRef(false);
  const uploadAbort = useRef<AbortController | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const manifest = useMemo(() => browserManifestStore(), []);
  const [savedEntries, setSavedEntries] = useState<ManifestEntry[]>([]);
  const [manifestReady, setManifestReady] = useState(false);
  const [skippedCount, setSkippedCount] = useState(0);
  const [uploadStalled, setUploadStalled] = useState(false);
  useEffect(() => {
    if (!galleryId) return;
    let current = true;
    setManifestReady(false);
    void manifest.load(galleryId).then((entries) => {
      if (!current) return;
      setSavedEntries(entries);
      setManifestReady(true);
    });
    return () => {
      current = false;
    };
  }, [galleryId, manifest]);

  const batchEntries = useMemo(() => {
    const merged = new Map(savedEntries.map((entry) => [entry.key, entry]));
    for (const item of photoUploads) {
      if ((item.status === "failed" && !item.photoId) || item.duplicate) {
        merged.delete(item.key);
        continue;
      }
      const done =
        item.status === "complete" ||
        (item.status === "processing" && !item.error);
      merged.set(item.key, {
        key: item.key,
        name: item.file.name,
        photoId: item.photoId,
        state: done
          ? "done"
          : item.status === "queued" || item.status === "uploading"
            ? "waiting"
            : "problem",
      });
    }
    return [...merged.values()];
  }, [savedEntries, photoUploads]);

  useEffect(() => {
    if (!galleryId || !manifestReady || !batchEntries.length) return;
    if (batchEntries.every((entry) => entry.state === "done"))
      void manifest.clear(galleryId);
    else void manifest.save(galleryId, batchEntries);
  }, [galleryId, manifest, manifestReady, batchEntries]);

  const refusedCount = photoUploads.filter(
    (item) => item.status === "failed" && !item.photoId,
  ).length;
  const uploadCounts: UploadCounts = {
    total: batchEntries.length + refusedCount,
    uploaded: batchEntries.filter((entry) => entry.state === "done").length,
    waiting: batchEntries.filter((entry) => entry.state === "waiting").length,
    problems:
      batchEntries.filter((entry) => entry.state === "problem").length +
      refusedCount,
    skipped:
      skippedCount + photoUploads.filter((item) => item.duplicate).length,
  };

  const publishLock = useRef(false);
  const waitingForPhotos =
    isUploadingPhotos ||
    Boolean(checkingUploadId) ||
    photos.some((photo) => photo.status && photo.status !== "active") ||
    photoUploads.some((item) =>
      ["queued", "uploading", "unconfirmed", "processing"].includes(
        item.status,
      ),
    );

  useEffect(() => {
    if (!isUploadingPhotos && !isPublishing) return;
    const warnBeforeLeaving = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warnBeforeLeaving);
    return () => window.removeEventListener("beforeunload", warnBeforeLeaving);
  }, [isUploadingPhotos, isPublishing]);

  useEffect(
    () => () => {
      photoLibraryRequest.current += 1;
    },
    [],
  );

  useEffect(() => {
    if (!accessCredentials || gallery?.publicationStatus !== "published") {
      setClientContact(null);
      setClientContactStatus("loading");
      return;
    }

    const clientId = String(gallery.clientId ?? "");
    if (!clientId) {
      setClientContact(null);
      setClientContactStatus("error");
      return;
    }

    let isCurrent = true;
    setClientContactStatus("loading");
    void getClient(clientId).then(
      (client) => {
        if (!isCurrent) return;
        setClientContact(client);
        setClientContactStatus("ready");
      },
      () => {
        if (!isCurrent) return;
        setClientContact(null);
        setClientContactStatus("error");
      },
    );
    return () => {
      isCurrent = false;
    };
  }, [accessCredentials, gallery?.clientId, gallery?.publicationStatus]);

  const refreshPhotoLibrary = async (
    targetPage: number,
    isCurrent: () => boolean = () => true,
    filters: PhotoFilters = photoFilters,
  ) => {
    if (!galleryId) return;
    const unfiltered =
      !filters.q &&
      (!filters.status || filters.status === "all") &&
      (!filters.selection || filters.selection === "all");
    const [initial, gallerySummary] = await Promise.all([
      listGalleryPhotos(galleryId, targetPage, STUDIO_PHOTO_PAGE_SIZE, filters),
      unfiltered ? Promise.resolve(null) : listGalleryPhotos(galleryId, 1, 1),
    ]);
    let response = initial;
    const validPage = Math.min(
      targetPage,
      Math.max(1, Math.ceil(response.total / STUDIO_PHOTO_PAGE_SIZE)),
    );
    if (validPage !== targetPage)
      response = await listGalleryPhotos(
        galleryId,
        validPage,
        STUDIO_PHOTO_PAGE_SIZE,
        filters,
      );
    const count = gallerySummary?.total ?? response.total;
    if (!isCurrent()) return;
    setGalleryPhotoCount(count);
    setPhotos(response.items);
    setPhotoPage(validPage);
    setPhotoTotal(response.total);
  };

  async function applyPhotoFilters(filters: PhotoFilters) {
    if (
      photoLibraryLock.current ||
      isUploadingPhotos ||
      isPublishing ||
      checkingUploadId
    )
      return;
    photoLibraryLock.current = true;
    const version = ++photoLibraryRequest.current;
    const isCurrent = () => version === photoLibraryRequest.current;
    setCheckingUploadId("photo-filters");
    setPhotoLibraryError("");
    try {
      await refreshPhotoLibrary(1, isCurrent, filters);
      if (isCurrent()) setPhotoFilters(filters);
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 401) {
        navigate("/photographer/login", { replace: true });
        return;
      }
      if (isCurrent())
        setPhotoLibraryError(
          "Could not apply photo filters. Previous results are unchanged. Try again.",
        );
    } finally {
      if (isCurrent()) setCheckingUploadId(null);
      photoLibraryLock.current = false;
    }
  }

  const runBatch = async (batch: PhotoUploadItem[]) => {
    if (!galleryId) return;
    const controller = new AbortController();
    uploadAbort.current = controller;
    setIsUploadingPhotos(true);
    setUploadStalled(false);
    let acceptedUploads = 0;
    try {
      const result = await runUploads(
        batch,
        apiUploadDeps(galleryId),
        (id, patch) =>
          setPhotoUploads((current) =>
            current.map((item) =>
              item.id === id ? { ...item, ...patch } : item,
            ),
          ),
        controller.signal,
        uploadTuning(),
      );
      acceptedUploads = result.accepted;
      setUploadStalled(result.stalled);
    } finally {
      uploadAbort.current = null;
    }

    try {
      const unfiltered =
        !photoFilters.q &&
        (!photoFilters.status || photoFilters.status === "all");
      const [photoSummary, gallerySummary] = await Promise.all([
        listGalleryPhotos(galleryId, 1, 1, photoFilters),
        unfiltered ? Promise.resolve(null) : listGalleryPhotos(galleryId, 1, 1),
      ]);
      const lastPage =
        acceptedUploads > 0
          ? Math.max(1, Math.ceil(photoSummary.total / STUDIO_PHOTO_PAGE_SIZE))
          : 1;
      const refreshedPhotos = await listGalleryPhotos(
        galleryId,
        lastPage,
        STUDIO_PHOTO_PAGE_SIZE,
        photoFilters,
      );
      setPhotos(refreshedPhotos.items);
      setPhotoPage(lastPage);
      setPhotoTotal(refreshedPhotos.total);
      setGalleryPhotoCount(gallerySummary?.total ?? refreshedPhotos.total);
    } catch (caughtError) {
      setPhotoUploadError(
        caughtError instanceof Error
          ? caughtError.message
          : "Photos uploaded but the gallery could not be refreshed.",
      );
    } finally {
      setIsUploadingPhotos(false);
      uploadLock.current = false;
    }
  };

  const handlePhotoFiles = async (files: FileList | null) => {
    if (
      !galleryId ||
      !gallery ||
      !files?.length ||
      uploadLock.current ||
      isPublishing ||
      checkingUploadId
    )
      return;
    uploadLock.current = true;

    const saved = new Map(savedEntries.map((entry) => [entry.key, entry]));
    let skipped = 0;
    const uploads: PhotoUploadItem[] = [];
    for (const file of Array.from(files)) {
      const key = fileFingerprintKey(file);
      const check = checkUploadFile(file);
      if (!check.ok) {
        uploads.push({
          id: crypto.randomUUID(),
          key,
          file,
          mimeType: file.type,
          status: "failed",
          progress: 0,
          error: check.reason,
        });
        continue;
      }
      const earlier = saved.get(key);
      if (earlier?.state === "done") {
        skipped += 1;
        continue;
      }
      uploads.push({
        id: crypto.randomUUID(),
        key,
        file,
        mimeType: check.mimeType,
        status: "queued",
        progress: 0,
        photoId: earlier?.photoId,
      });
    }
    setSkippedCount(skipped);
    setPhotoUploads((current) => [
      ...current.filter(
        (item) =>
          item.status === "queued" ||
          (item.photoId && item.status !== "complete"),
      ),
      ...uploads,
    ]);
    setPhotoUploadError("");
    await runBatch(uploads);
  };

  const continueUploads = async () => {
    const held = photoUploads.filter((item) => item.status === "queued");
    if (!held.length) {
      fileInput.current?.click();
      return;
    }
    if (uploadLock.current || isPublishing || checkingUploadId) return;
    uploadLock.current = true;
    // Photos the dropped connection left unconfirmed are tried again too: the
    // engine first asks whether they already arrived, so nothing is sent twice.
    const retry = photoUploads.filter(
      (item) =>
        item.status === "unconfirmed" ||
        (item.status === "processing" && Boolean(item.error)),
    );
    const batch = [...held, ...retry].map((item) => ({
      ...item,
      status: "queued" as const,
      error: undefined,
    }));
    const ids = new Set(batch.map((item) => item.id));
    setPhotoUploads((current) =>
      current.map((item) =>
        ids.has(item.id)
          ? { ...item, status: "queued", error: undefined }
          : item,
      ),
    );
    await runBatch(batch);
  };

  const removeWaitingUploads = () => {
    setPhotoUploads((current) =>
      current.filter((item) => item.status !== "queued"),
    );
    setSavedEntries((current) =>
      current.filter((entry) => entry.state !== "waiting"),
    );
    setUploadStalled(false);
  };

  const checkUpload = async (upload: PhotoUploadItem) => {
    if (
      !galleryId ||
      !upload.photoId ||
      checkingUploadId ||
      isUploadingPhotos ||
      isPublishing
    )
      return;
    setCheckingUploadId(upload.id);
    try {
      let status = (await getStudioPhotoStatus(upload.photoId)).status;
      if (status !== "active" && status !== "failed") {
        // This endpoint is idempotent: retry confirmation, never the original upload.
        await completePhotoUpload(upload.photoId);
        status = (await getStudioPhotoStatus(upload.photoId)).status;
      }
      setPhotoUploads((current) =>
        current.map((item) =>
          item.id === upload.id
            ? {
                ...item,
                status:
                  status === "active"
                    ? "complete"
                    : status === "failed"
                      ? "failed"
                      : "processing",
                progress: status === "active" ? 100 : item.progress,
                error:
                  status === "active"
                    ? undefined
                    : status === "failed"
                      ? "This upload needs attention. Its record is kept. Remove it to choose the file again."
                      : "Still preparing this photograph. Check again shortly.",
              }
            : item,
        ),
      );
      await refreshPhotoLibrary(photoPage);
    } catch (caught) {
      setPhotoUploads((current) =>
        current.map((item) =>
          item.id === upload.id
            ? {
                ...item,
                error:
                  caught instanceof Error
                    ? caught.message
                    : "Unable to check this upload. Try again.",
              }
            : item,
        ),
      );
    } finally {
      setCheckingUploadId(null);
    }
  };

  const removeIncompleteUpload = async (upload: PhotoUploadItem) => {
    if (
      !galleryId ||
      !upload.photoId ||
      checkingUploadId ||
      isUploadingPhotos ||
      isPublishing
    )
      return;
    setCheckingUploadId(upload.id);
    setPhotoUploadError("");
    try {
      await deletePhoto(upload.photoId);
      setPhotoUploads((current) =>
        current.map((item) =>
          item.id === upload.id
            ? {
                ...item,
                photoId: undefined,
                status: "failed",
                error: "Upload removed. You can choose the file again.",
              }
            : item,
        ),
      );
      await refreshPhotoLibrary(photoPage);
    } catch (caught) {
      setPhotoUploadError(
        caught instanceof Error
          ? caught.message
          : "Unable to remove this upload. Try again.",
      );
    } finally {
      setCheckingUploadId(null);
    }
  };

  const manageSavedPhotos = async (
    targetPage: number,
    action?: { photo: PhotoRecord; kind: "check" | "remove" },
  ) => {
    if (
      !galleryId ||
      photoLibraryLock.current ||
      isUploadingPhotos ||
      isPublishing ||
      checkingUploadId
    )
      return;
    photoLibraryLock.current = true;
    const request = ++photoLibraryRequest.current;
    const isCurrent = () => request === photoLibraryRequest.current;
    setCheckingUploadId(action?.photo.photoId ?? "photo-page");
    setPhotoLibraryError("");
    try {
      if (action) {
        const { photo, kind } = action;
        if (kind === "remove") {
          await deletePhoto(photo.photoId);
          if (isCurrent())
            setPhotoUploads((current) =>
              current.filter((item) => item.photoId !== photo.photoId),
            );
        } else {
          let { status } = await getStudioPhotoStatus(photo.photoId);
          if (status !== "active" && status !== "failed") {
            await completePhotoUpload(photo.photoId);
            status = (await getStudioPhotoStatus(photo.photoId)).status;
          }
          if (isCurrent())
            setPhotoUploads((current) =>
              current.map((item) =>
                item.photoId === photo.photoId
                  ? {
                      ...item,
                      status:
                        status === "active"
                          ? "complete"
                          : status === "failed"
                            ? "failed"
                            : "processing",
                      error:
                        status === "active"
                          ? undefined
                          : "Check the saved photograph below for its latest status.",
                    }
                  : item,
              ),
            );
        }
      }
      await refreshPhotoLibrary(targetPage, isCurrent);
    } catch (caught) {
      if (isCurrent())
        setPhotoLibraryError(
          caught instanceof Error
            ? caught.message
            : "Unable to update photographs. Try again.",
        );
      if (action && isCurrent()) {
        // Confirmation may have changed the persisted status even if its response failed.
        try {
          await refreshPhotoLibrary(targetPage, isCurrent);
        } catch {
          /* Keep the error and current page for an explicit refresh. */
        }
      }
    } finally {
      if (isCurrent()) {
        setCheckingUploadId(null);
        photoLibraryLock.current = false;
      }
    }
  };

  const handlePublish = async () => {
    if (
      !galleryId ||
      !gallery ||
      publishLock.current ||
      waitingForPhotos ||
      !hasActiveAccess
    )
      return;
    publishLock.current = true;
    setIsPublishing(true);
    setPublishError("");
    try {
      const updated = await publishGallery(galleryId);
      setGallery((current) => ({ ...current, ...updated }));
    } catch (caught) {
      setPublishError(
        caught instanceof Error
          ? caught.message
          : "Unable to publish. Your draft and access credentials are still here.",
      );
    } finally {
      setIsPublishing(false);
      publishLock.current = false;
    }
  };

  const handlePrepareDelivery = async () => {
    if (!galleryId || isProcessingDelivery) return;
    setIsProcessingDelivery(true);
    setDeliveryAction("prepare");
    setError("");
    try {
      setDelivery(await prepareStudioDelivery(galleryId));
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to prepare delivery.",
      );
    } finally {
      setIsProcessingDelivery(false);
      setDeliveryAction(null);
    }
  };

  const handleReleaseDelivery = async () => {
    if (!galleryId || isProcessingDelivery) return;
    setIsProcessingDelivery(true);
    setDeliveryAction("release");
    setError("");
    try {
      const released = await releaseStudioDelivery(galleryId);
      setDelivery(released);
      const nextFilters: PhotoFilters = {
        ...photoFilters,
        selection: "unselected",
      };
      setPhotoFilters(nextFilters);
      try {
        await refreshPhotoLibrary(1, () => true, nextFilters);
      } catch {
        setPhotoLibraryError(
          "Final delivery was released, but unselected photographs could not be refreshed. Use Refresh photographs to try again.",
        );
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to release delivery.",
      );
    } finally {
      setIsProcessingDelivery(false);
      setDeliveryAction(null);
    }
  };

  const retryLoad = useRetryableLoad(
    useCallback(
      async (isCurrent: () => boolean) => {
        if (!galleryId) return;
        photoLibraryRequest.current += 1;
        photoLibraryLock.current = false;
        setCheckingUploadId(null);
        setPhotoUploads([]);
        setPhotoPage(1);
        setPhotoTotal(0);
        setGalleryPhotoCount(0);
        setPhotoLibraryError("");
        setError("");
        setGallery(null);
        setPhotos([]);
        setSelection([]);
        setFeedback([]);
        setDelivery(null);
        setAccessCredentials(null);
        setHasActiveAccess(false);
        setAccessStatus("loading");
        setAccessError("");
        setClientContact(null);
        setClientContactStatus("loading");

        try {
          const me = await getPhotographerMe();
          if (!isCurrent()) return;
          if (!me?.user) {
            navigate("/photographer/login", { replace: true });
            return;
          }

          const [
            galleryResponse,
            photoResponse,
            selectionResponse,
            feedbackResponse,
            editingRequestsResponse,
            deliveryResponse,
            accessResult,
          ] = await Promise.all([
            getGallery(galleryId),
            listGalleryPhotos(galleryId, 1, STUDIO_PHOTO_PAGE_SIZE),
            listSelectedPhotos(galleryId),
            listStudioFeedback(galleryId),
            listStudioEditingRequests(galleryId),
            getStudioDelivery(galleryId).catch((err: unknown) => {
              if (err instanceof ApiError && err.status === 404) return null;
              throw err;
            }),
            getGalleryAccess(galleryId).then(
              (items) => ({ items }),
              (error: unknown) => ({ error }),
            ),
          ]);
          if (!isCurrent()) return;
          setGallery(galleryResponse as GalleryDetail);
          setSettingsName(String(galleryResponse.name ?? ""));
          setSelectionEnabled(galleryResponse.selectionEnabled !== false);
          setDownloadsEnabled(galleryResponse.downloadsEnabled !== false);
          setWatermarkEnabled(galleryResponse.watermarkEnabled !== false);
          setSelectionLimitText(
            galleryResponse.selectionLimit
              ? String(galleryResponse.selectionLimit)
              : "",
          );
          setGalleryExpiry(
            toLocalDateTimeInput(
              typeof galleryResponse.expiresAt === "string"
                ? galleryResponse.expiresAt
                : null,
            ),
          );
          const initialPhotoFilters: PhotoFilters = deliveryResponse?.releasedAt
            ? { selection: "unselected" }
            : {};
          const visiblePhotoResponse = deliveryResponse?.releasedAt
            ? await listGalleryPhotos(
                galleryId,
                1,
                STUDIO_PHOTO_PAGE_SIZE,
                initialPhotoFilters,
              )
            : photoResponse;
          setPhotoFilters(initialPhotoFilters);
          setPhotos(visiblePhotoResponse.items ?? []);
          setPhotoTotal(visiblePhotoResponse.total);
          setGalleryPhotoCount(photoResponse.total);
          setSelection(selectionResponse);
          setFeedback(feedbackResponse);
          setEditingRequests(editingRequestsResponse);
          setDelivery(deliveryResponse);
          if ("items" in accessResult) {
            const now = Date.now();
            const activeAccess = accessResult.items.find(
              (access) =>
                !access.revokedAt &&
                (!access.expiresAt || Date.parse(access.expiresAt) > now),
            );
            setHasActiveAccess(Boolean(activeAccess));
            if (activeAccess) {
              setPermission(activeAccess.permission);
              setLinkExpiry(toLocalDateTimeInput(activeAccess.expiresAt));
            } else {
              setLinkExpiry("");
            }
            setAccessStatus("available");
          } else if (
            accessResult.error instanceof ApiError &&
            accessResult.error.status === 403
          ) {
            setAccessStatus("forbidden");
          } else {
            setAccessStatus("error");
            setAccessError(
              accessResult.error instanceof Error
                ? accessResult.error.message
                : "Unable to check current client access.",
            );
          }
        } catch (caughtError) {
          if (!isCurrent()) return;
          setError(
            caughtError instanceof Error
              ? caughtError.message
              : "Unable to load gallery.",
          );
        }
      },
      [galleryId, navigate],
    ),
  );

  const handleAccessGrant = async () => {
    if (
      !galleryId ||
      !gallery ||
      isIssuingAccess ||
      isPublishing ||
      isUploadingPhotos
    )
      return;

    const expiryDate = linkExpiry ? new Date(linkExpiry) : null;
    if (
      expiryDate &&
      (Number.isNaN(expiryDate.getTime()) || expiryDate <= new Date())
    ) {
      setError("Choose a valid share-link expiry time in the future.");
      return;
    }

    setIsIssuingAccess(true);
    setError("");
    setAccessCopyStatus("");
    try {
      const input = {
        permission,
        expiresAt: expiryDate?.toISOString() ?? null,
      };
      const credentials = hasActiveAccess
        ? await resetGalleryAccess(galleryId, input)
        : await createGalleryAccess(galleryId, input);
      setEmailedInvitation(null);
      setAccessCredentials(credentials);
      setHasActiveAccess(true);
    } catch (caughtError) {
      if (
        caughtError instanceof ApiError &&
        caughtError.status === 409 &&
        caughtError.code === "INVALID_GALLERY_ACCESS"
      ) {
        setHasActiveAccess(true);
        setError("");
        return;
      }
      if (
        caughtError instanceof ApiError &&
        caughtError.status === 404 &&
        caughtError.code === "INVALID_GALLERY_ACCESS"
      ) {
        setHasActiveAccess(false);
        setAccessCredentials(null);
        setError(
          "The previous access grant is no longer active. Issue a new link.",
        );
        return;
      }
      setError(
        caughtError instanceof Error
          ? caughtError.message
          : hasActiveAccess
            ? "Unable to regenerate gallery access."
            : "Unable to create gallery access.",
      );
    } finally {
      setIsIssuingAccess(false);
    }
  };

  const handleEmailInvitation = async () => {
    if (!galleryId || isEmailingInvitation || isIssuingAccess) return;
    setIsEmailingInvitation(true);
    setError("");
    setAccessCopyStatus("");
    try {
      const sent = await emailClientInvitation(galleryId);
      // The emailed link replaced the old one; the pasted-credentials panel is stale.
      setAccessCredentials(null);
      setEmailedInvitation(sent);
    } catch (caughtError) {
      setError(
        caughtError instanceof Error
          ? caughtError.message
          : "The invitation could not be emailed.",
      );
    } finally {
      setIsEmailingInvitation(false);
    }
  };

  // Best effort: the log note must never get in the way of sharing.
  const noteShare = (channel: ShareChannel) => {
    if (!galleryId) return;
    void recordClientLinkShare(galleryId, channel)
      .then(() => setShareNotes((count) => count + 1))
      .catch(() => undefined);
  };

  const canNativeShare =
    typeof navigator !== "undefined" && typeof navigator.share === "function";
  // Shares the link only; the PIN always travels separately.
  const shareNatively = async () => {
    try {
      await navigator.share({
        title: `${String(gallery?.name ?? "Your")} gallery`,
        text: shareMessage,
      });
      noteShare("native_share");
    } catch {
      // Cancelled or unavailable: nothing was shared, so nothing is noted.
    }
  };

  const copyAccessValue = async (value: string, label: string) => {
    try {
      if (!navigator.clipboard?.writeText)
        throw new Error("Clipboard access is unavailable.");
      await navigator.clipboard.writeText(value);
      setAccessCopyStatus(`${label} copied.`);
    } catch {
      setAccessCopyStatus(
        `Copy isn’t available here. Select the ${label.toLowerCase()} above and copy it manually.`,
      );
    }
  };

  if (!galleryId) return <Navigate to="/photographer/galleries" replace />;

  if (!gallery && !error)
    return (
      <main className="page-shell">
        <LoadingScreen label="Loading your gallery…" />
      </main>
    );

  if (!gallery)
    return (
      <main className="page-shell">
        <section className="panel workflow-state">
          <h1>
            {error
              ? "Your gallery couldn’t be loaded."
              : "Loading your gallery…"}
          </h1>
          {error ? (
            <>
              <p className="error-box" role="alert">
                {error}
              </p>
              <button
                className="primary-button"
                type="button"
                onClick={retryLoad}
              >
                Try again
              </button>
            </>
          ) : (
            <output>Checking your photographs and client access.</output>
          )}
          <Link className="secondary-button" to="/photographer/galleries">
            <span title="Back to galleries">
              <Icon icon={ArrowLeft} />
            </span>
            <span>Previous</span>
          </Link>
        </section>
      </main>
    );

  const selectedPhoto =
    selectedPhotoIndex === null
      ? null
      : (selection[selectedPhotoIndex] ?? null);
  const clientAccessUrl = accessCredentials
    ? (accessCredentials.clientAccessUrl ??
      `${window.location.origin}/client/access?galleryId=${encodeURIComponent(galleryId)}#secret=${encodeURIComponent(accessCredentials.secretToken)}`)
    : "";
  const shareMessage = `Hi ${clientContact?.name || "there"}, your gallery "${String(gallery?.name ?? "photos")}" is ready to view: ${clientAccessUrl}`;
  const pinShareMessage = `Your six-digit PIN for "${String(gallery?.name ?? "photos")}": ${accessCredentials?.pin ?? emailedInvitation?.pin ?? ""}`;
  const clientPhone = clientContact?.phone?.trim() ?? "";
  const phoneDigits = clientPhone.replace(/\D/g, "");
  const whatsappLinkHref = phoneDigits
    ? `https://wa.me/${phoneDigits}?text=${encodeURIComponent(shareMessage)}`
    : `https://wa.me/?text=${encodeURIComponent(shareMessage)}`;
  const whatsappPinHref = phoneDigits
    ? `https://wa.me/${phoneDigits}?text=${encodeURIComponent(pinShareMessage)}`
    : `https://wa.me/?text=${encodeURIComponent(pinShareMessage)}`;
  const clientEmail = clientContact?.email?.trim() ?? "";
  const canEmailClient = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clientEmail);
  const invitationPublished = gallery?.publicationStatus === "published";

  async function handleSaveSettings(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = settingsName.trim();
    const limitValue = selectionLimitText.trim()
      ? Number(selectionLimitText)
      : null;
    if (
      limitValue !== null &&
      (!Number.isInteger(limitValue) || limitValue < 1 || limitValue > 10000)
    ) {
      setSettingsError("Package maximum must be a whole number of 1 or more.");
      return;
    }
    if (!name) {
      setSettingsError("Enter a gallery name.");
      setSettingsStatus("");
      return;
    }
    if (!galleryId || !gallery || gallery.archivedAt || isSavingSettings)
      return;

    let expiresAt: string | null = null;
    if (galleryExpiry) {
      const expiryDate = new Date(galleryExpiry);
      if (Number.isNaN(expiryDate.getTime()) || expiryDate <= new Date()) {
        setSettingsError("Choose a valid gallery expiry time in the future.");
        setSettingsStatus("");
        return;
      }
      expiresAt = expiryDate.toISOString();
    }

    settingsFeedback.reset();
    setIsSavingSettings(true);
    setSettingsError("");
    setSettingsStatus("");
    try {
      const updated = await updateGallery(galleryId, {
        name,
        expiresAt,
        selectionEnabled,
        downloadsEnabled,
        watermarkEnabled,
        selectionLimit: limitValue,
      });
      setGallery((current) => ({ ...current, ...updated }));
      setSettingsName(name);
      setSettingsStatus("Gallery settings saved.");
      settingsFeedback.confirm(true);
    } catch (caughtError) {
      setSettingsError(
        caughtError instanceof Error
          ? caughtError.message
          : "Unable to save gallery settings.",
      );
    } finally {
      setIsSavingSettings(false);
    }
  }

  return (
    <main className="page-shell studio-gallery-workspace">
      {searchParams.get("created") === "1" ? (
        <section className="gallery-setup-banner" aria-label="Gallery created">
          <p className="eyebrow">Your private draft</p>
          <h2>Your gallery is created.</h2>
          <p>
            Next, add your photographs. No client access has been issued by
            creating this draft.
          </p>
          <a className="primary-button" href="#photo-upload">
            Add photographs <Icon icon={ArrowDown} size="sm" />
          </a>
        </section>
      ) : null}
      <div className="panel gallery-workspace-shell">
        <div
          id="gallery-top"
          className="panel-header compact-header gallery-workspace-header"
        >
          <button
            type="button"
            className="secondary-button"
            disabled={
              isUploadingPhotos || isPublishing || Boolean(checkingUploadId)
            }
            onClick={() => navigate("/photographer/galleries")}
          >
            <span title="Back to galleries">
              <Icon icon={ArrowLeft} />
            </span>
            <span className="visually-hidden">Back to galleries</span>
          </button>
          <div>
            <h1>{String(gallery?.name ?? "Loading gallery…")}</h1>
          </div>
        </div>

        <nav className="gallery-section-nav" aria-label="Gallery sections">
          <a href="#photo-upload">Photos</a>
          <a href="#client-access">Client access</a>
          {gallery.publicationStatus === "published" ? (
            <a href="#client-feedback">Client activity</a>
          ) : (
            <a href="#gallery-publication">Publish</a>
          )}
          <a href="#gallery-admin">Team and settings</a>
        </nav>

        <GalleryWorkflowOverview
          photoCount={galleryPhotoCount}
          hasAccess={hasActiveAccess && accessStatus === "available"}
          published={gallery.publicationStatus === "published"}
          waitingForPhotos={waitingForPhotos}
          selectionSubmitted={gallery.selectionStatus === "submitted"}
          finalReleased={Boolean(delivery?.releasedAt)}
          preparedForRelease={Boolean(
            delivery &&
              ["preparing", "ready"].includes(delivery.status) &&
              delivery.items.length &&
              delivery.items.every((item) => item.status === "ready"),
          )}
          canManageAccess={accessStatus === "available"}
          hasFreshInvitation={Boolean(accessCredentials)}
        />

        <section
          id="photo-upload"
          className="photo-upload panel"
          aria-labelledby="photo-upload-heading"
        >
          <div className="panel-header compact-header">
            <div>
              <h2
                id="photo-upload-heading"
                tabIndex={-1}
                title="Choose image files to add to this gallery. They appear as each upload finishes processing."
              >
                Add photographs
              </h2>
            </div>
          </div>
          <label className="field photo-upload-picker">
            <Icon icon={ImagePlus} size="xl" />
            <span>Select photos to upload</span>
            <small>
              JPEG, PNG or WebP, up to 50 MB each. Choose as many as you like.
            </small>
            <input
              type="file"
              ref={fileInput}
              accept="image/jpeg,image/png,image/webp"
              multiple
              disabled={
                isUploadingPhotos || isPublishing || Boolean(checkingUploadId)
              }
              onChange={(event) => {
                void handlePhotoFiles(event.currentTarget.files);
                event.currentTarget.value = "";
              }}
            />
          </label>
          {photoUploadError ? (
            <div className="error-box" role="alert">
              {photoUploadError}
            </div>
          ) : null}
          <UploadSummary
            counts={uploadCounts}
            running={isUploadingPhotos}
            stalled={uploadStalled}
            heldInMemory={photoUploads.some((item) => item.status === "queued")}
            disabled={
              isPublishing || Boolean(checkingUploadId) || isUploadingPhotos
            }
            onContinue={() => void continueUploads()}
            onRemove={removeWaitingUploads}
          />
          {photoUploads.some((item) => needsAttention(item)) ? (
            <ul className="list-stack photo-upload-list" aria-live="polite">
              {photoUploads.filter(needsAttention).map((upload) => (
                <li className="list-row photo-upload-row" key={upload.id}>
                  <div className="photo-upload-details">
                    <strong>{upload.file.name}</strong>
                    <small>
                      {upload.status === "queued" ? "Waiting to upload" : null}
                      {upload.status === "uploading"
                        ? `Uploading · ${upload.progress}%`
                        : null}
                      {upload.status === "processing" ||
                      upload.status === "unconfirmed"
                        ? (upload.error ?? "Upload received · preparing photo")
                        : null}
                      {upload.status === "complete" ? "Upload complete" : null}
                      {upload.status === "failed" ? upload.error : null}
                    </small>
                    {upload.status === "uploading" ? (
                      <progress
                        value={upload.progress}
                        max={100}
                        aria-label={`Uploading ${upload.file.name}`}
                      />
                    ) : null}
                  </div>
                  {(upload.status === "processing" ||
                    upload.status === "unconfirmed") &&
                  !isUploadingPhotos ? (
                    <button
                      className="secondary-button"
                      type="button"
                      disabled={Boolean(checkingUploadId) || isPublishing}
                      onClick={() => void checkUpload(upload)}
                    >
                      {checkingUploadId === upload.id
                        ? "Checking…"
                        : "Check upload"}
                    </button>
                  ) : null}
                  {upload.status === "failed" && upload.photoId ? (
                    <button
                      className="secondary-button"
                      type="button"
                      disabled={
                        Boolean(checkingUploadId) ||
                        isUploadingPhotos ||
                        isPublishing
                      }
                      onClick={() => void removeIncompleteUpload(upload)}
                    >
                      {checkingUploadId === upload.id
                        ? "Removing…"
                        : "Remove incomplete upload"}
                    </button>
                  ) : null}
                  <span
                    className={`tag photo-upload-status status-${upload.status}`}
                  >
                    {upload.status === "complete"
                      ? "Complete"
                      : upload.status === "failed"
                        ? "Failed"
                        : upload.status === "unconfirmed"
                          ? "Needs check"
                          : upload.status === "processing"
                            ? "Processing"
                            : upload.status === "uploading"
                              ? "Uploading"
                              : "Queued"}
                  </span>
                </li>
              ))}
            </ul>
          ) : null}
        </section>
        <section
          id="saved-photos"
          tabIndex={-1}
          aria-label={
            photoFilters.selection === "unselected"
              ? "Unselected photographs"
              : "Saved photographs"
          }
          aria-busy={Boolean(checkingUploadId)}
        >
          <h2>
            {photoFilters.selection === "unselected"
              ? "Unselected photographs"
              : "Saved photographs"}
          </h2>
          {hasSavedPhotoView ? (
            <>
              <CollectionControls
                kind="studioPhotos"
                value={photoFilters}
                allowUnselected={Boolean(delivery?.releasedAt)}
                busy={
                  isUploadingPhotos || isPublishing || Boolean(checkingUploadId)
                }
                onApply={(filters) => void applyPhotoFilters(filters)}
              />
              {photoFilters.q ||
              (photoFilters.status && photoFilters.status !== "all") ||
              photoFilters.selection === "unselected" ? (
                <output className="muted" aria-live="polite">
                  {photoTotal}{" "}
                  {photoTotal === 1
                    ? "photograph matches"
                    : "photographs match"}{" "}
                  the current filters.
                </output>
              ) : null}
              {photos.length === 0 &&
              (photoFilters.q ||
                (photoFilters.status && photoFilters.status !== "all") ||
                photoFilters.selection === "unselected") ? (
                <p className="muted">No matching photographs.</p>
              ) : null}
            </>
          ) : null}
          {photoLibraryError ? (
            <p className="error-box" role="alert">
              {photoLibraryError}
            </p>
          ) : null}
          {photoFilters.selection === "unselected" ? (
            <p className="muted">
              These photographs remain in your studio records but are not part
              of the client’s released delivery.
            </p>
          ) : null}
          <StudioPhotoList
            photos={photos}
            emptyMessage={
              photoFilters.selection === "unselected"
                ? "No unselected photographs. Every remaining photograph is part of the final delivery."
                : "No photos have been added to this gallery yet."
            }
            busy={
              isUploadingPhotos || isPublishing || Boolean(checkingUploadId)
            }
            onCheck={(photo) =>
              void manageSavedPhotos(photoPage, { photo, kind: "check" })
            }
            onRemove={(photo) =>
              void manageSavedPhotos(photoPage, { photo, kind: "remove" })
            }
            onOpenPhoto={(photo) => {
              const index = photos.findIndex(
                (item) => item.photoId === photo.photoId,
              );
              if (index >= 0) setViewingPhotoIndex(index);
            }}
          />
          {hasSavedPhotoView ? (
            <>
              <button
                className="secondary-button"
                type="button"
                disabled={
                  isUploadingPhotos || isPublishing || Boolean(checkingUploadId)
                }
                onClick={() => void manageSavedPhotos(photoPage)}
              >
                Refresh photographs
              </button>
              <nav
                className="photo-library-pagination"
                aria-label="Photograph pages"
              >
                {photoTotal > STUDIO_PHOTO_PAGE_SIZE || photoPage > 1 ? (
                  <button
                    className="secondary-button"
                    type="button"
                    disabled={
                      photoPage <= 1 ||
                      isUploadingPhotos ||
                      isPublishing ||
                      Boolean(checkingUploadId)
                    }
                    onClick={() => void manageSavedPhotos(photoPage - 1)}
                  >
                    <span title="Previous">
                      <Icon icon={ChevronLeft} />
                    </span>
                    <span className="visually-hidden">Previous</span>
                  </button>
                ) : null}
                <output>
                  Page {photoPage} of{" "}
                  {Math.max(1, Math.ceil(photoTotal / STUDIO_PHOTO_PAGE_SIZE))}
                </output>
                {photoTotal > STUDIO_PHOTO_PAGE_SIZE || photoPage > 1 ? (
                  <button
                    className="secondary-button"
                    type="button"
                    disabled={
                      photoPage * STUDIO_PHOTO_PAGE_SIZE >= photoTotal ||
                      isUploadingPhotos ||
                      isPublishing ||
                      Boolean(checkingUploadId)
                    }
                    onClick={() => void manageSavedPhotos(photoPage + 1)}
                  >
                    <span title="Next">
                      <Icon icon={ChevronRight} />
                    </span>
                    <span className="visually-hidden">Next</span>
                  </button>
                ) : null}
              </nav>
            </>
          ) : null}
        </section>

        <section
          id="client-access"
          className="share-session"
          aria-label="Client access"
        >
          <div className="panel-header compact-header share-session-header">
            <div>
              <h2>Share this gallery</h2>
              <p className="muted">
                Set access, issue credentials, then send the link and PIN
                separately.
              </p>
            </div>
          </div>
          {accessStatus === "loading" ? (
            <p className="muted">Checking client access…</p>
          ) : null}
          {accessStatus === "forbidden" ? (
            <p className="muted">
              You do not have permission to manage client access for this
              gallery.
            </p>
          ) : null}
          {accessStatus === "error" ? (
            <div className="error-box" role="alert">
              {accessError}
            </div>
          ) : null}
          {accessStatus === "available" ? (
            <div className="share-access-card ui-panel">
              <p className="share-step-label">1 · Set access</p>
              <div className="share-access-grid">
                <label className="field compact-field">
                  <span>What the client can do</span>
                  <select
                    value={permission}
                    disabled={isIssuingAccess}
                    onChange={(event) =>
                      setPermission(
                        event.target.value as "view" | "view_download",
                      )
                    }
                  >
                    <option value="view">View</option>
                    <option value="view_download">View + download</option>
                  </select>
                </label>
                <details className="help-details" open={Boolean(linkExpiry)}>
                  <summary>Link expiry (optional)</summary>
                  <label className="field compact-field">
                    <span>Share link expires (optional)</span>
                    <input
                      type="datetime-local"
                      value={linkExpiry}
                      disabled={isIssuingAccess}
                      onChange={(event) => setLinkExpiry(event.target.value)}
                    />
                    <small className="muted">
                      Leave blank for a link with no separate expiry.
                      Gallery-wide expiry still applies.
                    </small>
                  </label>
                </details>
              </div>
              <div className="share-access-actions">
                <p className="share-step-label">2 · Issue credentials</p>
                <button
                  type="button"
                  className={
                    hasActiveAccess ? "secondary-button" : "primary-button"
                  }
                  disabled={
                    isIssuingAccess || isPublishing || isUploadingPhotos
                  }
                  onClick={handleAccessGrant}
                >
                  {isIssuingAccess
                    ? hasActiveAccess
                      ? "Creating new link…"
                      : "Issuing…"
                    : hasActiveAccess
                      ? "Replace share link"
                      : "Issue access link"}
                </button>
                {hasActiveAccess ? (
                  <button
                    type="button"
                    className="secondary-button"
                    disabled={
                      isEmailingInvitation ||
                      isIssuingAccess ||
                      isPublishing ||
                      isUploadingPhotos
                    }
                    onClick={() => void handleEmailInvitation()}
                  >
                    {isEmailingInvitation
                      ? "Emailing…"
                      : "Email invitation to client"}
                  </button>
                ) : null}
              </div>
            </div>
          ) : null}
          {hasActiveAccess ? (
            <p className="muted">
              Creating a new link replaces the current link and PIN and ends
              existing client sessions. Saved client feedback and selections
              remain. New credentials are shown only once.
            </p>
          ) : null}
          {emailedInvitation ? (
            <div className="panel access-credentials-panel" aria-live="polite">
              <p className="eyebrow">Invitation emailed</p>
              <h2>Link sent to {emailedInvitation.sentTo}</h2>
              <p className="muted">
                The link is in the email. The PIN is not. Send it separately,
                for example by text or WhatsApp. It is shown only now, and the
                previous link and PIN no longer work.
              </p>
              <label className="field access-credential-field">
                <span>Client PIN</span>
                <span className="access-credential-control">
                  <input
                    readOnly
                    value={emailedInvitation.pin}
                    onFocus={(event) => event.currentTarget.select()}
                  />
                  <button
                    type="button"
                    className="secondary-button"
                    onClick={() =>
                      void copyAccessValue(emailedInvitation.pin, "PIN")
                    }
                  >
                    Copy PIN
                  </button>
                  <a
                    className="secondary-button"
                    href={whatsappPinHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    title="Send PIN separately via WhatsApp"
                    onClick={() => noteShare("whatsapp")}
                  >
                    WhatsApp PIN
                  </a>
                </span>
              </label>
              {accessCopyStatus ? (
                <output className="muted" aria-live="polite">
                  {accessCopyStatus}
                </output>
              ) : null}
            </div>
          ) : null}
          {accessCredentials ? (
            <div className="panel access-credentials-panel" aria-live="polite">
              <div className="panel-header compact-header">
                <div>
                  <p className="eyebrow">Share with client</p>
                  <h2 title="Send the link and PIN separately. This PIN is shown only once.">
                    Access issued
                  </h2>
                </div>
              </div>
              <div className="share-credentials-grid">
                <div className="share-credential-card ui-panel">
                  <label className="field access-credential-field">
                    <span>Client access link</span>
                    <input
                      readOnly
                      value={clientAccessUrl}
                      onFocus={(event) => event.currentTarget.select()}
                      aria-label="Client access link"
                    />
                  </label>
                  <div className="share-credential-actions">
                    <button
                      type="button"
                      className="secondary-button"
                      onClick={() => {
                        void copyAccessValue(clientAccessUrl, "Link");
                        noteShare("copy_link");
                      }}
                    >
                      Copy link
                    </button>
                    <a
                      className="secondary-button"
                      href={whatsappLinkHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      title="Share gallery link via WhatsApp (without PIN)"
                      onClick={() => noteShare("whatsapp")}
                    >
                      WhatsApp link
                    </a>
                    {canNativeShare ? (
                      <button
                        type="button"
                        className="secondary-button"
                        onClick={() => void shareNatively()}
                      >
                        Share…
                      </button>
                    ) : null}
                  </div>
                </div>
                <div className="share-credential-card ui-panel">
                  <label className="field access-credential-field">
                    <span title="Send separately from the link for security">
                      Six-digit PIN
                    </span>
                    <input
                      readOnly
                      value={accessCredentials.pin}
                      onFocus={(event) => event.currentTarget.select()}
                      aria-label="Six-digit gallery PIN"
                    />
                  </label>
                  <div className="share-credential-actions">
                    <button
                      type="button"
                      className="secondary-button"
                      onClick={() =>
                        void copyAccessValue(accessCredentials.pin, "PIN")
                      }
                    >
                      Copy PIN
                    </button>
                    <a
                      className="secondary-button"
                      href={whatsappPinHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      title="Send PIN separately via WhatsApp"
                      onClick={() => noteShare("whatsapp")}
                    >
                      WhatsApp PIN
                    </a>
                  </div>
                </div>
              </div>
              <p className="share-security-note">
                3 · Send separately — the link opens the gallery sign-in; the
                PIN is required to enter.
              </p>
              <div className="share-qr">
                <ClientLinkQr
                  url={clientAccessUrl}
                  onShown={() => noteShare("qr_code")}
                />
              </div>
              {accessCopyStatus ? (
                <output className="muted" aria-live="polite">
                  {accessCopyStatus}
                </output>
              ) : null}
              {gallery?.publicationStatus !== "published" ? (
                <output className="muted">
                  Publish gallery to activate link.
                </output>
              ) : null}
              {invitationPublished &&
              clientContactStatus === "ready" &&
              (phoneDigits || canEmailClient) ? (
                <nav className="inline-actions" aria-label="More share options">
                  {phoneDigits ? (
                    <a
                      className="secondary-button"
                      href={`sms:${phoneDigits}?body=${encodeURIComponent(shareMessage)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() => noteShare("text_message")}
                    >
                      Text message
                    </a>
                  ) : null}
                  {canEmailClient ? (
                    <a
                      className="secondary-button"
                      href={`mailto:${encodeURIComponent(clientEmail)}?subject=${encodeURIComponent(`${String(gallery?.name ?? "Photo")} gallery is ready`)}&body=${encodeURIComponent(shareMessage)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() => noteShare("email_draft")}
                    >
                      Email
                    </a>
                  ) : null}
                </nav>
              ) : null}
            </div>
          ) : null}
        </section>

        <section
          className="post-share-overview"
          aria-labelledby="post-share-overview-heading"
        >
          <div className="post-share-overview-header">
            <div>
              <p className="eyebrow">After sharing</p>
              <h2 id="post-share-overview-heading">
                Permissions and access activity
              </h2>
              <p className="muted">
                Review client portfolio permission and see what happened with
                the active gallery link.
              </p>
            </div>
          </div>
          <div className="post-share-overview-grid">
            <PortfolioPermissions galleryId={galleryId} />
            <GalleryAccessSummary
              galleryId={galleryId}
              refreshKey={`${accessCredentials?.id ?? ""}|${emailedInvitation?.accessId ?? ""}|${hasActiveAccess}|${shareNotes}`}
            />
          </div>
        </section>

        <div id="gallery-publication" tabIndex={-1}>
          <GalleryPublicationPanel
            published={gallery.publicationStatus === "published"}
            hasPhotos={galleryPhotoCount > 0}
            hasAccess={hasActiveAccess && accessStatus === "available"}
            busy={isPublishing || isIssuingAccess}
            waitingForPhotos={waitingForPhotos}
            error={publishError}
            onPublish={() => void handlePublish()}
          />
        </div>

        {error ? (
          <div className="error-box" role="alert">
            {error}
          </div>
        ) : null}

        {gallery?.selectionStatus === "submitted" ? (
          <div id="client-selection" tabIndex={-1}>
            <StudioSelectionReview
              submittedAt={gallery.selectionSubmittedAt}
              selection={selection}
              onSelect={setSelectedPhotoIndex}
              onApprove={handleApproveSelection}
              onSendBack={handleSendBackSelection}
              isBusy={selectionActionBusy}
            />
          </div>
        ) : null}

        {gallery.selectionStatus === "submitted" || delivery ? (
          <details
            id="final-delivery"
            className="optional-delivery"
            open={
              gallery.selectionStatus === "submitted" ||
              Boolean(delivery?.releasedAt) ||
              Boolean(delivery?.items.length)
            }
          >
            <summary>Final delivery · optional</summary>
            <StudioDeliverySection
              delivery={delivery}
              isProcessing={isProcessingDelivery}
              processingAction={deliveryAction}
              isRefreshing={isRefreshingDelivery}
              refreshError={deliveryRefreshError}
              onRefresh={() => void refreshDeliveryStatus()}
              onPrepare={() => void handlePrepareDelivery()}
              onRelease={() => void handleReleaseDelivery()}
            />
          </details>
        ) : null}

        <div id="client-feedback" tabIndex={-1}>
          <StudioFeedbackReview
            feedback={feedback}
            onRefresh={() => void refreshClientFeedback()}
            refreshing={feedbackRefreshing}
            error={feedbackRefreshError}
            status={feedbackRefreshStatus}
          />
        </div>

        <StudioEditingRequestReview
          requests={editingRequests}
          onApprove={handleApproveEditingRequest}
          onReject={handleRejectEditingRequest}
          onUploadRevision={handleUploadRevision}
          onRefresh={() => void refreshEditingRequests()}
          refreshing={editingRequestsRefreshing}
          refreshError={editingRequestsRefreshError}
          refreshStatus={editingRequestsRefreshStatus}
        />

        <section
          id="gallery-admin"
          className="gallery-admin"
          aria-labelledby="gallery-admin-title"
        >
          <h2 id="gallery-admin-title">Team and settings</h2>
          <GalleryTeamAccess galleryId={galleryId} />
          <details className="panel gallery-settings-panel">
            <summary className="gallery-settings-summary">
              <span>
                <span className="eyebrow">Gallery settings</span>
                <span className="muted">
                  Name and gallery-wide access expiry
                </span>
              </span>
            </summary>
            <form
              className="gallery-settings-form"
              onChange={() => {
                settingsFeedback.reset();
                setSettingsStatus("");
              }}
              onSubmit={(event) => void handleSaveSettings(event)}
            >
              <div className="settings-group">
                <h3 className="settings-group-title">Details</h3>
                <label className="field">
                  <span>Gallery name</span>
                  <input
                    value={settingsName}
                    onChange={(event) => setSettingsName(event.target.value)}
                    maxLength={200}
                    required
                    disabled={Boolean(gallery?.archivedAt)}
                  />
                </label>
                <label className="field">
                  <span>Gallery expires (optional)</span>
                  <input
                    type="datetime-local"
                    value={galleryExpiry}
                    onChange={(event) => setGalleryExpiry(event.target.value)}
                    disabled={Boolean(gallery?.archivedAt)}
                  />
                  <small className="muted">
                    After this time the client cannot open the gallery, even
                    with a link. Leave blank for no expiry.
                  </small>
                </label>
              </div>
              <fieldset
                className="settings-group gallery-controls"
                disabled={isSavingSettings || Boolean(gallery?.archivedAt)}
              >
                <legend className="settings-group-title">Client actions</legend>
                <div
                  className="settings-choice"
                  title="Off closes selection. Saved choices are kept, and clients can still send notes."
                >
                  <input
                    id="setting-selection"
                    type="checkbox"
                    checked={selectionEnabled}
                    onChange={(event) =>
                      setSelectionEnabled(event.target.checked)
                    }
                  />
                  <div className="settings-choice-text">
                    <label
                      htmlFor="setting-selection"
                      className="settings-choice-label"
                    >
                      Allow photo selection
                    </label>
                  </div>
                </div>
                <div className="settings-choice">
                  <div className="settings-choice-text">
                    <label
                      htmlFor="setting-selection-limit"
                      className="settings-choice-label"
                    >
                      Package maximum (photos)
                    </label>
                    <input
                      id="setting-selection-limit"
                      type="number"
                      inputMode="numeric"
                      min={1}
                      max={10000}
                      placeholder="No limit"
                      value={selectionLimitText}
                      onChange={(event) =>
                        setSelectionLimitText(event.target.value)
                      }
                    />
                  </div>
                </div>
                <div
                  className="settings-choice"
                  title="Off blocks new download links."
                >
                  <input
                    id="setting-downloads"
                    type="checkbox"
                    title="Off blocks new download links."
                    checked={downloadsEnabled}
                    onChange={(event) =>
                      setDownloadsEnabled(event.target.checked)
                    }
                  />
                  <div className="settings-choice-text">
                    <label
                      htmlFor="setting-downloads"
                      className="settings-choice-label"
                    >
                      Allow downloads
                    </label>
                  </div>
                </div>
                <div
                  className="settings-choice"
                  title="Applies a tamper-proof MJ STUDIO watermark to previews and thumbnails."
                >
                  <input
                    id="setting-watermark"
                    type="checkbox"
                    checked={watermarkEnabled}
                    onChange={(event) =>
                      setWatermarkEnabled(event.target.checked)
                    }
                  />
                  <div className="settings-choice-text">
                    <label
                      htmlFor="setting-watermark"
                      className="settings-choice-label"
                    >
                      Tamper-proof watermark
                    </label>
                  </div>
                </div>
              </fieldset>
              {settingsError ? (
                <div className="error-box" role="alert">
                  {settingsError}
                </div>
              ) : null}
              {settingsStatus ? (
                <output className="muted" aria-live="polite">
                  {settingsStatus}
                </output>
              ) : null}
              <div className="settings-actions">
                {!gallery?.archivedAt ? (
                  <ActionButton
                    busy={isSavingSettings}
                    confirmed={settingsFeedback.confirmed === true}
                    successLabel="Settings saved"
                    type="submit"
                    className="primary-button"
                    disabled={isSavingSettings || !settingsName.trim()}
                  >
                    {isSavingSettings ? "Saving settings…" : "Save settings"}
                  </ActionButton>
                ) : (
                  <p className="muted">Archived galleries cannot be edited.</p>
                )}
                <small className="muted">
                  Clients see changes the next time they open the gallery.
                </small>
              </div>
            </form>
          </details>
        </section>

        {selectedPhoto ? (
          <StudioPhotoViewerModal
            key={selectedPhoto.photoId}
            galleryId={galleryId}
            selectedPhoto={selectedPhoto}
            selectedPhotoIndex={selectedPhotoIndex ?? 0}
            totalPhotos={selection.length}
            feedbackList={feedback}
            onClose={() => setSelectedPhotoIndex(null)}
            onNavigate={(index) => setSelectedPhotoIndex(index)}
            onReviewUpdate={async (updated) => {
              setSelection((prev) =>
                prev.map((item) =>
                  item.photoId === updated.photoId
                    ? {
                        ...item,
                        reviewStatus: updated.status,
                        reviewNote: updated.note,
                        reviewedAt: updated.reviewedAt,
                      }
                    : item,
                ),
              );
              if (!(await refreshDeliveryStatus()))
                throw new Error(
                  "Review saved, but delivery readiness could not be refreshed. Close this viewer and use Check delivery status to retry.",
                );
            }}
          />
        ) : null}
        {viewingGalleryPhoto ? (
          <ModalDialog
            className="viewer-backdrop"
            label={`View photograph ${(viewingGalleryPhoto.position ?? 0) + 1}`}
            onRequestClose={() => setViewingPhotoIndex(null)}
          >
            <div className="viewer-panel">
              <div className="viewer-toolbar">
                <div>
                  <span className="viewer-count">
                    {(viewingPhotoIndex ?? 0) + 1} of {photos.length}
                  </span>
                  <span className="muted">
                    {" "}
                    · {viewingGalleryPhoto.filename}
                  </span>
                </div>
                <button
                  type="button"
                  className="viewer-close"
                  onClick={() => setViewingPhotoIndex(null)}
                >
                  <span title="Close">
                    <Icon icon={X} />
                  </span>
                  <span className="visually-hidden">Close</span>
                </button>
              </div>
              <div
                className={`viewer-image-wrap${galleryViewerGestures.zoomed ? " is-zoomed" : ""}`}
                {...galleryViewerGestures.handlers}
              >
                {(viewingGalleryPhoto.preview ??
                viewingGalleryPhoto.thumbnail) ? (
                  <div
                    className="viewer-zoom"
                    style={galleryViewerGestures.imageStyle}
                  >
                    <img
                      src={
                        (
                          viewingGalleryPhoto.preview ??
                          viewingGalleryPhoto.thumbnail
                        )?.url
                      }
                      alt={viewingGalleryPhoto.filename}
                      width={
                        (
                          viewingGalleryPhoto.preview ??
                          viewingGalleryPhoto.thumbnail
                        )?.width
                      }
                      height={
                        (
                          viewingGalleryPhoto.preview ??
                          viewingGalleryPhoto.thumbnail
                        )?.height
                      }
                      draggable={false}
                      className="protected-image"
                      onContextMenu={(event) => event.preventDefault()}
                      onDragStart={(event) => event.preventDefault()}
                    />
                  </div>
                ) : (
                  <div className="viewer-loading">Preview unavailable</div>
                )}
              </div>
              <nav className="viewer-controls" aria-label="Photograph controls">
                <button
                  type="button"
                  className="viewer-nav viewer-nav-previous"
                  disabled={(viewingPhotoIndex ?? 0) <= 0}
                  onClick={() =>
                    setViewingPhotoIndex((current) =>
                      current !== null && current > 0 ? current - 1 : current,
                    )
                  }
                >
                  <span title="Previous">
                    <Icon icon={ChevronLeft} />
                  </span>
                  <span className="visually-hidden">Previous</span>
                </button>
                <button
                  type="button"
                  className="viewer-nav viewer-nav-next"
                  disabled={(viewingPhotoIndex ?? 0) >= photos.length - 1}
                  onClick={() =>
                    setViewingPhotoIndex((current) =>
                      current !== null && current < photos.length - 1
                        ? current + 1
                        : current,
                    )
                  }
                >
                  <span title="Next">
                    <Icon icon={ChevronRight} />
                  </span>
                  <span className="visually-hidden">Next</span>
                </button>
              </nav>
            </div>
          </ModalDialog>
        ) : null}
      </div>
    </main>
  );
}
