// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { useState } from "react";
import NewLinkDialog from "./NewLinkDialog";

afterEach(cleanup);

function Host({ onConfirm = () => {} }: { onConfirm?: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Make a new link
      </button>
      {open ? (
        <NewLinkDialog
          diskName="Summer"
          onKeep={() => setOpen(false)}
          onConfirm={() => {
            onConfirm();
            setOpen(false);
          }}
        />
      ) : null}
    </>
  );
}

describe("NewLinkDialog", () => {
  it("is a labelled alertdialog with the old-link warning and default focus on Keep this link", () => {
    render(<NewLinkDialog diskName="Summer" onKeep={() => {}} onConfirm={() => {}} />);
    const dialog = screen.getByRole("alertdialog", { name: "Make a new link for Summer?" });
    expect(dialog.textContent).toContain(
      "The old link stops working right away. Anyone you sent it to will need the new one.",
    );
    expect(screen.getByRole("button", { name: "Keep this link" })).toBe(document.activeElement);
    expect(dialog.closest(".on-paper") ?? dialog.classList.contains("on-paper")).toBeTruthy();
  });

  it("calls onConfirm from Make new link", async () => {
    const onConfirm = vi.fn();
    const user = userEvent.setup();
    render(<NewLinkDialog diskName="Summer" onKeep={() => {}} onConfirm={onConfirm} />);
    await user.click(screen.getByRole("button", { name: "Make new link" }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it("closes on Esc and returns focus to the opener", async () => {
    const user = userEvent.setup();
    render(<Host />);
    const opener = screen.getByRole("button", { name: "Make a new link" });
    await user.click(opener);
    expect(screen.getByRole("button", { name: "Keep this link" })).toBe(document.activeElement);
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(opener).toBe(document.activeElement);
  });

  it("does not close on Esc while busy", async () => {
    const onKeep = vi.fn();
    const user = userEvent.setup();
    render(<NewLinkDialog diskName="Summer" onKeep={onKeep} onConfirm={() => {}} busy />);
    await user.keyboard("{Escape}");
    expect(onKeep).not.toHaveBeenCalled();
  });

  it("wraps Tab between the two buttons", async () => {
    const user = userEvent.setup();
    render(<NewLinkDialog diskName="Summer" onKeep={() => {}} onConfirm={() => {}} />);
    await user.tab();
    expect(screen.getByRole("button", { name: "Make new link" })).toBe(document.activeElement);
    await user.tab();
    expect(screen.getByRole("button", { name: "Keep this link" })).toBe(document.activeElement);
  });

  it("has no axe violations", async () => {
    render(<NewLinkDialog diskName="Summer" onKeep={() => {}} onConfirm={() => {}} />);
    const dialog = screen.getByRole("alertdialog");
    const results = await axe.run(dialog, { rules: { "color-contrast": { enabled: false } } });
    expect(results.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
  });
});
