import type { StateCreator } from "zustand";
import { listDisks, type PublicDisk } from "../api/disks";
import { ApiError } from "../api/client";
import { NETWORK_ERROR } from "../lib/errorMessages";
import { handleUnauthorized } from "../router/unauthorized";

export type DisksStatus = "idle" | "loading" | "ready" | "error";

export interface DisksSlice {
  disks: PublicDisk[];
  disksStatus: DisksStatus;
  /** Backend error code (or NETWORK_ERROR) of the last failed load, for `messageFor`. */
  disksError: string | null;
  /** Calls `listDisks` with the current token. A 401 raises the global alert (handleUnauthorized). */
  loadDisks(): Promise<void>;
  clearDisks(): void;
  /** Swaps in an updated disk (e.g. after a rename) without reloading the list. */
  replaceDisk(disk: PublicDisk): void;
  /** Drops a deleted disk from the list. */
  removeDisk(diskId: string): void;
  /** Updates the sharing flag of one disk in place (card status without a reload). */
  patchDisk(diskId: string, patch: { sharingEnabled: boolean }): void;
}

// Only the newest request may write its result.
let latestLoad = 0;

/** The slice reads the token from the store it is composed into. */
export const createDisksSlice: StateCreator<
  { managementToken: string | null } & DisksSlice,
  [],
  [],
  DisksSlice
> = (set, get) => ({
  disks: [],
  disksStatus: "idle",
  disksError: null,
  async loadDisks() {
    const token = get().managementToken;
    if (!token) {
      set({ disks: [], disksStatus: "idle", disksError: null });
      return;
    }
    const mine = ++latestLoad;
    set({ disksStatus: "loading", disksError: null });
    try {
      const { disks } = await listDisks(token);
      if (mine === latestLoad) set({ disks, disksStatus: "ready" });
    } catch (error) {
      if (mine !== latestLoad) return;
      handleUnauthorized(error);
      set({
        disksStatus: "error",
        disksError: error instanceof ApiError ? error.code : NETWORK_ERROR,
      });
    }
  },
  clearDisks() {
    latestLoad++;
    set({ disks: [], disksStatus: "idle", disksError: null });
  },
  replaceDisk(disk) {
    set((s) => ({ disks: s.disks.map((d) => (d.diskId === disk.diskId ? { ...d, ...disk } : d)) }));
  },
  removeDisk(diskId) {
    set((s) => ({ disks: s.disks.filter((d) => d.diskId !== diskId) }));
  },
  patchDisk(diskId, patch) {
    set((s) => ({
      disks: s.disks.map((d) => (d.diskId === diskId ? { ...d, ...patch } : d)),
    }));
  },
});
