// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { ApiError } from "../api/client";
import { useStore } from "../store";
import Router from "./Router";
import { navigate, resetNavigationState } from "./navigation";
import { handleUnauthorized } from "./unauthorized";

// jsdom cannot judge color contrast; task 20 covers it.
const axeOptions = { rules: { "color-contrast": { enabled: false } } };

async function violations(node: Element): Promise<string[]> {
  const results = await axe.run(node, axeOptions);
  return results.violations.map((v) => `${v.id}: ${v.help}`);
}

function go(path: string) {
  act(() => navigate(path));
}

beforeEach(() => {
  window.history.replaceState(null, "", "/");
  resetNavigationState();
  window.sessionStorage.clear();
  window.localStorage.clear();
  useStore.setState({ managementToken: null, remembered: false });
});
afterEach(cleanup);

describe("shell", () => {
  it("has no axe violations and exactly one h1 and one main on landing", async () => {
    const { container } = render(<Router />);
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    expect(screen.getAllByRole("main")).toHaveLength(1);
    expect(document.title).toBe("Floppygram");
    expect(await violations(container)).toEqual([]);
  });

  it("makes the skip link the first tab stop and moves focus to main", async () => {
    const user = userEvent.setup();
    render(<Router />);
    await user.tab();
    const skip = screen.getByRole("link", { name: "Skip to content" });
    expect(document.activeElement).toBe(skip);
    await user.keyboard("{Enter}");
    expect(document.activeElement).toBe(screen.getByRole("main"));
    expect(window.location.hash).toBe("");
  });

  it("moves focus to the new h1, sets the title and announces on navigation", async () => {
    render(<Router />);
    go("/disks/new");
    const h1 = screen.getByRole("heading", { level: 1, name: "Customize it." });
    expect(document.activeElement).toBe(h1);
    expect(document.title).toBe("Customize · Floppygram");
    expect(screen.getAllByRole("status").some((r) => r.textContent?.includes("Customize page"))).toBe(true);
  });

  it("follows Back through popstate", async () => {
    render(<Router />);
    go("/disks/new");
    act(() => {
      window.history.back();
    });
    await screen.findByRole("heading", { level: 1, name: "Give someone a floppy." });
  });

  it("shows Landing with an explanation when a screen needs a token", async () => {
    const { container } = render(<Router />);
    go("/disks");
    expect(screen.getByRole("heading", { level: 1 }).textContent).toContain("Give someone a floppy.");
    expect(screen.getByText(/doesn't have access to any yet/)).toBeTruthy();
    expect(await violations(container)).toEqual([]);
  });

  it("shows the screen when a token exists", () => {
    useStore.setState({ managementToken: "tok" });
    render(<Router />);
    go("/disks");
    expect(screen.getByRole("heading", { level: 1, name: "My floppies" })).toBeTruthy();
  });

  it("shows a 404 screen with a way back for unknown paths", async () => {
    const { container } = render(<Router />);
    go("/nope");
    expect(screen.getByRole("heading", { level: 1, name: "Page not found" })).toBeTruthy();
    expect(await violations(container)).toEqual([]);
  });
});

function diskBody(diskId: string) {
  return {
    diskId,
    name: "Summer secrets",
    creatorLabel: "Maya",
    colors: ["tomato"],
    labelStyle: "handwritten",
    publishedGeneration: 0,
    pendingUploadCount: 0,
    sharingEnabled: false,
    totalWorkingSize: 0,
    totalPublishedSize: 0,
    createdAt: "2026-01-01T00:00:00.000Z",
  };
}
const json = (body: unknown) =>
  new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });

function stubDiskApi() {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: unknown) => {
      const path = new URL(String(url), "http://localhost").pathname;
      if (path === "/disks") return json({ disks: [{ ...diskBody("d1"), activeItemCount: 1 }] });
      if (path.endsWith("/files")) return json({ files: [{ fileId: "n1", type: "note", addedInGeneration: 1, text: "hi" }], pendingUploads: [] });
      return json(diskBody(path.split("/").filter(Boolean)[1] ?? "d1"));
    }),
  );
}

const heading = () => screen.getByRole("heading", { level: 1 });

describe("disk flow", () => {
  beforeEach(() => {
    useStore.setState({ managementToken: "tok" });
    useStore.getState().clearFiles("d1");
    useStore.getState().clearFiles("d2");
    stubDiskApi();
  });
  afterEach(() => vi.unstubAllGlobals());

  it("goes straight to the desk from the My floppies Edit link: no sleeve, no reading screen", async () => {
    const user = userEvent.setup();
    window.history.replaceState(null, "", "/disks");
    const { container } = render(<Router />);
    go("/disks");
    await user.click(await screen.findByRole("link", { name: "Edit Summer secrets" }));
    expect(window.location.pathname).toBe("/disks/d1");
    await screen.findByRole("heading", { level: 1, name: "Desk for Summer secrets" });
    expect(screen.queryByRole("button", { name: "Open it" })).toBeNull();
    expect(screen.queryByText("DISK READY.")).toBeNull();
    expect(document.activeElement).toBe(heading());
    expect(document.title).toBe("Desk · Floppygram");
    expect(await violations(container)).toEqual([]);
  });
  it("Back returns to My floppies, and Forward returns to the desk", async () => {
    window.history.replaceState(null, "", "/disks");
    render(<Router />);
    go("/disks");
    go("/disks/d1");
    await screen.findByRole("heading", { level: 1, name: "Desk for Summer secrets" });
    act(() => {
      window.history.back();
    });
    await screen.findByRole("heading", { level: 1, name: "My floppies" });
    act(() => {
      window.history.forward();
    });
    await screen.findByRole("heading", { level: 1, name: "Desk for Summer secrets" });
  });
  it("opens on the desk on a direct load", async () => {
    window.history.replaceState(null, "", "/disks/d1");
    render(<Router />);
    await screen.findByRole("heading", { level: 1, name: "Desk for Summer secrets" });
  });
  it("keeps loaded files and unsaved state when navigating into a disk", async () => {
    await useStore.getState().loadFiles("d1");
    useStore.setState({ dirtyByDisk: { d1: true } });
    window.history.replaceState(null, "", "/disks");
    render(<Router />);
    go("/disks");
    go("/disks/d1");
    await screen.findByRole("heading", { level: 1, name: "Desk for Summer secrets" });
    expect(useStore.getState().filesStatusByDisk["d1"]).toBe("ready");
    expect(useStore.getState().dirtyByDisk["d1"]).toBe(true);
    useStore.setState({ dirtyByDisk: {} });
  });

  it("never logs tokens, signed URLs or file contents during the flow", async () => {
    const spies = (["log", "info", "warn", "error", "debug"] as const).map((m) => vi.spyOn(console, m));
    window.history.replaceState(null, "", "/disks/d1");
    render(<Router />);
    await screen.findByRole("heading", { level: 1, name: "Desk for Summer secrets" });
    for (const s of spies) expect(s).not.toHaveBeenCalled();
    spies.forEach((s) => s.mockRestore());
  });
});

describe("401 handling", () => {
  it("shows a role=alert with a way back, forgets the token and returns to Landing", async () => {
    const user = userEvent.setup();
    useStore.setState({ managementToken: "tok" });
    const { container } = render(<Router />);
    go("/disks");
    expect(handleUnauthorized(new Error("x"))).toBe(false);
    act(() => {
      handleUnauthorized(new ApiError(401, "UNAUTHORIZED", "nope"));
    });
    expect(screen.getByRole("alert").textContent).toContain("no longer has access");
    expect(await violations(container)).toEqual([]);
    await user.click(screen.getByRole("button", { name: "Back to the start" }));
    expect(window.location.pathname).toBe("/");
    expect(useStore.getState().managementToken).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
