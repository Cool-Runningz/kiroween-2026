import { useSyncExternalStore } from "react";
import { useStore } from "../store";
import { matchRoute } from "./routes";

/** Set once the user has navigated, so the first page load does not steal focus. */
let hasNavigated = false;
const listeners = new Set<() => void>();

function notify() {
  listeners.forEach((l) => l());
}

export function navigate(to: string, options: { replace?: boolean } = {}): void {
  if (to === currentPath()) return;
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
