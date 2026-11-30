import { describe, expect, it } from "vitest";
import { computeDeskLayout, orderDeskItems, type DeskLayoutInput } from "./deskLayout";

const items = (n: number): DeskLayoutInput[] =>
  Array.from({ length: n }, (_, i) => ({ fileId: `file-${i}`, kind: (["photo", "note", "link"] as const)[i % 3]! }));

describe("computeDeskLayout", () => {
  it("handles 0 items", () => {
    expect(computeDeskLayout([], 3)).toEqual([]);
  });

  it("is deterministic and stable per fileId", () => {
    expect(computeDeskLayout(items(20), 4)).toEqual(computeDeskLayout(items(20), 4));
    const a = computeDeskLayout([{ fileId: "x", kind: "photo" }], 3)[0]!;
    const b = computeDeskLayout([{ fileId: "x", kind: "photo" }, { fileId: "y", kind: "note" }], 3)[0]!;
    expect(a.rotateDeg).toBe(b.rotateDeg);
  });

  it("keeps rotation within -6..6 for 100 items", () => {
    for (const r of computeDeskLayout(items(100), 4)) {
      expect(r.rotateDeg).toBeGreaterThanOrEqual(-6);
      expect(r.rotateDeg).toBeLessThanOrEqual(6);
    }
  });

  it("returns results in input order, row-major by zone", () => {
    const out = computeDeskLayout(items(100), 4);
    expect(out.map((r) => r.fileId)).toEqual(items(100).map((i) => i.fileId));
    out.forEach((r, i) => expect(r.zoneIndex).toBe(i));
    for (let i = 1; i < out.length; i++) {
      const prev = out[i - 1]!;
      const cur = out[i]!;
      const prevRow = Math.floor(prev.zoneIndex / 4);
      const curRow = Math.floor(cur.zoneIndex / 4);
      expect(curRow).toBeGreaterThanOrEqual(prevRow);
      if (curRow === prevRow) expect(cur.x).toBeGreaterThan(prev.x);
      else expect(cur.y).toBeGreaterThan(prev.y);
    }
  });

  it("treats a bad column count as one column", () => {
    const out = computeDeskLayout(items(3), 0);
    expect(out[2]!.y).toBeGreaterThan(out[1]!.y);
  });

  it("gives a single item no offset jitter", () => {
    const [r] = computeDeskLayout(items(1), 3);
    expect(r!.x).toBe(0);
    expect(r!.y).toBe(0);
  });
});

describe("orderDeskItems", () => {
  it("orders by type, then generation, then fileId, without mutating the input", () => {
    const input = [
      { fileId: "b", type: "link" as const, addedInGeneration: 0 },
      { fileId: "d", type: "photo" as const, addedInGeneration: 2 },
      { fileId: "c", type: "photo" as const, addedInGeneration: 1 },
      { fileId: "a", type: "photo" as const, addedInGeneration: 1 },
      { fileId: "n", type: "note" as const, addedInGeneration: 5 },
    ];
    const copy = [...input];
    expect(orderDeskItems(input).map((i) => i.fileId)).toEqual(["a", "c", "d", "n", "b"]);
    expect(input).toEqual(copy);
  });
});
