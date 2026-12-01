import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { shareKeyFor } from "../lib/shareTokens";
import { setObjectStore } from "../lib/storeProviders";
import { hashToken } from "../lib/tokens";
import { FakeObjectStore } from "../test/fakeObjectStore";
import {
  call,
  captureConsole,
  files,
  json,
  recipientRead,
  repo,
  seedDisk,
  setSharing,
  setupHarness,
  sharingPath,
  teardownHarness,
  SECRET_A as HARNESS_SECRET,
  type Seeded,
} from "../test/sharingHarness";

/**
 * Phase 5 task 1.12: recipient route (GET /shared/disk) and the no-secrets-in-logs check.
 * Tokens stay in memory and are never printed.
 * Validates: Requirements 3.1, 3.2, 3.3, 4.2, 4.6, 4.8, 4.18, 14.4, 14.6, 17.2, 17.3, 17.4
 */

const NOTE_TEXT = "Hello there";
const LINK_URL = "https://example.com/private-page";
const LINK_LABEL = "Secret Label Text";

let readLogs: () => string;
let forbidden: string[];
let writesAtStart: number;

beforeEach(() => {
  setupHarness();
  readLogs = captureConsole();
  forbidden = [HARNESS_SECRET, "GSI2PK", NOTE_TEXT, LINK_URL, LINK_LABEL];
  writesAtStart = 0;
});

afterEach(() => {
  const logs = readLogs();
  for (const value of forbidden) expect(logs).not.toContain(value);
  teardownHarness();
});

/** Remember a token and its stored key so the log check can look for both. */
function track(token: string): string {
  forbidden.push(token, shareKeyFor(token));
  return token;
}

async function sharedDisk(on: boolean): Promise<{ s: Seeded; token: string }> {
  const s = await seedDisk(true);
  const link = await call("POST", `/disks/${s.diskId}/files`, s.token, {
    type: "link",
    url: LINK_URL,
    label: LINK_LABEL,
  });
  expect(link.statusCode).toBe(201);
  expect((await call("POST", `/disks/${s.diskId}/save`, s.token, { expectedGeneration: 1 })).statusCode).toBe(200);
  const token = track(json(await setSharing(s, true)).sharingToken as string);
  if (!on) expect((await setSharing(s, false)).statusCode).toBe(200);
  writesAtStart = repo.writeCount();
  return { s, token };
}

const noWrites = () => expect(repo.writeCount()).toBe(writesAtStart);
const NOT_FOUND = { error: "Not found", code: "NOT_FOUND" };

describe("GET /shared/disk", () => {
  it("returns the published view with no-store", async () => {
    const { token } = await sharedDisk(true);
    const res = await recipientRead(token);
    expect(res.statusCode).toBe(200);
    expect(res.headers?.["Cache-Control"]).toBe("no-store");
    const body = json(res) as { disk: { name: string }; files: { type: string }[] };
    expect(body.disk.name).toBe("Mixtape");
    expect(body.files.map((f) => f.type).sort()).toEqual(["link", "note"]);
    noWrites();
  });

  it("gives 410 for the current token on a saved disk with sharing off", async () => {
    const { token } = await sharedDisk(false);
    const res = await recipientRead(token);
    expect(res.statusCode).toBe(410);
    expect(json(res).code).toBe("LINK_OFF");
    expect(res.headers?.["Cache-Control"]).toBe("no-store");
    noWrites();
  });

  it("gives 404 with sharing off and a mismatched hash (old link after regenerate)", async () => {
    const { s, token: oldToken } = await sharedDisk(false);
    const regen = await call("POST", `${sharingPath(s.diskId)}/regenerate`, s.token);
    expect(regen.statusCode).toBe(200);
    writesAtStart = repo.writeCount();
    const res = await recipientRead(oldToken);
    expect(res.statusCode).toBe(404);
    expect(json(res)).toEqual(NOT_FOUND);
    noWrites();
  });

  it("gives 404 for a deleting disk with sharing off", async () => {
    const { s, token } = await sharedDisk(false);
    repo.setDeleting(s.diskId, true);
    const res = await recipientRead(token);
    expect(res.statusCode).toBe(404);
    expect(json(res)).toEqual(NOT_FOUND);
    noWrites();
  });

  describe.each([
    { on: true, hash: "matching" },
    { on: false, hash: "matching" },
    { on: true, hash: "stale" },
    { on: false, hash: "stale" },
  ])("never-saved disk (sharing $on, $hash hash)", ({ on, hash }) => {
    it("gives 404", async () => {
      const created = await call("POST", "/disks", undefined, {
        name: "Draft",
        creatorLabel: "Alex",
        colors: ["classic-gray"],
        labelStyle: "handwritten",
      });
      const diskId = json(created).diskId as string;
      const oldToken = track("O".repeat(43));
      const newToken = track("N".repeat(43));
      const stored = repo.liveDisks().get(`DISK#${diskId}`)!;
      stored.sharingEnabled = on;
      stored.GSI2PK = shareKeyFor(oldToken);
      if (hash === "stale") {
        repo.freezeIndex();
        stored.GSI2PK = shareKeyFor(newToken);
      }
      expect(stored.savedAt).toBeUndefined();
      const before = repo.writeCount();
      const res = await recipientRead(oldToken);
      expect(res.statusCode).toBe(404);
      expect(json(res)).toEqual(NOT_FOUND);
      expect(repo.writeCount()).toBe(before);
    });
  });
});

describe("changes between the first read and the final check", () => {
  /** Run one recipient read, applying `change` while the file pages are being read. */
  async function readWithMidChange(token: string, change: () => void) {
    const original = files.listPublishedFiles.bind(files);
    vi.spyOn(files, "listPublishedFiles").mockImplementationOnce(async (...args) => {
      const result = await original(...args);
      change();
      return result;
    });
    return recipientRead(token);
  }

  it("gives 410 when sharing is turned off after the last page", async () => {
    const { s, token } = await sharedDisk(true);
    const res = await readWithMidChange(token, () => {
      repo.liveDisks().get(`DISK#${s.diskId}`)!.sharingEnabled = false;
    });
    expect(res.statusCode).toBe(410);
    noWrites();
  });

  it("gives 404 when the stored hash changes", async () => {
    const { s, token } = await sharedDisk(true);
    const res = await readWithMidChange(token, () => {
      repo.liveDisks().get(`DISK#${s.diskId}`)!.GSI2PK = shareKeyFor(track("Z".repeat(43)));
    });
    expect(res.statusCode).toBe(404);
    expect(json(res)).toEqual(NOT_FOUND);
    noWrites();
  });

  it("gives 404 when the deleting marker appears", async () => {
    const { s, token } = await sharedDisk(true);
    const res = await readWithMidChange(token, () => repo.setDeleting(s.diskId, true));
    expect(res.statusCode).toBe(404);
    expect(json(res)).toEqual(NOT_FOUND);
    noWrites();
  });
});

describe("indistinguishable refusals", () => {
  it("gives identical 404 bodies for malformed, unknown, deleted and index-miss tokens", async () => {
    const { s, token } = await sharedDisk(true);
    const deleted = await seedDisk(true);
    const deletedToken = track(json(await setSharing(deleted, true)).sharingToken as string);
    expect((await call("DELETE", `/disks/${deleted.diskId}`, deleted.token)).statusCode).toBe(200);

    // Index miss: the disk exists and is shared, but the lagging index does not return it yet.
    repo.freezeIndex();
    const fresh = await seedDisk(true);
    const freshToken = track(json(await setSharing(fresh, true)).sharingToken as string);
    writesAtStart = repo.writeCount();

    const refusals = [
      await call("GET", "/shared/disk"),
      await recipientRead("short"),
      await recipientRead("!".repeat(43)),
      await recipientRead(track("U".repeat(43))),
      await recipientRead(deletedToken),
      await recipientRead(freshToken),
    ];
    repo.thawIndex();
    for (const res of refusals) {
      expect(res.statusCode).toBe(404);
      expect(res.body).toBe(refusals[0].body);
      expect(res.headers).toEqual(refusals[0].headers);
    }
    expect(json(refusals[0])).toEqual(NOT_FOUND);
    expect((await recipientRead(token)).statusCode).toBe(200);
    void s;
    noWrites();
  });
});

describe("no secrets in logs", () => {
  it("keeps tokens, keys, content and the secret out of the console across sharing and recipient calls", async () => {
    const { s, token } = await sharedDisk(true);
    await recipientRead(token);
    await recipientRead("bad");
    await call("GET", sharingPath(s.diskId), s.token);
    const regen = await call("POST", `${sharingPath(s.diskId)}/regenerate`, s.token);
    track(json(regen).sharingToken as string);
    await recipientRead(token);
    await setSharing(s, false);
    await recipientRead(token);
    // afterEach asserts none of the tracked values reached console.log, error or warn.
    expect(true).toBe(true);
  });

  it("keeps a photo's file name and signed URLs out of the console", async () => {
    const s = await seedDisk(false);
    const photoName = "private-holiday-photo.jpg";
    const fileId = "00000000-0000-4000-8000-000000000001";
    const hash = hashToken(s.token);
    const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    expect((await files.reservePhotoUpload(s.diskId, hash, { fileId, fileName: photoName, mimeType: "image/jpeg", sizeBytes: 1000 }, 0)).outcome).toBe("created");
    const claim = await files.claimConfirmation(s.diskId, hash, fileId);
    if (claim.outcome !== "claimed") throw new Error("claim failed");
    const key = `uploads/committed/${s.diskId}/${fileId}`;
    const objects = new FakeObjectStore();
    objects.seedObject(key, jpeg, "image/jpeg", 1000);
    setObjectStore(objects);
    expect((await files.finalizeConfirmation(s.diskId, fileId, claim.leaseId, key)).outcome).toBe("finalized");
    expect((await call("POST", `/disks/${s.diskId}/save`, s.token, { expectedGeneration: 0 })).statusCode).toBe(200);

    forbidden.push(photoName, "X-Amz-Signature");
    const on = await setSharing(s, true);
    const token = track(json(on).sharingToken as string);
    const res = await recipientRead(token);
    expect(res.statusCode).toBe(200);
    const photo = (json(res).files as { type: string; fileName?: string; previewUrl?: string }[]).find((f) => f.type === "photo");
    expect(photo?.fileName).toBe(photoName);
    expect(typeof photo?.previewUrl).toBe("string");
    forbidden.push(photo!.previewUrl as string);

    await recipientRead(token);
    await call("GET", sharingPath(s.diskId), s.token);
    await setSharing(s, false);
    await recipientRead(token);
    // afterEach asserts none of the forbidden values reached the console.
  });
});
