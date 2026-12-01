import { ALLOWED_PHOTO_TYPES } from "./fileConstants";

const CANONICAL_EXTENSION: Record<string, string> = {
  "image/jpeg": ".jpg",
  "image/png": ".png",
  "image/webp": ".webp",
};

const MAX_BASE_LENGTH = 100;

function trimEdges(value: string): string {
  return value.replace(/^[ ._]+|[ ._]+$/g, "");
}

/**
 * Builds a file name that is always safe inside `attachment; filename="<name>"`.
 * The result matches /^[A-Za-z0-9 ._()-]{1,104}$/ and ends in the extension for the MIME type.
 */
export function sanitizeDownloadName(fileName: string, mimeType: string): string {
  const ext = CANONICAL_EXTENSION[mimeType] ?? ".bin";
  const accepted: readonly string[] =
    (ALLOWED_PHOTO_TYPES as Record<string, readonly string[]>)[mimeType] ?? [];

  let name = String(fileName ?? "")
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .replace(/[^A-Za-z0-9 ._()-]/g, "_")
    .replace(/_+/g, "_")
    .replace(/ +/g, " ");

  // Drop an extension that already matches the type; the canonical one is added back below.
  const lower = name.toLowerCase();
  const own = accepted.find((e) => lower.endsWith(e));
  if (own) name = name.slice(0, name.length - own.length);
  name = trimEdges(name);

  // 100 characters, or less for ".webp" so the whole name stays within 104.
  const base = trimEdges(name.slice(0, Math.min(MAX_BASE_LENGTH, 104 - ext.length))) || "photo";
  return `${base}${ext}`;
}
