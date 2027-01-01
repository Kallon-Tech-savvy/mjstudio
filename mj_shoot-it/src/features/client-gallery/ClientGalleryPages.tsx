import {
  ArrowLeft,
  Check,
  AlertCircle,
  ChevronDown,
  Clock,
  Download,
  Heart,
  Images,
  ListChecks,
  Maximize,
  MessageSquare,
  Minimize,
  Pause,
  Pencil,
  Play,
  RotateCw,
  Send,
  Star,
  Trash2,
  Undo2,
  X,
} from "lucide-react";
import {
  type FormEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { Link, Navigate, useNavigate, useParams } from "react-router-dom";
import { ActionButton } from "@/components/ActionButton";
import { ClientDeliveryStatus } from "@/components/ClientDeliveryStatus";
import { ClientPhotoImage } from "@/components/ClientPhotoImage";
import { CollectionControls } from "@/components/CollectionControls";
import { GalleryJourney } from "@/components/GalleryJourney";
import { LoadingScreen } from "@/components/LoadingScreen";
import { ModalDialog } from "@/components/ModalDialog";
import { PublicInformationLinks } from "@/components/PublicInformationLinks";
import { Icon } from "@/design-system/Icon";
import { PinInput } from "@/design-system/PinInput";
import {
  ApiError,
  type ClientDeliveryResponse,
  type ClientPhoto,
  type ClientPhotoDetail,
  type ClientSelection,
  createGalleryFeedback,
  createPhotoFeedback,
  type EditingRequestRecord,
  createEditingRequest,
  getClientDelivery,
  getClientGallery,
  getClientPhoto,
  getClientSelection,
  listClientPhotos,
  listClientEditingRequests,
  reopenSelection,
  setSelection,
  submitSelection,
  verifyClientAccess,
} from "@/lib/api";
import { clientInvitationSecret } from "@/lib/client-invitation";
import type { ClientPhotoFilters } from "@/lib/collection-filters";
import {
  loadAllClientPhotos,
  loadClientPhotosForIds,
} from "@/lib/load-client-photos";
import { useDeliveryDownloads } from "@/lib/use-delivery-downloads";
import { useRetryableLoad } from "@/lib/use-retryable-load";
import { useSuccessFeedback } from "@/lib/use-success-feedback";
import { PortfolioConsentControl } from "./PortfolioConsentControl";
import { distributeIntoColumns, useColumnCount } from "./photo-wall";
import { usePhotoSwipe } from "./use-photoswipe";

type FeedbackIntent = "gallery" | "enquiry";
type FeedbackSentiment = "positive" | "neutral" | "needs_attention" | null;

const GALLERY_FEEDBACK_MAX_CHARS = 5000;
const ENQUIRY_PREFIX = "New session enquiry: ";
const ENQUIRY_BODY_MAX_CHARS =
  GALLERY_FEEDBACK_MAX_CHARS - ENQUIRY_PREFIX.length;

function formatFeedbackPayload(
  intent: FeedbackIntent,
  rawMessage: string,
  sentiment: FeedbackSentiment,
) {
  const trimmed = rawMessage.trim();
  const body = intent === "enquiry" ? `${ENQUIRY_PREFIX}${trimmed}` : trimmed;
  return sentiment ? `[rating:${sentiment}] ${body}` : body;
}

function ClientAccessPage() {
  useEffect(() => {
    const previous = document.title;
    document.title = "Open your gallery · MJ Shoot_it";
    return () => {
      document.title = previous;
    };
  }, []);
  const navigate = useNavigate();
  const [hasLinkSecret, setHasLinkSecret] = useState(false);
  const accessKeyInput = useRef<HTMLInputElement>(null);
  const accessError = useRef<HTMLDivElement>(null);
  const verifying = useRef(false);
  const active = useRef(true);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  const [secret, setSecret] = useState("");
  const [pin, setPin] = useState("");
  const [error, setError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  useEffect(() => {
    if (error) accessError.current?.focus();
  }, [error]);

  useEffect(() => {
    const fragment = new URLSearchParams(window.location.hash.slice(1));
    const linkSecret = fragment.get("secret");
    if (!linkSecret) return;

    setSecret(linkSecret);
    setHasLinkSecret(true);
    window.history.replaceState(
      null,
      "",
      `${window.location.pathname}${window.location.search}`,
    );
  }, []);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (verifying.current) return;
    verifying.current = true;
    setError("");
    setIsSubmitting(true);

    try {
      const key = clientInvitationSecret(secret);
      const access = await verifyClientAccess({ secret: key, pin });
      if (!active.current || window.location.pathname !== "/client/access")
        return;
      if (!access.authenticated || !access.galleryId)
        throw new Error("Gallery access was not confirmed. Please try again.");
      navigate(`/client/gallery/${encodeURIComponent(access.galleryId)}`, {
        replace: true,
      });
    } catch (caughtError) {
      if (!active.current || window.location.pathname !== "/client/access")
        return;
      setError(
        caughtError instanceof ApiError &&
          caughtError.code === "INVALID_GALLERY_ACCESS"
          ? "This invitation and PIN could not be verified. Reopen your latest private link with its six-digit PIN, or ask your photographer for new access."
          : caughtError instanceof Error
            ? caughtError.message
            : "Gallery access could not be verified.",
      );
    } finally {
      verifying.current = false;
      if (active.current) setIsSubmitting(false);
    }
  };

  return (
    <main className="auth-layout-shell client-access-shell">
      <aside className="auth-layout-visual" aria-hidden="true">
        <div className="brand-logo">
          <img src="/mjstudio.jpg" alt="MJ Shoot_it" />
        </div>
      </aside>
      <section
        className="auth-layout-content"
        aria-label="Client gallery access"
      >
        <div className="panel auth-panel">
          <div className="panel-header">
            <h1>Open gallery</h1>
          </div>

          <form className="stack" onSubmit={handleSubmit}>
            {hasLinkSecret ? (
              <div className="stack">
                <p className="muted">
                  Your private gallery link is ready. Enter the matching PIN to
                  continue.
                </p>
                <button
                  className="secondary-button"
                  type="button"
                  disabled={isSubmitting}
                  onClick={() => {
                    setHasLinkSecret(false);
                    setSecret("");
                    setPin("");
                    setError("");
                    requestAnimationFrame(() =>
                      accessKeyInput.current?.focus(),
                    );
                  }}
                >
                  Use a different gallery link
                </button>
              </div>
            ) : (
              <label className="field">
                <span>Private gallery link</span>
                <input
                  ref={accessKeyInput}
                  value={secret}
                  onChange={(event) => setSecret(event.target.value)}
                  placeholder="Paste private gallery link"
                  title="Paste the complete private link shared with you."
                  autoCapitalize="none"
                  spellCheck={false}
                  required
                />
              </label>
            )}

            <PinInput
              label="Six-digit gallery PIN"
              value={pin}
              onChange={setPin}
            />
            {error ? (
              <div
                ref={accessError}
                className="error-box auth-error-summary"
                role="alert"
                tabIndex={-1}
              >
                {error}
              </div>
            ) : null}

            <button
              className="primary-button"
              type="submit"
              disabled={isSubmitting}
            >
              {isSubmitting ? "Verifying..." : "Open gallery"}
            </button>
          </form>

          <details className="help-details">
            <summary>Need help with your invitation?</summary>
            <p>
              Reopen the latest private invitation and use its matching PIN. You
              can also paste its access key. A gallery ID or photographer
              sign-in does not grant client access. Ask your photographer for a
              new link and PIN if needed.
            </p>
          </details>
          <div className="inline-actions">
            <Link to="/">Return home</Link>
            <Link to="/photographer/login">Photographer sign-in</Link>
          </div>
          <PublicInformationLinks />
        </div>
      </section>
    </main>
  );
}

function DownloadThankYouModal({
  downloaded,
  onClose,
}: {
  downloaded: { photoId: string; filename: string } | null;
  onClose: () => void;
}) {
  if (!downloaded) return null;
  const ua = navigator.userAgent;
  const isIOS =
    /iPad|iPhone|iPod/.test(ua) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const isMac = !isIOS && /Macintosh|Mac OS X/.test(ua);
  const ios = isIOS;
  const mac = isMac;
  return (
    <aside
      className="thank-you-popup confirm-sheet thank-you-sheet panel"
      aria-label="Download started"
      aria-live="polite"
    >
      <p className="eyebrow">Download started</p>
      <h2>
        {ios
          ? "Download started — save to Photos"
          : mac
            ? "Download started — import to Photos"
            : "Thank you for downloading!"}
      </h2>
      <p
        className="muted"
        title="Your photograph is saving directly to your device."
      >
        <strong>{downloaded.filename}</strong>
      </p>
      {ios ? (
        <div className="download-platform-guide">
          <p>
            Safari cannot automatically add a download to the Photos app.
            Use this quick save step:
          </p>
          <ol>
            <li>Open Downloads in Safari, or open Files → Downloads.</li>
            <li>Tap the downloaded photo.</li>
            <li>Tap Share → Save Image.</li>
          </ol>
          <a
            className="secondary-button"
            href="shareddocuments://"
            target="_blank"
            rel="noopener noreferrer"
          >
            Open Files
          </a>
        </div>
      ) : mac ? (
        <div className="download-platform-guide">
          <p>
            Browsers cannot automatically add a download to the Photos app.
            Use this quick import step:
          </p>
          <ol>
            <li>Open Downloads in Finder.</li>
            <li>Drag the downloaded photo into Photos.</li>
            <li>Or in Photos choose File → Import.</li>
          </ol>
        </div>
      ) : null}
      <div className="confirm-actions">
        <button type="button" className="primary-button" onClick={onClose}>
          Continue
        </button>
      </div>
    </aside>
  );
}

function PhotoDownloadButton({
  position,
  disabled,
  busy,
  confirmed,
  onClick,
}: {
  position: number;
  disabled: boolean;
  busy: boolean;
  confirmed: boolean;
  onClick: () => void;
}) {
  return (
    <ActionButton
      busy={busy}
      confirmed={confirmed}
      successLabel="Sent to browser"
      type="button"
      className="photo-download-button"
      disabled={disabled}
      onClick={onClick}
      aria-label={`Download photograph ${position + 1}`}
      aria-describedby="gallery-action-boundary"
    >
      <Icon icon={Download} size="sm" />
      <span className="visually-hidden">
        {busy ? "Preparing…" : "Download"}
      </span>
    </ActionButton>
  );
}

function ClientPhotoViewer({
  galleryId,
  photos,
  photoId,
  selectedPhotoIds,
  actionError,
  selectionSaving,
  selectionConfirmed,
  selectionLocked,
  selectionEnabled = true,
  selectionVisible = true,
  requestChanges = false,
  onSelectToggle,
  onClose,
  onNavigate,
  totalPhotos,
  hasMorePhotos,
  onLoadMore,
  feedback,
  onFeedbackChange,
  canSave = false,
  saveBusy = false,
  saveDisabled = false,
  onSave,
  editingRequests,
  onRequestCreated,
}: {
  galleryId: string;
  photos: ClientPhoto[];
  photoId: string;
  selectedPhotoIds: Set<string>;
  actionError: string;
  selectionSaving: boolean;
  selectionConfirmed: boolean;
  selectionLocked: boolean;
  selectionEnabled?: boolean;
  selectionVisible?: boolean;
  requestChanges?: boolean;
  onSelectToggle: (photoId: string) => void;
  onClose: () => void;
  onNavigate: (photoId: string) => void;
  totalPhotos: number;
  hasMorePhotos: boolean;
  onLoadMore: () => Promise<string | null>;
  feedback: string;
  onFeedbackChange: (value: string) => void;
  canSave?: boolean;
  saveBusy?: boolean;
  saveDisabled?: boolean;
  onSave?: (photoId: string) => void;
  editingRequests: EditingRequestRecord[];
  onRequestCreated: (request: EditingRequestRecord) => void;
}) {
  const [photo, setPhoto] = useState<Awaited<
    ReturnType<typeof getClientPhoto>
  > | null>(null);
  const [error, setError] = useState("");
  const noteFeedback = useSuccessFeedback<string>(photoId);
  const [feedbackError, setFeedbackError] = useState("");
  const [isFeedbackOpen, setIsFeedbackOpen] = useState(requestChanges);
  const [requestType, setRequestType] = useState<"note" | "review" | "retouch">(
    requestChanges ? "retouch" : "note",
  );
  const [isFeedbackSubmitting, setIsFeedbackSubmitting] = useState(false);
  const sendLock = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const [feedbackStatus, setFeedbackStatus] = useState("");
  const currentEditingRequest = [...editingRequests]
    .filter((request) => request.photoId === photoId)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
  const activeEditingRequest =
    currentEditingRequest &&
    (currentEditingRequest.status === "submitted" ||
      currentEditingRequest.status === "approved")
      ? currentEditingRequest
      : null;
  const editingRequestStatus =
    currentEditingRequest?.status === "submitted"
      ? {
          label: "Waiting for photographer",
          tone: "info",
          icon: Clock,
        }
      : currentEditingRequest?.status === "approved"
        ? {
            label: "Request approved · revision in progress",
            tone: "warning",
            icon: Clock,
          }
        : currentEditingRequest?.status === "rejected"
          ? {
              label: currentEditingRequest.decisionNote
                ? `Request declined · ${currentEditingRequest.decisionNote}`
                : "Request declined",
              tone: "danger",
              icon: AlertCircle,
            }
          : currentEditingRequest?.status === "completed"
            ? {
                label: "Change completed · revised photograph ready",
                tone: "success",
                icon: Check,
              }
            : null;

  const isSelected = selectedPhotoIds.has(photoId);
  const detailRequests = useRef(new Map<string, Promise<ClientPhotoDetail>>());
  const loadDetail = useCallback(
    (id: string, fresh = false) => {
      if (fresh) detailRequests.current.delete(id);
      let request = detailRequests.current.get(id);
      if (!request) {
        request = getClientPhoto(galleryId, id);
        detailRequests.current.set(id, request);
        request.catch(() => detailRequests.current.delete(id));
      }
      return request;
    },
    [galleryId],
  );
  const busyRef = useRef(false);
  busyRef.current = isFeedbackSubmitting || selectionSaving;
  const [failedPhotoId, setFailedPhotoId] = useState<string | null>(null);
  const {
    host,
    pswp,
    index: currentIndex,
    retry,
  } = usePhotoSwipe({
    photos,
    startPhotoId: photoId,
    hasMorePhotos,
    loadPreview: async (id, fresh) => (await loadDetail(id, fresh)).preview,
    onImageFailed: setFailedPhotoId,
    onImageRecovered: (id) =>
      setFailedPhotoId((current) => (current === id ? null : current)),
    onLoadMore: () => void onLoadMore(),
    onChange: onNavigate,
    onClose,
    isBusy: () => busyRef.current,
  });
  // biome-ignore lint/correctness/useExhaustiveDependencies: arrows are rebuilt when the slide changes, so the busy state is applied again
  useEffect(() => {
    const busy = isFeedbackSubmitting || selectionSaving;
    for (const button of pswp?.template?.querySelectorAll<HTMLButtonElement>(
      ".pswp__button--arrow, .pswp__button--close, .pswp__button--zoom",
    ) ?? [])
      if (busy) button.setAttribute("aria-disabled", "true");
      else button.removeAttribute("aria-disabled");
    // PhotoSwipe cannot veto a close, so every way of closing is switched off
    // while a choice or note is being sent.
    if (pswp) {
      pswp.options.escKey = !busy;
      pswp.options.closeOnVerticalDrag = !busy;
      pswp.options.pinchToClose = !busy;
      pswp.options.bgClickAction = busy ? false : "close";
    }
  }, [pswp, isFeedbackSubmitting, selectionSaving, currentIndex]);
  const fullscreenSupported =
    typeof document !== "undefined" && document.fullscreenEnabled;
  const [isFullscreen, setIsFullscreen] = useState(false);
  useEffect(() => {
    const sync = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", sync);
    return () => document.removeEventListener("fullscreenchange", sync);
  }, []);
  const thumbStrip = useRef<HTMLDivElement>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: scroll the active thumbnail into view when the slide changes
  useEffect(() => {
    thumbStrip.current
      ?.querySelector<HTMLElement>("[aria-current='true']")
      ?.scrollIntoView?.({ block: "nearest", inline: "center" });
  }, [currentIndex, host]);

  useEffect(() => {
    let active = true;
    setPhoto(null);
    setError("");
    setFeedbackError("");
    setFeedbackStatus("");
    loadDetail(photoId)
      .then((result) => {
        if (active) setPhoto(result);
      })
      .catch((caughtError) => {
        if (active)
          setError(
            caughtError instanceof Error
              ? caughtError.message
              : "Unable to open photograph.",
          );
      });
    return () => {
      active = false;
    };
  }, [photoId, loadDetail]);

  const handlePhotoFeedback = async () => {
    if (!feedback.trim() || sendLock.current || selectionSaving) return;
    sendLock.current = true;
    noteFeedback.reset();
    setIsFeedbackSubmitting(true);
    setFeedbackError("");

    try {
      if (requestType === "retouch") {
        const created = await createEditingRequest(
          galleryId,
          photoId,
          feedback.trim(),
          "retouch",
        );
        onRequestCreated(created);
      } else {
        await createPhotoFeedback(
          galleryId,
          photoId,
          feedback.trim(),
          requestType,
        );
      }
      onFeedbackChange("");
      setIsFeedbackOpen(false);
      noteFeedback.confirm(
        requestType === "note" ? "Note sent" : "Request sent",
      );
      setFeedbackStatus(
        requestType === "note"
          ? "Your note was sent to the photographer."
          : `${requestType === "retouch" ? "Retouch" : "Review"} request sent. Your photographer will review your note; this does not confirm completion.`,
      );
    } catch (caughtError) {
      setFeedbackError(
        caughtError instanceof Error
          ? caughtError.message
          : "Photo feedback could not be submitted.",
      );
    } finally {
      sendLock.current = false;
      setIsFeedbackSubmitting(false);
    }
  };

  if (!host) return null;

  return createPortal(
    <>
      <div className="client-pswp-top">
        <span className="viewer-count">
          {currentIndex + 1} of {totalPhotos}
        </span>
        {photo?.recommended ? (
          <span className="viewer-recommended">
            <Icon icon={Star} size="sm" label="Recommended" />
          </span>
        ) : null}
        {fullscreenSupported ? (
          <button
            type="button"
            className="client-pswp-button"
            aria-label={isFullscreen ? "Exit full screen" : "Full screen"}
            title={isFullscreen ? "Exit full screen" : "Full screen"}
            onClick={() => {
              if (document.fullscreenElement) void document.exitFullscreen();
              else void pswp?.template?.requestFullscreen?.();
            }}
          >
            <Icon icon={isFullscreen ? Minimize : Maximize} />
          </button>
        ) : null}
      </div>

      {error ? (
        <div className="error-box client-pswp-error" role="alert">
          {error}
        </div>
      ) : null}
      {failedPhotoId === photoId && !error ? (
        <div className="client-pswp-failed">
          <span role="alert">This photograph couldn’t be loaded.</span>
          <button
            type="button"
            className="button-ghost"
            onClick={() => retry(photoId)}
          >
            Retry photograph
          </button>
        </div>
      ) : null}

      <div className="client-pswp-bottom">
        <nav
          className="client-pswp-thumbs"
          ref={thumbStrip}
          aria-label="Photograph thumbnails"
        >
          {photos.map((item, itemIndex) => (
            <button
              type="button"
              key={item.photoId}
              className="client-pswp-thumb"
              aria-label={`Go to photograph ${itemIndex + 1}`}
              aria-current={itemIndex === currentIndex ? "true" : undefined}
              disabled={isFeedbackSubmitting || selectionSaving}
              onClick={() => pswp?.goTo(itemIndex)}
            >
              <img
                src={item.thumbnail.url}
                alt=""
                loading="lazy"
                draggable={false}
                className="protected-image"
              />
            </button>
          ))}
        </nav>

        <nav className="viewer-controls" aria-label="Photograph controls">
          {selectionVisible ? (
            <ActionButton
              busy={selectionSaving}
              confirmed={selectionConfirmed}
              type="button"
              className={`viewer-select ${isSelected ? "is-selected" : ""}`}
              onClick={() => onSelectToggle(photoId)}
              aria-pressed={isSelected}
              disabled={
                !photo ||
                isFeedbackSubmitting ||
                selectionSaving ||
                selectionLocked ||
                !selectionEnabled
              }
            >
              <span title={isSelected ? "Selected" : "Select photograph"}>
                <Icon icon={Heart} />
              </span>
              <span className="visually-hidden">
                {!selectionEnabled
                  ? "Selection closed"
                  : selectionLocked
                    ? "Selection sent"
                    : selectionSaving
                      ? "Saving choice…"
                      : isSelected
                        ? "Selected"
                        : "Select photograph"}
              </span>
            </ActionButton>
          ) : null}

          {canSave && onSave ? (
            <ActionButton
              busy={saveBusy}
              type="button"
              className="viewer-save"
              aria-label="Save photograph"
              title="Save photograph"
              onClick={() => onSave(photoId)}
              disabled={
                !photo ||
                saveDisabled ||
                isFeedbackSubmitting ||
                selectionSaving
              }
            >
              <Icon icon={Download} size="sm" />
              <span className="visually-hidden">
                {saveBusy ? "Saving" : "Save photograph"}
              </span>
            </ActionButton>
          ) : null}

          <ActionButton
            busy={isFeedbackSubmitting}
            confirmed={Boolean(noteFeedback.confirmed)}
            type="button"
            className="viewer-feedback-trigger"
            onClick={() => {
              noteFeedback.reset();
              setFeedbackStatus("");
              setIsFeedbackOpen((open) => !open);
            }}
            disabled={!photo || isFeedbackSubmitting || selectionSaving}
            aria-label={
              isFeedbackOpen
                ? "Close note"
                : "Leave a note for your photographer"
            }
          >
            {editingRequestStatus ? (
              <div
                className="editing-request-state"
                data-tone={editingRequestStatus.tone}
                aria-live="polite"
              >
                <Icon icon={editingRequestStatus.icon} size="sm" />
                <span>{editingRequestStatus.label}</span>
              </div>
            ) : null}
            {isFeedbackOpen &&
            (!currentEditingRequest ||
              currentEditingRequest.status === "rejected" ||
              currentEditingRequest.status === "completed") ? (
              <span title="Close note">
                <Icon icon={X} />
              </span>
            ) : (
              <span title="Leave a note for your photographer">
                <Icon icon={MessageSquare} />
              </span>
            )}
          </ActionButton>
        </nav>
      </div>

      <div className="client-pswp-messages">
        {actionError ? (
          <p className="error-box" role="alert">
            {actionError}
          </p>
        ) : null}
        {!selectionEnabled ? (
          <output className="action-feedback" aria-live="polite">
            Your photographer has closed selection. You can still send a photo
            note or request retouching.
          </output>
        ) : null}
        <PortfolioConsentControl galleryId={galleryId} photoId={photoId} />
        {isFeedbackOpen &&
        (!currentEditingRequest ||
          currentEditingRequest.status === "rejected" ||
          currentEditingRequest.status === "completed") ? (
          <form
            className="viewer-feedback"
            onSubmit={(event) => {
              event.preventDefault();
              void handlePhotoFeedback();
            }}
          >
            <label className="field">
              Request type
              <select
                aria-label="Request type"
                value={requestType}
                disabled={isFeedbackSubmitting || selectionSaving}
                onChange={(event) =>
                  setRequestType(
                    event.target.value as "note" | "review" | "retouch",
                  )
                }
              >
                <option value="note">Photo note</option>
                <option value="retouch">Retouch request</option>
                <option value="review">Review question</option>
              </select>
            </label>
            <p className="field-help">
              Describe this photo’s change or question (1–5,000 characters).
              Sending confirms receipt, not completed retouching.
            </p>
            <label className="viewer-feedback-label" htmlFor="photo-feedback">
              Note about this photograph
            </label>
            <textarea
              id="photo-feedback"
              className="viewer-feedback-input"
              value={feedback}
              onChange={(event) => onFeedbackChange(event.target.value)}
              placeholder="Tell your photographer what you'd like changed or reviewed."
              maxLength={5000}
              disabled={isFeedbackSubmitting || selectionSaving}
            />
            {feedbackError ? (
              <div className="viewer-feedback-error" role="alert">
                {feedbackError}
              </div>
            ) : null}
            <div className="viewer-feedback-actions">
              <button
                type="button"
                className="viewer-feedback-cancel"
                onClick={() => {
                  onFeedbackChange("");
                  setIsFeedbackOpen(false);
                }}
                disabled={isFeedbackSubmitting || selectionSaving}
              >
                <span title="Cancel">
                  <Icon icon={X} />
                </span>
                <span className="visually-hidden">Cancel</span>
              </button>
              <ActionButton
                busy={isFeedbackSubmitting}
                type="submit"
                className="viewer-feedback-submit"
                aria-label={
                  requestType === "note" ? "Send note" : "Send request"
                }
                disabled={
                  isFeedbackSubmitting || selectionSaving || !feedback.trim()
                }
              >
                {requestType === "note" ? (
                  <span title="Send note">
                    <Icon icon={Send} />
                  </span>
                ) : (
                  <span title="Send request">
                    <Icon icon={Send} />
                  </span>
                )}
              </ActionButton>
            </div>
          </form>
        ) : null}
        {feedbackStatus ? (
          <output className="action-feedback" aria-live="polite">
            {feedbackStatus}
          </output>
        ) : null}
      </div>
    </>,
    host,
  );
}

function ClientSelectionReviewPage() {
  const { galleryId } = useParams();
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [galleryName, setGalleryName] = useState("Gallery");
  const [selectionEnabled, setSelectionEnabled] = useState(true);
  const [canDownload, setCanDownload] = useState(false);
  const [photos, setPhotos] = useState<ClientPhoto[]>([]);
  const [selectedPhotoIds, setSelectedPhotoIds] = useState<Set<string>>(
    new Set(),
  );
  const [error, setError] = useState("");
  const [removingPhotoId, setRemovingPhotoId] = useState<string | null>(null);
  const [selectionStatus, setSelectionStatus] =
    useState<ClientSelection["status"]>("draft");
  const [selectionLimit, setSelectionLimit] = useState<number | null>(null);
  const [selectionApproved, setSelectionApproved] = useState(false);
  const [selectionSentBackReason, setSelectionSentBackReason] =
    useState<string | null>(null);
  const [deliveryIsReleased, setDeliveryIsReleased] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const retryLoad = useRetryableLoad(
    useCallback(
      async (isCurrent: () => boolean) => {
        if (!galleryId) return;
        setLoading(true);
        setLoadError("");
        try {
          const [gallery, selectionResponse, deliveryResponse] =
            await Promise.all([
              getClientGallery(galleryId),
              getClientSelection(galleryId),
              getClientDelivery(galleryId).catch(() => null),
            ]);

          const selectedIds = new Set(
            selectionResponse.items
              .filter((item) => item.selected)
              .map((item) => item.photoId),
          );

          const loadedPhotos = await loadClientPhotosForIds(
            galleryId,
            selectedIds,
          );
          if (!isCurrent()) return;

          setGalleryName(String(gallery.name ?? "Gallery"));
          setSelectionEnabled(gallery.selectionEnabled !== false);
          setCanDownload(
            gallery.permission === "view_download" &&
              gallery.downloadsEnabled !== false &&
              gallery.deliveryReleased === true,
          );
          setPhotos(loadedPhotos);
          setSelectedPhotoIds(selectedIds);
          setSelectionStatus(selectionResponse.status);
          setSelectionLimit(selectionResponse.selectionLimit ?? null);
          setSelectionApproved(Boolean(selectionResponse.approvedAt));
          setSelectionSentBackReason(
            selectionResponse.sentBackReason ?? null,
          );
          setDeliveryIsReleased(Boolean(deliveryResponse?.isReleased));
        } catch (caughtError) {
          if (isCurrent())
            setLoadError(
              caughtError instanceof Error
                ? caughtError.message
                : "Unable to load your selection.",
            );
        } finally {
          if (isCurrent()) setLoading(false);
        }
      },
      [galleryId],
    ),
  );

  const downloads = useDeliveryDownloads(
    galleryId,
    photos.map((photo) => ({
      id: photo.photoId,
      photoId: photo.photoId,
      position: photo.position,
      filename: photo.filename ?? `photograph-${photo.position + 1}`,
    })),
    canDownload,
  );

  const selectionFinalLocked =
    deliveryIsReleased && selectionStatus === "submitted";

  const handleRemove = async (photoId: string) => {
    if (
      !galleryId ||
      removingPhotoId ||
      isSubmitting ||
      loading ||
      loadError ||
      selectionFinalLocked ||
      !selectionEnabled
    )
      return;

    const previous = new Set(selectedPhotoIds);
    setSelectedPhotoIds((current) => {
      const next = new Set(current);
      next.delete(photoId);
      return next;
    });
    setRemovingPhotoId(photoId);
    setError("");

    try {
      await setSelection(galleryId, photoId, false);
    } catch (caughtError) {
      if (
        caughtError instanceof ApiError &&
        caughtError.code === "SELECTION_DISABLED"
      )
        setSelectionEnabled(false);
      setSelectedPhotoIds(previous);
      setError(
        caughtError instanceof Error
          ? caughtError.message
          : "This photograph could not be removed from your selection.",
      );
    } finally {
      setRemovingPhotoId(null);
    }
  };

  const overPackage =
    selectionLimit !== null && selectedPhotoIds.size > selectionLimit;

  const handleReopen = async () => {
    if (!galleryId || isSubmitting) return;
    setIsSubmitting(true);
    setError("");
    try {
      await reopenSelection(galleryId);
      setSelectionStatus("draft");
    } catch (caughtError) {
      if (
        caughtError instanceof ApiError &&
        caughtError.code === "SELECTION_APPROVED"
      )
        setSelectionApproved(true);
      setError(
        caughtError instanceof Error
          ? caughtError.message
          : "Your selection could not be reopened.",
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSubmit = async () => {
    if (
      !galleryId ||
      isSubmitting ||
      overPackage ||
      removingPhotoId ||
      loading ||
      loadError ||
      selectedPhotoIds.size === 0 ||
      selectionFinalLocked ||
      !selectionEnabled
    )
      return;

    setIsSubmitting(true);
    setError("");

    try {
      await submitSelection(galleryId);
      navigate(`/client/gallery/${galleryId}/complete`, { replace: true });
    } catch (caughtError) {
      if (
        caughtError instanceof ApiError &&
        caughtError.code === "SELECTION_DISABLED"
      )
        setSelectionEnabled(false);
      setError(
        caughtError instanceof Error
          ? caughtError.message
          : "Your selection could not be submitted.",
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!galleryId) return <Navigate to="/client/access" replace />;

  if (loading)
    return (
      <main className="page-shell client-gallery-shell">
        <LoadingScreen label="Loading your shortlist…" />
      </main>
    );

  if (loadError)
    return (
      <main className="page-shell client-gallery-shell">
        <section className="panel workflow-state">
          <h1>Your shortlist couldn’t be loaded.</h1>
          {loadError ? (
            <>
              <p className="error-box" role="alert">
                {loadError}
              </p>
              <button
                className="primary-button"
                type="button"
                onClick={retryLoad}
              >
                <span title="Try again">
                  <Icon icon={RotateCw} />
                </span>
                <span className="visually-hidden">Try again</span>
              </button>
            </>
          ) : (
            <output>Please wait while we check your saved choices.</output>
          )}
        </section>
      </main>
    );

  const selectedPhotos = photos.filter((photo) =>
    selectedPhotoIds.has(photo.photoId),
  );

  return (
    <main className="page-shell client-gallery-shell">
      <div className="client-gallery selection-review-page">
        <GalleryJourney
          stage={selectionStatus === "submitted" ? "waiting" : "review"}
        />
        <header className="gallery-header">
          <div>
            <p className="eyebrow">Your shortlist</p>
            <h1>{galleryName}</h1>
            <p className="gallery-intro">
              {selectionStatus === "sent_back"
                ? selectionSentBackReason
                  ? `Your photographer sent your picks back: ${selectionSentBackReason}`
                  : "Your photographer sent your picks back. Revise your choices and send them again."
                : selectionStatus === "submitted"
                ? selectionApproved
                  ? "Your photographer approved your choices. Talk to your photographer if you need to change them."
                  : "Your choices have been sent. You can change them until your photographer approves."
                : "A final look before sending. Remove photos or go back to add more."}
            </p>
          </div>
          {removingPhotoId || isSubmitting ? (
            <span className="muted">Saving your choices…</span>
          ) : (
            <Link
              to={`/client/gallery/${galleryId}`}
              className="secondary-button"
            >
              <span title="Back to photographs">
                <Icon icon={ArrowLeft} />
              </span>
              <span className="visually-hidden">Back to photographs</span>
            </Link>
          )}
        </header>

        {error ? (
          <div className="error-box" role="alert">
            {error}
          </div>
        ) : null}

        <p id="gallery-action-boundary" className="field-help">
          {canDownload
            ? "Save photos with the download icon, or send your selection for review. Saving doesn’t submit it."
            : "Downloads aren’t available here. You can still send choices when selection is open."}
        </p>
        {!selectionEnabled ? (
          <output className="action-feedback" aria-live="polite">
            Selection is closed by your photographer. Your saved choices are
            preserved. Return to the gallery to download permitted photos or
            send a retouch note.
          </output>
        ) : null}
        {downloads.error ? (
          <p role="alert" className="error-box">
            {downloads.error}
          </p>
        ) : null}
        {downloads.hasAttempted ? (
          <output className="action-feedback" aria-live="polite">
            {downloads.completedCount}{" "}
            {downloads.completedCount === 1 ? "file" : "files"} handed to your
            browser. Check your browser to confirm they saved.
          </output>
        ) : null}
        <div className="gallery-summary" aria-live="polite">
          <strong>
            {selectionLimit !== null
              ? `${selectedPhotoIds.size} of ${selectionLimit} selected`
              : `${selectedPhotoIds.size} selected`}
          </strong>
          <span>
            {removingPhotoId
              ? "Saving your change…"
              : isSubmitting
                ? "Sending your choices…"
                : "Ready when you are"}
          </span>
        </div>

        {selectedPhotos.length === 0 ? (
          <section className="empty-state panel">
            <h2>Your shortlist is empty</h2>
            <p>
              Browse the gallery and select the photographs you’d like your
              photographer to focus on.
            </p>
            <Link
              to={`/client/gallery/${galleryId}`}
              className="primary-button"
            >
              <span title="Choose photographs">
                <Icon icon={Images} />
              </span>
              <span className="visually-hidden">Choose photographs</span>
            </Link>
          </section>
        ) : (
          <div className="photo-grid client-photo-grid">
            {selectedPhotos.map((photo) => (
              <article
                key={photo.photoId}
                className="photo-card panel is-selected"
              >
                <div className="photo-thumb">
                  <ClientPhotoImage
                    key={`${galleryId}:${photo.photoId}:${photo.thumbnail.url}`}
                    galleryId={galleryId}
                    photoId={photo.photoId}
                    representation={photo.thumbnail}
                    variant="thumbnail"
                    alt={`Selected photograph ${photo.position + 1}`}
                    loading="lazy"
                  />
                  <span className="photo-selected-badge">
                    <Icon icon={Check} size="xs" />
                    Selected
                  </span>
                </div>
                <PhotoDownloadButton
                  position={photo.position}
                  disabled={
                    !canDownload ||
                    downloads.busy ||
                    downloads.blocked ||
                    downloads.secondsUntilRetry > 0
                  }
                  busy={downloads.downloadingPhotoId === photo.photoId}
                  confirmed={downloads.recentlyHandedPhotoId === photo.photoId}
                  onClick={() => void downloads.downloadSingle(photo.photoId)}
                />
                <button
                  type="button"
                  className="photo-select-button is-selected"
                  onClick={() => void handleRemove(photo.photoId)}
                  disabled={
                    Boolean(removingPhotoId) ||
                    isSubmitting ||
                    selectionFinalLocked ||
                    selectionStatus === "submitted" ||
                    !selectionEnabled
                  }
                  aria-label={`Remove photograph ${photo.position + 1} from your selection`}
                >
                  <Icon icon={Trash2} />
                  <span className="visually-hidden">
                    {removingPhotoId === photo.photoId ? "Removing…" : "Remove"}
                  </span>
                </button>
              </article>
            ))}
          </div>
        )}

        <div className="selection-review-actions">
          {selectionFinalLocked ? (
            <output className="muted" aria-live="polite">
              Final photographs released. Selection is locked.
            </output>
          ) : (
            <>
              {overPackage ? (
                <p className="error-box" role="alert">
                  Your package includes {selectionLimit}{" "}
                  {selectionLimit === 1 ? "photo" : "photos"}. Remove{" "}
                  {selectedPhotoIds.size - (selectionLimit ?? 0)} to send, or
                  talk to your photographer to choose more.
                </p>
              ) : (
                <p className="muted">
                  {selectionStatus === "sent_back"
                    ? selectionSentBackReason
                      ? `Your photographer sent your picks back: ${selectionSentBackReason}`
                      : "Your photographer sent your picks back."
                    : selectionStatus === "submitted"
                    ? "Sent. You can still change your choices until your photographer approves them."
                    : "Check your favourites before you send. You can change them until your photographer approves."}
                </p>
              )}
              {(selectionStatus === "submitted" && !selectionApproved) ||
              selectionStatus === "sent_back" ? (
                <button
                  type="button"
                  className="secondary-button"
                  disabled={isSubmitting}
                  onClick={() => void handleReopen()}
                >
                  <span title="Change my choices">
                    <Icon icon={Pencil} />
                  </span>
                  <span className="visually-hidden">Change my choices</span>
                </button>
              ) : null}
              {selectionStatus === "draft" ? (
                <button
                  type="button"
                  className="primary-button"
                  onClick={() => void handleSubmit()}
                  disabled={
                    isSubmitting ||
                    Boolean(removingPhotoId) ||
                    selectedPhotoIds.size === 0 ||
                    overPackage ||
                    !selectionEnabled
                  }
                >
                  <Icon icon={Send} />
                  <span className="visually-hidden">
                    {isSubmitting ? "Sending…" : "Send to photographer"}
                  </span>
                </button>
              ) : null}
            </>
          )}
        </div>
      </div>
      <DownloadThankYouModal
        downloaded={downloads.lastDownloadedPhoto}
        onClose={downloads.dismissThankYou}
      />
    </main>
  );
}

function ClientSelectionCompletionPage() {
  const { galleryId } = useParams();
  const navigate = useNavigate();
  const [galleryName, setGalleryName] = useState("Gallery");
  const [selectedCount, setSelectedCount] = useState(0);
  const [voterCount, setVoterCount] = useState<number | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitted, setIsSubmitted] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const load = async () => {
      if (!galleryId) return;

      try {
        const [gallery, selection] = await Promise.all([
          getClientGallery(galleryId),
          getClientSelection(galleryId),
        ]);

        setGalleryName(String(gallery.name ?? "Gallery"));

        if (selection.status !== "submitted") {
          navigate(`/client/gallery/${galleryId}/selection`, { replace: true });
          return;
        }

        setSelectedCount(
          selection.items.filter((item) => item.selected).length,
        );
        setVoterCount(
          typeof selection.voterCount === "number" ? selection.voterCount : 1,
        );
        setIsSubmitted(true);
      } catch (caughtError) {
        setError(
          caughtError instanceof Error
            ? caughtError.message
            : "We couldn't confirm your submission.",
        );
      } finally {
        setIsLoading(false);
      }
    };

    void load();
  }, [galleryId, navigate]);

  if (!galleryId) return <Navigate to="/client/access" replace />;

  if (isLoading) {
    return (
      <main className="page-shell client-gallery-shell">
        <div className="client-completion-page">
          <p className="eyebrow">Your photographs</p>
          <p className="muted">Checking your submission…</p>
        </div>
      </main>
    );
  }

  if (error) {
    return (
      <main className="page-shell client-gallery-shell">
        <div className="client-completion-page">
          <p className="eyebrow">Your photographs</p>
          <h1>We couldn't confirm that just yet.</h1>
          <p className="gallery-intro">{error}</p>
          <Link
            to={`/client/gallery/${galleryId}/selection`}
            className="primary-button"
          >
            <span title="Return to selection">
              <Icon icon={ArrowLeft} />
            </span>
            <span className="visually-hidden">Return to selection</span>
          </Link>
        </div>
      </main>
    );
  }

  if (!isSubmitted) return null;

  return (
    <main className="page-shell client-gallery-shell">
      <div className="client-completion-page">
        <p className="eyebrow">Selection sent</p>
        <h1>You're all set.</h1>
        <p className="completion-lead">
          {selectedCount} {selectedCount === 1 ? "photo" : "photos"} ·{" "}
          <strong>{galleryName}</strong>
        </p>
        {voterCount !== null ? (
          <output className="action-feedback" aria-live="polite">
            {voterCount} {voterCount === 1 ? "voter" : "voters"}
          </output>
        ) : null}

        <div className="completion-actions">
          <Link to={`/client/gallery/${galleryId}`} className="primary-button">
            <span title="Return to gallery">
              <Icon icon={ArrowLeft} />
            </span>
            <span className="visually-hidden">Return to gallery</span>
          </Link>
        </div>
      </div>
    </main>
  );
}

function ClientDeliveryPage() {
  const { galleryId } = useParams();
  return <ClientDeliveryWorkspace key={galleryId} />;
}

function ClientDeliveryWorkspace() {
  const { galleryId } = useParams();
  const [delivery, setDelivery] = useState<ClientDeliveryResponse | null>(null);
  const [photos, setPhotos] = useState<ClientPhoto[]>([]);
  const [galleryName, setGalleryName] = useState("Gallery");
  const [canDownload, setCanDownload] = useState(false);
  const [downloadPaused, setDownloadPaused] = useState(false);
  const [downloadIds, setDownloadIds] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const downloads = useDeliveryDownloads(
    galleryId,
    delivery?.items ?? [],
    canDownload,
  );
  const [loadError, setLoadError] = useState("");

  const retryLoad = useRetryableLoad(
    useCallback(
      async (isCurrent: () => boolean) => {
        if (!galleryId) return;
        setLoading(true);
        setLoadError("");
        setCanDownload(false);
        try {
          const [galleryRes, deliveryRes, selectionRes] = await Promise.all([
            getClientGallery(galleryId),
            getClientDelivery(galleryId),
            getClientSelection(galleryId).catch(() => null),
          ]);
          const loadedPhotos =
            deliveryRes.items.length > 0
              ? await loadClientPhotosForIds(
                  galleryId,
                  new Set(deliveryRes.items.map((item) => item.photoId)),
                )
              : [];
          if (!isCurrent()) return;
          setGalleryName(String(galleryRes.name ?? "Gallery"));
          setCanDownload(
            galleryRes.permission === "view_download" &&
              galleryRes.downloadsEnabled !== false &&
              galleryRes.deliveryReleased === true,
          );
          setDownloadPaused(galleryRes.downloadsEnabled === false);
          setDelivery(deliveryRes);
          const favourites = new Set(
            selectionRes?.items
              ?.filter((item) => item.selected)
              .map((item) => item.photoId) ?? [],
          );
          setDownloadIds(
            new Set(
              deliveryRes.items
                .filter((item) => favourites.has(item.photoId))
                .map((item) => item.photoId),
            ),
          );
          setPhotos(loadedPhotos);
        } catch (err) {
          if (isCurrent())
            setLoadError(
              err instanceof Error ? err.message : "Unable to load delivery.",
            );
        } finally {
          if (isCurrent()) setLoading(false);
        }
      },
      [galleryId],
    ),
  );

  if (!galleryId) return <Navigate to="/client/access" replace />;

  if (loading) {
    return (
      <main className="page-shell client-delivery-shell">
        <LoadingScreen label="Loading your delivered photographs…" />
      </main>
    );
  }

  if (loadError) {
    return (
      <main className="page-shell client-delivery-shell">
        <section className="panel workflow-state">
          <p className="eyebrow">{galleryName}</p>
          <h1>Your delivery couldn’t be loaded.</h1>
          <p className="error-box" role="alert">
            {loadError}
          </p>
          <div className="confirm-actions">
            <button
              className="primary-button icon-only-button"
              type="button"
              onClick={retryLoad}
              aria-label="Try again"
              title="Try again"
            >
              <Icon icon={RotateCw} />
            </button>
            <Link
              className="secondary-button icon-only-button"
              to={`/client/gallery/${galleryId}`}
              aria-label="Return to gallery"
              title="Return to gallery"
            >
              <Icon icon={ArrowLeft} />
            </Link>
          </div>
        </section>
      </main>
    );
  }

  if (!delivery || delivery.items.length === 0) {
    return (
      <main className="page-shell client-delivery-shell">
        <section className="panel empty-state delivery-empty-state">
          <p className="eyebrow">{galleryName}</p>
          <h1>Photographs are being prepared</h1>
          <p className="muted">
            Your final set isn’t published yet. Uploads will appear here as soon
            as they’re ready.
          </p>
          <p id="delivery-wait-help" className="field-help">
            {canDownload
              ? "Downloads are enabled for this gallery."
              : "View-only invitation. Ask your photographer for download access if needed."}
          </p>
          <div className="confirm-actions">
            <button
              type="button"
              className="primary-button icon-only-button"
              disabled
              aria-label="Download unavailable yet"
              title="Download unavailable yet"
              aria-describedby="delivery-wait-help"
            >
              <Icon icon={Download} size="sm" />
            </button>
            <Link
              to={`/client/gallery/${galleryId}`}
              className="secondary-button icon-only-button"
              aria-label="Return to gallery"
              title="Return to gallery"
            >
              <Icon icon={ArrowLeft} />
            </Link>
          </div>
        </section>
      </main>
    );
  }

  const deliveredItems = delivery.items.map((item) => {
    const match = photos.find((p) => p.photoId === item.photoId);
    return {
      ...item,
      preview: match?.thumbnail,
    };
  });

  const isDownloadLocked =
    !canDownload ||
    downloads.busy ||
    downloads.blocked ||
    downloads.secondsUntilRetry > 0;

  const releaseDateLabel = delivery.releasedAt
    ? new Date(delivery.releasedAt).toLocaleDateString()
    : delivery.isReleased
      ? "recently"
      : "";

  return (
    <main className="page-shell client-delivery-shell">
      <div className="panel delivery-panel">
        {delivery.isReleased ? (
          <GalleryJourney stage="delivery" />
        ) : (
          <p className="eyebrow">Ready uploads · Optional final review</p>
        )}

        <header className="panel-header compact-header delivery-header">
          <div className="delivery-title-group">
            <p className="eyebrow">{galleryName}</p>
            <h1>
              {delivery.isReleased
                ? "Your Final Photographs"
                : "Your Photographs"}
            </h1>
            <p className="muted delivery-meta-line">
              <span>{deliveredItems.length} photographs</span>
              {releaseDateLabel ? (
                <>
                  <span aria-hidden="true">·</span>
                  <span>
                    {delivery.isReleased
                      ? `Released ${releaseDateLabel}`
                      : `Available ${releaseDateLabel}`}
                  </span>
                </>
              ) : null}
            </p>
          </div>

          <div className="client-delivery-actions">
            <Link
              to={`/client/gallery/${galleryId}`}
              className="secondary-button icon-only-button"
              aria-label="Back to gallery"
              title="Back to gallery"
            >
              <Icon icon={ArrowLeft} />
            </Link>

            {canDownload ? (
              <button
                type="button"
                className="secondary-button"
                disabled={isDownloadLocked || downloadIds.size === 0}
                aria-label={`Save ${downloadIds.size} selected`}
                title={`Save ${downloadIds.size} selected`}
                onClick={() => void downloads.downloadSelected(downloadIds)}
              >
                <Icon icon={Download} size="sm" />
                <span>{downloadIds.size}</span>
              </button>
            ) : null}

            {canDownload && deliveredItems.length > 0 ? (
              <button
                type="button"
                className="primary-button icon-only-button"
                onClick={() => void downloads.downloadAll()}
                aria-label={
                  downloads.busy
                    ? "Preparing"
                    : downloads.completedCount === delivery.items.length
                      ? "Save all again"
                      : downloads.hasAttempted
                        ? "Resume saving"
                        : "Save all"
                }
                title={
                  downloads.completedCount === delivery.items.length
                    ? "Save all again"
                    : downloads.hasAttempted
                      ? "Resume saving"
                      : "Save all"
                }
                disabled={isDownloadLocked}
              >
                <Icon
                  icon={
                    downloads.hasAttempted &&
                    downloads.completedCount < delivery.items.length
                      ? Play
                      : Download
                  }
                  size="sm"
                />
              </button>
            ) : null}
          </div>
        </header>

        {(downloads.busy ||
          downloads.error ||
          downloads.hasAttempted ||
          downloads.secondsUntilRetry > 0 ||
          !canDownload) && (
          <div className="delivery-status-strip">
            {downloads.error ? (
              <div className="error-box" role="alert">
                {downloads.error}
              </div>
            ) : null}

            {!canDownload ? (
              <output className="muted" aria-live="polite">
                {downloadPaused
                  ? "Downloads are paused. You can still inspect photographs and leave notes."
                  : "View-only link. Contact the studio if you need download access."}
              </output>
            ) : null}

            {downloads.hasAttempted || downloads.busy ? (
              <div className="delivery-progress-row">
                <output aria-label="Download progress" aria-live="polite">
                  {downloads.completedCount} / {delivery.items.length} saved
                </output>
                {downloads.busy ? (
                  <button
                    className="secondary-button icon-only-button"
                    type="button"
                    aria-label="Pause saving"
                    title="Pause saving"
                    onClick={downloads.pause}
                  >
                    <Icon icon={Pause} size="sm" />
                  </button>
                ) : null}
              </div>
            ) : null}

            {downloads.secondsUntilRetry > 0 ? (
              <p
                className="muted"
                role="timer"
                aria-label="Download retry countdown"
                aria-live="off"
              >
                Retry in {downloads.secondsUntilRetry}s
              </p>
            ) : null}

            {canDownload && deliveredItems.length > 1 ? (
              <p className="field-help">
                Files save individually (never as a ZIP). Keep this tab open
                until your browser finishes.
              </p>
            ) : null}
          </div>
        )}

        <div className="photo-grid client-delivery-grid">
          {deliveredItems.map((item) => {
            const isChecked = downloadIds.has(item.photoId);
            const aspect =
              item.preview && item.preview.width > 0 && item.preview.height > 0
                ? `${item.preview.width} / ${item.preview.height}`
                : "4 / 3";

            return (
              <article
                key={item.id}
                className={`photo-card client-delivery-card${isChecked ? " is-selected" : ""}`}
              >
                <div className="photo-thumb" style={{ aspectRatio: aspect }}>
                  {item.preview ? (
                    <ClientPhotoImage
                      key={`${galleryId}:${item.photoId}:${item.preview.url}`}
                      galleryId={galleryId}
                      photoId={item.photoId}
                      representation={item.preview}
                      variant="preview"
                      alt={item.filename}
                      loading="lazy"
                    />
                  ) : (
                    <div className="photo-placeholder">{item.filename}</div>
                  )}
                </div>

                <div className="photo-meta client-delivery-meta">
                  <div className="delivery-card-title">
                    <strong>#{item.position + 1}</strong>
                    <small title={item.filename}>{item.filename}</small>
                  </div>

                  {canDownload ? (
                    <div className="delivery-card-actions">
                      <label className="download-choice">
                        <input
                          type="checkbox"
                          checked={isChecked}
                          disabled={downloads.busy}
                          aria-label={`Select photograph ${item.position + 1} for download`}
                          onChange={() =>
                            setDownloadIds((current) => {
                              const next = new Set(current);
                              if (next.has(item.photoId))
                                next.delete(item.photoId);
                              else next.add(item.photoId);
                              return next;
                            })
                          }
                        />
                        <span>Include</span>
                      </label>

                      <button
                        type="button"
                        className="secondary-button compact-button icon-only-button"
                        disabled={isDownloadLocked}
                        onClick={() =>
                          void downloads.downloadSingle(item.photoId)
                        }
                        aria-label={`Download photograph ${item.position + 1}`}
                        title={`Download photograph ${item.position + 1}`}
                      >
                        <Icon icon={Download} size="sm" />
                      </button>
                    </div>
                  ) : null}
                </div>
              </article>
            );
          })}
        </div>
      </div>

      <DownloadThankYouModal
        downloaded={downloads.lastDownloadedPhoto}
        onClose={downloads.dismissThankYou}
      />
    </main>
  );
}

function ClientGalleryPage() {
  const { galleryId } = useParams();
  return <ClientGalleryWorkspace key={galleryId} />;
}

function ClientGalleryWorkspace() {
  const [picksOnly, setPicksOnly] = useState(false);
  const { galleryId } = useParams();
  const choiceFeedback = useSuccessFeedback<string>(galleryId);
  const [galleryName, setGalleryName] = useState("Gallery");
  const [photoFilters, setPhotoFilters] = useState<ClientPhotoFilters>({});
  const [wallElement, setWallElement] = useState<HTMLDivElement | null>(null);
  const wallColumns = useColumnCount(wallElement);
  const [applyingFilters, setApplyingFilters] = useState(false);
  const browseRequest = useRef(0);
  const browseLocked = useRef(false);
  useEffect(
    () => () => {
      browseRequest.current += 1;
    },
    [],
  );
  const [photos, setPhotos] = useState<ClientPhoto[]>([]);
  const downloadPolicyAllows = useRef(false);
  const [deliveryIsReleased, setDeliveryIsReleased] = useState(false);
  const [canDownload, setCanDownload] = useState(false);
  const [selectionEnabled, setSelectionEnabled] = useState(true);
  const [downloadPaused, setDownloadPaused] = useState(false);
  const [requestChanges, setRequestChanges] = useState(false);
  const [editingRequests, setEditingRequests] = useState<
    EditingRequestRecord[]
  >([]);
  const [totalPhotos, setTotalPhotos] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [selectedPhotoIds, setSelectedPhotoIds] = useState<Set<string>>(
    new Set(),
  );
  const [viewerPhotoId, setViewerPhotoId] = useState<string | null>(null);
  const [noteDrafts, setNoteDrafts] = useState<Record<string, string>>({});
  const [feedback, setFeedback] = useState("");
  const [feedbackIntent, setFeedbackIntent] =
    useState<FeedbackIntent>("gallery");
  const [feedbackSentiment, setFeedbackSentiment] =
    useState<FeedbackSentiment>(null);
  const feedbackOpener = useRef("gallery-note-trigger");
  const feedbackSubmittingRef = useRef(false);
  const activeGallery = useRef(true);
  useEffect(() => {
    activeGallery.current = true;
    return () => {
      activeGallery.current = false;
    };
  }, []);
  const [isFeedbackOpen, setIsFeedbackOpen] = useState(false);
  const [isFeedbackSubmitting, setIsFeedbackSubmitting] = useState(false);
  const [feedbackStatus, setFeedbackStatus] = useState("");
  const [feedbackError, setFeedbackError] = useState("");
  const [error, setError] = useState("");
  const [savingPhotoId, setSavingPhotoId] = useState<string | null>(null);
  const [selectionStatus, setSelectionStatus] =
    useState<ClientSelection["status"]>("draft");
  const [selectionLimit, setSelectionLimit] = useState<number | null>(null);
  const [selectionApproved, setSelectionApproved] = useState(false);
  const [selectionSentBackReason, setSelectionSentBackReason] =
    useState<string | null>(null);
  const [reopening, setReopening] = useState(false);

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [deliveryLoading, setDeliveryLoading] = useState(true);
  const [deliveryError, setDeliveryError] = useState("");

  const retryLoad = useRetryableLoad(
    useCallback(
      async (isCurrent: () => boolean) => {
        if (!galleryId) return;
        setLoading(true);
        setLoadError("");
        try {
          const [
            gallery,
            photoResponse,
            selectionResponse,
            editingRequestResponse,
          ] = await Promise.all(
            [
              getClientGallery(galleryId),
              listClientPhotos(galleryId, 1, 20),
              getClientSelection(galleryId),
              listClientEditingRequests(galleryId),
            ],
          );
          if (!isCurrent()) return;
          setGalleryName(String(gallery.name ?? "Gallery"));
          setDeliveryIsReleased(gallery.deliveryReleased === true);
          downloadPolicyAllows.current =
            gallery.permission === "view_download" &&
            gallery.downloadsEnabled !== false;
          setCanDownload(
            downloadPolicyAllows.current && gallery.deliveryReleased === true,
          );
          setSelectionEnabled(gallery.selectionEnabled !== false);
          setDownloadPaused(gallery.downloadsEnabled === false);
          setPhotos(photoResponse.items ?? []);
          setTotalPhotos(photoResponse.total ?? 0);
          setCurrentPage(1);
          setSelectedPhotoIds(
            new Set(
              selectionResponse.items
                .filter((item) => item.selected)
                .map((item) => item.photoId),
            ),
          );
          setSelectionStatus(selectionResponse.status);
          setSelectionLimit(selectionResponse.selectionLimit ?? null);
          setSelectionApproved(Boolean(selectionResponse.approvedAt));
          setSelectionSentBackReason(
            selectionResponse.sentBackReason ?? null,
          );
          setEditingRequests(editingRequestResponse);
        } catch (caughtError) {
          if (isCurrent())
            setLoadError(
              caughtError instanceof Error
                ? caughtError.message
                : "Unable to load gallery.",
            );
        } finally {
          if (isCurrent()) setLoading(false);
        }
      },
      [galleryId],
    ),
  );

  const retryDelivery = useRetryableLoad(
    useCallback(
      async (isCurrent: () => boolean) => {
        if (!galleryId) return;
        setDeliveryLoading(true);
        setDeliveryError("");
        try {
          const response = await getClientDelivery(galleryId);
          if (isCurrent()) {
            setDeliveryIsReleased(response.isReleased);
            if (response.isReleased && downloadPolicyAllows.current)
              setCanDownload(true);
          }
        } catch (caughtError) {
          if (isCurrent())
            setDeliveryError(
              caughtError instanceof Error
                ? caughtError.message
                : "Delivery status could not be checked.",
            );
        } finally {
          if (isCurrent()) setDeliveryLoading(false);
        }
      },
      [galleryId],
    ),
  );

  // Check for a photographer release while the client keeps this gallery open.
  // Once released, reload the server-filtered gallery so unselected photos vanish.
  useEffect(() => {
    if (!galleryId || deliveryIsReleased) return;
    let active = true;
    const checkForRelease = async () => {
      try {
        const gallery = await getClientGallery(galleryId);
        if (!active || gallery.deliveryReleased !== true) return;
        setDeliveryIsReleased(true);
        retryLoad();
        retryDelivery();
      } catch {
        // A transient poll failure should not interrupt browsing.
      }
    };
    const timer = window.setInterval(() => void checkForRelease(), 15_000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [galleryId, deliveryIsReleased, retryLoad, retryDelivery]);

  const [allPhotos, setAllPhotos] = useState<ClientPhoto[] | null>(null);
  const [saveAllStage, setSaveAllStage] = useState<
    "idle" | "loading" | "ready" | "started"
  >("idle");
  const downloads = useDeliveryDownloads(
    galleryId,
    (allPhotos ?? photos).map((photo) => ({
      id: photo.photoId,
      photoId: photo.photoId,
      position: photo.position,
      filename: photo.filename ?? `photograph-${photo.position + 1}`,
    })),
    canDownload,
  );

  const selectionFinalLocked =
    deliveryIsReleased && selectionStatus === "submitted";
  const [confirmSend, setConfirmSend] = useState(false);
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState("");
  const navigateTo = useNavigate();
  const handleSendPicks = async () => {
    if (
      !galleryId ||
      sending ||
      selectedPhotoIds.size === 0 ||
      selectionFinalLocked ||
      !selectionEnabled
    )
      return;
    setSending(true);
    setSendError("");
    try {
      await submitSelection(galleryId);
      if (!activeGallery.current) return;
      navigateTo(`/client/gallery/${galleryId}/complete`, { replace: true });
    } catch (caughtError) {
      if (!activeGallery.current) return;
      if (
        caughtError instanceof ApiError &&
        caughtError.code === "SELECTION_DISABLED"
      )
        setSelectionEnabled(false);
      setSendError(
        caughtError instanceof Error
          ? caughtError.message
          : "Your picks could not be sent. Nothing was lost; please try again.",
      );
    } finally {
      if (activeGallery.current) setSending(false);
    }
  };

  const overPackage =
    selectionLimit !== null && selectedPhotoIds.size > selectionLimit;
  const handleReopenPicks = async () => {
    if (!galleryId || reopening) return;
    setReopening(true);
    setError("");
    try {
      await reopenSelection(galleryId);
      if (!activeGallery.current) return;
      setSelectionStatus("draft");
    } catch (caughtError) {
      if (!activeGallery.current) return;
      if (
        caughtError instanceof ApiError &&
        caughtError.code === "SELECTION_APPROVED"
      )
        setSelectionApproved(true);
      setError(
        caughtError instanceof Error
          ? caughtError.message
          : "Your selection could not be reopened.",
      );
    } finally {
      if (activeGallery.current) setReopening(false);
    }
  };

  const saveAllLabel =
    saveAllStage === "loading"
      ? "Preparing"
      : downloads.secondsUntilRetry > 0
        ? `Wait ${downloads.secondsUntilRetry} seconds`
        : downloads.completedCount >= totalPhotos && downloads.hasAttempted
          ? "Save all again"
          : downloads.hasAttempted
            ? "Resume saving"
            : `Save all ${totalPhotos}`;

  const startSaveAll = async () => {
    if (!galleryId || saveAllStage === "loading") return;
    if (allPhotos) {
      void downloads.downloadAll();
      return;
    }
    setSaveAllStage("loading");
    setError("");
    try {
      const everything = await loadAllClientPhotos(galleryId);
      if (!activeGallery.current) return;
      setAllPhotos(everything);
      setSaveAllStage("ready");
    } catch (caughtError) {
      if (!activeGallery.current) return;
      setSaveAllStage("idle");
      setError(
        caughtError instanceof Error
          ? caughtError.message
          : "Your photographs could not be listed. Please try again.",
      );
    }
  };
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs once per "ready"
  useEffect(() => {
    if (saveAllStage !== "ready") return;
    setSaveAllStage("started");
    void downloads.downloadAll();
  }, [saveAllStage]);

  const handleSelectionToggle = async (photoId: string) => {
    if (
      !galleryId ||
      savingPhotoId ||
      selectionFinalLocked ||
      !selectionEnabled
    )
      return;

    const wasSelected = selectedPhotoIds.has(photoId);
    const nextSelected = !wasSelected;
    const previous = new Set(selectedPhotoIds);

    setSelectedPhotoIds((current) => {
      const next = new Set(current);
      if (nextSelected) next.add(photoId);
      else next.delete(photoId);
      return next;
    });
    choiceFeedback.reset();
    setSavingPhotoId(photoId);
    setError("");

    try {
      await setSelection(galleryId, photoId, nextSelected);
      choiceFeedback.confirm(photoId);
    } catch (caughtError) {
      if (
        caughtError instanceof ApiError &&
        caughtError.code === "SELECTION_DISABLED"
      )
        setSelectionEnabled(false);
      setSelectedPhotoIds(previous);
      setError(
        caughtError instanceof Error
          ? caughtError.message
          : "Your selection could not be saved.",
      );
    } finally {
      setSavingPhotoId(null);
    }
  };

  async function applyPhotoFilters(filters: ClientPhotoFilters) {
    if (
      !galleryId ||
      browseLocked.current ||
      applyingFilters ||
      isLoadingMore ||
      savingPhotoId
    )
      return;
    browseLocked.current = true;
    const version = ++browseRequest.current;
    setApplyingFilters(true);
    setError("");
    try {
      const response = await listClientPhotos(galleryId, 1, 20, filters);
      if (version !== browseRequest.current) return;
      setPhotos(response.items);
      setTotalPhotos(response.total);
      setCurrentPage(1);
      setPhotoFilters(filters);
      setViewerPhotoId(null);
    } catch (caught) {
      if (version === browseRequest.current)
        setError(
          caught instanceof ApiError &&
            (caught.status === 401 || caught.status === 403)
            ? "Gallery access could not be verified. Reopen your latest invitation or contact your photographer."
            : "Could not apply photo filters. Your previous photos and choices are unchanged. Try again.",
        );
    } finally {
      if (version === browseRequest.current) {
        setApplyingFilters(false);
        browseLocked.current = false;
      }
    }
  }

  const hasMorePhotos = photos.length < totalPhotos;

  const handleLoadMore = async (): Promise<string | null> => {
    if (
      !galleryId ||
      browseLocked.current ||
      isLoadingMore ||
      applyingFilters ||
      !hasMorePhotos
    )
      return null;

    browseLocked.current = true;
    const version = ++browseRequest.current;
    const nextPage = currentPage + 1;
    setIsLoadingMore(true);
    setError("");

    try {
      const response = await listClientPhotos(
        galleryId,
        nextPage,
        20,
        photoFilters,
      );
      if (version !== browseRequest.current) return null;
      const incoming = response.items ?? [];
      const existingIds = new Set(photos.map((photo) => photo.photoId));
      const newPhotos = incoming.filter(
        (photo) => !existingIds.has(photo.photoId),
      );

      setPhotos((current) => [...current, ...newPhotos]);
      setCurrentPage(nextPage);
      setTotalPhotos(response.total ?? totalPhotos);
      return newPhotos[0]?.photoId ?? null;
    } catch (caughtError) {
      setError(
        caughtError instanceof Error
          ? caughtError.message
          : "More photographs could not be loaded.",
      );
      return null;
    } finally {
      if (version === browseRequest.current) {
        setIsLoadingMore(false);
        browseLocked.current = false;
      }
    }
  };

  const maxFeedbackChars =
    feedbackIntent === "enquiry"
      ? ENQUIRY_BODY_MAX_CHARS
      : GALLERY_FEEDBACK_MAX_CHARS;

  const handleGalleryFeedback = async () => {
    if (!galleryId || feedbackSubmittingRef.current || isFeedbackSubmitting)
      return;

    const trimmed = feedback.trim();
    if (!trimmed) {
      setFeedbackError("Please enter a short note before sending.");
      return;
    }

    const payload = formatFeedbackPayload(
      feedbackIntent,
      trimmed,
      feedbackIntent === "gallery" ? feedbackSentiment : null,
    );

    if (payload.length > GALLERY_FEEDBACK_MAX_CHARS) {
      setFeedbackError(
        `Please shorten your message to ${maxFeedbackChars.toLocaleString()} characters. Your draft is kept.`,
      );
      return;
    }

    feedbackSubmittingRef.current = true;
    setIsFeedbackSubmitting(true);
    setFeedbackError("");
    try {
      await createGalleryFeedback(galleryId, payload);
      if (!activeGallery.current) return;
      const submittedIntent = feedbackIntent;
      const openerId = feedbackOpener.current;
      setFeedback("");
      setFeedbackSentiment(null);
      setIsFeedbackOpen(false);
      requestAnimationFrame(
        () =>
          activeGallery.current && document.getElementById(openerId)?.focus(),
      );
      setFeedbackStatus(
        submittedIntent === "enquiry"
          ? "Enquiry received. Your photographer will follow up to confirm availability."
          : "Feedback received. Your photographer can view this with your gallery.",
      );
    } catch (caughtError) {
      if (!activeGallery.current) return;
      setFeedbackError(
        caughtError instanceof Error
          ? caughtError.message
          : "Your feedback could not be sent. Your draft is still here—try again.",
      );
    } finally {
      feedbackSubmittingRef.current = false;
      if (activeGallery.current) setIsFeedbackSubmitting(false);
    }
  };

  const handleOpenGalleryFeedback = (intent: FeedbackIntent = "gallery") => {
    setFeedbackIntent(intent);
    if (intent === "enquiry") setFeedbackSentiment(null);
    feedbackOpener.current =
      intent === "enquiry" ? "another-session-trigger" : "gallery-note-trigger";
    setFeedbackError("");
    setFeedbackStatus("");
    setIsFeedbackOpen(true);
    requestAnimationFrame(() => {
      if (!activeGallery.current) return;
      document.getElementById("gallery-feedback")?.focus();
    });
  };

  const handleCloseGalleryFeedback = () => {
    if (feedbackSubmittingRef.current || isFeedbackSubmitting) return;
    const openerId = feedbackOpener.current;
    setFeedbackError("");
    setIsFeedbackOpen(false);
    requestAnimationFrame(() => {
      if (!activeGallery.current) return;
      document.getElementById(openerId)?.focus();
    });
  };

  if (!galleryId) {
    return <Navigate to="/client/access" replace />;
  }

  if (loading || loadError) {
    return (
      <main className="page-shell client-gallery-shell">
        <div className="client-gallery gallery-load-state">
          <p className="eyebrow">Your photographs</p>
          <h1>
            {loading
              ? "Opening your gallery"
              : "Your gallery couldn’t be loaded"}
          </h1>
          {loading ? (
            <LoadingScreen label="Loading your photographs and saved choices…" />
          ) : (
            <div className="empty-state">
              <p className="error-box" role="alert">
                {loadError}
              </p>
              <p>
                Your saved choices are unchanged. Try loading the gallery again.
              </p>
              <button
                type="button"
                className="primary-button"
                onClick={retryLoad}
              >
                <span title="Try again">
                  <Icon icon={RotateCw} />
                </span>
                <span className="visually-hidden">Try again</span>
              </button>
            </div>
          )}
        </div>
      </main>
    );
  }

  return (
    <main className="page-shell client-gallery-shell">
      <div className="client-gallery">
        <header className="gallery-header wall-header">
          <div className="brand-logo">
            <img src="/mjstudio.jpg" alt="MJ Shoot_it" />
            <h1>{galleryName}</h1>
          </div>
          <div className="wall-tools">
            <button
              type="button"
              className="wall-tab"
              aria-pressed={!picksOnly}
              aria-label={`Show all photographs, ${totalPhotos}`}
              title="Show all photographs"
              onClick={() => setPicksOnly(false)}
            >
              <Icon icon={Images} />
              <span aria-hidden="true">{totalPhotos}</span>
            </button>
            {!deliveryIsReleased ? (
              <button
                type="button"
                className="wall-tab"
                aria-pressed={picksOnly}
                aria-label={`Show my picks, ${selectedPhotoIds.size}`}
                title="Show my picks"
                onClick={() => setPicksOnly(true)}
              >
                <Icon icon={Heart} />
                <span aria-hidden="true">{selectedPhotoIds.size}</span>
              </button>
            ) : null}
            {canDownload && totalPhotos > 1 ? (
              <button
                type="button"
                className="wall-tab"
                aria-label="Download all"
                title="Download all"
                disabled={
                  downloads.busy ||
                  saveAllStage === "loading" ||
                  downloads.blocked ||
                  downloads.secondsUntilRetry > 0
                }
                onClick={() => void startSaveAll()}
              >
                <Icon icon={Download} />
              </button>
            ) : null}
          </div>
        </header>

        {error && !viewerPhotoId ? (
          <div className="error-box" role="alert">
            {error}
          </div>
        ) : null}
        {downloads.error ? (
          <p className="error-box" role="alert">
            {downloads.error}
          </p>
        ) : null}
        {downloads.hasAttempted ? (
          <output className="action-feedback" aria-live="polite">
            {downloads.completedCount}{" "}
            {downloads.completedCount === 1 ? "file" : "files"} handed to your
            browser. Check your browser to confirm they saved.
          </output>
        ) : null}
        {feedbackStatus ? (
          <output className="action-feedback" aria-live="polite">
            {feedbackStatus}
          </output>
        ) : null}

        <div className="gallery-summary" aria-live="polite">
          <strong>
            {deliveryIsReleased
              ? `${totalPhotos} final photos`
              : `${selectedPhotoIds.size} selected`}
          </strong>
          <span>
            {deliveryIsReleased
              ? "Your photographer has released these photographs."
              : `${totalPhotos} ${totalPhotos === 1 ? "photograph" : "photographs"}${photoFilters.q ? " matching your search" : ""}`}
          </span>
        </div>

        <CollectionControls
          kind="clientPhotos"
          value={photoFilters}
          busy={applyingFilters || isLoadingMore || Boolean(savingPhotoId)}
          onApply={(filters) => void applyPhotoFilters(filters)}
        />
        <div
          id="gallery-photos"
          ref={setWallElement}
          tabIndex={-1}
          className="photo-grid client-photo-grid photo-wall"
        >
          {photos.length === 0 && photoFilters.q ? (
            <div className="empty-state">
              <h2>No matching photographs</h2>
              <p>Clear filters to return to all photographs in this gallery.</p>
            </div>
          ) : photos.length === 0 ? (
            <div className="empty-state">
              <strong>Your gallery is taking shape.</strong>
              <span>
                There are no photographs to review just yet. Check back soon or
                contact the studio for an update.
              </span>
            </div>
          ) : (
            distributeIntoColumns(
              picksOnly
                ? photos.filter((p) => selectedPhotoIds.has(p.photoId))
                : photos,
              wallColumns,
              (photo) =>
                photo.thumbnail.width > 0 && photo.thumbnail.height > 0
                  ? photo.thumbnail.width / photo.thumbnail.height
                  : 4 / 3,
            ).map((column, columnIndex) => (
              <div
                // biome-ignore lint/suspicious/noArrayIndexKey: columns are positional by design
                key={columnIndex}
                className="photo-wall-column"
              >
                {column.map((photo) => {
                  const selected = selectedPhotoIds.has(photo.photoId);
                  const thumbnailAspect =
                    photo.thumbnail.width > 0 && photo.thumbnail.height > 0
                      ? `${photo.thumbnail.width} / ${photo.thumbnail.height}`
                      : "4 / 3";
                  return (
                    <article
                      key={photo.photoId}
                      className={`photo-card panel ${selected ? "is-selected" : ""}`}
                    >
                      <button
                        type="button"
                        className="photo-thumb"
                        data-photo-id={photo.photoId}
                        style={{
                          aspectRatio: thumbnailAspect,
                          backgroundColor: photo.averageColor,
                        }}
                        onClick={() => {
                          setError("");
                          setRequestChanges(false);
                          setViewerPhotoId(photo.photoId);
                        }}
                        aria-label={`Open photograph ${photo.position + 1}${selected ? ", selected" : ""}`}
                      >
                        <ClientPhotoImage
                          key={`${galleryId}:${photo.photoId}:${photo.thumbnail.url}`}
                          galleryId={galleryId}
                          photoId={photo.photoId}
                          representation={photo.thumbnail}
                          variant="thumbnail"
                          insideButton
                          alt={`Photograph ${photo.position + 1} from this gallery`}
                          loading="lazy"
                        />
                      </button>

                      {deliveryIsReleased ? (
                        <span className="photo-recommended tag">Final</span>
                      ) : photo.recommended ? (
                        <span className="photo-recommended tag">
                          <Icon icon={Star} size="sm" label="Recommended" />
                        </span>
                      ) : null}

                      <div className="photo-action-row">
                        {!deliveryIsReleased ? (
                          <ActionButton
                            busy={savingPhotoId === photo.photoId}
                            confirmed={
                              choiceFeedback.confirmed === photo.photoId
                            }
                            type="button"
                            className={`photo-select-button ${selected ? "is-selected" : ""}`}
                            onClick={() =>
                              void handleSelectionToggle(photo.photoId)
                            }
                            disabled={
                              Boolean(savingPhotoId) ||
                              selectionFinalLocked ||
                              !selectionEnabled
                            }
                            aria-pressed={selected}
                            aria-label={`${selected ? "Selected" : "Select"} photograph ${photo.position + 1}`}
                          >
                            <Icon icon={Heart} size="sm" />
                            <span className="visually-hidden">
                              {savingPhotoId === photo.photoId
                                ? "Saving…"
                                : selected
                                  ? "Selected"
                                  : !selectionEnabled
                                    ? "Selection closed"
                                    : "Select"}
                            </span>
                          </ActionButton>
                        ) : null}
                        {canDownload ? (
                          <PhotoDownloadButton
                            position={photo.position}
                            disabled={
                              !canDownload ||
                              downloads.busy ||
                              downloads.blocked ||
                              downloads.secondsUntilRetry > 0
                            }
                            busy={
                              downloads.downloadingPhotoId === photo.photoId
                            }
                            confirmed={
                              downloads.recentlyHandedPhotoId === photo.photoId
                            }
                            onClick={() =>
                              void downloads.downloadSingle(photo.photoId)
                            }
                          />
                        ) : null}
                        <button
                          type="button"
                          className="button-ghost photo-request-button"
                          onClick={() => {
                            setError("");
                            setRequestChanges(true);
                            setViewerPhotoId(photo.photoId);
                          }}
                          aria-label={`Request retouch for photograph ${photo.position + 1}`}
                        >
                          <Icon icon={MessageSquare} size="xs" />
                          <span className="visually-hidden">
                            Request retouch
                          </span>
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            ))
          )}
        </div>

        {hasMorePhotos ? (
          <div className="gallery-load-more">
            <button
              type="button"
              className="button-ghost"
              onClick={() => void handleLoadMore()}
              disabled={isLoadingMore || applyingFilters}
            >
              <Icon icon={ChevronDown} />
              <span className="visually-hidden">
                {isLoadingMore ? "Loading…" : "Load more photographs"}
              </span>
            </button>
          </div>
        ) : null}

        <ClientDeliveryStatus
          galleryId={galleryId}
          canDownload={canDownload && !downloads.blocked}
          downloadPaused={downloadPaused || downloads.blocked}
          released={deliveryIsReleased}
          submitted={selectionStatus === "submitted"}
          loading={deliveryLoading}
          error={deliveryError}
          onRefresh={retryDelivery}
          selectedCount={selectedPhotoIds.size}
          selectionEnabled={selectionEnabled}
          selectionSaving={Boolean(savingPhotoId)}
          onDownloadAll={() => void startSaveAll()}
          downloading={downloads.busy || saveAllStage === "loading"}
        />

        {canDownload && totalPhotos > 1 ? (
          <div className="save-all-bar">
            {downloads.busy ? (
              <>
                <output aria-live="polite">
                  {downloads.completedCount} of {totalPhotos} saved
                </output>
                <button
                  type="button"
                  className="secondary-button icon-only-button"
                  aria-label="Pause saving"
                  title="Pause saving"
                  onClick={downloads.pause}
                >
                  <Icon icon={Pause} size="sm" />
                </button>
              </>
            ) : (
              <>
                <output
                  aria-live="polite"
                  title="Saved one by one, never a ZIP"
                >
                  {downloads.hasAttempted
                    ? `${downloads.completedCount} / ${totalPhotos}`
                    : `${totalPhotos} photos`}
                </output>
                <button
                  type="button"
                  className="secondary-button icon-only-button"
                  aria-label={saveAllLabel}
                  title={saveAllLabel}
                  disabled={
                    saveAllStage === "loading" ||
                    downloads.blocked ||
                    downloads.secondsUntilRetry > 0
                  }
                  onClick={() => void startSaveAll()}
                >
                  <Icon
                    icon={
                      downloads.hasAttempted &&
                      downloads.completedCount < totalPhotos
                        ? Play
                        : Download
                    }
                    size="sm"
                  />
                  {downloads.secondsUntilRetry > 0 ? (
                    <span aria-hidden="true">
                      {downloads.secondsUntilRetry}s
                    </span>
                  ) : null}
                </button>
              </>
            )}
          </div>
        ) : null}

        {deliveryIsReleased &&
        !deliveryLoading &&
        !deliveryError &&
        !isFeedbackOpen ? (
          <aside
            className="session-follow-up"
            aria-label="Another photography session"
          >
            <div>
              <p className="eyebrow">Keep in touch</p>
              <h2>Another session in mind?</h2>
              <p>Book us again</p>
            </div>
            <button
              type="button"
              id="another-session-trigger"
              className="secondary-button"
              onClick={() => handleOpenGalleryFeedback("enquiry")}
            >
              Ask about another session
            </button>
          </aside>
        ) : null}

        {isFeedbackOpen ? (
          <form
            className="gallery-feedback"
            aria-busy={isFeedbackSubmitting}
            onSubmit={(event) => {
              event.preventDefault();
              void handleGalleryFeedback();
            }}
          >
            <label htmlFor="gallery-feedback">
              {feedbackIntent === "enquiry"
                ? "Future session enquiry"
                : "Gallery feedback"}
            </label>
            {feedbackIntent === "enquiry" ? (
              <p className="session-enquiry-help">
                Thank you for your interest. You’re enquiring about a future
                session.
              </p>
            ) : null}
            <p id="note-help" className="field-help">
              {feedbackIntent === "enquiry"
                ? "Share dates, location, or shoot type. Your photographer will confirm availability."
                : "General thoughts on this gallery. For edits to a specific frame, open the photo to leave a note."}
            </p>
            {feedbackIntent === "gallery" ? (
              <fieldset className="feedback-sentiment-group">
                <legend>Overall gallery impression</legend>
                {(
                  [
                    ["positive", "Loved it"],
                    ["neutral", "Good"],
                    ["needs_attention", "Needs review"],
                  ] as const
                ).map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    className="button-ghost"
                    aria-pressed={feedbackSentiment === value}
                    disabled={isFeedbackSubmitting}
                    onClick={() =>
                      setFeedbackSentiment((current) =>
                        current === value ? null : value,
                      )
                    }
                  >
                    {label}
                  </button>
                ))}
              </fieldset>
            ) : null}
            <textarea
              id="gallery-feedback"
              aria-describedby="note-help"
              aria-invalid={Boolean(feedbackError)}
              className="textarea"
              value={feedback}
              onChange={(event) => {
                if (feedbackError) setFeedbackError("");
                setFeedback(event.target.value);
              }}
              placeholder={
                feedbackIntent === "enquiry"
                  ? "Dates, occasion, or ideas for your next shoot…"
                  : "What stood out, or anything unclear about this gallery?"
              }
              aria-label={
                feedbackIntent === "enquiry" ? "Enquiry" : "Gallery feedback"
              }
              maxLength={maxFeedbackChars}
              disabled={isFeedbackSubmitting}
            />
            {feedbackError ? (
              <div className="error-box" role="alert">
                {feedbackError}
              </div>
            ) : null}
            <div className="inline-actions">
              <button
                type="button"
                className="secondary-button"
                onClick={handleCloseGalleryFeedback}
                disabled={isFeedbackSubmitting}
              >
                <span title="Cancel">
                  <Icon icon={X} />
                </span>
                <span className="visually-hidden">Cancel</span>
              </button>
              <button
                type="submit"
                className="primary-button"
                disabled={isFeedbackSubmitting || !feedback.trim()}
                aria-label={
                  feedbackIntent === "enquiry"
                    ? "Send enquiry"
                    : "Send feedback"
                }
              >
                {isFeedbackSubmitting ? (
                  <span className="visually-hidden">Sending…</span>
                ) : feedbackIntent === "enquiry" ? (
                  <span title="Send enquiry">
                    <Icon icon={Send} />
                  </span>
                ) : (
                  <span title="Send feedback">
                    <Icon icon={MessageSquare} />
                  </span>
                )}
              </button>
            </div>
          </form>
        ) : (
          <button
            type="button"
            id="gallery-note-trigger"
            className="button-ghost feedback-trigger"
            aria-expanded={false}
            aria-controls="gallery-feedback"
            onClick={() => handleOpenGalleryFeedback("gallery")}
          >
            <span title="Share gallery feedback">
              <Icon icon={MessageSquare} />
            </span>
            <span className="visually-hidden">Share gallery feedback</span>
          </button>
        )}
      </div>

      {!deliveryIsReleased && selectedPhotoIds.size > 0 ? (
        <section
          className="selection-bar"
          aria-live="polite"
          aria-label="Selection status"
        >
          <div>
            <strong>
              {selectionLimit !== null
                ? `${selectedPhotoIds.size} of ${selectionLimit} selected`
                : `${selectedPhotoIds.size} selected`}
            </strong>
            <span className="selection-bar-note">
              {savingPhotoId
                ? "Saving your choice…"
                : error
                  ? "A change could not be saved. Check the message above."
                  : selectionStatus === "sent_back"
                    ? selectionSentBackReason
                      ? `Your photographer sent your picks back: ${selectionSentBackReason}`
                      : "Your photographer sent your picks back."
                    : selectionStatus === "submitted"
                    ? selectionApproved
                      ? "Your photographer approved your selection."
                      : "Sent to your photographer."
                    : "Your choices are saved."}
            </span>
            {overPackage && selectionStatus !== "submitted" ? (
              <span className="error-box" role="alert">
                Your package includes {selectionLimit}{" "}
                {selectionLimit === 1 ? "photo" : "photos"}. Remove{" "}
                {selectedPhotoIds.size - (selectionLimit ?? 0)} to send, or talk
                to your photographer.
              </span>
            ) : null}
          </div>
          {savingPhotoId ? (
            <span className="muted">Saving…</span>
          ) : (
            <div className="selection-bar-actions">
              <Link
                to={`/client/gallery/${galleryId}/selection`}
                className={`selection-review-link ${
                  selectionEnabled && !selectionFinalLocked
                    ? "secondary-button"
                    : "primary-button"
                }`}
              >
                <span title="Review selection">
                  <Icon icon={ListChecks} />
                </span>
                <span className="visually-hidden">Review selection</span>
              </Link>
              {(selectionStatus === "submitted" && !selectionApproved) ||
              selectionStatus === "sent_back" ? (
                <button
                  type="button"
                  className="secondary-button"
                  disabled={reopening}
                  onClick={() => void handleReopenPicks()}
                >
                  <span title="Change my choices">
                    <Icon icon={Undo2} />
                  </span>
                  <span className="visually-hidden">Change my choices</span>
                </button>
              ) : null}
              {selectionEnabled &&
              !selectionFinalLocked &&
              selectionStatus === "draft" ? (
                <button
                  type="button"
                  className="primary-button"
                  disabled={overPackage}
                  onClick={() => {
                    setSendError("");
                    setConfirmSend(true);
                  }}
                >
                  <span title="Send my picks">
                    <Icon icon={Send} />
                  </span>
                  <span className="visually-hidden">Send my picks</span>
                </button>
              ) : null}
            </div>
          )}
        </section>
      ) : null}

      {confirmSend ? (
        <ModalDialog
          className="confirm-backdrop"
          label="Send your picks"
          onRequestClose={() => {
            if (!sending) setConfirmSend(false);
          }}
          closeDisabled={sending}
        >
          <div className="confirm-sheet panel">
            <h2>
              Send {selectedPhotoIds.size}{" "}
              {selectedPhotoIds.size === 1 ? "pick" : "picks"}?
            </h2>
            {sendError ? (
              <p className="error-box" role="alert">
                {sendError}
              </p>
            ) : null}
            <div className="confirm-actions">
              <ActionButton
                busy={sending}
                type="button"
                className="primary-button"
                onClick={() => void handleSendPicks()}
                disabled={sending}
              >
                <Icon icon={Send} />
                <span className="visually-hidden">
                  {sending ? "Sending…" : "Send"}
                </span>
              </ActionButton>
              <button
                type="button"
                className="secondary-button"
                disabled={sending}
                onClick={() => setConfirmSend(false)}
              >
                <span title="Keep choosing">
                  <Icon icon={X} />
                </span>
                <span className="visually-hidden">Keep choosing</span>
              </button>
            </div>
          </div>
        </ModalDialog>
      ) : null}

      {viewerPhotoId ? (
        <ClientPhotoViewer
          galleryId={galleryId}
          photos={photos}
          photoId={viewerPhotoId}
          selectedPhotoIds={selectedPhotoIds}
          actionError={error}
          selectionSaving={Boolean(savingPhotoId)}
          selectionConfirmed={choiceFeedback.confirmed === viewerPhotoId}
          selectionLocked={selectionFinalLocked}
          selectionEnabled={selectionEnabled}
          selectionVisible={!deliveryIsReleased}
          requestChanges={requestChanges}
          editingRequests={editingRequests}
          onRequestCreated={(request) =>
            setEditingRequests((current) => [request, ...current])
          }
          onSelectToggle={(id) => void handleSelectionToggle(id)}
          onNavigate={(id) => {
            setError("");
            setViewerPhotoId(id);
          }}
          onClose={() => {
            const closing = viewerPhotoId;
            setViewerPhotoId(null);
            // Return focus to the photograph that was last viewed, even if its
            // tile was re-rendered while the viewer was open.
            requestAnimationFrame(() => {
              if (!closing) return;
              for (const tile of document.querySelectorAll<HTMLElement>(
                "button.photo-thumb[data-photo-id]",
              ))
                if (tile.dataset.photoId === closing) tile.focus();
            });
          }}
          totalPhotos={totalPhotos}
          hasMorePhotos={hasMorePhotos}
          onLoadMore={handleLoadMore}
          feedback={noteDrafts[viewerPhotoId] ?? ""}
          onFeedbackChange={(value) =>
            setNoteDrafts((current) => ({ ...current, [viewerPhotoId]: value }))
          }
          canSave={canDownload}
          saveBusy={downloads.downloadingPhotoId === viewerPhotoId}
          saveDisabled={
            downloads.busy ||
            downloads.blocked ||
            downloads.secondsUntilRetry > 0
          }
          onSave={(id) => void downloads.downloadSingle(id)}
        />
      ) : null}
      <DownloadThankYouModal
        downloaded={downloads.lastDownloadedPhoto}
        onClose={downloads.dismissThankYou}
      />
    </main>
  );
}

export {
  ClientAccessPage,
  ClientGalleryPage,
  ClientSelectionReviewPage,
  ClientSelectionCompletionPage,
  ClientDeliveryPage,
};
