/**
 * A small record of the batch kept on this device only, so reopening the page
 * can skip photos that were already sent. It holds file names, sizes and
 * server photo ids, never photo bytes.
 */
export type ManifestState = "waiting" | "done" | "problem";
export type ManifestEntry = {
  key: string;
  name: string;
  state: ManifestState;
  photoId?: string;
};

export interface ManifestStore {
  load(galleryId: string): Promise<ManifestEntry[]>;
  save(galleryId: string, entries: ManifestEntry[]): Promise<void>;
  clear(galleryId: string): Promise<void>;
}

export function memoryManifestStore(): ManifestStore {
  const data = new Map<string, ManifestEntry[]>();
  return {
    async load(galleryId) {
      return structuredClone(data.get(galleryId) ?? []);
    },
    async save(galleryId, entries) {
      data.set(galleryId, structuredClone(entries));
    },
    async clear(galleryId) {
      data.delete(galleryId);
    },
  };
}

const DB_NAME = "mjstudio-upload-batches";
const STORE = "batches";

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function run<T>(
  mode: IDBTransactionMode,
  action: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const database = await openDatabase();
  try {
    return await new Promise<T>((resolve, reject) => {
      const request = action(
        database.transaction(STORE, mode).objectStore(STORE),
      );
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  } finally {
    database.close();
  }
}

/** Falls back to memory when the browser blocks storage; uploads never depend on it. */
export function browserManifestStore(): ManifestStore {
  const fallback = memoryManifestStore();
  const usable = () => typeof indexedDB !== "undefined";
  return {
    async load(galleryId) {
      if (!usable()) return fallback.load(galleryId);
      try {
        const value = await run("readonly", (store) => store.get(galleryId));
        return Array.isArray(value) ? (value as ManifestEntry[]) : [];
      } catch {
        return fallback.load(galleryId);
      }
    },
    async save(galleryId, entries) {
      await fallback.save(galleryId, entries);
      if (!usable()) return;
      try {
        await run("readwrite", (store) => store.put(entries, galleryId));
      } catch {
        /* The batch still finishes; only resuming after a reload is lost. */
      }
    },
    async clear(galleryId) {
      await fallback.clear(galleryId);
      if (!usable()) return;
      try {
        await run("readwrite", (store) => store.delete(galleryId));
      } catch {
        /* Nothing to clear. */
      }
    },
  };
}
