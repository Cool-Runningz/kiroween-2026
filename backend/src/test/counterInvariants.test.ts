import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { CAPACITY_LIMIT_BYTES, FILE_SIZE_LIMIT_BYTES, ITEM_LIMIT } from "../lib/fileConstants";
import type { FileRecord } from "../lib/fileStore";
import { createFakeDisksRepository } from "./fakeDisksRepository";
import { createFakeFileStore } from "./fakeFileStore";

// Feature: phase-3-file-uploads, Property 1: Counters always equal their defining sets
// Feature: phase-3-file-uploads, Property 2: A failed condition changes nothing
// Feature: phase-3-file-uploads, Property 7: The Working_View and Pending_Uploads_List are exactly the filtered sets the generation rule defines
// Validates: Requirements 2.15, 5.1, 5.2, 5.3, 5.11, 6.11, 6.12, 7.1, 7.8, 16.2, 16.4, 21.3, 21.4

const DISK_ID = "11111111-1111-4111-8111-111111111111";
const TOKEN_HASH = "hash-under-test";

type Op =
  | { kind: "reserve"; size: number; genSkew: number }
  | { kind: "note"; genSkew: number }
  | { kind: "link"; genSkew: number }
  | { kind: "edit"; target: number; genSkew: number }
  | { kind: "remove"; target: number; genSkew: number }
  | { kind: "claim"; target: number }
  | { kind: "finalize"; target: number; wrongLease: boolean }
  | { kind: "cancel"; target: number }
  | { kind: "release"; target: number; withLease: boolean }
  | { kind: "dropLease"; target: number }
  | { kind: "tick"; ms: number }
  | { kind: "save"; genSkew: number };

// Mostly the true generation; occasionally stale, to exercise rejected operations.
const genSkew = fc.constantFrom(0, 0, 0, 0, 0, 0, 0, 1, -1);
const target = fc.nat(400);
const size = fc.oneof(
  { weight: 3, arbitrary: fc.integer({ min: 1, max: 4096 }) },
  { weight: 3, arbitrary: fc.integer({ min: 1, max: FILE_SIZE_LIMIT_BYTES }) },
  { weight: 2, arbitrary: fc.integer({ min: FILE_SIZE_LIMIT_BYTES - 1000, max: FILE_SIZE_LIMIT_BYTES }) },
);

const opArb: fc.Arbitrary<Op> = fc.oneof(
  { weight: 5, arbitrary: fc.record({ kind: fc.constant("reserve" as const), size, genSkew }) },
  { weight: 8, arbitrary: fc.record({ kind: fc.constant("note" as const), genSkew }) },
  { weight: 4, arbitrary: fc.record({ kind: fc.constant("link" as const), genSkew }) },
  { weight: 3, arbitrary: fc.record({ kind: fc.constant("edit" as const), target, genSkew }) },
  { weight: 4, arbitrary: fc.record({ kind: fc.constant("remove" as const), target, genSkew }) },
  { weight: 5, arbitrary: fc.record({ kind: fc.constant("claim" as const), target }) },
  {
    weight: 4,
    arbitrary: fc.record({ kind: fc.constant("finalize" as const), target, wrongLease: fc.boolean() }),
  },
  { weight: 3, arbitrary: fc.record({ kind: fc.constant("cancel" as const), target }) },
  {
    weight: 3,
    arbitrary: fc.record({ kind: fc.constant("release" as const), target, withLease: fc.boolean() }),
  },
  { weight: 1, arbitrary: fc.record({ kind: fc.constant("dropLease" as const), target }) },
  {
    weight: 2,
    arbitrary: fc.record({
      kind: fc.constant("tick" as const),
      ms: fc.constantFrom(1_000, 10_000, 40_000, 60_000),
    }),
  },
  { weight: 3, arbitrary: fc.record({ kind: fc.constant("save" as const), genSkew }) },
);

/** Recipient rule from the tech conventions: used as a test helper only. */
function recipientView(files: FileRecord[], publishedGeneration: number): FileRecord[] {
  return files.filter(
    (f) =>
      f.addedInGeneration <= publishedGeneration &&
      (f.removedInGeneration === undefined || f.removedInGeneration > publishedGeneration),
  );
}

const ids = (files: FileRecord[]) => files.map((f) => f.fileId).sort();

async function runSequence(ops: Op[]): Promise<void> {
  const repo = createFakeDisksRepository();
  const store = createFakeFileStore(repo);
  await repo.createDisk({
    diskId: DISK_ID,
    tokenHash: TOKEN_HASH,
    createdAt: new Date().toISOString(),
    name: "Disk",
    creatorLabel: "Sam",
    colors: ["classic-gray"],
    labelStyle: "typewriter",
  });

  const everCreated: string[] = [];
  const leases = new Map<string, string>(); // fileId -> leaseId from the last successful claim
  let counter = 0;
  const newId = () => `f${(counter += 1)}`;
  const pick = (t: number): string | undefined =>
    everCreated.length === 0 ? undefined : everCreated[t % everCreated.length];
  // Targets that do not exist at all, to exercise not-found paths.
  const targetOrGhost = (t: number): string => pick(t) ?? "ghost";

  const snapshot = () => ({ disk: repo.getStoredDisk(DISK_ID), files: store.getAllFiles(DISK_ID) });

  const checkInvariants = async (label: string) => {
    const disk = repo.getStoredDisk(DISK_ID)!;
    const files = store.getAllFiles(DISK_ID);
    const live = files.filter((f) => f.removedInGeneration === undefined);
    const pending = live.filter((f) => f.uploadStatus === "pending");
    const workingSize = live
      .filter((f) => f.type === "photo")
      .reduce((sum, f) => sum + (f.sizeBytes ?? 0), 0);

    // Property 1
    expect(disk.activeItemCount ?? 0, `${label}: activeItemCount`).toBe(live.length);
    expect(disk.pendingUploadCount, `${label}: pendingUploadCount`).toBe(pending.length);
    expect(disk.totalWorkingSize, `${label}: totalWorkingSize`).toBe(workingSize);
    expect(disk.activeItemCount ?? 0).toBeGreaterThanOrEqual(0);
    expect(disk.pendingUploadCount).toBeGreaterThanOrEqual(0);
    expect(disk.totalWorkingSize).toBeGreaterThanOrEqual(0);
    expect(disk.activeItemCount ?? 0).toBeLessThanOrEqual(ITEM_LIMIT);
    expect(disk.totalWorkingSize).toBeLessThanOrEqual(CAPACITY_LIMIT_BYTES);

    // Property 7: creator views are exactly the filtered sets.
    const listing = await store.listWorkingFiles(DISK_ID, TOKEN_HASH);
    expect(listing, `${label}: listing`).not.toBeNull();
    expect(ids(listing!.files), `${label}: working view`).toEqual(
      ids(live.filter((f) => f.uploadStatus !== "pending")),
    );
    expect(ids(listing!.pendingUploads), `${label}: pending list`).toEqual(ids(pending));
  };

  await checkInvariants("initial");

  for (const [step, op] of ops.entries()) {
    const label = `step ${step} ${JSON.stringify(op)}`;
    const before = snapshot();
    const gen = before.disk!.publishedGeneration;
    /** true = the operation changed state; false = it must have changed nothing. */
    let mutated: boolean | "unchecked" = false;

    switch (op.kind) {
      case "reserve": {
        const fileId = newId();
        const r = await store.reservePhotoUpload(
          DISK_ID,
          TOKEN_HASH,
          { fileId, fileName: "p.jpg", mimeType: "image/jpeg", sizeBytes: op.size },
          gen + op.genSkew,
        );
        mutated = r.outcome === "created";
        if (mutated) everCreated.push(fileId);
        break;
      }
      case "note":
      case "link": {
        const fileId = newId();
        const input =
          op.kind === "note"
            ? { fileId, type: "note" as const, text: `text ${fileId}` }
            : { fileId, type: "link" as const, url: "https://example.com", label: fileId };
        const r = await store.createNoteOrLink(DISK_ID, TOKEN_HASH, input, gen + op.genSkew);
        mutated = r.outcome === "created";
        if (mutated) everCreated.push(fileId);
        break;
      }
      case "edit": {
        const old = targetOrGhost(op.target);
        const oldFile = store.getStoredFile(DISK_ID, old);
        const newFileId = newId();
        const type = oldFile?.type === "link" ? "link" : "note";
        const input =
          type === "note"
            ? { newFileId, type: "note" as const, text: `edited ${newFileId}` }
            : { newFileId, type: "link" as const, url: "https://example.org", label: newFileId };
        const r = await store.editNoteOrLink(DISK_ID, TOKEN_HASH, old, input, gen + op.genSkew);
        mutated = r.outcome === "created";
        if (mutated) everCreated.push(newFileId);
        break;
      }
      case "remove": {
        const r = await store.removeFile(DISK_ID, TOKEN_HASH, targetOrGhost(op.target), gen + op.genSkew);
        mutated = r.outcome === "removed";
        break;
      }
      case "claim": {
        const fileId = targetOrGhost(op.target);
        const r = await store.claimConfirmation(DISK_ID, TOKEN_HASH, fileId);
        if (r.outcome === "claimed") {
          leases.set(fileId, r.leaseId);
          mutated = true;
        }
        break;
      }
      case "finalize": {
        const fileId = targetOrGhost(op.target);
        const leaseId = op.wrongLease ? "not-the-lease" : (leases.get(fileId) ?? "no-lease");
        const r = await store.finalizeConfirmation(
          DISK_ID,
          fileId,
          leaseId,
          `uploads/committed/${DISK_ID}/${fileId}`,
        );
        mutated = r.outcome === "finalized";
        break;
      }
      case "cancel": {
        const r = await store.cancelPendingUpload(DISK_ID, TOKEN_HASH, targetOrGhost(op.target));
        mutated = r.outcome === "cancelled";
        break;
      }
      case "release": {
        const fileId = targetOrGhost(op.target);
        const r = await store.releaseReservation(DISK_ID, TOKEN_HASH, fileId, {
          requireLeaseId: op.withLease ? leases.get(fileId) : undefined,
        });
        mutated = r.outcome === "released";
        break;
      }
      case "dropLease": {
        const fileId = targetOrGhost(op.target);
        await store.releaseLeaseBestEffort(DISK_ID, fileId, leases.get(fileId) ?? "none");
        mutated = "unchecked"; // lease fields only; counters are checked below
        break;
      }
      case "tick": {
        store.setNow(store.now() + op.ms);
        mutated = "unchecked";
        break;
      }
      case "save": {
        const r = await repo.saveDisk(DISK_ID, TOKEN_HASH, gen + op.genSkew);
        mutated = r.outcome === "saved";
        if (r.outcome === "saved") {
          // Property 7: Save changes no File_Item, and the recipient view at the new
          // generation equals what the creator could see just before.
          expect(store.getAllFiles(DISK_ID), `${label}: files untouched by Save`).toEqual(before.files);
          const creatorCommitted = before.files.filter(
            (f) => f.removedInGeneration === undefined && f.uploadStatus !== "pending",
          );
          expect(ids(recipientView(store.getAllFiles(DISK_ID), gen + 1)), `${label}: recipient view`).toEqual(
            ids(creatorCommitted),
          );
        } else if (r.outcome === "uploads-in-flight") {
          expect(before.disk!.pendingUploadCount).toBeGreaterThan(0);
        }
        break;
      }
    }

    // Property 2: a rejected operation changes nothing.
    if (mutated === false) {
      const after = snapshot();
      expect(after, `${label}: rejected operation changed state`).toEqual(before);
    }
    await checkInvariants(label);
  }
}

describe("counter invariants (randomized)", () => {
  it("Property 1, 2 and 7 hold after every step of random operation sequences", async () => {
    await fc.assert(
      fc.asyncProperty(fc.array(opArb, { minLength: 1, maxLength: 220 }), async (ops) => {
        await runSequence(ops);
      }),
      { numRuns: 200 },
    );
  });

  it("reaches the item limit and the capacity limit without exceeding either", async () => {
    // Deterministic pressure runs so the limit branches are always covered.
    const notes: Op[] = Array.from({ length: ITEM_LIMIT + 5 }, () => ({ kind: "note", genSkew: 0 }));
    await runSequence(notes);
    const photos: Op[] = Array.from({ length: 8 }, () => ({
      kind: "reserve",
      size: FILE_SIZE_LIMIT_BYTES,
      genSkew: 0,
    }));
    await runSequence(photos);
  });
});
