/**
 * In-memory fake FileStore for tests. It operates on the same Disk_Item objects as the
 * fake disks repository (via liveDisks()), so counter changes are visible to both.
 *
 * Each operation checks every condition and applies every effect synchronously, which
 * stands in for one DynamoDB TransactWriteItems: all or nothing, no interleaving.
 * Conditions and the failure classification order mirror createDynamoFileStore:
 * not-found (missing, not owned, deleting) -> stale -> item-limit -> disk-full.
 * DynamoDB conditions cannot do arithmetic, so capacity is checked as
 * totalWorkingSize <= capacity - size, exactly as the real store writes it.
 *
 * Only what the real store implements is implemented here; other methods throw.
 */

import { randomUUID } from "node:crypto";
import { CAPACITY_LIMIT_BYTES, ITEM_LIMIT, LEASE_MS, LEASE_SAFETY_MS } from "../lib/fileConstants";
import type { DiskRecord } from "../lib/disksRepository";
import type { FileRecord, FileStore, FileType, ItemAddOutcome } from "../lib/fileStore";
import { isInPublishedView } from "../lib/publishedView";
import type { FakeDisksRepository } from "./fakeDisksRepository";

export interface FakeFileStore extends FileStore {
  /** Set the fake clock (epoch ms). Used by later lease logic; not read by item adding. */
  setNow(epochMs: number): void;
  now(): number;
  /** Inspect every stored File_Item (cloned), including removed and pending ones. */
  getAllFiles(diskId?: string): FileRecord[];
  getStoredFile(diskId: string, fileId: string): FileRecord | undefined;
  /** Remove all stored File_Items. Disk state is reset through the fake disks repository. */
  reset(): void;
}

const clone = <T>(value: T): T => structuredClone(value);

type NewItemInput = {
  fileId: string;
  type: FileType;
  fileName?: string;
  mimeType?: string;
  sizeBytes?: number;
  text?: string;
  url?: string;
  label?: string;
};

export interface FakeFileStoreOptions {
  /**
   * Optional yield point for concurrency tests. When given, it is awaited before each store
   * method runs its atomic step, and once inside cancelPendingUpload between its read and its
   * release (the real store does those as separate DynamoDB calls). Promise.all callers then
   * interleave in whatever order the hook produces. Omitted = fully synchronous as before.
   */
  yieldPoint?: () => Promise<void>;
  /** File_Items per page in listPublishedFiles (like a DynamoDB Query page). Default: one page. */
  pageSize?: number;
  /**
   * Awaited after each listPublishedFiles page has been read (pageNumber starts at 1, the last page included)
   * and before the next page is read. A test can run a Save or edits here. Each page reads current state.
   */
  onPage?: (pageNumber: number) => Promise<void>;
}

export function createFakeFileStore(
  disksRepo: FakeDisksRepository,
  options: FakeFileStoreOptions = {}
): FakeFileStore {
  const yieldPoint = options.yieldPoint;
  const files = new Map<string, FileRecord>(); // keyed by `${PK}|${SK}`
  let clock = Date.now();

  const fileKey = (diskId: string, fileId: string) => `DISK#${diskId}|FILE#${fileId}`;
  const diskOf = (diskId: string): DiskRecord | undefined =>
    disksRepo.liveDisks().get(`DISK#${diskId}`);
  const isLiveOwner = (disk: DiskRecord | undefined, tokenHash: string): disk is DiskRecord =>
    !!disk && disk.GSI1PK === `MGMT#${tokenHash}` && disk.deleting !== true;

  /** Lease_Live: confirmLeaseUntil + LEASE_SAFETY_MS > now. */
  const isLeaseLive = (file: FileRecord): boolean =>
    file.confirmLeaseUntil !== undefined && file.confirmLeaseUntil + LEASE_SAFETY_MS > clock;

  /**
   * Release_Procedure step 1 as one atomic step: every condition first, then every effect.
   * Counters must be high enough to decrement (never below 0), as in the real store.
   */
  function release(
    diskId: string,
    tokenHash: string,
    file: FileRecord,
    requireLeaseId: string | undefined
  ): boolean {
    const disk = diskOf(diskId);
    const sizeBytes = file.sizeBytes ?? 0;
    const leaseOk =
      file.confirmLeaseUntil === undefined ||
      !isLeaseLive(file) ||
      (requireLeaseId !== undefined && file.confirmLeaseId === requireLeaseId);
    if (
      !isLiveOwner(disk, tokenHash) ||
      // The caller's copy may be stale if another operation already deleted the item
      // (the real Delete condition would fail on a missing item).
      files.get(fileKey(diskId, file.fileId)) !== file ||
      file.uploadStatus !== "pending" ||
      !leaseOk ||
      disk.pendingUploadCount < 1 ||
      (disk.activeItemCount ?? 0) < 1 ||
      disk.totalWorkingSize < sizeBytes
    ) {
      return false;
    }
    files.delete(fileKey(diskId, file.fileId));
    disk.pendingUploadCount -= 1;
    disk.activeItemCount = (disk.activeItemCount ?? 0) - 1;
    disk.totalWorkingSize -= sizeBytes;
    return true;
  }

  function addItem(
    diskId: string,
    tokenHash: string,
    input: NewItemInput,
    expectedGeneration: number
  ): ItemAddOutcome {
    const isPhoto = input.type === "photo";
    const sizeBytes = input.sizeBytes ?? 0;
    const disk = diskOf(diskId);

    const file: FileRecord = {
      PK: `DISK#${diskId}`,
      SK: `FILE#${input.fileId}`,
      fileId: input.fileId,
      diskId,
      type: input.type,
      addedInGeneration: expectedGeneration + 1,
      ...(isPhoto
        ? {
            uploadStatus: "pending" as const,
            s3Key: `uploads/pending/${diskId}/${input.fileId}`,
            sizeBytes,
            mimeType: input.mimeType,
            fileName: input.fileName,
          }
        : {}),
      ...(input.type === "note" ? { text: input.text } : {}),
      ...(input.type === "link" ? { url: input.url, label: input.label } : {}),
    };

    // Disk_Item condition, as in the real TransactWriteItems Update.
    const maxBefore = CAPACITY_LIMIT_BYTES - sizeBytes;
    const diskConditionOk =
      isLiveOwner(disk, tokenHash) &&
      disk.publishedGeneration === expectedGeneration &&
      (disk.activeItemCount === undefined || disk.activeItemCount < ITEM_LIMIT) &&
      (!isPhoto || disk.totalWorkingSize <= maxBefore);
    // File_Item condition: attribute_not_exists(PK).
    const putConditionOk = !files.has(fileKey(diskId, input.fileId));

    if (diskConditionOk && putConditionOk) {
      disk.activeItemCount = (disk.activeItemCount ?? 0) + 1;
      if (isPhoto) {
        disk.totalWorkingSize += sizeBytes;
        disk.pendingUploadCount += 1;
      }
      files.set(fileKey(diskId, input.fileId), clone(file));
      return { outcome: "created", file: clone(file) };
    }

    // Classification, in the same order as the real store's follow-up read.
    if (!isLiveOwner(disk, tokenHash)) return { outcome: "not-found" };
    if (disk.publishedGeneration !== expectedGeneration) return { outcome: "stale" };
    if ((disk.activeItemCount ?? 0) >= ITEM_LIMIT) return { outcome: "item-limit" };
    if (isPhoto && disk.totalWorkingSize + sizeBytes > CAPACITY_LIMIT_BYTES) {
      return { outcome: "disk-full" };
    }
    return { outcome: "stale" };
  }

  const store: FakeFileStore = {
    /** No ownership check and no writes. Pages are read in SK order, each from the state at that moment, all filtered with `generation`. */
    async listPublishedFiles(diskId, generation) {
      const size = options.pageSize ?? Infinity;
      const out: FileRecord[] = [];
      let lastSk: string | undefined;
      for (let pageNumber = 1; ; pageNumber += 1) {
        const remaining = [...files.values()]
          .filter((f) => f.diskId === diskId && (lastSk === undefined || f.SK > lastSk))
          .sort((a, b) => (a.SK < b.SK ? -1 : a.SK > b.SK ? 1 : 0));
        const page = remaining.slice(0, size);
        for (const f of page) if (isInPublishedView(f, generation)) out.push(clone(f));
        if (page.length > 0) lastSk = page[page.length - 1].SK;
        const more = remaining.length > page.length;
        if (options.onPage) await options.onPage(pageNumber);
        if (!more) break;
      }
      return out;
    },

    async getPublishedFile(diskId, fileId, generation) {
      const f = files.get(fileKey(diskId, fileId));
      return f && isInPublishedView(f, generation) ? clone(f) : null;
    },

    async reservePhotoUpload(diskId, tokenHash, input, expectedGeneration) {
      return addItem(diskId, tokenHash, { ...input, type: "photo" }, expectedGeneration);
    },

    async createNoteOrLink(diskId, tokenHash, input, expectedGeneration) {
      return addItem(diskId, tokenHash, input, expectedGeneration);
    },

    async listWorkingFiles(diskId, tokenHash) {
      if (!isLiveOwner(diskOf(diskId), tokenHash)) return null;
      const active = [...files.values()].filter(
        (f) => f.diskId === diskId && f.removedInGeneration === undefined
      );
      return {
        files: clone(active.filter((f) => f.uploadStatus !== "pending")),
        pendingUploads: clone(active.filter((f) => f.uploadStatus === "pending")),
      };
    },

    async getFile(diskId, tokenHash, fileId) {
      if (!isLiveOwner(diskOf(diskId), tokenHash)) return null;
      const file = files.get(fileKey(diskId, fileId));
      return file ? clone(file) : null;
    },

    async editNoteOrLink(diskId, tokenHash, oldFileId, input, expectedGeneration) {
      const disk = diskOf(diskId);
      const old = files.get(fileKey(diskId, oldFileId));
      const newFile: FileRecord = {
        PK: `DISK#${diskId}`,
        SK: `FILE#${input.newFileId}`,
        fileId: input.newFileId,
        diskId,
        type: input.type,
        addedInGeneration: expectedGeneration + 1,
        ...(input.type === "note" ? { text: input.text } : { url: input.url, label: input.label }),
      };
      const oldOk = !!old && old.removedInGeneration === undefined && old.type === input.type;
      const diskOk = isLiveOwner(disk, tokenHash) && disk.publishedGeneration === expectedGeneration;
      const putOk = !files.has(fileKey(diskId, input.newFileId));
      if (oldOk && diskOk && putOk) {
        old.removedInGeneration = expectedGeneration + 1;
        files.set(fileKey(diskId, input.newFileId), clone(newFile));
        return { outcome: "created", file: clone(newFile) };
      }
      if (!isLiveOwner(disk, tokenHash)) return { outcome: "not-found" };
      if (disk.publishedGeneration !== expectedGeneration) return { outcome: "stale" };
      if (!oldOk) return { outcome: "not-found" };
      return { outcome: "stale" };
    },

    async removeFile(diskId, tokenHash, fileId, expectedGeneration) {
      const disk = diskOf(diskId);
      if (!isLiveOwner(disk, tokenHash)) return { outcome: "not-found" };
      if (disk.publishedGeneration !== expectedGeneration) return { outcome: "stale" };
      const file = files.get(fileKey(diskId, fileId));
      if (!file || file.removedInGeneration !== undefined || file.uploadStatus === "pending") {
        return { outcome: "not-found" };
      }
      const sizeBytes = file.type === "photo" ? (file.sizeBytes ?? 0) : 0;
      // Counters must be high enough to decrement, as in the real store's condition.
      if ((disk.activeItemCount ?? 0) < 1 || disk.totalWorkingSize < sizeBytes) {
        throw new Error("FileStore operation failed");
      }
      file.removedInGeneration = expectedGeneration + 1;
      disk.activeItemCount = (disk.activeItemCount ?? 0) - 1;
      disk.totalWorkingSize -= sizeBytes;
      return { outcome: "removed" };
    },

    async claimConfirmation(diskId, tokenHash, fileId) {
      const disk = diskOf(diskId);
      if (!isLiveOwner(disk, tokenHash)) return { outcome: "not-found" };
      const file = files.get(fileKey(diskId, fileId));
      if (!file || file.type !== "photo" || file.removedInGeneration !== undefined) {
        return { outcome: "not-found" };
      }
      if (file.uploadStatus === "committed") {
        return { outcome: "already-committed", file: clone(file) };
      }
      // Claim condition uses plain expiry: absent, or confirmLeaseUntil < now.
      if (file.confirmLeaseUntil !== undefined && file.confirmLeaseUntil >= clock) {
        return { outcome: "lease-live" };
      }
      const leaseId = randomUUID();
      file.confirmLeaseId = leaseId;
      file.confirmLeaseUntil = clock + LEASE_MS;
      return { outcome: "claimed", file: clone(file), leaseId };
    },

    /** Allowed on a deleting disk; the disk only has to exist. */
    async finalizeConfirmation(diskId, fileId, leaseId, committedKey) {
      const disk = diskOf(diskId);
      const file = files.get(fileKey(diskId, fileId));
      if (
        disk &&
        file &&
        file.uploadStatus === "pending" &&
        file.confirmLeaseId === leaseId &&
        file.confirmLeaseUntil !== undefined &&
        file.confirmLeaseUntil > clock &&
        disk.pendingUploadCount >= 1
      ) {
        file.uploadStatus = "committed";
        file.s3Key = committedKey;
        delete file.confirmLeaseId;
        delete file.confirmLeaseUntil;
        disk.pendingUploadCount -= 1;
        return { outcome: "finalized" };
      }
      if (file?.uploadStatus === "committed") return { outcome: "already-done" };
      return { outcome: "failed" };
    },

    async releaseLeaseBestEffort(diskId, fileId, leaseId) {
      const file = files.get(fileKey(diskId, fileId));
      if (file && file.uploadStatus === "pending" && file.confirmLeaseId === leaseId) {
        delete file.confirmLeaseId;
        delete file.confirmLeaseUntil;
      }
    },

    async releaseReservation(diskId, tokenHash, fileId, options) {
      const file = files.get(fileKey(diskId, fileId));
      if (!file || file.type !== "photo" || file.uploadStatus !== "pending") {
        return { outcome: "failed" };
      }
      return release(diskId, tokenHash, file, options.requireLeaseId)
        ? { outcome: "released", file: clone(file) }
        : { outcome: "failed" };
    },

    async cancelPendingUpload(diskId, tokenHash, fileId) {
      if (!isLiveOwner(diskOf(diskId), tokenHash)) return { outcome: "already-gone" };
      const file = files.get(fileKey(diskId, fileId));
      if (!file || file.type !== "photo" || file.removedInGeneration !== undefined) {
        return { outcome: "already-gone" };
      }
      if (file.uploadStatus === "committed") return { outcome: "already-committed" };
      if (isLeaseLive(file)) return { outcome: "lease-live" };
      if (yieldPoint) await yieldPoint(); // gap between the read and the release transaction
      if (release(diskId, tokenHash, file, undefined)) return { outcome: "cancelled" };
      // Condition failed after the read: classify from fresh state, as the real store does.
      const again = files.get(fileKey(diskId, fileId));
      if (!again) return { outcome: "already-gone" };
      if (again.uploadStatus === "committed") return { outcome: "already-committed" };
      if (isLeaseLive(again)) return { outcome: "lease-live" };
      return { outcome: "already-gone" };
    },

    /** Existence and ownership only, so a repeat on a deleting disk succeeds. */
    async startDiskDeletion(diskId, tokenHash) {
      const disk = diskOf(diskId);
      if (!disk || disk.GSI1PK !== `MGMT#${tokenHash}`) return false;
      disk.deleting = true;
      return true;
    },

    async listAllFileItemsForDelete(diskId) {
      return clone([...files.values()].filter((f) => f.diskId === diskId));
    },

    /** Deleting an item that is already gone is a no-op, as with BatchWriteItem. */
    async deleteFileItems(diskId, fileIds) {
      for (const fileId of fileIds) files.delete(fileKey(diskId, fileId));
    },

    /** Removes the Disk_Item only; the Identity_Item is untouched. Idempotent. */
    async finishDiskDeletion(diskId, tokenHash) {
      const disk = diskOf(diskId);
      if (!disk) return;
      if (disk.GSI1PK !== `MGMT#${tokenHash}`) throw new Error("FileStore operation failed");
      disksRepo.liveDisks().delete(`DISK#${diskId}`);
    },

    setNow(epochMs) {
      clock = epochMs;
    },
    now() {
      return clock;
    },
    getAllFiles(diskId) {
      const all = [...files.values()].filter((f) => diskId === undefined || f.diskId === diskId);
      return clone(all);
    },
    getStoredFile(diskId, fileId) {
      const file = files.get(fileKey(diskId, fileId));
      return file ? clone(file) : undefined;
    },
    reset() {
      files.clear();
      clock = Date.now();
    },
  };

  if (!yieldPoint) return store;

  // Yield before the atomic step of every async FileStore method, so concurrent callers interleave.
  const inspectors = new Set(["setNow", "now", "getAllFiles", "getStoredFile", "reset"]);
  const wrapped = { ...store } as unknown as Record<string, (...args: unknown[]) => unknown>;
  for (const [name, fn] of Object.entries(store) as [string, (...args: unknown[]) => unknown][]) {
    if (inspectors.has(name)) continue;
    wrapped[name] = async (...args: unknown[]) => {
      await yieldPoint();
      return fn(...args);
    };
  }
  return wrapped as unknown as FakeFileStore;
}
