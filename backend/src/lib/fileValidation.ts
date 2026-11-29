import { ALLOWED_PHOTO_TYPES, FILE_SIZE_LIMIT_BYTES } from "./fileConstants";
import type { ValidationResult } from "./validation";

/**
 * Pure validators for Phase 3 file inputs. Messages name the failed rule and
 * never echo the submitted value (file name, text, URL).
 */

export type PhotoMimeType = keyof typeof ALLOWED_PHOTO_TYPES;

/** Why a photo declaration failed; the handler maps this to an error code. */
export type PhotoRejection = "UNSUPPORTED_FILE_TYPE" | "FILE_TOO_LARGE" | "VALIDATION_ERROR";

export type PhotoValidationResult =
  | { ok: true; value: PhotoDeclaration }
  | { ok: false; code: PhotoRejection; field: string; message: string };

export interface PhotoDeclaration {
  fileName: string;
  mimeType: PhotoMimeType;
  sizeBytes: number;
}

export interface NoteInput {
  text: string;
}

export interface LinkInput {
  url: string;
  label: string;
}

export const MAX_FILE_NAME_LENGTH = 100;
export const MAX_NOTE_LENGTH = 10_000;
export const MAX_LINK_URL_LENGTH = 2_048;
export const MAX_LINK_LABEL_LENGTH = 100;

function fail(field: string, message: string): { ok: false; field: string; message: string } {
  return { ok: false, field, message };
}

function isPhotoMimeType(value: string): value is PhotoMimeType {
  return Object.prototype.hasOwnProperty.call(ALLOWED_PHOTO_TYPES, value);
}

function asObject(body: unknown): Record<string, unknown> | null {
  if (typeof body !== "object" || body === null || Array.isArray(body)) return null;
  return body as Record<string, unknown>;
}

/** Validates an Upload_Request body: fileName, mimeType, sizeBytes. */
export function validatePhotoDeclaration(body: unknown): PhotoValidationResult {
  const input = asObject(body);
  if (!input) {
    return { ok: false, code: "VALIDATION_ERROR", field: "body", message: "Request body must be a JSON object" };
  }

  if (typeof input.fileName !== "string") {
    return { ok: false, code: "VALIDATION_ERROR", field: "fileName", message: "fileName must be a string" };
  }
  const fileName = input.fileName.trim();
  if (fileName.length < 1 || fileName.length > MAX_FILE_NAME_LENGTH) {
    return {
      ok: false,
      code: "VALIDATION_ERROR",
      field: "fileName",
      message: "fileName must be 1 to 100 characters",
    };
  }

  if (typeof input.mimeType !== "string" || !isPhotoMimeType(input.mimeType)) {
    return {
      ok: false,
      code: "UNSUPPORTED_FILE_TYPE",
      field: "mimeType",
      message: "mimeType must be image/jpeg, image/png or image/webp",
    };
  }
  const mimeType = input.mimeType;

  const dot = fileName.lastIndexOf(".");
  const extension = dot === -1 ? "" : fileName.slice(dot).toLowerCase();
  const allowedExtensions: readonly string[] = ALLOWED_PHOTO_TYPES[mimeType];
  if (!allowedExtensions.includes(extension)) {
    return {
      ok: false,
      code: "UNSUPPORTED_FILE_TYPE",
      field: "fileName",
      message: "fileName extension must match the declared mimeType",
    };
  }

  const size = input.sizeBytes;
  if (typeof size !== "number" || !Number.isInteger(size) || size < 1) {
    return {
      ok: false,
      code: "VALIDATION_ERROR",
      field: "sizeBytes",
      message: "sizeBytes must be a positive integer",
    };
  }
  if (size > FILE_SIZE_LIMIT_BYTES) {
    return {
      ok: false,
      code: "FILE_TOO_LARGE",
      field: "sizeBytes",
      message: "sizeBytes must not exceed the 10 MB file size limit",
    };
  }

  return { ok: true, value: { fileName, mimeType, sizeBytes: size } };
}

/** Validates a note body: text of 1 to 10,000 characters after trimming. */
export function validateNote(body: unknown): ValidationResult<NoteInput> {
  const input = asObject(body);
  if (!input) return fail("body", "Request body must be a JSON object");
  if (typeof input.text !== "string") return fail("text", "text must be a string");
  const text = input.text.trim();
  if (text.length < 1 || text.length > MAX_NOTE_LENGTH) {
    return fail("text", "text must be 1 to 10000 characters");
  }
  return { ok: true, value: { text } };
}

/** Validates a link body: http(s) URL up to 2,048 characters and a 1 to 100 character label. */
export function validateLink(body: unknown): ValidationResult<LinkInput> {
  const input = asObject(body);
  if (!input) return fail("body", "Request body must be a JSON object");

  if (typeof input.url !== "string") return fail("url", "url must be a string");
  const url = input.url.trim();
  if (url.length < 1 || url.length > MAX_LINK_URL_LENGTH) {
    return fail("url", "url must be 1 to 2048 characters");
  }
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return fail("url", "url must be a valid http or https URL");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return fail("url", "url must use the http or https scheme");
  }

  if (typeof input.label !== "string") return fail("label", "label must be a string");
  const label = input.label.trim();
  if (label.length < 1 || label.length > MAX_LINK_LABEL_LENGTH) {
    return fail("label", "label must be 1 to 100 characters");
  }

  return { ok: true, value: { url, label } };
}

/** True when the first bytes match the file signature of the declared type (JPEG, PNG, WebP). */
export function matchesFileSignature(mimeType: string, bytes: Uint8Array): boolean {
  const at = (i: number): number => bytes[i] ?? -1;
  const startsWith = (sig: number[]): boolean => sig.every((b, i) => at(i) === b);
  switch (mimeType) {
    case "image/jpeg":
      return startsWith([0xff, 0xd8, 0xff]);
    case "image/png":
      return startsWith([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    case "image/webp": {
      // RIFF????WEBP; bytes 4..7 are a size field and are not checked.
      const riff = [0x52, 0x49, 0x46, 0x46].every((b, i) => at(i) === b);
      const webp = [0x57, 0x45, 0x42, 0x50].every((b, i) => at(8 + i) === b);
      return riff && webp;
    }
    default:
      return false;
  }
}
