import { describe, expect, it } from "vitest";
import { capacityState } from "./capacity";

describe("capacityState", () => {
  it("is ok below 70%", () => {
    const s = capacityState(34.9);
    expect(s.tone).toBe("ok");
    expect(s.label).toBeNull();
    expect(s.message).toBe("");
  });

  it("turns mustard at 70% and tomato with a label at 90%", () => {
    expect(capacityState(35).tone).toBe("warn");
    expect(capacityState(44.9).tone).toBe("warn");
    const s = capacityState(45);
    expect(s.tone).toBe("danger");
    expect(s.label).toBe("Almost full");
  });

  it("announces about N MB left when under 10% remains", () => {
    const s = capacityState(46.2);
    expect(s.nearFull).toBe(true);
    expect(s.message).toBe("only about 3.8 MB left.");
    expect(capacityState(45).nearFull).toBe(false);
  });

  it("reports full", () => {
    const s = capacityState(50);
    expect(s.full).toBe(true);
    expect(s.label).toBe("Full");
    expect(s.nearFull).toBe(false);
    expect(s.message).toContain("the disk is full");
    expect(s.percent).toBe(100);
  });

  it("builds aria-valuetext and clamps bad input", () => {
    expect(capacityState(12.34).valueText).toBe("12.3 of 50 megabytes used");
    expect(capacityState(-5).percent).toBe(0);
    expect(capacityState(500).percent).toBe(100);
    expect(capacityState(Number.NaN).percent).toBe(0);
  });
});
