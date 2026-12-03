/**
 * Client-side bounds checks. They mirror the backend limits so the creator gets
 * early feedback; the backend's answer stays authoritative. Pure functions, no I/O.
 */

export const DISK_NAME_MAX = 25;
export const CREATOR_LABEL_MAX = 25;
export const NOTE_MAX = 10_000;
export const LINK_URL_MAX = 2_048;
export const LINK_LABEL_MAX = 100;
export const PHOTO_MAX_BYTES = 10 * 1024 * 1024;

export const PHOTO_TYPES: Readonly<Record<string, readonly string[]>> = {
  "image/jpeg": [".jpg", ".jpeg"],
  "image/png": [".png"],
  "image/webp": [".webp"],
};

export type ValidationResult = { ok: true } | { ok: false; code: string; message: string };

const OK: ValidationResult = { ok: true };
const bad = (code: string, message: string): ValidationResult => ({ ok: false, code, message });

function checkTrimmed(
  value: string,
  min: number,
  max: number,
  code: string,
  message: string,
): ValidationResult {
  const n = value.trim().length;
  return n < min || n > max ? bad(code, message) : OK;
}

export function validateDiskName(name: string): ValidationResult {
  return checkTrimmed(name, 1, DISK_NAME_MAX, "name", "Give the disk a name of 1 to 25 characters.");
}

export function validateCreatorLabel(label: string): ValidationResult {
  return checkTrimmed(label, 0, CREATOR_LABEL_MAX, "creatorLabel", "\"From\" can be up to 25 characters.");
}

export function validateNoteText(text: string): ValidationResult {
  return checkTrimmed(text, 1, NOTE_MAX, "text", "A letter needs 1 to 10,000 characters.");
}

export function validateLinkLabel(label: string): ValidationResult {
  return checkTrimmed(label, 1, LINK_LABEL_MAX, "label", "A link label needs 1 to 100 characters.");
}

export function validateLinkUrl(url: string): ValidationResult {
  const trimmed = url.trim();
  if (trimmed.length < 1 || trimmed.length > LINK_URL_MAX) {
    return bad("url", "A link address needs 1 to 2,048 characters.");
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return bad("url", "Enter a valid web address starting with http:// or https://.");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return bad("url", "Enter a valid web address starting with http:// or https://.");
  }
  return OK;
}

export interface PhotoCandidate {
  name: string;
  type: string;
  size: number;
}

/** Lowercased extension including the dot, or "" when there is none. */
function extensionOf(fileName: string): string {
  const i = fileName.lastIndexOf(".");
  return i < 0 ? "" : fileName.slice(i).toLowerCase();
}

/**
 * Codes: UNSUPPORTED_FILE_TYPE (type not allowed, or extension and MIME type disagree),
 * FILE_TOO_LARGE (over 10 MB), EMPTY_FILE (0 bytes or not a valid size).
 */
export function validatePhoto(file: PhotoCandidate): ValidationResult {
  const allowed = PHOTO_TYPES[file.type.toLowerCase()];
  if (!allowed || !allowed.includes(extensionOf(file.name))) {
    return bad("UNSUPPORTED_FILE_TYPE", "Use a JPEG, PNG or WebP photo whose file name matches its type.");
  }
  if (!Number.isFinite(file.size) || file.size < 1) {
    return bad("EMPTY_FILE", "That file is empty.");
  }
  if (file.size > PHOTO_MAX_BYTES) {
    return bad("FILE_TOO_LARGE", "Photos can be up to 10 MB each.");
  }
  return OK;
}
