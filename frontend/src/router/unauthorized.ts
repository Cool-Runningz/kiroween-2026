import { useSyncExternalStore } from "react";
import { ApiError } from "../api/client";

let unauthorized = false;
const listeners = new Set<() => void>();

function emit(next: boolean) {
  if (unauthorized === next) return;
  unauthorized = next;
  listeners.forEach((l) => l());
}

export function clearUnauthorized(): void {
  emit(false);
}

/**
 * Screens call this from their catch blocks. Returns true when the error was a
 * 401 and the global "no longer has access" alert is now showing, so the screen
 * should not show its own message for it.
 */
export function handleUnauthorized(error: unknown): boolean {
  if (error instanceof ApiError && error.status === 401) {
    emit(true);
    return true;
  }
  return false;
}

export function useUnauthorized(): boolean {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => unauthorized,
  );
}
