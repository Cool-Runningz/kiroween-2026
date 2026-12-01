import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  SHARE_SECRET_ENV,
  ShareSecretUnavailable,
  checkDisplayableLink,
  deriveSharingToken,
  getShareSecret,
  shareKeyFor,
  shareKeysEqual,
} from "./shareTokens";
import { isValidTokenFormat } from "./tokens";

const HEX_A = "a1".repeat(32);
const HEX_B = "b2".repeat(32);
const secretA = Buffer.from(HEX_A, "hex");
const secretB = Buffer.from(HEX_B, "hex");

describe("shareTokens", () => {
  let saved: string | undefined;
  beforeEach(() => {
    saved = process.env[SHARE_SECRET_ENV];
  });
  afterEach(() => {
    if (saved === undefined) delete process.env[SHARE_SECRET_ENV];
    else process.env[SHARE_SECRET_ENV] = saved;
  });

  describe("getShareSecret", () => {
    it("reads a 32-byte hex secret on each call", () => {
      process.env[SHARE_SECRET_ENV] = HEX_A;
      expect(getShareSecret().equals(secretA)).toBe(true);
      process.env[SHARE_SECRET_ENV] = HEX_B;
      expect(getShareSecret().equals(secretB)).toBe(true);
    });

    it("throws ShareSecretUnavailable when missing or empty", () => {
      delete process.env[SHARE_SECRET_ENV];
      expect(() => getShareSecret()).toThrow(ShareSecretUnavailable);
      process.env[SHARE_SECRET_ENV] = "";
      expect(() => getShareSecret()).toThrow(ShareSecretUnavailable);
    });

    it("throws for a short or non-hex secret without leaking the value", () => {
      for (const bad of ["ab".repeat(31), "zz".repeat(32), "a".repeat(63)]) {
        process.env[SHARE_SECRET_ENV] = bad;
        try {
          getShareSecret();
          expect.unreachable();
        } catch (err) {
          expect(err).toBeInstanceOf(ShareSecretUnavailable);
          expect((err as Error).name).toBe("ShareSecretUnavailable");
          expect((err as Error).message).not.toContain(bad);
        }
      }
    });
  });

  describe("deriveSharingToken", () => {
    it("is deterministic and always a valid 43-character token", () => {
      const a = deriveSharingToken(secretA, "disk-1", 1);
      expect(deriveSharingToken(secretA, "disk-1", 1)).toBe(a);
      expect(a).toHaveLength(43);
      expect(isValidTokenFormat(a)).toBe(true);
    });

    it("changes with secret, diskId and counter", () => {
      const base = deriveSharingToken(secretA, "disk-1", 1);
      expect(deriveSharingToken(secretB, "disk-1", 1)).not.toBe(base);
      expect(deriveSharingToken(secretA, "disk-2", 1)).not.toBe(base);
      expect(deriveSharingToken(secretA, "disk-1", 2)).not.toBe(base);
    });
  });

  describe("shareKeyFor", () => {
    it("prefixes SHARE# and a 64-character hex hash", () => {
      const key = shareKeyFor(deriveSharingToken(secretA, "disk-1", 1));
      expect(key).toMatch(/^SHARE#[0-9a-f]{64}$/);
    });
  });

  describe("shareKeysEqual", () => {
    it("is true for equal values", () => {
      expect(shareKeysEqual("SHARE#abc", "SHARE#abc")).toBe(true);
    });
    it("is false for different values, different lengths and missing values", () => {
      expect(shareKeysEqual("SHARE#abc", "SHARE#abd")).toBe(false);
      expect(shareKeysEqual("SHARE#abc", "SHARE#abcd")).toBe(false);
      expect(shareKeysEqual(undefined, "SHARE#abc")).toBe(false);
      expect(shareKeysEqual("", "")).toBe(false);
    });
  });

  describe("checkDisplayableLink", () => {
    const token = deriveSharingToken(secretA, "disk-1", 3);
    const disk = { diskId: "disk-1", shareCounter: 3, GSI2PK: shareKeyFor(token) };

    it("returns the token and needsNewLink false when the secret matches", () => {
      expect(checkDisplayableLink(secretA, disk)).toEqual({ needsNewLink: false, token });
    });

    it("returns needsNewLink true with no token when the secret changed", () => {
      const result = checkDisplayableLink(secretB, disk);
      expect(result).toEqual({ needsNewLink: true });
    });

    it("returns needsNewLink true when GSI2PK is missing but a counter exists", () => {
      expect(checkDisplayableLink(secretA, { diskId: "disk-1", shareCounter: 3 })).toEqual({
        needsNewLink: true,
      });
    });

    it("returns no token and needsNewLink false when there is no shareCounter", () => {
      expect(checkDisplayableLink(secretA, { diskId: "disk-1" })).toEqual({ needsNewLink: false });
    });
  });
});
