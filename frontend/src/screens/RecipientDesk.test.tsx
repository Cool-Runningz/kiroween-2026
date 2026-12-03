// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import type { PublishedView } from "../api/shared";
import { computeDeskLayout } from "../lib/deskLayout";
import { useRecipientStore } from "../store/recipientStore";
import { useStore } from "../store";
import RecipientDesk from "./RecipientDesk";

vi.mock("../api/shared", () => ({ getPublishedView: vi.fn(), requestKeepUrl: vi.fn() }));
import { getPublishedView } from "../api/shared";

const axeOptions = { rules: { "color-contrast": { enabled: false } } };
const TOKEN = "T".repeat(43);

type File = PublishedView["files"][number];
const photo = (i: number): File => ({ fileId: `p${i}`, type: "photo", fileName: `pic${i}.jpg`, previewUrl: `https://s3.example/p${i}` });
const note = (i: number): File => ({ fileId: `n${i}`, type: "note", text: `Letter ${i}\nbody` });
const link = (i: number, url = `https://example.com/${i}`): File => ({ fileId: `l${i}`, type: "link", label: `Link ${i}`, url });

const mkView = (files: File[], creatorLabel = "Maya"): PublishedView => ({
  disk: { name: "Summer 24", creatorLabel, colors: ["tomato"], labelStyle: "handwritten", savedAt: "2026-01-01T00:00:00Z" },
  files,
});

function mount(view: PublishedView, onEject = vi.fn()) {
  useRecipientStore.setState({ view, status: "ready", stage: "desk" });
  return { onEject, ...render(<RecipientDesk view={view} onEject={onEject} />) };
}
const violations = async (node: Element) => (await axe.run(node, axeOptions)).violations.map((v) => `${v.id}: ${v.help}`);

beforeEach(() => {
  useRecipientStore.getState().reset();
  useRecipientStore.setState({ source: { kind: "shared", token: TOKEN as never } });
  useStore.setState({ muted: false });
  vi.mocked(getPublishedView).mockResolvedValue(mkView([]));
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("RecipientDesk", () => {
  it("shows the bar, CRT summary, From line and objects with no axe violations", async () => {
    const { container } = mount(mkView([photo(1), note(1), link(1)]));
    expect(screen.getByText("Floppygram")).toBeTruthy();
    expect(screen.getByText("A:\\SUMMER 24 · from Maya")).toBeTruthy();
    expect(screen.getByText("3 ITEMS")).toBeTruthy();
    expect(screen.getByText("DISK READY")).toBeTruthy();
    expect(screen.getByText("From Maya.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Open photo: pic1.jpg" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Open letter: Letter 1" })).toBeTruthy();
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    expect(await violations(container)).toEqual([]);
  });

  it("renders links as safe anchors with a host and Copy link, and no anchor for other protocols", () => {
    mount(mkView([link(1, "https://example.com/secret/path?x=1"), link(2, "javascript:alert(1)")]));
    const a = screen.getByRole("link", { name: "Open link: Link 1, example.com, in a new tab" });
    expect(a.getAttribute("target")).toBe("_blank");
    expect(a.getAttribute("rel")).toBe("noopener noreferrer");
    expect(screen.getByRole("button", { name: "Copy link: Link 1" })).toBeTruthy();
    expect(screen.queryByText(/secret\/path/)).toBeNull();
    expect(screen.queryByRole("link", { name: /Link 2/ })).toBeNull();
    expect(screen.queryByRole("button", { name: "Copy link: Link 2" })).toBeNull();
  });

  it("copies the link and announces it", async () => {
    const user = userEvent.setup();
    const writeText = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue(undefined);
    mount(mkView([link(1)]));
    await user.click(screen.getByRole("button", { name: "Copy link: Link 1" }));
    expect(writeText).toHaveBeenCalledWith("https://example.com/1");
    await waitFor(() => expect(screen.getAllByRole("status").map((n) => n.textContent)).toContain("Link copied"));
  });

  it("has no creator controls, taskbar, clock, tour or Sound on text", () => {
    const { container } = mount(mkView([photo(1), note(1), link(1)]));
    const names = screen.getAllByRole("button").map((b) => b.getAttribute("aria-label") ?? b.textContent ?? "");
    for (const n of names) expect(n).not.toMatch(/^(Add|Edit|Remove|Save|Rename|Share|Upload|Delete)/i);
    expect(container.textContent).not.toMatch(/Guided tour|Sound on|Disk space|Start|\d:\d\d [ap]m/i);
    expect(screen.queryByRole("button", { name: /save|share|rename|add /i })).toBeNull();
    expect(screen.getByRole("button", { name: "Mute sounds" }).getAttribute("aria-pressed")).toBe("false");
    expect(container.textContent).not.toMatch(/Kiro Edition|KIRO EDITION/);
  });

  it("toggles mute with aria-pressed and the same name", async () => {
    const user = userEvent.setup();
    mount(mkView([]));
    await user.click(screen.getByRole("button", { name: "Mute sounds" }));
    expect(screen.getByRole("button", { name: "Mute sounds" }).getAttribute("aria-pressed")).toBe("true");
    expect(useStore.getState().muted).toBe(true);
  });

  it("Eject calls back and is reachable by keyboard", async () => {
    const user = userEvent.setup();
    const { onEject } = mount(mkView([photo(1)]));
    screen.getByRole("button", { name: "Eject" }).focus();
    await user.keyboard("{Enter}");
    expect(onEject).toHaveBeenCalledTimes(1);
  });

  it("empty disk shows the dashed outline and sticky with the creator name, and axe is clean", async () => {
    const { container } = mount(mkView([]));
    expect(screen.getByText("nothing on the desk yet")).toBeTruthy();
    expect(screen.getByText(/This floppy is empty\. Maya may still be filling it/)).toBeTruthy();
    expect(screen.getByText("0 ITEMS")).toBeTruthy();
    expect(await violations(container)).toEqual([]);
  });

  it("empty disk with no creator label falls back to The sender", () => {
    mount(mkView([], "  "));
    expect(screen.getByText(/The sender may still be filling it/)).toBeTruthy();
  });

  it("a single item is shown larger", () => {
    mount(mkView([photo(1)]));
    const li = screen.getByRole("button", { name: "Open photo: pic1.jpg" }).closest("li")!;
    expect(li.style.width).toBe("300px");
  });

  it("opening an object records it in the recipient store", async () => {
    const user = userEvent.setup();
    mount(mkView([photo(1)]));
    await user.click(screen.getByRole("button", { name: "Open photo: pic1.jpg" }));
    expect(useRecipientStore.getState().openItemFileId).toBe("p1");
  });

  it("an image error refreshes the view once and never loops", async () => {
    const view = mkView([photo(1)]);
    const { container } = mount(view);
    const img = () => container.querySelector("img")!;
    fireEvent.error(img());
    await waitFor(() => expect(getPublishedView).toHaveBeenCalledTimes(1));
    expect(useRecipientStore.getState().refreshedAfterImageError).toBe(true);
    expect(screen.getByTestId("polaroid-placeholder")).toBeTruthy();
    // a refreshed URL gets one more try; its failure does not request again
    await act(async () => {
      useRecipientStore.setState({ view: mkView([{ ...photo(1), previewUrl: "https://s3.example/new" }]) });
    });
    const next = useRecipientStore.getState().view!;
    cleanup();
    const again = render(<RecipientDesk view={next} onEject={() => {}} />);
    fireEvent.error(again.container.querySelector("img")!);
    await new Promise((r) => setTimeout(r, 0));
    expect(getPublishedView).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("polaroid-placeholder")).toBeTruthy();
    expect(screen.getByText("pic1.jpg")).toBeTruthy();
  });

  it("a 410 on the image-error refresh moves the store to off", async () => {
    const { ApiError } = await import("../api/client");
    vi.mocked(getPublishedView).mockRejectedValue(new ApiError(410, "LINK_OFF", "off"));
    const { container } = mount(mkView([photo(1)]));
    fireEvent.error(container.querySelector("img")!);
    await waitFor(() => expect(useRecipientStore.getState().status).toBe("off"));
  });

  it("a network failure on the refresh keeps the desk and the placeholder", async () => {
    vi.mocked(getPublishedView).mockRejectedValue(new TypeError("net"));
    const { container } = mount(mkView([photo(1)]));
    fireEvent.error(container.querySelector("img")!);
    await waitFor(() => expect(getPublishedView).toHaveBeenCalledTimes(1));
    await new Promise((r) => setTimeout(r, 0));
    expect(useRecipientStore.getState().status).toBe("ready");
    expect(screen.getByTestId("polaroid-placeholder")).toBeTruthy();
  });

  it("the hint line is 12px mono at text-paper/90", () => {
    mount(mkView([photo(1)]));
    const hint = screen.getByText(/Tab to move between items/);
    expect(hint.className).toContain("text-xs");
    expect(hint.className).toContain("text-paper/90");
  });
});

describe("RecipientDesk tab order equals visual order", () => {
  const kinds = (n: number): File[] =>
    Array.from({ length: n }, (_, i) => (i % 3 === 0 ? photo(i) : i % 3 === 1 ? note(i) : link(i)));

  it.each([0, 1, 8, 100])("%i items: tabbable objects follow the computed layout", (n) => {
    const view = mkView(kinds(n));
    const { container } = mount(view);
    const objects = Array.from(container.querySelectorAll<HTMLElement>("section ul > li"));
    expect(objects).toHaveLength(n);
    // The same order the layout computes: photos, then letters, then links, each in view order.
    const rank = { photo: 0, note: 1, link: 2 } as const;
    const expected = view.files
      .map((f, i) => ({ f, i }))
      .sort((a, b) => rank[a.f.type] - rank[b.f.type] || a.i - b.i)
      .map((x) => x.f);
    const layout = computeDeskLayout(expected.map((f) => ({ fileId: f.fileId, kind: f.type })), 3);
    expect(layout.map((p) => p.fileId)).toEqual(expected.map((f) => f.fileId));
    const names = objects.map((li) => (li.querySelector("[aria-label]") as HTMLElement).getAttribute("aria-label"));
    const want = expected.map((f) =>
      f.type === "photo" ? `Open photo: ${f.fileName}` : f.type === "note" ? `Open letter: ${f.text!.split("\n")[0]}` : `Open link: ${f.label}, example.com, in a new tab`,
    );
    expect(names).toEqual(want);
    // Bar and drive controls come before the objects.
    const tabbables = Array.from(container.querySelectorAll<HTMLElement>("button, a[href]"));
    const firstObject = objects[0]?.querySelector<HTMLElement>("button, a[href]");
    if (firstObject) {
      const at = tabbables.indexOf(firstObject);
      expect(tabbables.slice(0, at).map((e) => e.textContent)).toEqual(expect.arrayContaining([expect.stringContaining("Mute sounds"), "Eject"]));
    }
  });

  it("100 items render with no axe violations", async () => {
    const { container } = mount(mkView(kinds(100)));
    expect(await violations(container)).toEqual([]);
  });
});
