import { describe, expect, it } from "vitest";
import type { FileRecord } from "./fileStore";
import { isInPublishedView, orderPublishedFiles, toPublishedFile } from "./publishedView";

function file(over: Partial<FileRecord> & Pick<FileRecord, "fileId" | "type">): FileRecord {
  return {
    PK: "DISK#d",
    SK: `FILE#${over.fileId}`,
    diskId: "d",
    addedInGeneration: 0,
    ...(over.type === "photo" ? { uploadStatus: "committed" as const } : {}),
    ...over,
  };
}

describe("isInPublishedView", () => {
  const N = 2;
  it("hides items added after N and shows items added at or before N", () => {
    expect(isInPublishedView(file({ fileId: "a", type: "note", addedInGeneration: 3 }), N)).toBe(false);
    expect(isInPublishedView(file({ fileId: "a", type: "note", addedInGeneration: 2 }), N)).toBe(true);
  });
  it("hides items removed at or before N and shows items removed after N", () => {
    expect(isInPublishedView(file({ fileId: "a", type: "note", removedInGeneration: 2 }), N)).toBe(false);
    expect(isInPublishedView(file({ fileId: "a", type: "note", removedInGeneration: 1 }), N)).toBe(false);
    expect(isInPublishedView(file({ fileId: "a", type: "note", removedInGeneration: 3 }), N)).toBe(true);
  });
  it("hides a pending photo even when the generations match", () => {
    expect(isInPublishedView(file({ fileId: "a", type: "photo", uploadStatus: "pending" }), N)).toBe(false);
    expect(isInPublishedView(file({ fileId: "a", type: "photo" }), N)).toBe(true);
  });
});

/**
 * Shared ordering example. The frontend rule (`orderDeskItems` in
 * frontend/src/lib/deskLayout.ts, fixture in deskLayout.test.ts) sorts the same shape of list:
 * type (photo, note, link), then addedInGeneration, then fileId. Keep both in step.
 */
describe("orderPublishedFiles", () => {
  const input = [
    file({ fileId: "n1", type: "note", addedInGeneration: 1 }),
    file({ fileId: "l1", type: "link", addedInGeneration: 0 }),
    file({ fileId: "p2", type: "photo", addedInGeneration: 1 }),
    file({ fileId: "p1b", type: "photo", addedInGeneration: 0 }),
    file({ fileId: "p1a", type: "photo", addedInGeneration: 0 }),
    file({ fileId: "n0", type: "note", addedInGeneration: 0 }),
  ];
  it("orders by type, then generation, then fileId, without mutating the input", () => {
    const copy = [...input];
    expect(orderPublishedFiles(input).map((f) => f.fileId)).toEqual(["p1a", "p1b", "p2", "n0", "n1", "l1"]);
    expect(input).toEqual(copy);
  });
});

describe("toPublishedFile", () => {
  it("projects only allow-listed fields per type", () => {
    const photo = toPublishedFile({
      ...file({ fileId: "p", type: "photo", fileName: "a.jpg", sizeBytes: 5, mimeType: "image/jpeg" }),
      s3Key: "uploads/committed/d/p",
      confirmLeaseId: "x",
      confirmLeaseUntil: 1,
      removedInGeneration: 9,
    });
    expect(photo).toEqual({ fileId: "p", type: "photo", fileName: "a.jpg", sizeBytes: 5, mimeType: "image/jpeg" });
    expect(toPublishedFile(file({ fileId: "n", type: "note", text: "hi" }))).toEqual({
      fileId: "n",
      type: "note",
      text: "hi",
    });
    expect(toPublishedFile(file({ fileId: "l", type: "link", url: "https://e.com", label: "E" }))).toEqual({
      fileId: "l",
      type: "link",
      url: "https://e.com",
      label: "E",
    });
  });
});
