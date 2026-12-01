import { navigate } from "../router/navigation";
import { routePaths } from "../router/routes";
import { useStore } from "../store";

/**
 * Leaves preview for the creator's Desk of this disk. Navigation is forced (the server already holds
 * every change), the Desk stage is then set to `desk`, and a one-shot flag asks the Desk to focus the
 * Preview button that started the preview. Nothing here touches the Management_Token or a URL secret.
 */
export function backToEditing(diskId: string): void {
  // `navigate` resets a disk's stage to the sleeve on a fresh visit, so set the stage after it.
  navigate(routePaths.disk(diskId), { force: true });
  const ui = useStore.getState();
  ui.setDeskStage(diskId, "desk");
  ui.setFocusPreviewButton(true);
}

export const BACK_BUTTON_CLASS =
  "min-h-10 bg-paper px-4 font-mono text-xs font-medium uppercase tracking-widest text-ink shadow-[3px_3px_0_#e6a92b]";

interface PreviewBannerProps {
  diskId: string;
  /** The never-saved screen carries its own "Back to editing", so the banner leaves its out. */
  showBack?: boolean;
}

/**
 * Sits above every recipient screen in creator preview (Requirement 12.3). "Preview" is text. The
 * status region stays mounted so the unsaved-changes note is announced if it appears later.
 * Reads only the creator store's unsaved flag; it makes no request.
 */
export default function PreviewBanner({ diskId, showBack = true }: PreviewBannerProps) {
  const dirty = useStore((s) => s.dirtyByDisk[diskId] === true);
  return (
    <section
      aria-label="Preview"
      className="relative z-20 flex w-full flex-wrap items-center gap-x-4 gap-y-2 border-b-2 border-mustard bg-ink px-4 py-2 text-paper"
    >
      <p className="font-mono text-xs font-medium uppercase tracking-widest">Preview</p>
      <p role="status" className="min-w-0 flex-1 text-sm">
        {dirty ? "Showing your last saved version. Save to include recent changes." : ""}
      </p>
      {showBack ? (
        <button type="button" onClick={() => backToEditing(diskId)} className={BACK_BUTTON_CLASS}>
          Back to editing
        </button>
      ) : null}
    </section>
  );
}
