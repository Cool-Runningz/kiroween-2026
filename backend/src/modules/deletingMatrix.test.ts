import type { APIGatewayProxyEvent, APIGatewayProxyResult } from "aws-lambda";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { handler, routes } from "../app";
import { SHARE_SECRET_ENV } from "../lib/shareTokens";
import { setFileStore, setObjectStore } from "../lib/storeProviders";
import { hashToken } from "../lib/tokens";
import { createFakeDisksRepository } from "../test/fakeDisksRepository";
import { createFakeFileStore } from "../test/fakeFileStore";
import { FakeObjectStore } from "../test/fakeObjectStore";
import { setDisksRepository } from "./disks";

/**
 * Phase 3 task 13.1: one test per route for a disk whose Deleting_Marker is set, through the
 * real app handler and the fakes. Every route that targets a disk must answer the identical
 * nonexistent-disk 404 and leave all stored state unchanged. The two exemptions are DELETE
 * (resumes the sweep) and the finalize half of confirm for a lease claimed before the marker.
 * Each case also runs against an identical live twin disk, so a 404 cannot come from a
 * malformed request.
 * Validates: Requirements 10.2, 10.4, 20.1, 20.2, 20.3, 20.4, 4.9
 */

const repo = createFakeDisksRepository();
const files = createFakeFileStore(repo);
let objects = new FakeObjectStore();
let savedShareSecret: string | undefined;

beforeEach(() => {
  // The sharing routes derive links from this secret; a throwaway value, never printed.
  savedShareSecret = process.env[SHARE_SECRET_ENV];
  process.env[SHARE_SECRET_ENV] = "a1".repeat(32);
  repo.reset();
  files.reset();
  objects = new FakeObjectStore();
  setDisksRepository(repo);
  setFileStore(files);
  setObjectStore(objects);
});

afterEach(() => {
  if (savedShareSecret === undefined) delete process.env[SHARE_SECRET_ENV];
  else process.env[SHARE_SECRET_ENV] = savedShareSecret;
  vi.restoreAllMocks();
  setDisksRepository(null);
  setFileStore(null);
  setObjectStore(null);
});

const META = { name: "Mixtape", creatorLabel: "Alex", colors: ["classic-gray"], labelStyle: "handwritten" };
const MISSING_ID = "11111111-1111-4111-8111-111111111111";
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
const PHOTO_SIZE = 1000;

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

interface Fixture {
  diskId: string;
  token: string;
  pendingPhotoId: string;
  committedPhotoId: string;
  noteId: string;
  linkId: string;
}

let nextId = 0;
const uuid = () => `00000000-0000-4000-8000-${String(++nextId).padStart(12, "0")}`;

/** A disk holding a committed photo, a pending photo (object uploaded), a note and a link. */
async function seedDisk(existingToken?: string): Promise<Fixture> {
  const res = await call("POST", "/disks", existingToken, META);
  expect(res.statusCode).toBe(201);
  const body = parse(res);
  const diskId = body.diskId as string;
  const token = (existingToken ?? body.managementToken) as string;
  const tokenHash = hashToken(token);
  const photo = { fileName: "p.jpg", mimeType: "image/jpeg", sizeBytes: PHOTO_SIZE };

  const committedPhotoId = uuid();
  expect((await files.reservePhotoUpload(diskId, tokenHash, { fileId: committedPhotoId, ...photo }, 0)).outcome).toBe("created");
  const claim = await files.claimConfirmation(diskId, tokenHash, committedPhotoId);
  if (claim.outcome !== "claimed") throw new Error("claim failed");
  const committedKey = `uploads/committed/${diskId}/${committedPhotoId}`;
  objects.seedObject(committedKey, JPEG, "image/jpeg", PHOTO_SIZE);
  expect((await files.finalizeConfirmation(diskId, committedPhotoId, claim.leaseId, committedKey)).outcome).toBe("finalized");

  const pendingPhotoId = uuid();
  expect((await files.reservePhotoUpload(diskId, tokenHash, { fileId: pendingPhotoId, ...photo }, 0)).outcome).toBe("created");
  // Declared size must match the stored object for a confirm to succeed on the live twin.
  objects.seedObject(`uploads/pending/${diskId}/${pendingPhotoId}`, JPEG, "image/jpeg", PHOTO_SIZE);

  const noteId = uuid();
  expect((await files.createNoteOrLink(diskId, tokenHash, { fileId: noteId, type: "note", text: "Hello" }, 0)).outcome).toBe("created");
  const linkId = uuid();
  expect(
    (await files.createNoteOrLink(diskId, tokenHash, { fileId: linkId, type: "link", url: "https://example.com/a", label: "A" }, 0)).outcome,
  ).toBe("created");

  return { diskId, token, pendingPhotoId, committedPhotoId, noteId, linkId };
}

interface Request {
  method: string;
  path: string;
  body?: unknown;
}

interface MatrixCase {
  name: string;
  request: (f: Fixture) => Request;
  /** Status the same request gets on a live disk; never 404. */
  liveStatus: number;
}

/** One entry per registered mutation or disk-scoped read, keyed "METHOD template". */
const MATRIX: Record<string, MatrixCase[]> = {
  "GET /disks/{diskId}": [
    { name: "read disk", liveStatus: 200, request: (f) => ({ method: "GET", path: `/disks/${f.diskId}` }) },
  ],
  "PUT /disks/{diskId}": [
    {
      name: "rename",
      liveStatus: 200,
      request: (f) => ({ method: "PUT", path: `/disks/${f.diskId}`, body: { ...META, name: "Renamed" } }),
    },
    {
      name: "restyle",
      liveStatus: 200,
      request: (f) => ({
        method: "PUT",
        path: `/disks/${f.diskId}`,
        body: { ...META, colors: ["sunset-orange"], labelStyle: "typewriter" },
      }),
    },
    {
      name: "draft edit",
      liveStatus: 200,
      request: (f) => ({ method: "PUT", path: `/disks/${f.diskId}`, body: { ...META, creatorLabel: "Sam" } }),
    },
  ],
  "POST /disks/{diskId}/save": [
    {
      name: "Save",
      // The live twin has a pending upload, so Save is refused with 409, not 404.
      liveStatus: 409,
      request: (f) => ({ method: "POST", path: `/disks/${f.diskId}/save`, body: { expectedGeneration: 0 } }),
    },
  ],
  "POST /disks/{diskId}/files/uploads": [
    {
      name: "upload request",
      liveStatus: 201,
      request: (f) => ({
        method: "POST",
        path: `/disks/${f.diskId}/files/uploads`,
        body: { fileName: "n.jpg", mimeType: "image/jpeg", sizeBytes: 500 },
      }),
    },
  ],
  "POST /disks/{diskId}/files/uploads/{fileId}/retry": [
    {
      name: "retry",
      liveStatus: 200,
      request: (f) => ({ method: "POST", path: `/disks/${f.diskId}/files/uploads/${f.pendingPhotoId}/retry` }),
    },
  ],
  "POST /disks/{diskId}/files/uploads/{fileId}/confirm": [
    {
      name: "confirm (claim step)",
      liveStatus: 200,
      request: (f) => ({ method: "POST", path: `/disks/${f.diskId}/files/uploads/${f.pendingPhotoId}/confirm` }),
    },
  ],
  "POST /disks/{diskId}/files/uploads/{fileId}/cancel": [
    {
      name: "cancel",
      liveStatus: 200,
      request: (f) => ({ method: "POST", path: `/disks/${f.diskId}/files/uploads/${f.pendingPhotoId}/cancel` }),
    },
  ],
  "GET /disks/{diskId}/files": [
    { name: "list files", liveStatus: 200, request: (f) => ({ method: "GET", path: `/disks/${f.diskId}/files` }) },
  ],
  "POST /disks/{diskId}/files": [
    {
      name: "note create",
      liveStatus: 201,
      request: (f) => ({ method: "POST", path: `/disks/${f.diskId}/files`, body: { type: "note", text: "New note" } }),
    },
    {
      name: "link create",
      liveStatus: 201,
      request: (f) => ({
        method: "POST",
        path: `/disks/${f.diskId}/files`,
        body: { type: "link", url: "https://example.org/b", label: "B" },
      }),
    },
  ],
  "PUT /disks/{diskId}/files/{fileId}": [
    {
      name: "note edit",
      liveStatus: 200,
      request: (f) => ({ method: "PUT", path: `/disks/${f.diskId}/files/${f.noteId}`, body: { text: "Edited" } }),
    },
    {
      name: "link edit",
      liveStatus: 200,
      request: (f) => ({
        method: "PUT",
        path: `/disks/${f.diskId}/files/${f.linkId}`,
        body: { url: "https://example.org/c", label: "C" },
      }),
    },
  ],
  "DELETE /disks/{diskId}/files/{fileId}": [
    {
      name: "remove",
      liveStatus: 200,
      request: (f) => ({ method: "DELETE", path: `/disks/${f.diskId}/files/${f.committedPhotoId}` }),
    },
  ],
  "GET /disks/{diskId}/sharing": [
    { name: "read sharing", liveStatus: 200, request: (f) => ({ method: "GET", path: `/disks/${f.diskId}/sharing` }) },
  ],
  "PUT /disks/{diskId}/sharing": [
    {
      name: "set sharing",
      liveStatus: 200,
      request: (f) => ({ method: "PUT", path: `/disks/${f.diskId}/sharing`, body: { enabled: false } }),
    },
  ],
  "POST /disks/{diskId}/sharing/regenerate": [
    {
      name: "regenerate link",
      // The live twin has no link yet, so it is refused with 409 NO_LINK_YET, not 404.
      liveStatus: 409,
      request: (f) => ({ method: "POST", path: `/disks/${f.diskId}/sharing/regenerate` }),
    },
  ],
  "GET /disks/{diskId}/preview": [
    {
      name: "preview",
      // The live twin was never saved, so it is refused with 409 NOT_SAVED_YET, not 404.
      liveStatus: 409,
      request: (f) => ({ method: "GET", path: `/disks/${f.diskId}/preview` }),
    },
  ],
};

/** Registered routes that are not matrix rows, each with the reason and its own test below. */
const EXEMPT: Record<string, string> = {
  "GET /health": "not disk-scoped",
  "GET /disks": "lists the creator's disks and omits deleting ones",
  "POST /disks": "creates a new disk; targets no existing disk",
  "DELETE /disks/{diskId}": "resumes the sweep (the one exempt route)",
  "GET /shared/disk": "recipient route; a deleting disk is indistinguishable from unknown (covered in shared.test.ts)",
  "POST /shared/files/{fileId}/download": "recipient route; a deleting disk is indistinguishable from unknown (covered in shared.test.ts)",
};

function snapshot(diskIds: string[]) {
  return {
    disks: diskIds.map((id) => repo.getStoredDisk(id)),
    files: diskIds.map((id) => files.getAllFiles(id)),
    objects: objects.allKeys(),
    identities: repo.getAllIdentities(),
  };
}

describe("matrix covers every registered route", () => {
  it("has an entry or a documented exemption for each route, and none for unknown routes", () => {
    const registered = routes.map((r) => `${r.method} ${r.template}`).sort();
    const covered = [...Object.keys(MATRIX), ...Object.keys(EXEMPT)].sort();
    expect(covered).toEqual(registered);
  });
});

describe("a deleting disk answers the nonexistent-disk 404 on every disk-scoped route", () => {
  const rows = Object.entries(MATRIX).flatMap(([route, cases]) => cases.map((c) => ({ route, ...c })));

  it.each(rows)("$route: $name", async ({ request, liveStatus }) => {
    const target = await seedDisk();
    const twin = await seedDisk(target.token);

    // The twin proves the request is well formed: it succeeds (or is refused for another reason).
    const liveReq = request(twin);
    const live = await call(liveReq.method, liveReq.path, twin.token, liveReq.body);
    expect(live.statusCode).toBe(liveStatus);

    repo.setDeleting(target.diskId, true);
    const before = snapshot([target.diskId]);

    const missingReq = request({ ...target, diskId: MISSING_ID });
    const missing = await call(missingReq.method, missingReq.path, target.token, missingReq.body);
    expect(missing.statusCode).toBe(404);
    expect(parse(missing)).toEqual({ error: "Not found", code: "NOT_FOUND" });

    const req = request(target);
    const res = await call(req.method, req.path, target.token, req.body);
    expect(res.statusCode).toBe(404);
    expect(res.body).toBe(missing.body);
    expect(snapshot([target.diskId])).toEqual(before);
  });
});

describe("exempt routes", () => {
  it("GET /disks omits the deleting disk", async () => {
    const target = await seedDisk();
    const other = await seedDisk(target.token);
    repo.setDeleting(target.diskId, true);
    const res = await call("GET", "/disks", target.token);
    expect(res.statusCode).toBe(200);
    const ids = (parse(res).disks as { diskId: string }[]).map((d) => d.diskId);
    expect(ids).toEqual([other.diskId]);
  });

  it("POST /disks still works and leaves the deleting disk unchanged", async () => {
    const target = await seedDisk();
    repo.setDeleting(target.diskId, true);
    const before = snapshot([target.diskId]);
    const res = await call("POST", "/disks", target.token, META);
    expect(res.statusCode).toBe(201);
    expect(snapshot([target.diskId])).toEqual(before);
  });

  it("DELETE on a deleting disk resumes and completes the sweep instead of returning 404", async () => {
    const target = await seedDisk();
    const other = await seedDisk(target.token);
    repo.setDeleting(target.diskId, true);

    const res = await call("DELETE", `/disks/${target.diskId}`, target.token);
    expect(res.statusCode).toBe(200);
    expect(parse(res)).toEqual({ diskId: target.diskId });
    expect(repo.getStoredDisk(target.diskId)).toBeUndefined();
    expect(files.getAllFiles(target.diskId)).toEqual([]);
    expect(objects.allKeys().filter((k) => k.includes(target.diskId))).toEqual([]);
    // The other disk and the identity survive.
    expect(repo.getStoredDisk(other.diskId)).toBeDefined();
    expect(files.getAllFiles(other.diskId).length).toBeGreaterThan(0);
    expect(repo.hasIdentity(hashToken(target.token))).toBe(true);
  });

  it("finalize for a lease claimed before the marker was set still proceeds", async () => {
    const target = await seedDisk();
    const { diskId, pendingPhotoId, token } = target;
    const original = objects.copyObject.bind(objects);
    // The claim has happened by the time CopyObject runs; the marker lands in between.
    vi.spyOn(objects, "copyObject").mockImplementation(async (from: string, to: string) => {
      await original(from, to);
      repo.setDeleting(diskId, true);
    });
    const pendingBefore = repo.getStoredDisk(diskId)!.pendingUploadCount;

    const res = await call("POST", `/disks/${diskId}/files/uploads/${pendingPhotoId}/confirm`, token);

    expect(res.statusCode).toBe(200);
    const stored = files.getStoredFile(diskId, pendingPhotoId)!;
    expect(stored.uploadStatus).toBe("committed");
    expect(stored.s3Key).toBe(`uploads/committed/${diskId}/${pendingPhotoId}`);
    expect(repo.getStoredDisk(diskId)!.pendingUploadCount).toBe(pendingBefore - 1);
    expect(repo.getStoredDisk(diskId)!.deleting).toBe(true);

    // A new claim on the now-deleting disk is the ordinary 404, and DELETE completes cleanly.
    const again = await call("POST", `/disks/${diskId}/files/uploads/${pendingPhotoId}/confirm`, token);
    expect(again.statusCode).toBe(404);
    expect((await call("DELETE", `/disks/${diskId}`, token)).statusCode).toBe(200);
    expect(objects.allKeys().filter((k) => k.includes(diskId))).toEqual([]);
  });
});
