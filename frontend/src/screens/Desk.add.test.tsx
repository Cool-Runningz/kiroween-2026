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

type Handler = (method: string, path: string, body: unknown) => Response | undefined;
let post: Handler;
let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  useStore.setState({ managementToken: "test-token", dirtyByDisk: {}, staleDisk: {}, muted: false, openItemFileId: null });
  useStore.getState().clearFiles("d1");
  useStore.getState().setFiles("d1", [], []);
  clearUnauthorized();
  post = () => undefined;
  fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? "GET";
    const path = new URL(url, "http://x").pathname;
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    const custom = post(method, path, body);
    if (custom) return custom;
    if (method === "GET" && path === "/disks/d1") return json(200, diskBody());
    if (method === "GET" && path === "/disks/d1/files") return json(200, { files: [], pendingUploads: [] });
    return json(500, { code: "INTERNAL_ERROR", error: "x" });
  });
  vi.stubGlobal("fetch", fetchMock);
  vi.stubGlobal("matchMedia", (q: string) => ({ matches: false, media: q, addEventListener: () => {}, removeEventListener: () => {} }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

async function ready() {
  await screen.findByRole("heading", { level: 1, name: "Desk for Summer 24" });
}

const noteFile = { fileId: "n1", type: "note", addedInGeneration: 1, text: "Dear Sam\nhello" };
const linkFile = { fileId: "l1", type: "link", addedInGeneration: 1, label: "Our trip", url: "https://example.com/trip" };
const isAdd = (m: string, p: string) => m === "POST" && p === "/disks/d1/files";

describe("Add letter", () => {
  it("adds a letter by keyboard, announces it, marks dirty and focuses the new object", async () => {
    const user = userEvent.setup({ delay: null });
    post = (m, p, body) => (isAdd(m, p) ? (expect(body).toEqual({ type: "note", text: "Dear Sam\nhello" }), json(201, { file: noteFile })) : undefined);
    render(<Desk diskId="d1" />);
    await ready();
    const add = screen.getByRole("button", { name: /Add letter/ });
    add.focus();
    await user.keyboard("{Enter}");
    const dialog = await screen.findByRole("dialog", { name: "Add a letter" });
    const area = within(dialog).getByLabelText("Your letter");
    expect(document.activeElement).toBe(area);
    expect((await axe.run(document.body, axeOptions)).violations.map((v) => v.id)).toEqual([]);
    await user.type(area, "  Dear Sam\nhello  ");
    await user.tab();
    expect(document.activeElement).toBe(within(dialog).getByRole("button", { name: "Add letter" }));
    await user.keyboard("{Enter}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "Open letter: Dear Sam" })));
    expect(screen.getByText("Letter added", { selector: "[role='status']" })).toBeTruthy();
    expect(useStore.getState().dirtyByDisk["d1"]).toBe(true);
  });

  it("shows a validation error beside the field, keeps input, and makes no request", async () => {
    const user = userEvent.setup({ delay: null });
    render(<Desk diskId="d1" />);
    await ready();
    await user.click(screen.getByRole("button", { name: /Add letter/ }));
    const dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getByLabelText("Your letter"), "   ");
    await user.click(within(dialog).getByRole("button", { name: "Add letter" }));
    expect(within(dialog).getByRole("alert").textContent).toMatch(/1 to 10,000/);
    expect(fetchMock.mock.calls.some(([, i]) => (i as RequestInit | undefined)?.method === "POST")).toBe(false);
    expect(document.activeElement).toBe(within(dialog).getByLabelText("Your letter"));
  });

  it.each([
    ["DISK_FULL", 409, /would not fit/],
    ["ITEM_LIMIT_REACHED", 409, /100 items/],
    ["STALE_WRITE", 409, /changed somewhere else/],
  ])("shows %s in the dialog and keeps the input", async (code, status, text) => {
    const user = userEvent.setup({ delay: null });
    post = (m, p) => (isAdd(m, p) ? json(status, { code, error: "x" }) : undefined);
    render(<Desk diskId="d1" />);
    await ready();
    await user.click(screen.getByRole("button", { name: /Add letter/ }));
    const dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getByLabelText("Your letter"), "keep me");
    await user.click(within(dialog).getByRole("button", { name: "Add letter" }));
    expect((await within(dialog).findByRole("alert")).textContent).toMatch(text);
    expect((within(dialog).getByLabelText("Your letter") as HTMLTextAreaElement).value).toBe("keep me");
    expect(useStore.getState().dirtyByDisk["d1"]).toBeFalsy();
  });

  it("hands a 401 to the global alert and keeps the dialog and input", async () => {
    const user = userEvent.setup({ delay: null });
    post = (m, p) => (isAdd(m, p) ? json(401, { code: "UNAUTHORIZED", error: "x" }) : undefined);
    render(<Desk diskId="d1" />);
    await ready();
    await user.click(screen.getByRole("button", { name: /Add letter/ }));
    const dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getByLabelText("Your letter"), "hi");
    await user.click(within(dialog).getByRole("button", { name: "Add letter" }));
    await waitFor(() => expect((within(dialog).getByRole("button", { name: "Add letter" }) as HTMLButtonElement).disabled).toBe(false));
    expect(within(dialog).queryByRole("alert")).toBeNull();
    expect((within(dialog).getByLabelText("Your letter") as HTMLTextAreaElement).value).toBe("hi");
  });

  it("Esc closes without a request and returns focus to the Add button", async () => {
    const user = userEvent.setup({ delay: null });
    render(<Desk diskId="d1" />);
    await ready();
    const add = screen.getByRole("button", { name: /Add letter/ });
    await user.click(add);
    await screen.findByRole("dialog");
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(document.activeElement).toBe(add);
  });
});

describe("Add link", () => {
  it("adds a link, announces it and focuses the new object", async () => {
    const user = userEvent.setup({ delay: null });
    post = (m, p, body) =>
      isAdd(m, p)
        ? (expect(body).toEqual({ type: "link", url: "https://example.com/trip", label: "Our trip" }), json(201, { file: linkFile }))
        : undefined;
    render(<Desk diskId="d1" />);
    await ready();
    await user.click(screen.getByRole("button", { name: /Add link/ }));
    const dialog = await screen.findByRole("dialog", { name: "Add a link" });
    expect((await axe.run(document.body, axeOptions)).violations.map((v) => v.id)).toEqual([]);
    await user.type(within(dialog).getByLabelText("Link address"), " https://example.com/trip ");
    await user.type(within(dialog).getByLabelText("Label"), "Our trip");
    await user.keyboard("{Enter}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(document.activeElement?.getAttribute("aria-label")).toMatch(/^Open link: Our trip/));
    expect(screen.getByText("Link added", { selector: "[role='status']" })).toBeTruthy();
    expect(useStore.getState().dirtyByDisk["d1"]).toBe(true);
  });

  it("rejects a non-http address and an empty label beside each field", async () => {
    const user = userEvent.setup({ delay: null });
    render(<Desk diskId="d1" />);
    await ready();
    await user.click(screen.getByRole("button", { name: /Add link/ }));
    const dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getByLabelText("Link address"), "javascript:alert(1)");
    await user.click(within(dialog).getByRole("button", { name: "Add link" }));
    const alerts = within(dialog).getAllByRole("alert").map((a) => a.textContent);
    expect(alerts.some((t) => /http/.test(t ?? ""))).toBe(true);
    expect(alerts.some((t) => /1 to 100/.test(t ?? ""))).toBe(true);
    expect(fetchMock.mock.calls.some(([, i]) => (i as RequestInit | undefined)?.method === "POST")).toBe(false);
  });
});
