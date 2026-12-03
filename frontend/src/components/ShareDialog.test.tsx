// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { useState } from "react";
import type { PublicDisk } from "../api/disks";
import type { SharingState } from "../api/sharing";
import { useStore } from "../store";

vi.mock("../api/sharing", () => ({
  getSharing: vi.fn(),
  setSharing: vi.fn(),
  regenerateLink: vi.fn(),
  getPreview: vi.fn(),
}));
import * as api from "../api/sharing";
import { LINK_REREAD_DELAY_MS } from "../lib/useSharing";
import ShareDialog from "./ShareDialog";

const TOKEN = "B".repeat(43);
const LINK = `${window.location.origin}/d#s=${TOKEN}`;
const state = (over: Partial<SharingState> = {}): SharingState => ({
  sharingEnabled: true,
  hasLink: true,
  sharingToken: TOKEN,
  linkReady: true,
  needsNewLink: false,
  saved: true,
  ...over,
});
const getSharing = vi.mocked(api.getSharing);
const setSharing = vi.mocked(api.setSharing);
const regenerateLink = vi.mocked(api.regenerateLink);

function Host() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Share Summer
      </button>
      {open ? <ShareDialog diskId="d1" diskName="Summer" onClose={() => setOpen(false)} /> : null}
    </>
  );
}

async function openDialog(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole("button", { name: "Share Summer" }));
  await screen.findByRole("textbox", { name: "Share link" }).catch(() => undefined);
  await waitFor(() => expect(screen.queryByText("Loading…")).toBeNull());
}

async function axeViolations() {
  const dialog = screen.getByRole("dialog");
  const results = await axe.run(dialog, { rules: { "color-contrast": { enabled: false } } });
  return results.violations.map((v) => `${v.id}: ${v.help}`);
}

const consoleSpies = () =>
  (["log", "info", "warn", "error", "debug"] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => {}));

beforeEach(() => {
  vi.resetAllMocks();
  useStore.setState({
    managementToken: "mgmt",
    disks: [{ diskId: "d1", name: "Summer", sharingEnabled: true } as PublicDisk],
  });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("ShareDialog", () => {
  it("opens with focus on the heading and shows the link, copy button and plain sentences", async () => {
    getSharing.mockResolvedValue(state());
    const user = userEvent.setup();
    render(<Host />);
    await openDialog(user);
    const dialog = screen.getByRole("dialog", { name: "Share Summer" });
    expect(screen.getByRole("heading", { name: "Share Summer" })).toBe(document.activeElement);
    expect(dialog.closest(".on-paper") ?? dialog.classList.contains("on-paper")).toBeTruthy();
    expect((screen.getByRole("textbox", { name: "Share link" }) as HTMLInputElement).value).toBe(LINK);
    expect(screen.getByRole("button", { name: "Copy link" })).toHaveProperty("disabled", false);
    expect(dialog.textContent).toContain("They see the last version you published. Unpublished edits stay private until you publish.");
    expect(dialog.textContent).toContain("They don't need an account, and they can't change anything.");
    expect(dialog.textContent).toContain("A download that already started will finish.");
    expect(await axeViolations()).toEqual([]);
  });

  it("copies the link and announces it in a polite status; never prints the link", async () => {
    const spies = consoleSpies();
    getSharing.mockResolvedValue(state());
    const user = userEvent.setup();
    const write = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue(undefined);
    render(<Host />);
    await openDialog(user);
    await user.click(screen.getByRole("button", { name: "Copy link" }));
    expect(write).toHaveBeenCalledWith(LINK);
    const status = await screen.findByText("Link copied to your clipboard");
    expect(status.getAttribute("role")).toBe("status");
    for (const s of spies) for (const call of s.mock.calls) expect(JSON.stringify(call)).not.toContain(TOKEN);
  });

  it("announces a clipboard failure with role=alert, selects the field and keeps Copy link available", async () => {
    getSharing.mockResolvedValue(state());
    const user = userEvent.setup();
    vi.spyOn(navigator.clipboard, "writeText").mockRejectedValue(new Error("denied"));
    render(<Host />);
    await openDialog(user);
    await user.click(screen.getByRole("button", { name: "Copy link" }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Couldn't copy the link. Select it and copy it by hand.");
    const field = screen.getByRole("textbox", { name: "Share link" }) as HTMLInputElement;
    expect(document.activeElement).toBe(field);
    expect(field.selectionStart).toBe(0);
    expect(field.selectionEnd).toBe(field.value.length);
    expect(screen.getByRole("button", { name: "Copy link" })).toHaveProperty("disabled", false);
    expect(await axeViolations()).toEqual([]);
  });

  it("turns the link off with Working… while running, then announces and shows the off state", async () => {
    getSharing.mockResolvedValue(state());
    let finish!: (s: SharingState) => void;
    setSharing.mockReturnValue(new Promise((r) => (finish = r)));
    const user = userEvent.setup();
    render(<Host />);
    await openDialog(user);
    await user.click(screen.getByRole("switch", { name: "Share link" }));
    const working = screen.getByRole("switch", { name: "Share link" });
    expect(working).toHaveProperty("disabled", true);
    expect(screen.getByText("Working…")).toBeTruthy();
    await act(async () => finish(state({ sharingEnabled: false, sharingToken: undefined, linkReady: false })));
    expect(await screen.findByText("Sharing is off", { selector: '[role="status"]' })).toBeTruthy();
    expect((screen.getByRole("textbox", { name: "Share link" }) as HTMLInputElement).value).toBe("No link while sharing is off");
    expect(screen.getByRole("button", { name: "Copy link" })).toHaveProperty("disabled", true);
    expect(screen.getByText("Turn it back on to use the same link again.")).toBeTruthy();
    expect(screen.getByRole("switch", { name: "Share link" })).toHaveProperty("ariaChecked", "false");
    expect(useStore.getState().disks[0].sharingEnabled).toBe(false);
    expect(await axeViolations()).toEqual([]);
  });

  it("turns the link on and announces Sharing is on", async () => {
    getSharing.mockResolvedValue(state({ sharingEnabled: false, sharingToken: undefined, linkReady: false }));
    setSharing.mockResolvedValue(state());
    const user = userEvent.setup();
    render(<Host />);
    await openDialog(user);
    await user.click(screen.getByRole("switch", { name: "Share link" }));
    expect(await screen.findByText("Sharing is on", { selector: '[role="status"]' })).toBeTruthy();
    expect(screen.getByRole("switch", { name: "Share link" })).toHaveProperty("ariaChecked", "true");
  });

  it("shows a role=alert when the change fails and keeps the switch available", async () => {
    getSharing.mockResolvedValue(state());
    setSharing.mockRejectedValue(new TypeError("offline"));
    const user = userEvent.setup();
    render(<Host />);
    await openDialog(user);
    await user.click(screen.getByRole("switch", { name: "Share link" }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Can't reach Floppygram");
    expect(screen.getByRole("switch", { name: "Share link" })).toHaveProperty("disabled", false);
  });

  it("disables the switch for a never-saved disk and says why", async () => {
    getSharing.mockResolvedValue(state({ sharingEnabled: false, sharingToken: undefined, linkReady: false, saved: false, hasLink: false }));
    const user = userEvent.setup();
    render(<Host />);
    await openDialog(user);
    expect(screen.getByRole("switch", { name: "Share link" })).toHaveProperty("disabled", true);
    expect(screen.getByText("Publish the floppy first. Nobody can open it until it has been published once.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Make a new link" })).toBeNull();
    expect(await axeViolations()).toEqual([]);
  });

  it("shows Getting your link ready…, re-reads a bounded number of times, then offers Check again", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    getSharing.mockResolvedValue(state({ linkReady: false }));
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    render(<Host />);
    await user.click(screen.getByRole("button", { name: "Share Summer" }));
    const waiting = await screen.findByText("Getting your link ready…");
    expect(waiting.getAttribute("role")).toBe("status");
    expect(screen.getByRole("button", { name: "Copy link" })).toHaveProperty("disabled", true);
    expect(screen.queryByRole("button", { name: "Check again" })).toBeNull();
    for (let i = 0; i < 4; i++) await act(() => vi.advanceTimersByTimeAsync(LINK_REREAD_DELAY_MS));
    expect(getSharing).toHaveBeenCalledTimes(4); // 1 load + 3 re-reads
    expect(await screen.findByText("Your link may need a moment.")).toBeTruthy();
    expect(screen.queryByText("Getting your link ready…")).toBeNull();
    getSharing.mockResolvedValue(state({ linkReady: true }));
    await user.click(screen.getByRole("button", { name: "Check again" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Copy link" })).toHaveProperty("disabled", false));
    expect(await axeViolations()).toEqual([]);
  });

  it("needsNewLink while on: shows the notice, no link, Copy link disabled, switch available, no polling", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    getSharing.mockResolvedValue(state({ needsNewLink: true, sharingToken: undefined, linkReady: false }));
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    render(<Host />);
    await user.click(screen.getByRole("button", { name: "Share Summer" }));
    const notice = await screen.findAllByText("This link can't be shown any more. Make a new link to get one you can copy.");
    expect(notice.some((n) => n.getAttribute("role") === "status")).toBe(true);
    expect(screen.queryByRole("textbox", { name: "Share link" })).toBeNull();
    expect(screen.getByRole("button", { name: "Copy link" })).toHaveProperty("disabled", true);
    expect(screen.getByRole("switch", { name: "Share link" })).toHaveProperty("disabled", false);
    expect(screen.queryByText("Getting your link ready…")).toBeNull();
    await act(() => vi.advanceTimersByTimeAsync(LINK_REREAD_DELAY_MS * 4));
    expect(getSharing).toHaveBeenCalledTimes(1);
    expect(await axeViolations()).toEqual([]);
  });

  it("repairs needsNewLink while on after confirming, and announces that the old link stops working", async () => {
    getSharing.mockResolvedValue(state({ needsNewLink: true, sharingToken: undefined, linkReady: false }));
    regenerateLink.mockResolvedValue(state());
    const user = userEvent.setup();
    render(<Host />);
    await openDialog(user);
    await user.click(screen.getByRole("button", { name: "Make a new link" }));
    const confirm = screen.getByRole("alertdialog", { name: "Make a new link for Summer?" });
    expect(within(confirm).getByRole("button", { name: "Keep this link" })).toBe(document.activeElement);
    await user.click(within(confirm).getByRole("button", { name: "Make new link" }));
    expect(await screen.findByText("New link made. The old link no longer works.")).toBeTruthy();
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect((screen.getByRole("textbox", { name: "Share link" }) as HTMLInputElement).value).toBe(LINK);
    expect(screen.getByRole("button", { name: "Make a new link" })).toBe(document.activeElement);
  });

  it("repairs needsNewLink while off: stays off and says turning sharing on shows the new link", async () => {
    getSharing.mockResolvedValue(state({ sharingEnabled: false, needsNewLink: true, sharingToken: undefined, linkReady: false }));
    regenerateLink.mockResolvedValue(state({ sharingEnabled: false, sharingToken: undefined, linkReady: false }));
    const user = userEvent.setup();
    render(<Host />);
    await openDialog(user);
    expect(screen.getAllByText(/This link can't be shown any more/).length).toBeGreaterThan(0);
    await user.click(screen.getByRole("button", { name: "Make a new link" }));
    await user.click(screen.getByRole("button", { name: "Make new link" }));
    expect(await screen.findByText("New link made. Turn sharing on to show it.")).toBeTruthy();
    expect(screen.getByText("Turn sharing on to show your new link.")).toBeTruthy();
    expect(screen.getByRole("switch", { name: "Share link" })).toHaveProperty("ariaChecked", "false");
    expect(setSharing).not.toHaveBeenCalled();
  });

  it("keeps the link when the confirmation is cancelled with Esc, without closing the Share dialog", async () => {
    getSharing.mockResolvedValue(state());
    const user = userEvent.setup();
    render(<Host />);
    await openDialog(user);
    await user.click(screen.getByRole("button", { name: "Make a new link" }));
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(screen.getByRole("dialog", { name: "Share Summer" })).toBeTruthy();
    expect(regenerateLink).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Make a new link" })).toBe(document.activeElement);
  });

  it("closes on Esc and on the Close button and returns focus to the opener", async () => {
    getSharing.mockResolvedValue(state());
    const user = userEvent.setup();
    render(<Host />);
    const opener = screen.getByRole("button", { name: "Share Summer" });
    await openDialog(user);
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(opener).toBe(document.activeElement);
    await openDialog(user);
    await user.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(opener).toBe(document.activeElement);
  });

  it("keeps Tab inside the dialog in a sensible order", async () => {
    getSharing.mockResolvedValue(state());
    const user = userEvent.setup();
    render(<Host />);
    await openDialog(user);
    const order: Array<["textbox" | "button" | "switch", string]> = [
      ["button", "Close"],
      ["textbox", "Share link"],
      ["button", "Copy link"],
      ["switch", "Share link"],
      ["button", "Make a new link"],
    ];
    for (const [role, name] of order) {
      await user.tab();
      expect(document.activeElement).toBe(screen.getByRole(role, { name }));
    }
    await user.tab();
    expect(screen.getByRole("button", { name: "Close" })).toBe(document.activeElement);
    await user.tab({ shift: true });
    expect(screen.getByRole("button", { name: "Make a new link" })).toBe(document.activeElement);
  });

  it("shows a retry when the first read fails", async () => {
    getSharing.mockRejectedValueOnce(new TypeError("offline"));
    const user = userEvent.setup();
    render(<Host />);
    await user.click(screen.getByRole("button", { name: "Share Summer" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Can't reach Floppygram");
    getSharing.mockResolvedValue(state());
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("textbox", { name: "Share link" })).toBeTruthy();
  });
});
