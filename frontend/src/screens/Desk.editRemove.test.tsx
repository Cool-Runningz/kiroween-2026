// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { clearUnauthorized } from "../router/unauthorized";
import { useStore } from "../store";
import Desk from "./Desk";

// jsdom cannot judge color contrast; task 20 covers it.
const axeOptions = { rules: { "color-contrast": { enabled: false } } };
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const disk = {
  diskId: "d1", name: "Summer 24", creatorLabel: "Maya", colors: ["cherry-red", "ghost-white"], labelStyle: "handwritten",
  publishedGeneration: 0, pendingUploadCount: 0, sharingEnabled: false, totalWorkingSize: 1024, totalPublishedSize: 0,
  createdAt: "2026-01-01T00:00:00Z",
};
const note = { fileId: "n1", type: "note", addedInGeneration: 1, text: "Dear Sam\nhello" };
const link = { fileId: "l1", type: "link", addedInGeneration: 1, label: "Our trip", url: "https://example.com/trip" };
const photo = { fileId: "p1", type: "photo", addedInGeneration: 1, fileName: "beach.jpg", sizeBytes: 1000, mimeType: "image/jpeg", uploadStatus: "committed" };

type Handler = (method: string, path: string, body: unknown) => Response | undefined;
let custom: Handler;
let calls: string[];

beforeEach(() => {
  useStore.setState({ managementToken: "test-token", dirtyByDisk: {}, staleDisk: {}, muted: false, openItemFileId: null });
  useStore.getState().clearFiles("d1");
  clearUnauthorized();
  custom = () => undefined;
  calls = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? "GET";
    const path = new URL(url, "http://x").pathname;
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push(`${method} ${path}`);
    const r = custom(method, path, body);
    if (r) return r;
    if (method === "GET" && path === "/disks/d1") return json(200, disk);
    return json(500, { code: "INTERNAL_ERROR", error: "x" });
  }));
  vi.stubGlobal("matchMedia", (q: string) => ({ matches: false, media: q, addEventListener: () => {}, removeEventListener: () => {} }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

async function ready(files: unknown[]) {
  useStore.getState().setFiles("d1", files as never, []);
  render(<Desk diskId="d1" />);
  await screen.findByRole("heading", { level: 1, name: "Desk for Summer 24" });
}

describe("Remove", () => {
  it("removes by keyboard with no prompt, announces, marks dirty and focuses the next object", async () => {
    const user = userEvent.setup({ delay: null });
    custom = (m, p) => (m === "DELETE" && p === "/disks/d1/files/l1" ? json(200, { fileId: "l1" }) : undefined);
    await ready([note, link]);
    const remove = screen.getByRole("button", { name: /^Remove link: Our trip/ });
    remove.focus();
    await user.keyboard("{Enter}");
    await waitFor(() => expect(screen.queryByRole("button", { name: /^Remove link/ })).toBeNull());
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByText(/Link removed\. Recipients still see the last published version until you publish\./, { selector: "[role='status']" })).toBeTruthy();
    expect(useStore.getState().dirtyByDisk["d1"]).toBe(true);
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "Open letter: Dear Sam" })));
    expect((await axe.run(document.body, axeOptions)).violations.map((v) => v.id)).toEqual([]);
  });

  it("clears the removal message when the next action starts", async () => {
    const user = userEvent.setup({ delay: null });
    custom = (m, p) => (m === "DELETE" && p === "/disks/d1/files/l1" ? json(200, { fileId: "l1" }) : undefined);
    await ready([note, link]);
    const remove = screen.getByRole("button", { name: /^Remove link: Our trip/ });
    remove.focus();
    await user.keyboard("{Enter}");
    await screen.findByText(/Link removed\./, { selector: "[role='status']" });
    await user.click(screen.getByRole("button", { name: "Add letter" }));
    await waitFor(() => expect(screen.queryByText(/Link removed\./)).toBeNull());
  });
  it("moves focus to the add controls when the last object is removed", async () => {
    const user = userEvent.setup({ delay: null });
    custom = (m) => (m === "DELETE" ? json(200, { fileId: "p1" }) : undefined);
    await ready([photo]);
    expect(screen.queryByRole("button", { name: /^Edit photo/ })).toBeNull();
    await user.click(screen.getByRole("button", { name: /^Remove photo/ }));
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: /Add photos/ })));
  });

  it("closes the item modal when its item is removed and focuses the next object", async () => {
    const user = userEvent.setup({ delay: null });
    custom = (m) => (m === "DELETE" ? json(200, { fileId: "n1" }) : undefined);
    await ready([note, link]);
    await user.click(screen.getByRole("button", { name: "Open letter: Dear Sam" }));
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: /^Remove letter/ }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(document.activeElement?.getAttribute("aria-label")).toMatch(/^Open link: Our trip/));
  });

  it("shows the stale-write message and keeps the item", async () => {
    const user = userEvent.setup({ delay: null });
    custom = (m) => (m === "DELETE" ? json(409, { code: "STALE_WRITE", error: "x" }) : undefined);
    await ready([note]);
    await user.click(screen.getByRole("button", { name: /^Remove letter/ }));
    expect((await waitFor(() => { const a = screen.getAllByRole("alert").find((x) => (x.textContent ?? "").trim() !== ""); expect(a).toBeTruthy(); return a!; })).textContent).toMatch(/changed somewhere else/);
    expect(screen.getByRole("button", { name: "Open letter: Dear Sam" })).toBeTruthy();
    expect(useStore.getState().dirtyByDisk["d1"]).toBeFalsy();
  });
});

describe("Edit", () => {
  it("edits a letter, replaces it with the new fileId, announces and focuses it", async () => {
    const user = userEvent.setup({ delay: null });
    custom = (m, p, body) =>
      m === "PUT" && p === "/disks/d1/files/n1"
        ? (expect(body).toEqual({ type: "note", text: "Dear Sam, hi" }),
          json(200, { file: { ...note, fileId: "n2", text: "Dear Sam, hi" } }))
        : undefined;
    await ready([note]);
    await user.click(screen.getByRole("button", { name: /^Edit letter/ }));
    const dialog = await screen.findByRole("dialog", { name: "Edit letter" });
    const area = within(dialog).getByLabelText("Your letter") as HTMLTextAreaElement;
    expect(area.value).toBe("Dear Sam\nhello");
    expect((await axe.run(document.body, axeOptions)).violations.map((v) => v.id)).toEqual([]);
    await user.clear(area);
    await user.type(area, "Dear Sam, hi");
    await user.click(within(dialog).getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(useStore.getState().filesByDisk["d1"]!.map((f) => f.fileId)).toEqual(["n2"]);
    expect(useStore.getState().dirtyByDisk["d1"]).toBe(true);
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "Open letter: Dear Sam, hi" })));
    expect(screen.getByText(/Letter changed\. Recipients still see the last published version/, { selector: "[role='status']" })).toBeTruthy();
  });

  it("opens the edit form from the item modal, closing the modal, and Cancel makes no request", async () => {
    const user = userEvent.setup({ delay: null });
    await ready([note]);
    await user.click(screen.getByRole("button", { name: "Open letter: Dear Sam" }));
    const modal = await screen.findByRole("dialog");
    await user.click(within(modal).getByRole("button", { name: /^Edit letter/ }));
    const dialog = await screen.findByRole("dialog", { name: "Edit letter" });
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(calls.some((c) => c.startsWith("PUT"))).toBe(false);
  });

  it("keeps the input and shows STALE_WRITE in the dialog", async () => {
    const user = userEvent.setup({ delay: null });
    custom = (m) => (m === "PUT" ? json(409, { code: "STALE_WRITE", error: "x" }) : undefined);
    await ready([link]);
    await user.click(screen.getByRole("button", { name: /^Edit link/ }));
    const dialog = await screen.findByRole("dialog", { name: "Edit link" });
    expect((within(dialog).getByLabelText("Label") as HTMLInputElement).value).toBe("Our trip");
    await user.click(within(dialog).getByRole("button", { name: "Save changes" }));
    expect((await within(dialog).findByRole("alert")).textContent).toMatch(/changed somewhere else/);
    expect(useStore.getState().filesByDisk["d1"]!.map((f) => f.fileId)).toEqual(["l1"]);
  });
});
