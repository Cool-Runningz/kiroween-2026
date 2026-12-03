// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";

let finishTransfer: Array<() => void> = [];
vi.mock("../api/files", async () => {
  const actual = await vi.importActual<typeof import("../api/files")>("../api/files");
  return {
    ...actual,
    // The signed PUT is held open until the test lets it finish. The URL is never inspected.
    uploadToUrl: vi.fn(() => new Promise<void>((resolve) => finishTransfer.push(resolve))),
  };
});
import { clearUnauthorized } from "../router/unauthorized";
import { resetUploadController } from "../lib/uploadController";
import { useStore } from "../store";
import Desk from "./Desk";

// jsdom cannot judge color contrast; task 20 covers it.
const axeOptions = { rules: { "color-contrast": { enabled: false } } };
const MB = 1024 * 1024;

const diskBody = (over: Record<string, unknown> = {}) => ({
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
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const photoFile = (fileId: string, fileName: string) => ({
  fileId,
  type: "photo",
  addedInGeneration: 1,
  fileName,
  sizeBytes: 10,
  mimeType: "image/jpeg",
  uploadStatus: "committed",
});
const jpeg = (name: string) => new File(["x"], name, { type: "image/jpeg" });

let disk: Record<string, unknown>;
beforeEach(() => {
  finishTransfer = [];
  disk = diskBody();
  useStore.setState({ managementToken: "test-token", dirtyByDisk: {}, staleDisk: {}, muted: false, openItemFileId: null, uploads: {} });
  useStore.getState().clearFiles("d1");
  useStore.getState().setFiles("d1", [], []);
  clearUnauthorized();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      const path = new URL(url, "http://x").pathname;
      if (method === "GET" && path === "/disks/d1") return json(200, disk);
      if (method === "GET" && path === "/disks/d1/files") return json(200, { files: [], pendingUploads: [] });
      if (method === "POST" && path === "/disks/d1/files/uploads") {
        const body = JSON.parse(String(init?.body));
        const id = `up-${body.fileName}`;
        return json(201, { file: { ...photoFile(id, body.fileName), uploadStatus: "pending" }, uploadUrl: "https://signed.invalid/x", uploadUrlExpiresAt: "" });
      }
      const confirm = path.match(/^\/disks\/d1\/files\/uploads\/(.+)\/confirm$/);
      if (method === "POST" && confirm) return json(200, { file: photoFile(confirm[1]!, confirm[1]!.replace("up-", "")) });
      return json(500, { code: "INTERNAL_ERROR", error: "x" });
    }),
  );
  vi.stubGlobal("matchMedia", (q: string) => ({ matches: false, media: q, addEventListener: () => {}, removeEventListener: () => {} }));
});
afterEach(() => {
  cleanup();
  resetUploadController();
  vi.unstubAllGlobals();
});

async function ready() {
  await screen.findByRole("heading", { level: 1, name: "Desk for Summer 24" });
}
const input = () => screen.getByTestId("add-photos-input") as HTMLInputElement;

describe("Add photos on the Desk", () => {
  it("opens the real file input from the keyboard; the input takes several JPEG, PNG or WebP files", async () => {
    const user = userEvent.setup({ delay: null });
    render(<Desk diskId="d1" />);
    await ready();
    expect(input().multiple).toBe(true);
    expect(input().accept).toBe("image/jpeg,image/png,image/webp");
    const click = vi.spyOn(input(), "click");
    const add = screen.getByRole("button", { name: /Add photos/ });
    add.focus();
    await user.keyboard("{Enter}");
    expect(click).toHaveBeenCalledTimes(1);
    await user.keyboard(" ");
    expect(click).toHaveBeenCalledTimes(2);
  });

  it("shows upload rows first, pauses Save with a stated reason, then swaps the row for the Polaroid", async () => {
    const user = userEvent.setup({ delay: null });
    render(<Desk diskId="d1" />);
    await ready();
    await user.upload(input(), [jpeg("a.jpg"), jpeg("b.jpg")]);

    const bar = await screen.findByRole("progressbar", { name: /a\.jpg/ });
    expect(bar).toBeTruthy();
    const save = screen.getByRole("button", { name: "Publish" }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    expect(save.getAttribute("aria-describedby")).toBeTruthy();
    expect(screen.getByText("2 photos still uploading. Publishing is paused until they finish.")).toBeTruthy();
    // Rows are the first items of the desk list.
    const rows = document.querySelectorAll("ul > li");
    expect(rows[0]?.hasAttribute("data-upload-row")).toBe(true);

    await waitFor(() => expect(finishTransfer.length).toBe(2));
    act(() => finishTransfer.forEach((f) => f()));
    await screen.findByRole("button", { name: "Open photo: a.jpg" });
    await waitFor(() => expect(document.querySelector("[data-upload-row]")).toBeNull());
    expect(save.disabled).toBe(false);
    expect(useStore.getState().dirtyByDisk["d1"]).toBe(true);
    expect(await screen.findByText(/^Uploaded [ab]\.jpg$/, { selector: "[role='status']" })).toBeTruthy();
  });

  it("names the file and the limit in an alert for a file that cannot be added, and starts nothing", async () => {
    const user = userEvent.setup({ delay: null, applyAccept: false });
    render(<Desk diskId="d1" />);
    await ready();
    const bad = new File(["x"], "notes.pdf", { type: "application/pdf" });
    await user.upload(input(), bad);
    const alert = await waitFor(() => {
      const el = screen.getAllByRole("alert").find((a) => /notes\.pdf/.test(a.textContent ?? ""));
      expect(el).toBeTruthy();
      return el!;
    });
    expect(alert.textContent).toMatch(/JPEG, PNG and WebP/);
    expect(document.querySelector("[data-upload-row]")).toBeNull();
  });

  it("disables Add photos when the disk is full or holds 100 items", async () => {
    disk = diskBody({ totalWorkingSize: 50 * MB });
    render(<Desk diskId="d1" />);
    await ready();
    expect((screen.getByRole("button", { name: /Add photos/ }) as HTMLButtonElement).disabled).toBe(true);
    expect(input().disabled).toBe(true);
    cleanup();
    disk = diskBody({ activeItemCount: 100 });
    render(<Desk diskId="d1" />);
    await ready();
    expect((screen.getByRole("button", { name: /Add photos/ }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("brings back uploads left pending by a reload as rows with Try again and Remove, and pauses Save", async () => {
    useStore.getState().setFiles("d1", [], [
      { fileId: "p1", fileName: "late.jpg", sizeBytes: 10, mimeType: "image/jpeg", addedInGeneration: 1 },
    ]);
    render(<Desk diskId="d1" />);
    await ready();
    const row = await waitFor(() => {
      const el = document.querySelector<HTMLElement>('[data-upload-row="p1"]');
      expect(el).toBeTruthy();
      return el!;
    });
    expect(within(row).getByRole("button", { name: /Try again/ })).toBeTruthy();
    expect(within(row).getByRole("button", { name: /Remove/ })).toBeTruthy();
    expect((screen.getByRole("button", { name: "Publish" }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(/1 photo didn't upload/)).toBeTruthy();
  });

  it("keeps rows first in tab order and has no axe violations while uploading", async () => {
    const user = userEvent.setup({ delay: null });
    useStore.getState().setFiles("d1", [photoFile("f1", "old.jpg") as never], []);
    const { container } = render(<Desk diskId="d1" />);
    await ready();
    await user.upload(input(), jpeg("new.jpg"));
    await screen.findByRole("progressbar", { name: /new\.jpg/ });
    expect((await axe.run(container, axeOptions)).violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);

    const tabbables = Array.from(container.querySelectorAll<HTMLElement>("button:not([disabled]), a[href]"));
    const seen: HTMLElement[] = [];
    for (let i = 0; i < tabbables.length; i++) {
      await user.tab();
      seen.push(document.activeElement as HTMLElement);
    }
    expect(seen).toEqual(tabbables);
    const names = seen.map((el) => el.getAttribute("aria-label") ?? el.textContent ?? "");
    const cancel = names.findIndex((n) => /^Cancel/.test(n));
    const open = names.findIndex((n) => n === "Open photo: old.jpg");
    expect(cancel).toBeGreaterThan(-1);
    expect(cancel).toBeLessThan(open);
  }, 30_000);

  it("drops upload rows on unmount so the next visit refetches the server's pending list", async () => {
    const user = userEvent.setup({ delay: null });
    const { unmount } = render(<Desk diskId="d1" />);
    await ready();
    await user.upload(input(), jpeg("a.jpg"));
    await screen.findByRole("progressbar", { name: /a\.jpg/ });
    unmount();
    expect(useStore.getState().uploads).toEqual({});
    expect(useStore.getState().filesStatusByDisk["d1"]).toBe("idle");
  });
});
