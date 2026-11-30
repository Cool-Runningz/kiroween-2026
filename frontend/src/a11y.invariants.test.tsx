// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { PublicDisk } from "./api/disks";
import type { PublicFile } from "./api/files";
import CrtReadingScreen from "./screens/CrtReadingScreen";
import Desk from "./screens/Desk";
import SleeveScreen from "./screens/SleeveScreen";
import Router from "./router/Router";
import { resetNavigationState } from "./router/navigation";
import { clearUnauthorized } from "./router/unauthorized";
import { useStore } from "./store";

// Cross-screen scan (task 20.2). Visible focus ring itself is a global rule in index.css; here we make
// sure no component opts out of it and that the DOM structure is sound on every screen.

const INTERACTIVE = "button, a[href], input:not([type=hidden]), select, textarea, summary, [role=button], [role=link], [tabindex]:not([tabindex='-1'])";
const FOCUSABLE = "button:not([disabled]), a[href], input:not([type=hidden]):not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex='-1'])";

function accessibleName(el: Element): string {
  const aria = el.getAttribute("aria-label")?.trim();
  if (aria) return aria;
  const by = el.getAttribute("aria-labelledby");
  if (by) {
    const text = by.split(/\s+/).map((id) => document.getElementById(id)?.textContent ?? "").join(" ").trim();
    if (text) return text;
  }
  if (el instanceof HTMLInputElement || el instanceof HTMLSelectElement || el instanceof HTMLTextAreaElement) {
    const labels = Array.from(el.labels ?? []).map((l) => l.textContent ?? "").join(" ").trim();
    if (labels) return labels;
    return el.getAttribute("title")?.trim() ?? "";
  }
  return (el.textContent ?? "").trim() || (el.querySelector("img[alt]:not([alt=''])")?.getAttribute("alt") ?? "") || (el.getAttribute("title")?.trim() ?? "");
}

/** Returns a list of human-readable problems found under document.body. */
function scan(): string[] {
  const problems: string[] = [];
  const describe_ = (el: Element) => `<${el.tagName.toLowerCase()} class="${el.getAttribute("class") ?? ""}">`;
  const interactive = Array.from(document.body.querySelectorAll(INTERACTIVE)).filter((el) => !el.closest("[hidden]"));
  for (const el of interactive) {
    // Nested interactive content (a control inside a control).
    const inner = el.querySelector(INTERACTIVE);
    if (inner) problems.push(`nested interactive: ${describe_(inner)} inside ${describe_(el)}`);
    // Missing accessible name.
    if (!accessibleName(el)) problems.push(`no accessible name: ${describe_(el)}`);
    // outline removed with no focus-visible replacement.
    const cls = el.getAttribute("class") ?? "";
    if (/(^|\s)outline-(none|0)(\s|$)/.test(cls) && !/focus-visible:outline|focus-visible:ring/.test(cls)) {
      problems.push(`outline-none without replacement: ${describe_(el)}`);
    }
  }
  for (const el of Array.from(document.body.querySelectorAll(FOCUSABLE)).filter((e) => !e.closest("[hidden]"))) {
    const hidden = el.closest("[aria-hidden='true']");
    if (hidden) problems.push(`focusable inside aria-hidden: ${describe_(el)}`);
  }
  return problems;
}

const MB = 1024 * 1024;
const disk: PublicDisk = {
  diskId: "d1",
  name: "Summer 24",
  creatorLabel: "Maya",
  colors: ["cherry-red", "ghost-white"],
  labelStyle: "handwritten",
  publishedGeneration: 0,
  pendingUploadCount: 0,
  sharingEnabled: false,
  totalWorkingSize: 5 * MB,
  totalPublishedSize: 0,
  activeItemCount: 3,
  createdAt: "2026-01-01T00:00:00Z",
};
const files: PublicFile[] = [
  { fileId: "f1", type: "photo", addedInGeneration: 0, fileName: "beach.jpg", downloadUrl: "https://files.test/p1" },
  { fileId: "f2", type: "note", addedInGeneration: 0, text: "Dear Sam\nbody" },
  { fileId: "f3", type: "link", addedInGeneration: 0, label: "Our song", url: "https://example.com/x" },
];
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

function stubFetch() {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      const u = String(url);
      if (u.includes("/files")) return json({ files, pendingUploads: [] });
      if (/\/disks\/?(\?|$)/.test(u)) return json({ disks: [disk] });
      return json(disk);
    }),
  );
}

function go(path: string) {
  window.history.replaceState(null, "", path);
  resetNavigationState();
}

beforeEach(() => {
  clearUnauthorized();
  window.sessionStorage.clear();
  window.localStorage.clear();
  useStore.setState({ managementToken: "test-token", remembered: false, dirtyByDisk: {}, muted: true, playSounds: false, openItemFileId: null });
  useStore.getState().clearDisks();
  useStore.getState().clearFiles("d1");
  vi.stubGlobal("matchMedia", (q: string) => ({ matches: false, media: q, addEventListener: () => {}, removeEventListener: () => {} }));
  stubFetch();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

function expectClean() {
  expect(scan()).toEqual([]);
  expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
}

describe("cross-screen structure invariants", () => {
  it("Landing: skip link first, one h1, clean", async () => {
    go("/");
    useStore.setState({ managementToken: null });
    render(<Router />);
    expectClean();
    await userEvent.setup().tab();
    expect(document.activeElement).toBe(screen.getByRole("link", { name: "Skip to content" }));
  });

  it("My Disks: clean with a disk listed", async () => {
    go("/disks");
    render(<Router />);
    await screen.findByRole("heading", { level: 1, name: "My disks" });
    await screen.findAllByText("Summer 24");
    expectClean();
  });

  it("Disk Editor Look step: clean", () => {
    go("/disks/new");
    useStore.setState({ managementToken: null });
    render(<Router />);
    expectClean();
  });

  it("Sleeve: exactly one Open it control, clean", async () => {
    render(<SleeveScreen diskId="d1" onOpen={() => {}} onSkip={() => {}} onGesture={() => {}} />);
    await screen.findByRole("heading", { level: 1, name: "Summer 24 is ready." });
    expect(screen.getAllByRole("button", { name: "Open it" })).toHaveLength(1);
    expectClean();
  });

  it("CRT reading screen: clean", async () => {
    render(<CrtReadingScreen diskId="d1" onOpen={() => {}} />);
    await screen.findByRole("heading", { level: 1 });
    expectClean();
  });

  it("Desk: clean, one Open control per object, and the opened modal is clean and returns focus", async () => {
    useStore.getState().setFiles("d1", files, []);
    render(<Desk diskId="d1" />);
    await screen.findByRole("heading", { level: 1, name: "Desk for Summer 24" });
    expectClean();
    for (const name of ["Open photo: beach.jpg", "Open letter: Dear Sam"]) {
      expect(screen.getAllByRole("button", { name })).toHaveLength(1);
    }
    const opener = screen.getByRole("button", { name: "Open letter: Dear Sam" });
    const user = userEvent.setup();
    await user.click(opener);
    const dialog = await screen.findByRole("dialog");
    expect(dialog.contains(document.activeElement)).toBe(true);
    expect(scan()).toEqual([]);
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(document.activeElement).toBe(opener);
  });
});

describe("source: no component removes the focus ring", () => {
  const raw = import.meta.glob(["./**/*.tsx", "!./**/*.test.tsx", "!./dev/**"], { query: "?raw", import: "default", eager: true }) as Record<string, string>;
  it("uses outline-none only on programmatic-focus containers (tabIndex -1)", () => {
    const offenders: string[] = [];
    for (const [file, text] of Object.entries(raw)) {
      for (const m of text.matchAll(/<[a-zA-Z][^<>]*?outline-(?:none|0)[^<>]*?>/g)) {
        if (!/tabIndex=\{-1\}/.test(m[0])) offenders.push(`${file}: ${m[0].slice(0, 60)}`);
      }
    }
    expect(Object.keys(raw).length).toBeGreaterThan(20);
    expect(offenders).toEqual([]);
  });
});
