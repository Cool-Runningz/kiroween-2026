import { useEffect, useId, useRef, useState } from "react";
import { ApiError } from "../api/client";
import { deleteDisk, type PublicDisk } from "../api/disks";
import { messageFor, NETWORK_ERROR } from "../lib/errorMessages";
import { MAX_CONFIRM_ATTEMPTS, retryDelayMs } from "../lib/uploadMachine";
import { handleUnauthorized } from "../router/unauthorized";
import { useStore } from "../store";
import Btn from "./Btn";
import ModalShell from "./ModalShell";

/** Delete calls made automatically while the Backend answers OPERATION_IN_PROGRESS. */
export const MAX_DELETE_ATTEMPTS = MAX_CONFIRM_ATTEMPTS;

export interface DeleteDialogProps {
  disk: PublicDisk;
  onClose: () => void;
  /** Called once the disk is gone (success or a 404 after starting). The dialog does not close itself. */
  onDeleted: (diskId: string) => void;
}

type Phase =
  | { kind: "confirm" }
  | { kind: "deleting"; waiting: boolean } // waiting = a delete is in progress, retry scheduled
  | { kind: "failed"; message: string };

/**
 * Destructive confirmation (Magic Patterns My Disks frame): "Throw away X?", "Keep it" has default focus.
 * Share links and downloads are Phase 5, so the text only says the items are deleted for good.
 */
export default function DeleteDialog({ disk, onClose, onDeleted }: DeleteDialogProps) {
  const headingId = useId();
  const token = useStore((s) => s.managementToken);
  const keepRef = useRef<HTMLButtonElement | null>(null);
  const statusRef = useRef<HTMLParagraphElement | null>(null);
  const [phase, setPhase] = useState<Phase>({ kind: "confirm" });
  const aliveRef = useRef(true);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const startedRef = useRef(false);

  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  const busy = phase.kind === "deleting";

  // The pressed button is about to be disabled; keep focus inside the dialog.
  useEffect(() => {
    if (busy) statusRef.current?.focus();
  }, [busy]);

  const run = async (attempt: number): Promise<void> => {
    if (!token) {
      handleUnauthorized(new ApiError(401, "UNAUTHORIZED", ""));
      onClose();
      return;
    }
    try {
      await deleteDisk(disk.diskId, token);
      if (aliveRef.current) onDeleted(disk.diskId);
    } catch (error) {
      if (!aliveRef.current) return;
      if (handleUnauthorized(error)) {
        onClose(); // the global alert explains; closing keeps it reachable
        return;
      }
      if (error instanceof ApiError && error.status === 404) {
        onDeleted(disk.diskId); // after a started delete the disk is gone; a first-try 404 means it is gone already
        return;
      }
      if (error instanceof ApiError && error.code === "OPERATION_IN_PROGRESS") {
        startedRef.current = true;
        if (attempt >= MAX_DELETE_ATTEMPTS) {
          setPhase({ kind: "failed", message: "It is still being deleted. Give it a moment, then try again." });
          return;
        }
        setPhase({ kind: "deleting", waiting: true });
        timerRef.current = setTimeout(() => void run(attempt + 1), retryDelayMs(error.retryAfterSeconds));
        return;
      }
      setPhase({
        kind: "failed",
        message: messageFor(error instanceof ApiError ? error.code : NETWORK_ERROR),
      });
    }
  };

  const confirm = () => {
    if (busy) return;
    setPhase({ kind: "deleting", waiting: false });
    void run(1);
  };

  const count = disk.activeItemCount;
  const items = count === undefined ? "Everything on it" : `Its ${count} ${count === 1 ? "item" : "items"}`;

  const status = phase.kind === "deleting" ? (phase.waiting ? "Still deleting" : "Deleting") : "";

  return (
    <ModalShell
      role="alertdialog"
      labelledBy={headingId}
      onClose={busy ? () => {} : onClose}
      initialFocusRef={keepRef}
      widthClass="w-[min(92vw,480px)]"
      rotate={-1}
    >
      <h2 id={headingId} className="font-display text-4xl font-extrabold leading-none">
        Throw away {disk.name}?
      </h2>
      <p className="mt-3 text-lg leading-snug">{items} {count === undefined ? "is" : count === 1 ? "is" : "are"} deleted for good.</p>
      <p
        ref={statusRef}
        role="status"
        aria-live="polite"
        tabIndex={-1}
        className="mt-3 min-h-4 font-mono text-xs uppercase tracking-widest outline-none"
      >
        {status}
      </p>
      {phase.kind === "failed" ? (
        <p role="alert" className="mt-3 border-l-4 border-tomato bg-tomato/10 px-3 py-2 text-sm">
          {phase.message}
        </p>
      ) : null}
      <div className="mt-7 flex justify-end gap-3">
        <button
          ref={keepRef}
          type="button"
          onClick={onClose}
          disabled={busy}
          className="inline-block border-2 border-current bg-transparent px-6 py-3 font-mono text-xs font-medium uppercase tracking-widest motion-safe:transition hover:bg-ink hover:text-paper disabled:cursor-not-allowed disabled:opacity-50"
        >
          Keep it
        </button>
        <Btn variant="danger" onClick={confirm} disabled={busy}>
          {phase.kind === "failed" && startedRef.current ? "Try again" : "Delete forever"}
        </Btn>
      </div>
    </ModalShell>
  );
}
