import { useSyncExternalStore } from "react";
import { useStore } from "../store";
import { matchRoute } from "./routes";

/** Set once the user has navigated, so the first page load does not steal focus. */
let hasNavigated = false;
const listeners = new Set<() => void>();

function notify() {
  listeners.forEach((l) => l());
}

/**
 * A screen can register one guard to intercept in-app navigation and the browser Back button
 * (Req 1.6, 12.7). `request` receives a `proceed` callback that completes the navigation later.
 */
export interface LeaveGuard {
  /** True while leaving the current screen should be held. Moves within the same path are never held. */
  isBlocking(): boolean;
  request(proceed: () => void): void;
}

let guard: LeaveGuard | null = null;
const pathOf = (href: string) => new URL(href, "http://x").pathname;
/** The URL the user is on, so a blocked Back can put it back. */
let lastHref = typeof window === "undefined" ? "" : window.location.href;

/** Registers the guard. Returns a function that removes it (only if it is still the active one). */
export function setLeaveGuard(next: LeaveGuard): () => void {
  guard = next;
  return () => {
    if (guard === next) guard = null;
  };
}

if (typeof window !== "undefined") {
  // Registered at import time so it runs before every other popstate listener, and can put the
  // URL back before anything re-renders for the new path.
  window.addEventListener("popstate", () => {
    const target = window.location.href;
    if (guard && guard.isBlocking() && window.location.pathname !== pathOf(lastHref)) {
      window.history.pushState(null, "", lastHref);
      guard.request(() => {
        hasNavigated = true;
        window.history.pushState(null, "", target);
        lastHref = target;
        notify();
      });
      return;
    }
    lastHref = target;
  });
}

export function navigate(to: string, options: { replace?: boolean; force?: boolean } = {}): void {
  if (to === currentPath()) return;
  if (!options.force && guard && guard.isBlocking() && to.split(/[?#]/)[0] !== window.location.pathname) {
    guard.request(() => navigate(to, { ...options, force: true }));
    return;
  }
  hasNavigated = true;
  // Req 3.1: a fresh navigation into a disk starts at the sleeve. Back/Forward (popstate)
  // and reloads do not pass through here, so Back/Forward keep the step. Files and unsaved
  // state are not touched.
  const route = matchRoute(to.split("?")[0]);
  if (route.name === "disk" && route.params.diskId) {
    const diskId = route.params.diskId;
    useStore.setState((s) => {
      const { [diskId]: _drop, ...rest } = s.deskStageByDisk;
      return { deskStageByDisk: rest };
    });
  }
  if (options.replace) window.history.replaceState(null, "", to);
  else window.history.pushState(null, "", to);
  lastHref = window.location.href;
  notify();
}

export function currentPath(): string {
  return window.location.pathname + window.location.search;
}

export function hasNavigatedYet(): boolean {
  return hasNavigated;
}

/** An in-screen step change counts as navigation, so the new screen takes focus. */
export function markNavigated(): void {
  hasNavigated = true;
}

/** Test helper. */
export function resetNavigationState(): void {
  hasNavigated = false;
}

function subscribe(cb: () => void) {
  listeners.add(cb);
  window.addEventListener("popstate", cb);
  return () => {
    listeners.delete(cb);
    window.removeEventListener("popstate", cb);
  };
}

const onPop = () => {
  hasNavigated = true;
};

/** Current pathname. Re-renders on pushState navigation and on Back/Forward. */
export function usePathname(): string {
  return useSyncExternalStore(
    (cb) => {
      window.addEventListener("popstate", onPop);
      const unsub = subscribe(cb);
      return () => {
        window.removeEventListener("popstate", onPop);
        unsub();
      };
    },
    () => window.location.pathname,
  );
}
