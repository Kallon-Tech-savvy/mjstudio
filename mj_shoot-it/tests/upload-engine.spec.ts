import { expect, test } from "@playwright/test";
import {
  type EngineItem,
  runUploads,
  type UploadDeps,
} from "../src/features/studio/upload/upload-engine";
import { memoryManifestStore } from "../src/features/studio/upload/upload-manifest";
import {
  checkUploadFile,
  fileFingerprintKey,
  MAX_UPLOAD_BYTES,
} from "../src/features/studio/upload/upload-rules";

const file = (
  name: string,
  size = 10,
  type = "image/jpeg",
  lastModified = 1,
) => ({
  name,
  size,
  type,
  lastModified,
});

test.describe("file rules", () => {
  test("accepts JPEG, PNG and WebP up to 50 MB", () => {
    for (const [name, type] of [
      ["a.jpg", "image/jpeg"],
      ["a.JPEG", "image/jpeg"],
      ["a.png", "image/png"],
      ["a.webp", "image/webp"],
      ["a.jpg", ""],
    ] as const)
      expect(checkUploadFile(file(name, 10, type))).toMatchObject({ ok: true });
    expect(checkUploadFile(file("a.jpg", MAX_UPLOAD_BYTES))).toMatchObject({
      ok: true,
    });
  });
  test("refuses RAW, HEIC, other types, empty and oversize files with a plain reason", () => {
    const reason = (f: ReturnType<typeof file>) => {
      const result = checkUploadFile(f);
      return result.ok ? "" : result.reason;
    };
    expect(reason(file("a.CR3", 10, ""))).toMatch(/RAW/);
    expect(reason(file("a.nef"))).toMatch(/RAW/);
    expect(reason(file("a.heic", 10, "image/heic"))).toMatch(/HEIC/);
    expect(reason(file("a.jpg", 10, "image/heif"))).toMatch(/HEIC/);
    expect(reason(file("a.pdf", 10, "application/pdf"))).toMatch(
      /JPEG, PNG or WebP/,
    );
    expect(reason(file("a.jpg", 0))).toMatch(/empty/);
    expect(reason(file("a.jpg", MAX_UPLOAD_BYTES + 1))).toMatch(/50 MB/);
  });
  test("fingerprint distinguishes name, size and date", () => {
    expect(fileFingerprintKey(file("a.jpg"))).not.toBe(
      fileFingerprintKey(file("a.jpg", 11)),
    );
    expect(fileFingerprintKey(file("a.jpg"))).not.toBe(
      fileFingerprintKey(file("a.jpg", 10, "image/jpeg", 2)),
    );
  });
  test("the manifest store keeps names and ids only and clears", async () => {
    const store = memoryManifestStore();
    await store.save("g", [
      { key: "k", name: "a.jpg", state: "done", photoId: "p" },
    ]);
    expect(await store.load("g")).toEqual([
      { key: "k", name: "a.jpg", state: "done", photoId: "p" },
    ]);
    await store.clear("g");
    expect(await store.load("g")).toEqual([]);
  });
});

type Failure = Error & { status?: number; kind?: string };
const failure = (status: number, kind = "http"): Failure =>
  Object.assign(new Error(`failed ${status}`), { status, kind });

function items(count: number): EngineItem[] {
  return Array.from({ length: count }, (_, i) => ({
    id: `i${i}`,
    key: `k${i}`,
    file: Object.assign(new Blob(["x"]), { name: `p${i}.jpg` }),
    mimeType: "image/jpeg",
    status: "queued" as const,
    progress: 0,
  }));
}

function harness(overrides: Partial<UploadDeps> = {}) {
  const log = {
    creates: [] as string[],
    puts: [] as string[],
    completes: [] as string[],
    removes: [] as string[],
    active: 0,
    maxActive: 0,
  };
  const states = new Map<string, EngineItem>();
  const deps: UploadDeps = {
    async create(item) {
      log.creates.push(item.id);
      return {
        photoId: `photo-${item.id}-${log.creates.length}`,
        upload: { method: "PUT", url: "https://storage.test/u", expiresAt: "" },
      };
    },
    async put(_upload, item) {
      log.puts.push(item.id);
      log.active += 1;
      log.maxActive = Math.max(log.maxActive, log.active);
      await new Promise((resolve) => setTimeout(resolve, 5));
      log.active -= 1;
    },
    async complete(photoId) {
      log.completes.push(photoId);
    },
    async remove(photoId) {
      log.removes.push(photoId);
    },
    async photoStatus() {
      return "active";
    },
    fingerprint: async () => undefined,
    sleep: async () => undefined,
    waitOnline: async () => undefined,
    ...overrides,
  };
  const run = async (batch: EngineItem[], options = {}) => {
    for (const item of batch) states.set(item.id, { ...item });
    return runUploads(
      batch,
      deps,
      (id, patch) => Object.assign(states.get(id) as EngineItem, patch),
      new AbortController().signal,
      { retryDelaysMs: [1, 1, 1], processingPollMs: 1, ...options },
    );
  };
  return { log, states, run };
}

test.describe("upload engine", () => {
  test("sends eight at a time and every photo exactly once", async () => {
    const h = harness();
    const result = await h.run(items(12));
    expect(h.log.maxActive).toBe(8);
    expect(h.log.puts).toHaveLength(12);
    expect(new Set(h.log.puts).size).toBe(12);
    expect(result).toEqual({ accepted: 12, stalled: false });
    expect([...h.states.values()].every((i) => i.status === "complete")).toBe(
      true,
    );
  });

  test("a brief drop is retried without creating the photo again", async () => {
    let calls = 0;
    const h = harness({
      async put() {
        calls += 1;
        if (calls <= 2) throw failure(0, "network");
      },
      async complete() {
        if (calls <= 2) throw failure(409);
      },
    });
    const result = await h.run(items(1));
    expect(result.accepted).toBe(1);
    expect(h.log.creates).toHaveLength(1);
    expect(calls).toBe(3);
  });

  test("a transfer that arrived but lost its answer is confirmed, not sent twice", async () => {
    let puts = 0;
    const h = harness({
      async put() {
        puts += 1;
        throw failure(0, "timeout");
      },
    });
    const result = await h.run(items(1));
    expect(result.accepted).toBe(1);
    expect(puts).toBe(1);
  });

  test("a refused or expired link starts that photo over once", async () => {
    let puts = 0;
    const h = harness({
      async put() {
        puts += 1;
        if (puts === 1) throw failure(403);
      },
    });
    const result = await h.run(items(1));
    expect(result.accepted).toBe(1);
    expect(h.log.creates).toHaveLength(2);
    expect(h.log.removes).toHaveLength(1);
  });

  test("a storage size refusal is final and is not retried", async () => {
    let puts = 0;
    const h = harness({
      async put() {
        puts += 1;
        throw failure(413);
      },
      photoStatus: async () => "pending",
    });
    await h.run(items(1));
    expect(puts).toBe(1);
    expect([...h.states.values()][0]?.status).not.toBe("complete");
  });

  test("a dead connection pauses the batch and keeps the rest waiting", async () => {
    const h = harness({
      async create() {
        throw failure(0, "network");
      },
    });
    const result = await h.run(items(20), { stallAfter: 3 });
    expect(result.stalled).toBe(true);
    const waiting = [...h.states.values()].filter((i) => i.status === "queued");
    expect(waiting.length).toBe(20);
  });

  test("a photo saved earlier is confirmed, not uploaded again", async () => {
    const h = harness();
    const batch = items(2);
    batch[0] = { ...(batch[0] as EngineItem), photoId: "saved-photo" };
    const result = await h.run(batch);
    expect(result.accepted).toBe(2);
    expect(h.log.creates).toEqual(["i1"]);
    expect(h.log.completes).toContain("saved-photo");
  });

  test("a saved photo that never reached storage is replaced", async () => {
    const h = harness({
      async complete(photoId) {
        if (photoId === "saved-photo") throw failure(409);
      },
    });
    const batch = items(1);
    batch[0] = { ...(batch[0] as EngineItem), photoId: "saved-photo" };
    const result = await h.run(batch);
    expect(result.accepted).toBe(1);
    expect(h.log.removes).toEqual(["saved-photo"]);
    expect(h.log.creates).toHaveLength(1);
  });

  test("identical files in one batch are sent once", async () => {
    const h = harness({
      fingerprint: async (item) =>
        item.id === "i2" ? "same" : item.id === "i0" ? "same" : item.id,
    });
    const result = await h.run(items(4));
    expect(h.log.creates).toEqual(["i0", "i1", "i3"]);
    expect(result.accepted).toBe(3);
    expect(h.states.get("i2")).toMatchObject({
      status: "complete",
      duplicate: true,
    });
  });

  test("a photo the gallery already holds is skipped and counted as a duplicate", async () => {
    const h = harness({
      fingerprint: async () => "abc",
      create: async () => ({ duplicate: true as const, photoId: "existing" }),
    });
    const result = await h.run(items(1));
    expect(h.log.puts).toHaveLength(0);
    expect(result.accepted).toBe(0);
    expect(h.states.get("i0")).toMatchObject({
      status: "complete",
      duplicate: true,
    });
  });

  test("a browser that cannot fingerprint still uploads everything", async () => {
    const h = harness({
      fingerprint: async () => {
        throw new Error("no subtle crypto");
      },
    });
    const result = await h.run(items(3));
    expect(result.accepted).toBe(3);
  });
});
