/**
 * Sends a batch of photos three at a time, retrying brief connection problems
 * and never sending a finished photo twice. It knows nothing about React or
 * the network layer: everything it needs comes in through `UploadDeps`.
 */
export type UploadStatus =
  | "queued"
  | "uploading"
  | "unconfirmed"
  | "processing"
  | "complete"
  | "failed";

export type EngineItem = {
  id: string;
  /** Name, size and date of the chosen file; how a reload recognises it. */
  key: string;
  file: Blob & { name: string };
  mimeType: string;
  status: UploadStatus;
  progress: number;
  photoId?: string;
  error?: string;
  /** Link for the photo created in this session; never saved. */
  upload?: UploadCapability;
  /** SHA-256 of the chosen file, used only to skip photos already in the gallery. */
  hash?: string;
  /** The gallery already holds this photo, so nothing was sent. */
  duplicate?: boolean;
};

export type UploadCapability = {
  method: "PUT" | "POST";
  url: string;
  headers?: Record<string, string>;
  expiresAt: string;
};

export type UploadDeps = {
  create(
    item: EngineItem,
  ): Promise<
    | { photoId: string; upload: UploadCapability }
    | { duplicate: true; photoId: string }
  >;
  /** Undefined when the browser cannot fingerprint; the photo is then sent normally. */
  fingerprint(item: EngineItem): Promise<string | undefined>;
  put(
    upload: UploadCapability,
    item: EngineItem,
    onProgress: (progress: number) => void,
    signal: AbortSignal,
  ): Promise<void>;
  complete(photoId: string): Promise<void>;
  remove(photoId: string): Promise<void>;
  photoStatus(photoId: string): Promise<string>;
  sleep(ms: number, signal: AbortSignal): Promise<void>;
  waitOnline(signal: AbortSignal): Promise<void>;
};

export type EngineOptions = {
  concurrency?: number;
  retryDelaysMs?: number[];
  /** After this many photos in a row run out of retries, the batch pauses. */
  stallAfter?: number;
  processingTimeoutMs?: number;
  processingPollMs?: number;
};

export type EngineResult = {
  accepted: number;
  /** Photos that never started because the connection kept failing. */
  stalled: boolean;
};

type Failure = {
  status?: number;
  kind?: string;
  code?: string;
  message?: string;
};

const asFailure = (error: unknown): Failure =>
  typeof error === "object" && error !== null ? (error as Failure) : {};
const messageOf = (error: unknown, fallback: string) =>
  error instanceof Error && error.message ? error.message : fallback;

function isCancelled(error: unknown) {
  return asFailure(error).kind === "cancelled";
}
/** Dropped connections, timeouts, rate limits and server hiccups are worth another try. */
function isRetryable(error: unknown) {
  const { status = 0, kind } = asFailure(error);
  if (kind === "cancelled") return false;
  return status === 0 || status === 408 || status === 429 || status >= 500;
}
function isNotThere(error: unknown) {
  const { status = 0 } = asFailure(error);
  return status === 404 || status === 409;
}

class Stop extends Error {}

export async function runUploads(
  initial: EngineItem[],
  deps: UploadDeps,
  onUpdate: (id: string, patch: Partial<EngineItem>) => void,
  signal: AbortSignal,
  options: EngineOptions = {},
): Promise<EngineResult> {
  const {
    concurrency = 8,
    retryDelaysMs = [1000, 3000, 9000],
    stallAfter = 3,
    processingTimeoutMs = 120_000,
    processingPollMs = 500,
  } = options;
  const items = new Map(initial.map((item) => [item.id, { ...item }]));
  const set = (id: string, patch: Partial<EngineItem>) => {
    const current = items.get(id);
    if (current) Object.assign(current, patch);
    onUpdate(id, patch);
  };
  const awaitingProcessing: string[] = [];
  let accepted = 0;
  let stalled = false;
  let exhaustedInARow = 0;
  const seenHashes = new Set<string>();

  async function pause(ms: number) {
    if (signal.aborted) throw new Stop();
    await deps.sleep(ms, signal);
    await deps.waitOnline(signal);
    if (signal.aborted) throw new Stop();
  }

  async function retrying<T>(action: () => Promise<T>): Promise<T> {
    for (let attempt = 0; ; attempt += 1) {
      try {
        return await action();
      } catch (error) {
        if (signal.aborted || isCancelled(error)) throw new Stop();
        if (!isRetryable(error) || attempt >= retryDelaysMs.length) throw error;
        await pause(retryDelaysMs[attempt] ?? 1000);
      }
    }
  }

  /** Sends one photo. Returns "network" when it ran out of retries on a bad connection. */
  async function uploadOne(id: string): Promise<"ok" | "network" | "other"> {
    const item = items.get(id);
    if (!item) return "other";
    let photoId = item.photoId;
    let completionAttempted = false;
    let restarts = 0;
    try {
      // A photo created earlier (before a reload or a pause) may already be in storage.
      if (photoId) {
        try {
          completionAttempted = true;
          await retrying(() => deps.complete(photoId as string));
          return finishSent(id);
        } catch (error) {
          if (!isNotThere(error)) throw error;
          await deps.remove(photoId).catch(() => undefined);
          set(id, { photoId: undefined });
          photoId = undefined;
          completionAttempted = false;
        }
      }
      for (;;) {
        set(id, { status: "uploading", progress: 0, error: undefined });
        if (!photoId) {
          if (!item.hash) {
            const hash = await deps.fingerprint(item).catch(() => undefined);
            if (hash) {
              set(id, { hash });
              if (seenHashes.has(hash)) return finishDuplicate(id);
              seenHashes.add(hash);
            }
          }
          const created = await retrying(() => deps.create(item));
          if ("duplicate" in created) return finishDuplicate(id);
          photoId = created.photoId;
          set(id, { photoId, upload: created.upload });
        }
        const upload = item.upload;
        let landed = false;
        let rejected: unknown;
        for (let attempt = 0; ; attempt += 1) {
          try {
            if (!upload)
              throw Object.assign(new Error("expired"), { status: 403 });
            await deps.put(
              upload,
              item,
              (progress) => set(id, { progress }),
              signal,
            );
            break;
          } catch (error) {
            if (signal.aborted || isCancelled(error)) throw new Stop();
            const { status = 0 } = asFailure(error);
            if (status === 413)
              throw Object.assign(
                new Error("Larger than this studio’s storage allows."),
                { terminal: true },
              );
            if (!isRetryable(error)) {
              rejected = error;
              break;
            }
            // The photo may have arrived even though the answer was lost.
            try {
              await deps.complete(photoId as string);
              landed = true;
              break;
            } catch {
              /* Not there yet. */
            }
            if (attempt >= retryDelaysMs.length) throw error;
            await pause(retryDelaysMs[attempt] ?? 1000);
          }
        }
        if (rejected) {
          // The upload link was refused (usually expired). Start this photo over once.
          if (restarts >= 1) throw rejected;
          restarts += 1;
          await deps.remove(photoId as string).catch(() => undefined);
          set(id, { photoId: undefined, upload: undefined });
          photoId = undefined;
          continue;
        }
        set(id, { status: "processing", progress: 100 });
        completionAttempted = true;
        if (!landed) await retrying(() => deps.complete(photoId as string));
        return finishSent(id);
      }
    } catch (error) {
      if (error instanceof Stop) {
        // Paused or removed: nothing is lost, the photo simply waits.
        set(id, { status: "queued", error: undefined });
        return "other";
      }
      const message = messageOf(error, "Unable to upload this photo.");
      let recovered = false;
      if (photoId) {
        try {
          recovered = (await deps.photoStatus(photoId)) === "active";
        } catch {
          /* Keep it for an explicit check. */
        }
      }
      const network = isRetryable(error);
      if (recovered) {
        accepted += 1;
        set(id, { status: "complete", progress: 100, error: undefined });
        return "ok";
      }
      if (network && !(error as { terminal?: boolean }).terminal) {
        const paused = countExhausted();
        if (paused || !photoId) {
          // The connection is down, not the photo: keep it waiting so Continue can retry.
          set(id, { status: "queued", error: undefined });
          return "network";
        }
      }
      set(id, {
        status: photoId
          ? completionAttempted
            ? "processing"
            : "unconfirmed"
          : "failed",
        error: photoId
          ? `${completionAttempted ? "Upload confirmation" : "Upload transfer"} was interrupted. Check this upload before choosing the file again. ${message}`
          : message,
      });
      return network ? "network" : "other";
    }
  }

  function countExhausted() {
    // Counts a photo that ran out of retries; once enough in a row do, pause the batch.
    exhaustedInARow += 1;
    if (exhaustedInARow >= stallAfter) {
      stalled = true;
      return true;
    }
    return false;
  }

  function finishDuplicate(id: string): "ok" {
    exhaustedInARow = 0;
    set(id, {
      status: "complete",
      progress: 100,
      error: undefined,
      duplicate: true,
    });
    return "ok";
  }

  function finishSent(id: string): "ok" {
    accepted += 1;
    exhaustedInARow = 0;
    set(id, { status: "processing", progress: 100, error: undefined });
    awaitingProcessing.push(id);
    return "ok";
  }

  const queue = initial
    .filter((item) => item.status === "queued")
    .map((item) => item.id);
  let next = 0;
  const workers = Array.from({ length: concurrency }, async () => {
    while (!stalled && !signal.aborted) {
      const id = queue[next];
      next += 1;
      if (!id) return;
      await uploadOne(id);
    }
  });
  await Promise.all(workers);

  // Wait for the studio's processing job without holding an upload slot.
  const deadline = Date.now() + processingTimeoutMs;
  let pending = [...awaitingProcessing];
  while (pending.length && !signal.aborted) {
    const stillPending: string[] = [];
    for (let start = 0; start < pending.length; start += 6) {
      await Promise.all(
        pending.slice(start, start + 6).map(async (id) => {
          try {
            const status = await deps.photoStatus(items.get(id)?.photoId ?? "");
            if (status === "active") set(id, { status: "complete" });
            else if (status === "failed")
              set(id, {
                status: "failed",
                error:
                  "Photo processing failed. Your original has been kept. Remove this upload to try again.",
              });
            else stillPending.push(id);
          } catch {
            stillPending.push(id);
          }
        }),
      );
    }
    pending = stillPending;
    if (!pending.length || Date.now() >= deadline) break;
    try {
      await deps.sleep(processingPollMs, signal);
    } catch {
      break;
    }
  }
  for (const id of pending)
    set(id, {
      status: "processing",
      error:
        "Upload received. Processing is taking longer than expected; refresh shortly.",
    });
  return { accepted, stalled };
}
