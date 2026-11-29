import type { APIGatewayProxyEvent, APIGatewayProxyResult } from "aws-lambda";
import fc from "fast-check";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ALLOWED_COLORS, ALLOWED_LABEL_STYLES } from "../lib/diskOptions";
import { hashToken } from "../lib/tokens";
import {
  createFakeDisksRepository,
  type FakeDisksRepository,
} from "../test/fakeDisksRepository";
import {
  MAX_DISKS_PER_IDENTITY,
  createDiskHandler,
  getDiskHandler,
  listDisksHandler,
  setDisksRepository,
  updateDiskHandler,
} from "./disks";

// --- helpers ---------------------------------------------------------------

const VALID_BODY = {
  name: "Mix Tape",
  creatorLabel: "Sam",
  colors: ["classic-gray"],
  labelStyle: "typewriter",
};
const MISSING_ID = "99999999-9999-4999-8999-999999999999";
const INTERNAL_KEYS = ["PK", "SK", "GSI1PK", "GSI2PK", "draft"];

let repo: FakeDisksRepository;

beforeEach(() => {
  repo = createFakeDisksRepository();
  setDisksRepository(repo);
});

afterEach(() => {
  setDisksRepository(null);
});

function makeEvent(opts: { token?: string; headers?: Record<string, string>; body?: unknown } = {}) {
  const headers: Record<string, string> = { ...(opts.headers ?? {}) };
  if (opts.token !== undefined) headers.Authorization = `Bearer ${opts.token}`;
  const body =
    opts.body === undefined
      ? null
      : typeof opts.body === "string"
        ? opts.body
        : JSON.stringify(opts.body);
  return { headers, body } as unknown as APIGatewayProxyEvent;
}

const json = (res: APIGatewayProxyResult) => JSON.parse(res.body);

/** Token-less create; returns the new token and disk. */
async function createFirst(body: unknown = VALID_BODY) {
  const res = await createDiskHandler(makeEvent({ body }));
  expect(res.statusCode).toBe(201);
  const data = json(res);
  return { token: data.managementToken as string, disk: data, res };
}

async function createWith(token: string, body: unknown = VALID_BODY) {
  return createDiskHandler(makeEvent({ token, body }));
}

function containsKey(value: unknown, keys: string[]): boolean {
  if (Array.isArray(value)) return value.some((v) => containsKey(v, keys));
  if (value !== null && typeof value === "object") {
    return Object.entries(value).some(([k, v]) => keys.includes(k) || containsKey(v, keys));
  }
  return false;
}

const nameArb = fc
  .string({ minLength: 1, maxLength: 50 })
  .filter((s) => s.trim().length >= 1);
const metadataArb = fc.record({
  name: nameArb,
  creatorLabel: fc.string({ maxLength: 50 }),
  colors: fc.array(fc.constantFrom(...ALLOWED_COLORS), { minLength: 1, maxLength: 4 }),
  labelStyle: fc.constantFrom(...ALLOWED_LABEL_STYLES),
});
const trimmed = (m: { name: string; creatorLabel: string; colors: string[]; labelStyle: string }) => ({
  name: m.name.trim(),
  creatorLabel: m.creatorLabel.trim(),
  colors: m.colors,
  labelStyle: m.labelStyle,
});

// --- create examples -------------------------------------------------------

describe("createDiskHandler (examples)", () => {
  it("first create writes an Identity_Item and a Disk_Item and returns the token with no-store", async () => {
    const { token, res, disk } = await createFirst();
    expect(res.headers?.["Cache-Control"]).toBe("no-store");
    expect(typeof token).toBe("string");
    expect(repo.getAllIdentities()).toHaveLength(1);
    expect(repo.hasIdentity(hashToken(token))).toBe(true);
    expect(repo.getAllDisks()).toHaveLength(1);
    expect(repo.getStoredDisk(disk.diskId)).toBeDefined();
  });

  it("create with a token writes only a Disk_Item and returns no token", async () => {
    const { token } = await createFirst();
    const res = await createWith(token, { ...VALID_BODY, name: "Second" });
    expect(res.statusCode).toBe(201);
    expect(json(res).managementToken).toBeUndefined();
    expect(res.headers?.["Cache-Control"]).toBeUndefined();
    expect(repo.getAllIdentities()).toHaveLength(1);
    expect(repo.getAllDisks()).toHaveLength(2);
  });

  it("a bad Authorization header on create returns 401 and writes nothing", async () => {
    const res = await createDiskHandler(makeEvent({ headers: { Authorization: "Bearer nope" }, body: VALID_BODY }));
    expect(res.statusCode).toBe(401);
    expect(repo.getAllDisks()).toHaveLength(0);
    expect(repo.getAllIdentities()).toHaveLength(0);
  });

  it("invalid bodies write nothing", async () => {
    const bad: unknown[] = [
      undefined,
      "not json",
      { ...VALID_BODY, name: "   " },
      { ...VALID_BODY, colors: [] },
      { ...VALID_BODY, colors: ["not-a-color"] },
      { ...VALID_BODY, labelStyle: "nope" },
    ];
    for (const body of bad) {
      const res = await createDiskHandler(makeEvent({ body }));
      expect(res.statusCode).toBe(400);
      expect(json(res).code).toBe("VALIDATION_ERROR");
    }
    // Also with a valid token
    const { token } = await createFirst();
    const before = repo.getAllDisks().length;
    const res = await createWith(token, { ...VALID_BODY, name: "" });
    expect(res.statusCode).toBe(400);
    expect(repo.getAllDisks()).toHaveLength(before);
    expect(repo.getAllIdentities()).toHaveLength(1);
  });

  it("the 50-disk limit returns 409", async () => {
    const { token } = await createFirst();
    repo.forceCount(MAX_DISKS_PER_IDENTITY);
    const res = await createWith(token);
    expect(res.statusCode).toBe(409);
    expect(json(res).code).toBe("DISK_LIMIT_REACHED");
    expect(repo.getAllDisks()).toHaveLength(1);
  });

  it("two token-less creates yield two identities, tokens and disks; the first token cannot see the second disk", async () => {
    const a = await createFirst();
    const b = await createFirst({ ...VALID_BODY, name: "Other" });
    expect(a.token).not.toBe(b.token);
    expect(repo.getAllIdentities()).toHaveLength(2);
    expect(repo.getAllDisks()).toHaveLength(2);

    const list = json(await listDisksHandler(makeEvent({ token: a.token })));
    expect(list.disks.map((d: { diskId: string }) => d.diskId)).toEqual([a.disk.diskId]);
    const get = await getDiskHandler(makeEvent({ token: a.token }), { diskId: b.disk.diskId });
    expect(get.statusCode).toBe(404);
  });
});

// --- list / get / update examples -----------------------------------------

describe("list, get, update (examples)", () => {
  it("lists only the caller's disks without internal keys", async () => {
    const { token, disk } = await createFirst();
    await createWith(token, { ...VALID_BODY, name: "Two" });
    await createFirst({ ...VALID_BODY, name: "Foreign" });
    const res = await listDisksHandler(makeEvent({ token }));
    expect(res.statusCode).toBe(200);
    const { disks } = json(res);
    expect(disks).toHaveLength(2);
    expect(disks.map((d: { diskId: string }) => d.diskId)).toContain(disk.diskId);
  });

  it("get returns 404 for a non-UUID id, identical to a missing id", async () => {
    const { token } = await createFirst();
    const a = await getDiskHandler(makeEvent({ token }), { diskId: "not-a-uuid" });
    const b = await getDiskHandler(makeEvent({ token }), { diskId: MISSING_ID });
    expect(a.statusCode).toBe(404);
    expect(a.body).toBe(b.body);
  });

  it("update with an invalid body leaves the disk unchanged", async () => {
    const { token, disk } = await createFirst();
    const before = repo.getStoredDisk(disk.diskId);
    const res = await updateDiskHandler(makeEvent({ token, body: { ...VALID_BODY, name: "" } }), {
      diskId: disk.diskId,
    });
    expect(res.statusCode).toBe(400);
    expect(repo.getStoredDisk(disk.diskId)).toEqual(before);
  });

  it("update returns 404 for a missing disk", async () => {
    const { token } = await createFirst();
    const res = await updateDiskHandler(makeEvent({ token, body: VALID_BODY }), { diskId: MISSING_ID });
    expect(res.statusCode).toBe(404);
  });
});

// --- properties ------------------------------------------------------------

describe("handler properties", () => {
  /**
   * Property 5: Every authentication failure produces an identical, generic 401
   * **Validates: Requirements 4.4, 4.7, 4.9**
   */
  it("Property 5: every auth failure yields the same 401", async () => {
    const { disk } = await createFirst();
    const wellFormedUnknown = fc
      .uint8Array({ minLength: 32, maxLength: 32 })
      .map((b) => Buffer.from(b).toString("base64url"));
    const authHeader = fc.oneof(
      fc.constant<string | undefined>(undefined),
      fc.string({ maxLength: 60 }).map((s) => s as string | undefined),
      fc.string({ maxLength: 60 }).map((s) => `Bearer ${s}` as string | undefined),
      wellFormedUnknown.map((t) => `Bearer ${t}` as string | undefined),
      wellFormedUnknown.map((t) => `Basic ${t}` as string | undefined),
    );
    await fc.assert(
      fc.asyncProperty(authHeader, async (header) => {
        const headers: Record<string, string> = header === undefined ? {} : { Authorization: header };
        const event = { headers, body: JSON.stringify(VALID_BODY) } as unknown as APIGatewayProxyEvent;
        const params = { diskId: disk.diskId };
        const results = [
          await listDisksHandler(event),
          await getDiskHandler(event, params),
          await updateDiskHandler(event, params),
        ];
        if (header !== undefined) results.push(await createDiskHandler(event));
        for (const r of results) {
          expect(r.statusCode).toBe(401);
          expect(json(r)).toEqual({ error: "Unauthorized", code: "UNAUTHORIZED" });
        }
      }),
      { numRuns: 50 },
    );
  });

  /**
   * Property 6: Created disks have server-controlled defaults and ignore extra fields
   * **Validates: Requirements 5.7, 5.8, 5.9, 19.7**
   */
  it("Property 6: server-controlled defaults, extra fields ignored", async () => {
    const extras = fc.record(
      {
        diskId: fc.constant("00000000-0000-4000-8000-000000000000"),
        publishedGeneration: fc.integer({ min: 1, max: 99 }),
        pendingUploadCount: fc.integer({ min: 1, max: 99 }),
        totalWorkingSize: fc.integer({ min: 1, max: 99 }),
        totalPublishedSize: fc.integer({ min: 1, max: 99 }),
        sharingEnabled: fc.constant(true),
        savedAt: fc.constant("2000-01-01T00:00:00.000Z"),
        createdAt: fc.constant("2000-01-01T00:00:00.000Z"),
        PK: fc.constant("DISK#evil"),
        GSI1PK: fc.constant("MGMT#evil"),
        draft: fc.constant({ name: "evil" }),
      },
      { requiredKeys: [] },
    );
    await fc.assert(
      fc.asyncProperty(metadataArb, extras, async (meta, extra) => {
        repo.reset();
        const res = await createDiskHandler(makeEvent({ body: { ...extra, ...meta } }));
        expect(res.statusCode).toBe(201);
        const stored = repo.getAllDisks();
        expect(stored).toHaveLength(1);
        const d = stored[0];
        const t = trimmed(meta);
        expect(d.diskId).toMatch(/^[0-9a-f-]{36}$/);
        expect(d.diskId).not.toBe("00000000-0000-4000-8000-000000000000");
        expect(d.PK).toBe(`DISK#${d.diskId}`);
        expect(d.publishedGeneration).toBe(0);
        expect(d.pendingUploadCount).toBe(0);
        expect(d.totalWorkingSize).toBe(0);
        expect(d.totalPublishedSize).toBe(0);
        expect(d.sharingEnabled).toBe(false);
        expect(d.savedAt).toBeUndefined();
        expect(d.createdAt).not.toBe("2000-01-01T00:00:00.000Z");
        expect(d.draft).toEqual(t);
        expect({ name: d.name, creatorLabel: d.creatorLabel, colors: d.colors, labelStyle: d.labelStyle }).toEqual(t);
      }),
      { numRuns: 50 },
    );
  });

  /**
   * Property 7: Update changes only the draft
   * **Validates: Requirements 8.1, 8.2, 19.10**
   */
  it("Property 7: update changes only the draft", async () => {
    await fc.assert(
      fc.asyncProperty(
        metadataArb,
        metadataArb,
        fc.integer({ min: 0, max: 5 }),
        fc.boolean(),
        async (initial, update, pending, saveFirst) => {
          repo.reset();
          const { token, disk } = await createFirst(initial);
          if (saveFirst) {
            const saved = await repo.saveDisk(disk.diskId, hashToken(token), 0);
            expect(saved.outcome).toBe("saved");
          }
          repo.setPendingUploadCount(disk.diskId, pending);
          const before = repo.getStoredDisk(disk.diskId)!;

          const res = await updateDiskHandler(makeEvent({ token, body: update }), { diskId: disk.diskId });
          expect(res.statusCode).toBe(200);
          const after = repo.getStoredDisk(disk.diskId)!;
          const t = trimmed(update);
          expect(after.draft).toEqual(t);
          expect(json(res)).toMatchObject(t);
          expect({ ...after, draft: before.draft }).toEqual(before);
        },
      ),
      { numRuns: 50 },
    );
  });

  /**
   * Property 12: Cross-tenant requests never succeed and never reveal existence (get, update)
   * **Validates: Requirements 7.2, 8.4, 12.1, 12.2, 12.4**
   */
  it("Property 12: cross-tenant get/update look like a missing disk", async () => {
    await fc.assert(
      fc.asyncProperty(metadataArb, metadataArb, async (ownerMeta, attackMeta) => {
        repo.reset();
        const owner = await createFirst(ownerMeta);
        const other = await createFirst();
        const before = repo.getStoredDisk(owner.disk.diskId);

        const getForeign = await getDiskHandler(makeEvent({ token: other.token }), { diskId: owner.disk.diskId });
        const getMissing = await getDiskHandler(makeEvent({ token: other.token }), { diskId: MISSING_ID });
        const updEvent = makeEvent({ token: other.token, body: attackMeta });
        const updForeign = await updateDiskHandler(updEvent, { diskId: owner.disk.diskId });
        const updMissing = await updateDiskHandler(updEvent, { diskId: MISSING_ID });

        expect(getForeign.statusCode).toBe(404);
        expect(getForeign).toEqual(getMissing);
        expect(updForeign.statusCode).toBe(404);
        expect(updForeign).toEqual(updMissing);
        expect(json(updForeign).code).toBe("NOT_FOUND");
        expect(repo.getStoredDisk(owner.disk.diskId)).toEqual(before);
      }),
      { numRuns: 30 },
    );
  });

  /**
   * Property 14: Public responses never contain internal keys or the draft map,
   * and the token field appears only once
   * **Validates: Requirements 5.3, 5.5, 5.6, 13.2, 13.3, 19.8**
   */
  it("Property 14: no internal keys; managementToken only on identity-creating create", async () => {
    await fc.assert(
      fc.asyncProperty(fc.array(metadataArb, { minLength: 1, maxLength: 3 }), async (metas) => {
        repo.reset();
        const first = await createFirst(metas[0]);
        const responses: { res: APIGatewayProxyResult; tokenExpected: boolean }[] = [
          { res: first.res, tokenExpected: true },
        ];
        for (const m of metas.slice(1)) {
          responses.push({ res: await createWith(first.token, m), tokenExpected: false });
        }
        const ids = repo.getAllDisks().map((d) => d.diskId);
        const auth = makeEvent({ token: first.token });
        responses.push({ res: await listDisksHandler(auth), tokenExpected: false });
        for (const diskId of ids) {
          responses.push({ res: await getDiskHandler(auth, { diskId }), tokenExpected: false });
          responses.push({
            res: await updateDiskHandler(makeEvent({ token: first.token, body: metas[0] }), { diskId }),
            tokenExpected: false,
          });
        }
        for (const { res, tokenExpected } of responses) {
          const body = json(res);
          expect(containsKey(body, INTERNAL_KEYS)).toBe(false);
          expect("managementToken" in body).toBe(tokenExpected);
          expect(res.headers?.["Cache-Control"] === "no-store").toBe(tokenExpected);
        }
      }),
      { numRuns: 25 },
    );
  });

  /**
   * Property 15: Create-then-get round trip preserves submitted metadata
   * **Validates: Requirements 19.7**
   */
  it("Property 15: create then get returns the trimmed submitted metadata", async () => {
    await fc.assert(
      fc.asyncProperty(metadataArb, async (meta) => {
        repo.reset();
        const { token, disk } = await createFirst(meta);
        const res = await getDiskHandler(makeEvent({ token }), { diskId: disk.diskId });
        expect(res.statusCode).toBe(200);
        const got = json(res);
        const t = trimmed(meta);
        expect({
          name: got.name,
          creatorLabel: got.creatorLabel,
          colors: got.colors,
          labelStyle: got.labelStyle,
        }).toEqual(t);
      }),
      { numRuns: 50 },
    );
  });
});
