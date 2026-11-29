import type { APIGatewayProxyEvent, APIGatewayProxyResult } from "aws-lambda";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CAPACITY_LIMIT_BYTES, FILE_SIZE_LIMIT_BYTES, ITEM_LIMIT } from "../lib/fileConstants";
import { hashToken } from "../lib/tokens";
import { createFakeDisksRepository, type FakeDisksRepository } from "../test/fakeDisksRepository";
import { createFakeFileStore, type FakeFileStore } from "../test/fakeFileStore";
import { FakeObjectStore } from "../test/fakeObjectStore";
import { createDiskHandler, setDisksRepository } from "./disks";
import {
  cancelUploadHandler,
  confirmUploadHandler,
  listFilesHandler,
  requestUploadHandler,
  retryUploadHandler,
  setFileStore,
  setObjectStore,
} from "./files";

const DISK_BODY = {
  name: "Mix Tape",
  creatorLabel: "Sam",
  colors: ["classic-gray"],
  labelStyle: "typewriter",
};
const MISSING_ID = "99999999-9999-4999-8999-999999999999";
const FORBIDDEN_KEYS = ["PK", "SK", "s3Key", "confirmLeaseId", "confirmLeaseUntil", "GSI1PK"];

let repo: FakeDisksRepository;
let files: FakeFileStore;

beforeEach(() => {
  repo = createFakeDisksRepository();
  files = createFakeFileStore(repo);
  setDisksRepository(repo);
  setFileStore(files);
  setObjectStore(new FakeObjectStore());
});
afterEach(() => {
  setDisksRepository(null);
  setFileStore(null);
  setObjectStore(null);
});

function ev(token: string | undefined, body?: unknown): APIGatewayProxyEvent {
  const headers: Record<string, string> = {};
  if (token !== undefined) headers.Authorization = `Bearer ${token}`;
  return {
    headers,
    body: body === undefined ? null : JSON.stringify(body),
  } as unknown as APIGatewayProxyEvent;
}
const json = (r: APIGatewayProxyResult) => JSON.parse(r.body);

async function newDisk(token?: string) {
  const res = await createDiskHandler(ev(token, DISK_BODY));
  const data = json(res);
  return { token: token ?? (data.managementToken as string), diskId: data.diskId as string };
}

const PHOTO = { fileName: "cat.jpg", mimeType: "image/jpeg", sizeBytes: 1000 };

function request(token: string, diskId: string, body: unknown = PHOTO) {
  return requestUploadHandler(ev(token, body), { diskId });
}

describe("requestUploadHandler", () => {
  it("creates a pending item with the next generation and returns a no-store URL", async () => {
    const { token, diskId } = await newDisk();
    const res = await request(token, diskId);
    expect(res.statusCode).toBe(201);
    expect(res.headers?.["Cache-Control"]).toBe("no-store");
    const data = json(res);
    expect(data.uploadUrl).toContain("fake://upload/");
    expect(data.uploadUrlExpiresAt).toBeTruthy();
    expect(data.file.addedInGeneration).toBe(1);
    const stored = files.getStoredFile(diskId, data.file.fileId)!;
    expect(stored.uploadStatus).toBe("pending");
    expect(repo.getStoredDisk(diskId)!.pendingUploadCount).toBe(1);
    expect(repo.getStoredDisk(diskId)!.totalWorkingSize).toBe(1000);
    for (const k of FORBIDDEN_KEYS) expect(res.body).not.toContain(`"${k}"`);
  });

  it("rejects bad declarations with no item, no counter change", async () => {
    const { token, diskId } = await newDisk();
    const cases: [unknown, number, string][] = [
      [{ ...PHOTO, mimeType: "image/gif", fileName: "a.gif" }, 400, "UNSUPPORTED_FILE_TYPE"],
      [{ ...PHOTO, fileName: "cat.png" }, 400, "UNSUPPORTED_FILE_TYPE"],
      [{ ...PHOTO, sizeBytes: FILE_SIZE_LIMIT_BYTES + 1 }, 400, "FILE_TOO_LARGE"],
    ];
    for (const [body, status, code] of cases) {
      const res = await request(token, diskId, body);
      expect(res.statusCode).toBe(status);
      expect(json(res).code).toBe(code);
    }
    expect(files.getAllFiles(diskId)).toHaveLength(0);
    const disk = repo.getStoredDisk(diskId)!;
    expect([disk.pendingUploadCount, disk.totalWorkingSize, disk.activeItemCount ?? 0]).toEqual([0, 0, 0]);
  });

  it("returns STALE_WRITE after a Save moved the generation under a concurrent request", async () => {
    const { token, diskId } = await newDisk();
    // Reservation reads the generation then writes; simulate a stale read by
    // bumping the generation inside the store call.
    const real = files.reservePhotoUpload.bind(files);
    files.reservePhotoUpload = async (d, t, i, g) => real(d, t, i, g - 1);
    const res = await request(token, diskId);
    expect(res.statusCode).toBe(409);
    expect(json(res).code).toBe("STALE_WRITE");
  });

  it("returns DISK_FULL on a disk with no activeItemCount, and ITEM_LIMIT_REACHED at 100", async () => {
    const { token, diskId } = await newDisk();
    repo.setTotalWorkingSize(diskId, CAPACITY_LIMIT_BYTES);
    let res = await request(token, diskId);
    expect(res.statusCode).toBe(409);
    expect(json(res).code).toBe("DISK_FULL");

    repo.setTotalWorkingSize(diskId, 0);
    repo.setActiveItemCount(diskId, ITEM_LIMIT);
    res = await request(token, diskId);
    expect(res.statusCode).toBe(409);
    expect(json(res).code).toBe("ITEM_LIMIT_REACHED");
  });

  it("returns an identical 404 for deleting, other-owner and missing disks", async () => {
    const a = await newDisk();
    const b = await newDisk();
    repo.setDeleting(a.diskId, true);
    const deleting = await request(a.token, a.diskId);
    const other = await request(b.token, a.diskId);
    const missing = await request(b.token, MISSING_ID);
    for (const r of [deleting, other, missing]) {
      expect(r.statusCode).toBe(404);
      expect(r.body).toBe(missing.body);
    }
    expect(files.getAllFiles()).toHaveLength(0);
  });

  it("returns 401 without a valid token", async () => {
    const { diskId } = await newDisk();
    expect((await requestUploadHandler(ev(undefined, PHOTO), { diskId })).statusCode).toBe(401);
  });
});

describe("retryUploadHandler", () => {
  it("returns a fresh URL for the same file and changes no counter", async () => {
    const { token, diskId } = await newDisk();
    const first = json(await request(token, diskId));
    const before = repo.getStoredDisk(diskId)!;
    const res = await retryUploadHandler(ev(token), { diskId, fileId: first.file.fileId });
    expect(res.statusCode).toBe(200);
    expect(res.headers?.["Cache-Control"]).toBe("no-store");
    expect(json(res).uploadUrl).toContain(first.file.fileId);
    expect(repo.getStoredDisk(diskId)).toEqual(before);
    for (const k of FORBIDDEN_KEYS) expect(res.body).not.toContain(`"${k}"`);
  });

  it("returns 404 for unknown files and other owners", async () => {
    const a = await newDisk();
    const b = await newDisk();
    const first = json(await request(a.token, a.diskId));
    const missing = await retryUploadHandler(ev(a.token), { diskId: a.diskId, fileId: MISSING_ID });
    const other = await retryUploadHandler(ev(b.token), { diskId: a.diskId, fileId: first.file.fileId });
    expect(missing.statusCode).toBe(404);
    expect(other.body).toBe(missing.body);
  });
});

describe("listFilesHandler", () => {
  it("separates pending uploads from committed files and hides internals", async () => {
    const { token, diskId } = await newDisk();
    const first = json(await request(token, diskId));
    const res = await listFilesHandler(ev(token), { diskId });
    expect(res.statusCode).toBe(200);
    expect(res.headers?.["Cache-Control"]).toBe("no-store");
    const data = json(res);
    expect(data.files).toEqual([]);
    expect(data.pendingUploads).toHaveLength(1);
    expect(data.pendingUploads[0].fileId).toBe(first.file.fileId);
    for (const k of FORBIDDEN_KEYS) expect(res.body).not.toContain(`"${k}"`);
  });

  it("returns 404 for a deleting disk and another owner's disk", async () => {
    const a = await newDisk();
    const b = await newDisk();
    expect((await listFilesHandler(ev(b.token), { diskId: a.diskId })).statusCode).toBe(404);
    repo.setDeleting(a.diskId, true);
    expect((await listFilesHandler(ev(a.token), { diskId: a.diskId })).statusCode).toBe(404);
  });
});

class CountingObjectStore extends FakeObjectStore {
  uploadUrlCalls = 0;
  override async createUploadUrl(input: Parameters<FakeObjectStore["createUploadUrl"]>[0]) {
    this.uploadUrlCalls += 1;
    return super.createUploadUrl(input);
  }
}

describe("request, retry and list: no signing and no effects on failure", () => {
  let counting: CountingObjectStore;
  beforeEach(() => {
    counting = new CountingObjectStore();
    setObjectStore(counting);
  });
  const snapshot = (diskId: string) => {
    const d = repo.getStoredDisk(diskId)!;
    return { d: { ...d }, n: files.getAllFiles(diskId).length };
  };

  it("signs no URL and changes nothing for rejected declarations", async () => {
    const { token, diskId } = await newDisk();
    const before = snapshot(diskId);
    for (const body of [
      { ...PHOTO, mimeType: "image/gif", fileName: "a.gif" },
      { ...PHOTO, fileName: "cat.png" },
      { ...PHOTO, sizeBytes: FILE_SIZE_LIMIT_BYTES + 1 },
    ]) {
      expect((await request(token, diskId, body)).statusCode).toBe(400);
    }
    expect(counting.uploadUrlCalls).toBe(0);
    expect(snapshot(diskId)).toEqual(before);
  });

  it("signs no URL and changes nothing for DISK_FULL, ITEM_LIMIT_REACHED, STALE_WRITE and deleting disks", async () => {
    const { token, diskId } = await newDisk();
    repo.setTotalWorkingSize(diskId, CAPACITY_LIMIT_BYTES);
    expect(json(await request(token, diskId)).code).toBe("DISK_FULL");
    repo.setTotalWorkingSize(diskId, 0);
    repo.setActiveItemCount(diskId, ITEM_LIMIT);
    expect(json(await request(token, diskId)).code).toBe("ITEM_LIMIT_REACHED");
    repo.setActiveItemCount(diskId, 0);
    const before = snapshot(diskId);

    const real = files.reservePhotoUpload.bind(files);
    files.reservePhotoUpload = async (d, t, i, g) => real(d, t, i, g - 1);
    expect(json(await request(token, diskId)).code).toBe("STALE_WRITE");
    files.reservePhotoUpload = real;

    repo.setDeleting(diskId, true);
    expect((await request(token, diskId)).statusCode).toBe(404);
    repo.setDeleting(diskId, false);

    expect(counting.uploadUrlCalls).toBe(0);
    expect(snapshot(diskId)).toEqual(before);
  });

  it("never echoes the management token in request, retry or list responses", async () => {
    const { token, diskId } = await newDisk();
    const created = await request(token, diskId);
    const fileId = json(created).file.fileId as string;
    const retried = await retryUploadHandler(ev(token), { diskId, fileId });
    const listed = await listFilesHandler(ev(token), { diskId });
    for (const r of [created, retried, listed]) {
      expect(r.body.includes(token)).toBe(false);
      expect(r.body.includes(hashToken(token))).toBe(false);
    }
  });

  it("ignores client-supplied fileId, status, key and generation fields", async () => {
    const { token, diskId } = await newDisk();
    const res = await request(token, diskId, {
      ...PHOTO,
      fileId: MISSING_ID,
      uploadStatus: "committed",
      s3Key: "uploads/committed/x/y",
      addedInGeneration: 99,
    });
    expect(res.statusCode).toBe(201);
    const file = json(res).file;
    expect(file.fileId).not.toBe(MISSING_ID);
    expect(file.addedInGeneration).toBe(1);
    const stored = files.getStoredFile(diskId, file.fileId)!;
    expect(stored.uploadStatus).toBe("pending");
    expect(String(stored.s3Key)).toContain("uploads/pending/");
  });

  it("retry returns 404 for a committed file and signs nothing", async () => {
    const { token, diskId } = await newDisk();
    const fileId = json(await request(token, diskId)).file.fileId as string;
    counting.seedObject(
      `uploads/pending/${diskId}/${fileId}`,
      Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]),
      "image/jpeg",
      1000,
    );
    expect((await confirmUploadHandler(ev(token), { diskId, fileId })).statusCode).toBe(200);
    const calls = counting.uploadUrlCalls;
    const res = await retryUploadHandler(ev(token), { diskId, fileId });
    expect(res.statusCode).toBe(404);
    expect(counting.uploadUrlCalls).toBe(calls);
  });

  it("list moves a photo from pendingUploads to files once committed", async () => {
    const { token, diskId } = await newDisk();
    const fileId = json(await request(token, diskId)).file.fileId as string;
    counting.seedObject(
      `uploads/pending/${diskId}/${fileId}`,
      Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]),
      "image/jpeg",
      1000,
    );
    await confirmUploadHandler(ev(token), { diskId, fileId });
    const res = await listFilesHandler(ev(token), { diskId });
    const data = json(res);
    expect(data.pendingUploads).toEqual([]);
    expect(data.files).toHaveLength(1);
    expect(data.files[0].fileId).toBe(fileId);
    expect(data.files[0].uploadStatus).toBe("committed");
    expect(typeof data.files[0].downloadUrl).toBe("string");
    for (const k of FORBIDDEN_KEYS) expect(res.body.includes(`"${k}"`)).toBe(false);
  });
});

describe("confirmUploadHandler and cancelUploadHandler", () => {
  const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
  let objects: FakeObjectStore;
  beforeEach(() => {
    objects = new FakeObjectStore();
    setObjectStore(objects);
  });
  const pk = (d: string, f: string) => `uploads/pending/${d}/${f}`;
  const ck = (d: string, f: string) => `uploads/committed/${d}/${f}`;
  const confirm = (t: string, diskId: string, fileId: string) =>
    confirmUploadHandler(ev(t), { diskId, fileId });
  const cancel = (t: string, diskId: string, fileId: string) =>
    cancelUploadHandler(ev(t), { diskId, fileId });
  async function reserved(bytes: Buffer = JPEG, contentType = "image/jpeg") {
    const { token, diskId } = await newDisk();
    const fileId = json(await request(token, diskId)).file.fileId as string;
    objects.seedObject(pk(diskId, fileId), bytes, contentType, 1000);
    return { token, diskId, fileId };
  }

  it("commits: copies, finalizes, deletes the pending object, and is idempotent", async () => {
    const { token, diskId, fileId } = await reserved();
    const res = await confirm(token, diskId, fileId);
    expect(res.statusCode).toBe(200);
    expect(json(res).file.uploadStatus).toBe("committed");
    expect(objects.has(ck(diskId, fileId))).toBe(true);
    expect(objects.has(pk(diskId, fileId))).toBe(false);
    expect(repo.getStoredDisk(diskId)!.pendingUploadCount).toBe(0);
    for (const k of FORBIDDEN_KEYS) expect(res.body).not.toContain(`"${k}"`);
    const again = await confirm(token, diskId, fileId);
    expect(again.statusCode).toBe(200);
    expect(repo.getStoredDisk(diskId)!.pendingUploadCount).toBe(0);
  });

  it("returns 404 for unknown file, another disk's owner, and a bad token", async () => {
    const { token, diskId, fileId } = await reserved();
    const other = await newDisk();
    expect((await confirm(token, diskId, MISSING_ID)).statusCode).toBe(404);
    expect((await confirm(other.token, diskId, fileId)).statusCode).toBe(404);
    expect((await confirm("nope", diskId, fileId)).statusCode).toBe(401);
  });

  it("returns UPLOAD_NOT_FOUND when the object is missing and keeps the reservation", async () => {
    const { token, diskId, fileId } = await reserved();
    objects.seedObject(pk(diskId, fileId), JPEG, "image/jpeg", 1000);
    await objects.deleteObject(pk(diskId, fileId));
    const res = await confirm(token, diskId, fileId);
    expect(res.statusCode).toBe(409);
    expect(json(res).code).toBe("UPLOAD_NOT_FOUND");
    expect(repo.getStoredDisk(diskId)!.pendingUploadCount).toBe(1);
    // lease was released, so a retry can claim again
    objects.seedObject(pk(diskId, fileId), JPEG, "image/jpeg", 1000);
    expect((await confirm(token, diskId, fileId)).statusCode).toBe(200);
  });

  it("maps a HeadObject 403 to INTERNAL_ERROR, not UPLOAD_NOT_FOUND", async () => {
    const { token, diskId, fileId } = await reserved();
    objects.forceHeadError(pk(diskId, fileId), 403);
    const res = await confirm(token, diskId, fileId);
    expect(res.statusCode).toBe(500);
    expect(json(res).code).toBe("INTERNAL_ERROR");
    expect(repo.getStoredDisk(diskId)!.pendingUploadCount).toBe(1);
  });

  it("releases the reservation and deletes objects on size, type or signature mismatch", async () => {
    const cases: [string, Buffer, string, number][] = [
      ["size", JPEG, "image/jpeg", 999],
      ["type", JPEG, "image/png", 1000],
      ["signature", Buffer.from("not an image at all"), "image/jpeg", 1000],
    ];
    for (const [, bytes, type, size] of cases) {
      const { token, diskId, fileId } = await reserved();
      objects.seedObject(pk(diskId, fileId), bytes, type, size);
      objects.seedObject(ck(diskId, fileId), bytes, type, size);
      const res = await confirm(token, diskId, fileId);
      expect(res.statusCode).toBe(400);
      expect(json(res).code).toBe("UPLOAD_INVALID");
      expect(files.getStoredFile(diskId, fileId)).toBeUndefined();
      const disk = repo.getStoredDisk(diskId)!;
      expect([disk.pendingUploadCount, disk.totalWorkingSize]).toEqual([0, 0]);
      expect(objects.has(pk(diskId, fileId))).toBe(false);
      expect(objects.has(ck(diskId, fileId))).toBe(false);
    }
  });

  it("returns CONFIRMATION_IN_PROGRESS with Retry-After while another lease is live", async () => {
    const { token, diskId, fileId } = await reserved();
    const claim = await files.claimConfirmation(diskId, hashToken(token), fileId);
    expect(claim.outcome).toBe("claimed");
    const res = await confirm(token, diskId, fileId);
    expect(res.statusCode).toBe(409);
    expect(json(res).code).toBe("CONFIRMATION_IN_PROGRESS");
    expect(res.headers?.["Retry-After"]).toBeTruthy();
  });

  it("cancel releases a pending upload, deletes both keys, and is repeatable", async () => {
    const { token, diskId, fileId } = await reserved();
    objects.seedObject(ck(diskId, fileId), JPEG, "image/jpeg", 1000);
    const res = await cancel(token, diskId, fileId);
    expect(res.statusCode).toBe(200);
    expect(json(res).fileId).toBe(fileId);
    expect(objects.has(pk(diskId, fileId))).toBe(false);
    expect(objects.has(ck(diskId, fileId))).toBe(false);
    expect(repo.getStoredDisk(diskId)!.pendingUploadCount).toBe(0);
    expect((await cancel(token, diskId, fileId)).statusCode).toBe(200);
    expect(repo.getStoredDisk(diskId)!.pendingUploadCount).toBe(0);
  });

  it("cancel returns ALREADY_COMMITTED, CONFIRMATION_IN_PROGRESS, and 404 for a foreign disk", async () => {
    const a = await reserved();
    expect((await confirm(a.token, a.diskId, a.fileId)).statusCode).toBe(200);
    const committed = await cancel(a.token, a.diskId, a.fileId);
    expect(committed.statusCode).toBe(409);
    expect(json(committed).code).toBe("ALREADY_COMMITTED");

    const b = await reserved();
    await files.claimConfirmation(b.diskId, hashToken(b.token), b.fileId);
    const live = await cancel(b.token, b.diskId, b.fileId);
    expect(live.statusCode).toBe(409);
    expect(json(live).code).toBe("CONFIRMATION_IN_PROGRESS");
    expect(live.headers?.["Retry-After"]).toBeTruthy();

    expect((await cancel(a.token, b.diskId, b.fileId)).statusCode).toBe(404);
  });
});
