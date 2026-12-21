/** Rules for what the studio may send, checked before anything leaves the device. */
export const MAX_UPLOAD_BYTES = 50 * 1024 * 1024;

const ACCEPTED: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
};
const RAW_EXTENSIONS = new Set([
  "3fr",
  "ari",
  "arw",
  "cr2",
  "cr3",
  "crw",
  "dcr",
  "dng",
  "erf",
  "iiq",
  "kdc",
  "mef",
  "mos",
  "mrw",
  "nef",
  "nrw",
  "orf",
  "pef",
  "raf",
  "raw",
  "rw2",
  "rwl",
  "sr2",
  "srf",
  "srw",
  "x3f",
]);
const HEIC_EXTENSIONS = new Set(["heic", "heif", "hif"]);

export type FileCheck =
  | { ok: true; mimeType: string }
  | { ok: false; reason: string };

function extensionOf(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot < 0 ? "" : name.slice(dot + 1).toLowerCase();
}

/** One short, plain reason per refused file, never a technical error. */
export function checkUploadFile(file: {
  name: string;
  size: number;
  type: string;
}): FileCheck {
  const extension = extensionOf(file.name);
  if (RAW_EXTENSIONS.has(extension))
    return {
      ok: false,
      reason: "RAW files can’t be shown to clients. Export a JPEG first.",
    };
  if (HEIC_EXTENSIONS.has(extension) || /^image\/hei[cf]/i.test(file.type))
    return {
      ok: false,
      reason: "HEIC isn’t supported yet. Export a JPEG first.",
    };
  const byExtension = ACCEPTED[extension];
  const byType = Object.values(ACCEPTED).includes(file.type.toLowerCase())
    ? file.type.toLowerCase()
    : undefined;
  const mimeType = byType ?? byExtension;
  if (!mimeType)
    return { ok: false, reason: "Only JPEG, PNG or WebP photos can be added." };
  if (file.size < 1) return { ok: false, reason: "This file is empty." };
  if (file.size > MAX_UPLOAD_BYTES)
    return { ok: false, reason: "Larger than 50 MB. Export a smaller JPEG." };
  return { ok: true, mimeType };
}

/** Identity of a chosen file across page reloads. The browser keeps no file path. */
export function fileFingerprintKey(file: {
  name: string;
  size: number;
  lastModified: number;
}): string {
  return `${file.name}|${file.size}|${file.lastModified}`;
}
