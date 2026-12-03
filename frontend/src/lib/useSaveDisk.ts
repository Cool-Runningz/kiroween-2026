import { useCallback, useRef, useState } from "react";
import { ApiError } from "../api/client";
import { saveDisk, type PublicDisk } from "../api/disks";
import { handleUnauthorized } from "../router/unauthorized";
import { useStore } from "../store";
import { messageFor, NETWORK_ERROR } from "./errorMessages";
import { playSaveSuccess } from "./soundEngine";
import { noteStaleWrite } from "./staleGuard";
import { pendingCount } from "./uploadMachine";

interface Options {
  diskId: string;
  disk: PublicDisk | null;
  setDisk: (disk: PublicDisk) => void;
  /** Called after a successful Save. */
  onSaved?: () => void;
  /** Called after a Save fails with UPLOADS_IN_FLIGHT, so the caller can refetch. */
  onUploadsInFlight?: () => void;
}

/**
 * The explicit Save shared by the Desk and the Disk Editor (Req 12): one `saveDisk` request with the
 * generation last seen. Resolves true on success. Focus goes back to Save when the request ends.
 */
export function useSaveDisk({ diskId, disk, setDisk, onSaved, onUploadsInFlight }: Options) {
  const saveBtnRef = useRef<HTMLButtonElement>(null);
  const savingRef = useRef(false);
  const [saving, setSaving] = useState(false);
  const [justSaved, setJustSaved] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const save = useCallback(async (): Promise<boolean> => {
    if (savingRef.current || !disk) return false;
    const t = useStore.getState().managementToken;
    if (!t) {
      handleUnauthorized(new ApiError(401, "UNAUTHORIZED", ""));
      return false;
    }
    if (useStore.getState().staleDisk[diskId] || pendingCount(useStore.getState().uploads, diskId) > 0) return false;
    savingRef.current = true;
    setSaving(true);
    setSaveError(null);
    try {
      const saved = await saveDisk(diskId, disk.publishedGeneration, t);
      setDisk(saved);
      useStore.getState().markSaved(diskId);
      setJustSaved(true);
      playSaveSuccess(); // the visible "Saved" status already carries the same news
      onSaved?.();
      return true;
    } catch (error) {
      if (handleUnauthorized(error)) return false;
      if (noteStaleWrite(diskId, error)) return false; // the banner carries the message and "Reload floppy"
      const code = error instanceof ApiError ? error.code : NETWORK_ERROR;
      setSaveError(messageFor(code));
      if (code === "UPLOADS_IN_FLIGHT") onUploadsInFlight?.();
      return false;
    } finally {
      savingRef.current = false;
      setSaving(false);
      // A disabled button drops focus; keep it on Save.
      requestAnimationFrame(() => {
        const a = document.activeElement;
        if (!a || a === document.body) saveBtnRef.current?.focus();
      });
    }
  }, [disk, diskId, setDisk, onSaved, onUploadsInFlight]);

  return { save, saving, justSaved, saveError, saveBtnRef };
}
