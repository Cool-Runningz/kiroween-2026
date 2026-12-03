/**
 * Pure state machine for one photo upload row (Correctness Property 5).
 *
 * `uploadReducer(row, event)` returns the next row, or `null` when the row is gone for good
 * (committed, cancelled, or rejected as invalid). Events are the outcomes of the API calls and
 * the transfer, so the machine runs without a network. Events that make no sense in the current
 * state are ignored (the same row is returned), so late callbacks cannot corrupt a row.
 *
 * States:
 *   (none) --started--> uploading --transferred--> confirming --confirmed--> (none)
 *   uploading --transferFailed--> failed
 *   confirming --confirmFailed(CONFIRMATION_IN_PROGRESS)--> confirming   (up to 5 attempts, then failed)
 *   confirming --confirmFailed(ALREADY_COMMITTED)--> (none)              (success)
 *   confirming --confirmFailed(UPLOAD_INVALID)--> (none)                 (reservation released, no retry)
 *   confirming --confirmFailed(other, UPLOAD_NOT_FOUND included)--> failed
 *   failed --retryStarted--> uploading
 *   failed --retryFailed--> failed (error updated), or (none) on ALREADY_COMMITTED
 *   any --cancelled--> (none);  any --cancelFailed(ALREADY_COMMITTED)--> (none)
 *   (none) --restored--> failed   (pending upload found after a reload; the file bytes are gone)
 *
 * Signed upload URLs never appear in a row or an event. The controller keeps them in a closure.
 */

export type UploadStatus = "uploading" | "confirming" | "failed";

/**
 * Local transfer state for one photo row. Signed upload URLs are deliberately not part of
 * this shape: they stay in the closure of the code doing the transfer, in memory only.
 */
export interface UploadRowState {
  fileId: string;
  diskId: string;
  fileName: string;
  sizeBytes: number;
  status: UploadStatus;
  /** Fraction in [0, 1]. */
  progress: number;
  /** Confirm calls made in the current cycle (0 until the transfer finishes). Never above MAX_CONFIRM_ATTEMPTS. */
  attempts: number;
  /** Backend error code (or NETWORK_ERROR) for `messageFor`. Never a URL or response body. */
  errorCode: string | null;
  /** While confirming after CONFIRMATION_IN_PROGRESS: how long to wait before the next confirm call. */
  retryAfterMs: number | null;
}

export type UploadEvent =
  /** `requestUpload` succeeded and the transfer starts. */
  | { type: "started"; fileId: string; diskId: string; fileName: string; sizeBytes: number }
  /** A pending upload came back from the server after a reload. */
  | { type: "restored"; fileId: string; diskId: string; fileName: string; sizeBytes: number }
  | { type: "progress"; fraction: number }
  /** The transfer to storage finished with a 2xx; the first confirm call is next. */
  | { type: "transferred" }
  /** The transfer failed (network error or non-2xx). `code` defaults to NETWORK_ERROR. */
  | { type: "transferFailed"; code?: string }
  | { type: "confirmed" }
  | { type: "confirmFailed"; code: string; retryAfterSeconds?: number }
  /** `retryUpload` succeeded and returned a new URL; the transfer starts again. */
  | { type: "retryStarted" }
  | { type: "retryFailed"; code: string }
  /** `cancelUpload` succeeded, or the row was removed. */
  | { type: "cancelled" }
  | { type: "cancelFailed"; code: string };

/** Confirm calls allowed per cycle (Requirement 11.8). */
export const MAX_CONFIRM_ATTEMPTS = 5;
/** Cancel calls allowed while the backend answers CONFIRMATION_IN_PROGRESS (Requirement 11.12). */
export const MAX_CANCEL_ATTEMPTS = 5;
/** Wait used when the backend sent no Retry-After. */
export const DEFAULT_RETRY_AFTER_MS = 2000;
const MIN_RETRY_AFTER_MS = 1000;
const MAX_RETRY_AFTER_MS = 30_000;

const NETWORK_ERROR = "NETWORK_ERROR";
const BUSY_CODES = new Set(["CONFIRMATION_IN_PROGRESS", "OPERATION_IN_PROGRESS"]);

/** Milliseconds to wait before the next confirm or cancel call. 2 s when undefined, clamped to 1-30 s. */
export function retryDelayMs(retryAfterSeconds?: number): number {
  if (retryAfterSeconds === undefined || !Number.isFinite(retryAfterSeconds)) return DEFAULT_RETRY_AFTER_MS;
  return Math.min(MAX_RETRY_AFTER_MS, Math.max(MIN_RETRY_AFTER_MS, Math.round(retryAfterSeconds * 1000)));
}

function clamp01(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.min(1, Math.max(0, n));
}

function newRow(
  event: Extract<UploadEvent, { type: "started" | "restored" }>,
  status: UploadStatus,
  errorCode: string | null,
): UploadRowState {
  return {
    fileId: event.fileId,
    diskId: event.diskId,
    fileName: event.fileName,
    sizeBytes: event.sizeBytes,
    status,
    progress: 0,
    attempts: 0,
    errorCode,
    retryAfterMs: null,
  };
}

export function uploadReducer(row: UploadRowState | null, event: UploadEvent): UploadRowState | null {
  if (row === null) {
    if (event.type === "started") return newRow(event, "uploading", null);
    // The bytes are gone after a reload, so the only way forward is "Try again" with a re-chosen file, or "Remove".
    if (event.type === "restored") return newRow(event, "failed", "UPLOAD_NOT_FOUND");
    return null;
  }

  switch (event.type) {
    case "started":
    case "restored":
      return row; // a row with this id already exists

    case "progress":
      return row.status === "uploading" ? { ...row, progress: clamp01(event.fraction) } : row;

    case "transferred":
      if (row.status !== "uploading") return row;
      return { ...row, status: "confirming", progress: 1, attempts: 1, errorCode: null, retryAfterMs: null };

    case "transferFailed":
      if (row.status !== "uploading") return row;
      return { ...row, status: "failed", errorCode: event.code ?? NETWORK_ERROR, retryAfterMs: null };

    case "confirmed":
      return row.status === "confirming" ? null : row;

    case "confirmFailed": {
      if (row.status !== "confirming") return row;
      if (event.code === "ALREADY_COMMITTED") return null;
      if (event.code === "UPLOAD_INVALID") return null;
      if (BUSY_CODES.has(event.code)) {
        if (row.attempts >= MAX_CONFIRM_ATTEMPTS) {
          return { ...row, status: "failed", errorCode: event.code, retryAfterMs: null };
        }
        return {
          ...row,
          attempts: row.attempts + 1,
          errorCode: null,
          retryAfterMs: retryDelayMs(event.retryAfterSeconds),
        };
      }
      return { ...row, status: "failed", errorCode: event.code, retryAfterMs: null };
    }

    case "retryStarted":
      if (row.status !== "failed") return row;
      return { ...row, status: "uploading", progress: 0, attempts: 0, errorCode: null, retryAfterMs: null };

    case "retryFailed":
      if (row.status !== "failed") return row;
      if (event.code === "ALREADY_COMMITTED") return null;
      return { ...row, errorCode: event.code };

    case "cancelled":
      return null;

    case "cancelFailed":
      if (event.code === "ALREADY_COMMITTED") return null;
      // CONFIRMATION_IN_PROGRESS: the upload is finishing. The controller retries the cancel, bounded.
      if (BUSY_CODES.has(event.code)) return row;
      return row.status === "failed" ? { ...row, errorCode: event.code } : row;
  }
}

/** Applies an event to the row for `fileId` inside a fileId -> row map. Returns the same map if nothing changed. */
export function reduceUploads(
  uploads: Record<string, UploadRowState>,
  fileId: string,
  event: UploadEvent,
): Record<string, UploadRowState> {
  const current = uploads[fileId] ?? null;
  const next = uploadReducer(current, event);
  if (next === current) return uploads;
  if (next === null) {
    const { [fileId]: _gone, ...rest } = uploads;
    return rest;
  }
  return { ...uploads, [fileId]: next };
}

/**
 * Rows that still hold a backend reservation: uploading, confirming and failed. The backend
 * keeps `pendingUploadCount` raised (and Save blocked) until each is confirmed or cancelled.
 */
export function pendingCount(uploads: Record<string, UploadRowState>, diskId?: string): number {
  return Object.values(uploads).filter((u) => diskId === undefined || u.diskId === diskId).length;
}

/** Rows that occupy a transfer slot (the controller allows 2 at a time). */
export function activeCount(uploads: Record<string, UploadRowState>, diskId?: string): number {
  return Object.values(uploads).filter(
    (u) => u.status !== "failed" && (diskId === undefined || u.diskId === diskId),
  ).length;
}

export function failedCount(uploads: Record<string, UploadRowState>, diskId?: string): number {
  return Object.values(uploads).filter((u) => u.status === "failed" && (diskId === undefined || u.diskId === diskId))
    .length;
}

/** Whether to offer "Try again": a failed row. (UPLOAD_INVALID rows are removed, so none are left to retry.) */
export function canRetry(row: UploadRowState): boolean {
  return row.status === "failed";
}

/**
 * Maps a thrown value to the code stored in `errorCode` and passed to events. Reads only the
 * `code` of an API error; anything else (fetch rejection, storage transfer failure) is NETWORK_ERROR.
 * Never reads messages, URLs or bodies.
 */
export function uploadErrorCode(error: unknown): string {
  if (typeof error === "object" && error !== null && "code" in error) {
    const code = (error as { code: unknown }).code;
    if (typeof code === "string" && code.length > 0) return code;
  }
  return NETWORK_ERROR;
}

/** `retryAfterSeconds` from an API error, if present and numeric. */
export function retryAfterSecondsOf(error: unknown): number | undefined {
  if (typeof error === "object" && error !== null && "retryAfterSeconds" in error) {
    const value = (error as { retryAfterSeconds: unknown }).retryAfterSeconds;
    if (typeof value === "number" && Number.isFinite(value)) return value;
  }
  return undefined;
}

/** True for the abort a user cancel causes in the transfer; the controller ignores it. */
export function isAbort(error: unknown): boolean {
  return typeof error === "object" && error !== null && (error as { aborted?: unknown }).aborted === true;
}

/** The note under the add controls while photos are uploading or failed (Req 11.6); "" when none. */
export function uploadStatusNote(uploads: Record<string, UploadRowState>, diskId: string): string {
  const pending = pendingCount(uploads, diskId);
  const failed = failedCount(uploads, diskId);
  const active = pending - failed;
  const plural = (n: number) => `${n} ${n === 1 ? "photo" : "photos"}`;
  if (active > 0) return `${plural(active)} still uploading. Publishing is paused until they finish.`;
  if (failed > 0) return `${plural(failed)} didn't upload. Try again or remove ${failed === 1 ? "it" : "them"}. Publishing is paused until then.`;
  return "";
}
