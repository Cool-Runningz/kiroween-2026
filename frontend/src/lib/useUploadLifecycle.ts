import { useEffect } from "react";
import { useStore } from "../store";
import { resetUploadController, restorePendingUploads } from "./uploadController";

/**
 * Upload housekeeping shared by the Desk and the Disk Editor's Fill step.
 *
 * Photos that were uploading when the page was last closed come back as rows with Try again and
 * Remove. This runs per file-list load, not per local edit, so a cancelled row is not revived.
 * Leaving stops transfers; their rows are dropped and the next visit refetches, so the server's
 * pending list (the source of truth) brings back whatever is still unfinished.
 */
export function useUploadLifecycle(diskId: string, filesLoaded: boolean, active = true) {
  const pendingUploads = useStore((s) => s.pendingUploadsByDisk[diskId]);
  useEffect(() => {
    if (!active || !filesLoaded) return;
    restorePendingUploads(diskId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [diskId, pendingUploads, filesLoaded, active]);

  useEffect(() => {
    if (!active) return;
    return () => {
      resetUploadController();
      const state = useStore.getState();
      const mine = Object.values(state.uploads).filter((u) => u.diskId === diskId);
      if (mine.length === 0) return;
      mine.forEach((u) => state.clearUpload(u.fileId));
      useStore.setState((s) => ({ filesStatusByDisk: { ...s.filesStatusByDisk, [diskId]: "idle" } }));
    };
  }, [diskId, active]);
}
