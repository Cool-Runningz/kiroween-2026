// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { ApiError } from "../api/client";
import type { PublishedView } from "../api/shared";
import Router from "../router/Router";
import { navigate, resetNavigationState } from "../router/navigation";
import { useRecipientStore } from "../store/recipientStore";
import { useStore } from "../store";

vi.mock("../api/shared", () => ({ getPublishedView: vi.fn(), requestKeepUrl: vi.fn() }));
vi.mock("../lib/startSound", () => ({ startSound: vi.fn() }));
import { getPublishedView } from "../api/shared";
import { startSound } from "../lib/startSound";

// jsdom cannot judge color contrast; task 20 covers it.
const axeOptions = { rules: { "color-contrast": { enabled: false } } };
const TOKEN = "T".repeat(43);

const view = (over: Partial<PublishedView["disk"]> = {}): PublishedView => ({
  disk: { name: "Summer 24", creatorLabel: "Maya", colors: ["tomato"], labelStyle: "handwritten", savedAt: "2026-01-01T00:00:00Z", ...over },
  files: [{ fileId: "f1", type: "note", text: "SECRET LETTER BODY" }],
});

function stubMotion(reduce: boolean) {
  vi.stubGlobal("matchMedia", (q: string) => ({
    matches: reduce && q.includes("reduce"),
    media: q,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
}

function mount(hash = `#s=${TOKEN}`) {
  window.history.replaceState(null, "", `/d${hash}`);
  return render(<Router />);
}

async function violations(node: Element) {
  return (await axe.run(node, axeOptions)).violations.map((v) => `${v.id}: ${v.help}`);
}

beforeEach(() => {
  window.history.replaceState(null, "", "/");
  resetNavigationState();
  localStorage.clear();
  sessionStorage.clear();
  useRecipientStore.getState().reset();
  useStore.setState({ managementToken: null, muted: true, playSounds: false });
  vi.mocked(getPublishedView).mockResolvedValue(view());
  stubMotion(false);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("RecipientFlow sleeve", () => {
  it("shows the loading status with no name, then the sleeve, with no axe violations", async () => {
    let resolve!: (v: PublishedView) => void;
    vi.mocked(getPublishedView).mockReturnValue(new Promise((r) => (resolve = r)));
    const { container } = mount();
    expect(screen.getAllByRole("status").map((n) => n.textContent)).toContain("Getting your disk");
    expect(screen.queryByText(/Maya|Summer/)).toBeNull();
    expect(await violations(container)).toEqual([]);
    await act(async () => resolve(view()));
    expect(await screen.findByRole("heading", { level: 1, name: "Maya sent you something." })).toBeTruthy();
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    expect(screen.getAllByRole("main")).toHaveLength(1);
    expect(screen.getByText("A private delivery")).toBeTruthy();
    expect(screen.getByText("it's addressed to you")).toBeTruthy();
    expect(screen.getByText("Only people with this link can open it")).toBeTruthy();
    expect(screen.getByRole("checkbox", { name: "Play sounds" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Skip the intro" })).toBeTruthy();
    expect(screen.queryByText(/SECRET LETTER BODY/)).toBeNull();
    expect(document.title).toBe("A disk for you · Floppygram");
    expect(await violations(container)).toEqual([]);
  });

  it("loads once with the fragment token, leaves the fragment and never touches history", async () => {
    const replace = vi.spyOn(window.history, "replaceState");
    replace.mockClear();
    window.history.replaceState(null, "", `/d#s=${TOKEN}`);
    replace.mockClear();
    render(<Router />);
    await screen.findByRole("button", { name: "Open it" });
    expect(getPublishedView).toHaveBeenCalledTimes(1);
    expect(getPublishedView).toHaveBeenCalledWith(TOKEN);
    expect(window.location.hash).toBe(`#s=${TOKEN}`);
    expect(replace).not.toHaveBeenCalled();
    expect(localStorage.length + sessionStorage.length).toBe(0);
  });

  it("uses the generic headline for an empty creator label and wraps a 50-character name", async () => {
    vi.mocked(getPublishedView).mockResolvedValue(view({ creatorLabel: "  ", name: "N".repeat(50) }));
    mount();
    expect(await screen.findByRole("heading", { level: 1, name: "Someone sent you something." })).toBeTruthy();
    expect(screen.getByRole("heading", { level: 1 }).className).toContain("break-words");
  });

  it("shows the Kiro Edition quietly: no chip, in the description only", async () => {
    vi.mocked(getPublishedView).mockResolvedValue(view({ colors: ["ghost-white"] }));
    const { container } = mount();
    await screen.findByRole("button", { name: "Open it" });
    expect(screen.queryByText("Kiro Edition", { selector: "span" })).toBeNull();
    expect(await violations(container)).toEqual([]);
  });

  it("initializes sound only inside Open it, then moves to the reading stage and on to the desk", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(await screen.findByRole("checkbox", { name: "Play sounds" }));
    expect(startSound).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Open it" }));
    expect(startSound).toHaveBeenCalledWith({ choice: "open", playSounds: true });
    const reading = await screen.findByRole("heading", { level: 1, name: /reading it/ });
    await waitFor(() => expect(document.activeElement).toBe(reading));
    expect(screen.getAllByRole("status").map((n) => n.textContent)).toContain("Reading your disk page");
    await waitFor(() => expect((screen.getByRole("button", { name: "Open the disk" }) as HTMLButtonElement).disabled).toBe(false));
    await user.click(screen.getByRole("button", { name: "Open the disk" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Desk for Summer 24" })).toBeTruthy();
    // One load on arrival, one re-check when leaving the sleeve (B-1).
    expect(getPublishedView).toHaveBeenCalledTimes(2);
  });

  it("Skip the intro initializes sound and goes straight to the desk", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(await screen.findByRole("button", { name: "Skip the intro" }));
    expect(startSound).toHaveBeenCalledWith({ choice: "skip", playSounds: false });
    expect(await screen.findByRole("heading", { level: 1, name: "Desk for Summer 24" })).toBeTruthy();
  });

  it("shows the disk already risen under reduced motion and animates otherwise", async () => {
    stubMotion(true);
    const { container, unmount } = mount();
    await screen.findByRole("button", { name: "Open it" });
    expect(container.querySelector(".rise")).toBeNull();
    unmount();
    stubMotion(false);
    useRecipientStore.getState().reset();
    const again = mount();
    await screen.findByRole("button", { name: "Open it" });
    expect(again.container.querySelector(".rise")).not.toBeNull();
  });
});

describe("RecipientFlow failures", () => {
  it("shows a retryable error with focused Try again, no axe violations, then recovers", async () => {
    const user = userEvent.setup();
    vi.mocked(getPublishedView).mockRejectedValueOnce(new TypeError("fetch failed"));
    const { container } = mount();
    const retry = await screen.findByRole("button", { name: "Try again" });
    await waitFor(() => expect(document.activeElement).toBe(retry));
    expect(screen.getByRole("alert").textContent).not.toMatch(/TypeError|fetch failed|500/);
    expect(await violations(container)).toEqual([]);
    await user.click(retry);
    expect(await screen.findByRole("button", { name: "Open it" })).toBeTruthy();
    expect(getPublishedView).toHaveBeenCalledTimes(2);
  });

  it("treats a 5xx as retryable too", async () => {
    vi.mocked(getPublishedView).mockRejectedValue(new ApiError(503, "INTERNAL_ERROR", "x"));
    mount();
    expect(await screen.findByRole("button", { name: "Try again" })).toBeTruthy();
  });

  it("a malformed token shows Link unavailable with no Backend call", async () => {
    mount("#s=short");
    expect(await screen.findByRole("heading", { level: 1, name: "We can't find that disk." })).toBeTruthy();
    expect(getPublishedView).not.toHaveBeenCalled();
  });

  it("maps 404 to the missing screen and 410 to the taken-back screen", async () => {
    vi.mocked(getPublishedView).mockRejectedValue(new ApiError(404, "NOT_FOUND", "x"));
    mount();
    expect(await screen.findByRole("heading", { level: 1, name: "We can't find that disk." })).toBeTruthy();
    cleanup();
    useRecipientStore.getState().reset();
    vi.mocked(getPublishedView).mockRejectedValue(new ApiError(410, "LINK_OFF", "x"));
    mount();
    expect(await screen.findByRole("heading", { level: 1, name: "This disk was taken back." })).toBeTruthy();
  });
});

describe("RecipientFlow re-checks access when leaving the sleeve (B-1)", () => {
  const takenBack = "This disk was taken back.";

  it("Open it after the link was turned off shows the taken-back screen, focused, with no axe violations", async () => {
    const user = userEvent.setup();
    const { container } = mount();
    await screen.findByRole("button", { name: "Open it" });
    vi.mocked(getPublishedView).mockRejectedValue(new ApiError(410, "LINK_OFF", "x"));
    await user.click(screen.getByRole("button", { name: "Open it" }));
    const h1 = await screen.findByRole("heading", { level: 1, name: takenBack });
    await waitFor(() => expect(document.activeElement).toBe(h1));
    expect(screen.queryByRole("button", { name: "Open the disk" })).toBeNull();
    expect(await violations(container)).toEqual([]);
  });

  it("Skip the intro re-checks too", async () => {
    const user = userEvent.setup();
    mount();
    await screen.findByRole("button", { name: "Skip the intro" });
    vi.mocked(getPublishedView).mockRejectedValue(new ApiError(410, "LINK_OFF", "x"));
    await user.click(screen.getByRole("button", { name: "Skip the intro" }));
    expect(await screen.findByRole("heading", { level: 1, name: takenBack })).toBeTruthy();
  });

  it("Eject then Open it re-checks and shows taken back", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(await screen.findByRole("button", { name: "Skip the intro" }));
    await user.click(await screen.findByRole("button", { name: "Eject" }));
    await screen.findByRole("button", { name: "Open it" });
    vi.mocked(getPublishedView).mockRejectedValue(new ApiError(410, "LINK_OFF", "x"));
    await user.click(screen.getByRole("button", { name: "Open it" }));
    expect(await screen.findByRole("heading", { level: 1, name: takenBack })).toBeTruthy();
  });

  it("a failed re-check that is not 404 or 410 keeps the loaded disk", async () => {
    const user = userEvent.setup();
    mount();
    await screen.findByRole("button", { name: "Open it" });
    vi.mocked(getPublishedView).mockRejectedValue(new TypeError("fetch failed"));
    await user.click(screen.getByRole("button", { name: "Open it" }));
    expect(await screen.findByRole("heading", { level: 1, name: /reading it/ })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
  });
});

describe("noindex on /d", () => {
  const robots = () => document.head.querySelectorAll('meta[name="robots"][content="noindex"]').length;

  it("adds noindex while the recipient flow is mounted and removes it after leaving", async () => {
    expect(robots()).toBe(0);
    mount();
    await screen.findByRole("button", { name: "Open it" });
    expect(robots()).toBe(1);
    act(() => navigate("/"));
    expect(robots()).toBe(0);
  });

  it("drops the in-memory token when the flow unmounts", async () => {
    const { unmount } = mount();
    await screen.findByRole("button", { name: "Open it" });
    unmount();
    expect(useRecipientStore.getState().source).toBeNull();
  });
});
