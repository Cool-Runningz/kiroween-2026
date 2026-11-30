import { describe, expect, it } from "vitest";
import {
  PHOTO_MAX_BYTES,
  validateCreatorLabel,
  validateDiskName,
  validateLinkLabel,
  validateLinkUrl,
  validateNoteText,
  validatePhoto,
} from "./validation";

const ok = (r: { ok: boolean }) => r.ok;

describe("text bounds", () => {
  it("trims disk name before measuring", () => {
    expect(ok(validateDiskName("   "))).toBe(false);
    expect(ok(validateDiskName(` ${"a".repeat(50)} `))).toBe(true);
    expect(ok(validateDiskName("a".repeat(51)))).toBe(false);
  });
  it("allows an empty From", () => {
    expect(ok(validateCreatorLabel("  "))).toBe(true);
    expect(ok(validateCreatorLabel("a".repeat(51)))).toBe(false);
  });
  it("bounds notes and link labels", () => {
    expect(ok(validateNoteText(""))).toBe(false);
    expect(ok(validateNoteText("a".repeat(10_000)))).toBe(true);
    expect(ok(validateNoteText("a".repeat(10_001)))).toBe(false);
    expect(ok(validateLinkLabel("a".repeat(100)))).toBe(true);
    expect(ok(validateLinkLabel("a".repeat(101)))).toBe(false);
  });
});

describe("validateLinkUrl", () => {
  it("accepts http and https only", () => {
    expect(ok(validateLinkUrl("https://example.com/x"))).toBe(true);
    expect(ok(validateLinkUrl("http://example.com"))).toBe(true);
    expect(ok(validateLinkUrl("javascript:alert(1)"))).toBe(false);
    expect(ok(validateLinkUrl("ftp://example.com"))).toBe(false);
    expect(ok(validateLinkUrl("not a url"))).toBe(false);
  });
  it("limits length to 2,048", () => {
    const base = "https://example.com/";
    expect(ok(validateLinkUrl(base + "a".repeat(2048 - base.length)))).toBe(true);
    expect(ok(validateLinkUrl(base + "a".repeat(2049 - base.length)))).toBe(false);
  });
});

describe("validatePhoto", () => {
  it("accepts matching type and extension within size", () => {
    expect(ok(validatePhoto({ name: "a.JPG", type: "image/jpeg", size: 1 }))).toBe(true);
    expect(ok(validatePhoto({ name: "a.webp", type: "image/webp", size: PHOTO_MAX_BYTES }))).toBe(true);
  });
  it("rejects mismatches, bad types and size bounds", () => {
    expect(ok(validatePhoto({ name: "a.png", type: "image/jpeg", size: 5 }))).toBe(false);
    expect(ok(validatePhoto({ name: "a.gif", type: "image/gif", size: 5 }))).toBe(false);
    expect(ok(validatePhoto({ name: "a", type: "image/png", size: 5 }))).toBe(false);
    expect(ok(validatePhoto({ name: "a.png", type: "image/png", size: 0 }))).toBe(false);
    expect(ok(validatePhoto({ name: "a.png", type: "image/png", size: PHOTO_MAX_BYTES + 1 }))).toBe(false);
  });
});
