import { useCallback, useRef, useState } from "react";
import { ApiError } from "../api/client";
import { removeFile, type PublicFile } from "../api/files";
import { handleUnauthorized } from "../router/unauthorized";
import { useStore } from "../store";
import { messageFor, NETWORK_ERROR } from "./errorMessages";
import { noteStaleWrite } from "./staleGuard";

interface Options {
  diskId: string;
  /** Items in the order the screen shows them. */
  ordered: readonly PublicFile[];
  announce: (text: string) => void;
  /** Re-read the disk so counts and capacity follow the removal. */
  refreshDisk: () => void;
  /** Called after a removal succeeded, with the removed item's index in `ordered`. */
  onRemoved?: (index: number, fileId: string) => void;
  /** Called when a stale disk blocks the action, so the screen can focus "Reload floppy". */
  onBlockedByStale: () => void;
}

/** Remove a file (Req 10.7, 10.8), shared by the Desk and the Disk Editor's Fill step. */
export function useRemoveItem({ diskId, ordered, announce, refreshDisk, onRemoved, onBlockedByStale }: Options) {
  const loadFiles = useStore((s) => s.loadFiles);
  const removingRef = useRef(new Set<string>());
  const [itemError, setItemError] = useState<string | null>(null);

  const removeItem = useCallback(
    async (fileId: string) => {
      const t = useStore.getState().managementToken;
      const index = ordered.findIndex((f) => f.fileId === fileId);
      const target = ordered[index];
      if (!target || removingRef.current.has(fileId)) return;
      if (!t) {
        handleUnauthorized(new ApiError(401, "UNAUTHORIZED", ""));
        return;
      }
      if (useStore.getState().staleDisk[diskId]) {
        onBlockedByStale();
        return;
      }
      setItemError(null);
      announce(""); // an earlier message is stale once the next action starts
      removingRef.current.add(fileId);
      try {
        await removeFile(diskId, fileId, t);
        onRemoved?.(index, fileId); // before the store update, so focus handling sees it on the next render
        useStore.getState().removeLocalFile(diskId, fileId);
        useStore.getState().markDirty(diskId);
        const noun = target.type === "photo" ? "Photo" : target.type === "note" ? "Letter" : "Link";
        announce(`${noun} removed. Recipients still see the last published version until you publish.`);
        refreshDisk();
      } catch (error) {
        if (handleUnauthorized(error)) return;
        if (noteStaleWrite(diskId, error)) return; // the banner carries the message and the action
        const code = error instanceof ApiError ? error.code : NETWORK_ERROR;
        setItemError(messageFor(code));
        if (code === "NOT_FOUND") void loadFiles(diskId);
      } finally {
        removingRef.current.delete(fileId);
      }
    },
    [diskId, ordered, announce, refreshDisk, onRemoved, onBlockedByStale, loadFiles],
  );

  return { removeItem, itemError, setItemError };
}
