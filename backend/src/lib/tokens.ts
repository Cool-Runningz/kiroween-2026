import { createHash, randomBytes } from "node:crypto";

const TOKEN_FORMAT = /^[A-Za-z0-9_-]{43}$/;

/** 32 cryptographically random bytes, base64url-encoded without padding (43 characters). */
export function generateManagementToken(): string {
  return randomBytes(32).toString("base64url");
}

/** Lowercase hex SHA-256 digest of the token string. */
export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/** True iff the string is exactly 43 base64url characters with no padding. */
export function isValidTokenFormat(token: string): boolean {
  return typeof token === "string" && TOKEN_FORMAT.test(token);
}
