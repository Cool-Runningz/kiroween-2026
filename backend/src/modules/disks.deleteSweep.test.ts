import type { APIGatewayProxyEvent, APIGatewayProxyResult } from "aws-lambda";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { handler } from "../app";
import { DELETE_TIME_BUDGET_MS, LEASE_MS, LEASE_SAFETY_MS } from "../lib/fileConstants";
import { setFileStore, setObjectStore } from "../lib/storeProviders";
import { hashToken } from "../lib/tokens";
import { createFakeDisksRepository } from "../test/fakeDisksRepository";
import { createFakeFileStore } from "../test/fakeFileStore";
import { FakeObjectStore } from "../test/fakeObjectStore";
import { setDisksRepository } from "./disks";

/**
 * Phase 3 task 12.3: core tests for the resumable disk-delete sweep, going through the real
 * app handler so thrown store errors surface as the generic 500. Complements the basic
 * examples in disks.saveDelete.test.ts.
 * Validates: Requirements 10.1, 10.2, 10.4, 10.7, 10.12, 10.14, 10.16, 16.6, 16.15
 *
 * Time: the sweep reads Date.now() directly (no injected clock), so time-based tests replace
 * Date.now with a settable value.
 */

const repo = createFakeDisksRepository();
const files = createFakeFileStore(repo);
let objects = new FakeObjectStore();
let consoleError: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  repo.reset();
  files.reset();
  objects = new FakeObjectStore();
  setDisksRepository(repo);
  setFileStore(files);
  setObjectStore(objects);
  consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
  setDisksRepository(null);
  setFileStore(null);
  setObjectStore(null);
});

const META = { name: "Mixtape", creatorLabel: "Alex", colors: ["classic-gray"], labelStyle: "handwritten" };

function call(method: string, path: string, token?: string, body?: unknown): Promise<APIGatewayProxyResult> {
  const headers: Record<string, string> = {};
  if (token !== undefined) headers.Authorization = `Bearer ${token}`;
  return handler({
    httpMethod: method,
    path,
    headers,
    body: body === undefined ? null : JSON.stringify(body),
  } as unknown as APIGatewayProxyEvent);
}

const parse = (res: APIGatewayProxyResult) => JSON.parse(res.body) as Record<string, unknown>;
const del = (token: string, diskId: string) => call("DELETE", `/disks/${diskId}`, token);

async function createDisk(token?: string) {
  const res = await call("POST", "/disks", token, META);
  expect(res.statusCode).toBe(201);
  const body = parse(res);
  return { diskId: body.diskId as string, token: (token ?? body.managementToken) as string };
}

const BYTES = Buffer.from("x");

/** Reserves a photo item (key uploads/pending/...) and seeds its pending object. */
async function addPendingPhoto(token: string, diskId: string, fileId: string) {
  const out = await files.reservePhotoUpload(
    diskId,
    hashToken(token),
    { fileId, fileName: "a.png", mimeType: "image/png", sizeBytes: 10 },
    0,
  );
  expect(out.outcome).toBe("created");
  objects.seedObject(`uploads/pending/${diskId}/${fileId}`, BYTES, "image/png");
}

/** Reserves a photo item and makes it committed, with its object at the committed key. */
async function addCommittedPhoto(token: string, diskId: string, fileId: string) {
  await addPendingPhoto(token, diskId, fileId);
  const claim = await files.claimConfirmation(diskId, hashToken(token), fileId);
  if (claim.outcome !== "claimed") throw new Error("claim failed");
  const key = `uploads/committed/${diskId}/${fileId}`;
  objects.seedObject(key, BYTES, "image/png");
  objects.seedObject(`uploads/pending/${diskId}/${fileId}`, BYTES, "image/png");
  expect((await files.finalizeConfirmation(diskId, fileId, claim.leaseId, key)).outcome).toBe("finalized");
}

/** Wraps deleteObjects so keys in `stuck` are reported failed (and stay stored). Returns the spy. */
function stickyDelete(stuck: Set<string>) {
  const original = objects.deleteObjects.bind(objects);
  return vi.spyOn(objects, "deleteObjects").mockImplementation(async (keys: string[]) => {
    const stuckHere = keys.filter((k) => stuck.has(k));
    const { failedKeys } = await original(keys.filter((k) => !stuck.has(k)));
    return { failedKeys: [...stuckHere, ...failedKeys] };
  });
}

/** Replaces Date.now with a settable clock. */
function freezeClock(start: number) {
  const clock = { t: start };
  vi.spyOn(Date, "now").mockImplementation(() => clock.t);
  files.setNow(start);
  return clock;
}

const retryAfter = (res: APIGatewayProxyResult) => Number(res.headers?.["Retry-After"]);

describe("marker first, and a deleting disk is invisible", () => {
  it("sets the marker before any other work; other routes return the nonexistent-disk 404", async () => {
    const { token, diskId } = await createDisk();
    await addPendingPhoto(token, diskId, "f1");
    const missing = await call("GET", "/disks/11111111-1111-4111-8111-111111111111", token);

    // The first step after the marker fails, so only the marker has been written.
    vi.spyOn(files, "listAllFileItemsForDelete").mockRejectedValueOnce(new Error("boom"));
    expect((await del(token, diskId)).statusCode).toBe(500);
    expect(repo.getStoredDisk(diskId)?.deleting).toBe(true);

    const attempts: APIGatewayProxyResult[] = [
      await call("GET", `/disks/${diskId}`, token),
      await call("PUT", `/disks/${diskId}`, token, META),
      await call("POST", `/disks/${diskId}/save`, token, { expectedGeneration: 0 }),
      await call("GET", `/disks/${diskId}/files`, token),
      await call("POST", `/disks/${diskId}/files`, token, { type: "note", text: "hi", expectedGeneration: 0 }),
      await call("POST", `/disks/${diskId}/files/uploads`, token, {
        fileName: "b.png",
        mimeType: "image/png",
        sizeBytes: 5,
        expectedGeneration: 0,
      }),
      await call("DELETE", `/disks/${diskId}/files/f1`, token, { expectedGeneration: 0 }),
    ];
    for (const res of attempts) {
      expect(res.statusCode).toBe(404);
      expect(res.body).toBe(missing.body);
    }
    const list = await call("GET", "/disks", token);
    expect(parse(list)).toEqual({ disks: [] });
    // Nothing was reserved or removed by those attempts.
    expect(files.getAllFiles(diskId)).toHaveLength(1);
  });

  it("returns 404 and deletes nothing for another identity, and for an unknown disk", async () => {
    const owner = await createDisk();
    const intruder = await createDisk();
    await addCommittedPhoto(owner.token, owner.diskId, "f1");

    expect((await del(intruder.token, owner.diskId)).statusCode).toBe(404);
    expect((await del(owner.token, "11111111-1111-4111-8111-111111111111")).statusCode).toBe(404);
    expect(repo.getStoredDisk(owner.diskId)?.deleting).toBeUndefined();
    expect(files.getAllFiles(owner.diskId)).toHaveLength(1);
    expect(objects.allKeys()).toHaveLength(2);
  });
});

describe("pagination and batching", () => {
  it("follows every S3 list page under both prefixes", async () => {
    const { token, diskId } = await createDisk();
    for (let i = 0; i < 10; i++) objects.seedObject(`uploads/committed/${diskId}/c${i}`, BYTES, "image/png");
    for (let i = 0; i < 8; i++) objects.seedObject(`uploads/pending/${diskId}/p${i}`, BYTES, "image/png");
    objects.setPageSize(3);

    const res = await del(token, diskId);

    expect(res.statusCode).toBe(200);
    expect(objects.allKeys()).toEqual([]);
    // ceil(10/3) + ceil(8/3) pages for the two sweep listings, plus the final (empty) listing.
    expect(objects.listPageCount).toBeGreaterThanOrEqual(4 + 3 + 1);
  });

  it("sends S3 deletes in batches of at most 1000 keys and removes all 2,503 objects", async () => {
    const { token, diskId } = await createDisk();
    for (let i = 0; i < 2500; i++) objects.seedObject(`uploads/committed/${diskId}/k${i}`, BYTES, "image/png");
    await addPendingPhoto(token, diskId, "f1");
    objects.seedObject(`uploads/pending/${diskId}/orphan1`, BYTES, "image/png");
    objects.seedObject(`uploads/pending/${diskId}/orphan2`, BYTES, "image/png");
    const spy = vi.spyOn(objects, "deleteObjects");

    const res = await del(token, diskId);

    expect(res.statusCode).toBe(200);
    const sizes = spy.mock.calls.map(([keys]) => keys.length);
    expect(sizes.every((n) => n >= 1 && n <= 1000)).toBe(true);
    expect(sizes.reduce((a, b) => a + b, 0)).toBe(2503);
    expect(sizes).toEqual([1000, 1000, 503]);
    expect(objects.allKeys()).toEqual([]);
  });

  it("deletes File_Items 25 at a time (130 items)", async () => {
    const { token, diskId } = await createDisk();
    for (let i = 0; i < 100; i++) await addPendingPhoto(token, diskId, `a${i}`);
    repo.setActiveItemCount(diskId, 0); // lets the fake exceed the 100-item limit for this test
    for (let i = 0; i < 30; i++) await addPendingPhoto(token, diskId, `b${i}`);
    expect(files.getAllFiles(diskId)).toHaveLength(130);
    const spy = vi.spyOn(files, "deleteFileItems");

    const res = await del(token, diskId);

    expect(res.statusCode).toBe(200);
    expect(spy.mock.calls.map(([, ids]) => ids.length)).toEqual([25, 25, 25, 25, 25, 5]);
    expect(files.getAllFiles(diskId)).toHaveLength(0);
    expect(objects.allKeys()).toEqual([]);
  });
});

describe("failures keep the marker and remaining data, and a repeat completes", () => {
  type Step = { name: string; arm: (diskId: string) => void | (() => void) };

  const steps: Step[] = [
    {
      name: "listing the File_Items",
      arm: () => void vi.spyOn(files, "listAllFileItemsForDelete").mockRejectedValueOnce(new Error("boom")),
    },
    {
      name: "the S3 listing",
      arm: () => void vi.spyOn(objects, "listByPrefix").mockRejectedValueOnce(new Error("boom")),
    },
    {
      name: "a thrown DeleteObjects call",
      arm: () => void vi.spyOn(objects, "deleteObjects").mockRejectedValueOnce(new Error("boom")),
    },
    {
      name: "a per-key DeleteObjects failure",
      arm: (diskId) => {
        const stuck = new Set([`uploads/committed/${diskId}/f1`]);
        stickyDelete(stuck);
        return () => stuck.clear(); // heal before the repeat
      },
    },
    {
      name: "deleting File_Items",
      arm: () => void vi.spyOn(files, "deleteFileItems").mockRejectedValueOnce(new Error("boom")),
    },
    {
      name: "the final committed listing",
      arm: () => {
        const original = objects.listByPrefix.bind(objects);
        let calls = 0;
        vi.spyOn(objects, "listByPrefix").mockImplementation(async (prefix: string) => {
          calls += 1;
          if (calls === 3) throw new Error("boom"); // committed, pending, then the final listing
          return original(prefix);
        });
      },
    },
    {
      name: "removing the Disk_Item",
      arm: () => void vi.spyOn(files, "finishDiskDeletion").mockRejectedValueOnce(new Error("boom")),
    },
  ];

  for (const step of steps) {
    it(`a failure in ${step.name} returns 500, keeps the marker and Disk_Item, and a repeat completes`, async () => {
      const { token, diskId } = await createDisk();
      const other = await createDisk(token);
      await addCommittedPhoto(token, diskId, "f1");
      await addPendingPhoto(token, diskId, "f2");
      objects.seedObject(`uploads/committed/${diskId}/orphan`, BYTES, "image/png");
      await addCommittedPhoto(token, other.diskId, "keep");
      const otherKeys = objects.allKeys().filter((k) => k.includes(other.diskId));

      const heal = step.arm(diskId);
      const failed = await del(token, diskId);

      expect(failed.statusCode).toBe(500);
      expect(parse(failed)).toMatchObject({ code: "INTERNAL_ERROR" });
      expect(repo.getStoredDisk(diskId)?.deleting).toBe(true);
      expect(repo.hasIdentity(hashToken(token))).toBe(true);
      // No log line carries a key, token or URL: only the error name is logged.
      for (const call of consoleError.mock.calls) {
        expect(JSON.stringify(call)).not.toContain(diskId);
        expect(JSON.stringify(call)).not.toContain(token);
      }

      if (heal) heal();
      const retry = await del(token, diskId);

      expect(retry.statusCode).toBe(200);
      expect(parse(retry)).toEqual({ diskId });
      expect(repo.getStoredDisk(diskId)).toBeUndefined();
      expect(files.getAllFiles(diskId)).toHaveLength(0);
      expect(objects.allKeys().filter((k) => k.includes(diskId))).toEqual([]);
      expect(repo.hasIdentity(hashToken(token))).toBe(true);
      // The other disk is untouched.
      expect(repo.getStoredDisk(other.diskId)?.deleting).toBeUndefined();
      expect(files.getAllFiles(other.diskId)).toHaveLength(1);
      expect(objects.allKeys().filter((k) => k.includes(other.diskId))).toEqual(otherKeys);
      expect((await del(token, diskId)).statusCode).toBe(404);
    });
  }

  it("per-key failure in a later batch keeps File_Items and the Disk_Item, then heals", async () => {
    const { token, diskId } = await createDisk();
    await addCommittedPhoto(token, diskId, "f1");
    for (let i = 0; i < 1500; i++) objects.seedObject(`uploads/committed/${diskId}/k${i}`, BYTES, "image/png");
    const stuckKey = `uploads/committed/${diskId}/k1499`;
    const stuck = new Set([stuckKey]);
    stickyDelete(stuck);

    const failed = await del(token, diskId);

    expect(failed.statusCode).toBe(500);
    expect(objects.has(stuckKey)).toBe(true);
    expect(files.getAllFiles(diskId)).toHaveLength(1); // File_Items are only deleted after the S3 sweep
    expect(repo.getStoredDisk(diskId)?.deleting).toBe(true);

    stuck.clear();
    expect((await del(token, diskId)).statusCode).toBe(200);
    expect(objects.allKeys()).toEqual([]);
    expect(repo.getStoredDisk(diskId)).toBeUndefined();
  });
});

describe("leases", () => {
  async function leasedDisk() {
    const { token, diskId } = await createDisk();
    await addPendingPhoto(token, diskId, "f1");
    await addPendingPhoto(token, diskId, "f2");
    const clock = freezeClock(1_000_000);
    expect((await files.claimConfirmation(diskId, hashToken(token), "f1")).outcome).toBe("claimed");
    const leaseUntil = files.getStoredFile(diskId, "f1")!.confirmLeaseUntil!;
    expect(leaseUntil).toBe(1_000_000 + LEASE_MS);
    return { token, diskId, clock, leaseUntil };
  }

  it("a live lease returns 409 OPERATION_IN_PROGRESS with Retry-After and deletes nothing", async () => {
    const { token, diskId, clock, leaseUntil } = await leasedDisk();
    clock.t = leaseUntil - 1000;
    const spy = vi.spyOn(objects, "deleteObjects");

    const res = await del(token, diskId);

    expect(res.statusCode).toBe(409);
    expect(parse(res).code).toBe("OPERATION_IN_PROGRESS");
    expect(retryAfter(res)).toBe(6); // 1 s to lease end + 5 s safety margin
    expect(spy).not.toHaveBeenCalled();
    expect(files.getAllFiles(diskId)).toHaveLength(2);
    expect(objects.allKeys()).toHaveLength(2);
    expect(repo.getStoredDisk(diskId)?.deleting).toBe(true);
  });

  it("the lease stays live through lease end plus the safety margin, and the sweep may run from then on", async () => {
    const { token, diskId, clock, leaseUntil } = await leasedDisk();

    clock.t = leaseUntil + LEASE_SAFETY_MS - 1;
    const stillLive = await del(token, diskId);
    expect(stillLive.statusCode).toBe(409);
    expect(retryAfter(stillLive)).toBe(1);
    expect(files.getAllFiles(diskId)).toHaveLength(2);

    clock.t = leaseUntil + LEASE_SAFETY_MS;
    const done = await del(token, diskId);
    expect(done.statusCode).toBe(200);
    expect(files.getAllFiles(diskId)).toHaveLength(0);
    expect(objects.allKeys()).toEqual([]);
    expect(repo.getStoredDisk(diskId)).toBeUndefined();
  });

  it("uses the longest remaining wait across several live leases", async () => {
    const { token, diskId, clock, leaseUntil } = await leasedDisk();
    clock.t = leaseUntil + 2000; // second claim gets a lease ending 2 s later than the first
    files.setNow(clock.t);
    expect((await files.claimConfirmation(diskId, hashToken(token), "f2")).outcome).toBe("claimed");
    clock.t = leaseUntil + 3000;

    const res = await del(token, diskId);

    expect(res.statusCode).toBe(409);
    // f2's lease ends at leaseUntil + 2000 + LEASE_MS; wait = that + safety - now.
    expect(retryAfter(res)).toBe(Math.ceil((2000 + LEASE_MS + LEASE_SAFETY_MS - 3000) / 1000));
  });
});

describe("time budget", () => {
  it("returns the retryable 409 when the budget runs out between S3 batches, then resumes", async () => {
    const { token, diskId } = await createDisk();
    await addPendingPhoto(token, diskId, "f1");
    for (let i = 0; i < 2500; i++) objects.seedObject(`uploads/committed/${diskId}/k${i}`, BYTES, "image/png");
    const clock = freezeClock(5_000_000);
    const original = objects.deleteObjects.bind(objects);
    let calls = 0;
    vi.spyOn(objects, "deleteObjects").mockImplementation(async (keys: string[]) => {
      const result = await original(keys);
      calls += 1;
      if (calls === 1) clock.t += DELETE_TIME_BUDGET_MS; // first batch used the whole budget
      return result;
    });

    const res = await del(token, diskId);

    expect(res.statusCode).toBe(409);
    expect(parse(res).code).toBe("OPERATION_IN_PROGRESS");
    expect(retryAfter(res)).toBeGreaterThan(0);
    expect(calls).toBe(1);
    expect(objects.allKeys()).toHaveLength(2501 - 1000);
    expect(files.getAllFiles(diskId)).toHaveLength(1);
    expect(repo.getStoredDisk(diskId)?.deleting).toBe(true);

    const retry = await del(token, diskId); // a fresh invocation gets a fresh budget
    expect(retry.statusCode).toBe(200);
    expect(objects.allKeys()).toEqual([]);
    expect(repo.getStoredDisk(diskId)).toBeUndefined();
  });

  it("returns the retryable 409 when the budget is spent before the S3 sweep starts", async () => {
    const { token, diskId } = await createDisk();
    await addCommittedPhoto(token, diskId, "f1");
    const clock = freezeClock(5_000_000);
    const original = files.listAllFileItemsForDelete.bind(files);
    vi.spyOn(files, "listAllFileItemsForDelete").mockImplementationOnce(async (id: string) => {
      const items = await original(id);
      clock.t += DELETE_TIME_BUDGET_MS;
      return items;
    });

    const res = await del(token, diskId);

    expect(res.statusCode).toBe(409);
    expect(parse(res).code).toBe("OPERATION_IN_PROGRESS");
    expect(objects.allKeys()).toHaveLength(2);
    expect(files.getAllFiles(diskId)).toHaveLength(1);
    expect((await del(token, diskId)).statusCode).toBe(200);
  });

  it("returns the retryable 409 between File_Item batches and keeps the rest of the items", async () => {
    const { token, diskId } = await createDisk();
    for (let i = 0; i < 60; i++) await addPendingPhoto(token, diskId, `a${i}`);
    const clock = freezeClock(5_000_000);
    const original = files.deleteFileItems.bind(files);
    let calls = 0;
    vi.spyOn(files, "deleteFileItems").mockImplementation(async (id: string, ids: string[]) => {
      await original(id, ids);
      calls += 1;
      if (calls === 1) clock.t += DELETE_TIME_BUDGET_MS;
    });

    const res = await del(token, diskId);

    expect(res.statusCode).toBe(409);
    expect(parse(res).code).toBe("OPERATION_IN_PROGRESS");
    expect(calls).toBe(1);
    expect(files.getAllFiles(diskId)).toHaveLength(35);
    expect(repo.getStoredDisk(diskId)?.deleting).toBe(true);
    expect((await del(token, diskId)).statusCode).toBe(200);
    expect(files.getAllFiles(diskId)).toHaveLength(0);
  });

  it("returns the retryable 409 from the final-listing loop without removing the Disk_Item", async () => {
    const { token, diskId } = await createDisk();
    const clock = freezeClock(5_000_000);
    const original = objects.listByPrefix.bind(objects);
    let calls = 0;
    vi.spyOn(objects, "listByPrefix").mockImplementation(async (prefix: string) => {
      calls += 1;
      if (calls === 3) {
        // A late object lands after the sweep, and the budget is gone when it is found.
        objects.seedObject(`uploads/committed/${diskId}/late`, BYTES, "image/png");
        const found = await original(prefix);
        clock.t += DELETE_TIME_BUDGET_MS;
        return found;
      }
      return original(prefix);
    });

    const res = await del(token, diskId);

    expect(res.statusCode).toBe(409);
    expect(parse(res).code).toBe("OPERATION_IN_PROGRESS");
    expect(objects.has(`uploads/committed/${diskId}/late`)).toBe(true);
    expect(repo.getStoredDisk(diskId)?.deleting).toBe(true);
  });
});

describe("final committed-prefix check and ordering", () => {
  it("repeats the final listing and deletion while objects keep appearing, then removes the Disk_Item", async () => {
    const { token, diskId } = await createDisk();
    await addCommittedPhoto(token, diskId, "f1");
    const original = objects.listByPrefix.bind(objects);
    let calls = 0;
    const prefix = `uploads/committed/${diskId}/`;
    vi.spyOn(objects, "listByPrefix").mockImplementation(async (p: string) => {
      calls += 1;
      // Calls: 1 committed, 2 pending (late2 lands), 3 final finds it, 4 final again (late4 lands), 5 empty.
      if (calls === 2 || calls === 4) objects.seedObject(`${prefix}late${calls}`, BYTES, "image/png");
      return original(p);
    });

    const res = await del(token, diskId);

    expect(res.statusCode).toBe(200);
    expect(calls).toBe(5); // 3 and 4 found objects; 5 was empty
    expect(objects.allKeys()).toEqual([]);
    expect(repo.getStoredDisk(diskId)).toBeUndefined();
  });

  it("never removes the Disk_Item while the final listing still returns keys", async () => {
    const { token, diskId } = await createDisk();
    const stuckKey = `uploads/committed/${diskId}/late`;
    const original = objects.listByPrefix.bind(objects);
    let calls = 0;
    vi.spyOn(objects, "listByPrefix").mockImplementation(async (p: string) => {
      calls += 1;
      if (calls === 3) objects.seedObject(stuckKey, BYTES, "image/png"); // appears for the final check
      return original(p);
    });
    stickyDelete(new Set([stuckKey]));
    const finish = vi.spyOn(files, "finishDiskDeletion");

    const res = await del(token, diskId);

    expect(res.statusCode).toBe(500);
    expect(finish).not.toHaveBeenCalled();
    expect(repo.getStoredDisk(diskId)?.deleting).toBe(true);
    expect(objects.has(stuckKey)).toBe(true);
  });

  it("removes the Disk_Item last, after every object and File_Item is gone, and leaves the Identity_Item", async () => {
    const { token, diskId } = await createDisk();
    await addCommittedPhoto(token, diskId, "f1");
    await addPendingPhoto(token, diskId, "f2");
    const seenAtFinish: { files: number; objects: number; diskPresent: boolean }[] = [];
    const original = files.finishDiskDeletion.bind(files);
    vi.spyOn(files, "finishDiskDeletion").mockImplementation(async (id: string, hash: string) => {
      seenAtFinish.push({
        files: files.getAllFiles(id).length,
        objects: objects.allKeys().length,
        diskPresent: repo.getStoredDisk(id) !== undefined,
      });
      await original(id, hash);
    });

    const res = await del(token, diskId);

    expect(res.statusCode).toBe(200);
    expect(seenAtFinish).toEqual([{ files: 0, objects: 0, diskPresent: true }]);
    expect(repo.getStoredDisk(diskId)).toBeUndefined();
    expect(repo.hasIdentity(hashToken(token))).toBe(true);
  });
});
