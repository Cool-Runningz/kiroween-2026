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
