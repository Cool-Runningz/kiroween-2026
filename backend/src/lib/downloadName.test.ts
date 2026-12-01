import { describe, expect, it } from "vitest";
import { sanitizeDownloadName } from "./downloadName";

const SAFE = /^[A-Za-z0-9 ._()-]{1,104}$/;

describe("sanitizeDownloadName", () => {
  it("keeps a clean name", () => {
    expect(sanitizeDownloadName("Beach day (1).png", "image/png")).toBe("Beach day (1).png");
  });

  it("strips accents", () => {
    expect(sanitizeDownloadName("café.jpg", "image/jpeg")).toBe("cafe.jpg");
  });

  it("replaces quotes, slashes, semicolons, backslashes and control characters", () => {
    const out = sanitizeDownloadName('a"b/c;d\\e\r\nf.png', "image/png");
    expect(out).toMatch(SAFE);
    expect(out).toBe("a_b_c_d_e_f.png");
  });

  it("collapses runs and trims edges", () => {
    expect(sanitizeDownloadName("..  __a   b__ ..png", "image/png")).toBe("a b.png");
  });

  it("cuts the base to 100 characters", () => {
    const out = sanitizeDownloadName(`${"a".repeat(300)}.webp`, "image/webp");
    expect(out).toBe(`${"a".repeat(99)}.webp`);
    expect(out.length).toBe(104);
    expect(sanitizeDownloadName(`${"a".repeat(300)}.png`, "image/png")).toBe(`${"a".repeat(100)}.png`);
  });

  it("normalizes a matching extension and appends the right one otherwise", () => {
    expect(sanitizeDownloadName("pic.JPEG", "image/jpeg")).toBe("pic.jpg");
    expect(sanitizeDownloadName("pic.gif", "image/png")).toBe("pic.gif.png");
  });

  it("falls back to photo.<ext> when nothing is left", () => {
    expect(sanitizeDownloadName("", "image/webp")).toBe("photo.webp");
    expect(sanitizeDownloadName("日本語", "image/png")).toBe("photo.png");
    expect(sanitizeDownloadName("._ .", "image/png")).toBe("photo.png");
    expect(sanitizeDownloadName(".png", "image/png")).toBe("photo.png");
  });
});
