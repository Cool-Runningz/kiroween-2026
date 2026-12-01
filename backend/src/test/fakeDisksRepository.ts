/**
 * In-memory fake DisksRepository for tests. Mirrors the conditional semantics of
 * the DynamoDB implementation: ownership by GSI1PK, generation and
 * pendingUploadCount guards on Save, Deleting_Marker guards (draft edit, Save, list, count), draft-to-published copy, and identity-based
 * authentication. Values are cloned on the way in and out, as DynamoDB would.
 */

import type {
  CreateDiskInput,
  DiskDraft,
  DiskRecord,
  DisksRepository,
  SaveDiskResult,
  SharingWriteResult,
} from "../lib/disksRepository";

export interface IdentityRecord {
  PK: string; // OWNER#<tokenHash>
  SK: "METADATA";
  createdAt: string;
}

export interface FakeDisksRepository extends DisksRepository {
  /** Force listDisksByTokenHash to return this list (e.g. [] to stand in for an empty GSI1). null restores normal behaviour. */
  forceList(disks: DiskRecord[] | null): void;
  /** Force countDisksForTokenHash to return this number. null restores normal behaviour. */
  forceCount(count: number | null): void;
  /** Set pendingUploadCount directly on a stored disk. Throws if the disk does not exist. */
  setPendingUploadCount(diskId: string, count: number): void;
  /** Inspect stored state (cloned copies). */
  /** Set or clear the Deleting_Marker on a stored disk. Throws if the disk does not exist. */
  setDeleting(diskId: string, deleting: boolean): void;
  /** Set activeItemCount directly. Throws if the disk does not exist. */
  setActiveItemCount(diskId: string, count: number): void;
  /** Set totalWorkingSize directly. Throws if the disk does not exist. */
  setTotalWorkingSize(diskId: string, size: number): void;
  /** Set totalPublishedSize directly. Throws if the disk does not exist. */
  setTotalPublishedSize(diskId: string, size: number): void;
  getStoredDisk(diskId: string): DiskRecord | undefined;
  /**
   * Freeze the GSI2 view at its current state. While frozen, findDiskIdsByShareKey answers from that
   * snapshot: a key written after the freeze is not found yet, a key replaced or removed after the freeze is still found.
   */
  freezeIndex(): void;
  /** Let GSI2 catch up with the main table again. */
  thawIndex(): void;
  /** Number of write calls (create, draft update, save, delete, sharing writes) attempted since construction or reset. Reads and test helpers do not count. */
  writeCount(): number;
  /**
   * The live (uncloned) disk map keyed by PK. Shared with the fake file store so
   * counter updates land on the same Disk_Items. Tests should not use this directly.
   */
  liveDisks(): Map<string, DiskRecord>;
  getAllDisks(): DiskRecord[];
  getAllIdentities(): IdentityRecord[];
  hasIdentity(tokenHash: string): boolean;
  /** Remove all stored state and forced overrides. */
  reset(): void;
}

const clone = <T>(value: T): T => structuredClone(value);

function buildDiskItem(input: CreateDiskInput): DiskRecord {
  return {
    PK: `DISK#${input.diskId}`,
    SK: "METADATA",
    GSI1PK: `MGMT#${input.tokenHash}`,
    diskId: input.diskId,
    name: input.name,
    creatorLabel: input.creatorLabel,
    colors: [...input.colors],
    labelStyle: input.labelStyle,
    draft: {
      name: input.name,
      creatorLabel: input.creatorLabel,
      colors: [...input.colors],
      labelStyle: input.labelStyle,
    },
    publishedGeneration: 0,
    pendingUploadCount: 0,
    sharingEnabled: false,
    totalWorkingSize: 0,
    totalPublishedSize: 0,
    createdAt: input.createdAt,
  };
}

export function createFakeDisksRepository(): FakeDisksRepository {
  const disks = new Map<string, DiskRecord>(); // keyed by PK
  const identities = new Map<string, IdentityRecord>(); // keyed by PK
  let forcedList: DiskRecord[] | null = null;
  let forcedCount: number | null = null;

  const diskKey = (diskId: string) => `DISK#${diskId}`;
  const ownerKey = (tokenHash: string) => `OWNER#${tokenHash}`;
  const mgmt = (tokenHash: string) => `MGMT#${tokenHash}`;

  const owned = (tokenHash: string) =>
    [...disks.values()].filter((d) => d.GSI1PK === mgmt(tokenHash) && d.deleting !== true);

  const requireDisk = (diskId: string): DiskRecord => {
    const disk = disks.get(diskKey(diskId));
    if (!disk) throw new Error(`No such disk: ${diskId}`);
    return disk;
  };

  // GSI2 is a separate view of the main table. null = in step with the live disks; a map = frozen snapshot (diskId -> GSI2PK).
  let frozenIndex: Map<string, string> | null = null;
  let writes = 0;

  const ownedLive = (disk: DiskRecord | undefined, tokenHash: string): disk is DiskRecord =>
    !!disk && disk.GSI1PK === mgmt(tokenHash) && disk.deleting !== true;

  return {
    async setSharingEnabled(diskId, tokenHash, enabled, firstShareKey): Promise<SharingWriteResult> {
      writes += 1;
      const disk = disks.get(diskKey(diskId));
      // Same conditions as the real UpdateItem: owner, not deleting, and savedAt when enabling.
      if (!ownedLive(disk, tokenHash)) return { outcome: "not-found" };
      if (enabled && disk.savedAt === undefined) return { outcome: "not-saved" };
      if (enabled) {
        disk.sharingEnabled = true;
        // if_not_exists on both attributes, written together.
        if (disk.shareCounter === undefined) disk.shareCounter = 1;
        if (disk.GSI2PK === undefined) disk.GSI2PK = firstShareKey;
      } else {
        disk.sharingEnabled = false;
      }
      return { outcome: "ok", disk: clone(disk) };
    },

    async regenerateShareLink(diskId, tokenHash, expectedCounter, newKey): Promise<SharingWriteResult> {
      writes += 1;
      const disk = disks.get(diskKey(diskId));
      if (!ownedLive(disk, tokenHash)) return { outcome: "not-found" };
      if (disk.shareCounter === undefined) return { outcome: "no-link" };
      if (disk.shareCounter !== expectedCounter) return { outcome: "stale" };
      disk.shareCounter += 1;
      disk.GSI2PK = newKey; // sharingEnabled is never touched
      return { outcome: "ok", disk: clone(disk) };
    },

    async findDiskIdsByShareKey(shareKey) {
      if (frozenIndex) {
        return [...frozenIndex].filter(([, key]) => key === shareKey).map(([diskId]) => diskId);
      }
      return [...disks.values()].filter((d) => d.GSI2PK === shareKey).map((d) => d.diskId);
    },

    freezeIndex() {
      if (frozenIndex) return;
      frozenIndex = new Map(
        [...disks.values()].flatMap((d): [string, string][] => (d.GSI2PK ? [[d.diskId, d.GSI2PK]] : []))
      );
    },
    thawIndex() {
      frozenIndex = null;
    },
    writeCount() {
      return writes;
    },
    async identityExists(tokenHash) {
      return identities.has(ownerKey(tokenHash));
    },

    async createDiskWithNewIdentity(input) {
      writes += 1;
      const item = buildDiskItem(input);
      // Both puts are conditional on attribute_not_exists(PK); the transaction is all or nothing.
      if (identities.has(ownerKey(input.tokenHash)) || disks.has(item.PK)) {
        throw new Error("Repository operation failed");
      }
      identities.set(ownerKey(input.tokenHash), {
        PK: ownerKey(input.tokenHash),
        SK: "METADATA",
        createdAt: input.createdAt,
      });
      disks.set(item.PK, item);
      return clone(item);
    },

    async createDisk(input) {
      writes += 1;
      const item = buildDiskItem(input);
      if (disks.has(item.PK)) throw new Error("Repository operation failed");
      disks.set(item.PK, item);
      return clone(item);
    },

    async countDisksForTokenHash(tokenHash) {
      if (forcedCount !== null) return forcedCount;
      return owned(tokenHash).length;
    },

    async listDisksByTokenHash(tokenHash) {
      if (forcedList !== null) return clone(forcedList);
      return clone(owned(tokenHash));
    },

    async getDiskById(diskId) {
      const disk = disks.get(diskKey(diskId));
      return disk ? clone(disk) : null;
    },

    async updateDiskDraft(diskId, tokenHash, draft: DiskDraft) {
      writes += 1;
      const disk = disks.get(diskKey(diskId));
      if (!disk || disk.GSI1PK !== mgmt(tokenHash) || disk.deleting === true) return null;
      disk.draft = {
        name: draft.name,
        creatorLabel: draft.creatorLabel,
        colors: [...draft.colors],
        labelStyle: draft.labelStyle,
      };
      return clone(disk);
    },

    async saveDisk(diskId, tokenHash, expectedGeneration): Promise<SaveDiskResult> {
      writes += 1;
      const disk = disks.get(diskKey(diskId));
      if (!disk || disk.GSI1PK !== mgmt(tokenHash) || disk.deleting === true) {
        return { outcome: "not-found" };
      }
      if (disk.publishedGeneration !== expectedGeneration) return { outcome: "stale" };
      if (disk.pendingUploadCount !== 0) return { outcome: "uploads-in-flight" };
      disk.name = disk.draft.name;
      disk.creatorLabel = disk.draft.creatorLabel;
      disk.colors = [...disk.draft.colors];
      disk.labelStyle = disk.draft.labelStyle;
      disk.totalPublishedSize = disk.totalWorkingSize;
      disk.publishedGeneration += 1;
      disk.savedAt = new Date().toISOString();
      return { outcome: "saved", disk: clone(disk) };
    },

    async deleteDisk(diskId, tokenHash) {
      writes += 1;
      const disk = disks.get(diskKey(diskId));
      if (!disk || disk.GSI1PK !== mgmt(tokenHash)) return false;
      disks.delete(diskKey(diskId)); // never touches the identity
      return true;
    },

    forceList(list) {
      forcedList = list === null ? null : clone(list);
    },
    forceCount(count) {
      forcedCount = count;
    },
    setPendingUploadCount(diskId, count) {
      requireDisk(diskId).pendingUploadCount = count;
    },
    setDeleting(diskId, deleting) {
      const disk = requireDisk(diskId);
      if (deleting) disk.deleting = true;
      else delete disk.deleting;
    },
    setActiveItemCount(diskId, count) {
      requireDisk(diskId).activeItemCount = count;
    },
    setTotalWorkingSize(diskId, size) {
      requireDisk(diskId).totalWorkingSize = size;
    },
    setTotalPublishedSize(diskId, size) {
      requireDisk(diskId).totalPublishedSize = size;
    },
    getStoredDisk(diskId) {
      const disk = disks.get(diskKey(diskId));
      return disk ? clone(disk) : undefined;
    },
    liveDisks() {
      return disks;
    },
    getAllDisks() {
      return clone([...disks.values()]);
    },
    getAllIdentities() {
      return clone([...identities.values()]);
    },
    hasIdentity(tokenHash) {
      return identities.has(ownerKey(tokenHash));
    },
    reset() {
      disks.clear();
      identities.clear();
      forcedList = null;
      forcedCount = null;
      frozenIndex = null;
      writes = 0;
    },
  };
}
