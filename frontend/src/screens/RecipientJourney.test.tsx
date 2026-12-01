// @vitest-environment jsdom
// Task 9.12: whole-journey checks for the recipient flow. Uses the real API module and a spied
// fetch, so it covers what the per-screen tests do not: keyboard-only use, reload, the creator
// opening their own link, console output, request origins and the Back button.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import Router from "../router/Router";
import { resetNavigationState } from "../router/navigation";
import { useRecipientStore } from "../store/recipientStore";
import { useStore } from "../store";

vi.mock("../lib/startSound", () => ({ startSound: vi.fn() }));

const TOKEN = "T".repeat(43);
const MGMT = "MGMT-SECRET-TOKEN-VALUE";
const MGMT_KEY = "floppygram:management-token";
const API = "https://api.example.test";
const PREVIEW = "https://s3.example.test/preview-photo?X-Amz-Signature=sig123";

const VIEW = {
  disk: { name: "Summer 24", creatorLabel: "Maya", colors: ["tomato"], labelStyle: "handwritten", savedAt: "2026-01-01T00:00:00Z" },
  files: [
    { fileId: "p1", type: "photo", fileName: "pic.jpg", sizeBytes: 2048, previewUrl: PREVIEW },
    { fileId: "n1", type: "note", text: "Dear you\nbody text" },
  ],
};

let fetchSpy: ReturnType<typeof vi.fn>;
let consoleSpies: ReturnType<typeof vi.spyOn>[];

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

/** Tabs until the focused element has this accessible name (aria-label or text). */
async function tabTo(user: ReturnType<typeof userEvent.setup>, name: string) {
  for (let i = 0; i < 40; i++) {
    await user.tab();
    const el = document.activeElement as HTMLElement | null;
    const label = el?.getAttribute("aria-label") ?? el?.textContent ?? "";
    if (label.trim() === name) return el!;
  }
  throw new Error(`could not tab to "${name}"`);
}

const everythingPrinted = () => JSON.stringify(consoleSpies.flatMap((s) => s.mock.calls));

function expectNoSecretsPrinted() {
  const out = everythingPrinted();
  expect(out).not.toContain(TOKEN);
  expect(out).not.toContain(MGMT);
  expect(out).not.toContain("X-Amz");
  expect(out).not.toContain("sig123");
}

beforeEach(() => {
  vi.stubEnv("VITE_API_BASE_URL", API);
  window.history.replaceState(null, "", "/");
  resetNavigationState();
  localStorage.clear();
  sessionStorage.clear();
  useRecipientStore.getState().reset();
  useStore.setState({ managementToken: null, muted: true, playSounds: false });
  stubMotion(false);
  fetchSpy = vi.fn(async (url: string) =>
    String(url).endsWith("/shared/disk")
      ? new Response(JSON.stringify(VIEW), { status: 200, headers: { "Content-Type": "application/json" } })
      : new Response(JSON.stringify({ code: "NOT_FOUND", error: "no" }), { status: 404, headers: { "Content-Type": "application/json" } }),
  );
  vi.stubGlobal("fetch", fetchSpy);
  Object.assign(URL, { createObjectURL: vi.fn(() => "blob:x"), revokeObjectURL: vi.fn() });
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  consoleSpies = (["log", "info", "warn", "error", "debug"] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => {}));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("recipient journey", () => {
  it("works by keyboard alone: sleeve, reading, desk, open item, Keep, close, Eject, with the fragment, requests and console clean", async () => {
    const user = userEvent.setup();
    const replace = vi.spyOn(window.history, "replaceState");
    window.history.replaceState(null, "", `/d#s=${TOKEN}`);
    replace.mockClear();
    render(<Router />);
    const hash = `#s=${TOKEN}`;

    await tabTo(user, "Open it");
    await user.keyboard("{Enter}");
    const reading = await screen.findByRole("heading", { level: 1, name: /reading it/ });
    await waitFor(() => expect(document.activeElement).toBe(reading));
    await waitFor(() => expect((screen.getByRole("button", { name: "Open the disk" }) as HTMLButtonElement).disabled).toBe(false));
    await tabTo(user, "Open the disk");
    await user.keyboard("{Enter}");
    expect(await screen.findByRole("heading", { level: 1, name: "Desk for Summer 24" })).toBeTruthy();

    const opener = await tabTo(user, "Open letter: Dear you");
    await user.keyboard("{Enter}");
    const dialog = await screen.findByRole("dialog");
    await tabTo(user, "Keep this");
    await user.keyboard("{Enter}");
    await waitFor(() => expect(screen.getAllByRole("status").map((n) => n.textContent)).toContain("Download started"));
    expect(dialog.contains(document.activeElement)).toBe(true);
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(opener);

    await tabTo(user, "Eject");
    await user.keyboard("{Enter}");
    const sleeve = await screen.findByRole("heading", { level: 1, name: "Maya sent you something." });
    await waitFor(() => expect(document.activeElement).toBe(sleeve));

    // Fragment kept through every stage change, and the address bar never edited.
    expect(window.location.hash).toBe(hash);
    expect(replace).not.toHaveBeenCalled();
    expect(localStorage.length + sessionStorage.length).toBe(0);

    // Two requests (arrival, then the access re-check on Open it), to the API host, with the token only in Authorization.
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    for (const call of fetchSpy.mock.calls) {
      const [url, init] = call as [string, RequestInit];
      expect(url).toBe(`${API}/shared/disk`);
      expect((init.headers as Record<string, string>).Authorization).toBe(`Bearer ${TOKEN}`);
    }
    expectNoSecretsPrinted();
    for (const spy of consoleSpies) expect(spy).not.toHaveBeenCalled();
  });

  it("sends requests only to the configured API host, including Keep on a photo", async () => {
    const user = userEvent.setup();
    fetchSpy.mockImplementation(async (url: string) =>
      new Response(
        JSON.stringify(String(url).endsWith("/shared/disk") ? VIEW : { url: "https://s3.example.test/dl?X-Amz-Signature=sig123", expiresAt: "x" }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );
    const real = window.location;
    mount();
    await user.click(await screen.findByRole("button", { name: "Skip the intro" }));
    await user.click(await screen.findByRole("button", { name: "Open photo: pic.jpg" }));
    // Replace only `assign`, so the real hash stays readable.
    const assign = vi.fn();
    Object.defineProperty(window, "location", { configurable: true, value: { ...real, hash: real.hash, assign } });
    await user.click(screen.getByRole("button", { name: "Keep this" }));
    await waitFor(() => expect(assign).toHaveBeenCalled());
    Object.defineProperty(window, "location", { configurable: true, value: real });

    // Arrival, the re-check on Skip the intro, then the Keep download.
    expect(fetchSpy).toHaveBeenCalledTimes(3);
    for (const call of fetchSpy.mock.calls) expect(new URL(call[0] as string).origin).toBe(API);
    expect(fetchSpy.mock.calls[2][0]).toBe(`${API}/shared/files/p1/download`);
    expectNoSecretsPrinted();
  });

  it("reload keeps access: unmount, reset the store and mount again with the same hash", async () => {
    const first = mount();
    await screen.findByRole("button", { name: "Open it" });
    first.unmount();
    useRecipientStore.getState().reset();
    expect(window.location.hash).toBe(`#s=${TOKEN}`);
    render(<Router />);
    expect(await screen.findByRole("heading", { level: 1, name: "Maya sent you something." })).toBeTruthy();
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    for (const call of fetchSpy.mock.calls) expect((call[1] as RequestInit).headers).toMatchObject({ Authorization: `Bearer ${TOKEN}` });
  });

  it("ignores #t= on a recipient screen: Link unavailable, no request, fragment untouched", async () => {
    const replace = vi.spyOn(window.history, "replaceState");
    window.history.replaceState(null, "", "/d#t=some-management-token");
    replace.mockClear();
    render(<Router />);
    expect(await screen.findByRole("heading", { level: 1, name: "We can't find that disk." })).toBeTruthy();
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(replace).not.toHaveBeenCalled();
    expect(window.location.hash).toBe("#t=some-management-token");
  });

  it("a creator opening their own link keeps the stored Management_Token and sees no creator controls", async () => {
    localStorage.setItem(MGMT_KEY, MGMT);
    sessionStorage.setItem("other-session-key", "x");
    useStore.setState({ managementToken: MGMT });
    const user = userEvent.setup();
    mount();
    await user.click(await screen.findByRole("button", { name: "Skip the intro" }));
    await screen.findByRole("heading", { level: 1, name: "Desk for Summer 24" });

    expect(localStorage.length).toBe(1);
    expect(localStorage.getItem(MGMT_KEY)).toBe(MGMT);
    expect(sessionStorage.length).toBe(1);
    expect(sessionStorage.getItem("other-session-key")).toBe("x");
    expect(useStore.getState().managementToken).toBe(MGMT);
    const names = screen.getAllByRole("button").map((b) => b.getAttribute("aria-label") ?? b.textContent ?? "");
    for (const n of names) expect(n).not.toMatch(/^(Add|Edit|Remove|Save|Rename|Share|Upload|Delete|My disks)/i);
    expect(screen.queryByRole("link", { name: /my disks/i })).toBeNull();
    expect(document.body.textContent).not.toContain(MGMT);

    for (const call of fetchSpy.mock.calls) {
      expect(JSON.stringify(call)).not.toContain(MGMT);
      expect(String(call[0])).not.toMatch(/\/disks/);
    }
    expectNoSecretsPrinted();
  });

  it("shows the sleeve, reading and desk without the sleeve rise, blink or sweep under reduced motion", async () => {
    stubMotion(true);
    const user = userEvent.setup();
    const { container } = mount();
    await screen.findByRole("button", { name: "Open it" });
    expect(container.querySelector(".rise, .blink")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Open it" }));
    await screen.findByRole("button", { name: "Open the disk" });
    expect(container.querySelector(".rise, .blink")).toBeNull();
    expect((screen.getByRole("button", { name: "Open the disk" }) as HTMLButtonElement).disabled).toBe(false);
    await user.click(screen.getByRole("button", { name: "Open the disk" }));
    await screen.findByRole("heading", { level: 1, name: "Desk for Summer 24" });
    await user.click(screen.getByRole("button", { name: "Open letter: Dear you" }));
    expect(screen.getByRole("dialog").outerHTML).not.toMatch(/animate-|fade|\bblink\b|\brise\b/);
    expect(container.querySelector(".rise, .blink")).toBeNull();
  });

  it("Back leaves the recipient flow with no dialog, and removes noindex", async () => {
    window.history.replaceState(null, "", "/");
    window.history.pushState(null, "", `/d#s=${TOKEN}`);
    render(<Router />);
    await screen.findByRole("button", { name: "Open it" });
    expect(document.head.querySelector('meta[name="robots"]')).not.toBeNull();
    act(() => window.history.back());
    await waitFor(() => expect(window.location.pathname).toBe("/"));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Open it" })).toBeNull());
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(document.head.querySelector('meta[name="robots"]')).toBeNull();
    expect(useRecipientStore.getState().source).toBeNull();
  });
});
