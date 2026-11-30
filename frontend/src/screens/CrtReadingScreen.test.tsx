// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import CrtReadingScreen from "./CrtReadingScreen";
import { useStore } from "../store";
import { resetNavigationState } from "../router/navigation";
import { clearUnauthorized } from "../router/unauthorized";

// jsdom cannot judge color contrast; task 20 covers it.
const axeOptions = { rules: { "color-contrast": { enabled: false } } };

const DISK = {
  diskId: "d1",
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
const FILES = {
  files: [
    { fileId: "a", type: "photo", addedInGeneration: 1, fileName: "private-name.jpg" },
    { fileId: "b", type: "note", addedInGeneration: 1, text: "secret note text" },
    { fileId: "c", type: "note", addedInGeneration: 1, text: "another" },
    { fileId: "d", type: "link", addedInGeneration: 1, label: "my label", url: "https://example.com" },
  ],
  pendingUploads: [],
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

function stubFetch(handler: (url: string) => Response | Promise<Response>) {
  const fn = vi.fn(async (url: string) => handler(String(url)));
  vi.stubGlobal("fetch", fn);
  return fn;
}
function stubMotion(reduce: boolean) {
  vi.stubGlobal("matchMedia", (q: string) => ({
    matches: reduce && q.includes("reduce"),
    media: q,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
}
const happy = (url: string) => (url.includes("/files") ? json(FILES) : json(DISK));

beforeEach(() => {
  window.history.replaceState(null, "", "/disks/d1");
  resetNavigationState();
  clearUnauthorized();
  useStore.setState({ managementToken: "test-token", remembered: false });
  useStore.getState().clearFiles("d1");
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("CrtReadingScreen", () => {
  it("loads the disk and files, announces Disk ready, and enables Open the disk", async () => {
    stubMotion(false);
    stubFetch(happy);
    const onOpen = vi.fn();
    const { container } = render(<CrtReadingScreen diskId="d1" onOpen={onOpen} />);
    const open = screen.getByRole("button", { name: "Open the disk" });
    expect((open as HTMLButtonElement).disabled).toBe(true);
    await screen.findByText("DISK READY.");
    expect((open as HTMLButtonElement).disabled).toBe(false);
    expect(screen.getAllByRole("status").some((r) => r.textContent === "Disk ready")).toBe(true);
    expect(screen.getByText("FOUND 1 PHOTO\u00a0\u00a02 LETTERS\u00a0\u00a01 LINK", { normalizer: (t) => t })).toBeTruthy();
    expect(screen.getByRole("progressbar").getAttribute("aria-valuenow")).toBe("100");
    // No user content on the CRT.
    const crt = screen.getByRole("group", { name: "Disk reader screen" });
    for (const secret of ["private-name", "secret note", "my label", "Maya"]) {
      expect(crt.textContent).not.toContain(secret);
    }
    expect((await axe.run(container, axeOptions)).violations).toEqual([]);
    await userEvent.setup().click(open);
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it("is keyboard operable: Tab reaches Open the disk and Enter opens it", async () => {
    stubFetch(happy);
    const onOpen = vi.fn();
    render(<CrtReadingScreen diskId="d1" onOpen={onOpen} />);
    await screen.findByText("DISK READY.");
    const user = userEvent.setup();
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Open the disk" }));
    await user.keyboard("{Enter}");
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it("shows the ready state with no blink, slide or sweep under reduced motion", async () => {
    stubMotion(true);
    stubFetch(happy);
    const { container } = render(<CrtReadingScreen diskId="d1" onOpen={() => {}} />);
    await screen.findByText("DISK READY.");
    expect(container.querySelector(".blink, .rise")).toBeNull();
    expect(container.querySelector(".transition-\\[width\\]")).toBeNull();
    expect((await axe.run(container, axeOptions)).violations).toEqual([]);
  });

  it("uses the slide and blink when motion is allowed while reading", async () => {
    stubMotion(false);
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => (release = r));
    stubFetch(async (url) => {
      if (url.includes("/files")) await gate;
      return happy(url);
    });
    const { container } = render(<CrtReadingScreen diskId="d1" onOpen={() => {}} />);
    await waitFor(() => expect(container.querySelector(".rise")).not.toBeNull());
    expect(container.querySelector(".blink")).not.toBeNull();
    expect(screen.getByRole("progressbar").getAttribute("aria-valuenow")).toBe("50");
    release();
    await screen.findByText("DISK READY.");
    expect(container.querySelector(".rise")).toBeNull();
  });

  it("shows NO DISK FOUND with a link to My Disks on 404", async () => {
    stubFetch(() => json({ error: "gone", code: "NOT_FOUND" }, 404));
    const { container } = render(<CrtReadingScreen diskId="d1" onOpen={() => {}} />);
    await screen.findByText("NO DISK FOUND");
    expect(screen.getByRole("link", { name: "Back to My Disks" }).getAttribute("href")).toBe("/disks");
    expect(screen.queryByRole("button", { name: "Open the disk" })).toBeNull();
    expect((await axe.run(container, axeOptions)).violations).toEqual([]);
  });

  it("shows a retryable error, focuses Try again, and recovers on retry", async () => {
    let fail = true;
    stubFetch((url) => (fail ? json({ error: "x", code: "INTERNAL" }, 500) : happy(url)));
    render(<CrtReadingScreen diskId="d1" onOpen={() => {}} />);
    const retry = await screen.findByRole("button", { name: "Try again" });
    await waitFor(() => expect(document.activeElement).toBe(retry));
    expect(screen.getByText("READ ERROR")).toBeTruthy();
    fail = false;
    await userEvent.setup().keyboard("{Enter}");
    await screen.findByText("DISK READY.");
    expect((screen.getByRole("button", { name: "Open the disk" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("never logs tokens, signed URLs or file contents", async () => {
    const spies = (["log", "info", "warn", "error", "debug"] as const).map((m) => vi.spyOn(console, m));
    stubFetch(happy);
    render(<CrtReadingScreen diskId="d1" onOpen={() => {}} />);
    await screen.findByText("DISK READY.");
    for (const s of spies) expect(s).not.toHaveBeenCalled();
    spies.forEach((s) => s.mockRestore());
  });
});
