import { ApiError } from "../api/client";
import { getDisk, type PublicDisk } from "../api/disks";
import { useStore } from "../store";

/** True once a write for this disk returned STALE_WRITE and it has not been reloaded. */
export function isDiskStale(diskId: string): boolean {
  return useStore.getState().staleDisk[diskId] === true;
}

/** Marks the disk stale when `error` is a STALE_WRITE. Returns true when it was one. */
export function noteStaleWrite(diskId: string, error: unknown): boolean {
  if (error instanceof ApiError && error.code === "STALE_WRITE") {
    useStore.getState().markStale(diskId);
    return true;
  }
  return false;
}

/**
 * Refetches the disk and its files and, only when both succeed, clears the stale flag.
 * Throws an ApiError (or the original error) when either read fails, leaving the flag set.
 */
export async function reloadDisk(diskId: string): Promise<PublicDisk> {
  const state = useStore.getState();
  const token = state.managementToken;
  if (!token) throw new ApiError(401, "UNAUTHORIZED", "");
  const [disk] = await Promise.all([getDisk(diskId, token), state.loadFiles(diskId)]);
  const after = useStore.getState();
  if (after.filesStatusByDisk[diskId] !== "ready") {
    throw new ApiError(0, after.filesErrorByDisk[diskId] ?? "NETWORK_ERROR", "");
  }
  after.clearStale(diskId);
  return disk;
}
