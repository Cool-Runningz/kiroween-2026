// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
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

let disk: Record<string, unknown>;
let saveResponse: () => Promise<Response>;
let saveBodies: unknown[];
let filesFetches: number;

beforeEach(() => {
  useStore.setState({ managementToken: "test-token", dirtyByDisk: {}, staleDisk: {}, muted: false, openItemFileId: null });
  useStore.getState().clearFiles("d1");
  useStore.getState().setFiles("d1", [], []);
  clearUnauthorized();
  disk = diskBody();
  saveBodies = [];
  filesFetches = 0;
  saveResponse = async () => json(200, diskBody({ publishedGeneration: 4, savedAt: "2026-02-01T00:00:00Z" }));
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      const path = new URL(url, "http://x").pathname;
      if (method === "POST" && path === "/disks/d1/save") {
        saveBodies.push(JSON.parse(String(init?.body)));
        return saveResponse();
      }
      if (method === "GET" && path === "/disks/d1") return json(200, disk);
      if (method === "GET" && path === "/disks/d1/files") {
        filesFetches++;
        return json(200, { files: [], pendingUploads: [] });
      }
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
const status = () => document.querySelector<HTMLElement>("header [role='status']")!;
const saveButton = () => screen.getByRole("button", { name: "Publish" }) as HTMLButtonElement;

describe("Save", () => {
  it("saves by keyboard with the last-seen generation, shows Saving, clears dirty and announces Saved", async () => {
    const user = userEvent.setup({ delay: null });
    let release!: () => void;
    saveResponse = () =>
      new Promise((resolve) => {
        release = () => resolve(json(200, diskBody({ publishedGeneration: 4, savedAt: "2026-02-01T00:00:00Z" })));
      });
    useStore.getState().markDirty("d1");
    render(<Desk diskId="d1" />);
    await ready();
    expect(status().textContent).toContain("Unpublished changes");
    expect(screen.getByText("Recipients see the last published version.")).toBeTruthy();
    saveButton().focus();
    await user.keyboard("{Enter}");
    await waitFor(() => expect(status().textContent).toContain("Publishing…"));
    expect(saveButton().disabled).toBe(true);
    expect(saveBodies).toEqual([{ expectedGeneration: 3 }]);
    release();
    await waitFor(() => expect(status().textContent).toContain("Published"));
    expect(useStore.getState().dirtyByDisk["d1"]).toBe(false);
    // Nothing left to publish right after a save, so the button goes back to disabled.
    expect(saveButton().disabled).toBe(true);
    // Make another change so the next save (with the new generation) can be exercised.
    useStore.getState().markDirty("d1");
    await waitFor(() => expect(saveButton().disabled).toBe(false));
    saveButton().focus();
    await user.keyboard("{Enter}");
    await waitFor(() => expect(saveBodies).toEqual([{ expectedGeneration: 3 }, { expectedGeneration: 4 }]));
    expect((await axe.run(document.body, axeOptions)).violations.map((v) => v.id)).toEqual([]);
  });

  it("disables Save when there is nothing to publish", async () => {
    render(<Desk diskId="d1" />);
    await ready();
    expect(status().textContent).toMatch(/^Published .*2026/);
    expect(saveButton().disabled).toBe(true);
  });

  it("allows Save once a change is made, and disables it again after publishing", async () => {
    const user = userEvent.setup({ delay: null });
    render(<Desk diskId="d1" />);
    await ready();
    useStore.getState().markDirty("d1");
    await waitFor(() => expect(saveButton().disabled).toBe(false));
    await user.click(saveButton());
    await waitFor(() => expect(status().textContent).toContain("Published"));
    expect(saveButton().disabled).toBe(true);
  });

  it("says Not published yet after a reload when savedAt is absent", async () => {
    disk = diskBody({ savedAt: undefined });
    render(<Desk diskId="d1" />);
    await ready();
    expect(status().textContent).toBe("Not published yet");
  });

  it("blocks the write and offers Reload floppy on STALE_WRITE", async () => {
    const user = userEvent.setup({ delay: null });
    saveResponse = async () => json(409, { code: "STALE_WRITE", error: "x" });
    useStore.getState().markDirty("d1");
    render(<Desk diskId="d1" />);
    await ready();
    await user.click(saveButton());
    await screen.findByRole("button", { name: /Reload floppy/ });
    expect(useStore.getState().staleDisk["d1"]).toBe(true);
    expect(saveButton().disabled).toBe(true);
    expect(saveBodies).toHaveLength(1);
  });

  it("shows the uploading message beside Save and refetches on UPLOADS_IN_FLIGHT", async () => {
    const user = userEvent.setup({ delay: null });
    saveResponse = async () => json(409, { code: "UPLOADS_IN_FLIGHT", error: "x" });
    useStore.getState().markDirty("d1");
    render(<Desk diskId="d1" />);
    await ready();
    const before = filesFetches;
    await user.click(saveButton());
    const alert = await screen.findByText("Photos are still uploading. Publish once they finish.");
    expect(alert.getAttribute("role")).toBe("alert");
    await waitFor(() => expect(filesFetches).toBeGreaterThan(before));
    await waitFor(() => expect(document.activeElement).toBe(saveButton()));
    expect(status().textContent).not.toContain("✓");
  });

  it("shows a generic retryable message on a network failure and keeps the unsaved state", async () => {
    const user = userEvent.setup({ delay: null });
    saveResponse = async () => {
      throw new TypeError("network");
    };
    useStore.getState().markDirty("d1");
    render(<Desk diskId="d1" />);
    await ready();
    await user.click(saveButton());
    expect((await screen.findByText(/Can't reach Floppygram/)).getAttribute("role")).toBe("alert");
    expect(status().textContent).toContain("Unpublished changes");
    expect(useStore.getState().dirtyByDisk["d1"]).toBe(true);
  });
});
