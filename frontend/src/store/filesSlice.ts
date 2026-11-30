import type { StateCreator } from "zustand";
import { ApiError } from "../api/client";
import { listFiles, type PublicFile, type PublicPendingUpload } from "../api/files";
import { orderDeskItems } from "../lib/deskLayout";
import { NETWORK_ERROR } from "../lib/errorMessages";
import { handleUnauthorized } from "../router/unauthorized";

export type UploadStatus = "uploading" | "confirming" | "failed";

/**
 * Local transfer state for one photo row. Signed upload URLs are deliberately not part of
 * this shape: they stay in the closure of the code doing the transfer, in memory only.
 * The pure transition logic lives in `lib/uploadMachine.ts` (task 13.1).
 */
export interface UploadRowState {
  fileId: string;
  diskId: string;
  fileName: string;
  sizeBytes: number;
  status: UploadStatus;
  /** Fraction in [0, 1]. */
  progress: number;
  attempts: number;
  /** Backend error code (or NETWORK_ERROR) for `messageFor`. Never a URL or response body. */
  errorCode: string | null;
}

export type FilesStatus = "idle" | "loading" | "ready" | "error";

export interface FilesSlice {
  filesByDisk: Record<string, PublicFile[]>;
  pendingUploadsByDisk: Record<string, PublicPendingUpload[]>;
  /** fileId -> local transfer state. */
  uploads: Record<string, UploadRowState>;
  filesStatusByDisk: Record<string, FilesStatus>;
  filesErrorByDisk: Record<string, string | null>;
  /** Stores files in desk order (type, then addedInGeneration, then fileId). */
  setFiles(diskId: string, files: PublicFile[], pending: PublicPendingUpload[]): void;
  /** Fetches the working file list with the current token and stores it. */
  loadFiles(diskId: string): Promise<void>;
  /** Drops a file from local state (used for optimistic removal). */
  removeLocalFile(diskId: string, fileId: string): void;
  /** Creates the row if `patch` is complete enough to be one, otherwise merges into an existing row. */
  patchUpload(fileId: string, patch: Partial<UploadRowState>): void;
  clearUpload(fileId: string): void;
  clearFiles(diskId: string): void;
}

// Only the newest request per disk may write its result.
const latestLoad: Record<string, number> = {};

export const createFilesSlice: StateCreator<
  { managementToken: string | null } & FilesSlice,
  [],
  [],
  FilesSlice
> = (set, get) => ({
  filesByDisk: {},
  pendingUploadsByDisk: {},
  uploads: {},
  filesStatusByDisk: {},
  filesErrorByDisk: {},
  setFiles(diskId, files, pending) {
    set((s) => ({
      filesByDisk: { ...s.filesByDisk, [diskId]: orderDeskItems(files) },
      pendingUploadsByDisk: { ...s.pendingUploadsByDisk, [diskId]: pending },
      filesStatusByDisk: { ...s.filesStatusByDisk, [diskId]: "ready" },
      filesErrorByDisk: { ...s.filesErrorByDisk, [diskId]: null },
    }));
  },
  async loadFiles(diskId) {
    const token = get().managementToken;
    if (!token) return;
    const mine = (latestLoad[diskId] = (latestLoad[diskId] ?? 0) + 1);
    set((s) => ({
      filesStatusByDisk: { ...s.filesStatusByDisk, [diskId]: "loading" },
      filesErrorByDisk: { ...s.filesErrorByDisk, [diskId]: null },
    }));
    try {
      const { files, pendingUploads } = await listFiles(diskId, token);
      if (mine === latestLoad[diskId]) get().setFiles(diskId, files, pendingUploads);
    } catch (error) {
      if (mine !== latestLoad[diskId]) return;
      handleUnauthorized(error);
      set((s) => ({
        filesStatusByDisk: { ...s.filesStatusByDisk, [diskId]: "error" },
        filesErrorByDisk: {
          ...s.filesErrorByDisk,
          [diskId]: error instanceof ApiError ? error.code : NETWORK_ERROR,
        },
      }));
    }
  },
  removeLocalFile(diskId, fileId) {
    set((s) => ({
      filesByDisk: {
        ...s.filesByDisk,
        [diskId]: (s.filesByDisk[diskId] ?? []).filter((f) => f.fileId !== fileId),
      },
    }));
  },
  patchUpload(fileId, patch) {
    set((s) => {
      const existing = s.uploads[fileId];
      if (!existing && !patch.diskId) return s; // nothing to merge into
      const base: UploadRowState = existing ?? {
        fileId,
        diskId: patch.diskId as string,
        fileName: "",
        sizeBytes: 0,
        status: "uploading",
        progress: 0,
        attempts: 0,
        errorCode: null,
      };
      return { uploads: { ...s.uploads, [fileId]: { ...base, ...patch, fileId } } };
    });
  },
  clearUpload(fileId) {
    set((s) => {
      if (!(fileId in s.uploads)) return s;
      const { [fileId]: _gone, ...rest } = s.uploads;
      return { uploads: rest };
    });
  },
  clearFiles(diskId) {
    latestLoad[diskId] = (latestLoad[diskId] ?? 0) + 1;
    set((s) => {
      const { [diskId]: _f, ...files } = s.filesByDisk;
      const { [diskId]: _p, ...pending } = s.pendingUploadsByDisk;
      const { [diskId]: _s, ...status } = s.filesStatusByDisk;
      const { [diskId]: _e, ...errors } = s.filesErrorByDisk;
      return {
        filesByDisk: files,
        pendingUploadsByDisk: pending,
        filesStatusByDisk: status,
        filesErrorByDisk: errors,
        uploads: Object.fromEntries(Object.entries(s.uploads).filter(([, u]) => u.diskId !== diskId)),
      };
    });
  },
});
