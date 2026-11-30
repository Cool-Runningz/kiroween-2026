// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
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
    const h1 = screen.getByRole("heading", { level: 1, name: "New disk" });
    expect(document.activeElement).toBe(h1);
    expect(document.title).toBe("New disk · Floppygram");
    expect(screen.getAllByRole("status").some((r) => r.textContent?.includes("New disk page"))).toBe(true);
  });

  it("follows Back through popstate", async () => {
    render(<Router />);
    go("/disks/new");
    act(() => {
      window.history.back();
    });
    await screen.findByRole("heading", { level: 1, name: "Give someone a disk." });
  });

  it("shows Landing with an explanation when a screen needs a token", async () => {
    const { container } = render(<Router />);
    go("/disks");
    expect(screen.getByRole("heading", { level: 1 }).textContent).toContain("Give someone a disk.");
    expect(screen.getByText(/doesn't have access to any yet/)).toBeTruthy();
    expect(await violations(container)).toEqual([]);
  });

  it("shows the screen when a token exists", () => {
    useStore.setState({ managementToken: "tok" });
    render(<Router />);
    go("/disks");
    expect(screen.getByRole("heading", { level: 1, name: "My disks" })).toBeTruthy();
  });

  it("shows a 404 screen with a way back for unknown paths", async () => {
    const { container } = render(<Router />);
    go("/nope");
    expect(screen.getByRole("heading", { level: 1, name: "Page not found" })).toBeTruthy();
    expect(await violations(container)).toEqual([]);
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
