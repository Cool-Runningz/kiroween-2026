import { describe, expect, it } from "vitest";
import { capacityState, formatUsed } from "./capacity";

describe("capacityState", () => {
  it("is ok below 70%", () => {
    const s = capacityState(17.4);
    expect(s.tone).toBe("ok");
    expect(s.label).toBeNull();
    expect(s.message).toBe("");
  });

  it("turns mustard at 70% and tomato with a label at 90%", () => {
    expect(capacityState(17.5).tone).toBe("warn");
    expect(capacityState(22.4).tone).toBe("warn");
    const s = capacityState(22.5);
    expect(s.tone).toBe("danger");
    expect(s.label).toBe("Almost full");
  });

  it("announces about N MB left when under 10% remains", () => {
    const s = capacityState(23.1);
    expect(s.nearFull).toBe(true);
    expect(s.message).toBe("only about 1.9 MB left.");
    expect(capacityState(22.5).nearFull).toBe(false);
  });

  it("reports full", () => {
    const s = capacityState(25);
    expect(s.full).toBe(true);
    expect(s.label).toBe("Full");
    expect(s.nearFull).toBe(false);
    expect(s.message).toContain("the disk is full");
    expect(s.percent).toBe(100);
  });

  it("builds aria-valuetext and clamps bad input", () => {
    expect(capacityState(12.34).valueText).toBe("12.3 of 25 megabytes used");
    expect(capacityState(-5).percent).toBe(0);
    expect(capacityState(500).percent).toBe(100);
    expect(capacityState(Number.NaN).percent).toBe(0);
  });
  it("formats tiny sizes in bytes and KB, MB with one decimal from 0.1 MB", () => {
    expect(formatUsed(0)).toBe("0 B");
    expect(formatUsed(70 / 1048576)).toBe("70 B");
    expect(formatUsed(12 * 1024 / 1048576)).toBe("12 KB");
    expect(formatUsed(0.1)).toBe("0.1 MB");
    expect(formatUsed(12.34)).toBe("12.3 MB");
    expect(formatUsed(1 / 1048576, true)).toBe("1 byte");
    expect(capacityState(70 / 1048576).valueText).toBe("70 bytes of 25 megabytes used");
  });
});
