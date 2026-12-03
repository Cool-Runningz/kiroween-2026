// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { useStore } from "../store";
import Router from "../router/Router";
import { resetNavigationState } from "../router/navigation";

// jsdom cannot judge color contrast; task 20 covers it.
const axeOptions = { rules: { "color-contrast": { enabled: false } } };

beforeEach(() => {
  window.history.replaceState(null, "", "/");
  resetNavigationState();
  window.sessionStorage.clear();
  window.localStorage.clear();
  useStore.setState({ managementToken: null, remembered: false });
});
afterEach(cleanup);

describe("Landing", () => {
  it("has no axe violations, one h1, one main and no placeholder or external links", async () => {
    const { container } = render(<Router />);
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    expect(screen.getAllByRole("main")).toHaveLength(1);
    expect(container.querySelector('a[href="#"]')).toBeNull();
    expect(container.querySelector("img, [src^='http']")).toBeNull();
    const results = await axe.run(container, axeOptions);
    expect(results.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
  });

  it("keeps the decorative collage out of the accessibility tree", () => {
    render(<Router />);
    expect(screen.queryByRole("img", { name: /Floppy disk/ })).toBeNull();
    expect(screen.queryByText("DISK READY")).toBeNull();
  });

  it("makes the skip link the first tab stop, then reaches the real links in order", async () => {
    useStore.setState({ managementToken: "tok" });
    const user = userEvent.setup();
    render(<Router />);
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole("link", { name: "Skip to content" }));
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole("link", { name: "Floppygram" }));
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole("link", { name: "My floppies" }));
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole("link", { name: "Make a floppy disk" }));
  });
  it("hides the My floppies link when this browser has no token", async () => {
    const user = userEvent.setup();
    render(<Router />);
    expect(screen.queryByRole("link", { name: "My floppies" })).toBeNull();
    await user.tab();
    await user.tab();
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole("link", { name: "Make a floppy disk" }));
  });
  it("links the wordmark back to the landing page from inner screens", async () => {
    const user = userEvent.setup();
    render(<Router />);
    await user.click(screen.getByRole("link", { name: "Make a floppy disk" }));
    expect(window.location.pathname).toBe("/disks/new");
    const mark = screen.getByRole("link", { name: "Floppygram" });
    expect(mark.getAttribute("href")).toBe("/");
    await user.click(mark);
    expect(window.location.pathname).toBe("/");
    expect(screen.getByRole("heading", { level: 1, name: "Give someone a floppy." })).toBeTruthy();
  });
  it("navigates to the new disk screen from Make a floppy disk", async () => {
    const user = userEvent.setup();
    render(<Router />);
    await user.click(screen.getByRole("link", { name: "Make a floppy disk" }));
    expect(window.location.pathname).toBe("/disks/new");
    expect(screen.getByRole("heading", { level: 1, name: "Customize it." })).toBeTruthy();
  });
});
