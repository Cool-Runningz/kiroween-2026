// The only module that touches token storage. It never logs, never builds a
// URL containing the token, and never sends it anywhere.

const STORAGE_KEY = "floppygram:management-token";
const FRAGMENT_PATTERN = /^#t=([A-Za-z0-9_\-.~%]+)$/;

export interface StoredToken {
  token: string;
  remembered: boolean;
}

function safeGet(storage: () => Storage, key: string): string | null {
  try {
    return storage().getItem(key);
  } catch {
    return null;
  }
}

function safeSet(storage: () => Storage, key: string, value: string): void {
  try {
    storage().setItem(key, value);
  } catch {
    // Storage may be unavailable (private mode, quota). The in-memory token still works.
  }
}

function safeRemove(storage: () => Storage, key: string): void {
  try {
    storage().removeItem(key);
  } catch {
    // Nothing to clear.
  }
}

const session = () => window.sessionStorage;
const local = () => window.localStorage;

/**
 * Reads `#t=<token>` from the URL fragment and removes the fragment from the
 * address bar with `history.replaceState`. Returns null when there is none.
 */
export function consumeTokenFromFragment(): string | null {
  const match = FRAGMENT_PATTERN.exec(window.location.hash);
  if (!match) return null;
  let token: string;
  try {
    token = decodeURIComponent(match[1]);
  } catch {
    token = match[1];
  }
  window.history.replaceState(
    window.history.state,
    "",
    `${window.location.pathname}${window.location.search}`,
  );
  return token || null;
}

/** Returns the stored token, preferring this tab's sessionStorage over localStorage. */
export function loadStoredToken(): StoredToken | null {
  const fromSession = safeGet(session, STORAGE_KEY);
  if (fromSession) return { token: fromSession, remembered: false };
  const fromLocal = safeGet(local, STORAGE_KEY);
  if (fromLocal) return { token: fromLocal, remembered: true };
  return null;
}

/** Persists to sessionStorage by default, or to localStorage only when `remember` is true. */
export function persistToken(token: string, remember: boolean): void {
  if (remember) {
    safeSet(local, STORAGE_KEY, token);
    safeRemove(session, STORAGE_KEY);
  } else {
    safeSet(session, STORAGE_KEY, token);
    safeRemove(local, STORAGE_KEY);
  }
}

export function clearStoredToken(): void {
  safeRemove(session, STORAGE_KEY);
  safeRemove(local, STORAGE_KEY);
}

/** Resolves the token at startup: a fragment wins and is persisted; else storage. */
export function initialToken(): StoredToken | null {
  // A recipient page (/d) leaves any `#t=` fragment alone.
  if (window.location.pathname === "/d") return loadStoredToken();
  const fromFragment = consumeTokenFromFragment();
  if (fromFragment) {
    persistToken(fromFragment, false);
    return { token: fromFragment, remembered: false };
  }
  return loadStoredToken();
}
