import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { generateManagementToken, hashToken, isValidTokenFormat } from "./tokens";

const BASE64URL_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_".split("");
const tokenShaped = fc
  .array(fc.constantFrom(...BASE64URL_CHARS), { minLength: 43, maxLength: 43 })
  .map((chars) => chars.join(""));

describe("token utilities (examples)", () => {
  it("hashes a known value to its SHA-256 hex digest", () => {
    expect(hashToken("abc")).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
  });

  it("rejects padding, wrong lengths, and non-base64url characters", () => {
    expect(isValidTokenFormat("a".repeat(42))).toBe(false);
    expect(isValidTokenFormat("a".repeat(44))).toBe(false);
    expect(isValidTokenFormat("a".repeat(42) + "=")).toBe(false);
    expect(isValidTokenFormat("a".repeat(42) + "+")).toBe(false);
    expect(isValidTokenFormat("a".repeat(42) + "/")).toBe(false);
    expect(isValidTokenFormat("")).toBe(false);
    expect(isValidTokenFormat(undefined as unknown as string)).toBe(false);
  });
});

describe("token utilities (properties)", () => {
  // Property 2: Token format and uniqueness
  // Validates: Requirements 3.1, 3.4, 19.4
  it("Property 2: generated tokens are valid and unique across 1,000 samples", () => {
    const tokens = Array.from({ length: 1000 }, () => generateManagementToken());
    for (const token of tokens) {
      expect(token).toHaveLength(43);
      expect(isValidTokenFormat(token)).toBe(true);
    }
    expect(new Set(tokens).size).toBe(tokens.length);
  });

  // Property 2 (negative half): anything not exactly 43 base64url chars is invalid
  it("Property 2: isValidTokenFormat is false for strings that are not exactly 43 base64url characters", () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 100 }), (s) => {
        const expected = s.length === 43 && /^[A-Za-z0-9_-]+$/.test(s);
        expect(isValidTokenFormat(s)).toBe(expected);
      }),
      { numRuns: 500 },
    );
    fc.assert(
      fc.property(tokenShaped, (s) => isValidTokenFormat(s)),
      { numRuns: 200 },
    );
  });

  // Property 3: Token hashing is deterministic, one-way-shaped, and non-revealing
  // Validates: Requirements 3.2, 3.3, 19.3
  it("Property 3: hashing is deterministic, 64 lowercase hex, and never equals the input", () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 100 }), (s) => {
        const h = hashToken(s);
        expect(hashToken(s)).toBe(h);
        expect(h).toMatch(/^[0-9a-f]{64}$/);
        expect(h).not.toBe(s);
      }),
      { numRuns: 200 },
    );
  });

  it("Property 3: the digest of a token does not contain the token", () => {
    fc.assert(
      fc.property(tokenShaped, (token) => {
        expect(hashToken(token).includes(token)).toBe(false);
      }),
      { numRuns: 200 },
    );
  });
});
