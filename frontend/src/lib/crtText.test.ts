import { describe, expect, it } from "vitest";
import { crtText } from "./crtText";
import { keepLetter, letterFileName } from "./keepLetter";

describe("crtText", () => {
  it("uppercases and collapses spaces", () => {
    expect(crtText("  summer   mix ", 20)).toBe("SUMMER MIX");
  });
  it("strips control characters", () => {
    expect(crtText("a\u0000b\u001bc\nd", 20)).toBe("A B C D");
  });
  it("keeps script-like text as plain text", () => {
    expect(crtText("<script>alert(1)</script>", 40)).toBe("<SCRIPT>ALERT(1)</SCRIPT>");
  });
  it("truncates a 50-character name to 20 with an ellipsis", () => {
    const out = crtText("a".repeat(50), 20);
    expect(Array.from(out)).toHaveLength(20);
    expect(out.endsWith("…")).toBe(true);
  });
  it("leaves a name of exactly max length alone", () => {
    expect(crtText("b".repeat(20), 20)).toBe("B".repeat(20));
  });
  it("returns an empty string for empty or missing input", () => {
    expect(crtText("", 20)).toBe("");
    expect(crtText(undefined, 20)).toBe("");
  });
});

describe("keepLetter", () => {
  it("names the file from the first line", () => {
    expect(letterFileName("Dear Maya\nHappy birthday")).toBe("Dear Maya.txt");
  });
  it("makes script-like and path-like titles safe", () => {
    const name = letterFileName("<script>../x</script>");
    expect(name).toMatch(/^[A-Za-z0-9 ._()-]+\.txt$/);
    expect(name).not.toContain("/");
    expect(name).not.toContain("<");
  });
  it("falls back when nothing usable is left", () => {
    expect(letterFileName("日本語")).toBe("Letter.txt");
    expect(letterFileName("")).toBe("Note.txt");
  });
  it("caps long titles", () => {
    expect(letterFileName("x".repeat(50) + "y".repeat(50)).length).toBeLessThanOrEqual(64);
  });
  it("builds a text/plain blob with the full text", async () => {
    const { blob, fileName } = keepLetter("Hello\nWorld");
    expect(blob.type).toContain("text/plain");
    expect(await blob.text()).toBe("Hello\nWorld");
    expect(fileName).toBe("Hello.txt");
  });
});
