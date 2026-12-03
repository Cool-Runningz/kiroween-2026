import { describe, expect, it } from "vitest";
import { messageFor, NETWORK_ERROR } from "./errorMessages";

const REQ_13_CODES = [
  "DISK_FULL",
  "ITEM_LIMIT_REACHED",
  "FILE_TOO_LARGE",
  "UNSUPPORTED_FILE_TYPE",
  "UPLOAD_INVALID",
  "STALE_WRITE",
  "CONFIRMATION_IN_PROGRESS",
  "OPERATION_IN_PROGRESS",
  "UPLOAD_NOT_FOUND",
  "NOT_FOUND",
  "INTERNAL_ERROR",
  NETWORK_ERROR,
];

describe("messageFor", () => {
  it("gives every Requirement 13 code its own plain message with no status codes", () => {
    for (const code of REQ_13_CODES) {
      const text = messageFor(code, { fileName: "a.jpg" });
      expect(text.length).toBeGreaterThan(0);
      expect(text).not.toMatch(/\b(400|404|409|500)\b|stack|undefined|\{/);
    }
  });

  it("maps each Phase 5 sharing code to its exact design.md message", () => {
    const expected: Record<string, string> = {
      NOT_SAVED_YET: "Publish the floppy first. Nobody can open it until it has been published once.",
      NO_LINK_YET: "This floppy doesn't have a link yet. Turn the link on first.",
      LINK_OFF: "This floppy was taken back.",
      CLIPBOARD_FAILED: "Couldn't copy the link. Select it and copy it by hand.",
    };
    for (const [code, text] of Object.entries(expected)) {
      expect(messageFor(code)).toBe(text);
      expect(messageFor(code)).not.toBe(messageFor("INTERNAL_ERROR"));
      expect(text).not.toMatch(/\b(4\d\d|5\d\d)\b|stack|undefined|\{|\}|https?:|#s=/);
    }
  });

  it("names the file and the limit for FILE_TOO_LARGE and UNSUPPORTED_FILE_TYPE", () => {
    expect(messageFor("FILE_TOO_LARGE", { fileName: "big.jpg" })).toMatch(/big\.jpg.*10 MB/);
    expect(messageFor("UNSUPPORTED_FILE_TYPE", { fileName: "n.pdf" })).toMatch(/n\.pdf.*JPEG, PNG and WebP/);
  });

  it("names the file and the room left for DISK_FULL", () => {
    expect(messageFor("DISK_FULL", { fileName: "p.png", remainingMb: 2.34 })).toMatch(/p\.png.*2\.3 MB/);
  });

  it("uses the same 'still finishing' wording for both in-progress codes", () => {
    expect(messageFor("OPERATION_IN_PROGRESS")).toBe(messageFor("CONFIRMATION_IN_PROGRESS"));
    expect(messageFor("OPERATION_IN_PROGRESS")).toMatch(/finishing/);
  });

  it("falls back to the generic retryable message for unknown codes and never echoes the code", () => {
    expect(messageFor("SOMETHING_NEW")).toBe(messageFor("INTERNAL_ERROR"));
    expect(messageFor("toString")).toBe(messageFor("INTERNAL_ERROR"));
    expect(messageFor("SOMETHING_NEW")).not.toContain("SOMETHING_NEW");
  });
});
