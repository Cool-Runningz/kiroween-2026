// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import type { PublicDisk } from "../api/disks";
import { useStore } from "../store";
import SleeveScreen from "./SleeveScreen";

vi.mock("../api/disks", () => ({ getDisk: vi.fn() }));
import { getDisk } from "../api/disks";

// jsdom cannot judge color contrast; task 20 covers it.
const axeOptions = { rules: { "color-contrast": { enabled: false } } };

const disk: PublicDisk = {
  diskId: "d1",
  name: "Summer 24",
  creatorLabel: "Maya",
  colors: ["tomato"],
  labelStyle: "handwritten",
  publishedGeneration: 0,
  pendingUploadCount: 0,
  sharingEnabled: false,
  totalWorkingSize: 0,
  totalPublishedSize: 0,
  createdAt: "2026-01-01T00:00:00Z",
};

function stubMotion(reduce: boolean) {
  vi.stubGlobal("matchMedia", (q: string) => ({
    matches: reduce && q.includes("reduce"),
    media: q,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
}

function setup() {
  const onOpen = vi.fn();
  const onSkip = vi.fn();
  const onGesture = vi.fn();
  const view = render(<SleeveScreen diskId="d1" onOpen={onOpen} onSkip={onSkip} onGesture={onGesture} />);
  return { onOpen, onSkip, onGesture, ...view };
}

beforeEach(() => {
  vi.mocked(getDisk).mockResolvedValue(disk);
  useStore.setState({ managementToken: "test-token", disks: [], playSounds: false, muted: true });
  stubMotion(false);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("SleeveScreen", () => {
  it("fetches the disk, has no axe violations, one h1 and one Open it control", async () => {
    const { container } = setup();
    expect(await screen.findByRole("heading", { level: 1, name: "Summer 24 is ready." })).toBeTruthy();
    expect(getDisk).toHaveBeenCalledWith("d1", "test-token");
    expect(screen.getAllByRole("button", { name: "Open it" })).toHaveLength(1);
    expect(screen.queryByText(/sent you something/i)).toBeNull();
    expect(screen.queryByText(/keep this|share/i)).toBeNull();
    expect(container.querySelector("[aria-hidden='true'] button, [aria-hidden='true'] a")).toBeNull();
    // Phase 6 contrast fix: small eyebrow on felt is paper/90 (paper/80 was 4.41:1 at the lightest dot).
    expect(screen.getByText("Your disk").className).toContain("text-paper/90");
    const results = await axe.run(container, axeOptions);
    expect(results.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
  });

  it("gives the disk one accessible description on the Open it button", async () => {
    setup();
    const open = await screen.findByRole("button", { name: "Open it" });
    expect(open.getAttribute("aria-describedby")).toBeTruthy();
    expect(screen.getByText(/Floppy disk named Summer 24, from Maya/)).toBeTruthy();
  });

  it("tabs Open it, Play sounds, Skip the intro in order and opens with Enter or Space", async () => {
    const user = userEvent.setup();
    const { onOpen, onGesture } = setup();
    await screen.findByRole("button", { name: "Open it" });
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Open it" }));
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole("checkbox", { name: "Play sounds" }));
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Skip the intro" }));
    await user.tab({ shift: true });
    await user.tab({ shift: true });
    await user.keyboard("{Enter}");
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(onGesture).toHaveBeenCalledWith({ choice: "open", playSounds: false });
    await user.keyboard(" ");
    expect(onOpen).toHaveBeenCalledTimes(2);
  });

  it("opens on Enter when nothing is focused, and once only when a control is focused", async () => {
    const user = userEvent.setup();
    const { onOpen } = setup();
    await screen.findByRole("button", { name: "Open it" });
    await user.keyboard("{Enter}");
    expect(onOpen).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole("checkbox", { name: "Play sounds" }));
    await user.keyboard("{Enter}");
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it("Skip the intro goes to the desk and passes the Play sounds choice", async () => {
    const user = userEvent.setup();
    const { onOpen, onSkip, onGesture } = setup();
    await user.click(await screen.findByRole("checkbox", { name: "Play sounds" }));
    expect(useStore.getState().playSounds).toBe(true);
    await user.click(screen.getByRole("button", { name: "Skip the intro" }));
    expect(onSkip).toHaveBeenCalledTimes(1);
    expect(onOpen).not.toHaveBeenCalled();
    expect(onGesture).toHaveBeenCalledWith({ choice: "skip", playSounds: true });
  });

  it("starts with Play sounds unchecked", async () => {
    setup();
    expect((await screen.findByRole("checkbox", { name: "Play sounds" })) as HTMLInputElement).toHaveProperty("checked", false);
  });

  it("opens when the decorative sleeve is clicked", async () => {
    const user = userEvent.setup();
    const { onOpen, container } = setup();
    await screen.findByRole("button", { name: "Open it" });
    await user.click(container.querySelector("[aria-hidden='true']") as HTMLElement);
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it("shows the disk already risen, with no animation class, under reduced motion", async () => {
    stubMotion(true);
    const { container } = setup();
    await screen.findByRole("button", { name: "Open it" });
    expect(container.querySelector(".rise")).toBeNull();
  });

  it("animates the rise when motion is allowed", async () => {
    const { container } = setup();
    await screen.findByRole("button", { name: "Open it" });
    expect(container.querySelector(".rise")).not.toBeNull();
  });

  it("shows a retry-free error with a My disks link when the disk cannot load", async () => {
    vi.mocked(getDisk).mockRejectedValue(new Error("boom"));
    const { container } = setup();
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.getByRole("link", { name: "My disks" })).toBeTruthy();
    const results = await axe.run(container, axeOptions);
    expect(results.violations).toEqual([]);
  });

  it("shows the edition chip and names the edition in the description for a Kiro disk, with no axe violations", async () => {
    vi.mocked(getDisk).mockResolvedValue({ ...disk, colors: ["ghost-white"] });
    const { container } = setup();
    await screen.findByRole("button", { name: "Open it" });
    expect(screen.queryByText("Kiro Edition", { selector: "span" })).toBeNull();
    expect(screen.getByText(/Kiro purple plastic, Kiro Edition\./)).toBeTruthy();
    const results = await axe.run(container, axeOptions);
    expect(results.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
  });

  it("shows no edition chip for a standard disk", async () => {
    setup();
    await screen.findByRole("button", { name: "Open it" });
    expect(screen.queryByText("Kiro Edition", { selector: "span" })).toBeNull();
  });
});
