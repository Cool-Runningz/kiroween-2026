import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SHARE_SECRET_ENV, shareKeyFor } from "../lib/shareTokens";
import {
  SECRET_B,
  call,
  json,
  readSharing,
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
 * Phase 5 task 1.11: needsNewLink. Changing the server secret after a link was made means the
 * link cannot be rebuilt, so the Backend reports needsNewLink, shows no link, skips the probe,
 * keeps old links working, and repairs the state with "Make a new link".
 * Validates: Requirements 1.13, 1.15, 1.16
 */

beforeEach(setupHarness);
afterEach(teardownHarness);

const rotateSecret = () => {
  process.env[SHARE_SECRET_ENV] = SECRET_B;
};
const regenerate = (s: Seeded) => call("POST", `${sharingPath(s.diskId)}/regenerate`, s.token);

describe.each([{ startOn: true }, { startOn: false }])("needsNewLink (link made, then sharing on = $startOn)", ({ startOn }) => {
  async function shareThenRotate() {
    const s = await seedDisk(true);
    const oldToken = json(await setSharing(s, true)).sharingToken as string;
    if (!startOn) await setSharing(s, false);
    rotateSecret();
    return { s, oldToken };
  }

  it("reports needsNewLink with no token, linkReady false and no probe call", async () => {
    const { s } = await shareThenRotate();
    const probe = vi.spyOn(repo, "findDiskIdsByShareKey");
    const res = await readSharing(s);
    expect(res.statusCode).toBe(200);
    const body = json(res);
    expect(body).toMatchObject({
      sharingEnabled: startOn,
      hasLink: true,
      linkReady: false,
      needsNewLink: true,
    });
    expect(body).not.toHaveProperty("sharingToken");
    expect(probe).not.toHaveBeenCalled();
    // needsNewLink is computed, never stored.
    expect(JSON.stringify(repo.getStoredDisk(s.diskId))).not.toContain("needsNewLink");
  });

  it("turning sharing on or off succeeds with the same state and no new error code", async () => {
    const { s } = await shareThenRotate();
    const probe = vi.spyOn(repo, "findDiskIdsByShareKey");
    for (const enabled of [true, false, true, false]) {
      const res = await setSharing(s, enabled);
      expect(res.statusCode).toBe(200);
      const body = json(res);
      expect(body).toMatchObject({ sharingEnabled: enabled, needsNewLink: true, linkReady: false });
      expect(body).not.toHaveProperty("sharingToken");
    }
    expect(probe).not.toHaveBeenCalled();
    expect(repo.getStoredDisk(s.diskId)!.shareCounter).toBe(1);
  });

  it("the old link keeps opening the disk while sharing is on, and gets 410 while off", async () => {
    const { s, oldToken } = await shareThenRotate();
    await setSharing(s, startOn);
    const res = await recipientRead(oldToken);
    expect(res.statusCode).toBe(startOn ? 200 : 410);
  });

  it("regenerate repairs it: new link opens, old link is refused even with a lagging index, sharingEnabled unchanged", async () => {
    const { s, oldToken } = await shareThenRotate();
    const res = await regenerate(s);
    expect(res.statusCode).toBe(200);
    const body = json(res);
    expect(body).toMatchObject({ sharingEnabled: startOn, needsNewLink: false, hasLink: true });
    expect(repo.getStoredDisk(s.diskId)!.shareCounter).toBe(2);
    expect(repo.getStoredDisk(s.diskId)!.sharingEnabled).toBe(startOn);

    const after = json(await readSharing(s));
    expect(after.needsNewLink).toBe(false);

    if (!startOn) {
      expect(body).not.toHaveProperty("sharingToken");
      await setSharing(s, true);
    }
    const newToken = json(await readSharing(s)).sharingToken as string;
    expect(newToken).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(newToken).not.toBe(oldToken);
    expect((await recipientRead(newToken)).statusCode).toBe(200);
    expect((await recipientRead(oldToken)).statusCode).toBe(404);

    // The old key is still in a lagging index, but the stored GSI2PK no longer matches it.
    repo.freezeIndex();
    await regenerate(s); // moves the stored key; the frozen index still maps the previous one
    expect(await repo.findDiskIdsByShareKey(shareKeyFor(newToken))).toEqual([s.diskId]);
    expect((await recipientRead(newToken)).statusCode).toBe(404);
    repo.thawIndex();
  });
});

describe("turning on while needsNewLink", () => {
  it("is accepted, idempotent, and shows no link until a new one is made", async () => {
    const s = await seedDisk(true);
    await setSharing(s, true);
    await setSharing(s, false);
    rotateSecret();
    const on = await setSharing(s, true);
    expect(on.statusCode).toBe(200);
    expect(json(on)).toMatchObject({ sharingEnabled: true, needsNewLink: true, linkReady: false });
    expect(json(on)).not.toHaveProperty("sharingToken");
    expect(json(await setSharing(s, true))).toEqual(json(on));

    const repaired = json(await regenerate(s));
    expect(repaired).toMatchObject({ sharingEnabled: true, needsNewLink: false, linkReady: true });
    expect(repaired.sharingToken).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });
});

describe("a never-shared disk is not needsNewLink", () => {
  it("stays needsNewLink false under any secret", async () => {
    const s = await seedDisk(true);
    rotateSecret();
    expect(json(await readSharing(s))).toMatchObject({ hasLink: false, needsNewLink: false, linkReady: false });
  });
});
