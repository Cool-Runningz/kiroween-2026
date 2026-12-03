// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import type { PublishedView } from "../api/shared";
import { DRIVE_INSERT_MS } from "../components/CrtReadingView";
import RecipientReading from "./RecipientReading";

vi.mock("../lib/soundEngine", async (orig) => ({
  ...(await orig<typeof import("../lib/soundEngine")>()),
  playReading: vi.fn(),
  playEject: vi.fn(),
}));
import { playEject, playReading } from "../lib/soundEngine";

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
  it("logs name and creator as uppercase text, finds counts, announces Disk ready and View items opens the disk", async () => {
    const onOpen = vi.fn();
    const { container } = render(<RecipientReading view={view(FILES)} onOpen={onOpen} onEject={() => {}} />);
    expect(screen.getByText("READING DISK ........ SUMMER 24")).toBeTruthy();
    const viewBtn = screen.getByRole("button", { name: "View items" }) as HTMLButtonElement;
    expect(viewBtn.disabled).toBe(true);
    expect(screen.queryByText("DISK READY.")).toBeNull();
    await screen.findByText("MESSAGE: MAYA");
    await screen.findByText("DISK READY.", {}, { timeout: 6000 });
    expect(viewBtn.disabled).toBe(false);
    expect(screen.getByText("FOUND 1 PHOTO\u00a0\u00a02 LETTERS\u00a0\u00a01 LINK", { normalizer: NBSP })).toBeTruthy();
    expect(screen.getAllByRole("status").some((r) => r.textContent === "Disk ready")).toBe(true);
    expect(screen.getByRole("progressbar", { name: "Reading disk" }).getAttribute("aria-valuenow")).toBe("100");
    const crt = screen.getByRole("group", { name: "Disk reader screen" });
    for (const secret of ["private-name", "SECRET", "my label"]) expect(crt.textContent).not.toContain(secret);
    expect(screen.queryByText(/Nothing is installed/)).toBeNull(); // no footnote
    expect(document.body.textContent).not.toMatch(/browser tab/i);
    expect((await axe.run(container, axeOptions)).violations).toEqual([]);
    expect(onOpen).not.toHaveBeenCalled(); // nothing moves on by itself
    await userEvent.setup().click(viewBtn);
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it("slides the floppy up into the drive slot, then removes it once the disk is in the drive", async () => {
    stubMotion(false);
    const { container } = render(<RecipientReading view={view(FILES)} onOpen={() => {}} onEject={() => {}} />);
    const slot = container.querySelector("[data-disk-in-drive]")?.parentElement ?? container.querySelector(".insert-disk")?.closest(".relative");
    expect(container.querySelector(".insert-disk")).not.toBeNull();
    expect(container.querySelector(".insert-disk")?.closest(".overflow-hidden")).not.toBeNull(); // clipped at the slot
    expect(slot).not.toBeNull();
    await waitFor(() => expect(container.querySelector(".insert-disk")).toBeNull(), { timeout: 6000 });
    expect(container.querySelector("[data-disk-in-drive]")).not.toBeNull();
  });
  it("draws no sliding floppy under reduced motion", () => {
    stubMotion(true);
    const { container } = render(<RecipientReading view={view(FILES)} onOpen={() => {}} onEject={() => {}} />);
    expect(container.querySelector(".insert-disk")).toBeNull();
  });
  it("leaves the drive empty until the insert sound lands, then shows the disk", async () => {
    const { container } = render(<RecipientReading view={view(FILES)} onOpen={() => {}} onEject={() => {}} />);
    expect(container.querySelector("[data-disk-in-drive]")).toBeNull();
    await waitFor(() => expect(container.querySelector("[data-disk-in-drive]")).not.toBeNull(), { timeout: 6000 });
  });
  it("does not say DISK READY. or enable View items until the disk is in the drive", async () => {
    const { container } = render(<RecipientReading view={view(FILES)} onOpen={() => {}} onEject={() => {}} />);
    await new Promise((r) => setTimeout(r, 800)); // the reading steps are done by now
    expect(screen.queryByText("DISK READY.")).toBeNull();
    expect((screen.getByRole("button", { name: "View items" }) as HTMLButtonElement).disabled).toBe(true);
    expect(container.querySelector("[data-disk-in-drive]")).toBeNull();
    await screen.findByText("DISK READY.", {}, { timeout: 6000 });
    expect(container.querySelector("[data-disk-in-drive]")).not.toBeNull();
    expect(DRIVE_INSERT_MS).toBeGreaterThan(800);
  });
  it("omits the MESSAGE line for an empty creator, truncates long names and shows no edition line", async () => {
    render(<RecipientReading view={view(FILES, { creatorLabel: "  ", name: "<script>x</script> " + "n".repeat(50), colors: ["ghost-white"] })} onOpen={() => {}} onEject={() => {}} />);
    await screen.findByText("DISK READY.", {}, { timeout: 6000 });
    expect(screen.queryByText(/^MESSAGE: /)).toBeNull();
    const line = screen.getByText(/^READING DISK \.+ /);
    expect(line.textContent?.endsWith("…")).toBe(true);
    expect(line.textContent).toContain("<SCRIPT>");
    expect(document.body.textContent).not.toMatch(/KIRO EDITION/i);
  });

  it("logs FOUND 0 ITEMS for an empty disk and still gets ready", async () => {
    render(<RecipientReading view={view([])} onOpen={() => {}} onEject={() => {}} />);
    await screen.findByText("FOUND 0 ITEMS", {}, { timeout: 6000 });
    expect(screen.getByText("DISK READY.")).toBeTruthy();
  });

  it("skips the reading steps with no blink, slide or sweep under reduced motion, and View items opens once the disk is in", async () => {
    stubMotion(true);
    const { container } = render(<RecipientReading view={view(FILES)} onOpen={() => {}} onEject={() => {}} />);
    await screen.findByText("DISK READY.", {}, { timeout: 6000 });
    expect((screen.getByRole("button", { name: "View items" }) as HTMLButtonElement).disabled).toBe(false);
    expect(container.querySelector(".blink, .rise")).toBeNull();
    expect(container.querySelector(".transition-\\[width\\]")).toBeNull();
    expect((await axe.run(container, axeOptions)).violations).toEqual([]);
  });

  // Changed in task 5.6: the synthesized whirr is temporarily disabled for the user's listening test, so
  // the reading screen plays nothing on arrival. Restore the old expectation (called once) with the effect.
  it("plays no synthesized whirr on arrival (temporarily disabled; reading-disk.mp3 will replace it)", () => {
    render(<RecipientReading view={view(FILES)} onOpen={() => {}} onEject={() => {}} />);
    expect(playReading).not.toHaveBeenCalled();
  });

  it("has an Eject button on the CRT that plays the eject sound and goes back, available while still reading", async () => {
    const onEject = vi.fn();
    const onOpen = vi.fn();
    const { container } = render(<RecipientReading view={view(FILES)} onOpen={onOpen} onEject={onEject} />);
    const eject = screen.getByRole("button", { name: "Eject floppy" });
    expect(eject.closest('[aria-hidden="true"]')).toBeNull(); // the drive decoration is hidden, the control is not
    expect(screen.queryByText("DISK READY.")).toBeNull(); // still reading
    expect((await axe.run(container, axeOptions)).violations).toEqual([]);
    await userEvent.setup().click(eject);
    expect(playEject).toHaveBeenCalledTimes(1);
    expect(onEject).toHaveBeenCalledTimes(1);
    expect(onOpen).not.toHaveBeenCalled();
  });
  it("reaches Eject by keyboard and keeps a 44px minimum target", async () => {
    const onEject = vi.fn();
    render(<RecipientReading view={view(FILES)} onOpen={() => {}} onEject={onEject} />);
    const user = userEvent.setup();
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Eject floppy" }));
    expect(screen.getByRole("button", { name: "Eject floppy" }).className).toContain("min-h-11");
    expect(screen.getByRole("button", { name: "Eject floppy" }).className).toContain("min-w-11");
    await user.keyboard("{Enter}");
    expect(onEject).toHaveBeenCalledTimes(1);
  });
  it("never logs or fetches anything", async () => {
    const spies = (["log", "info", "warn", "error", "debug"] as const).map((m) => vi.spyOn(console, m));
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    render(<RecipientReading view={view(FILES)} onOpen={() => {}} onEject={() => {}} />);
    await screen.findByText("DISK READY.", {}, { timeout: 6000 });
    expect(fetchSpy).not.toHaveBeenCalled();
    for (const s of spies) expect(s).not.toHaveBeenCalled();
    spies.forEach((s) => s.mockRestore());
  });
});
