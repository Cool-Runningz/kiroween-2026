import type { APIGatewayProxyEvent, APIGatewayProxyResult } from "aws-lambda";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { hashToken } from "../lib/tokens";
import { createFakeDisksRepository } from "../test/fakeDisksRepository";
import {
  createDiskHandler,
  listDisksHandler,
  saveDiskHandler,
  setDisksRepository,
  updateDiskHandler,
} from "./disks";

/** Phase 3 task 5.3: Deleting_Marker guards on the Phase 2 mutations. Validates: Requirements 5.6, 5.7, 5.8, 10.2, 10.3, 16.12, 20.1, 20.4 */

const repo = createFakeDisksRepository();

beforeEach(() => {
  repo.reset();
  setDisksRepository(repo);
});

afterEach(() => {
  setDisksRepository(null);
});

const meta = { name: "Mixtape", creatorLabel: "Alex", colors: ["classic-gray"], labelStyle: "handwritten" };

function event(token: string | undefined, body?: unknown): APIGatewayProxyEvent {
  const headers: Record<string, string> = {};
  if (token !== undefined) headers.Authorization = `Bearer ${token}`;
  return { headers, body: body === undefined ? null : JSON.stringify(body) } as unknown as APIGatewayProxyEvent;
}

const parse = (res: APIGatewayProxyResult) => JSON.parse(res.body) as Record<string, unknown>;
const MISSING_ID = "11111111-1111-4111-8111-111111111111";

async function createDisk(token?: string) {
  const res = await createDiskHandler(event(token, meta));
  expect(res.statusCode).toBe(201);
  const body = parse(res);
  return { diskId: body.diskId as string, token: (token ?? body.managementToken) as string };
}

const update = (token: string, diskId: string, body: unknown) =>
  updateDiskHandler(event(token, body), { diskId });
const save = (token: string, diskId: string, expectedGeneration: number) =>
  saveDiskHandler(event(token, { expectedGeneration }), { diskId });

describe("Deleting_Marker guards on Phase 2 mutations", () => {
  it("rename and restyle on a deleting disk return the nonexistent-disk 404 and change nothing", async () => {
    const { token, diskId } = await createDisk();
    repo.setDeleting(diskId, true);
    const before = repo.getStoredDisk(diskId);

    const missing = await update(token, MISSING_ID, meta);
    const rename = await update(token, diskId, { ...meta, name: "Renamed" });
    const restyle = await update(token, diskId, { ...meta, colors: ["sunset-orange"], labelStyle: "typewriter" });

    for (const res of [rename, restyle]) {
      expect(res.statusCode).toBe(404);
      expect(parse(res)).toEqual({ error: "Not found", code: "NOT_FOUND" });
      expect(res.body).toBe(missing.body);
    }
    expect(repo.getStoredDisk(diskId)).toEqual(before);
  });

  it("Save on a deleting disk returns the nonexistent-disk 404, even with a stale generation or pending uploads, and changes nothing", async () => {
    const { token, diskId } = await createDisk();
    repo.setTotalWorkingSize(diskId, 1234);
    repo.setPendingUploadCount(diskId, 1);
    repo.setDeleting(diskId, true);
    const before = repo.getStoredDisk(diskId);

    const missing = await save(token, MISSING_ID, 0);
    for (const generation of [0, 7]) {
      const res = await save(token, diskId, generation);
      expect(res.statusCode).toBe(404);
      expect(parse(res)).toEqual({ error: "Not found", code: "NOT_FOUND" });
      expect(res.body).toBe(missing.body);
    }
    expect(repo.getStoredDisk(diskId)).toEqual(before);
  });

  it("GET /disks omits a deleting disk and the count excludes it", async () => {
    const first = await createDisk();
    const second = await createDisk(first.token);
    repo.setDeleting(second.diskId, true);

    const res = await listDisksHandler(event(first.token));
    expect(res.statusCode).toBe(200);
    const ids = (parse(res).disks as { diskId: string }[]).map((d) => d.diskId);
    expect(ids).toEqual([first.diskId]);
    expect(await repo.countDisksForTokenHash(hashToken(first.token))).toBe(1);
  });

  it("clearing the marker restores the mutations", async () => {
    const { token, diskId } = await createDisk();
    repo.setDeleting(diskId, true);
    repo.setDeleting(diskId, false);
    expect((await update(token, diskId, { ...meta, name: "Back" })).statusCode).toBe(200);
    expect((await save(token, diskId, 0)).statusCode).toBe(200);
  });

  it("Save copies totalWorkingSize into totalPublishedSize in one update and adds no file records", async () => {
    const { token, diskId } = await createDisk();
    repo.setTotalWorkingSize(diskId, 4_000_000);
    repo.setTotalPublishedSize(diskId, 1_000_000);
    repo.setActiveItemCount(diskId, 3);

    const res = await save(token, diskId, 0);

    expect(res.statusCode).toBe(200);
    const body = parse(res);
    expect(body.totalPublishedSize).toBe(4_000_000);
    expect(body.totalWorkingSize).toBe(4_000_000);
    const stored = repo.getStoredDisk(diskId)!;
    expect(stored.totalPublishedSize).toBe(4_000_000);
    expect(stored.activeItemCount).toBe(3);
    expect(repo.getAllDisks()).toHaveLength(1); // only the Disk_Item exists; no File_Items are written
  });
});
