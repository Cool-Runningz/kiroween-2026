// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { useStore } from "../store";
import Router from "../router/Router";
import { clearUnauthorized, useUnauthorized } from "../router/unauthorized";
import { resetNavigationState } from "../router/navigation";

// jsdom cannot judge color contrast; task 20 covers it.
const axeOptions = { rules: { "color-contrast": { enabled: false } } };

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

const DISK = {
  diskId: "d1",
  name: "Summer",
  creatorLabel: "Maya",
  colors: ["ocean-blue", "ghost-white"],
  labelStyle: "typewriter",
  publishedGeneration: 0,
  pendingUploadCount: 0,
  sharingEnabled: false,
  totalWorkingSize: 0,
  totalPublishedSize: 0,
  createdAt: "2026-01-01T00:00:00.000Z",
};

function stubFetch(handler: (url: string, init: RequestInit) => Response | Promise<Response>) {
  const fn = vi.fn(async (url: string, init: RequestInit) => handler(url, init));
  vi.stubGlobal("fetch", fn);
  return fn;
}

function Probe() {
  return useUnauthorized() ? <p>probe: unauthorized</p> : null;
}

beforeEach(() => {
  window.history.replaceState(null, "", "/disks/new");
  resetNavigationState();
  clearUnauthorized();
  window.sessionStorage.clear();
  window.localStorage.clear();
  useStore.setState({ managementToken: null, remembered: false });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Disk Editor, Look step", () => {
  it("has no axe violations and one h1", async () => {
    const { container } = render(<Router />);
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    // Phase 6 zoom fix: a single minmax(0,1fr) column below lg so the panel cannot widen the page.
    expect(container.querySelector("main")?.className ?? container.firstElementChild?.className).toContain("grid-cols-1");
    const results = await axe.run(container, axeOptions);
    expect(results.violations).toEqual([]);
  });

  it("hides the My disks button until this browser has a token, and offers it after", () => {
    const { unmount } = render(<Router />);
    expect(screen.queryByRole("link", { name: /My disks/ })).toBeNull();
    expect(screen.getByRole("radiogroup", { name: "Floppy color" })).toBeTruthy();
    unmount();
    useStore.setState({ managementToken: "tok" });
    render(<Router />);
    expect(screen.getByRole("link", { name: /My disks/ }).getAttribute("href")).toBe("/disks");
  });
  it("moves checked color with arrow keys, wrapping, with roving tabindex", async () => {
    const user = userEvent.setup();
    render(<Router />);
    const radios = screen.getAllByRole("radio").slice(0, 6);
    expect(radios.map((r) => r.textContent?.replace("✓", ""))).toEqual(["Tomato", "Blue", "Mustard", "Black", "Green", "Kiro purple"]);
    expect(screen.queryByRole("radio", { name: "Standard" })).toBeNull();
    expect(radios[0].getAttribute("aria-checked")).toBe("true");
    expect(radios.map((r) => r.tabIndex)).toEqual([0, -1, -1, -1, -1, -1]);
    radios[0].focus();
    await user.keyboard("{ArrowRight}");
    expect(radios[1].getAttribute("aria-checked")).toBe("true");
    expect(document.activeElement).toBe(radios[1]);
    expect(radios[1].tabIndex).toBe(0);
    await user.keyboard("{ArrowLeft}{ArrowLeft}");
    expect(radios[5].getAttribute("aria-checked")).toBe("true");
  });

  it("keeps input and announces field errors without calling the API", async () => {
    const user = userEvent.setup();
    const fetchFn = stubFetch(() => json({}));
    render(<Router />);
    await user.type(screen.getByLabelText("From"), "Dan");
    await user.click(screen.getByRole("button", { name: "Create disk" }));
    const name = screen.getByLabelText("Disk name");
    expect(name.getAttribute("aria-invalid")).toBe("true");
    expect(name.getAttribute("aria-describedby")).toBeTruthy();
    expect(screen.getAllByRole("alert").some((a) => /name of 1 to 25/.test(a.textContent ?? ""))).toBe(true);
    expect((screen.getByLabelText("From") as HTMLInputElement).value).toBe("Dan");
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("creates a disk with translated words and shows the token notice before the Sleeve", async () => {
    const user = userEvent.setup();
    const fetchFn = stubFetch(() => json({ ...DISK, managementToken: "issued-token" }, 201));
    const log = vi.spyOn(console, "log");
    const { container } = render(<Router />);
    await user.type(screen.getByLabelText("Disk name"), "  Summer ");
    await user.click(screen.getByRole("radio", { name: "Blue" }));
    await user.click(screen.getByRole("radio", { name: "Typed" }));
    await user.click(screen.getByRole("radio", { name: "Kiro purple" }));
    await user.click(screen.getByRole("button", { name: "Create disk" }));

    const heading = await screen.findByRole("heading", { name: "Keep your private link." });
    expect(useStore.getState().managementToken).toBe("issued-token");
    expect(JSON.parse(String(fetchFn.mock.calls[0][1].body))).toEqual({
      name: "Summer",
      creatorLabel: "",
      colors: ["pumpkin"],
      labelStyle: "typewriter",
    });
    expect(document.activeElement).toBe(heading);
    expect(window.location.pathname).toBe("/disks/new");
    expect(screen.getAllByRole("status").some((r) => /only way back/.test(r.textContent ?? ""))).toBe(true);
    expect(container.textContent).toMatch(/Anyone with the link can manage them/);
    expect(container.textContent).not.toContain("issued-token");
    expect(container.innerHTML).not.toContain("issued-token");
    expect(log).not.toHaveBeenCalled();
    expect((await axe.run(container, axeOptions)).violations).toEqual([]);

    await user.click(screen.getByRole("button", { name: "Continue to my disk" }));
    expect(window.location.pathname).toBe("/disks/d1");
  });

  it("selecting Kiro purple by keyboard shows the Kiro treatment, and leaving it removes it", async () => {
    const user = userEvent.setup();
    stubFetch(() => json({}));
    const { container } = render(<Router />);
    expect(screen.queryByRole("radiogroup", { name: "Edition" })).toBeNull();
    expect(container.textContent).not.toMatch(/Kiro Edition uses Kiro purple/);
    expect(screen.queryByRole("img", { name: /Kiro Edition/ })).toBeNull();
    screen.getByRole("radio", { name: "Tomato" }).focus();
    await user.keyboard("{ArrowLeft}");
    const kiro = screen.getByRole("radio", { name: "Kiro purple" }) as HTMLButtonElement;
    expect(kiro.getAttribute("aria-checked")).toBe("true");
    expect(document.activeElement).toBe(kiro);
    expect(screen.getByRole("img", { name: /Kiro Edition/ })).toBeTruthy();
    for (const r of screen.getAllByRole("radio")) expect((r as HTMLButtonElement).disabled).toBe(false);
    expect((await axe.run(container, axeOptions)).violations).toEqual([]);
    await user.keyboard("{ArrowRight}");
    expect(screen.queryByRole("img", { name: /Kiro Edition/ })).toBeNull();
  });
  it("remember checkbox is off by default and moves the token between storages", async () => {
    const user = userEvent.setup();
    stubFetch(() => json({ ...DISK, managementToken: "issued-token" }, 201));
    render(<Router />);
    await user.type(screen.getByLabelText("Disk name"), "Summer");
    await user.click(screen.getByRole("button", { name: "Create disk" }));
    const box = (await screen.findByRole("checkbox", { name: "Remember this browser" })) as HTMLInputElement;
    expect(box.checked).toBe(false);
    expect(window.sessionStorage.length).toBe(1);
    expect(window.localStorage.length).toBe(0);
    await user.click(box);
    expect(window.localStorage.length).toBe(1);
    expect(window.sessionStorage.length).toBe(0);
    await user.click(box);
    expect(window.sessionStorage.length).toBe(1);
    expect(window.localStorage.length).toBe(0);
  });

  it("builds the fragment link only on copy, and reports a copy failure", async () => {
    const user = userEvent.setup();
    stubFetch(() => json({ ...DISK, managementToken: "issued-token" }, 201));
    render(<Router />);
    await user.type(screen.getByLabelText("Disk name"), "Summer");
    await user.click(screen.getByRole("button", { name: "Create disk" }));
    const copy = await screen.findByRole("button", { name: "Copy edit link" });
    const writeText = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error("no"));
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    expect(writeText).not.toHaveBeenCalled();
    await user.click(copy);
    expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/#t=issued-token`);
    await waitFor(() =>
      expect(screen.getAllByRole("status").some((r) => /copied/.test(r.textContent ?? ""))).toBe(true),
    );
    await user.click(copy);
    expect((await screen.findByRole("alert")).textContent).toMatch(/didn't copy/);
  });

  it("goes straight to the Sleeve when a token already exists", async () => {
    const user = userEvent.setup();
    useStore.setState({ managementToken: "t" });
    const fetchFn = stubFetch(() => json(DISK, 201));
    render(<Router />);
    await user.type(screen.getByLabelText("Disk name"), "Summer");
    await user.click(screen.getByRole("button", { name: "Create disk" }));
    await waitFor(() => expect(window.location.pathname).toBe("/disks/d1"));
    expect((fetchFn.mock.calls[0][1].headers as Record<string, string>).Authorization).toBe("Bearer t");
    expect(screen.queryByRole("heading", { name: "Keep your private link." })).toBeNull();
  });

  it("explains DISK_LIMIT_REACHED with a link to My Disks and keeps input", async () => {
    const user = userEvent.setup();
    useStore.setState({ managementToken: "t" });
    stubFetch(() => json({ error: "x", code: "DISK_LIMIT_REACHED" }, 409));
    render(<Router />);
    await user.type(screen.getByLabelText("Disk name"), "Another");
    await user.click(screen.getByRole("button", { name: "Create disk" }));
    const link = await screen.findByRole("link", { name: "Go to My Disks" });
    expect(link.getAttribute("href")).toBe("/disks");
    expect((screen.getByLabelText("Disk name") as HTMLInputElement).value).toBe("Another");
  });

  it("raises the global alert on 401 instead of its own message", async () => {
    const user = userEvent.setup();
    useStore.setState({ managementToken: "t" });
    stubFetch(() => json({ error: "x", code: "UNAUTHORIZED" }, 401));
    render(
      <>
        <Probe />
        <Router />
      </>,
    );
    await user.type(screen.getByLabelText("Disk name"), "Another");
    await user.click(screen.getByRole("button", { name: "Create disk" }));
    await screen.findByText("probe: unauthorized");
    expect(screen.queryByText("Something went wrong. Try again.")).toBeNull();
  });

  it("loads an existing disk for edit and shows its look", async () => {
    window.history.replaceState(null, "", "/disks/d1/edit");
    useStore.setState({ managementToken: "t" });
    stubFetch(() => json(DISK));
    render(<Router />);
    await waitFor(() => expect((screen.getByLabelText("Disk name") as HTMLInputElement).value).toBe("Summer"));
    expect(screen.getByRole("radio", { name: "Typed" }).getAttribute("aria-checked")).toBe("true");
    expect(screen.getByRole("radio", { name: "Kiro purple" }).getAttribute("aria-checked")).toBe("true");
    expect(screen.getByRole("img", { name: /Kiro Edition/ })).toBeTruthy();
  });
  it("checks Kiro purple for a disk stored as pumpkin", async () => {
    window.history.replaceState(null, "", "/disks/d1/edit");
    useStore.setState({ managementToken: "t" });
    stubFetch(() => json({ ...DISK, colors: ["pumpkin"] }));
    render(<Router />);
    await waitFor(() => expect((screen.getByLabelText("Disk name") as HTMLInputElement).value).toBe("Summer"));
    expect(screen.getByRole("radio", { name: "Kiro purple" }).getAttribute("aria-checked")).toBe("true");
    expect(screen.getByRole("img", { name: /Kiro Edition/ })).toBeTruthy();
  });
});
