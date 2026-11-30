import { describe, expect, it } from "vitest";
import { hostOf, isNavigableUrl } from "./links";

describe("isNavigableUrl", () => {
  it("accepts http and https", () => {
    expect(isNavigableUrl("https://example.com/a?b=1")).toBe(true);
    expect(isNavigableUrl("http://example.com")).toBe(true);
  });
  it("rejects other schemes and junk", () => {
    for (const u of ["javascript:alert(1)", "data:text/html,hi", "file:///etc/passwd", "ftp://x.com", "mailto:a@b.c", "example.com", "", "   ", "//x.com"]) {
      expect(isNavigableUrl(u)).toBe(false);
    }
    expect(isNavigableUrl(undefined)).toBe(false);
    expect(isNavigableUrl(null)).toBe(false);
  });
});

describe("hostOf", () => {
  it("returns the host only", () => {
    expect(hostOf("https://example.com/path?q=1#x")).toBe("example.com");
    expect(hostOf("http://example.com:8080/x")).toBe("example.com:8080");
  });
  it("returns an empty string when not navigable", () => {
    expect(hostOf("javascript:alert(1)")).toBe("");
    expect(hostOf("nope")).toBe("");
    expect(hostOf(undefined)).toBe("");
  });
});
