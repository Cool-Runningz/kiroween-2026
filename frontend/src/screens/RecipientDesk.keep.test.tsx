// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { ApiError } from "../api/client";
import type { PublishedView } from "../api/shared";
import { useRecipientStore } from "../store/recipientStore";
import RecipientDesk from "./RecipientDesk";
vi.mock("../api/shared", () => ({ getPublishedView: vi.fn(), requestKeepUrl: vi.fn() }));
import { requestKeepUrl } from "../api/shared";

const TOKEN = "T".repeat(43);
const SECRET_URL = "https://s3.example/secret-download?X-Amz-Signature=abc";
type File = PublishedView["files"][number];
const photo = (i: number): File => ({ fileId: `p${i}`, type: "photo", fileName: `pic${i}.jpg`, sizeBytes: 2048, previewUrl: `https://s3.example/p${i}` });
const note = (i: number): File => ({ fileId: `n${i}`, type: "note", text: `Letter ${i}\nbody text` });
const link = (i: number): File => ({ fileId: `l${i}`, type: "link", label: `Link ${i}`, url: `https://example.com/${i}` });
const mkView = (files: File[]): PublishedView => ({
  disk: { name: "Summer", creatorLabel: "Maya", colors: ["tomato"], labelStyle: "handwritten", savedAt: "2026-01-01T00:00:00Z" },
  files,
});
function mount(files: File[]) {
  const view = mkView(files);
  useRecipientStore.setState({ view, status: "ready", stage: "desk" });
  return render(<RecipientDesk view={view} onEject={vi.fn()} />);
}
const violations = async () =>
  (await axe.run(document.body, { rules: { "color-contrast": { enabled: false } } })).violations.map((v) => v.id);
const assign = vi.fn();
const realLocation = window.location;
let logs: ReturnType<typeof vi.spyOn>[];

beforeEach(() => {
  useRecipientStore.getState().reset();
  useRecipientStore.setState({ source: { kind: "shared", token: TOKEN as never } });
  Object.defineProperty(window, "location", { configurable: true, value: { ...realLocation, assign } });
  logs = [vi.spyOn(console, "log"), vi.spyOn(console, "error"), vi.spyOn(console, "warn")];
});
afterEach(() => {
  cleanup();
  Object.defineProperty(window, "location", { configurable: true, value: realLocation });
  vi.clearAllMocks();
  vi.restoreAllMocks();
});

describe("recipient item modal", () => {
  it("opens a photo with caption, name and size, no Edit or Remove, no axe violations", async () => {
    const user = userEvent.setup();
    mount([photo(1)]);
    await user.click(screen.getByRole("button", { name: "Open photo: pic1.jpg" }));
    const dialog = screen.getByRole("dialog");
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    expect(dialog.textContent).toContain("2.0 KB");
    expect(screen.getByRole("button", { name: "Put it back" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Keep this" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /edit|remove/i })).toBeNull();
    expect(Math.abs(Number(/rotate\((-?[\d.]+)deg\)/.exec(dialog.getAttribute("style") ?? "")?.[1] ?? 0))).toBeLessThanOrEqual(1);
    expect(await violations()).toEqual([]);
  });

  it("closes on Esc and on Put it back, returning focus to the opener", async () => {
    const user = userEvent.setup();
    mount([note(1)]);
    const opener = screen.getByRole("button", { name: "Open letter: Letter 1" });
    await user.click(opener);
    expect(screen.getByRole("dialog")).toBeTruthy();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(opener);
    await user.click(opener);
    await user.click(screen.getByRole("button", { name: "Put it back" }));
    expect(document.activeElement).toBe(opener);
  });

  it("traps Tab inside the modal", async () => {
    const user = userEvent.setup();
    mount([note(1), photo(1)]);
    await user.click(screen.getByRole("button", { name: "Open letter: Letter 1" }));
    const dialog = screen.getByRole("dialog");
    for (let i = 0; i < 5; i++) {
      await user.tab();
      expect(dialog.contains(document.activeElement)).toBe(true);
    }
  });

  it("Keep this on a photo requests a fresh URL, assigns it to this window and announces", async () => {
    const user = userEvent.setup();
    vi.mocked(requestKeepUrl).mockResolvedValue({ url: SECRET_URL, expiresAt: "x" });
    mount([photo(1)]);
    await user.click(screen.getByRole("button", { name: "Open photo: pic1.jpg" }));
    await user.click(screen.getByRole("button", { name: "Keep this" }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith(SECRET_URL));
    expect(requestKeepUrl).toHaveBeenCalledWith(TOKEN, "p1");
    await waitFor(() => expect(screen.getAllByRole("status").map((n) => n.textContent)).toContain("Download started"));
    expect(document.body.textContent).not.toContain("X-Amz-Signature");
    for (const spy of logs) expect(JSON.stringify(spy.mock.calls)).not.toContain("X-Amz");
  });

  it("Keep this on a letter saves a .txt Blob with no backend call", async () => {
    const user = userEvent.setup();
    const create = vi.fn(() => "blob:x");
    Object.assign(URL, { createObjectURL: create, revokeObjectURL: vi.fn() });
    let downloadName = "";
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      downloadName = this.download;
    });
    mount([note(1)]);
    await user.click(screen.getByRole("button", { name: "Open letter: Letter 1" }));
    expect(screen.getByRole("dialog").textContent).toContain("body text");
    await user.click(screen.getByRole("button", { name: "Keep this" }));
    expect(create).toHaveBeenCalledTimes(1);
    expect(downloadName).toBe("Letter 1.txt");
    expect(requestKeepUrl).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.getAllByRole("status").map((n) => n.textContent)).toContain("Download started"));
  });

  it("offers Copy link for a link inside the modal and no Keep this", async () => {
    const user = userEvent.setup();
    const writeText = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue(undefined);
    mount([link(1)]);
    act(() => useRecipientStore.getState().setOpenItem("l1"));
    expect(screen.queryByRole("button", { name: "Keep this" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Copy link" }));
    expect(writeText).toHaveBeenCalledWith("https://example.com/1");
    await waitFor(() => expect(screen.getAllByRole("status").map((n) => n.textContent)).toContain("Link copied"));
  });

  it("shows a role=alert on a network failure and keeps Keep this for a retry", async () => {
    const user = userEvent.setup();
    vi.mocked(requestKeepUrl).mockRejectedValueOnce(new TypeError("fail")).mockResolvedValueOnce({ url: SECRET_URL, expiresAt: "x" });
    mount([photo(1)]);
    await user.click(screen.getByRole("button", { name: "Open photo: pic1.jpg" }));
    await user.click(screen.getByRole("button", { name: "Keep this" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Can't reach Floppygram");
    expect(await violations()).toEqual([]);
    await user.click(screen.getByRole("button", { name: "Keep this" }));
    await waitFor(() => expect(assign).toHaveBeenCalledTimes(1));
  });

  it("a 410 announces the disk was taken back and sets the store to off", async () => {
    const user = userEvent.setup();
    vi.mocked(requestKeepUrl).mockRejectedValue(new ApiError(410, "LINK_OFF", "x"));
    mount([photo(1)]);
    await user.click(screen.getByRole("button", { name: "Open photo: pic1.jpg" }));
    await user.click(screen.getByRole("button", { name: "Keep this" }));
    await waitFor(() => expect(useRecipientStore.getState().status).toBe("off"));
    expect(useRecipientStore.getState().openItemFileId).toBeNull();
    await waitFor(() => expect(document.body.textContent).toContain("This floppy was taken back."));
    expect(assign).not.toHaveBeenCalled();
  });

  it("closes the modal and moves focus to the next object when a refresh removes the open file", async () => {
    const user = userEvent.setup();
    const view = mkView([photo(1), photo(2)]);
    useRecipientStore.setState({ view, status: "ready", stage: "desk" });
    const { rerender } = render(<RecipientDesk view={view} onEject={vi.fn()} />);
    await user.click(screen.getByRole("button", { name: "Open photo: pic1.jpg" }));
    expect(screen.getByRole("dialog")).toBeTruthy();
    await act(async () => {
      rerender(<RecipientDesk view={mkView([photo(2)])} onEject={vi.fn()} />);
    });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(useRecipientStore.getState().openItemFileId).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Open photo: pic2.jpg" }));
  });
});
