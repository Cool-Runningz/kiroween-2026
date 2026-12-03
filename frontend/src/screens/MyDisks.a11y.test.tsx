// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { useStore } from "../store";
import Router from "../router/Router";
import { clearUnauthorized, useUnauthorized } from "../router/unauthorized";
import { resetNavigationState } from "../router/navigation";
import { filterDisks, formatBytes, formatPublishedAt, savedStatus, sortDisks } from "../lib/diskList";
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
    activeItemCount: 3,
    createdAt: "2026-01-01T00:00:00.000Z",
    ...over,
  };
}

const DISKS = [
  disk({ diskId: "a", name: "Summer", savedAt: "2026-03-02T10:00:00.000Z", sharingEnabled: true }),
  disk({ diskId: "b", name: "moving day", createdAt: "2026-02-01T00:00:00.000Z", activeItemCount: 1 }),
  disk({ diskId: "c", name: "Boo", colors: ["midnight-purple", "ghost-white"], savedAt: "2026-01-10T10:00:00.000Z" }),
];

function stubFetch(handler: () => Response | Promise<Response>) {
  const fn = vi.fn(async () => handler());
  vi.stubGlobal("fetch", fn);
  return fn;
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

function UnauthorizedProbe() {
  return useUnauthorized() ? <p>probe: unauthorized</p> : null;
}

beforeEach(() => {
  window.history.replaceState(null, "", "/disks");
  resetNavigationState();
  clearUnauthorized();
  window.sessionStorage.clear();
  window.localStorage.clear();
  useStore.setState({ managementToken: "test-token", remembered: false });
  useStore.getState().clearDisks();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("diskList helpers", () => {
  it("filters by name ignoring case and sorts by name and by date", () => {
    expect(filterDisks(DISKS, "  SUM ").map((d) => d.diskId)).toEqual(["a"]);
    expect(filterDisks(DISKS, "").length).toBe(3);
    expect(sortDisks(DISKS, "name").map((d) => d.diskId)).toEqual(["c", "b", "a"]);
    expect(sortDisks(DISKS, "date").map((d) => d.diskId)).toEqual(["a", "b", "c"]);
    expect(formatBytes(2048)).toBe("2.0 KB");
  });
});

describe("My Disks", () => {
  it("shows a loading status, then the shelf, with no axe violations and one list call", async () => {
    const fetchFn = stubFetch(() => json({ disks: DISKS }));
    const { container } = render(<Router />);
    expect(screen.getAllByRole("status").some((r) => r.textContent === "Loading your floppies")).toBe(true);
    await screen.findByRole("list", { name: "Your floppies" });
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    expect(screen.getAllByRole("main")).toHaveLength(1);
    expect(screen.getByText(/Not published yet/)).toBeTruthy();
    expect(screen.getAllByText(/^Published /)).toHaveLength(2);
    expect(screen.getByRole("button", { name: "Share Summer" })).toBeTruthy();
    // Only saved disks can be shared: "moving day" has never been saved, so it has no Share button.
    expect(screen.getAllByRole("button", { name: /^Share / })).toHaveLength(2);
    expect(screen.queryByRole("button", { name: "Share moving day" })).toBeNull();
    expect(screen.getByRole("button", { name: "Rename moving day" })).toBeTruthy();
    expect(screen.getAllByText("Shared")).toHaveLength(1); // a: saved and on
    expect(screen.getAllByText("Link off")).toHaveLength(1); // c: saved, off. b is "Not published yet"
    // No visible chip. Only the Kiro disk (c) conveys the edition, in screen-reader-only text.
    expect(screen.getAllByText("Kiro Edition", { selector: "p.sr-only" })).toHaveLength(1);
    expect(screen.queryByText("Kiro Edition", { selector: "span" })).toBeNull();
    // Phase 6 fixes: card controls sit in .on-paper (ink focus ring); toolbar wraps; hint is paper/90.
    for (const name of ["Rename Summer", "Share Summer", "Delete Summer"]) {
      expect((screen.getByRole("button", { name }) as HTMLElement).closest(".on-paper")).not.toBeNull();
    }
    expect(screen.getByRole("link", { name: "Edit Summer" }).closest(".on-paper")).not.toBeNull();
    expect(screen.getByRole("banner").className).toContain("flex-wrap");
    const helper = screen.getByText(/This browser keeps the private edit links/).className;
    expect(helper).toContain("text-paper");
    expect(helper).not.toContain("text-paper/"); // full-strength cream on felt, no fading
    const results = await axe.run(container, axeOptions);
    expect(results.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
  });

  it("says when a disk was published, with the time of day", () => {
    const when = formatPublishedAt("2026-12-02T15:42:00Z");
    expect(when).toMatch(/^Dec \d{1,2}, 2026, \d{1,2}:\d{2} (AM|PM)$/);
    expect(savedStatus("2026-12-02T15:42:00Z")).toBe(`Published ${when}`);
    expect(savedStatus(undefined)).toBe("Not published yet");
    expect(savedStatus("not a date")).toBe("Published");
    // two publishes on the same day are told apart
    expect(savedStatus("2026-12-02T09:05:00Z")).not.toBe(savedStatus("2026-12-02T18:30:00Z"));
  });
  it("shows an icon beside Shared and Link off, as decoration beside the words", async () => {
    stubFetch(() => json({ disks: DISKS }));
    const { container } = render(<Router />);
    await screen.findByRole("list", { name: "Your floppies" });
    const shared = container.querySelector('[data-disk-sharing="a"]') as HTMLElement;
    const off = container.querySelector('[data-disk-sharing="c"]') as HTMLElement;
    expect(shared.textContent).toBe("Shared");
    expect(off.textContent).toBe("Link off");
    expect(shared.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
    expect(off.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
    expect(shared.querySelector("svg")?.innerHTML).not.toBe(off.querySelector("svg")?.innerHTML); // different shapes, not just color
  });
  it("searches case-insensitively and shows the no-match state", async () => {
    stubFetch(() => json({ disks: DISKS }));
    const user = userEvent.setup();
    render(<Router />);
    await screen.findByRole("list", { name: "Your floppies" });

    const nameOrder = () =>
      within(screen.getByRole("list", { name: "Your floppies" }))
        .getAllByRole("heading", { level: 2 })
        .map((h) => h.textContent);
    expect(nameOrder()).toEqual(["Summer", "moving day", "Boo"]);
    // No sort controls for now: the shelf is always newest first.
    expect(screen.queryByRole("group", { name: "Sort by" })).toBeNull();

    await user.type(screen.getByRole("searchbox"), "MOVING");
    expect(nameOrder()).toEqual(["moving day"]);

    await user.clear(screen.getByRole("searchbox"));
    await user.type(screen.getByRole("searchbox"), "zzz");
    expect(screen.getByRole("heading", { level: 2, name: 'No floppies match "zzz".' })).toBeTruthy();
  });

  it("reaches Edit by keyboard and opens that disk", async () => {
    stubFetch(() => json({ disks: [DISKS[0]] }));
    const user = userEvent.setup();
    render(<Router />);
    const edit = await screen.findByRole("link", { name: "Edit Summer" });
    edit.focus();
    await user.keyboard("{Enter}");
    expect(window.location.pathname).toBe("/disks/a");
  });

  it("opens the Share dialog, shows status changes from patchDisk, and returns focus to that Share button", async () => {
    const fetchFn = stubFetch((): Response => json({ disks: [DISKS[0]] }));
    const user = userEvent.setup();
    render(<Router />);
    const share = await screen.findByRole("button", { name: "Share Summer" });
    await user.click(share);
    await screen.findByRole("dialog");
    useStore.getState().patchDisk("a", { sharingEnabled: false });
    await waitFor(() => expect(screen.getByText("Link off")).toBeTruthy());
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Share Summer" }));
    const urls = (fetchFn.mock.calls as unknown as unknown[][]).map((c) => String(c[0]));
    expect(urls.every((u) => !u.includes("/shared"))).toBe(true);
  });

  it("shows the empty shelf with a Make a floppy disk link", async () => {
    stubFetch(() => json({ disks: [] }));
    const { container } = render(<Router />);
    await screen.findByRole("heading", { level: 2, name: "Your shelf is empty." });
    expect(screen.getByRole("link", { name: "Make a floppy disk" }).getAttribute("href")).toBe("/disks/new");
    const results = await axe.run(container, axeOptions);
    expect(results.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
  });

  it("shows a retryable error alert for failures", async () => {
    let fail = true;
    stubFetch(() => (fail ? json({ code: "INTERNAL_ERROR", error: "boom detail" }, 500) : json({ disks: DISKS })));
    const user = userEvent.setup();
    render(<Router />);
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Something went wrong. Try again.");
    expect(alert.textContent).not.toContain("boom");
    fail = false;
    await user.click(screen.getByRole("button", { name: "Try again" }));
    await screen.findByRole("list", { name: "Your floppies" });
  });

  it("hands a 401 to the global unauthorized alert instead of its own message", async () => {
    stubFetch(() => json({ code: "UNAUTHORIZED", error: "nope" }, 401));
    render(
      <>
        <UnauthorizedProbe />
        <Router />
      </>,
    );
    await screen.findByText("probe: unauthorized");
    expect(screen.getByRole("alert").textContent).toContain("no longer has access");
  });

  it("forgets this browser and returns to Landing", async () => {
    stubFetch(() => json({ disks: DISKS }));
    const user = userEvent.setup();
    render(<Router />);
    await user.click(await screen.findByRole("button", { name: "Forget this browser" }));
    await waitFor(() => expect(window.location.pathname).toBe("/"));
    expect(useStore.getState().managementToken).toBeNull();
    expect(useStore.getState().disks).toEqual([]);
  });
});
