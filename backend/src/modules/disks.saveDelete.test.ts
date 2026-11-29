import type { APIGatewayProxyEvent, APIGatewayProxyResult } from "aws-lambda";
import fc from "fast-check";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ALLOWED_COLORS, ALLOWED_LABEL_STYLES } from "../lib/diskOptions";
import { hashToken } from "../lib/tokens";
import { createFakeDisksRepository } from "../test/fakeDisksRepository";
import { createFakeFileStore } from "../test/fakeFileStore";
import { FakeObjectStore } from "../test/fakeObjectStore";
import { setFileStore, setObjectStore } from "../lib/storeProviders";
import {
  createDiskHandler,
  deleteDiskHandler,
  listDisksHandler,
  saveDiskHandler,
  setDisksRepository,
  updateDiskHandler,
} from "./disks";

const repo = createFakeDisksRepository();
const files = createFakeFileStore(repo);
let objects = new FakeObjectStore();

beforeEach(() => {
  repo.reset();
  files.reset();
  objects = new FakeObjectStore();
  setDisksRepository(repo);
  // Delete now sweeps through the file and object stores.
  setFileStore(files);
  setObjectStore(objects);
});

afterEach(() => {
  setDisksRepository(null);
  setFileStore(null);
  setObjectStore(null);
});

interface Meta {
  name: string;
  creatorLabel: string;
  colors: string[];
  labelStyle: string;
}

const baseMeta: Meta = {
  name: "Mixtape",
  creatorLabel: "Alex",
  colors: ["classic-gray"],
  labelStyle: "handwritten",
};

function event(opts: { token?: string; body?: unknown; rawBody?: string }): APIGatewayProxyEvent {
  const headers: Record<string, string> = {};
  if (opts.token !== undefined) headers.Authorization = `Bearer ${opts.token}`;
  const body =
    opts.rawBody !== undefined ? opts.rawBody : opts.body === undefined ? null : JSON.stringify(opts.body);
  return { headers, body } as unknown as APIGatewayProxyEvent;
}

const parse = (res: APIGatewayProxyResult) => JSON.parse(res.body) as Record<string, unknown>;

async function createDisk(token?: string, meta: Meta = baseMeta) {
  const res = await createDiskHandler(event({ token, body: meta }));
  expect(res.statusCode).toBe(201);
  const body = parse(res);
  return { diskId: body.diskId as string, token: (token ?? body.managementToken) as string };
}

const save = (token: string | undefined, diskId: string, expectedGeneration: unknown) =>
  saveDiskHandler(event({ token, body: { expectedGeneration } }), { diskId });
const update = (token: string, diskId: string, meta: Meta) =>
  updateDiskHandler(event({ token, body: meta }), { diskId });
const del = (token: string | undefined, diskId: string) =>
  deleteDiskHandler(event({ token }), { diskId });

const NOT_FOUND = { error: "Not found", code: "NOT_FOUND" };

const metaArb: fc.Arbitrary<Meta> = fc.record({
  name: fc.stringMatching(/^[A-Za-z0-9]{1,20}$/),
  creatorLabel: fc.stringMatching(/^[A-Za-z0-9]{0,20}$/),
  colors: fc.uniqueArray(fc.constantFrom(...ALLOWED_COLORS), { minLength: 1, maxLength: 4 }),
  labelStyle: fc.constantFrom(...ALLOWED_LABEL_STYLES),
});

describe("save handler examples", () => {
  it("returns 409 STALE_WRITE for a stale generation and leaves the disk unchanged", async () => {
    const { token, diskId } = await createDisk();
    await update(token, diskId, { ...baseMeta, name: "Edited" });
    const before = repo.getStoredDisk(diskId);

    const res = await save(token, diskId, 5);

    expect(res.statusCode).toBe(409);
    expect(parse(res).code).toBe("STALE_WRITE");
    expect(repo.getStoredDisk(diskId)).toEqual(before);
  });

  it("returns 409 UPLOADS_IN_FLIGHT when uploads are pending and leaves the disk unchanged", async () => {
    const { token, diskId } = await createDisk();
    repo.setPendingUploadCount(diskId, 2);
    await update(token, diskId, { ...baseMeta, name: "Edited" });
    const before = repo.getStoredDisk(diskId);

    const res = await save(token, diskId, 0);

    expect(res.statusCode).toBe(409);
    expect(parse(res).code).toBe("UPLOADS_IN_FLIGHT");
    expect(repo.getStoredDisk(diskId)).toEqual(before);
  });

  it("returns 404 when the repository reports not-found for a well-formed missing id", async () => {
    const { token } = await createDisk();
    const res = await save(token, "11111111-1111-4111-8111-111111111111", 0);
    expect(res.statusCode).toBe(404);
    expect(parse(res)).toEqual(NOT_FOUND);
  });

  it("returns 400 VALIDATION_ERROR for a bad expectedGeneration", async () => {
    const { token, diskId } = await createDisk();
    const res = await save(token, diskId, -1);
    expect(res.statusCode).toBe(400);
    expect(parse(res).code).toBe("VALIDATION_ERROR");
    expect(repo.getStoredDisk(diskId)?.publishedGeneration).toBe(0);
  });

  it("returns 200 with the Public_Disk and increments the generation on success", async () => {
    const { token, diskId } = await createDisk();
    const res = await save(token, diskId, 0);
    expect(res.statusCode).toBe(200);
    const body = parse(res);
    expect(body.publishedGeneration).toBe(1);
    expect(body.savedAt).toBeTypeOf("string");
    expect(body).not.toHaveProperty("draft");
    expect(body).not.toHaveProperty("GSI1PK");
  });
});

describe("delete handler examples", () => {
  it("returns 200 { diskId } then 404 on a repeat delete", async () => {
    const { token, diskId } = await createDisk();
    const first = await del(token, diskId);
    expect(first.statusCode).toBe(200);
    expect(parse(first)).toEqual({ diskId });

    const second = await del(token, diskId);
    expect(second.statusCode).toBe(404);
    expect(parse(second)).toEqual(NOT_FOUND);
  });

  it("deleting the last disk keeps the Identity_Item and lists an empty array even when the fake list returns empty", async () => {
    const { token, diskId } = await createDisk();
    const tokenHash = hashToken(token);

    expect((await del(token, diskId)).statusCode).toBe(200);
    expect(repo.hasIdentity(tokenHash)).toBe(true);
    expect(repo.getAllDisks()).toHaveLength(0);

    repo.forceList([]);
    const res = await listDisksHandler(event({ token }));
    expect(res.statusCode).toBe(200);
    expect(parse(res)).toEqual({ disks: [] });
  });

  it("returns 404 for a non-UUID diskId", async () => {
    const { token } = await createDisk();
    const res = await del(token, "not-a-uuid");
    expect(res.statusCode).toBe(404);
    expect(parse(res)).toEqual(NOT_FOUND);
  });

  const reserve = async (token: string, diskId: string, fileId: string) => {
    const out = await files.reservePhotoUpload(
      diskId,
      hashToken(token),
      { fileId, fileName: "a.png", mimeType: "image/png", sizeBytes: 10 },
      0,
    );
    expect(out.outcome).toBe("created");
  };

  it("removes File_Items and every object under both prefixes, including orphans, and spares other disks", async () => {
    const { token, diskId } = await createDisk();
    const other = await createDisk();
    await reserve(token, diskId, "f1");
    const bytes = Buffer.from("x");
    objects.seedObject(`uploads/pending/${diskId}/f1`, bytes, "image/png");
    objects.seedObject(`uploads/committed/${diskId}/orphan`, bytes, "image/png");
    objects.seedObject(`uploads/pending/${other.diskId}/keep`, bytes, "image/png");

    const res = await del(token, diskId);
    expect(res.statusCode).toBe(200);
    expect(parse(res)).toEqual({ diskId });
    expect(objects.allKeys()).toEqual([`uploads/pending/${other.diskId}/keep`]);
    expect(files.getAllFiles(diskId)).toHaveLength(0);
    expect(repo.getStoredDisk(diskId)).toBeUndefined();
    expect(repo.hasIdentity(hashToken(token))).toBe(true);
  });

  it("returns a retryable 409 with Retry-After while a lease is live and leaves everything in place", async () => {
    const { token, diskId } = await createDisk();
    await reserve(token, diskId, "f1");
    objects.seedObject(`uploads/pending/${diskId}/f1`, Buffer.from("x"), "image/png");
    expect((await files.claimConfirmation(diskId, hashToken(token), "f1")).outcome).toBe("claimed");

    const res = await del(token, diskId);
    expect(res.statusCode).toBe(409);
    expect(parse(res).code).toBe("OPERATION_IN_PROGRESS");
    expect(Number(res.headers?.["Retry-After"])).toBeGreaterThan(0);
    expect(repo.getStoredDisk(diskId)?.deleting).toBe(true);
    expect(files.getAllFiles(diskId)).toHaveLength(1);
    expect(objects.allKeys()).toHaveLength(1);
  });

  it("returns 500 and keeps the marker and Disk_Item when an object fails to delete, then completes on repeat", async () => {
    const { token, diskId } = await createDisk();
    const key = `uploads/committed/${diskId}/stuck`;
    objects.seedObject(key, Buffer.from("x"), "image/png");
    objects.forceDeleteFailure([key]);

    const failed = await del(token, diskId);
    expect(failed.statusCode).toBe(500);
    expect(repo.getStoredDisk(diskId)?.deleting).toBe(true);
    expect(objects.allKeys()).toEqual([key]);

    // The fault clears (reset also empties the fake bucket), and a repeat DELETE completes.
    objects.reset();
    const retry = await del(token, diskId);
    expect(retry.statusCode).toBe(200);
    expect(repo.getStoredDisk(diskId)).toBeUndefined();
  });
});

describe("authentication on save and delete", () => {
  it("returns an identical generic 401 for missing, malformed, and unknown tokens", async () => {
    const { diskId } = await createDisk();
    const unknown = "A".repeat(43);
    const results = [
      await save(undefined, diskId, 0),
      await save("short", diskId, 0),
      await save(unknown, diskId, 0),
      await del(undefined, diskId),
      await del("short", diskId),
      await del(unknown, diskId),
    ];
    for (const res of results) {
      expect(res.statusCode).toBe(401);
      expect(res.body).toBe(results[0].body);
    }
    expect(repo.getStoredDisk(diskId)?.publishedGeneration).toBe(0);
  });

  it("Property 13 (handler level): an identity with zero disks gets 200 and an empty list; an unknown hash gets 401", async () => {
    const { token } = await createDisk();
    const { diskId } = await createDisk(token);
    // Remove both disks via the handler.
    const all = repo.getAllDisks().map((d) => d.diskId);
    for (const id of all) expect((await del(token, id)).statusCode).toBe(200);
    expect(all).toContain(diskId);

    const list = await listDisksHandler(event({ token }));
    expect(list.statusCode).toBe(200);
    expect(parse(list)).toEqual({ disks: [] });

    const unknown = await listDisksHandler(event({ token: "B".repeat(43) }));
    expect(unknown.statusCode).toBe(401);
  });
});

describe("Property 8: Save succeeds exactly when generation and upload count agree, and is otherwise a no-op", () => {
  /** Validates: Requirements 9.1, 9.2, 9.5, 9.6, 9.10, 19.5, 19.6 */
  it("holds for arbitrary expected generations and pending counts", async () => {
    await fc.assert(
      fc.asyncProperty(fc.integer({ min: 0, max: 5 }), fc.integer({ min: 0, max: 3 }), async (expected, pending) => {
        repo.reset();
        const { token, diskId } = await createDisk();
        repo.setPendingUploadCount(diskId, pending);
        const before = repo.getStoredDisk(diskId)!;

        const res = await save(token, diskId, expected);
        const after = repo.getStoredDisk(diskId)!;

        if (expected === 0 && pending === 0) {
          expect(res.statusCode).toBe(200);
          expect(after.publishedGeneration).toBe(1);
        } else {
          expect(res.statusCode).toBe(409);
          expect(parse(res).code).toBe(expected !== 0 ? "STALE_WRITE" : "UPLOADS_IN_FLIGHT");
          expect(after).toEqual(before);
        }
      }),
      { numRuns: 40 },
    );
  });
});

describe("Property 9: Save publishes the draft", () => {
  /** Validates: Requirements 9.2, 9.4, 19.11 */
  it("copies the draft into the published fields and increments the generation", async () => {
    await fc.assert(
      fc.asyncProperty(metaArb, async (meta) => {
        repo.reset();
        const { token, diskId } = await createDisk();
        await update(token, diskId, meta);
        expect(repo.getStoredDisk(diskId)?.name).toBe(baseMeta.name); // not yet published

        const res = await save(token, diskId, 0);
        expect(res.statusCode).toBe(200);
        const stored = repo.getStoredDisk(diskId)!;
        expect(stored.publishedGeneration).toBe(1);
        expect({
          name: stored.name,
          creatorLabel: stored.creatorLabel,
          colors: stored.colors,
          labelStyle: stored.labelStyle,
        }).toEqual(meta);
        expect(stored.draft).toEqual(meta);
        expect(parse(res)).toMatchObject(meta);
      }),
      { numRuns: 30 },
    );
  });
});

describe("Property 10: Published fields reflect only the most recent Save", () => {
  /** Validates: Requirements 8.2, 9.2, 19.12 */
  it("edits after the last Save do not change published fields", async () => {
    await fc.assert(
      fc.asyncProperty(metaArb, metaArb, metaArb, async (first, second, unsaved) => {
        repo.reset();
        const { token, diskId } = await createDisk();
        await update(token, diskId, first);
        expect((await save(token, diskId, 0)).statusCode).toBe(200);
        await update(token, diskId, second);
        expect((await save(token, diskId, 1)).statusCode).toBe(200);
        await update(token, diskId, unsaved);

        const stored = repo.getStoredDisk(diskId)!;
        expect(stored.publishedGeneration).toBe(2);
        expect({
          name: stored.name,
          creatorLabel: stored.creatorLabel,
          colors: stored.colors,
          labelStyle: stored.labelStyle,
        }).toEqual(second);
        expect(stored.draft).toEqual(unsaved);
      }),
      { numRuns: 25 },
    );
  });
});

describe("Property 12: Cross-tenant save and delete never succeed and never reveal existence", () => {
  /** Validates: Requirements 9.7, 10.3, 12.1, 12.2, 12.4 */
  it("returns the same 404 as a nonexistent disk and changes nothing", async () => {
    await fc.assert(
      fc.asyncProperty(fc.integer({ min: 0, max: 3 }), fc.uuid(), async (generation, otherId) => {
        repo.reset();
        const owner = await createDisk();
        const intruder = await createDisk();
        const snapshot = repo.getAllDisks();

        const crossSave = await save(intruder.token, owner.diskId, generation);
        const crossDelete = await del(intruder.token, owner.diskId);
        const missingSave = await save(intruder.token, otherId, generation);
        const missingDelete = await del(intruder.token, otherId);

        for (const res of [crossSave, crossDelete, missingSave, missingDelete]) {
          expect(res.statusCode).toBe(404);
          expect(parse(res)).toEqual(NOT_FOUND);
        }
        expect(crossSave.body).toBe(missingSave.body);
        expect(crossDelete.body).toBe(missingDelete.body);
        expect(repo.getAllDisks()).toEqual(snapshot);
      }),
      { numRuns: 25 },
    );
  });
});
