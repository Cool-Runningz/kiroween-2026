import { describe, expect, it } from "vitest";
import {
  BACKEND_COLORS,
  BACKEND_LABEL_STYLES,
  COLOR_LABELS,
  CURATED_COLORS,
  CURATED_LABEL_STYLES,
  buildColors,
  editionFromColors,
  editionOf,
  labelStyleFromBackend,
  plasticFromColors,
  toBackendColor,
  toBackendLabelStyle,
  truncateLabel,
} from "./diskOptions";

describe("diskOptions", () => {
  it("maps every curated color to a distinct backend-allowed word", () => {
    const out = CURATED_COLORS.map(toBackendColor);
    for (const w of out) expect(BACKEND_COLORS).toContain(w);
    expect(new Set(out).size).toBe(CURATED_COLORS.length);
    expect(out).not.toContain("ghost-white");
  });

  it("maps every curated label style to a distinct backend-allowed word", () => {
    const out = CURATED_LABEL_STYLES.map(toBackendLabelStyle);
    for (const w of out) expect(BACKEND_LABEL_STYLES).toContain(w);
    expect(new Set(out).size).toBe(CURATED_LABEL_STYLES.length);
  });

  it("reads a stored neon (the retired Stickers style) as handwritten", () => {
    expect(labelStyleFromBackend("neon")).toBe("handwritten");
  });
  it("round-trips colors and label styles", () => {
    for (const c of CURATED_COLORS) expect(plasticFromColors(buildColors(c))).toBe(c);
    for (const s of CURATED_LABEL_STYLES) {
      expect(labelStyleFromBackend(toBackendLabelStyle(s))).toBe(s);
    }
  });

  it("kiro round-trips through pumpkin and is the only Kiro Edition plastic", () => {
    expect(buildColors("kiro")).toEqual(["pumpkin"]);
    expect(buildColors("blue")).toEqual(["ocean-blue"]);
    expect(plasticFromColors(["pumpkin"])).toBe("kiro");
    expect(editionOf("kiro")).toBe("kiro");
    expect(editionOf("blue")).toBe("none");
  });

  it("reads any stored ghost-white as kiro and never writes it", () => {
    expect(plasticFromColors(["ghost-white"])).toBe("kiro");
    expect(plasticFromColors(["ocean-blue", "ghost-white"])).toBe("kiro");
    expect(editionFromColors(["ghost-white"])).toBe("kiro");
    expect(editionFromColors(["ocean-blue"])).toBe("none");
    expect(editionFromColors([])).toBe("none");
    for (const c of CURATED_COLORS) expect(buildColors(c)).not.toContain("ghost-white");
  });

  it("names plastics by their swatch names", () => {
    expect(CURATED_COLORS.map((c) => COLOR_LABELS[c])).toEqual(["Tomato", "Blue", "Mustard", "Black", "Green", "Kiro purple"]);
  });

  it("falls back for unknown stored values", () => {
    expect(plasticFromColors(["classic-gray"])).toBe("tomato");
    expect(plasticFromColors([])).toBe("tomato");
    expect(labelStyleFromBackend("nope")).toBe("handwritten");
  });

  it("truncates long labels and leaves short ones alone", () => {
    expect(truncateLabel("  Maya  ")).toBe("Maya");
    expect(truncateLabel("123456789012")).toBe("123456789012");
    const t = truncateLabel("A very long disk name");
    expect(Array.from(t).length).toBeLessThanOrEqual(12);
    expect(t.endsWith("…")).toBe(true);
  });
});
