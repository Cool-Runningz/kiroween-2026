// Sharing_Token types and the fragment reader. Never logs, never builds a URL with the
// token, never touches storage, and never edits the address bar.

declare const sharingBrand: unique symbol;

/** A Sharing_Token. Only api/shared.ts accepts it. */
export type SharingToken = string & { readonly [sharingBrand]: true };

/** Any string that is not a SharingToken. Creator API functions take this instead of `string`. */
export type CreatorToken = string & { readonly [sharingBrand]?: never };

export type FragmentResult =
  | { kind: "token"; token: SharingToken }
  | { kind: "malformed" }
  | { kind: "none" };

const SHARING_FRAGMENT = /^#s=([A-Za-z0-9_-]{43})$/;

// In-memory copy of the last token read; cleared by forgetSharingToken().
let held: SharingToken | null = null;

/**
 * Reads `#s=<43 base64url chars>` from location.hash. A pure reader: it does not call
 * history.replaceState and does not remove the fragment, so it is safe to call repeatedly.
 */
export function readSharingFragment(): FragmentResult {
  const hash = window.location.hash;
  const match = SHARING_FRAGMENT.exec(hash);
  if (match) {
    held = match[1] as SharingToken;
    return { kind: "token", token: held };
  }
  // Only a `#s=` fragment counts; anything else (`#t=`, `#`, empty) is "none".
  return hash.startsWith("#s=") ? { kind: "malformed" } : { kind: "none" };
}

/** Drops the in-memory copy. The address bar is not touched. */
export function forgetSharingToken(): void {
  held = null;
}
