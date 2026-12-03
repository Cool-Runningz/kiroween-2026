// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { useStore } from "../store";
import Router from "../router/Router";
import { clearUnauthorized } from "../router/unauthorized";
import { resetNavigationState } from "../router/navigation";
import type { PublicDisk } from "../api/disks";

// jsdom cannot judge color contrast; task 20 covers it.
const axeOptions = { rules: { "color-contrast": { enabled: false } } };

function disk(over: Partial<PublicDisk>): PublicDisk {
  return {
    diskId: "d1",
    name: "Summer",
    creatorLabel: "Maya",
    colors: ["cherry-red"],
    labelStyle: "handwritten",
    publishedGeneration: 0,
    pendingUploadCount: 0,
    sharingEnabled: false,
    totalWorkingSize: 2048,
    totalPublishedSize: 0,
    activeItemCount: 4,
    createdAt: "2026-01-01T00:00:00.000Z",
    ...over,
  };
}

const A = disk({ diskId: "a", name: "Summer", savedAt: "2026-03-03T10:00:00.000Z" });
const B = disk({ diskId: "b", name: "Moving day", savedAt: "2026-03-02T10:00:00.000Z", activeItemCount: 1 });
const C = disk({ diskId: "c", name: "Boo", savedAt: "2026-03-01T10:00:00.000Z" });

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...headers } });

type Call = { method: string; path: string; body?: unknown };
let calls: Call[];
let onDelete: (n: number) => Response;
let onUpdate: (body: Record<string, unknown>) => Response;
let deleteCount: number;

beforeEach(() => {
  window.history.replaceState(null, "", "/disks");
  resetNavigationState();
  clearUnauthorized();
  window.sessionStorage.clear();
  window.localStorage.clear();
  useStore.setState({ managementToken: "test-token", remembered: false });
  useStore.getState().clearDisks();
  calls = [];
  deleteCount = 0;
  onDelete = () => json({ diskId: "x" });
  onUpdate = (body) => json({ ...A, ...body });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      const path = new URL(url, "http://localhost").pathname;
      const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : undefined;
      calls.push({ method, path, body });
      if (method === "GET") return json({ disks: [A, B, C] });
      if (method === "PUT") return onUpdate(body ?? {});
      if (method === "DELETE") return onDelete(++deleteCount);
      return json({}, 500);
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const names = () =>
  within(screen.getByRole("list", { name: "Your floppies" }))
    .getAllByRole("heading", { level: 2 })
    .map((h) => h.textContent);

describe("My Disks rename", () => {
  it("renames with only the draft fields, announces the Save caveat, and returns focus", async () => {
    const user = userEvent.setup();
    const { container } = render(<Router />);
    await screen.findByRole("list", { name: "Your floppies" });
    const opener = screen.getByRole("button", { name: "Rename Summer" });
    await user.click(opener);

    const dialog = screen.getByRole("dialog", { name: "Rename Summer" });
    const input = within(dialog).getByRole("textbox", { name: "Floppy name" });
    expect(document.activeElement).toBe(input);
    expect(dialog.textContent).toContain("after you publish");
    expect(dialog.classList.contains("on-paper")).toBe(true);
    expect(within(dialog).getByText("6 / 25")).toBeTruthy();
    const from = within(dialog).getByRole("textbox", { name: "From" }) as HTMLInputElement;
    expect(from.value).toBe("Maya");
    expect(within(dialog).getByText("4 / 25")).toBeTruthy();
    await user.tab();
    expect(document.activeElement).toBe(from);
    await user.tab();
    expect(document.activeElement).toBe(within(dialog).getByRole("button", { name: "Cancel" }));
    await user.tab();
    expect(document.activeElement).toBe(within(dialog).getByRole("button", { name: "Save" }));
    await user.tab();
    expect(document.activeElement).toBe(input);
    expect((await axe.run(document.body, axeOptions)).violations.map((v) => v.id)).toEqual([]);

    await user.clear(input);
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    expect(within(dialog).getByRole("alert").textContent).toContain("1 to 25");
    expect(calls.some((c) => c.method === "PUT")).toBe(false);

    await user.type(input, "  Summer 25  ");
    await user.clear(from);
    await user.type(from, " Maya and Sam ");
    await user.keyboard("{Enter}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    const put = calls.find((c) => c.method === "PUT");
    expect(put?.path).toBe("/disks/a");
    expect(put?.body).toEqual({ name: "Summer 25", creatorLabel: "Maya and Sam", colors: ["cherry-red"], labelStyle: "handwritten" });
    expect(names()).toContain("Summer 25");
    await waitFor(() =>
      expect(screen.getAllByRole("status").some((r) => /Recipients see the changes after you publish/.test(r.textContent ?? ""))).toBe(true),
    );
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Rename Summer 25" }));
    expect(container.querySelector("[inert]")).toBeNull();
  });

  it("rejects a From line over 25 characters without writing, and focuses it", async () => {
    const user = userEvent.setup();
    render(<Router />);
    await screen.findByRole("list", { name: "Your floppies" });
    await user.click(screen.getByRole("button", { name: "Rename Summer" }));
    const dialog = screen.getByRole("dialog");
    const from = within(dialog).getByRole("textbox", { name: "From" });
    await user.clear(from);
    await user.type(from, "x".repeat(26));
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    expect(within(dialog).getByRole("alert").textContent).toContain("up to 25");
    expect(document.activeElement).toBe(from);
    expect(from.getAttribute("aria-invalid")).toBe("true");
    expect(calls.some((c) => c.method === "PUT")).toBe(false);
  });
  it("closes on Escape without writing", async () => {
    const user = userEvent.setup();
    render(<Router />);
    await screen.findByRole("list", { name: "Your floppies" });
    await user.click(screen.getByRole("button", { name: "Rename Boo" }));
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(calls.some((c) => c.method === "PUT")).toBe(false);
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Rename Boo" }));
  });

  it("keeps the input and shows a message on failure", async () => {
    onUpdate = () => json({ code: "INTERNAL_ERROR", error: "secret detail" }, 500);
    const user = userEvent.setup();
    render(<Router />);
    await screen.findByRole("list", { name: "Your floppies" });
    await user.click(screen.getByRole("button", { name: "Rename Summer" }));
    const dialog = screen.getByRole("dialog");
    await user.type(within(dialog).getByRole("textbox", { name: "Floppy name" }), "!");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    expect((await within(dialog).findByRole("alert")).textContent).toBe("Something went wrong. Try again.");
    expect((within(dialog).getByRole("textbox", { name: "Floppy name" }) as HTMLInputElement).value).toBe("Summer!");
  });
});

describe("My Disks delete", () => {
  it("names the disk, focuses Keep it, never mentions sharing, and Keep it deletes nothing", async () => {
    const user = userEvent.setup();
    render(<Router />);
    await screen.findByRole("list", { name: "Your floppies" });
    await user.click(screen.getByRole("button", { name: "Delete Summer" }));
    const dialog = screen.getByRole("alertdialog", { name: "Throw away Summer?" });
    expect(document.activeElement).toBe(within(dialog).getByRole("button", { name: "Keep it" }));
    expect(dialog.textContent).toContain("Everything on it is deleted for good.");
    expect(dialog.textContent).not.toMatch(/share|link|download/i);
    expect((await axe.run(document.body, axeOptions)).violations.map((v) => v.id)).toEqual([]);

    await user.tab();
    expect(document.activeElement).toBe(within(dialog).getByRole("button", { name: "Delete forever" }));
    await user.tab();
    expect(document.activeElement).toBe(within(dialog).getByRole("button", { name: "Keep it" }));

    await user.keyboard("{Enter}");
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(calls.some((c) => c.method === "DELETE")).toBe(false);
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Delete Summer" }));
  });

  it("deletes, removes the card, announces, and focuses the next card", async () => {
    const user = userEvent.setup();
    render(<Router />);
    await screen.findByRole("list", { name: "Your floppies" });
    expect(names()).toEqual(["Summer", "Moving day", "Boo"]);
    await user.click(screen.getByRole("button", { name: "Delete Summer" }));
    await user.click(screen.getByRole("button", { name: "Delete forever" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(calls.filter((c) => c.method === "DELETE").map((c) => c.path)).toEqual(["/disks/a"]);
    expect(names()).toEqual(["Moving day", "Boo"]);
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("link", { name: "Edit Moving day" })));
    expect(screen.getAllByRole("status").some((r) => r.textContent === "Summer was deleted.")).toBe(true);
  });

  it("moves focus to New disk after deleting the last card", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_u: string, init?: RequestInit) =>
        (init?.method ?? "GET") === "GET" ? json({ disks: [A] }) : json({ diskId: "a" }),
      ),
    );
    const user = userEvent.setup();
    render(<Router />);
    await screen.findByRole("list", { name: "Your floppies" });
    await user.click(screen.getByRole("button", { name: "Delete Summer" }));
    await user.click(screen.getByRole("button", { name: "Delete forever" }));
    await screen.findByRole("heading", { level: 2, name: "Your shelf is empty." });
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("link", { name: "+ New floppy" })));
  });

  it("shows Still deleting on OPERATION_IN_PROGRESS, retries after Retry-After, then succeeds", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    onDelete = (n) =>
      n < 3 ? json({ code: "OPERATION_IN_PROGRESS", error: "busy" }, 409, { "Retry-After": "2" }) : json({ diskId: "a" });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    render(<Router />);
    await screen.findByRole("list", { name: "Your floppies" });
    await user.click(screen.getByRole("button", { name: "Delete Summer" }));
    await user.click(screen.getByRole("button", { name: "Delete forever" }));
    const dialog = await screen.findByRole("alertdialog");
    await waitFor(() => expect(within(dialog).getByRole("status").textContent).toBe("Still deleting"));
    expect(deleteCount).toBe(1);
    expect(within(dialog).getByRole("button", { name: "Keep it" }).hasAttribute("disabled")).toBe(true);
    await act(() => vi.advanceTimersByTimeAsync(1500));
    expect(deleteCount).toBe(1); // honors the 2 second Retry-After
    await act(() => vi.advanceTimersByTimeAsync(600));
    expect(deleteCount).toBe(2);
    await act(() => vi.advanceTimersByTimeAsync(2100));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(deleteCount).toBe(3);
    expect(names()).toEqual(["Moving day", "Boo"]);
  });

  it("stops after bounded attempts and offers a manual Try again", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    onDelete = (n) => (n <= 5 ? json({ code: "OPERATION_IN_PROGRESS", error: "busy" }, 409) : json({ diskId: "a" }));
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    render(<Router />);
    await screen.findByRole("list", { name: "Your floppies" });
    await user.click(screen.getByRole("button", { name: "Delete Summer" }));
    await user.click(screen.getByRole("button", { name: "Delete forever" }));
    for (let i = 0; i < 6; i += 1) await act(() => vi.advanceTimersByTimeAsync(2100)); // fallback wait is 2 s
    const dialog = screen.getByRole("alertdialog");
    expect(deleteCount).toBe(5);
    expect(within(dialog).getByRole("alert").textContent).toContain("still being deleted");
    await user.click(within(dialog).getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(deleteCount).toBe(6);
  });

  it("treats a 404 after a started delete as deleted", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    onDelete = (n) => (n === 1 ? json({ code: "OPERATION_IN_PROGRESS", error: "busy" }, 409, { "Retry-After": "1" }) : json({ code: "NOT_FOUND", error: "gone" }, 404));
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    render(<Router />);
    await screen.findByRole("list", { name: "Your floppies" });
    await user.click(screen.getByRole("button", { name: "Delete Boo" }));
    await user.click(screen.getByRole("button", { name: "Delete forever" }));
    await act(() => vi.advanceTimersByTimeAsync(1100));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(names()).toEqual(["Summer", "Moving day"]);
  });

  it("closes the dialog and raises the global alert on 401", async () => {
    onDelete = () => json({ code: "UNAUTHORIZED", error: "no" }, 401);
    const user = userEvent.setup();
    render(<Router />);
    await screen.findByRole("list", { name: "Your floppies" });
    await user.click(screen.getByRole("button", { name: "Delete Summer" }));
    await user.click(screen.getByRole("button", { name: "Delete forever" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(screen.getByRole("alert").textContent).toContain("no longer has access");
    expect(names()).toContain("Summer");
  });

  it("keeps the dialog open with a retryable message on other failures", async () => {
    onDelete = () => json({ code: "INTERNAL_ERROR", error: "x" }, 500);
    const user = userEvent.setup();
    render(<Router />);
    await screen.findByRole("list", { name: "Your floppies" });
    await user.click(screen.getByRole("button", { name: "Delete Summer" }));
    await user.click(screen.getByRole("button", { name: "Delete forever" }));
    const dialog = screen.getByRole("alertdialog");
    expect((await within(dialog).findByRole("alert")).textContent).toBe("Something went wrong. Try again.");
    expect(within(dialog).getByRole("button", { name: "Delete forever" }).hasAttribute("disabled")).toBe(false);
  });
});
