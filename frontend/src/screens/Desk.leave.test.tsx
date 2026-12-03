// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { navigate } from "../router/navigation";
import { clearUnauthorized } from "../router/unauthorized";
import { useStore } from "../store";
import Desk from "./Desk";

// jsdom cannot judge color contrast; task 20 covers it.
const axeOptions = { rules: { "color-contrast": { enabled: false } } };

const diskBody = (over: Record<string, unknown> = {}) => ({
  diskId: "d1",
  name: "Summer 24",
  creatorLabel: "Maya",
  colors: ["cherry-red", "ghost-white"],
  labelStyle: "handwritten",
  publishedGeneration: 3,
  pendingUploadCount: 0,
  savedAt: "2026-01-02T00:00:00Z",
  sharingEnabled: false,
  totalWorkingSize: 1024,
  totalPublishedSize: 0,
  createdAt: "2026-01-01T00:00:00Z",
  ...over,
});
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

let saves: number;
let saveStatus: number;

beforeEach(() => {
  window.history.replaceState(null, "", "/disks/d1");
  useStore.setState({ managementToken: "test-token", dirtyByDisk: {}, staleDisk: {}, muted: false, openItemFileId: null, uploads: {} });
  useStore.getState().clearFiles("d1");
  useStore.getState().setFiles("d1", [], []);
  clearUnauthorized();
  saves = 0;
  saveStatus = 200;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      const path = new URL(url, "http://x").pathname;
      if (method === "POST" && path === "/disks/d1/save") {
        saves++;
        return saveStatus === 200
          ? json(200, diskBody({ publishedGeneration: 4 }))
          : json(saveStatus, { code: "UPLOADS_IN_FLIGHT", error: "x" });
      }
      if (method === "GET" && path === "/disks/d1") return json(200, diskBody());
      if (method === "GET" && path === "/disks/d1/files") return json(200, { files: [], pendingUploads: [] });
      return json(500, { code: "INTERNAL_ERROR", error: "x" });
    }),
  );
  vi.stubGlobal("matchMedia", (q: string) => ({ matches: false, media: q, addEventListener: () => {}, removeEventListener: () => {} }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

async function ready() {
  await screen.findByRole("heading", { level: 1, name: "Desk for Summer 24" });
}
const dialog = () => screen.queryByRole("alertdialog", { name: "Leave this floppy?" });
const unload = () => {
  const event = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
};

describe("leave guard", () => {
  it("lets a clean desk navigate without asking", async () => {
    render(<Desk diskId="d1" />);
    await ready();
    act(() => navigate("/disks"));
    expect(dialog()).toBeNull();
    expect(window.location.pathname).toBe("/disks");
    expect(unload()).toBe(false);
  });

  it("the My floppies link leaves a clean desk, and asks first when dirty", async () => {
    const user = userEvent.setup({ delay: null });
    useStore.getState().markDirty("d1");
    render(<Desk diskId="d1" />);
    await ready();
    const link = screen.getByRole("link", { name: /My floppies/ });
    link.focus();
    await user.keyboard("{Enter}");
    await screen.findByRole("alertdialog", { name: "Leave this floppy?" });
    expect(window.location.pathname).toBe("/disks/d1");
    await user.click(screen.getByRole("button", { name: "Leave, keep as draft" }));
    expect(window.location.pathname).toBe("/disks");
  });
  it("asks when dirty, defaults to Keep editing, has no axe violations, and Esc stays", async () => {
    const user = userEvent.setup({ delay: null });
    useStore.getState().markDirty("d1");
    render(<Desk diskId="d1" />);
    await ready();
    const save = screen.getByRole("button", { name: "Publish" });
    save.focus();
    act(() => navigate("/disks"));
    const d = await screen.findByRole("alertdialog", { name: "Leave this floppy?" });
    expect(window.location.pathname).toBe("/disks/d1");
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Keep editing" }));
    expect((await axe.run(d, axeOptions)).violations.map((v) => v.id)).toEqual([]);
    const stay = screen.getByRole("button", { name: "Keep editing" });
    const draft = screen.getByRole("button", { name: "Leave, keep as draft" });
    expect(draft.className).toContain("underline"); // a quiet link, not a third button
    expect(draft.className).not.toContain("border-2");
    expect(stay.parentElement).not.toBe(draft.parentElement); // on its own line under the two buttons
    await user.keyboard("{Escape}");
    expect(dialog()).toBeNull();
    expect(window.location.pathname).toBe("/disks/d1");
    expect(document.activeElement).toBe(save);
  });

  it("Tab cycles inside the dialog and Leave, keep as draft navigates", async () => {
    const user = userEvent.setup({ delay: null });
    useStore.getState().markDirty("d1");
    render(<Desk diskId="d1" />);
    await ready();
    act(() => navigate("/disks"));
    await screen.findByRole("alertdialog");
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Publish and leave" }));
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Leave, keep as draft" }));
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Keep editing" }));
    await user.click(screen.getByRole("button", { name: "Leave, keep as draft" }));
    expect(window.location.pathname).toBe("/disks");
    expect(saves).toBe(0);
  });

  it("Publish and leave saves once through the Desk save, then navigates", async () => {
    const user = userEvent.setup({ delay: null });
    useStore.getState().markDirty("d1");
    render(<Desk diskId="d1" />);
    await ready();
    act(() => navigate("/disks"));
    await user.click(await screen.findByRole("button", { name: "Publish and leave" }));
    await waitFor(() => expect(window.location.pathname).toBe("/disks"));
    expect(saves).toBe(1);
    expect(useStore.getState().dirtyByDisk.d1).toBe(false);
  });

  it("stays on the desk and shows the Save error when Publish and leave fails", async () => {
    const user = userEvent.setup({ delay: null });
    saveStatus = 409;
    useStore.getState().markDirty("d1");
    render(<Desk diskId="d1" />);
    await ready();
    act(() => navigate("/disks"));
    await user.click(await screen.findByRole("button", { name: "Publish and leave" }));
    await waitFor(() => expect(dialog()).toBeNull());
    expect(window.location.pathname).toBe("/disks/d1");
    expect((await screen.findAllByRole("alert")).length).toBeGreaterThan(0);
  });

  it("intercepts browser Back, and Leave completes it", async () => {
    const user = userEvent.setup({ delay: null });
    window.history.replaceState(null, "", "/disks");
    navigate("/disks/d1");
    useStore.getState().markDirty("d1");
    render(<Desk diskId="d1" />);
    await ready();
    // Simulate Back: the URL is already the previous one when popstate fires.
    window.history.replaceState(null, "", "/disks");
    act(() => {
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    await screen.findByRole("alertdialog");
    expect(window.location.pathname).toBe("/disks/d1");
    await user.click(screen.getByRole("button", { name: "Leave, keep as draft" }));
    expect(window.location.pathname).toBe("/disks");
  });

  it("lists pending uploads and disables Publish and leave until they finish", async () => {
    const user = userEvent.setup({ delay: null });
    render(<Desk diskId="d1" />);
    await ready();
    act(() =>
      useStore.getState().patchUpload("f1", {
        diskId: "d1",
        fileName: "beach.jpg",
        sizeBytes: 10,
        status: "uploading",
        progress: 0.4,
      }),
    );
    act(() => navigate("/disks"));
    const d = await screen.findByRole("alertdialog");
    expect(d.textContent).toContain("beach.jpg");
    const saveAndLeave = screen.getByRole("button", { name: "Publish and leave" }) as HTMLButtonElement;
    expect(saveAndLeave.disabled).toBe(true);
    expect(saveAndLeave.getAttribute("aria-describedby")).toBeTruthy();
    // Photos still uploading are lost on leaving, so the quiet link does not say "keep as draft".
    expect(screen.getByRole("button", { name: "Leave without publishing" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Leave, keep as draft" })).toBeNull();
    expect((await axe.run(d, axeOptions)).violations.map((v) => v.id)).toEqual([]);
    await user.click(screen.getByRole("button", { name: "Keep editing" }));
    expect(dialog()).toBeNull();
  });

  it("warns on tab close or reload only while dirty", async () => {
    render(<Desk diskId="d1" />);
    await ready();
    expect(unload()).toBe(false);
    act(() => useStore.getState().markDirty("d1"));
    expect(unload()).toBe(true);
    act(() => useStore.getState().markSaved("d1"));
    expect(unload()).toBe(false);
  });
});
