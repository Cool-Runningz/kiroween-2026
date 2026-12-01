import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError } from "../api/client";
import { getSharing, regenerateLink, setSharing, type SharingState } from "../api/sharing";
import { handleUnauthorized } from "../router/unauthorized";
import { useStore } from "../store";
import { messageFor, NETWORK_ERROR } from "./errorMessages";

/** At most this many automatic re-reads while `linkReady` is false (Requirement 2.19). */
export const MAX_LINK_REREADS = 3;
export const LINK_REREAD_DELAY_MS = 1500;

export type SharingLoad = "loading" | "ready" | "error";

export interface UseSharing {
  /** Last Sharing_State from the Backend, or null before the first read. Holds the token in memory only. */
  state: SharingState | null;
  /** `${origin}/d#s=<token>` while sharing is on and the link can be shown. Memory only, never stored or logged. */
  shareLink: string | null;
  load: SharingLoad;
  /** A toggle or "Make a new link" is running. */
  busy: boolean;
  /** A plain-words message for the last failed read or change, or null. */
  error: string | null;
  /** Backend error code of `error`, for callers that branch on it. */
  errorCode: string | null;
  /** An automatic re-read is scheduled or running (shows "Getting your link ready…"). */
  waitingForLink: boolean;
  /** The bounded re-reads ended and the link is still not ready (offer "Check again"). */
  linkCheckExhausted: boolean;
  /** Turns sharing on or off. Resolves to the new state, or null on failure. */
  toggle(): Promise<SharingState | null>;
  /** "Make a new link". Resolves to the new state, or null on failure. */
  regenerate(): Promise<SharingState | null>;
  /** Reads again now and restarts the bounded re-reads ("Check again"). */
  recheck(): Promise<void>;
}

function linkFor(state: SharingState | null): string | null {
  if (!state || !state.sharingEnabled || state.needsNewLink || !state.sharingToken) return null;
  return `${window.location.origin}/d#s=${state.sharingToken}`;
}

/** True while the Share dialog should keep reading: sharing is on, the link is shown and not yet reachable. */
function wantsReread(state: SharingState | null): boolean {
  return !!state && state.sharingEnabled && !state.needsNewLink && !state.linkReady;
}

/**
 * Loads and changes the sharing state of one disk for the Share dialog (Requirements 2.7, 2.10, 2.11, 2.17, 2.19, 2.20, 13.4).
 * The Share_Link lives only in this hook's React state, so it is dropped on unmount. It is never logged or stored.
 */
export function useSharing(diskId: string): UseSharing {
  const [state, setState] = useState<SharingState | null>(null);
  const [load, setLoad] = useState<SharingLoad>("loading");
  const [busy, setBusy] = useState(false);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [rereads, setRereads] = useState(0);
  const [reading, setReading] = useState(false);

  const aliveRef = useRef(true);
  /** Incremented by every read or change, so an older response never overwrites a newer one. */
  const seqRef = useRef(0);
  const busyRef = useRef(false);

  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
    };
  }, []);

  const token = (): string | null => {
    const t = useStore.getState().managementToken;
    if (!t) handleUnauthorized(new ApiError(401, "UNAUTHORIZED", ""));
    return t;
  };

  /** Returns true when the error was a 401 (the global alert explains). */
  const fail = (error: unknown): string | null => {
    if (handleUnauthorized(error)) return null;
    return error instanceof ApiError ? error.code : NETWORK_ERROR;
  };

  const read = useCallback(
    async (initial: boolean): Promise<void> => {
      const t = token();
      if (!t) return;
      const mine = ++seqRef.current;
      setReading(true);
      try {
        const next = await getSharing(diskId, t);
        if (!aliveRef.current || mine !== seqRef.current) return;
        setState(next);
        setLoad("ready");
        setErrorCode(null);
      } catch (error) {
        if (!aliveRef.current || mine !== seqRef.current) return;
        const code = fail(error);
        if (code === null) return;
        // A failed background re-read keeps the state on screen; a failed first read has nothing to show.
        if (initial || !stateRef.current) setLoad("error");
        setErrorCode(code);
      } finally {
        if (aliveRef.current && mine === seqRef.current) setReading(false);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [diskId],
  );

  const stateRef = useRef<SharingState | null>(null);
  stateRef.current = state;

  // Load when the dialog opens (or the disk changes).
  useEffect(() => {
    setState(null);
    setLoad("loading");
    setErrorCode(null);
    setRereads(0);
    void read(true);
    return () => {
      seqRef.current++; // drop any response still in flight for the old disk
    };
  }, [diskId, read]);

  // Bounded re-reads while the link is not reachable yet. Never runs while needsNewLink is true.
  const polling = wantsReread(state) && rereads < MAX_LINK_REREADS && !busy && !reading;
  useEffect(() => {
    if (!polling) return;
    const timer = setTimeout(() => {
      setRereads((n) => n + 1);
      void read(false);
    }, LINK_REREAD_DELAY_MS);
    return () => clearTimeout(timer);
  }, [polling, rereads, read]);

  const change = useCallback(
    async (run: (t: string) => Promise<SharingState>): Promise<SharingState | null> => {
      if (busyRef.current) return null;
      const t = token();
      if (!t) return null;
      busyRef.current = true;
      setBusy(true);
      setErrorCode(null);
      const mine = ++seqRef.current;
      setReading(false); // a read this change supersedes will not report back
      try {
        const next = await run(t);
        if (!aliveRef.current) return next;
        seqRef.current = mine; // a read that started during the change must not undo it
        setState(next);
        setLoad("ready");
        setRereads(0);
        useStore.getState().patchDisk(diskId, { sharingEnabled: next.sharingEnabled });
        return next;
      } catch (error) {
        if (!aliveRef.current) return null;
        const code = fail(error);
        if (code === null) return null;
        setErrorCode(code);
        if (code === "STALE_WRITE") {
          // Someone changed the link elsewhere: show the real state, keep the message.
          void read(false).then(() => {
            if (aliveRef.current) setErrorCode("STALE_WRITE");
          });
        }
        return null;
      } finally {
        busyRef.current = false;
        if (aliveRef.current) setBusy(false);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [diskId, read],
  );

  const toggle = useCallback(
    () => change((t) => setSharing(diskId, !(stateRef.current?.sharingEnabled ?? false), t)),
    [change, diskId],
  );
  const regenerate = useCallback(() => change((t) => regenerateLink(diskId, t)), [change, diskId]);
  const recheck = useCallback(async () => {
    setRereads(0);
    await read(false);
  }, [read]);

  const wants = wantsReread(state);
  return {
    state,
    shareLink: linkFor(state),
    load,
    busy,
    error: errorCode ? messageFor(errorCode) : null,
    errorCode,
    waitingForLink: wants && (rereads < MAX_LINK_REREADS || reading),
    linkCheckExhausted: wants && rereads >= MAX_LINK_REREADS && !reading,
    toggle,
    regenerate,
    recheck,
  };
}
