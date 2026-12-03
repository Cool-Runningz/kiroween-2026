// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import DeskBar, { type DeskBarProps } from "./DeskBar";

// jsdom cannot judge color contrast; task 20 covers it.
const axeOptions = { rules: { "color-contrast": { enabled: false } } };

afterEach(cleanup);

function setup(over: Partial<DeskBarProps> = {}) {
  const props: DeskBarProps = {
    diskName: "SUMMER_24",
    saveState: "unsaved",
    muted: false,
    onToggleMute: vi.fn(),
    onSave: vi.fn(),
    ...over,
  };
  const utils = render(<DeskBar {...props} />);
  return { ...utils, props };
}

describe("DeskBar", () => {
  it("shows the product name and no clock, Share or Keep this", () => {
    setup();
    expect(screen.getByText("Floppygram")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /share|keep this/i })).toBeNull();
    expect(screen.queryByText(/\d{1,2}:\d{2}/)).toBeNull();
  });

  it("truncates the disk name visually but keeps the full name in the DOM", () => {
    const long = "A_VERY_LONG_DISK_NAME_FOR_MAYA_AND_FRIENDS";
    setup({ diskName: long });
    const el = screen.getByText(long);
    expect(el.className).toContain("truncate");
    expect(el.getAttribute("title")).toBe(long);
  });

  it("mute is a toggle button with a constant name and aria-pressed", async () => {
    const user = userEvent.setup();
    const { props, rerender } = setup({ muted: false });
    const btn = screen.getByRole("button", { name: "Mute sounds" });
    expect(btn.getAttribute("aria-pressed")).toBe("false");
    expect(btn.textContent).toContain("Mute sounds");
    await user.click(btn);
    expect(props.onToggleMute).toHaveBeenCalledTimes(1);
    rerender(<DeskBar {...props} muted />);
    const pressed = screen.getByRole("button", { name: "Mute sounds" });
    expect(pressed.getAttribute("aria-pressed")).toBe("true");
    expect(pressed.textContent).toContain("✓");
  });

  it("keeps one persistent status region that reports each save state", () => {
    const { rerender, props } = setup({ saveState: "clean" });
    const region = screen.getByRole("status");
    expect(region.textContent).toBe("Published");
    rerender(<DeskBar {...props} saveState="clean" savedAt="2026-01-02T12:00:00Z" />);
    expect(region.textContent).toMatch(/^Published .*2026/);
    rerender(<DeskBar {...props} saveState="unknown" />);
    expect(region.textContent).toBe("Not published yet");
    for (const [state, text] of [
      ["unsaved", "Unpublished changes"],
      ["saving", "Publishing…"],
      ["saved", "Published"],
    ] as const) {
      rerender(<DeskBar {...props} saveState={state} />);
      expect(screen.getByRole("status")).toBe(region);
      expect(region.textContent).toContain(text);
    }
  });

  it("links back to My Disks with a real href", () => {
    setup();
    expect(screen.getByRole("link", { name: /My floppies/ }).getAttribute("href")).toBe("/disks");
  });

  it("the Floppygram wordmark links home", () => {
    setup();
    expect(screen.getByRole("link", { name: "Floppygram" }).getAttribute("href")).toBe("/");
  });
  it("disables Save with a stated reason while uploads are pending", () => {
    setup({ uploadsPending: true });
    const save = screen.getByRole("button", { name: "Publish" }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    const note = document.getElementById(save.getAttribute("aria-describedby") ?? "");
    expect(note?.textContent).toBe("Publishing is paused until uploads finish.");
  });

  it("allows Save only when there are unpublished changes, and disables it while saving", async () => {
    const user = userEvent.setup();
    const { props, rerender } = setup({ saveState: "clean" });
    const cleanSave = screen.getByRole("button", { name: "Publish" }) as HTMLButtonElement;
    expect(cleanSave.disabled).toBe(true);
    rerender(<DeskBar {...props} saveState="unsaved" />);
    const save = screen.getByRole("button", { name: "Publish" }) as HTMLButtonElement;
    expect(save.disabled).toBe(false);
    expect(save.hasAttribute("aria-describedby")).toBe(false);
    await user.click(save);
    expect(props.onSave).toHaveBeenCalledTimes(1);
    rerender(<DeskBar {...props} saveState="saving" />);
    expect((screen.getByRole("button", { name: "Publish" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("tabs through wordmark, My floppies, Add slot, mute, then Save in order", async () => {
    const user = userEvent.setup();
    render(
      <DeskBar
        diskName="D"
        saveState="unsaved"
        muted={false}
        onToggleMute={() => {}}
        onSave={() => {}}
        addSlot={<button type="button">Add letter</button>}
      />,
    );
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole("link", { name: "Floppygram" }));
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole("link", { name: /My floppies/ }));
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Add letter" }));
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Mute sounds" }));
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Publish" }));
  });

  it("has no axe violations in the unsaved, uploading and muted states", async () => {
    for (const over of [{}, { uploadsPending: true, muted: true }, { saveState: "saved" as const }]) {
      const { container, unmount } = setup(over);
      const results = await axe.run(container, axeOptions);
      expect(results.violations.map((v) => v.id)).toEqual([]);
      unmount();
    }
  });
});
