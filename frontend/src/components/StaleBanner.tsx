import { forwardRef } from "react";
import { messageFor } from "../lib/errorMessages";

export interface StaleBannerProps {
  /** True while the reload is running. */
  busy?: boolean;
  /** Error code from a failed reload, shown under the main message. */
  reloadError?: string | null;
  onReload: () => void;
  className?: string;
}

/**
 * Persistent notice that the disk changed somewhere else. Writes are blocked in code until
 * the creator reloads the disk. The text comes from `messageFor`; nothing here reads content.
 */
const StaleBanner = forwardRef<HTMLButtonElement, StaleBannerProps>(function StaleBanner(
  { busy = false, reloadError = null, onReload, className = "" },
  ref,
) {
  return (
    <div
      role="alert"
      className={`on-paper flex flex-wrap items-center gap-x-4 gap-y-2 border-l-4 border-tomato bg-paper px-6 py-3 text-sm text-ink ${className}`.trim()}
    >
      <div className="min-w-0 flex-1">
        <p>{messageFor("STALE_WRITE")}</p>
        {reloadError ? <p className="mt-1">{messageFor(reloadError)}</p> : null}
      </div>
      <button
        ref={ref}
        type="button"
        disabled={busy}
        onClick={onReload}
        className="min-h-10 bg-ink px-6 font-mono text-xs font-medium uppercase tracking-widest text-paper shadow-[4px_4px_0_#d8452a] disabled:cursor-not-allowed disabled:opacity-50"
      >
        {busy ? "Reloading…" : "Reload floppy"}
      </button>
    </div>
  );
});

export default StaleBanner;
