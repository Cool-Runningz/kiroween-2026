import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SHARE_SECRET_ENV } from "../lib/shareTokens";
import {
  META,
  call,
  captureConsole,
  files,
  json,
  readSharing,
  recipientRead,
  repo,
  seedDisk,
  setSharing,
  setupHarness,
  sharingPath,
  teardownHarness,
} from "../test/sharingHarness";

/**
 * Phase 5 task 1.11: creator sharing routes through the real app handler and the fakes.
 * Validates: Requirements 1.1, 1.2, 1.4, 1.5, 1.6, 1.7, 1.9, 1.10, 1.11, 1.15, 1.16
 */

beforeEach(setupHarness);
afterEach(teardownHarness);

const TOKEN_FORMAT = /^[A-Za-z0-9_-]{43}$/;

describe("GET /disks/{diskId}/sharing", () => {
  it("reports a never-shared disk without a link and without probing the index", async () => {
    const s = await seedDisk(true);
    const probe = vi.spyOn(repo, "findDiskIdsByShareKey");
    const res = await readSharing(s);
    expect(res.statusCode).toBe(200);
    expect(res.headers?.["Cache-Control"]).toBe("no-store");
    expect(json(res)).toEqual({
      sharingEnabled: false,
      hasLink: false,
      linkReady: false,
      needsNewLink: false,
      saved: true,
    });
    expect(probe).not.toHaveBeenCalled();
  });

  it("reports saved: false for a never-saved disk", async () => {
    const s = await seedDisk(false);
    expect(json(await readSharing(s)).saved).toBe(false);
  });
});

describe("PUT /disks/{diskId}/sharing", () => {
  it("first share creates shareCounter 1 and a GSI2PK, and returns a ready token", async () => {
    const s = await seedDisk(true);
    const res = await setSharing(s, true);
    expect(res.statusCode).toBe(200);
    expect(res.headers?.["Cache-Control"]).toBe("no-store");
    const body = json(res);
    expect(body).toMatchObject({ sharingEnabled: true, hasLink: true, linkReady: true, needsNewLink: false });
    expect(body.sharingToken).toMatch(TOKEN_FORMAT);

    const stored = repo.getStoredDisk(s.diskId)!;
    expect(stored.shareCounter).toBe(1);
    expect(stored.GSI2PK).toMatch(/^SHARE#/);
    // The token itself is never stored.
    expect(JSON.stringify(stored)).not.toContain(body.sharingToken as string);
  });

  it("turning on again returns the same token, and off then on restores it (Req 1.4, 1.5, 1.6)", async () => {
    const s = await seedDisk(true);
    const first = json(await setSharing(s, true)).sharingToken;
    const again = await setSharing(s, true);
    expect(again.statusCode).toBe(200);
    expect(json(again).sharingToken).toBe(first);

    const off = json(await setSharing(s, false));
    expect(off).toMatchObject({ sharingEnabled: false, hasLink: true, linkReady: false, needsNewLink: false });
    expect(off).not.toHaveProperty("sharingToken");
    expect(repo.getStoredDisk(s.diskId)!.GSI2PK).toMatch(/^SHARE#/);

    expect(json(await setSharing(s, false)).sharingEnabled).toBe(false);
    expect(json(await setSharing(s, true)).sharingToken).toBe(first);
    expect(repo.getStoredDisk(s.diskId)!.shareCounter).toBe(1);
  });

  it("never returns a token while sharing is off, also on GET", async () => {
    const s = await seedDisk(true);
    await setSharing(s, true);
    await setSharing(s, false);
    const res = await readSharing(s);
    expect(res.headers?.["Cache-Control"]).toBe("no-store");
    expect(json(res)).not.toHaveProperty("sharingToken");
  });

  it("two racing first-share requests end with one token and one counter", async () => {
    const s = await seedDisk(true);
    const [a, b] = await Promise.all([setSharing(s, true), setSharing(s, true)]);
    expect(a.statusCode).toBe(200);
    expect(b.statusCode).toBe(200);
    expect(json(a).sharingToken).toBe(json(b).sharingToken);
    expect(repo.getStoredDisk(s.diskId)!.shareCounter).toBe(1);
  });

  it("changes only the sharing fields (Req 1.11)", async () => {
    const s = await seedDisk(true);
    const before = repo.getStoredDisk(s.diskId)!;
    const filesBefore = files.getAllFiles(s.diskId);
    await setSharing(s, true);
    const after = repo.getStoredDisk(s.diskId)!;
    const { sharingEnabled: _a, shareCounter: _b, GSI2PK: _c, ...restAfter } = after;
    const { sharingEnabled: _d, shareCounter: _e, GSI2PK: _f, ...restBefore } = before;
    expect(restAfter).toEqual(restBefore);
    expect(files.getAllFiles(s.diskId)).toEqual(filesBefore);
  });

  it("answers 409 NOT_SAVED_YET when enabling a never-saved disk, and still allows turning off", async () => {
    const s = await seedDisk(false);
    const res = await setSharing(s, true);
    expect(res.statusCode).toBe(409);
    expect(json(res).code).toBe("NOT_SAVED_YET");
    expect(res.headers?.["Cache-Control"]).toBe("no-store");
    expect(repo.getStoredDisk(s.diskId)!.GSI2PK).toBeUndefined();
    expect((await setSharing(s, false)).statusCode).toBe(200);
  });

  it("answers 400 VALIDATION_ERROR for a bad body, without echoing it", async () => {
    const s = await seedDisk(true);
    for (const body of [{}, { enabled: "yes" }, { enabled: 1 }, null]) {
      const res = await call("PUT", sharingPath(s.diskId), s.token, body ?? undefined);
      expect(res.statusCode).toBe(400);
      expect(json(res).code).toBe("VALIDATION_ERROR");
      expect(res.body).not.toContain("yes");
    }
    const malformed = await call("PUT", sharingPath(s.diskId), s.token);
    expect(malformed.statusCode).toBe(400);
  });
});

describe("authentication and ownership on every creator route", () => {
  const routes = (diskId: string): [string, string, unknown?][] => [
    ["GET", sharingPath(diskId)],
    ["PUT", sharingPath(diskId), { enabled: true }],
    ["POST", `${sharingPath(diskId)}/regenerate`],
    ["GET", `/disks/${diskId}/preview`],
  ];

  it("answers the generic 401 for a missing or unknown Authorization header", async () => {
    const s = await seedDisk(true);
    for (const [method, path, body] of routes(s.diskId)) {
      const none = await call(method, path, undefined, body);
      expect(none.statusCode).toBe(401);
      expect(json(none)).toEqual({ error: "Unauthorized", code: "UNAUTHORIZED" });
      const wrong = await call(method, path, "x".repeat(43), body);
      expect(wrong.statusCode).toBe(401);
      expect(wrong.body).toBe(none.body);
    }
  });

  it("answers the same 404 for another creator's disk, an unknown disk and a deleting disk", async () => {
    const s = await seedDisk(true);
    const other = await seedDisk(true);
    const unknown = "11111111-1111-4111-8111-111111111111";
    repo.setDeleting(other.diskId, true);
    for (const [method, path, body] of routes(s.diskId)) {
      const ref = await call(method, path.replace(s.diskId, unknown), s.token, body);
      expect(ref.statusCode).toBe(404);
      const foreign = await call(method, path.replace(s.diskId, other.diskId), s.token, body);
      expect(foreign.body).toBe(ref.body);
      expect(foreign.statusCode).toBe(404);
      // The deleting disk answers 404 to its own owner too.
      const deleting = await call(method, path.replace(s.diskId, other.diskId), other.token, body);
      expect(deleting.statusCode).toBe(404);
      expect(deleting.body).toBe(ref.body);
    }
  });
});

describe("linkReady probe (Req 1.15)", () => {
  it("returns linkReady false when the index has not caught up, probing at most 3 times", async () => {
    const s = await seedDisk(true);
    repo.freezeIndex(); // the disk has no GSI2PK yet, so the new key is not found
    const probe = vi.spyOn(repo, "findDiskIdsByShareKey");
    const res = await setSharing(s, true);
    expect(res.statusCode).toBe(200);
    const body = json(res);
    expect(body.linkReady).toBe(false);
    expect(body.sharingToken).toMatch(TOKEN_FORMAT); // false is not an error and does not undo the write
    expect(body.sharingEnabled).toBe(true);
    expect(probe).toHaveBeenCalledTimes(3);

    probe.mockClear();
    expect(json(await readSharing(s)).linkReady).toBe(false);
    expect(probe).toHaveBeenCalledTimes(3);
  });

  it("returns linkReady true once the index catches up, stopping at the first hit", async () => {
    const s = await seedDisk(true);
    repo.freezeIndex();
    await setSharing(s, true);
    repo.thawIndex();
    const probe = vi.spyOn(repo, "findDiskIdsByShareKey");
    const body = json(await readSharing(s));
    expect(body.linkReady).toBe(true);
    expect(probe).toHaveBeenCalledTimes(1);
  });

  it("finds the disk on a later attempt when the index catches up during the probe", async () => {
    const s = await seedDisk(true);
    repo.freezeIndex();
    await setSharing(s, true);
    const real = repo.findDiskIdsByShareKey.bind(repo);
    let calls = 0;
    vi.spyOn(repo, "findDiskIdsByShareKey").mockImplementation(async (key) => {
      calls += 1;
      if (calls === 2) repo.thawIndex();
      return real(key);
    });
    expect(json(await readSharing(s)).linkReady).toBe(true);
    expect(calls).toBe(2);
  });

  it("does not probe while sharing is off", async () => {
    const s = await seedDisk(true);
    await setSharing(s, true);
    const probe = vi.spyOn(repo, "findDiskIdsByShareKey");
    await setSharing(s, false);
    await readSharing(s);
    expect(probe).not.toHaveBeenCalled();
  });
});

describe("POST /disks/{diskId}/sharing/regenerate", () => {
  it("answers 409 NO_LINK_YET before any link exists", async () => {
    const s = await seedDisk(true);
    const res = await call("POST", `${sharingPath(s.diskId)}/regenerate`, s.token);
    expect(res.statusCode).toBe(409);
    expect(json(res).code).toBe("NO_LINK_YET");
  });

  it("makes a new token, bumps the counter and refuses the old one", async () => {
    const s = await seedDisk(true);
    const oldToken = json(await setSharing(s, true)).sharingToken as string;
    const res = await call("POST", `${sharingPath(s.diskId)}/regenerate`, s.token);
    expect(res.statusCode).toBe(200);
    expect(res.headers?.["Cache-Control"]).toBe("no-store");
    const body = json(res);
    expect(body.sharingToken).toMatch(TOKEN_FORMAT);
    expect(body.sharingToken).not.toBe(oldToken);
    expect(repo.getStoredDisk(s.diskId)!.shareCounter).toBe(2);
    expect((await recipientRead(body.sharingToken as string)).statusCode).toBe(200);
    expect((await recipientRead(oldToken)).statusCode).toBe(404);
  });

  it("answers 409 STALE_WRITE when the counter moved between the read and the write", async () => {
    const s = await seedDisk(true);
    await setSharing(s, true);
    const real = repo.regenerateShareLink.bind(repo);
    vi.spyOn(repo, "regenerateShareLink").mockImplementation(async (diskId, hash, expected, newKey) => {
      await real(diskId, hash, expected, newKey); // another request wins first
      return real(diskId, hash, expected, newKey);
    });
    const res = await call("POST", `${sharingPath(s.diskId)}/regenerate`, s.token);
    expect(res.statusCode).toBe(409);
    expect(json(res).code).toBe("STALE_WRITE");
  });
});

describe("GET /disks/{diskId}/preview", () => {
  it("returns the published view with sharing off and never the draft", async () => {
    const s = await seedDisk(true);
    await call("PUT", `/disks/${s.diskId}`, s.token, { ...META, name: "Draft only" });
    const res = await call("GET", `/disks/${s.diskId}/preview`, s.token);
    expect(res.statusCode).toBe(200);
    expect(res.headers?.["Cache-Control"]).toBe("no-store");
    const view = json(res) as { disk: { name: string }; files: { type: string }[] };
    expect(view.disk.name).toBe(META.name);
    expect(view.files.map((f) => f.type)).toEqual(["note"]);
    expect(repo.getStoredDisk(s.diskId)!.sharingEnabled).toBe(false);
  });

  it("answers 409 NOT_SAVED_YET for a never-saved disk", async () => {
    const s = await seedDisk(false);
    const res = await call("GET", `/disks/${s.diskId}/preview`, s.token);
    expect(res.statusCode).toBe(409);
    expect(json(res).code).toBe("NOT_SAVED_YET");
    expect(res.headers?.["Cache-Control"]).toBe("no-store");
  });
});

describe("secret handling", () => {
  it("answers 500 INTERNAL_ERROR on every sharing route when the secret is missing, logging only name and context", async () => {
    const s = await seedDisk(true);
    const output = captureConsole();
    delete process.env[SHARE_SECRET_ENV];
    const calls: [string, string, unknown?][] = [
      ["GET", sharingPath(s.diskId)],
      ["PUT", sharingPath(s.diskId), { enabled: true }],
      ["POST", `${sharingPath(s.diskId)}/regenerate`],
    ];
    for (const [method, path, body] of calls) {
      const res = await call(method, path, s.token, body);
      expect(res.statusCode).toBe(500);
      expect(json(res).code).toBe("INTERNAL_ERROR");
      expect(res.headers?.["Cache-Control"]).toBe("no-store");
    }
    expect(output()).toContain("ShareSecretUnavailable");
    expect(repo.getStoredDisk(s.diskId)!.sharingEnabled).toBe(false);
  });

  it("writes no token, key or secret to the console during normal use", async () => {
    const output = captureConsole();
    const s = await seedDisk(true);
    const token = json(await setSharing(s, true)).sharingToken as string;
    await readSharing(s);
    await call("POST", `${sharingPath(s.diskId)}/regenerate`, s.token);
    await call("GET", `/disks/${s.diskId}/preview`, s.token);
    await setSharing(s, false);
    const logged = output();
    expect(logged).not.toContain(token);
    expect(logged).not.toContain(s.token);
    expect(logged).not.toContain(repo.getStoredDisk(s.diskId)!.GSI2PK as string);
    expect(logged).not.toContain(process.env[SHARE_SECRET_ENV] as string);
  });
});
