/** Named constants for Phase 3 file uploads. Constants only; no logic. */

export const FILE_SIZE_LIMIT_BYTES = 10 * 1024 * 1024; // 10 MB per file
export const CAPACITY_LIMIT_BYTES = 50 * 1024 * 1024; // 50 MB per disk (reservation cap)
export const ITEM_LIMIT = 100; // creator-visible items per disk
export const UPLOAD_URL_TTL_SECONDS = 15 * 60; // 15 minutes
export const DOWNLOAD_URL_TTL_SECONDS = 5 * 60; // 5 minutes
export const KEEP_URL_TTL_SECONDS = 60; // recipient "Keep this" download URL

// Confirmation_Lease duration. The disk-delete safety argument depends on
// LEASE_MS >= 3x the Lambda timeout in template.yaml (currently 10 s).
// Revisit this value whenever the Lambda timeout changes; fileConstants.test.ts enforces the ratio.
export const LEASE_MS = 30_000;
export const MIN_COPY_LEASE_MS = 15_000; // must remain before starting CopyObject
export const LEASE_SAFETY_MS = 5_000; // extra margin before cancel/delete treat a lease as dead
export const DELETE_TIME_BUDGET_MS = 6_000; // one DELETE invocation's working budget

export const ALLOWED_PHOTO_TYPES = {
  "image/jpeg": [".jpg", ".jpeg"],
  "image/png": [".png"],
  "image/webp": [".webp"],
} as const;
