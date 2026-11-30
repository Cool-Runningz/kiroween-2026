import { describe, expect, it } from "vitest";
import {
  BACKEND_COLORS,
  BACKEND_LABEL_STYLES,
  CURATED_COLORS,
  CURATED_LABEL_STYLES,
  buildColors,
  isGhostEdition,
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

  it("round-trips colors and label styles", () => {
    for (const c of CURATED_COLORS) expect(plasticFromColors(buildColors(c, true))).toBe(c);
    for (const s of CURATED_LABEL_STYLES) {
      expect(labelStyleFromBackend(toBackendLabelStyle(s))).toBe(s);
    }
  });

  it("puts the plastic color first and ghost-white second only when ghost is on", () => {
    expect(buildColors("blue", false)).toEqual(["ocean-blue"]);
    expect(buildColors("blue", true)).toEqual(["ocean-blue", "ghost-white"]);
    expect(isGhostEdition(["ocean-blue", "ghost-white"])).toBe(true);
    expect(isGhostEdition(["ocean-blue"])).toBe(false);
    expect(isGhostEdition([])).toBe(false);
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
