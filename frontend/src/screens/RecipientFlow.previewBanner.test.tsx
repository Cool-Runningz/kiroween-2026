// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { ApiError } from "../api/client";
import type { PublishedView } from "../api/shared";
import Router from "../router/Router";
import { resetNavigationState } from "../router/navigation";
import { useRecipientStore } from "../store/recipientStore";
import { useStore } from "../store";
vi.mock("../api/shared", () => ({ getPublishedView: vi.fn(), requestKeepUrl: vi.fn() }));
vi.mock("../api/sharing", () => ({ getPreview: vi.fn() }));
vi.mock("../lib/startSound", () => ({ startSound: vi.fn() }));
import { requestKeepUrl } from "../api/shared";
import { getPreview } from "../api/sharing";

const MGMT = "management-token-secret-value";
const view: PublishedView = {
  disk: { name: "Summer 24", creatorLabel: "Maya", colors: ["tomato"], labelStyle: "handwritten", savedAt: "2026-01-01T00:00:00Z" },
  files: [
    { fileId: "p1", type: "photo", fileName: "pic.jpg", sizeBytes: 2048, previewUrl: "https://s3.example/p1" },
    { fileId: "n1", type: "note", text: "A letter" },
  ],
};
const violations = async () =>
  (await axe.run(document.body, { rules: { "color-contrast": { enabled: false } } })).violations.map((v) => v.id);

beforeEach(() => {
  window.history.replaceState(null, "", "/disks/d1/preview");
  resetNavigationState();
  localStorage.clear();
  useRecipientStore.getState().reset();
  useStore.setState({ managementToken: MGMT, muted: true, playSounds: false, dirtyByDisk: {}, focusPreviewButton: false, deskStageByDisk: { d1: "arrival" } });
  vi.mocked(getPreview).mockResolvedValue(view);
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("preview banner", () => {
  it("shows Preview as text and no unsaved note when nothing is unsaved", async () => {
    render(<Router />);
    await screen.findByRole("heading", { level: 1 });
    const banner = screen.getByRole("region", { name: "Preview" });
    expect(banner.textContent).toContain("Preview");
    expect(banner.textContent).not.toContain("Showing your last saved version");
    expect(await violations()).toEqual([]);
  });

  it("shows the unsaved note, and announces it when the flag changes later", async () => {
    render(<Router />);
    await screen.findByRole("heading", { level: 1 });
    const status = screen.getByRole("region", { name: "Preview" }).querySelector('[role="status"]')!;
    expect(status.textContent).toBe("");
    act(() => useStore.getState().markDirty("d1"));
    expect(status.textContent).toBe("Showing your last saved version. Save to include recent changes.");
    expect(await violations()).toEqual([]);
  });

  it("Back to editing is keyboard operable, goes to the Desk, sets stage and focus flag, token not in URL", async () => {
    const user = userEvent.setup();
    render(<Router />);
    await screen.findByRole("heading", { level: 1 });
    const back = screen.getByRole("button", { name: "Back to editing" });
    back.focus();
    await user.keyboard("{Enter}");
    expect(window.location.pathname).toBe("/disks/d1");
    expect(window.location.href).not.toContain(MGMT);
    expect(useStore.getState().deskStageByDisk.d1).toBe("desk");
    expect(useStore.getState().focusPreviewButton).toBe(true);
  });

  it("Back to editing skips the leave dialog when the disk is dirty", async () => {
    const user = userEvent.setup();
    useStore.setState({ dirtyByDisk: { d1: true } });
    render(<Router />);
    await screen.findByRole("heading", { level: 1 });
    await user.click(screen.getByRole("button", { name: "Back to editing" }));
    expect(window.location.pathname).toBe("/disks/d1");
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });
});

describe("Keep in preview", () => {
  it("is disabled with a visible reason and starts no download", async () => {
    const user = userEvent.setup();
    render(<Router />);
    await user.click(await screen.findByRole("button", { name: /skip the intro/i }));
    await user.click(await screen.findByRole("button", { name: "Open photo: pic.jpg" }));
    const keep = screen.getByRole("button", { name: "Keep this" }) as HTMLButtonElement;
    expect(keep.disabled).toBe(true);
    expect(screen.getByText("Keep this is off in preview.")).toBeTruthy();
    expect(keep.getAttribute("aria-describedby")).toBeTruthy();
    await user.click(keep);
    expect(requestKeepUrl).not.toHaveBeenCalled();
    expect(await violations()).toEqual([]);
  });
});

describe("never-saved preview", () => {
  it("shows the message and Back to editing, not a desk or the unavailable screen", async () => {
    const user = userEvent.setup();
    vi.mocked(getPreview).mockRejectedValue(new ApiError(409, "NOT_SAVED_YET", "x"));
    render(<Router />);
    expect(await screen.findByText("Nothing has been saved yet, so there is nothing to preview.")).toBeTruthy();
    expect(screen.queryByText(/We can't find that disk/)).toBeNull();
    expect(screen.queryByRole("button", { name: /skip the intro/i })).toBeNull();
    expect(screen.getAllByRole("button", { name: "Back to editing" })).toHaveLength(1);
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("heading", { level: 1 })));
    expect(await violations()).toEqual([]);
    await user.click(screen.getByRole("button", { name: "Back to editing" }));
    expect(window.location.pathname).toBe("/disks/d1");
  });
});
