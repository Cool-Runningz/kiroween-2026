import { formatPublishedAt } from "../lib/diskList";
import type { ReactNode, Ref } from "react";
import Link from "../router/Link";
import { routePaths } from "../router/routes";
import { MuteButton } from "./MuteToggle";
import { WordmarkOnPaper } from "./Wordmark";

export type DeskSaveState = "clean" | "unknown" | "unsaved" | "saving" | "saved";

export interface DeskBarProps {
  /** Full disk name. Shown truncated by CSS; the whole text stays in the DOM. */
  diskName: string;
  saveState: DeskSaveState;
  /** When the disk was last saved (ISO). Shown as "Published <date>" when nothing has changed since. */
  savedAt?: string;
  /** True while photo uploads are pending or confirming. Save is disabled and says why. */
  uploadsPending?: boolean;
  muted: boolean;
  onToggleMute: () => void;
  onSave: () => void;
  /** True after STALE_WRITE: Save is blocked until the disk is reloaded. */
  saveBlocked?: boolean;
  /** Plain-text save failure, shown in a role="alert" next to Save. */
  saveError?: string | null;
  /** Lets the Desk put focus back on Save after a request. */
  saveButtonRef?: Ref<HTMLButtonElement>;
  /** Slot for the Add controls (rendered before the status). */
  addSlot?: ReactNode;
  className?: string;
}

const UPLOADS_NOTE_ID = "deskbar-save-note";

export const SAVE_STATUS_TEXT: Record<DeskSaveState, string> = {
  clean: "Published",
  unknown: "Not published yet",
  unsaved: "Unpublished changes",
  saving: "Publishing…",
  saved: "Published",
};

/** The one status line for a save state. A clean, reloaded disk says when it was last saved. */
export function saveStatusText(state: DeskSaveState, savedAt?: string): string {
  if (state !== "clean") return SAVE_STATUS_TEXT[state];
  const when = savedAt ? formatPublishedAt(savedAt) : null;
  return when ? `Published ${when}` : SAVE_STATUS_TEXT.clean;
}

/**
 * Thin cream bar for the creator desk (ported from the Creator desk frame header).
 * No clock. The shell already supplies the "Skip to content" link as the first
 * focusable element (Requirement 1.3), so the bar does not add a second one.
 */
export default function DeskBar({
  diskName,
  saveState,
  savedAt,
  uploadsPending = false,
  muted,
  onToggleMute,
  onSave,
  saveBlocked = false,
  saveError = null,
  saveButtonRef,
  addSlot,
  className = "",
}: DeskBarProps) {
  // Nothing to publish when there are no unpublished changes (saveState would be
  // "clean"/"saved"/"unknown" rather than "unsaved").
  const saveDisabled = saveState === "saving" || saveState !== "unsaved" || uploadsPending || saveBlocked;
  return (
    <header
      className={`relative z-30 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 bg-paper/95 px-6 py-2.5 text-ink shadow-md ${className}`.trim()}
    >
      <div className="flex min-w-0 items-center gap-4">
        <WordmarkOnPaper />
        <span aria-hidden="true" className="h-5 w-px bg-ink/40" />
        <Link
          to={routePaths.disks()}
          className="inline-flex min-h-11 items-center bg-ink px-3 font-mono text-xs font-semibold uppercase tracking-widest text-paper motion-safe:transition hover:bg-ink/80"
        >
          <span aria-hidden="true">←&nbsp;</span>My floppies
        </Link>
        <span aria-hidden="true" className="h-5 w-px bg-ink/40" />
        <span title={diskName} className="min-w-0 max-w-[24ch] truncate font-mono text-xs uppercase tracking-widest">
          {diskName}
        </span>
      </div>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
        {addSlot}
        <MuteButton muted={muted} onToggle={onToggleMute} />
        <span role="status" aria-live="polite" aria-atomic="true" className="flex min-w-[9rem] items-center gap-2 font-mono text-xs uppercase tracking-widest">
          {saveState === "unsaved" && <span aria-hidden="true" className="inline-block h-2 w-2 rounded-full bg-[#a8321c]" />}
          {(saveState === "clean" || saveState === "saved") && (
            <span aria-hidden="true" className="inline-block h-2 w-2 rounded-full bg-[#2f6b3a]" />
          )}
          {saveStatusText(saveState, savedAt)}
        </span>
        <button
          type="button"
          ref={saveButtonRef}
          onClick={onSave}
          disabled={saveDisabled}
          aria-describedby={uploadsPending ? UPLOADS_NOTE_ID : undefined}
          className="min-h-10 bg-ink px-6 font-mono text-xs font-medium uppercase tracking-widest text-paper shadow-[4px_4px_0_#d8452a] motion-safe:transition motion-safe:enabled:hover:translate-x-[2px] motion-safe:enabled:hover:translate-y-[2px] enabled:hover:shadow-[2px_2px_0_#d8452a] disabled:cursor-not-allowed disabled:opacity-50"
        >
          Publish
        </button>
        {saveError ? (
          <span role="alert" className="max-w-xs font-mono text-xs leading-5 text-[#a8321c]">
            {saveError}
          </span>
        ) : null}
        <span className="font-mono text-xs tracking-wide">Recipients see the last published version.</span>
        {uploadsPending && (
          <span id={UPLOADS_NOTE_ID} className="font-mono text-xs uppercase tracking-widest">
            Publishing is paused until uploads finish.
          </span>
        )}
      </div>
    </header>
  );
}
