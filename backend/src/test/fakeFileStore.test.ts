import { beforeEach, describe, expect, it } from "vitest";
import {
  CAPACITY_LIMIT_BYTES,
  ITEM_LIMIT,
  LEASE_MS,
  LEASE_SAFETY_MS,
} from "../lib/fileConstants";
import { createFakeDisksRepository } from "./fakeDisksRepository";
import { createFakeFileStore } from "./fakeFileStore";

const HASH = "hash-a";
const DISK = "11111111-1111-4111-8111-111111111111";
const photo = (n: number, size = 1000) => ({
  fileId: `f-${n}`,
  fileName: `p${n}.png`,
  mimeType: "image/png",
  sizeBytes: size,
});

describe("fakeFileStore item adding", () => {
  const repo = createFakeDisksRepository();
  const store = createFakeFileStore(repo);

  beforeEach(async () => {
    repo.reset();
    store.reset();
    await repo.createDisk({
      diskId: DISK,
      tokenHash: HASH,
      name: "n",
      creatorLabel: "c",
      colors: ["#fff"],
      labelStyle: "plain",
      createdAt: "2026-01-01T00:00:00.000Z",
    } as never);
  });

  it("reserves a photo and updates the shared disk counters", async () => {
    const res = await store.reservePhotoUpload(DISK, HASH, photo(1, 2000), 0);
    expect(res.outcome).toBe("created");
    const disk = repo.getStoredDisk(DISK)!;
    expect(disk.activeItemCount).toBe(1);
    expect(disk.totalWorkingSize).toBe(2000);
    expect(disk.pendingUploadCount).toBe(1);
    const stored = store.getStoredFile(DISK, "f-1")!;
    expect(stored.addedInGeneration).toBe(1);
    expect(stored.s3Key).toBe(`uploads/pending/${DISK}/f-1`);
    const list = await store.listWorkingFiles(DISK, HASH);
    expect(list!.pendingUploads).toHaveLength(1);
    expect(list!.files).toHaveLength(0);
  });

  it("note creation changes only activeItemCount", async () => {
    await store.createNoteOrLink(DISK, HASH, { fileId: "n1", type: "note", text: "hi" }, 0);
    const disk = repo.getStoredDisk(DISK)!;
    expect(disk.activeItemCount).toBe(1);
    expect(disk.totalWorkingSize).toBe(0);
    expect(disk.pendingUploadCount).toBe(0);
  });

  it("accepts exactly the capacity and rejects one byte more, changing nothing", async () => {
    expect((await store.reservePhotoUpload(DISK, HASH, photo(1, CAPACITY_LIMIT_BYTES), 0)).outcome).toBe(
      "created"
    );
    const before = repo.getStoredDisk(DISK);
    expect((await store.reservePhotoUpload(DISK, HASH, photo(2, 1), 0)).outcome).toBe("disk-full");
    expect(repo.getStoredDisk(DISK)).toEqual(before);
    expect(store.getAllFiles()).toHaveLength(1);
  });

  it("enforces the item limit, treating a missing activeItemCount as 0", async () => {
    expect(repo.getStoredDisk(DISK)!.activeItemCount).toBeUndefined();
    repo.setActiveItemCount(DISK, ITEM_LIMIT - 1);
    expect((await store.createNoteOrLink(DISK, HASH, { fileId: "a", type: "note", text: "x" }, 0)).outcome).toBe(
      "created"
    );
    expect((await store.createNoteOrLink(DISK, HASH, { fileId: "b", type: "note", text: "x" }, 0)).outcome).toBe(
      "item-limit"
    );
  });

  it("classifies not-found before stale, and stale before item-limit and disk-full", async () => {
    expect((await store.reservePhotoUpload(DISK, "other", photo(1), 5)).outcome).toBe("not-found");
    repo.setDeleting(DISK, true);
    expect((await store.reservePhotoUpload(DISK, HASH, photo(1), 5)).outcome).toBe("not-found");
    repo.setDeleting(DISK, false);
    repo.setActiveItemCount(DISK, ITEM_LIMIT);
    repo.setTotalWorkingSize(DISK, CAPACITY_LIMIT_BYTES);
    expect((await store.reservePhotoUpload(DISK, HASH, photo(1), 5)).outcome).toBe("stale");
    expect((await store.reservePhotoUpload(DISK, HASH, photo(1), 0)).outcome).toBe("item-limit");
    repo.setActiveItemCount(DISK, 0);
    expect((await store.reservePhotoUpload(DISK, HASH, photo(1), 0)).outcome).toBe("disk-full");
  });

  it("a fileId collision changes nothing and reports stale", async () => {
    await store.reservePhotoUpload(DISK, HASH, photo(1), 0);
    const before = repo.getStoredDisk(DISK);
    expect((await store.reservePhotoUpload(DISK, HASH, photo(1), 0)).outcome).toBe("stale");
    expect(repo.getStoredDisk(DISK)).toEqual(before);
  });
});

describe("fakeFileStore confirmation lease, finalize, release and cancel", () => {
  const repo = createFakeDisksRepository();
  const store = createFakeFileStore(repo);
  const T0 = 1_000_000;

  beforeEach(async () => {
    repo.reset();
    store.reset();
    store.setNow(T0);
    await repo.createDisk({
      diskId: DISK,
      tokenHash: HASH,
      name: "n",
      creatorLabel: "c",
      colors: ["#fff"],
      labelStyle: "plain",
      createdAt: "2026-01-01T00:00:00.000Z",
    } as never);
    await store.reservePhotoUpload(DISK, HASH, photo(1, 500), 0);
  });

  const counters = () => {
    const d = repo.getStoredDisk(DISK)!;
    return [d.pendingUploadCount, d.activeItemCount, d.totalWorkingSize];
  };

  it("claims once, refuses a second claim until expiry, then lets a new claim win", async () => {
    const first = await store.claimConfirmation(DISK, HASH, "f-1");
    expect(first.outcome).toBe("claimed");
    expect((await store.claimConfirmation(DISK, HASH, "f-1")).outcome).toBe("lease-live");
    store.setNow(T0 + LEASE_MS + 1);
    const second = await store.claimConfirmation(DISK, HASH, "f-1");
    expect(second.outcome).toBe("claimed");
    if (first.outcome !== "claimed" || second.outcome !== "claimed") throw new Error("unreachable");
    // The old token can no longer finalize.
    expect((await store.finalizeConfirmation(DISK, "f-1", first.leaseId, "k")).outcome).toBe("failed");
    expect(counters()).toEqual([1, 1, 500]);
  });

  it("refuses to claim on a deleting disk but finalizes a claim made earlier", async () => {
    const claim = await store.claimConfirmation(DISK, HASH, "f-1");
    if (claim.outcome !== "claimed") throw new Error("expected claim");
    repo.liveDisks().get(`DISK#${DISK}`)!.deleting = true;
    expect((await store.claimConfirmation(DISK, HASH, "f-1")).outcome).toBe("not-found");
    const key = `uploads/committed/${DISK}/f-1`;
    expect((await store.finalizeConfirmation(DISK, "f-1", claim.leaseId, key)).outcome).toBe("finalized");
    // Repeat is idempotent and does not decrement again.
    expect((await store.finalizeConfirmation(DISK, "f-1", claim.leaseId, key)).outcome).toBe("already-done");
    expect(counters()).toEqual([0, 1, 500]);
    expect(store.getStoredFile(DISK, "f-1")).toMatchObject({ uploadStatus: "committed", s3Key: key });
    expect(store.getStoredFile(DISK, "f-1")!.confirmLeaseId).toBeUndefined();
  });

  it("an expired but uncontested lease fails finalize and changes nothing; a valid lease still succeeds", async () => {
    const claim = await store.claimConfirmation(DISK, HASH, "f-1");
    if (claim.outcome !== "claimed") throw new Error("expected claim");
    store.setNow(T0 + LEASE_MS + 1);
    expect((await store.finalizeConfirmation(DISK, "f-1", claim.leaseId, "k")).outcome).toBe("failed");
    expect(store.getStoredFile(DISK, "f-1")).toMatchObject({ uploadStatus: "pending" });
    expect(counters()).toEqual([1, 1, 500]);
    // Boundary: confirmLeaseUntil == now is expired.
    store.setNow(T0 + LEASE_MS);
    expect((await store.finalizeConfirmation(DISK, "f-1", claim.leaseId, "k")).outcome).toBe("failed");
    store.setNow(T0 + LEASE_MS - 1);
    expect((await store.finalizeConfirmation(DISK, "f-1", claim.leaseId, "k")).outcome).toBe("finalized");
    expect(counters()).toEqual([0, 1, 500]);
  });

  it("cancel refuses while a lease is live, including the safety margin, then succeeds", async () => {
    await store.claimConfirmation(DISK, HASH, "f-1");
    expect((await store.cancelPendingUpload(DISK, HASH, "f-1")).outcome).toBe("lease-live");
    store.setNow(T0 + LEASE_MS + LEASE_SAFETY_MS - 1);
    expect((await store.cancelPendingUpload(DISK, HASH, "f-1")).outcome).toBe("lease-live");
    expect(counters()).toEqual([1, 1, 500]);
    store.setNow(T0 + LEASE_MS + LEASE_SAFETY_MS);
    expect((await store.cancelPendingUpload(DISK, HASH, "f-1")).outcome).toBe("cancelled");
    expect(counters()).toEqual([0, 0, 0]);
    expect((await store.cancelPendingUpload(DISK, HASH, "f-1")).outcome).toBe("already-gone");
    expect(counters()).toEqual([0, 0, 0]);
  });

  it("failed-verification release works with the caller's own live lease, not a wrong one", async () => {
    const claim = await store.claimConfirmation(DISK, HASH, "f-1");
    if (claim.outcome !== "claimed") throw new Error("expected claim");
    expect((await store.releaseReservation(DISK, HASH, "f-1", { requireLeaseId: "wrong" })).outcome).toBe(
      "failed"
    );
    expect((await store.releaseReservation(DISK, HASH, "f-1", {})).outcome).toBe("failed");
    expect(counters()).toEqual([1, 1, 500]);
    const res = await store.releaseReservation(DISK, HASH, "f-1", { requireLeaseId: claim.leaseId });
    expect(res.outcome).toBe("released");
    expect(counters()).toEqual([0, 0, 0]);
  });

  it("cancel after commit returns already-committed and changes nothing", async () => {
    const claim = await store.claimConfirmation(DISK, HASH, "f-1");
    if (claim.outcome !== "claimed") throw new Error("expected claim");
    await store.finalizeConfirmation(DISK, "f-1", claim.leaseId, "k");
    expect((await store.cancelPendingUpload(DISK, HASH, "f-1")).outcome).toBe("already-committed");
    expect((await store.claimConfirmation(DISK, HASH, "f-1")).outcome).toBe("already-committed");
    expect(counters()).toEqual([0, 1, 500]);
  });

  it("releaseLeaseBestEffort clears only the matching lease", async () => {
    const claim = await store.claimConfirmation(DISK, HASH, "f-1");
    if (claim.outcome !== "claimed") throw new Error("expected claim");
    await store.releaseLeaseBestEffort(DISK, "f-1", "other");
    expect((await store.claimConfirmation(DISK, HASH, "f-1")).outcome).toBe("lease-live");
    await store.releaseLeaseBestEffort(DISK, "f-1", claim.leaseId);
    expect((await store.claimConfirmation(DISK, HASH, "f-1")).outcome).toBe("claimed");
  });

  it("returns not-found for another identity", async () => {
    expect((await store.claimConfirmation(DISK, "hash-b", "f-1")).outcome).toBe("not-found");
  });
});

describe("fakeFileStore note/link edit and file removal", () => {
  const repo = createFakeDisksRepository();
  const store = createFakeFileStore(repo);

  const counters = () => {
    const d = repo.getStoredDisk(DISK)!;
    return [d.activeItemCount, d.totalWorkingSize, d.pendingUploadCount, d.publishedGeneration];
  };

  beforeEach(async () => {
    repo.reset();
    store.reset();
    await repo.createDisk({
      diskId: DISK,
      tokenHash: HASH,
      name: "n",
      creatorLabel: "c",
      colors: ["#fff"],
      labelStyle: "plain",
      createdAt: "2026-01-01T00:00:00.000Z",
    } as never);
    await store.createNoteOrLink(DISK, HASH, { fileId: "n1", type: "note", text: "old" }, 0);
  });

  it("edit retires the old item and adds a new one in generation + 1, net zero on counters", async () => {
    const res = await store.editNoteOrLink(DISK, HASH, "n1", { newFileId: "n2", type: "note", text: "new" }, 0);
    expect(res.outcome).toBe("created");
    expect(store.getStoredFile(DISK, "n1")!.removedInGeneration).toBe(1);
    expect(store.getStoredFile(DISK, "n1")!.text).toBe("old");
    expect(store.getStoredFile(DISK, "n2")).toMatchObject({ addedInGeneration: 1, text: "new", type: "note" });
    expect(counters()).toEqual([1, 0, 0, 0]);
    const list = await store.listWorkingFiles(DISK, HASH);
    expect(list!.files.map((f) => f.fileId)).toEqual(["n2"]);
  });

  it("edit succeeds at the item limit", async () => {
    repo.setActiveItemCount(DISK, ITEM_LIMIT);
    const res = await store.editNoteOrLink(DISK, HASH, "n1", { newFileId: "n2", type: "note", text: "x" }, 0);
    expect(res.outcome).toBe("created");
    expect(repo.getStoredDisk(DISK)!.activeItemCount).toBe(ITEM_LIMIT);
  });

  it("edit classifies not-found, stale and an already-removed or mismatched old item, changing nothing", async () => {
    const edit = (hash: string, id: string, gen: number, type: "note" | "link" = "note") =>
      store.editNoteOrLink(DISK, hash, id, { newFileId: "n9", type, text: "t", url: "https://a.io", label: "l" }, gen);
    expect((await edit("other", "n1", 0)).outcome).toBe("not-found");
    repo.setDeleting(DISK, true);
    expect((await edit(HASH, "n1", 0)).outcome).toBe("not-found");
    repo.setDeleting(DISK, false);
    expect((await edit(HASH, "n1", 3)).outcome).toBe("stale");
    expect((await edit(HASH, "missing", 0)).outcome).toBe("not-found");
    expect((await edit(HASH, "n1", 0, "link")).outcome).toBe("not-found");
    expect(store.getAllFiles()).toHaveLength(1);
    expect(store.getStoredFile(DISK, "n1")!.removedInGeneration).toBeUndefined();
    await store.removeFile(DISK, HASH, "n1", 0);
    expect((await edit(HASH, "n1", 0)).outcome).toBe("not-found");
    expect(store.getAllFiles()).toHaveLength(1);
  });

  it("edit with a colliding new fileId reports stale and changes nothing", async () => {
    await store.createNoteOrLink(DISK, HASH, { fileId: "n2", type: "note", text: "b" }, 0);
    const before = counters();
    expect((await store.editNoteOrLink(DISK, HASH, "n1", { newFileId: "n2", type: "note", text: "x" }, 0)).outcome).toBe(
      "stale"
    );
    expect(store.getStoredFile(DISK, "n1")!.removedInGeneration).toBeUndefined();
    expect(counters()).toEqual(before);
  });

  it("removing a note decrements only activeItemCount and keeps the item", async () => {
    expect((await store.removeFile(DISK, HASH, "n1", 0)).outcome).toBe("removed");
    expect(store.getStoredFile(DISK, "n1")!.removedInGeneration).toBe(1);
    expect(counters()).toEqual([0, 0, 0, 0]);
    expect((await store.removeFile(DISK, HASH, "n1", 0)).outcome).toBe("not-found");
    expect(counters()).toEqual([0, 0, 0, 0]);
  });

  it("removing a committed photo also gives back totalWorkingSize", async () => {
    await store.reservePhotoUpload(DISK, HASH, photo(1, 700), 0);
    const claim = await store.claimConfirmation(DISK, HASH, "f-1");
    if (claim.outcome !== "claimed") throw new Error("expected claim");
    await store.finalizeConfirmation(DISK, "f-1", claim.leaseId, "k");
    expect(counters()).toEqual([2, 700, 0, 0]);
    expect((await store.removeFile(DISK, HASH, "f-1", 0)).outcome).toBe("removed");
    expect(counters()).toEqual([1, 0, 0, 0]);
    expect(store.getStoredFile(DISK, "f-1")).toBeDefined();
  });

  it("a pending photo is not removable here", async () => {
    await store.reservePhotoUpload(DISK, HASH, photo(1, 700), 0);
    expect((await store.removeFile(DISK, HASH, "f-1", 0)).outcome).toBe("not-found");
    expect(counters()).toEqual([2, 700, 1, 0]);
  });

  it("remove classifies not-found for other identity, deleting disk and missing file; stale on generation", async () => {
    expect((await store.removeFile(DISK, "other", "n1", 0)).outcome).toBe("not-found");
    repo.setDeleting(DISK, true);
    expect((await store.removeFile(DISK, HASH, "n1", 0)).outcome).toBe("not-found");
    repo.setDeleting(DISK, false);
    expect((await store.removeFile(DISK, HASH, "n1", 4)).outcome).toBe("stale");
    expect((await store.removeFile(DISK, HASH, "nope", 0)).outcome).toBe("not-found");
    expect(counters()).toEqual([1, 0, 0, 0]);
    expect(store.getStoredFile(DISK, "n1")!.removedInGeneration).toBeUndefined();
  });
});

describe("fakeFileStore delete helpers", () => {
  const repo = createFakeDisksRepository();
  const store = createFakeFileStore(repo);

  beforeEach(async () => {
    repo.reset();
    store.reset();
    await repo.createDisk({
      diskId: DISK,
      tokenHash: HASH,
      name: "n",
      creatorLabel: "c",
      colors: ["#fff"],
      labelStyle: "plain",
      createdAt: "2026-01-01T00:00:00.000Z",
    } as never);
    await store.createNoteOrLink(DISK, HASH, { fileId: "n1", type: "note", text: "hi" }, 0);
    await store.reservePhotoUpload(DISK, HASH, photo(1), 0);
    await store.removeFile(DISK, HASH, "n1", 0);
  });

  it("startDiskDeletion sets the marker, is idempotent, and refuses other owners", async () => {
    expect(await store.startDiskDeletion(DISK, "other")).toBe(false);
    expect(repo.getStoredDisk(DISK)!.deleting).toBeUndefined();
    expect(await store.startDiskDeletion(DISK, HASH)).toBe(true);
    expect(await store.startDiskDeletion(DISK, HASH)).toBe(true);
    expect(repo.getStoredDisk(DISK)!.deleting).toBe(true);
    expect(await store.startDiskDeletion("22222222-2222-4222-8222-222222222222", HASH)).toBe(false);
  });

  it("lists every File_Item including removed and pending ones", async () => {
    const all = await store.listAllFileItemsForDelete(DISK);
    expect(all.map((f) => f.fileId).sort()).toEqual(["f-1", "n1"]);
  });

  it("deleteFileItems removes the named items and tolerates missing ones", async () => {
    await store.deleteFileItems(DISK, ["n1", "gone"]);
    expect((await store.listAllFileItemsForDelete(DISK)).map((f) => f.fileId)).toEqual(["f-1"]);
  });

  it("finishDiskDeletion removes only the Disk_Item and is idempotent", async () => {
    const hadIdentity = repo.hasIdentity(HASH);
    await store.finishDiskDeletion(DISK, HASH);
    expect(repo.getStoredDisk(DISK)).toBeUndefined();
    expect(repo.hasIdentity(HASH)).toBe(hadIdentity);
    await expect(store.finishDiskDeletion(DISK, HASH)).resolves.toBeUndefined();
  });

  it("finishDiskDeletion refuses a disk owned by someone else", async () => {
    await expect(store.finishDiskDeletion(DISK, "other")).rejects.toThrow();
    expect(repo.getStoredDisk(DISK)).toBeDefined();
  });
});
