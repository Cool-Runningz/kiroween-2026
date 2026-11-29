import type { APIGatewayProxyEvent, APIGatewayProxyResult } from "aws-lambda";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ITEM_LIMIT } from "../lib/fileConstants";
import { createFakeDisksRepository, type FakeDisksRepository } from "../test/fakeDisksRepository";
import { createFakeFileStore, type FakeFileStore } from "../test/fakeFileStore";
import { FakeObjectStore } from "../test/fakeObjectStore";
import { createDiskHandler, saveDiskHandler, setDisksRepository } from "./disks";
import {
  createFileHandler,
  editFileHandler,
  removeFileHandler,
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
const NOTE = { type: "note", text: "Happy birthday!" };
const LINK = { type: "link", url: "https://example.com/x", label: "Our song" };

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
  vi.restoreAllMocks();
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

async function newDisk() {
  const data = json(await createDiskHandler(ev(undefined, DISK_BODY)));
  return { token: data.managementToken as string, diskId: data.diskId as string };
}
const add = (token: string, diskId: string, body: unknown) =>
  createFileHandler(ev(token, body), { diskId });
const edit = (token: string, diskId: string, fileId: string, body: unknown) =>
  editFileHandler(ev(token, body), { diskId, fileId });
const remove = (token: string, diskId: string, fileId: string) =>
  removeFileHandler(ev(token), { diskId, fileId });

describe("createFileHandler", () => {
  it("creates a note and a link in the next generation and bumps activeItemCount", async () => {
    const { token, diskId } = await newDisk();
    const n = await add(token, diskId, NOTE);
    const l = await add(token, diskId, LINK);
    expect(n.statusCode).toBe(201);
    expect(l.statusCode).toBe(201);
    expect(json(n).file).toMatchObject({ type: "note", text: "Happy birthday!", addedInGeneration: 1 });
    expect(json(l).file).toMatchObject({ type: "link", url: LINK.url, label: LINK.label });
    const disk = repo.getStoredDisk(diskId)!;
    expect(disk.activeItemCount).toBe(2);
    expect(disk.totalWorkingSize ?? 0).toBe(0);
    for (const r of [n, l]) for (const k of FORBIDDEN_KEYS) expect(r.body).not.toContain(`"${k}"`);
  });

  it("rejects invalid bodies with VALIDATION_ERROR and no effect, never echoing the value", async () => {
    const { token, diskId } = await newDisk();
    const secret = "javascript:alert('secret-value')";
    const bad: unknown[] = [
      { type: "photo" },
      { type: "note", text: "   " },
      { type: "note", text: "x".repeat(10_001) },
      { type: "link", url: secret, label: "x" },
      { type: "link", url: "https://a.example/" + "a".repeat(2_048), label: "x" },
      { type: "link", url: "https://a.example", label: "" },
    ];
    for (const body of bad) {
      const res = await add(token, diskId, body);
      expect(res.statusCode).toBe(400);
      expect(json(res).code).toBe("VALIDATION_ERROR");
      expect(res.body).not.toContain("secret-value");
    }
    expect(files.getAllFiles(diskId)).toHaveLength(0);
  });

  it("returns ITEM_LIMIT_REACHED at the limit and STALE_WRITE on a stale generation", async () => {
    const { token, diskId } = await newDisk();
    repo.setActiveItemCount(diskId, ITEM_LIMIT);
    const res = await add(token, diskId, NOTE);
    expect(res.statusCode).toBe(409);
    expect(json(res).code).toBe("ITEM_LIMIT_REACHED");

    const real = files.createNoteOrLink.bind(files);
    files.createNoteOrLink = async (d, t, i, g) => real(d, t, i, g - 1);
    repo.setActiveItemCount(diskId, 0);
    const stale = await add(token, diskId, NOTE);
    expect(stale.statusCode).toBe(409);
    expect(json(stale).code).toBe("STALE_WRITE");
  });

  it("returns an identical 404 for deleting, other-owner and missing disks, and 401 without a token", async () => {
    const a = await newDisk();
    const b = await newDisk();
    repo.setDeleting(a.diskId, true);
    const deleting = await add(a.token, a.diskId, NOTE);
    const other = await add(b.token, a.diskId, NOTE);
    const missing = await add(b.token, MISSING_ID, NOTE);
    for (const r of [deleting, other, missing]) {
      expect(r.statusCode).toBe(404);
      expect(r.body).toBe(missing.body);
    }
    expect((await createFileHandler(ev(undefined, NOTE), { diskId: b.diskId })).statusCode).toBe(401);
  });

  it("does not log note text or link URLs", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const { token, diskId } = await newDisk();
    await add(token, diskId, NOTE);
    await add(token, diskId, { type: "link", url: "nope", label: "x" });
    const logged = JSON.stringify([...spy.mock.calls, ...log.mock.calls]);
    expect(logged).not.toContain("Happy birthday");
    expect(logged).not.toContain(token);
  });
});

describe("editFileHandler", () => {
  it("replaces a note non-destructively with a new fileId, leaving the old item for recipients", async () => {
    const { token, diskId } = await newDisk();
    const oldId = json(await add(token, diskId, NOTE)).file.fileId as string;
    const res = await edit(token, diskId, oldId, { text: "Updated" });
    expect(res.statusCode).toBe(200);
    const next = json(res).file;
    expect(next.fileId).not.toBe(oldId);
    expect(next).toMatchObject({ type: "note", text: "Updated", addedInGeneration: 1 });
    const old = files.getStoredFile(diskId, oldId)!;
    expect(old.removedInGeneration).toBe(1);
    expect(old.text).toBe("Happy birthday!");
    expect(repo.getStoredDisk(diskId)!.activeItemCount).toBe(1);
    for (const k of FORBIDDEN_KEYS) expect(res.body).not.toContain(`"${k}"`);
  });

  it("edits a link and succeeds at exactly the item limit", async () => {
    const { token, diskId } = await newDisk();
    const oldId = json(await add(token, diskId, LINK)).file.fileId as string;
    repo.setActiveItemCount(diskId, ITEM_LIMIT);
    const res = await edit(token, diskId, oldId, { url: "https://example.org", label: "New" });
    expect(res.statusCode).toBe(200);
    expect(json(res).file).toMatchObject({ type: "link", url: "https://example.org", label: "New" });
    expect(repo.getStoredDisk(diskId)!.activeItemCount).toBe(ITEM_LIMIT);
  });

  it("returns 404 when the old fileId was already replaced, and for unknown or foreign files", async () => {
    const a = await newDisk();
    const b = await newDisk();
    const oldId = json(await add(a.token, a.diskId, NOTE)).file.fileId as string;
    await edit(a.token, a.diskId, oldId, { text: "v2" });
    const again = await edit(a.token, a.diskId, oldId, { text: "v3" });
    const missing = await edit(a.token, a.diskId, MISSING_ID, { text: "v3" });
    const foreign = await edit(b.token, a.diskId, oldId, { text: "v3" });
    expect(again.statusCode).toBe(404);
    expect(again.body).toBe(missing.body);
    expect(foreign.body).toBe(missing.body);
  });

  it("rejects invalid content with VALIDATION_ERROR and changes nothing", async () => {
    const { token, diskId } = await newDisk();
    const oldId = json(await add(token, diskId, NOTE)).file.fileId as string;
    const res = await edit(token, diskId, oldId, { text: "" });
    expect(res.statusCode).toBe(400);
    expect(json(res).code).toBe("VALIDATION_ERROR");
    expect(files.getAllFiles(diskId)).toHaveLength(1);
    expect(files.getStoredFile(diskId, oldId)!.removedInGeneration).toBeUndefined();
  });

  it("returns STALE_WRITE on a generation mismatch", async () => {
    const { token, diskId } = await newDisk();
    const oldId = json(await add(token, diskId, NOTE)).file.fileId as string;
    const real = files.editNoteOrLink.bind(files);
    files.editNoteOrLink = async (d, t, o, i, g) => real(d, t, o, i, g - 1);
    const res = await edit(token, diskId, oldId, { text: "x" });
    expect(res.statusCode).toBe(409);
    expect(json(res).code).toBe("STALE_WRITE");
  });
});

describe("removeFileHandler", () => {
  it("marks the item removed without deleting it and gives back the count", async () => {
    const { token, diskId } = await newDisk();
    const id = json(await add(token, diskId, NOTE)).file.fileId as string;
    const res = await remove(token, diskId, id);
    expect(res.statusCode).toBe(200);
    expect(json(res)).toEqual({ fileId: id });
    expect(files.getStoredFile(diskId, id)!.removedInGeneration).toBe(1);
    expect(repo.getStoredDisk(diskId)!.activeItemCount).toBe(0);
  });

  it("returns 404 for an already-removed item, matching a nonexistent one", async () => {
    const { token, diskId } = await newDisk();
    const id = json(await add(token, diskId, LINK)).file.fileId as string;
    await remove(token, diskId, id);
    const again = await remove(token, diskId, id);
    const missing = await remove(token, diskId, MISSING_ID);
    expect(again.statusCode).toBe(404);
    expect(again.body).toBe(missing.body);
    expect(repo.getStoredDisk(diskId)!.activeItemCount).toBe(0);
  });

  it("returns STALE_WRITE when the generation moved, and 404 for a deleting disk", async () => {
    const { token, diskId } = await newDisk();
    const id = json(await add(token, diskId, NOTE)).file.fileId as string;
    const real = files.removeFile.bind(files);
    files.removeFile = async (d, t, f, g) => real(d, t, f, g - 1);
    const stale = await remove(token, diskId, id);
    expect(stale.statusCode).toBe(409);
    expect(json(stale).code).toBe("STALE_WRITE");
    files.removeFile = real;
    repo.setDeleting(diskId, true);
    expect((await remove(token, diskId, id)).statusCode).toBe(404);
  });

  it("keeps the old item visible to the generation filter until Save", async () => {
    const { token, diskId } = await newDisk();
    const id = json(await add(token, diskId, NOTE)).file.fileId as string;
    const saved = await saveDiskHandler(ev(token, { expectedGeneration: 0 }), { diskId });
    expect(saved.statusCode).toBe(200);
    const published = repo.getStoredDisk(diskId)!.publishedGeneration;
    await remove(token, diskId, id);
    const item = files.getStoredFile(diskId, id)!;
    const sees = (gen: number) =>
      item.addedInGeneration <= gen && (item.removedInGeneration === undefined || item.removedInGeneration > gen);
    expect(sees(published)).toBe(true);
    expect(sees(published + 1)).toBe(false);
  });
});
