import {
  completePhotoUpload,
  createPhotoUpload,
  deletePhoto,
  getStudioPhotoStatus,
  uploadPhotoFile,
} from "@/lib/api";
import type { EngineOptions, UploadDeps } from "./upload-engine";

function abortableSleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) return resolve();
    const done = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal.addEventListener("abort", done, { once: true });
  });
}

function waitUntilOnline(signal: AbortSignal): Promise<void> {
  if (
    typeof navigator === "undefined" ||
    navigator.onLine !== false ||
    signal.aborted
  )
    return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => {
      window.removeEventListener("online", done);
      signal.removeEventListener("abort", done);
      resolve();
    };
    window.addEventListener("online", done, { once: true });
    signal.addEventListener("abort", done, { once: true });
  });
}

export function apiUploadDeps(galleryId: string): UploadDeps {
  return {
    async create(item) {
      const created = await createPhotoUpload(
        galleryId,
        { name: item.file.name, size: item.file.size, type: item.file.type },
        item.mimeType,
        item.hash,
      );
      if ("duplicate" in created)
        return { duplicate: true as const, photoId: created.photo.id };
      return { photoId: created.photo.id, upload: created.upload };
    },
    async fingerprint(item) {
      const subtle = globalThis.crypto?.subtle;
      if (!subtle) return undefined;
      const digest = new Uint8Array(
        await subtle.digest("SHA-256", await item.file.arrayBuffer()),
      );
      return Array.from(digest, (byte) =>
        byte.toString(16).padStart(2, "0"),
      ).join("");
    },
    put: (upload, item, onProgress, signal) =>
      uploadPhotoFile(upload, item.file, onProgress, {
        mimeType: item.mimeType,
        signal,
      }),
    complete: (photoId) => completePhotoUpload(photoId),
    remove: (photoId) => deletePhoto(photoId),
    photoStatus: async (photoId) =>
      (await getStudioPhotoStatus(photoId)).status,
    sleep: abortableSleep,
    waitOnline: waitUntilOnline,
  };
}

/** Lets tests shorten waits; real use keeps the defaults. */
export function uploadTuning(): EngineOptions {
  const tuning = (window as unknown as { __MJ_UPLOAD_TUNING__?: EngineOptions })
    .__MJ_UPLOAD_TUNING__;
  return tuning ?? {};
}
