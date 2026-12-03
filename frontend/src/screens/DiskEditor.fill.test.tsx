// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { useStore } from "../store";
import Router from "../router/Router";
import { clearUnauthorized } from "../router/unauthorized";
import { resetNavigationState } from "../router/navigation";

// jsdom cannot judge color contrast; task 20 covers it.
const axeOptions = { rules: { "color-contrast": { enabled: false } } };
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

const DISK = {
  diskId: "d1",
  name: "Summer",
  creatorLabel: "Maya",
  colors: ["ocean-blue"],
  labelStyle: "typewriter",
  publishedGeneration: 0,
  pendingUploadCount: 0,
  sharingEnabled: false,
  totalWorkingSize: 0,
  totalPublishedSize: 0,
  createdAt: "2026-01-01T00:00:00.000Z",
};
const FILES = [
  { fileId: "n1", type: "note", addedInGeneration: 1, text: "Dear Sam\nhello" },
  { fileId: "l1", type: "link", addedInGeneration: 1, label: "Our trip", url: "https://example.com/trip" },
  { fileId: "p1", type: "photo", addedInGeneration: 1, fileName: "beach.jpg" },
];

let removed: string[];
beforeEach(() => {
  removed = [];
  window.history.replaceState(null, "", "/disks/d1/edit");
  resetNavigationState();
  clearUnauthorized();
  window.sessionStorage.clear();
  useStore.setState({ managementToken: "t", dirtyByDisk: {}, staleDisk: {}, uploads: {} });
  useStore.getState().clearFiles("d1");
  vi.stubGlobal("matchMedia", (q: string) => ({ matches: false, media: q, addEventListener: () => {}, removeEventListener: () => {} }));
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      const path = new URL(url, "http://x").pathname;
      if (method === "GET" && path === "/disks/d1") return json(DISK);
      if (method === "GET" && path === "/disks/d1/files") return json({ files: FILES.filter((f) => !removed.includes(f.fileId)), pendingUploads: [] });
      if (method === "PUT" && path === "/disks/d1") return json(DISK);
      if (method === "POST" && path === "/disks/d1/save") return json({ ...DISK, publishedGeneration: 1, savedAt: "2026-02-01T00:00:00Z" });
      if (method === "DELETE" && path.startsWith("/disks/d1/files/")) {
        removed.push(path.split("/").pop()!);
        return new Response(null, { status: 204 });
      }
      return json({ code: "INTERNAL_ERROR", error: "x" }, 500);
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

async function openFill(user: ReturnType<typeof userEvent.setup>) {
  await waitFor(() => expect((screen.getByLabelText("Disk name") as HTMLInputElement).value).toBe("Summer"));
  await user.click(screen.getByRole("tab", { name: /Fill/ }));
  await screen.findByRole("heading", { name: "Fill it up." });
}

describe("Disk Editor, Fill step", () => {
  it("lists items with name, type, Edit and Remove, and no reorder controls", async () => {
    const user = userEvent.setup({ delay: null });
    const { container } = render(<Router />);
    await openFill(user);
    const list = await screen.findByRole("list", { name: "On the disk" });
    const rows = within(list).getAllByRole("listitem");
    expect(rows).toHaveLength(3);
    expect(within(list).getByText("Our trip")).toBeTruthy();
    expect(within(list).getAllByRole("button", { name: /^Edit / })).toHaveLength(2); // photos have no Edit
    expect(within(list).getAllByRole("button", { name: /^Remove / })).toHaveLength(3);
    expect(screen.queryByRole("button", { name: /move (up|down)|reorder/i })).toBeNull();
    expect(screen.getByRole("button", { name: "Add photos" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Publish" })).toBeTruthy();
    expect((await axe.run(container, axeOptions)).violations).toEqual([]);
  });

  it("switches steps with arrow keys and keeps one tab stop", async () => {
    const user = userEvent.setup({ delay: null });
    render(<Router />);
    await waitFor(() => expect((screen.getByLabelText("Disk name") as HTMLInputElement).value).toBe("Summer"));
    const [look, fill] = screen.getAllByRole("tab");
    expect([look!.tabIndex, fill!.tabIndex]).toEqual([0, -1]);
    look!.focus();
    await user.keyboard("{ArrowRight}");
    await screen.findByRole("heading", { name: "Fill it up." });
    await waitFor(() => expect(document.activeElement).toBe(fill));
    expect(fill!.getAttribute("aria-selected")).toBe("true");
  });

  it("removes an item by keyboard, marks the disk unsaved and moves focus on", async () => {
    const user = userEvent.setup({ delay: null });
    render(<Router />);
    await openFill(user);
    const remove = await screen.findByRole("button", { name: /^Remove letter/ });
    remove.focus();
    await user.keyboard("{Enter}");
    await waitFor(() => expect(removed).toEqual(["n1"]));
    await waitFor(() => expect(screen.queryByRole("button", { name: /^Remove letter/ })).toBeNull());
    expect(useStore.getState().dirtyByDisk["d1"]).toBe(true);
    await waitFor(() => expect(screen.getByRole("list", { name: "On the disk" }).contains(document.activeElement)).toBe(true));
  });

  it("clears the removal message on Save, and the status and preview chip agree", async () => {
    const user = userEvent.setup({ delay: null });
    render(<Router />);
    await openFill(user);
    const remove = await screen.findByRole("button", { name: /^Remove letter/ });
    remove.focus();
    await user.keyboard("{Enter}");
    await screen.findByText(/Letter removed\./, { selector: "[role='status']" });
    const fillStatus = () => screen.getAllByRole("status").find((e) => /Unpublished|Published|Not published/.test(e.textContent ?? ""))!;
    expect(fillStatus().textContent).toContain("Unpublished changes");
    expect(screen.getAllByText("Unpublished changes").length).toBe(2); // the preview chip and the Fill status
    await user.click(screen.getByRole("button", { name: "Publish" }));
    await waitFor(() => expect(screen.queryByText(/Letter removed\./)).toBeNull());
    await waitFor(() => expect(screen.getAllByText(/^(✓ )?Published$/).length).toBe(2));
    expect((await axe.run(document.body, axeOptions)).violations.map((v) => v.id)).toEqual([]);
  });
  it("clears the Look-step notice on Save", async () => {
    const user = userEvent.setup({ delay: null });
    render(<Router />);
    await waitFor(() => expect((screen.getByLabelText("Disk name") as HTMLInputElement).value).toBe("Summer"));
    await user.click(screen.getByRole("button", { name: "Update look" }));
    await screen.findByText(/Look updated\./, { selector: "[role='status']" });
    await user.click(screen.getByRole("tab", { name: /Fill/ }));
    await screen.findByRole("heading", { name: "Fill it up." });
    await user.click(screen.getByRole("button", { name: "Publish" }));
    await waitFor(() => expect(screen.getAllByText(/^(✓ )?Published$/).length).toBe(2));
    expect(screen.queryByText(/Look updated\./)).toBeNull();
  });
  it("shows a loading state in the preview while an existing disk loads", async () => {
    render(<Router />);
    expect(screen.getAllByText("Loading…").length).toBeGreaterThan(0);
    expect(screen.queryByText("Not published yet")).toBeNull();
    await waitFor(() => expect((screen.getByLabelText("Disk name") as HTMLInputElement).value).toBe("Summer"));
    expect(screen.getByText("Not published yet")).toBeTruthy();
  });
  it("opens the add letter dialog from the Fill step", async () => {
    const user = userEvent.setup({ delay: null });
    render(<Router />);
    await openFill(user);
    await user.click(screen.getByRole("button", { name: "Add letter" }));
    expect(await screen.findByRole("dialog", { name: "Add a letter" })).toBeTruthy();
  });

  it("has no Fill tab on a new disk", async () => {
    window.history.replaceState(null, "", "/disks/new");
    render(<Router />);
    expect(screen.queryByRole("tab")).toBeNull();
  });
});
