import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { KEEP_URL_TTL_SECONDS } from "../lib/fileConstants";
import { shareKeyFor } from "../lib/shareTokens";
import {
  addPhoto,
  call,
  captureConsole,
  json,
  objects,
  recipientRead,
  repo,
  seedDisk,
  setSharing,
  setupHarness,
  sharingPath,
  teardownHarness,
  type Seeded,
} from "../test/sharingHarness";

/**
 * Phase 5 task 3.4: POST /shared/files/{fileId}/download through the real handler.
 * Tokens and URLs stay in memory and are never printed.
 * Validates: Requirements 10.2, 10.12, 14.4, 14.6, 17.2, 17.3
 */

const PHOTO_ID = "00000000-0000-4000-8000-0000000000a1";
const RAW_NAME = 'we"ird name.jpg';
const NOT_FOUND = { error: "Not found", code: "NOT_FOUND" };

let readLogs: () => string;
let forbidden: string[];

beforeEach(() => {
  setupHarness();
  readLogs = captureConsole();
  forbidden = ["X-Amz-Signature", "fake://download"];
});

afterEach(() => {
  const logs = readLogs();
  for (const value of forbidden) expect(logs).not.toContain(value);
  teardownHarness();
});

const download = (fileId: string, token?: string) =>
  call("POST", `/shared/files/${fileId}/download`, token);

/** Disk with a note and a photo, saved (generation 1), sharing on. */
async function sharedWithPhoto(): Promise<{ s: Seeded; token: string; noteId: string }> {
  const s = await seedDisk(false);
  await addPhoto(s, PHOTO_ID, RAW_NAME);
  expect((await call("POST", `/disks/${s.diskId}/save`, s.token, { expectedGeneration: 0 })).statusCode).toBe(200);
  const token = json(await setSharing(s, true)).sharingToken as string;
  forbidden.push(token, shareKeyFor(token));
  const view = json(await recipientRead(token)) as { files: { fileId: string; type: string }[] };
  const noteId = view.files.find((f) => f.type === "note")!.fileId;
  objects.downloadCalls.length = 0; // the view read above signed preview URLs
  return { s, token, noteId };
}

describe("POST /shared/files/{fileId}/download", () => {
  it("mints one 60-second URL with the sanitized name and the stored content type", async () => {
    const { token } = await sharedWithPhoto();
    const writes = repo.writeCount();
    const res = await download(PHOTO_ID, token);
    expect(res.statusCode).toBe(200);
    expect(res.headers?.["Cache-Control"]).toBe("no-store");
    const body = json(res) as { url: string; expiresAt: string };
    expect(Object.keys(body).sort()).toEqual(["expiresAt", "url"]);
    expect(typeof body.url).toBe("string");
    forbidden.push(body.url);

    expect(objects.downloadCalls).toHaveLength(1);
    const input = objects.downloadCalls[0];
    expect(input.ttlSeconds).toBe(KEEP_URL_TTL_SECONDS);
    expect(KEEP_URL_TTL_SECONDS).toBe(60);
    expect(input.mimeType).toBe("image/jpeg");
    expect(input.downloadName).toMatch(/^[A-Za-z0-9 ._()-]{1,104}$/);
    expect(input.downloadName).toMatch(/\.jpg$/);
    expect(input.downloadName).not.toContain('"');
    const ms = new Date(body.expiresAt).getTime() - Date.now();
    expect(ms).toBeGreaterThan(0);
    expect(ms).toBeLessThanOrEqual(60_000);
    expect(repo.writeCount()).toBe(writes);
  });

  it("mints one URL per request", async () => {
    const { token } = await sharedWithPhoto();
    for (let i = 1; i <= 2; i++) {
      const res = await download(PHOTO_ID, token);
      expect(res.statusCode).toBe(200);
      forbidden.push(json(res).url as string);
      expect(objects.downloadCalls).toHaveLength(i);
    }
  });

  it("gives 410 LINK_OFF for the current token with sharing off, and mints nothing", async () => {
    const { s, token } = await sharedWithPhoto();
    expect((await setSharing(s, false)).statusCode).toBe(200);
    const writes = repo.writeCount();
    const res = await download(PHOTO_ID, token);
    expect(res.statusCode).toBe(410);
    expect(json(res).code).toBe("LINK_OFF");
    expect(res.headers?.["Cache-Control"]).toBe("no-store");
    expect(objects.downloadCalls).toHaveLength(0);
    expect(repo.writeCount()).toBe(writes);
  });

  it("gives 404 for an old token after regenerate, with sharing on or off", async () => {
    const { s, token: oldToken } = await sharedWithPhoto();
    const regen = await call("POST", `${sharingPath(s.diskId)}/regenerate`, s.token);
    expect(regen.statusCode).toBe(200);
    forbidden.push(json(regen).sharingToken as string);
    const whileOn = await download(PHOTO_ID, oldToken);
    expect(whileOn.statusCode).toBe(404);
    expect(json(whileOn)).toEqual(NOT_FOUND);
    expect((await setSharing(s, false)).statusCode).toBe(200);
    const whileOff = await download(PHOTO_ID, oldToken);
    expect(whileOff.statusCode).toBe(404);
    expect(whileOff.body).toBe(whileOn.body);
    expect(objects.downloadCalls).toHaveLength(0);
  });

  it("gives 404 for a deleting disk, even with sharing off", async () => {
    const { s, token } = await sharedWithPhoto();
    repo.setDeleting(s.diskId, true);
    const res = await download(PHOTO_ID, token);
    expect(res.statusCode).toBe(404);
    expect(json(res)).toEqual(NOT_FOUND);
    expect((await setSharing(s, false)).statusCode).toBe(404);
    expect((await download(PHOTO_ID, token)).statusCode).toBe(404);
    expect(objects.downloadCalls).toHaveLength(0);
  });

  it("gives 404 for a never-saved disk", async () => {
    const created = await call("POST", "/disks", undefined, {
      name: "Draft",
      creatorLabel: "Alex",
      colors: ["classic-gray"],
      labelStyle: "handwritten",
    });
    const diskId = json(created).diskId as string;
    const stored = repo.liveDisks().get(`DISK#${diskId}`)!;
    const token = "D".repeat(43);
    forbidden.push(token, shareKeyFor(token));
    stored.sharingEnabled = true;
    stored.GSI2PK = shareKeyFor(token);
    expect(stored.savedAt).toBeUndefined();
    const res = await download(PHOTO_ID, token);
    expect(res.statusCode).toBe(404);
    expect(json(res)).toEqual(NOT_FOUND);
    expect(objects.downloadCalls).toHaveLength(0);
  });

  describe("Generation_Filter", () => {
    it("gives 404 for a photo added after the last Save", async () => {
      const { s, token } = await sharedWithPhoto();
      const lateId = "00000000-0000-4000-8000-0000000000b2";
      await addPhoto(s, lateId, "late.jpg", "image/jpeg", 1);
      const res = await download(lateId, token);
      expect(res.statusCode).toBe(404);
      expect(json(res)).toEqual(NOT_FOUND);
      expect(objects.downloadCalls).toHaveLength(0);
      // Still served for the saved photo.
      const saved = await download(PHOTO_ID, token);
      expect(saved.statusCode).toBe(200);
      forbidden.push(json(saved).url as string);
    });

    it("keeps serving a photo removed after the last Save until the next Save, then 404", async () => {
      const { s, token } = await sharedWithPhoto();
      expect((await call("DELETE", `/disks/${s.diskId}/files/${PHOTO_ID}`, s.token)).statusCode).toBe(200);
      const before = await download(PHOTO_ID, token);
      expect(before.statusCode).toBe(200);
      forbidden.push(json(before).url as string);
      expect((await call("POST", `/disks/${s.diskId}/save`, s.token, { expectedGeneration: 1 })).statusCode).toBe(200);
      const after = await download(PHOTO_ID, token);
      expect(after.statusCode).toBe(404);
      expect(json(after)).toEqual(NOT_FOUND);
    });
  });

  it("gives 404 for a note id, an unknown file id and a non-UUID id", async () => {
    const { token, noteId } = await sharedWithPhoto();
    const refusals = [
      await download(noteId, token),
      await download("00000000-0000-4000-8000-0000000000ff", token),
      await download("not-a-uuid", token),
    ];
    for (const res of refusals) {
      expect(res.statusCode).toBe(404);
      expect(json(res)).toEqual(NOT_FOUND);
    }
    expect(objects.downloadCalls).toHaveLength(0);
  });

  it("gives identical 404 bodies and headers for every refusal", async () => {
    const { s, token, noteId } = await sharedWithPhoto();
    const other = await seedDisk(true);
    const otherToken = json(await setSharing(other, true)).sharingToken as string;
    forbidden.push(otherToken, shareKeyFor(otherToken));
    const unknown = "U".repeat(43);

    const refusals = [
      await call("POST", `/shared/files/${PHOTO_ID}/download`),
      await download(PHOTO_ID, "short"),
      await download(PHOTO_ID, "!".repeat(43)),
      await download(PHOTO_ID, unknown),
      await download(noteId, token),
      await download("not-a-uuid", token),
      // A photo id from another disk presented with this disk's token is not on the other disk.
      await download(PHOTO_ID, otherToken),
    ];
    for (const res of refusals) {
      expect(res.statusCode).toBe(404);
      expect(res.body).toBe(refusals[0].body);
      expect(res.headers).toEqual(refusals[0].headers);
    }
    expect(json(refusals[0])).toEqual(NOT_FOUND);
    void s;
    expect(objects.downloadCalls).toHaveLength(0);
  });

  it("never writes to the repository and keeps tokens and URLs out of the console", async () => {
    const { token } = await sharedWithPhoto();
    const writes = repo.writeCount();
    const ok = await download(PHOTO_ID, token);
    forbidden.push(json(ok).url as string);
    await download(PHOTO_ID, "bad");
    await download("not-a-uuid", token);
    expect(repo.writeCount()).toBe(writes);
    // afterEach asserts none of the forbidden values reached console.log, error or warn.
  });
});
