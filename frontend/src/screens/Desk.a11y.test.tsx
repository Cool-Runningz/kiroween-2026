// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { ApiError } from "../api/client";
import type { PublicDisk } from "../api/disks";
import type { PublicFile } from "../api/files";
import { orderDeskItems } from "../lib/deskLayout";
import { clearUnauthorized } from "../router/unauthorized";
import { useStore } from "../store";
import Desk from "./Desk";

vi.mock("../api/disks", () => ({ getDisk: vi.fn() }));
vi.mock("../api/files", () => ({ listFiles: vi.fn() }));
import { getDisk } from "../api/disks";
import { listFiles } from "../api/files";

// jsdom cannot judge color contrast; task 20 covers it.
const axeOptions = { rules: { "color-contrast": { enabled: false } } };

const MB = 1024 * 1024;
const disk = (over: Partial<PublicDisk> = {}): PublicDisk => ({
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
  createdAt: "2026-01-01T00:00:00Z",
  ...over,
});

const pad = (n: number) => String(n).padStart(3, "0");
function makeFiles(count: number): PublicFile[] {
  return Array.from({ length: count }, (_, i): PublicFile => {
    const kind = i % 3;
    if (kind === 0) return { fileId: `f${pad(i)}`, type: "photo", addedInGeneration: 0, fileName: `photo-${pad(i)}.jpg`, downloadUrl: `https://files.test/p${i}` };
    if (kind === 1) return { fileId: `f${pad(i)}`, type: "note", addedInGeneration: 0, text: `Letter ${pad(i)}\nbody` };
    return { fileId: `f${pad(i)}`, type: "link", addedInGeneration: 0, label: `Link ${pad(i)}`, url: "https://example.com/x" };
  });
}

function setup(count: number, diskOver: Partial<PublicDisk> = {}) {
  vi.mocked(getDisk).mockResolvedValue(disk(diskOver));
  useStore.getState().setFiles("d1", makeFiles(count), []);
  return render(<Desk diskId="d1" />);
}

beforeEach(() => {
  useStore.setState({ managementToken: "test-token", dirtyByDisk: {}, muted: false, openItemFileId: null });
  useStore.getState().clearFiles("d1");
  clearUnauthorized();
  vi.stubGlobal("matchMedia", (q: string) => ({ matches: false, media: q, addEventListener: () => {}, removeEventListener: () => {} }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

async function ready() {
  await screen.findByRole("heading", { level: 1, name: "Desk for Summer 24" });
}

describe.each([0, 1, 8, 100])("Desk with %i items", (count) => {
  it("has no axe violations, one h1, one main landmark and a document title", async () => {
    const { container } = setup(count);
    await ready();
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    const main = container.querySelector("main#main-content");
    expect(main).toBeTruthy();
    expect(document.title).toBe("Desk · Floppygram");
    const results = await axe.run(container, axeOptions);
    expect(results.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
  });

  it("tabs through the desk in the same order as the DOM and the layout order", async () => {
    const user = userEvent.setup({ delay: null });
    const { container } = setup(count);
    await ready();
    const tabbables = Array.from(container.querySelectorAll<HTMLElement>("button:not([disabled]), a[href]"));
    expect(container.querySelector("[tabindex]:not([tabindex='-1'])")).toBeNull();
    const seen: HTMLElement[] = [];
    for (let i = 0; i < tabbables.length; i++) {
      await user.tab();
      seen.push(document.activeElement as HTMLElement);
    }
    expect(seen).toEqual(tabbables);
    const expected = orderDeskItems(makeFiles(count)).map((f) =>
      f.type === "photo" ? `Open photo: ${f.fileName}` : f.type === "note" ? `Open letter: ${f.text!.split("\n")[0]}` : `Open link: ${f.label}, example.com, in a new tab`,
    );
    const opened = seen.map((el) => el.getAttribute("aria-label") ?? "").filter((n) => n.startsWith("Open "));
    expect(opened).toEqual(expected);
  }, 60_000);
});

describe("Desk states", () => {
  it("shows the dashed empty outline and a sticky note for zero files", async () => {
    setup(0);
    await ready();
    expect(screen.getByText("nothing on the desk yet")).toBeTruthy();
    expect(screen.getByText(/Add your first photo, letter or link/)).toBeTruthy();
    expect(screen.getByText("0 ITEMS")).toBeTruthy();
  });

  it("centers a single object and makes it larger", async () => {
    setup(1);
    await ready();
    const li = screen.getByRole("button", { name: /Open photo/ }).closest("li")!;
    expect(li.style.width).toBe("300px");
    expect(li.parentElement!.className).toContain("justify-center");
  });

  it("renders photos from the in-memory preview URL and a placeholder when it is missing", async () => {
    vi.mocked(getDisk).mockResolvedValue(disk());
    const files = makeFiles(4);
    delete files[3]!.downloadUrl;
    useStore.getState().setFiles("d1", files, []);
    const { container } = render(<Desk diskId="d1" />);
    await ready();
    expect(container.querySelectorAll("img")).toHaveLength(1);
    expect(screen.getAllByTestId("polaroid-placeholder")).toHaveLength(1);
  });

  it("disables only Add photos when full, and all adds at 100 items", async () => {
    setup(8, { totalWorkingSize: 50 * MB });
    await ready();
    expect((screen.getByRole("button", { name: /Add photos/ }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: /Add letter/ }) as HTMLButtonElement).disabled).toBe(false);
    expect((screen.getByRole("button", { name: /Add link/ }) as HTMLButtonElement).disabled).toBe(false);
    cleanup();
    setup(100);
    await ready();
    for (const name of [/Add photos/, /Add letter/, /Add link/]) {
      expect((screen.getByRole("button", { name }) as HTMLButtonElement).disabled).toBe(true);
    }
    expect(screen.getByText(/100 items/, { selector: "div[role='status']" })).toBeTruthy();
  });

  it("keeps Open, Edit and Remove as separate sibling controls (no nested interactive elements)", async () => {
    const { container } = setup(8);
    await ready();
    expect(container.querySelector("button button, button a, a button, a a")).toBeNull();
    const li = screen.getAllByRole("button", { name: /Open letter/ })[0]!.closest("li")!;
    expect(within(li).getByRole("button", { name: /Edit letter/ })).toBeTruthy();
    expect(within(li).getByRole("button", { name: /Remove letter/ })).toBeTruthy();
  });

  it("shows NO DISK FOUND wording with a link back for a missing disk", async () => {
    vi.mocked(getDisk).mockRejectedValue(new ApiError(404, "NOT_FOUND", "x"));
    useStore.getState().setFiles("d1", [], []);
    render(<Desk diskId="d1" />);
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Back to My Disks" })).toBeTruthy();
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
  });

  it("shows a retryable error with focus on Try again", async () => {
    vi.mocked(getDisk).mockRejectedValue(new ApiError(500, "INTERNAL_ERROR", "x"));
    useStore.getState().setFiles("d1", [], []);
    render(<Desk diskId="d1" />);
    const retry = await screen.findByRole("button", { name: "Try again" });
    await waitFor(() => expect(document.activeElement).toBe(retry));
  });

  it("hands a 401 to the global alert and does not show its own message", async () => {
    vi.mocked(getDisk).mockRejectedValue(new ApiError(401, "UNAUTHORIZED", "x"));
    useStore.getState().setFiles("d1", [], []);
    render(<Desk diskId="d1" />);
    expect(await screen.findByRole("link", { name: "Back to My Disks" })).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("shows a loading state before the disk arrives", async () => {
    vi.mocked(getDisk).mockReturnValue(new Promise(() => {}));
    render(<Desk diskId="d1" />);
    expect(screen.getByRole("heading", { level: 1, name: /setting up your desk/ })).toBeTruthy();
    expect(listFiles).toHaveBeenCalledTimes(1);
  });
});

describe("Item modal", () => {
  const photo: PublicFile = { fileId: "p1", type: "photo", addedInGeneration: 0, fileName: "beach.jpg", sizeBytes: 2 * MB, downloadUrl: "https://files.test/beach" };
  const note: PublicFile = { fileId: "n1", type: "note", addedInGeneration: 0, text: "Dear Sam\n<script>alert(1)</script> **hi**" };
  const link: PublicFile = { fileId: "l1", type: "link", addedInGeneration: 0, label: "Our trip", url: "https://example.com/trip" };

  function withFiles(files: PublicFile[]) {
    vi.mocked(getDisk).mockResolvedValue(disk());
    useStore.getState().setFiles("d1", files, []);
    return render(<Desk diskId="d1" />);
  }

  it("opens a photo with alt text, caption, file name and size, and passes axe", async () => {
    const user = userEvent.setup({ delay: null });
    withFiles([photo]);
    await ready();
    const opener = screen.getByRole("button", { name: "Open photo: beach.jpg" });
    await user.click(opener);
    const dialog = await screen.findByRole("dialog", { name: "beach.jpg" });
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    expect(within(dialog).getByAltText("beach.jpg")).toBeTruthy();
    expect(within(dialog).getByText(/beach\.jpg · 2(\.0)? MB/)).toBeTruthy();
    expect(within(dialog).queryByText(/keep this|download|share/i)).toBeNull();
    const results = await axe.run(document.body, axeOptions);
    expect(results.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
  });

  it("shows a letter as plain text in Courier Prime with at most 1 degree of rotation", async () => {
    const user = userEvent.setup({ delay: null });
    withFiles([note]);
    await ready();
    await user.click(screen.getByRole("button", { name: "Open letter: Dear Sam" }));
    const dialog = await screen.findByRole("dialog", { name: "Dear Sam" });
    const body = within(dialog).getByText(/<script>alert\(1\)<\/script> \*\*hi\*\*/);
    expect(body.className).toContain("font-type");
    expect(dialog.querySelector("script")).toBeNull();
    expect(dialog.querySelector(".font-hand p, p.font-hand")).toBeNull();
    const m = /rotate\((-?[\d.]+)deg\)/.exec(dialog.style.transform);
    expect(Math.abs(Number(m?.[1] ?? 0))).toBeLessThanOrEqual(1);
    expect(within(dialog).getByRole("button", { name: "Edit letter: Dear Sam" })).toBeTruthy();
    expect(within(dialog).getByRole("button", { name: "Remove letter: Dear Sam" })).toBeTruthy();
  });

  it("shows a link with label and host, and an anchor only for http(s)", async () => {
    withFiles([link]);
    await ready();
    useStore.getState().setOpenItem("l1");
    const dialog = await screen.findByRole("dialog", { name: "Our trip" });
    expect(within(dialog).getByText("example.com")).toBeTruthy();
    const a = within(dialog).getByRole("link");
    expect(a.getAttribute("target")).toBe("_blank");
    expect(a.getAttribute("rel")).toBe("noopener noreferrer");
    cleanup();
    useStore.getState().setOpenItem(null);
    withFiles([{ ...link, url: "javascript:alert(1)" }]);
    await ready();
    useStore.getState().setOpenItem("l1");
    const bad = await screen.findByRole("dialog", { name: "Our trip" });
    expect(within(bad).queryByRole("link")).toBeNull();
  });

  it("focuses Close on open, traps Tab, closes on Esc and returns focus to the opener", async () => {
    const user = userEvent.setup({ delay: null });
    withFiles([note]);
    await ready();
    const opener = screen.getByRole("button", { name: /Open letter/ });
    await user.click(opener);
    const dialog = await screen.findByRole("dialog");
    const close = within(dialog).getByRole("button", { name: "Close" });
    expect(document.activeElement).toBe(close);
    for (let i = 0; i < 6; i++) {
      await user.tab();
      expect(dialog.contains(document.activeElement)).toBe(true);
    }
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(document.activeElement).toBe(opener);
  });

  it("closes and moves focus to the next object when the opened item disappears", async () => {
    const user = userEvent.setup({ delay: null });
    withFiles([photo, note]);
    await ready();
    await user.click(screen.getByRole("button", { name: /Open photo/ }));
    await screen.findByRole("dialog");
    const { act } = await import("@testing-library/react");
    act(() => useStore.getState().setFiles("d1", [note], []));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: /Open letter/ })));
    expect(useStore.getState().openItemFileId).toBeNull();
    // Nothing left: focus goes to the add controls.
    await user.click(screen.getByRole("button", { name: /Open letter/ }));
    await screen.findByRole("dialog");
    act(() => useStore.getState().setFiles("d1", [], []));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: /Add photos/ })));
  });
});

describe("Desk Kiro Edition", () => {
  it("shows From <creator>, the chip and KIRO EDITION on the CRT, with the spare sticker hidden", async () => {
    const { container } = setup(1);
    await ready();
    expect(screen.getByText("From Maya")).toBeTruthy();
    expect(screen.getByText("Kiro Edition", { selector: "span" })).toBeTruthy();
    expect(screen.getByText("KIRO EDITION", { selector: "p" })).toBeTruthy();
    expect(container.querySelectorAll("aside svg[aria-hidden='true']").length).toBeGreaterThan(2);
  });

  it("shows no edition treatment for a standard disk", async () => {
    setup(1, { colors: ["cherry-red"] });
    await ready();
    expect(screen.queryByText("Kiro Edition", { selector: "span" })).toBeNull();
    expect(screen.queryByText("KIRO EDITION", { selector: "p" })).toBeNull();
  });
});
