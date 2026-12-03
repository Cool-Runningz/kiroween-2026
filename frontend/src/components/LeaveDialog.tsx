import { useRef } from "react";
import ModalShell from "./ModalShell";

export interface LeaveDialogProps {
  /** The disk has changes that recipients cannot see yet. */
  unsaved: boolean;
  /** File names of photos still uploading. They are lost if the creator leaves. */
  uploadNames: readonly string[];
  /** A save started from this dialog is running. */
  saving: boolean;
  /** Save is blocked until the disk is reloaded (stale write). */
  saveBlocked?: boolean;
  /** "Keep editing" and Esc. */
  onStay: () => void;
  onSaveAndLeave: () => void;
  onLeave: () => void;
}

const HEADING_ID = "leave-dialog-title";
const NOTE_ID = "leave-dialog-save-note";
const button =
  "min-h-11 px-5 py-2 font-mono text-xs font-medium uppercase tracking-widest motion-safe:transition disabled:cursor-not-allowed disabled:opacity-50 aria-disabled:cursor-not-allowed aria-disabled:opacity-50";
const keep = `${button} bg-ink text-paper shadow-[4px_4px_0_#d8452a]`;
const other = `${button} border-2 border-ink bg-transparent text-ink`;
// The quiet third choice: a text link under the two buttons, still a 44px target.
const quiet =
  "mt-2 min-h-11 py-2 font-mono text-xs font-medium uppercase tracking-widest text-ink underline underline-offset-4 aria-disabled:cursor-not-allowed aria-disabled:opacity-50";

/**
 * Asks before leaving the desk with changes recipients cannot see yet (Req 12.7, 12.8). "Keep
 * editing" has the first focus, so Enter never leaves by accident. Two buttons carry the main
 * choices; leaving as a draft is a quiet link. Edits are already stored as a draft, so leaving loses
 * nothing except photos that are still uploading, and then the link says "Leave without publishing".
 */
export default function LeaveDialog({
  unsaved,
  uploadNames,
  saving,
  saveBlocked = false,
  onStay,
  onSaveAndLeave,
  onLeave,
}: LeaveDialogProps) {
  const stayRef = useRef<HTMLButtonElement>(null);
  const uploading = uploadNames.length > 0;
  const saveNote = uploading
    ? "Publish and leave is paused until the uploads finish."
    : saveBlocked
      ? "Publishing is paused until you reload the floppy."
      : "";
  // While saving the buttons stay focusable (aria-disabled) so focus is not dropped.
  const guard = (fn: () => void) => () => {
    if (!saving) fn();
  };

  return (
    <ModalShell
      role="alertdialog"
      labelledBy={HEADING_ID}
      onClose={guard(onStay)}
      initialFocusRef={stayRef}
      widthClass="w-[min(92vw,480px)]"
    >
      <h2 id={HEADING_ID} className="font-display text-2xl font-extrabold">
        Leave this floppy?
      </h2>
      {unsaved || !uploading ? (
        <p className="mt-3 text-base leading-6">
          Your changes stay on your desk, but recipients keep seeing the last published version until you publish.
        </p>
      ) : null}
      {uploading ? (
        <div className="mt-3 text-base leading-6">
          <p>{`Still uploading. ${uploadNames.length === 1 ? "This photo" : "These photos"} will not be added if you leave:`}</p>
          <ul className="mt-2 list-disc pl-6 font-mono text-sm">
            {uploadNames.map((name, i) => (
              <li key={i} className="break-all">
                {name}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {saveNote ? (
        <p id={NOTE_ID} className="mt-3 font-mono text-xs leading-5">
          {saveNote}
        </p>
      ) : null}
      <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
        <button ref={stayRef} type="button" className={keep} aria-disabled={saving || undefined} onClick={guard(onStay)}>
          Keep editing
        </button>
        <button
          type="button"
          className={other}
          disabled={uploading || saveBlocked}
          aria-disabled={saving || undefined}
          aria-describedby={saveNote ? NOTE_ID : undefined}
          onClick={guard(onSaveAndLeave)}
        >
          {saving ? "Publishing…" : "Publish and leave"}
        </button>
      </div>
      <button type="button" className={quiet} aria-disabled={saving || undefined} onClick={guard(onLeave)}>
        {uploading ? "Leave without publishing" : "Leave, keep as draft"}
      </button>
      <p role="status" className="sr-only">
        {saving ? "Publishing" : ""}
      </p>
    </ModalShell>
  );
}
