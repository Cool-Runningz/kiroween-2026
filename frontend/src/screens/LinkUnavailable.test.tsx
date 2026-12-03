// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import axe from "axe-core";
import { ApiError } from "../api/client";
import Router from "../router/Router";
import { resetNavigationState } from "../router/navigation";
import { useRecipientStore } from "../store/recipientStore";
import LinkUnavailable from "./LinkUnavailable";

vi.mock("../api/shared", () => ({ getPublishedView: vi.fn(), requestKeepUrl: vi.fn() }));
import { getPublishedView } from "../api/shared";

// jsdom cannot judge color contrast; the contrast choices are fixed in the markup and checked by hand.
const axeOptions = { rules: { "color-contrast": { enabled: false } } };
const TOKEN = "T".repeat(43);

function stubMotion(reduce: boolean) {
  vi.stubGlobal("matchMedia", (q: string) => ({
    matches: reduce && q.includes("reduce"),
    media: q,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
}

beforeEach(() => {
  window.history.replaceState(null, "", "/");
  resetNavigationState();
  useRecipientStore.getState().reset();
  stubMotion(false);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("LinkUnavailable", () => {
  it.each([
    ["missing", "We can't find that floppy.", "NOTHING LIVES AT THIS ADDRESS.", /whole link was copied/],
    ["off", "This floppy was taken back.", "THE OWNER TURNED THIS LINK OFF.", /turned the link off/],
  ] as const)("shows the %s variant with one h1, an alert, a way out and no axe violations", async (reason, heading, crtLine, explanation) => {
    const { container } = render(<LinkUnavailable reason={reason} />);
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    const h1 = screen.getByRole("heading", { level: 1, name: heading });
    await waitFor(() => expect(document.activeElement).toBe(h1));
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain("A:\\ NO DISK FOUND");
    expect(alert.textContent).toContain(crtLine);
    expect(alert.textContent).toContain("INSERT DISK_");
    expect(screen.getByText(explanation)).toBeTruthy();
    expect(screen.getByText("nothing's wrong with your computer")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Make your own floppy" }).getAttribute("href")).toBe("/");
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.queryByText(/try again/i)).toBeNull();
    expect(container.textContent).not.toMatch(/☺/);
    expect(screen.getByText("INSERT DISK_").className).toContain("text-[#ffb52e]");
    expect(document.title).toBe("Link unavailable · Floppygram");
    expect((await axe.run(container, axeOptions)).violations).toEqual([]);
  });

  it("blinks the cursor, and drops it under reduced motion", () => {
    const { container, unmount } = render(<LinkUnavailable reason="missing" />);
    expect(container.querySelector(".blink")).not.toBeNull();
    unmount();
    stubMotion(true);
    const again = render(<LinkUnavailable reason="missing" />);
    expect(again.container.querySelector(".blink")).toBeNull();
  });
});

describe("RecipientFlow unavailable results", () => {
  const mount = () => {
    window.history.replaceState(null, "", `/d#s=${TOKEN}`);
    return render(<Router />);
  };

  it("404 shows the generic screen and reveals nothing about any disk, with no retry", async () => {
    vi.mocked(getPublishedView).mockRejectedValue(new ApiError(404, "NOT_FOUND", "Disk Summer 24 by Maya"));
    const { container } = mount();
    await screen.findByRole("heading", { level: 1, name: "We can't find that floppy." });
    expect(container.textContent).not.toMatch(/Summer|Maya|taken back|turned/);
    expect(screen.queryByRole("button", { name: /try again/i })).toBeNull();
    expect((await axe.run(container, axeOptions)).violations).toEqual([]);
  });

  it("410 shows the taken-back variant and moves focus to the h1", async () => {
    vi.mocked(getPublishedView).mockRejectedValue(new ApiError(410, "LINK_OFF", "x"));
    mount();
    const h1 = await screen.findByRole("heading", { level: 1, name: "This floppy was taken back." });
    await waitFor(() => expect(document.activeElement).toBe(h1));
    expect(screen.getByRole("alert").textContent).toContain("THE OWNER TURNED THIS LINK OFF.");
    expect(screen.queryByRole("button", { name: /try again/i })).toBeNull();
  });

  it("a malformed link shows the same missing screen with no Backend call", async () => {
    window.history.replaceState(null, "", "/d#s=short");
    render(<Router />);
    await screen.findByRole("heading", { level: 1, name: "We can't find that floppy." });
    expect(getPublishedView).not.toHaveBeenCalled();
    await act(async () => {});
  });
});
