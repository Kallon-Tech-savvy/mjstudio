import { useEffect, useRef, useState } from "react";
import {
  ApiError,
  type ClientDeliveryItem,
  downloadDeliveryPhoto,
} from "./api";
import { useSuccessFeedback } from "./use-success-feedback";

// Instant downloads with no artificial delay between files.
const REQUEST_INTERVAL_MS = 0;
const RATE_LIMIT_PAUSE_MS = 60_000;

function wait(milliseconds: number, signal: AbortSignal): Promise<void> {
  if (milliseconds <= 0) return Promise.resolve();
  return new Promise((resolve) => {
    if (signal.aborted) return resolve();
    const finish = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", finish);
      resolve();
    };
    const timer = setTimeout(finish, milliseconds);
    signal.addEventListener("abort", finish, { once: true });
  });
}

async function handToBrowser(
  url: string,
  filename: string,
  signal?: AbortSignal,
) {
  const target = new URL(url, window.location.origin);
  if (target.protocol !== "http:" && target.protocol !== "https:") {
    throw new Error("The download link is invalid. Please try again.");
  }
  // Fetch as Blob when possible so the browser saves the file directly
  // without navigating away or opening another tab/interface.
  try {
    const response = await fetch(target.href, { signal });
    if (response.ok) {
      const blob = await response.blob();
      const objectUrl = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = objectUrl;
      link.download = filename;
      link.rel = "noopener";
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 10_000);
      return;
    }
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") {
      throw error;
    }
    // Fall back to direct anchor download if CORS blocks fetch.
  }
  const link = document.createElement("a");
  link.href = target.href;
  link.download = filename;
  link.rel = "noopener";
  document.body.appendChild(link);
  link.click();
  link.remove();
}

/** In-memory handoff progress. Only the browser can confirm files were saved. */
export function useDeliveryDownloads(
  galleryId: string | undefined,
  items: ClientDeliveryItem[],
  enabled: boolean,
) {
  const handoffFeedback = useSuccessFeedback<string>(galleryId);
  const completed = useRef(new Set<string>());
  const controller = useRef<AbortController | null>(null);
  const locked = useRef(false);
  const nextRequestAt = useRef(0);
  const [completedCount, setCompletedCount] = useState(0);
  const [hasAttempted, setHasAttempted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const [downloadingPhotoId, setDownloadingPhotoId] = useState<string | null>(
    null,
  );
  const [error, setError] = useState("");
  const [retryAt, setRetryAt] = useState(0);
  const [now, setNow] = useState(Date.now());
  const [lastDownloadedPhoto, setLastDownloadedPhoto] = useState<{
    photoId: string;
    filename: string;
  } | null>(null);
  const secondsUntilRetry = Math.max(0, Math.ceil((retryAt - now) / 1000));

  useEffect(() => () => controller.current?.abort(), []);
  useEffect(() => {
    if (!retryAt) return;
    const timer = window.setInterval(() => {
      const time = Date.now();
      setNow(time);
      if (time >= retryAt) setRetryAt(0);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [retryAt]);

  const run = async (singlePhotoId?: string, selectedIds?: Set<string>) => {
    if (
      !galleryId ||
      !enabled ||
      blocked ||
      locked.current ||
      Date.now() < retryAt
    )
      return;
    let pending = singlePhotoId
      ? items.filter((item) => item.photoId === singlePhotoId)
      : items.filter(
          (item) =>
            (!selectedIds || selectedIds.has(item.photoId)) &&
            !completed.current.has(item.photoId),
        );
    if (!singlePhotoId && pending.length === 0) {
      if (selectedIds) {
        for (const id of selectedIds) completed.current.delete(id);
      } else completed.current.clear();
      setCompletedCount(completed.current.size);
      pending = selectedIds
        ? items.filter((item) => selectedIds.has(item.photoId))
        : items;
    }
    if (pending.length === 0) return;
    locked.current = true;
    const operation = new AbortController();
    controller.current = operation;
    const route = window.location.pathname;
    const isCurrent = () =>
      !operation.signal.aborted && window.location.pathname === route;
    setBusy(true);
    handoffFeedback.reset();
    setHasAttempted(true);
    setError("");
    setDownloadingPhotoId(singlePhotoId ?? null);
    try {
      for (const item of pending) {
        await wait(
          Math.max(0, nextRequestAt.current - Date.now()),
          operation.signal,
        );
        if (!isCurrent()) return;
        nextRequestAt.current = Date.now() + REQUEST_INTERVAL_MS;
        const response = await downloadDeliveryPhoto(
          galleryId,
          item.photoId,
          operation.signal,
        );
        if (!isCurrent()) return;
        if (!response.download_url)
          throw new Error("A download link was not returned.");
        const filename = item.filename || "photograph";
        await handToBrowser(response.download_url, filename, operation.signal);
        if (!isCurrent()) return;
        handoffFeedback.confirm(item.photoId);
        completed.current.add(item.photoId);
        setCompletedCount(completed.current.size);
        setLastDownloadedPhoto({ photoId: item.photoId, filename });
      }
    } catch (caught) {
      if (!isCurrent()) return;
      if (caught instanceof ApiError && caught.status === 429) {
        const time = Date.now();
        nextRequestAt.current = time + RATE_LIMIT_PAUSE_MS;
        setRetryAt(nextRequestAt.current);
        setNow(time);
        setError(
          "Downloads are temporarily limited. Wait for the timer, then resume the remaining files.",
        );
      } else if (
        caught instanceof ApiError &&
        caught.code === "DOWNLOADS_DISABLED"
      ) {
        setBlocked(true);
        setError(
          "Your photographer has paused downloads. Your saved choices are unchanged. Reopen the gallery to check the current settings.",
        );
      } else if (
        caught instanceof ApiError &&
        (caught.status === 401 || caught.status === 403)
      ) {
        setError(
          "Download access could not be verified. Reopen your latest invitation or contact your photographer for download access. Files already handed to your browser are unchanged.",
        );
      } else {
        setError(
          "Downloads paused. Your progress is kept on this page. Check your connection and resume, or retry a photograph individually.",
        );
      }
    } finally {
      if (controller.current === operation) locked.current = false;
      if (isCurrent()) {
        setBusy(false);
        setDownloadingPhotoId(null);
      }
    }
  };

  return {
    busy,
    blocked,
    downloadingPhotoId,
    error,
    hasAttempted,
    completedCount,
    recentlyHandedPhotoId: handoffFeedback.confirmed,
    lastDownloadedPhoto,
    dismissThankYou: () => setLastDownloadedPhoto(null),
    secondsUntilRetry,
    pause: () => {
      controller.current?.abort();
      locked.current = false;
      setBusy(false);
      setDownloadingPhotoId(null);
      setError(
        "Downloads paused. Resume the remaining files when you are ready. Keep this page open to preserve progress.",
      );
    },
    downloadAll: () => run(),
    downloadSelected: (ids: Set<string>) => run(undefined, ids),
    downloadSingle: (photoId: string) => run(photoId),
  };
}
