// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import type { PublicDisk } from "../api/disks";
import { clearUnauthorized } from "../router/unauthorized";
import { useStore } from "../store";
import Desk from "./Desk";

vi.mock("../api/disks", () => ({ getDisk: vi.fn() }));
vi.mock("../api/files", () => ({ listFiles: vi.fn() }));
vi.mock("../api/sharing", () => ({
  getSharing: vi.fn().mockResolvedValue({ sharingEnabled: false, hasLink: false, sharingToken: null, linkReady: false, needsNewLink: false, saved: true }),
  setSharing: vi.fn(),
  regenerateLink: vi.fn(),
  getPreview: vi.fn(),
}));
import { getDisk } from "../api/disks";

const axeOptions = { rules: { "color-contrast": { enabled: false } } };

const disk = (over: Partial<PublicDisk> = {}): PublicDisk => ({
  diskId: "d1",
  name: "Summer 24",
  creatorLabel: "Maya",
  colors: ["cherry-red", "ghost-white"],
  labelStyle: "handwritten",
  publishedGeneration: 1,
  pendingUploadCount: 0,
  sharingEnabled: false,
  totalWorkingSize: 1024,
  totalPublishedSize: 0,
  createdAt: "2026-01-01T00:00:00Z",
  savedAt: "2026-01-02T00:00:00Z",
  ...over,
});

function setup(over: Partial<PublicDisk> = {}) {
  vi.mocked(getDisk).mockResolvedValue(disk(over));
  useStore.getState().setFiles("d1", [], []);
  return render(<Desk diskId="d1" />);
}
const previewBtn = () => screen.findByRole("button", { name: "Preview" });

beforeEach(() => {
  window.history.replaceState(null, "", "/disks/d1");
  useStore.setState({
    managementToken: "test-token",
    dirtyByDisk: {},
    staleDisk: {},
    uploads: {},
    openItemFileId: null,
    focusPreviewButton: false,
  });
  useStore.getState().clearFiles("d1");
  clearUnauthorized();
  vi.stubGlobal("matchMedia", (q: string) => ({ matches: false, media: q, addEventListener: () => {}, removeEventListener: () => {} }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("Desk Preview button", () => {
  it("navigates to the preview route with the keyboard and has no axe violations", async () => {
    const user = userEvent.setup({ delay: null });
    const { container } = setup();
    const btn = await previewBtn();
    expect((btn as HTMLButtonElement).disabled).toBe(false);
    expect(screen.queryByText("Finish uploads to preview.")).toBeNull();
    const results = await axe.run(container, axeOptions);
    expect(results.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
    btn.focus();
    await user.keyboard("{Enter}");
    expect(window.location.pathname).toBe("/disks/d1/preview");
  });

  it("skips the leave dialog when there are unsaved changes", async () => {
    const user = userEvent.setup({ delay: null });
    useStore.getState().markDirty("d1");
    setup();
    await user.click(await previewBtn());
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(window.location.pathname).toBe("/disks/d1/preview");
  });

  it("is disabled with a visible reason while an upload is in flight", async () => {
    useStore.setState({
      uploads: {
        u1: { fileId: "u1", diskId: "d1", fileName: "a.jpg", sizeBytes: 5, status: "confirming", progress: 1, attempts: 1, errorCode: null, retryAfterMs: null },
      },
    });
    const { container } = setup();
    const btn = (await previewBtn()) as HTMLButtonElement;
    expect(btn.disabled).toBe(true);
    expect(screen.getByText("Finish uploads to preview.")).toBeTruthy();
    expect(btn.getAttribute("aria-describedby")).toBe("desk-preview-reason");
    const results = await axe.run(container, axeOptions);
    expect(results.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
  });

  it("is disabled with a visible reason until the disk has been saved once", async () => {
    const user = userEvent.setup({ delay: null });
    const { container } = setup({ savedAt: undefined });
    const btn = (await previewBtn()) as HTMLButtonElement;
    expect(btn.disabled).toBe(true);
    expect(screen.getByText("Publish the floppy to preview it.")).toBeTruthy();
    expect(btn.getAttribute("aria-describedby")).toBe("desk-preview-reason");
    expect(screen.queryByText("Finish uploads to preview.")).toBeNull();
    await user.click(btn);
    expect(window.location.pathname).toBe("/disks/d1"); // nothing happens
    const results = await axe.run(container, axeOptions);
    expect(results.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
  });
  it("shows the upload reason, not the save reason, when both apply", async () => {
    setup({ savedAt: undefined, pendingUploadCount: 1 });
    expect(((await previewBtn()) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText("Finish uploads to preview.")).toBeTruthy();
    expect(screen.queryByText("Publish the floppy to preview it.")).toBeNull();
  });
  it("offers Share on the edit desk only after the disk has been published, and opens the Share dialog", async () => {
    const user = userEvent.setup({ delay: null });
    const first = setup({ savedAt: undefined });
    await previewBtn();
    expect(screen.queryByRole("button", { name: "Share" })).toBeNull(); // nothing to share yet
    first.unmount();
    setup();
    await previewBtn();
    const share = screen.getByRole("button", { name: "Share" });
    await user.click(share);
    expect(await screen.findByRole("heading", { name: "Share Summer 24" })).toBeTruthy();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("heading", { name: "Share Summer 24" })).toBeNull());
    expect(document.activeElement).toBe(share); // focus goes back to the button that opened it
  });
  it("explains the scratch pad: scratch, unpublished changes, then published", async () => {
    const first = setup({ savedAt: undefined });
    await previewBtn();
    expect(screen.getByRole("region", { name: "Publishing" }).textContent).toContain("Nobody can open this floppy until you publish it.");
    first.unmount();
    useStore.getState().markDirty("d1");
    const second = setup();
    await previewBtn();
    expect(screen.getByRole("region", { name: "Publishing" }).textContent).toContain("Recipients still see the last published version until you publish.");
    second.unmount();
    useStore.getState().markSaved("d1");
    setup();
    await previewBtn();
    expect(screen.getByRole("region", { name: "Publishing" }).textContent).toContain("Recipients see this version.");
  });
  it("is disabled when the server reports pending uploads", async () => {
    setup({ pendingUploadCount: 1 });
    expect(((await previewBtn()) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText("Finish uploads to preview.")).toBeTruthy();
  });

  it("focuses the button once on return and clears the one-shot flag", async () => {
    act(() => useStore.getState().setFocusPreviewButton(true));
    setup();
    const btn = await previewBtn();
    await waitFor(() => expect(document.activeElement).toBe(btn));
    expect(useStore.getState().focusPreviewButton).toBe(false);
  });

  it("leaves focus alone when the flag is not set", async () => {
    setup();
    const btn = await previewBtn();
    expect(document.activeElement).not.toBe(btn);
  });
});
