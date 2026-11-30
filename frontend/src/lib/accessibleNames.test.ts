import { describe, expect, it } from "vitest";
import {
  cancelUploadName,
  editName,
  noteTitle,
  openLetterName,
  openLinkName,
  openPhotoName,
  removeName,
  removeUploadName,
  tryAgainName,
} from "./accessibleNames";

describe("noteTitle", () => {
  it("uses the trimmed first line", () => {
    expect(noteTitle("  Read me first \nsecond line")).toBe("Read me first");
  });
  it("falls back to Note when the first line is empty", () => {
    expect(noteTitle("")).toBe("Note");
    expect(noteTitle("   \nbody")).toBe("Note");
    expect(noteTitle(undefined)).toBe("Note");
  });
  it("caps at 60 characters", () => {
    expect(noteTitle("a".repeat(100))).toBe("a".repeat(60));
  });
  it("handles CRLF", () => {
    expect(noteTitle("Hello\r\nWorld")).toBe("Hello");
  });
});

describe("names", () => {
  it("matches the frame's shapes", () => {
    expect(openPhotoName("SPARKLERS.JPG")).toBe("Open photo: SPARKLERS.JPG");
    expect(openLetterName("Dear Maya\nbody")).toBe("Open letter: Dear Maya");
    expect(openLinkName("Our playlist", "example.com")).toBe("Open link: Our playlist, example.com, in a new tab");
    expect(editName("note", "Dear Maya")).toBe("Edit letter: Dear Maya");
    expect(editName("link", "Our playlist")).toBe("Edit link: Our playlist");
    expect(removeName("photo", "a.jpg")).toBe("Remove photo: a.jpg");
    expect(removeName("note", "Dear Maya")).toBe("Remove letter: Dear Maya");
    expect(cancelUploadName("a.jpg")).toBe("Cancel upload: a.jpg");
    expect(tryAgainName("a.jpg")).toBe("Try again: a.jpg");
    expect(removeUploadName("a.jpg")).toBe("Remove: a.jpg");
  });
});
