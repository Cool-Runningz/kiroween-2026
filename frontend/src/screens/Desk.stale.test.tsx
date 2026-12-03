// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import AddItemDialog from "../components/AddItemDialog";
import { clearUnauthorized } from "../router/unauthorized";
import { useStore } from "../store";
import Desk from "./Desk";

// The Desk's upload announcer keeps an always-mounted, usually empty alert region; ignore it here.
const liveAlerts = () => screen.queryAllByRole("alert").filter((a) => (a.textContent ?? "").trim() !== "");
const liveAlert = () => {
  const found = liveAlerts();
  if (found.length !== 1) throw new Error(`expected one alert with text, found ${found.length}`);
  return found[0]!;
};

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

type Handler = (method: string, path: string) => Response | undefined;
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
    calls.push(`${method} ${path}`);
    const r = custom(method, path);
    if (r) return r;
    if (method === "GET" && path === "/disks/d1") return json(200, disk);
    if (method === "GET" && path === "/disks/d1/files") return json(200, { files: [note, link], pendingUploads: [] });
    return json(500, { code: "INTERNAL_ERROR", error: "x" });
  }));
  vi.stubGlobal("matchMedia", (q: string) => ({ matches: false, media: q, addEventListener: () => {}, removeEventListener: () => {} }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

async function ready() {
  useStore.getState().setFiles("d1", [note, link] as never, []);
  render(<Desk diskId="d1" />);
  await screen.findByRole("heading", { level: 1, name: "Desk for Summer 24" });
}

/** Remove the link and get STALE_WRITE back. */
async function goStale(user: ReturnType<typeof userEvent.setup>) {
  custom = (m) => (m === "DELETE" ? json(409, { code: "STALE_WRITE", error: "x" }) : undefined);
  await user.click(screen.getByRole("button", { name: /^Remove link/ }));
  return waitFor(liveAlert);
}

describe("Stale-write guard", () => {
  it("shows one persistent alert with Reload floppy and blocks Add and Save", async () => {
    const user = userEvent.setup({ delay: null });
    await ready();
    const banner = await goStale(user);
    expect(banner.textContent).toMatch(/changed somewhere else/);
    expect(liveAlerts()).toHaveLength(1);
    expect(useStore.getState().staleDisk["d1"]).toBe(true);
    expect(useStore.getState().dirtyByDisk["d1"]).toBeFalsy();
    expect(within(banner).getByRole("button", { name: "Reload floppy" })).toBeTruthy();
    for (const name of [/Add photos/, /Add letter/, /Add link/, "Publish"]) {
      expect((screen.getByRole("button", { name }) as HTMLButtonElement).disabled).toBe(true);
    }
    expect((await axe.run(document.body, axeOptions)).violations.map((v) => v.id)).toEqual([]);
  });

  it("blocks further remove and edit in code and sends the creator to Reload floppy", async () => {
    const user = userEvent.setup({ delay: null });
    await ready();
    await goStale(user);
    const before = calls.length;
    await user.click(screen.getByRole("button", { name: /^Remove letter/ }));
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Reload floppy" }));
    await user.click(screen.getByRole("button", { name: /^Edit letter/ }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(calls.length).toBe(before);
  });

  it("reloads by keyboard: refetches disk and files, clears the flag, announces and moves focus to Add", async () => {
    const user = userEvent.setup({ delay: null });
    await ready();
    await goStale(user);
    calls.length = 0;
    custom = () => undefined;
    const reload = screen.getByRole("button", { name: "Reload floppy" });
    reload.focus();
    await user.keyboard("{Enter}");
    await waitFor(() => expect(liveAlerts()).toHaveLength(0));
    expect(calls).toEqual(expect.arrayContaining(["GET /disks/d1", "GET /disks/d1/files"]));
    expect(useStore.getState().staleDisk["d1"]).toBe(false);
    expect(screen.getByText("Floppy reloaded. You can keep editing.", { selector: "[role='status']" })).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: /Add photos/ }));
    // The blocked removal never applied, so there is still nothing unpublished to publish.
    expect((screen.getByRole("button", { name: "Publish" }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: /Add letter/ }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("keeps the banner and the flag when the reload fails, and returns focus to the button", async () => {
    const user = userEvent.setup({ delay: null });
    await ready();
    await goStale(user);
    custom = (m, p) => (m === "GET" && p === "/disks/d1/files" ? json(500, { code: "INTERNAL_ERROR", error: "x" }) : undefined);
    await user.click(screen.getByRole("button", { name: "Reload floppy" }));
    await waitFor(() => expect(liveAlert().textContent).toMatch(/changed somewhere else[\s\S]+\S/));
    expect(liveAlert().querySelectorAll("p")).toHaveLength(2);
    expect(useStore.getState().staleDisk["d1"]).toBe(true);
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "Reload floppy" })));
  });

  it("marks the disk stale when an edit gets STALE_WRITE, and a later submit sends nothing", async () => {
    const user = userEvent.setup({ delay: null });
    custom = (m) => (m === "PUT" ? json(409, { code: "STALE_WRITE", error: "x" }) : undefined);
    await ready();
    await user.click(screen.getByRole("button", { name: /^Edit link/ }));
    const dialog = await screen.findByRole("dialog", { name: "Edit link" });
    await user.click(within(dialog).getByRole("button", { name: "Save changes" }));
    await within(dialog).findByRole("alert");
    expect(useStore.getState().staleDisk["d1"]).toBe(true);
    calls.length = 0;
    await user.click(within(dialog).getByRole("button", { name: "Save changes" }));
    expect(calls).toEqual([]);
    expect(within(dialog).getByRole("alert").textContent).toMatch(/changed somewhere else/);
    expect(useStore.getState().filesByDisk["d1"]!.map((f) => f.fileId)).toContain("l1");
  });
});

describe("AddItemDialog on a stale disk", () => {
  it("sends no request and keeps the input", async () => {
    const user = userEvent.setup({ delay: null });
    useStore.getState().markStale("d1");
    render(<AddItemDialog diskId="d1" kind="letter" onClose={() => {}} onAdded={() => {}} />);
    await user.type(screen.getByLabelText("Your letter"), "Hello");
    await user.click(screen.getByRole("button", { name: "Add letter" }));
    expect(calls).toEqual([]);
    expect(liveAlert().textContent).toMatch(/changed somewhere else/);
    expect((screen.getByLabelText("Your letter") as HTMLTextAreaElement).value).toBe("Hello");
  });
});
