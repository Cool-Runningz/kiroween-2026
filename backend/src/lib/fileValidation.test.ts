import { describe, expect, it } from "vitest";
import { FILE_SIZE_LIMIT_BYTES } from "./fileConstants";
import {
  matchesFileSignature,
  validateLink,
  validateNote,
  validatePhotoDeclaration,
} from "./fileValidation";

const photo = (over: Record<string, unknown> = {}) => ({
  fileName: "me.jpg",
  mimeType: "image/jpeg",
  sizeBytes: 1000,
  ...over,
});

describe("validatePhotoDeclaration", () => {
  it("accepts a valid declaration and trims the name", () => {
    const r = validatePhotoDeclaration(photo({ fileName: "  me.JPG " }));
    expect(r).toEqual({ ok: true, value: { fileName: "me.JPG", mimeType: "image/jpeg", sizeBytes: 1000 } });
  });

  it("accepts exactly the size limit and rejects one byte more", () => {
    expect(validatePhotoDeclaration(photo({ sizeBytes: FILE_SIZE_LIMIT_BYTES })).ok).toBe(true);
    const r = validatePhotoDeclaration(photo({ sizeBytes: FILE_SIZE_LIMIT_BYTES + 1 }));
    expect(r.ok === false && r.code).toBe("FILE_TOO_LARGE");
  });

  it.each([0, -1, 1.5, "10", null])("rejects size %s as VALIDATION_ERROR", (sizeBytes) => {
    const r = validatePhotoDeclaration(photo({ sizeBytes }));
    expect(r.ok === false && r.code).toBe("VALIDATION_ERROR");
  });

  it("rejects a type outside the three allowed", () => {
    const r = validatePhotoDeclaration(photo({ mimeType: "image/gif", fileName: "a.gif" }));
    expect(r.ok === false && r.code).toBe("UNSUPPORTED_FILE_TYPE");
  });

  it("rejects an extension that does not match the type", () => {
    const r = validatePhotoDeclaration(photo({ fileName: "a.png" }));
    expect(r.ok === false && r.code).toBe("UNSUPPORTED_FILE_TYPE");
    expect(validatePhotoDeclaration(photo({ fileName: "noext" })).ok).toBe(false);
  });

  it("rejects empty and over-long file names without echoing them", () => {
    expect(validatePhotoDeclaration(photo({ fileName: "   " })).ok).toBe(false);
    const long = `${"a".repeat(98)}.jpg`; // 102 chars
    const r = validatePhotoDeclaration(photo({ fileName: long }));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.message).not.toContain("aaaa");
  });
});

describe("validateNote", () => {
  it("trims and enforces 1 to 10,000 characters", () => {
    expect(validateNote({ text: "  hi " })).toEqual({ ok: true, value: { text: "hi" } });
    expect(validateNote({ text: "   " }).ok).toBe(false);
    expect(validateNote({ text: "a".repeat(10_000) }).ok).toBe(true);
    expect(validateNote({ text: "a".repeat(10_001) }).ok).toBe(false);
    expect(validateNote({ text: 5 }).ok).toBe(false);
  });
});

describe("validateLink", () => {
  const link = (over: Record<string, unknown> = {}) => ({ url: "https://example.com/x", label: "Ex", ...over });

  it("accepts http and https", () => {
    expect(validateLink(link()).ok).toBe(true);
    expect(validateLink(link({ url: "http://example.com" })).ok).toBe(true);
  });

  it.each(["javascript:alert(1)", "file:///etc/passwd", "ftp://x.com", "not a url"])("rejects %s", (url) => {
    const r = validateLink(link({ url }));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.message).not.toContain(url);
  });

  it("enforces URL length 2,048 and label length 100", () => {
    const base = "https://example.com/";
    expect(validateLink(link({ url: base + "a".repeat(2048 - base.length) })).ok).toBe(true);
    expect(validateLink(link({ url: base + "a".repeat(2049 - base.length) })).ok).toBe(false);
    expect(validateLink(link({ label: "a".repeat(100) })).ok).toBe(true);
    expect(validateLink(link({ label: "a".repeat(101) })).ok).toBe(false);
    expect(validateLink(link({ label: "  " })).ok).toBe(false);
  });
});

describe("matchesFileSignature", () => {
  const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
  const jpg = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 0]);
  const webp = Uint8Array.from([0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x45, 0x42, 0x50]);

  it("matches each type and rejects mismatches", () => {
    expect(matchesFileSignature("image/png", png)).toBe(true);
    expect(matchesFileSignature("image/jpeg", jpg)).toBe(true);
    expect(matchesFileSignature("image/webp", webp)).toBe(true);
    expect(matchesFileSignature("image/png", jpg)).toBe(false);
    expect(matchesFileSignature("image/webp", png)).toBe(false);
    expect(matchesFileSignature("image/jpeg", new Uint8Array())).toBe(false);
    expect(matchesFileSignature("image/gif", png)).toBe(false);
  });
});
