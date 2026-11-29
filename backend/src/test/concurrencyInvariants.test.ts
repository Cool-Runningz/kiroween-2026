/**
 * Task 11.2: concurrency invariants, run with Promise.all against the fakes.
 * The fake store awaits a seeded, randomised yield point before each operation (and inside
 * cancel, between its read and its release), so concurrent callers interleave differently
 * for every seed. After every run the three counter invariants and the limits are checked.
 *
 * Validates: Requirements 2.15, 2.16, 4.21, 21.3, 21.4 (Properties 1, 2, 4).
 */

import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { CAPACITY_LIMIT_BYTES, ITEM_LIMIT } from "../lib/fileConstants";
import { createFakeDisksRepository } from "./fakeDisksRepository";
import { createFakeFileStore } from "./fakeFileStore";

const HASH = "hash-a";
const DISK = "11111111-1111-4111-8111-111111111111";
const MB = 1024 * 1024;
const RUNS = { numRuns: 50 };

/** Seeded yield: 0-3 microtask hops, sometimes a macrotask hop, so orderings vary by seed. */
function makeYield(seed: number): () => Promise<void> {
  let s = (seed >>> 0) || 1;
  const next = () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s >>> 8;
  };
  return async () => {
    const hops = next() % 4;
    for (let i = 0; i < hops; i++) await Promise.resolve();
    if (next() % 3 === 0) await new Promise<void>((resolve) => setImmediate(resolve));
  };
}

async function setup(seed: number) {
  const repo = createFakeDisksRepository();
  const store = createFakeFileStore(repo, { yieldPoint: makeYield(seed) });
  await repo.createDisk({
    diskId: DISK,
    tokenHash: HASH,
    name: "n",
    creatorLabel: "c",
    colors: ["#fff"],
    labelStyle: "plain",
    createdAt: "2026-01-01T00:00:00.000Z",
  } as never);
  let n = 0;
  const id = (p: string) => `${p}-${n++}`;
  const photo = (size: number) => ({
    fileId: id("p"),
    fileName: "a.png",
    mimeType: "image/png",
    sizeBytes: size,
  });
  const note = () => ({ fileId: id("n"), type: "note" as const, text: "hello" });
  return { repo, store, id, photo, note };
}

type Ctx = Awaited<ReturnType<typeof setup>>;

/** Property 1, checked against the stored files and the stored disk counters. */
function assertInvariants({ repo, store }: Ctx) {
  const disk = repo.getStoredDisk(DISK)!;
  const active = store.getAllFiles(DISK).filter((f) => f.removedInGeneration === undefined);
  const pending = active.filter((f) => f.uploadStatus === "pending");
  const size = active
    .filter((f) => f.type === "photo")
    .reduce((sum, f) => sum + (f.sizeBytes ?? 0), 0);
  expect(disk.activeItemCount ?? 0).toBe(active.length);
  expect(disk.pendingUploadCount).toBe(pending.length);
  expect(disk.totalWorkingSize).toBe(size);
  expect(disk.activeItemCount ?? 0).toBeGreaterThanOrEqual(0);
  expect(disk.pendingUploadCount).toBeGreaterThanOrEqual(0);
  expect(disk.totalWorkingSize).toBeGreaterThanOrEqual(0);
  expect(disk.activeItemCount ?? 0).toBeLessThanOrEqual(ITEM_LIMIT);
  expect(disk.totalWorkingSize).toBeLessThanOrEqual(CAPACITY_LIMIT_BYTES);
}

const count = (results: { outcome: string }[], outcome: string) =>
  results.filter((r) => r.outcome === outcome).length;

describe("concurrent reservations", () => {
  it("never exceed the item limit; exactly the free slots are granted", async () => {
    await fc.assert(
      fc.asyncProperty(fc.integer(), fc.integer({ min: 0, max: 8 }), async (seed, free) => {
        const ctx = await setup(seed);
        for (let i = 0; i < ITEM_LIMIT - free; i++) {
          expect((await ctx.store.createNoteOrLink(DISK, HASH, ctx.note(), 0)).outcome).toBe("created");
        }
        const attempts = Array.from({ length: 25 }, (_, i) =>
          i % 2 === 0
            ? ctx.store.reservePhotoUpload(DISK, HASH, ctx.photo(1000), 0)
            : ctx.store.createNoteOrLink(DISK, HASH, ctx.note(), 0)
        );
        const results = await Promise.all(attempts);
        expect(count(results, "created")).toBe(free);
        expect(count(results, "item-limit")).toBe(25 - free);
        expect(ctx.repo.getStoredDisk(DISK)!.activeItemCount).toBe(ITEM_LIMIT);
        assertInvariants(ctx);
      }),
      RUNS
    );
  });

  it("never exceed 50 MB; exactly the headroom is granted when sizes are equal", async () => {
    await fc.assert(
      fc.asyncProperty(fc.integer(), async (seed) => {
        const ctx = await setup(seed);
        // 45 MB used, 5 MB free, 12 concurrent 1 MB reservations: exactly 5 fit.
        for (let i = 0; i < 9; i++) {
          expect((await ctx.store.reservePhotoUpload(DISK, HASH, ctx.photo(5 * MB), 0)).outcome).toBe("created");
        }
        const results = await Promise.all(
          Array.from({ length: 12 }, () => ctx.store.reservePhotoUpload(DISK, HASH, ctx.photo(MB), 0))
        );
        expect(count(results, "created")).toBe(5);
        expect(count(results, "disk-full")).toBe(7);
        expect(ctx.repo.getStoredDisk(DISK)!.totalWorkingSize).toBe(CAPACITY_LIMIT_BYTES);
        assertInvariants(ctx);
      }),
      RUNS
    );
  });

  it("never exceed 50 MB with random sizes and no overshoot", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.integer(),
        fc.array(fc.integer({ min: 1, max: 10 * MB }), { minLength: 2, maxLength: 20 }),
        async (seed, sizes) => {
          const ctx = await setup(seed);
          const results = await Promise.all(
            sizes.map((s) => ctx.store.reservePhotoUpload(DISK, HASH, ctx.photo(s), 0))
          );
          const granted = sizes.filter((_, i) => results[i].outcome === "created");
          const grantedTotal = granted.reduce((a, b) => a + b, 0);
          expect(grantedTotal).toBeLessThanOrEqual(CAPACITY_LIMIT_BYTES);
          // Every refusal was justified at the end: the refused size no longer fits.
          sizes.forEach((s, i) => {
            if (results[i].outcome === "disk-full") {
              expect(grantedTotal + s).toBeGreaterThan(CAPACITY_LIMIT_BYTES);
            }
          });
          expect(ctx.repo.getStoredDisk(DISK)!.totalWorkingSize).toBe(grantedTotal);
          assertInvariants(ctx);
        }
      ),
      RUNS
    );
  });

  it("a failed reservation changes nothing (Property 2)", async () => {
    const ctx = await setup(7);
    await ctx.store.reservePhotoUpload(DISK, HASH, ctx.photo(CAPACITY_LIMIT_BYTES), 0);
    const before = ctx.repo.getStoredDisk(DISK);
    const results = await Promise.all(
      Array.from({ length: 10 }, () => ctx.store.reservePhotoUpload(DISK, HASH, ctx.photo(1), 0))
    );
    expect(count(results, "disk-full")).toBe(10);
    expect(ctx.repo.getStoredDisk(DISK)).toEqual(before);
    expect(ctx.store.getAllFiles(DISK)).toHaveLength(1);
  });
});

describe("concurrent confirmation claims", () => {
  it("claim vs claim: at most one winner, the rest see lease-live", async () => {
    await fc.assert(
      fc.asyncProperty(fc.integer(), fc.integer({ min: 2, max: 12 }), async (seed, n) => {
        const ctx = await setup(seed);
        const p = ctx.photo(1000);
        await ctx.store.reservePhotoUpload(DISK, HASH, p, 0);
        const results = await Promise.all(
          Array.from({ length: n }, () => ctx.store.claimConfirmation(DISK, HASH, p.fileId))
        );
        expect(count(results, "claimed")).toBe(1);
        expect(count(results, "lease-live")).toBe(n - 1);
        const winner = results.find((r) => r.outcome === "claimed") as { leaseId: string };
        expect(ctx.store.getStoredFile(DISK, p.fileId)!.confirmLeaseId).toBe(winner.leaseId);
        assertInvariants(ctx);
      }),
      RUNS
    );
  });

  it("claim after the lease expires: exactly one new winner, and the old holder cannot finalize", async () => {
    await fc.assert(
      fc.asyncProperty(fc.integer(), async (seed) => {
        const ctx = await setup(seed);
        const p = ctx.photo(1000);
        await ctx.store.reservePhotoUpload(DISK, HASH, p, 0);
        const first = (await ctx.store.claimConfirmation(DISK, HASH, p.fileId)) as { leaseId: string };
        ctx.store.setNow(ctx.store.now() + 31_000);
        const results = await Promise.all(
          Array.from({ length: 6 }, () => ctx.store.claimConfirmation(DISK, HASH, p.fileId))
        );
        expect(count(results, "claimed")).toBe(1);
        const key = `uploads/committed/${DISK}/${p.fileId}`;
        const old = await ctx.store.finalizeConfirmation(DISK, p.fileId, first.leaseId, key);
        expect(old.outcome).toBe("failed");
        assertInvariants(ctx);
      }),
      RUNS
    );
  });

  it("repeated simultaneous confirms commit once and decrement pendingUploadCount once", async () => {
    await fc.assert(
      fc.asyncProperty(fc.integer(), fc.integer({ min: 2, max: 10 }), async (seed, n) => {
        const ctx = await setup(seed);
        const p = ctx.photo(2000);
        await ctx.store.reservePhotoUpload(DISK, HASH, p, 0);
        const key = `uploads/committed/${DISK}/${p.fileId}`;
        // A full confirmation: claim, then finalize if the claim was won.
        const confirm = async () => {
          const claim = await ctx.store.claimConfirmation(DISK, HASH, p.fileId);
          if (claim.outcome !== "claimed") return claim.outcome;
          const fin = await ctx.store.finalizeConfirmation(DISK, p.fileId, claim.leaseId, key);
          return `finalize:${fin.outcome}`;
        };
        const results = await Promise.all(Array.from({ length: n }, confirm));
        expect(results.filter((r) => r === "finalize:finalized")).toHaveLength(1);
        expect(results.filter((r) => r === "finalize:failed")).toHaveLength(0);
        expect(results.every((r) => ["finalize:finalized", "lease-live", "already-committed"].includes(r))).toBe(true);
        const disk = ctx.repo.getStoredDisk(DISK)!;
        expect(disk.pendingUploadCount).toBe(0);
        expect(disk.totalWorkingSize).toBe(2000);
        expect(ctx.store.getStoredFile(DISK, p.fileId)!.uploadStatus).toBe("committed");
        assertInvariants(ctx);
      }),
      RUNS
    );
  });

  it("simultaneous finalize with the same lease decrements once", async () => {
    await fc.assert(
      fc.asyncProperty(fc.integer(), async (seed) => {
        const ctx = await setup(seed);
        const a = ctx.photo(1000);
        const b = ctx.photo(1000);
        await ctx.store.reservePhotoUpload(DISK, HASH, a, 0);
        await ctx.store.reservePhotoUpload(DISK, HASH, b, 0); // keeps the counter above 0
        const claim = (await ctx.store.claimConfirmation(DISK, HASH, a.fileId)) as { leaseId: string };
        const key = `uploads/committed/${DISK}/${a.fileId}`;
        const results = await Promise.all(
          Array.from({ length: 6 }, () => ctx.store.finalizeConfirmation(DISK, a.fileId, claim.leaseId, key))
        );
        expect(count(results, "finalized")).toBe(1);
        expect(count(results, "already-done")).toBe(5);
        expect(ctx.repo.getStoredDisk(DISK)!.pendingUploadCount).toBe(1);
        assertInvariants(ctx);
      }),
      RUNS
    );
  });
});

describe("confirm racing cancel", () => {
  it("claim vs cancel: either the cancel wins and the claim finds nothing, or the claim wins and the cancel sees lease-live", async () => {
    await fc.assert(
      fc.asyncProperty(fc.integer(), fc.boolean(), async (seed, cancelFirst) => {
        const ctx = await setup(seed);
        const keep = ctx.photo(500); // a second pending photo so counters never mask an error
        const p = ctx.photo(1000);
        await ctx.store.reservePhotoUpload(DISK, HASH, keep, 0);
        await ctx.store.reservePhotoUpload(DISK, HASH, p, 0);
        const start = {
          claim: () => ctx.store.claimConfirmation(DISK, HASH, p.fileId),
          cancel: () => ctx.store.cancelPendingUpload(DISK, HASH, p.fileId),
        };
        // Start order is varied as well as the yield timing.
        let claimP, cancelP;
        if (cancelFirst) {
          cancelP = start.cancel();
          claimP = start.claim();
        } else {
          claimP = start.claim();
          cancelP = start.cancel();
        }
        const [claim, cancel] = await Promise.all([claimP, cancelP]);

        if (claim.outcome === "claimed") {
          expect(cancel.outcome).toBe("lease-live");
          const key = `uploads/committed/${DISK}/${p.fileId}`;
          expect((await ctx.store.finalizeConfirmation(DISK, p.fileId, claim.leaseId, key)).outcome).toBe(
            "finalized"
          );
          expect(ctx.repo.getStoredDisk(DISK)!.pendingUploadCount).toBe(1);
          expect(ctx.repo.getStoredDisk(DISK)!.totalWorkingSize).toBe(1500);
        } else {
          expect(claim.outcome).toBe("not-found");
          expect(cancel.outcome).toBe("cancelled");
          expect(ctx.store.getStoredFile(DISK, p.fileId)).toBeUndefined();
          expect(ctx.repo.getStoredDisk(DISK)!.pendingUploadCount).toBe(1);
          expect(ctx.repo.getStoredDisk(DISK)!.totalWorkingSize).toBe(500);
        }
        assertInvariants(ctx);
      }),
      RUNS
    );
  });

  it("many cancels and claims at once: counters are released exactly once", async () => {
    await fc.assert(
      fc.asyncProperty(fc.integer(), async (seed) => {
        const ctx = await setup(seed);
        const keep = ctx.photo(500);
        const p = ctx.photo(1000);
        await ctx.store.reservePhotoUpload(DISK, HASH, keep, 0);
        await ctx.store.reservePhotoUpload(DISK, HASH, p, 0);
        const ops: Promise<{ outcome: string }>[] = [];
        for (let i = 0; i < 5; i++) {
          ops.push(ctx.store.cancelPendingUpload(DISK, HASH, p.fileId));
          ops.push(ctx.store.claimConfirmation(DISK, HASH, p.fileId));
        }
        const results = await Promise.all(ops);
        const cancelled = count(results, "cancelled");
        const claimed = count(results, "claimed");
        expect(cancelled).toBeLessThanOrEqual(1);
        expect(claimed).toBeLessThanOrEqual(1);
        expect(cancelled + claimed).toBe(1); // never both a release and a lease, never neither
        const disk = ctx.repo.getStoredDisk(DISK)!;
        expect(disk.activeItemCount).toBe(cancelled === 1 ? 1 : 2);
        assertInvariants(ctx);
      }),
      RUNS
    );
  });
});

describe("claim racing the Deleting_Marker", () => {
  it("a claim either wins before the marker (and may still finalize) or finds nothing", async () => {
    await fc.assert(
      fc.asyncProperty(fc.integer(), async (seed) => {
        const ctx = await setup(seed);
        const p = ctx.photo(1000);
        await ctx.store.reservePhotoUpload(DISK, HASH, p, 0);
        const [claim, started] = await Promise.all([
          ctx.store.claimConfirmation(DISK, HASH, p.fileId),
          ctx.store.startDiskDeletion(DISK, HASH),
        ]);
        expect(started).toBe(true);
        expect(ctx.repo.getStoredDisk(DISK)!.deleting).toBe(true);
        const stored = ctx.store.getStoredFile(DISK, p.fileId)!;
        if (claim.outcome === "claimed") {
          // Lease taken before the marker: finalize is exempt from the marker and succeeds.
          expect(stored.confirmLeaseId).toBe(claim.leaseId);
          const key = `uploads/committed/${DISK}/${p.fileId}`;
          expect((await ctx.store.finalizeConfirmation(DISK, p.fileId, claim.leaseId, key)).outcome).toBe(
            "finalized"
          );
        } else {
          // Marker first: no lease may exist, and later claims also fail.
          expect(claim.outcome).toBe("not-found");
          expect(stored.confirmLeaseId).toBeUndefined();
        }
        // After the marker, no new claim can ever succeed.
        expect((await ctx.store.claimConfirmation(DISK, HASH, p.fileId)).outcome).toBe("not-found");
        assertInvariants(ctx);
      }),
      RUNS
    );
  });
});

describe("note edit racing remove", () => {
  it("exactly one of edit and remove wins on the same note; activeItemCount matches the live set", async () => {
    await fc.assert(
      fc.asyncProperty(fc.integer(), async (seed) => {
        const ctx = await setup(seed);
        const n = ctx.note();
        await ctx.store.createNoteOrLink(DISK, HASH, n, 0);
        const edit = ctx.store.editNoteOrLink(
          DISK,
          HASH,
          n.fileId,
          { newFileId: ctx.id("n"), type: "note", text: "edited" },
          0
        );
        const remove = ctx.store.removeFile(DISK, HASH, n.fileId, 0);
        const [e, r] = await Promise.all([edit, remove]);
        const editWon = e.outcome === "created";
        const removeWon = r.outcome === "removed";
        expect(editWon).not.toBe(removeWon);
        expect(editWon ? r.outcome : e.outcome).toBe("not-found");
        expect(ctx.repo.getStoredDisk(DISK)!.activeItemCount).toBe(editWon ? 1 : 0);
        assertInvariants(ctx);
      }),
      RUNS
    );
  });

  it("repeated simultaneous removes and edits of one note leave consistent counters", async () => {
    await fc.assert(
      fc.asyncProperty(fc.integer(), async (seed) => {
        const ctx = await setup(seed);
        const n = ctx.note();
        await ctx.store.createNoteOrLink(DISK, HASH, n, 0);
        const ops: Promise<{ outcome: string }>[] = [];
        for (let i = 0; i < 4; i++) {
          ops.push(ctx.store.removeFile(DISK, HASH, n.fileId, 0));
          ops.push(
            ctx.store.editNoteOrLink(DISK, HASH, n.fileId, { newFileId: ctx.id("n"), type: "note", text: "x" }, 0)
          );
        }
        const results = await Promise.all(ops);
        expect(count(results, "created") + count(results, "removed")).toBe(1);
        assertInvariants(ctx);
      }),
      RUNS
    );
  });
});
