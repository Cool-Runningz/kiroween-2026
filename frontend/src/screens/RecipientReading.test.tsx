// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import type { PublishedView } from "../api/shared";
import RecipientReading from "./RecipientReading";

vi.mock("../lib/soundEngine", async (orig) => ({ ...(await orig<typeof import("../lib/soundEngine")>()), playReading: vi.fn() }));
import { playReading } from "../lib/soundEngine";

// jsdom cannot judge color contrast; the contrast sweep (task 9.11) covers it.
const axeOptions = { rules: { "color-contrast": { enabled: false } } };

const view = (files: PublishedView["files"], over: Partial<PublishedView["disk"]> = {}): PublishedView => ({
  disk: { name: "Summer 24", creatorLabel: "Maya", colors: ["tomato"], labelStyle: "handwritten", savedAt: "2026-01-01T00:00:00Z", ...over },
  files,
});
const FILES = [
  { fileId: "a", type: "photo", fileName: "private-name.jpg" },
  { fileId: "b", type: "note", text: "SECRET LETTER BODY" },
  { fileId: "c", type: "note", text: "another" },
  { fileId: "d", type: "link", label: "my label", url: "https://example.com" },
] as unknown as PublishedView["files"];

function stubMotion(reduce: boolean) {
  vi.stubGlobal("matchMedia", (q: string) => ({
    matches: reduce && q.includes("reduce"),
    media: q,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
}
const NBSP = (t: string) => t;

beforeEach(() => stubMotion(false));
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("RecipientReading", () => {
  it("logs name and creator as uppercase text, finds counts, announces Disk ready and opens", async () => {
    const onOpen = vi.fn();
    const { container } = render(<RecipientReading view={view(FILES)} onOpen={onOpen} />);
    expect(screen.getByText("READING DISK ........ SUMMER 24")).toBeTruthy();
    const open = screen.getByRole("button", { name: "Open the disk" }) as HTMLButtonElement;
    expect(open.disabled).toBe(true);
    expect(screen.queryByText("DISK READY.")).toBeNull();
    await screen.findByText("FROM MAYA");
    await screen.findByText("DISK READY.");
    expect(open.disabled).toBe(false);
    expect(screen.getByText("FOUND 1 PHOTO\u00a0\u00a02 LETTERS\u00a0\u00a01 LINK", { normalizer: NBSP })).toBeTruthy();
    expect(screen.getAllByRole("status").some((r) => r.textContent === "Disk ready")).toBe(true);
    expect(screen.getByRole("progressbar", { name: "Reading disk" }).getAttribute("aria-valuenow")).toBe("100");
    const crt = screen.getByRole("group", { name: "Disk reader screen" });
    for (const secret of ["private-name", "SECRET", "my label"]) expect(crt.textContent).not.toContain(secret);
    expect(screen.getByText("Nothing is installed, and nothing is saved to your computer unless you choose Keep this.")).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/browser tab/i);
    expect((await axe.run(container, axeOptions)).violations).toEqual([]);
    await userEvent.setup().click(open);
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it("omits the FROM line for an empty creator, truncates long names and shows no edition line", async () => {
    render(<RecipientReading view={view(FILES, { creatorLabel: "  ", name: "<script>x</script> " + "n".repeat(50), colors: ["ghost-white"] })} onOpen={() => {}} />);
    await screen.findByText("DISK READY.");
    expect(screen.queryByText(/^FROM /)).toBeNull();
    const line = screen.getByText(/^READING DISK \.+ /);
    expect(line.textContent?.endsWith("…")).toBe(true);
    expect(line.textContent).toContain("<SCRIPT>");
    expect(document.body.textContent).not.toMatch(/KIRO EDITION/i);
  });

  it("logs FOUND 0 ITEMS for an empty disk and still gets ready", async () => {
    render(<RecipientReading view={view([])} onOpen={() => {}} />);
    await screen.findByText("FOUND 0 ITEMS");
    expect(screen.getByText("DISK READY.")).toBeTruthy();
  });

  it("shows the ready state at once with no blink, slide or sweep under reduced motion", async () => {
    stubMotion(true);
    const { container } = render(<RecipientReading view={view(FILES)} onOpen={() => {}} />);
    expect(screen.getByText("DISK READY.")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Open the disk" }) as HTMLButtonElement).disabled).toBe(false);
    expect(container.querySelector(".blink, .rise")).toBeNull();
    expect(container.querySelector(".transition-\\[width\\]")).toBeNull();
    expect((await axe.run(container, axeOptions)).violations).toEqual([]);
  });

  // Changed in task 5.6: the synthesized whirr is temporarily disabled for the user's listening test, so
  // the reading screen plays nothing on arrival. Restore the old expectation (called once) with the effect.
  it("plays no synthesized whirr on arrival (temporarily disabled; reading-disk.mp3 will replace it)", () => {
    render(<RecipientReading view={view(FILES)} onOpen={() => {}} />);
    expect(playReading).not.toHaveBeenCalled();
  });

  it("never logs or fetches anything", async () => {
    const spies = (["log", "info", "warn", "error", "debug"] as const).map((m) => vi.spyOn(console, m));
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    render(<RecipientReading view={view(FILES)} onOpen={() => {}} />);
    await screen.findByText("DISK READY.");
    expect(fetchSpy).not.toHaveBeenCalled();
    for (const s of spies) expect(s).not.toHaveBeenCalled();
    spies.forEach((s) => s.mockRestore());
  });
});
