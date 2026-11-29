import type { APIGatewayProxyEvent } from "aws-lambda";
import fc from "fast-check";
import { beforeEach, describe, expect, it } from "vitest";
import {
  createFakeDisksRepository,
  type FakeDisksRepository,
} from "../test/fakeDisksRepository";
import { authenticate } from "./auth";
import { generateManagementToken, hashToken } from "./tokens";

const BASE64URL_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_".split("");
const tokenShaped = fc
  .array(fc.constantFrom(...BASE64URL_CHARS), { minLength: 43, maxLength: 43 })
  .map((chars) => chars.join(""));

const DISK_INPUT = {
  diskId: "11111111-1111-4111-8111-111111111111",
  name: "Disk",
  creatorLabel: "",
  colors: ["red"],
  labelStyle: "plain",
  createdAt: "2026-01-01T00:00:00.000Z",
};

function eventWith(
  headers: Record<string, string> | null,
  extra: Partial<APIGatewayProxyEvent> = {},
): APIGatewayProxyEvent {
  return { headers, ...extra } as unknown as APIGatewayProxyEvent;
}

let repo: FakeDisksRepository;

beforeEach(() => {
  repo = createFakeDisksRepository();
});

async function seedIdentity(token: string) {
  await repo.createDiskWithNewIdentity({ ...DISK_INPUT, tokenHash: hashToken(token) });
}

describe("authenticate (examples)", () => {
  it.each(["Authorization", "authorization", "AUTHORIZATION", "aUtHoRiZaTiOn"])(
    "accepts the header name %s",
    async (name) => {
      const token = generateManagementToken();
      await seedIdentity(token);
      const result = await authenticate(eventWith({ [name]: `Bearer ${token}` }), repo);
      expect(result).toEqual({ ok: true, tokenHash: hashToken(token) });
    },
  );

  it("fails when the header is missing or headers are null", async () => {
    expect(await authenticate(eventWith({}), repo)).toEqual({ ok: false });
    expect(await authenticate(eventWith(null), repo)).toEqual({ ok: false });
  });

  it("fails for a wrong scheme or missing token", async () => {
    const token = generateManagementToken();
    await seedIdentity(token);
    for (const value of [`Basic ${token}`, token, `bearer ${token}`, "Bearer", "Bearer "]) {
      expect(await authenticate(eventWith({ Authorization: value }), repo)).toEqual({ ok: false });
    }
  });

  it("fails for a malformed token", async () => {
    for (const bad of ["short", "a".repeat(42), "a".repeat(44), "a".repeat(42) + "=", `${"a".repeat(42)}!`]) {
      expect(await authenticate(eventWith({ Authorization: `Bearer ${bad}` }), repo)).toEqual({
        ok: false,
      });
    }
  });

  it("fails for a well-formed token with no Identity_Item", async () => {
    const token = generateManagementToken();
    expect(await authenticate(eventWith({ Authorization: `Bearer ${token}` }), repo)).toEqual({
      ok: false,
    });
  });

  it("authenticates a valid token whose Identity_Item has zero disks", async () => {
    const token = generateManagementToken();
    await seedIdentity(token);
    await repo.deleteDisk(DISK_INPUT.diskId, hashToken(token));
    expect(repo.getAllDisks()).toHaveLength(0);
    const result = await authenticate(eventWith({ Authorization: `Bearer ${token}` }), repo);
    expect(result).toEqual({ ok: true, tokenHash: hashToken(token) });
  });

  it("ignores a token supplied in the path, query string, or body", async () => {
    const token = generateManagementToken();
    await seedIdentity(token);
    const event = eventWith({}, {
      path: `/disks/${token}`,
      pathParameters: { token },
      queryStringParameters: { token, managementToken: token },
      body: JSON.stringify({ token, managementToken: token }),
    });
    expect(await authenticate(event, repo)).toEqual({ ok: false });
  });
});

describe("Property 4: Authorization header lookup is case-insensitive", () => {
  /**
   * **Validates: Requirements 4.2**
   */
  it("extracts the same token under any casing of the header name", async () => {
    const casing = fc
      .array(fc.boolean(), { minLength: 13, maxLength: 13 })
      .map((flags) =>
        [..."authorization"].map((c, i) => (flags[i] ? c.toUpperCase() : c)).join(""),
      );
    await fc.assert(
      fc.asyncProperty(tokenShaped, casing, async (token, name) => {
        const local = createFakeDisksRepository();
        await local.createDiskWithNewIdentity({ ...DISK_INPUT, tokenHash: hashToken(token) });
        const result = await authenticate(eventWith({ [name]: `Bearer ${token}` }), local);
        expect(result).toEqual({ ok: true, tokenHash: hashToken(token) });
      }),
      { numRuns: 100 },
    );
  });
});

describe("Property 13: Authentication depends only on the Identity_Item", () => {
  /**
   * **Validates: Requirements 4.5, 4.6, 4.7, 4.8, 19.13**
   */
  it("succeeds iff an Identity_Item exists, regardless of disk count or list/count results", async () => {
    await fc.assert(
      fc.asyncProperty(
        tokenShaped,
        fc.boolean(),
        fc.boolean(),
        fc.boolean(),
        async (token, hasIdentity, deleteDisk, forceEmpty) => {
          const local = createFakeDisksRepository();
          if (hasIdentity) {
            await local.createDiskWithNewIdentity({ ...DISK_INPUT, tokenHash: hashToken(token) });
            if (deleteDisk) await local.deleteDisk(DISK_INPUT.diskId, hashToken(token));
          }
          if (forceEmpty) {
            local.forceList([]);
            local.forceCount(0);
          }
          const result = await authenticate(eventWith({ Authorization: `Bearer ${token}` }), local);
          expect(result.ok).toBe(hasIdentity);
          if (result.ok) expect(result.tokenHash).toBe(hashToken(token));
        },
      ),
      { numRuns: 100 },
    );
  });
});
