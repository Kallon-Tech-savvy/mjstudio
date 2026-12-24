import { CircleCheck, Info } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { ClientReviewStage } from "./ClientReviewStage";
import { cx } from "./cx";
import { downloadPhotos } from "./download";
import { FinalReleaseStage } from "./FinalReleaseStage";
import { initialPhotos } from "./mock-data";
import { ProofingStage } from "./ProofingStage";
import { StageSwitcher, type StageTabId } from "./StageSwitcher";
import { StudioQueueStage } from "./StudioQueueStage";
import type { PhotoRow, ReviewStatus, WorkflowStage } from "./types";
import {
  archiveUnselected,
  ensureSelection,
  prepareReview,
  selectApproved,
  selectSelected,
  selectUnselected,
} from "./workflow";
import "./prototype.css";

type ToastTone = "emerald" | "amber" | "neutral";

interface Toast {
  id: number;
  message: string;
  tone: ToastTone;
}

function isReadyToRelease(photos: PhotoRow[]): boolean {
  const selected = selectSelected(photos);
  return (
    selected.length > 0 &&
    selected.every((photo) => photo.reviewStatus !== "pending") &&
    selected.some((photo) => photo.reviewStatus === "approved_for_edit")
  );
}

export default function PrototypePage() {
  const [stage, setStage] = useState<WorkflowStage>("proofing");
  const [hasSubmitted, setHasSubmitted] = useState(false);
  const [photos, setPhotos] = useState<PhotoRow[]>(initialPhotos);
  const [allowDownloads, setAllowDownloads] = useState(true);
  const [toast, setToast] = useState<Toast | null>(null);

  const uploadUrlsRef = useRef<string[]>([]);
  const toastIdRef = useRef(0);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => {
      setToast((current) => (current?.id === toast.id ? null : current));
    }, 2800);
    return () => window.clearTimeout(timer);
  }, [toast]);

  useEffect(
    () => () => {
      for (const url of uploadUrlsRef.current) URL.revokeObjectURL(url);
    },
    [],
  );

  const showToast = useCallback(
    (message: string, tone: ToastTone = "emerald") => {
      toastIdRef.current += 1;
      setToast({ id: toastIdRef.current, message, tone });
    },
    [],
  );

  const releaseUploadUrl = (url: string) => {
    URL.revokeObjectURL(url);
    uploadUrlsRef.current = uploadUrlsRef.current.filter(
      (current) => current !== url,
    );
  };

  const handleStageSelect = (tab: StageTabId) => {
    if (tab === "proofing") {
      setStage(hasSubmitted ? "selection_submitted" : "proofing");
      return;
    }
    if (tab === "studio_queue") {
      setPhotos((current) => ensureSelection(current));
      setStage("studio_queue");
      return;
    }
    setPhotos((current) => prepareReview(current));
    setStage(tab);
  };

  const handleToggleSelect = (photoId: string) => {
    setPhotos((current) =>
      current.map((photo) =>
        photo.id === photoId ? { ...photo, selected: !photo.selected } : photo,
      ),
    );
  };

  const handleSubmitSelection = () => {
    if (selectSelected(photos).length === 0) return;
    setHasSubmitted(true);
    setStage("selection_submitted");
    showToast(
      hasSubmitted ? "Selection updated" : "Selection sent to MJ Studio",
    );
  };

  const handleApproveSelection = () => {
    const archivedCount = selectUnselected(photos).length;
    if (archivedCount === 0) return;
    setPhotos((current) => archiveUnselected(current));
    showToast(
      `Selection approved · ${archivedCount} unselected ${archivedCount === 1 ? "proof" : "proofs"} archived`,
    );
  };

  const handleSetReview = (photoId: string, reviewStatus: ReviewStatus) => {
    setPhotos((current) =>
      current.map((photo) =>
        photo.id === photoId ? { ...photo, reviewStatus } : photo,
      ),
    );
  };

  const handleSetStatusNote = (photoId: string, statusNote: string) => {
    setPhotos((current) =>
      current.map((photo) =>
        photo.id === photoId ? { ...photo, statusNote } : photo,
      ),
    );
  };

  const handleToggleMockEdit = (photoId: string) => {
    const target = photos.find((photo) => photo.id === photoId);
    if (!target) return;
    const previous = target.replacement;
    if (previous?.kind === "mock") {
      setPhotos((current) =>
        current.map((photo) =>
          photo.id === photoId ? { ...photo, replacement: null } : photo,
        ),
      );
      showToast("Mock edit removed", "neutral");
      return;
    }
    if (previous?.kind === "upload") releaseUploadUrl(previous.url);
    setPhotos((current) =>
      current.map((photo) =>
        photo.id === photoId
          ? { ...photo, replacement: { kind: "mock" } }
          : photo,
      ),
    );
    showToast("Mock edited preview ready");
  };

  const handleUploadReplacement = (photoId: string, file: File) => {
    if (!file.type.startsWith("image/")) {
      showToast("That file isn't an image", "amber");
      return;
    }
    const url = URL.createObjectURL(file);
    uploadUrlsRef.current.push(url);
    const previous = photos.find((photo) => photo.id === photoId)?.replacement;
    if (previous?.kind === "upload") releaseUploadUrl(previous.url);
    setPhotos((current) =>
      current.map((photo) =>
        photo.id === photoId
          ? {
              ...photo,
              replacement: { kind: "upload", url, fileName: file.name },
            }
          : photo,
      ),
    );
    showToast(`Replacement uploaded · ${file.name}`);
  };

  const handleSaveRevision = (photoId: string, revisionNote: string) => {
    setPhotos((current) =>
      current.map((photo) =>
        photo.id === photoId ? { ...photo, revisionNote } : photo,
      ),
    );
    showToast(
      revisionNote ? "Tweak note saved" : "Tweak note removed",
      revisionNote ? "emerald" : "neutral",
    );
  };

  const handleToggleAllowDownloads = () => {
    const next = !allowDownloads;
    setAllowDownloads(next);
    showToast(
      next
        ? "Downloads will be enabled on release"
        : "Downloads will be locked on release",
      next ? "emerald" : "neutral",
    );
  };

  const handleSendForReview = () => {
    if (!isReadyToRelease(photos)) return;
    setStage("client_review");
    showToast("Sent to Amina & Yusuf for re-review");
  };

  const handleFinalRelease = () => {
    if (!isReadyToRelease(photos)) return;
    setStage("final_released");
    showToast(
      allowDownloads
        ? "Final gallery released · downloads enabled"
        : "Final gallery released · downloads locked",
      allowDownloads ? "emerald" : "neutral",
    );
  };

  const handleDownload = (photo: PhotoRow) => {
    if (!(stage === "final_released" && allowDownloads)) return;
    downloadPhotos([photo]);
    showToast(`Downloading ${photo.frame} · ${photo.title}`, "neutral");
  };

  const handleDownloadAll = () => {
    if (!(stage === "final_released" && allowDownloads)) return;
    const approved = selectApproved(photos);
    if (approved.length === 0) return;
    downloadPhotos(approved);
    showToast(
      `Downloading ${approved.length} ${approved.length === 1 ? "photo" : "photos"}`,
    );
  };

  const activeTab: StageTabId =
    stage === "proofing" || stage === "selection_submitted"
      ? "proofing"
      : stage;

  return (
    <div className="proto-root" id="dr-prototype-root">
      <StageSwitcher activeTab={activeTab} onSelect={handleStageSelect} />

      <main
        className={cx(
          "dr-main",
          stage === "final_released" && "dr-main--final",
        )}
        id="dr-main"
      >
        {stage === "proofing" || stage === "selection_submitted" ? (
          <ProofingStage
            stage={stage}
            photos={photos}
            onToggleSelect={handleToggleSelect}
            onSubmit={handleSubmitSelection}
          />
        ) : null}

        {stage === "studio_queue" ? (
          <StudioQueueStage
            photos={photos}
            allowDownloads={allowDownloads}
            onApproveSelection={handleApproveSelection}
            onSetReview={handleSetReview}
            onSetStatusNote={handleSetStatusNote}
            onToggleMockEdit={handleToggleMockEdit}
            onUploadReplacement={handleUploadReplacement}
            onToggleAllowDownloads={handleToggleAllowDownloads}
            onSendForReview={handleSendForReview}
            onFinalRelease={handleFinalRelease}
            onGoProofing={() => handleStageSelect("proofing")}
          />
        ) : null}

        {stage === "client_review" ? (
          <ClientReviewStage
            photos={photos}
            onSaveRevision={handleSaveRevision}
            onGoStudioQueue={() => handleStageSelect("studio_queue")}
          />
        ) : null}

        {stage === "final_released" ? (
          <FinalReleaseStage
            photos={photos}
            isFinalReleased={stage === "final_released"}
            allowDownloads={allowDownloads}
            onDownload={handleDownload}
            onDownloadAll={handleDownloadAll}
          />
        ) : null}
      </main>

      <output className="dr-toast-region" aria-live="polite">
        {toast ? (
          <span key={toast.id} className={`dr-toast dr-toast--${toast.tone}`}>
            {toast.tone === "emerald" ? (
              <CircleCheck aria-hidden="true" />
            ) : (
              <Info aria-hidden="true" />
            )}
            <span>{toast.message}</span>
          </span>
        ) : null}
      </output>
    </div>
  );
}
