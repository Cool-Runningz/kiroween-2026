import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { ALLOWED_COLORS, ALLOWED_LABEL_STYLES } from "./diskOptions";
import { parseRequestBody, validateDiskMetadata } from "./validation";

const valid = {
  name: "Mix",
  creatorLabel: "Me",
  colors: [ALLOWED_COLORS[0]],
  labelStyle: ALLOWED_LABEL_STYLES[0],
};

describe("parseRequestBody", () => {
  it("rejects absent, empty, non-JSON and non-object bodies", () => {
    for (const raw of [null, "", "{nope", "[]", "null", "42", '"s"']) {
      const r = parseRequestBody(raw);
      expect(r.ok).toBe(false);
    }
  });

  it("accepts a JSON object", () => {
    expect(parseRequestBody('{"a":1}')).toEqual({ ok: true, value: { a: 1 } });
  });

  it("rejects a body over 16 KB and accepts one at exactly 16 KB", () => {
    const over = JSON.stringify({ x: "a".repeat(16 * 1024) });
    expect(parseRequestBody(over).ok).toBe(false);
    const overhead = JSON.stringify({ x: "" }).length;
    const exact = JSON.stringify({ x: "a".repeat(16 * 1024 - overhead) });
    expect(Buffer.byteLength(exact)).toBe(16 * 1024);
    expect(parseRequestBody(exact).ok).toBe(true);
  });

  it("counts bytes, not characters", () => {
    const multi = JSON.stringify({ x: "é".repeat(9000) });
    expect(multi.length).toBeLessThan(16 * 1024);
    expect(parseRequestBody(multi).ok).toBe(false);
  });

  it("does not echo the body in the message", () => {
    const r = parseRequestBody("{secret-token-value");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.message).not.toContain("secret-token-value");
  });
});

describe("validateDiskMetadata boundaries", () => {
  it("accepts name of exactly 50 characters and rejects 51", () => {
    expect(validateDiskMetadata({ ...valid, name: "a".repeat(50) }).ok).toBe(true);
    const r = validateDiskMetadata({ ...valid, name: "a".repeat(51) });
    expect(r).toMatchObject({ ok: false, field: "name" });
  });

  it("rejects name that is empty after trim", () => {
    expect(validateDiskMetadata({ ...valid, name: "   " })).toMatchObject({ ok: false, field: "name" });
    expect(validateDiskMetadata({ ...valid, name: "" })).toMatchObject({ ok: false, field: "name" });
  });

  it("trims name and creatorLabel", () => {
    const r = validateDiskMetadata({ ...valid, name: "  Hi  ", creatorLabel: " Bo " });
    expect(r).toMatchObject({ ok: true, value: { name: "Hi", creatorLabel: "Bo" } });
  });

  it("accepts empty creatorLabel, 50 chars, rejects 51", () => {
    expect(validateDiskMetadata({ ...valid, creatorLabel: "" }).ok).toBe(true);
    expect(validateDiskMetadata({ ...valid, creatorLabel: "  " }).ok).toBe(true);
    expect(validateDiskMetadata({ ...valid, creatorLabel: "b".repeat(50) }).ok).toBe(true);
    expect(validateDiskMetadata({ ...valid, creatorLabel: "b".repeat(51) })).toMatchObject({
      ok: false,
      field: "creatorLabel",
    });
  });

  it("accepts 1 and 4 colors, rejects 0 and 5", () => {
    expect(validateDiskMetadata({ ...valid, colors: ALLOWED_COLORS.slice(0, 1) }).ok).toBe(true);
    expect(validateDiskMetadata({ ...valid, colors: ALLOWED_COLORS.slice(0, 4) }).ok).toBe(true);
    expect(validateDiskMetadata({ ...valid, colors: [] })).toMatchObject({ ok: false, field: "colors" });
    expect(validateDiskMetadata({ ...valid, colors: ALLOWED_COLORS.slice(0, 5) })).toMatchObject({
      ok: false,
      field: "colors",
    });
  });

  it("rejects unknown color and unknown label style", () => {
    expect(validateDiskMetadata({ ...valid, colors: ["nope"] })).toMatchObject({ ok: false, field: "colors" });
    expect(validateDiskMetadata({ ...valid, labelStyle: "nope" })).toMatchObject({
      ok: false,
      field: "labelStyle",
    });
  });

  it("rejects wrong types", () => {
    expect(validateDiskMetadata({ ...valid, name: 5 }).ok).toBe(false);
    expect(validateDiskMetadata({ ...valid, creatorLabel: null }).ok).toBe(false);
    expect(validateDiskMetadata({ ...valid, colors: "classic-gray" }).ok).toBe(false);
    expect(validateDiskMetadata({ ...valid, labelStyle: undefined }).ok).toBe(false);
    expect(validateDiskMetadata(null).ok).toBe(false);
    expect(validateDiskMetadata([]).ok).toBe(false);
  });

  it("ignores unrelated fields", () => {
    const r = validateDiskMetadata({ ...valid, extra: "x", publishedGeneration: 9 });
    expect(r.ok).toBe(true);
    if (r.ok) expect(Object.keys(r.value).sort()).toEqual(["colors", "creatorLabel", "labelStyle", "name"]);
  });

  it("error messages never echo the submitted value", () => {
    const secret = "SUPER-SECRET-VALUE-" + "z".repeat(60);
    const inputs = [
      { ...valid, name: secret },
      { ...valid, creatorLabel: secret },
      { ...valid, colors: [secret] },
      { ...valid, labelStyle: secret },
    ];
    for (const input of inputs) {
      const r = validateDiskMetadata(input);
      expect(r.ok).toBe(false);
      if (!r.ok) {
        expect(r.message).not.toContain("SUPER-SECRET");
        expect(r.field).not.toContain("SUPER-SECRET");
      }
    }
  });
});

/**
 * Feature: phase-2-disk-persistence, Property 11: Validation accepts exactly the inputs within the documented bounds
 * **Validates: Requirements 11.2, 11.3, 11.4, 11.5, 19.9**
 */
describe("Property 11", () => {
  const ws = fc.constantFrom("", " ", "  ", "\t", "\n");
  // Text of core length 0..60 padded with whitespace, so trimmed length straddles the bounds.
  const text = fc
    .tuple(ws, fc.string({ unit: fc.constantFrom("a", "B", "7", "é", "-", "😀"), minLength: 0, maxLength: 60 }), ws)
    .map(([l, c, r]) => l + c + r);
  const anyString = fc.oneof(
    text,
    fc.constantFrom(...ALLOWED_COLORS),
    fc.string({ maxLength: 12 }),
  );
  const colors = fc.oneof(
    fc.array(fc.constantFrom(...ALLOWED_COLORS), { minLength: 0, maxLength: 6 }),
    fc.array(anyString, { minLength: 0, maxLength: 6 }),
  );
  const labelStyle = fc.oneof(fc.constantFrom(...ALLOWED_LABEL_STYLES), anyString);

  it("accepts iff all bounds hold, and stores trimmed values", () => {
    fc.assert(
      fc.property(text, text, colors, labelStyle, (name, creatorLabel, cs, ls) => {
        const tn = name.trim();
        const tl = creatorLabel.trim();
        const allowedColors: readonly string[] = ALLOWED_COLORS;
        const allowedStyles: readonly string[] = ALLOWED_LABEL_STYLES;
        const expected =
          tn.length >= 1 &&
          tn.length <= 50 &&
          tl.length <= 50 &&
          cs.length >= 1 &&
          cs.length <= 4 &&
          cs.every((c) => allowedColors.includes(c)) &&
          allowedStyles.includes(ls);

        const r = validateDiskMetadata({ name, creatorLabel, colors: cs, labelStyle: ls });
        expect(r.ok).toBe(expected);
        if (r.ok) {
          expect(r.value.name).toBe(tn);
          expect(r.value.creatorLabel).toBe(tl);
        }
      }),
      { numRuns: 500 },
    );
  });
});
