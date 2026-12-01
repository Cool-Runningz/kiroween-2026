import { createHmac, timingSafeEqual } from "node:crypto";
import { hashToken } from "./tokens";

export const SHARE_SECRET_ENV = "SHARE_TOKEN_SECRET";

const MIN_SECRET_BYTES = 32;
const HEX_FORMAT = /^(?:[0-9a-fA-F]{2})+$/;

/**
 * Thrown when the share secret is missing, not hex, or shorter than 32 bytes.
 * The message is fixed and never contains the secret. Creator sharing routes
 * map this to 500 INTERNAL_ERROR and log only { errorName, context }.
 */
export class ShareSecretUnavailable extends Error {
  constructor() {
    super("Share secret is unavailable");
    this.name = "ShareSecretUnavailable";
  }
}

/** Reads SHARE_TOKEN_SECRET as hex on each call. Throws ShareSecretUnavailable if missing, not hex, or under 32 bytes. Never logs the value. */
export function getShareSecret(): Buffer {
  const raw = process.env[SHARE_SECRET_ENV];
  if (!raw || !HEX_FORMAT.test(raw)) {
    throw new ShareSecretUnavailable();
  }
  const secret = Buffer.from(raw, "hex");
  if (secret.length < MIN_SECRET_BYTES) {
    throw new ShareSecretUnavailable();
  }
  return secret;
}

/** base64url(HMAC-SHA256(secret, `share:${diskId}:${counter}`)), always 43 characters. */
export function deriveSharingToken(secret: Buffer, diskId: string, counter: number): string {
  return createHmac("sha256", secret).update(`share:${diskId}:${counter}`).digest("base64url");
}

/** `SHARE#${hashToken(token)}`, reusing the SHA-256 hex helper in lib/tokens.ts. */
export function shareKeyFor(token: string): string {
  return `SHARE#${hashToken(token)}`;
}

/** timingSafeEqual on equal-length buffers; false for different lengths or a missing value. */
export function shareKeysEqual(stored: string | undefined, presented: string): boolean {
  if (typeof stored !== "string" || typeof presented !== "string" || stored.length === 0) {
    return false;
  }
  const a = Buffer.from(stored, "utf8");
  const b = Buffer.from(presented, "utf8");
  if (a.length !== b.length) {
    return false;
  }
  return timingSafeEqual(a, b);
}

/**
 * Computes needsNewLink for one read. Derives the token from the CURRENT secret,
 * the diskId and the stored shareCounter, hashes it, and compares with the stored
 * GSI2PK in constant time. Writes nothing.
 * A disk with no shareCounter has no link yet: { needsNewLink: false } and no token.
 */
export function checkDisplayableLink(
  secret: Buffer,
  disk: { diskId: string; shareCounter?: number; GSI2PK?: string },
): { needsNewLink: false; token?: string } | { needsNewLink: true } {
  if (typeof disk.shareCounter !== "number") {
    return { needsNewLink: false };
  }
  const token = deriveSharingToken(secret, disk.diskId, disk.shareCounter);
  if (shareKeysEqual(disk.GSI2PK, shareKeyFor(token))) {
    return { needsNewLink: false, token };
  }
  return { needsNewLink: true };
}
