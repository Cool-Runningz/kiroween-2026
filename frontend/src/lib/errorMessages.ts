/**
 * The single mapping from Backend error `code` to the Desk_App's own wording
 * (Requirements 13.16, 17.7). Every screen calls `messageFor`; no screen words
 * an error itself.
 *
 * Rules:
 * - Never pass a Backend `error` string in. Only the `code` is read.
 * - Values the creator supplied (file names) come from `context` and are
 *   interpolated by the templates below.
 * - Nothing here logs, and no message shows a status code or response body.
 */

/** Code used by callers when `fetch` itself rejected (no response at all). */
export const NETWORK_ERROR = "NETWORK_ERROR";

export interface ErrorContext {
  /** Name of the file the error concerns. */
  fileName?: string;
  /** Megabytes of room left on the disk (for DISK_FULL). */
  remainingMb?: number;
}

const GENERIC = "Something went wrong. Try again.";
const FILE_FALLBACK = "That file";
const MAX_NAME_LENGTH = 60;

function nameOf(context?: ErrorContext): string {
  const raw = context?.fileName?.trim();
  if (!raw) return FILE_FALLBACK;
  return raw.length > MAX_NAME_LENGTH ? `${raw.slice(0, MAX_NAME_LENGTH - 1)}…` : raw;
}

function roomLeft(context?: ErrorContext): string {
  const mb = context?.remainingMb;
  if (mb === undefined || !Number.isFinite(mb) || mb <= 0) {
    return "There is no room left on this floppy.";
  }
  const rounded = mb < 10 ? Math.round(mb * 10) / 10 : Math.round(mb);
  return `There is about ${rounded} MB of room left on this floppy.`;
}

type Template = (context?: ErrorContext) => string;

const MESSAGES: Record<string, Template> = {
  DISK_FULL: (c) => `${nameOf(c)} would not fit. ${roomLeft(c)}`,
  ITEM_LIMIT_REACHED: () =>
    "This floppy already holds the most it can, 100 items. Remove something to add more.",
  FILE_TOO_LARGE: (c) => `${nameOf(c)} is too big. Photos can be 10 MB at most.`,
  UNSUPPORTED_FILE_TYPE: (c) =>
    `${nameOf(c)} isn't a type this floppy accepts. Only JPEG, PNG and WebP photos.`,
  UPLOAD_INVALID: (c) =>
    `${nameOf(c)} didn't match its type or size, so it was not added. Choose a different file to try again.`,
  STALE_WRITE: () => "This floppy was changed somewhere else. Reload it to keep editing safely.",
  UPLOADS_IN_FLIGHT: () => "Photos are still uploading. Publish once they finish.",
  CONFIRMATION_IN_PROGRESS: () => "Still finishing up. This will just take a moment.",
  OPERATION_IN_PROGRESS: () => "Still finishing up. This will just take a moment.",
  // Silent: the caller refreshes the file list and shows the photo as uploaded.
  ALREADY_COMMITTED: () => "",
  UPLOAD_NOT_FOUND: (c) => `${nameOf(c)} wasn't received. Choose the file again to retry.`,
  DISK_LIMIT_REACHED: () =>
    "You've reached the limit of 50 floppies. Manage your existing ones from My Floppies.",
  VALIDATION_ERROR: () => "Please check what you entered and try again.",
  UNAUTHORIZED: () => "This browser no longer has access to that floppy.",
  NOT_FOUND: () => "That floppy or item isn't there anymore.",
  INTERNAL_ERROR: () => GENERIC,
  NOT_SAVED_YET: () => "Publish the floppy first. Nobody can open it until it has been published once.",
  NO_LINK_YET: () => "This floppy doesn't have a link yet. Turn the link on first.",
  LINK_OFF: () => "This floppy was taken back.",
  CLIPBOARD_FAILED: () => "Couldn't copy the link. Select it and copy it by hand.",
  [NETWORK_ERROR]: () => "Can't reach Floppygram right now. Check your connection and try again.",
};

/**
 * Message for a Backend error code. Unknown codes get the generic retryable
 * message. An empty string means "show nothing" (ALREADY_COMMITTED).
 */
export function messageFor(code: string, context?: ErrorContext): string {
  const template = Object.prototype.hasOwnProperty.call(MESSAGES, code) ? MESSAGES[code] : undefined;
  return template ? template(context) : GENERIC;
}
