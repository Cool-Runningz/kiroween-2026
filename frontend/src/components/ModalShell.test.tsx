// @vitest-environment jsdom

import { useRef, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import ModalShell from "./ModalShell";

beforeEach(() => {
  vi.stubGlobal("matchMedia", (q: string) => ({
    matches: q.includes("reduce"),
    media: q,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

// jsdom cannot judge color contrast; the contrast pass covers it.
const axeOptions = { rules: { "color-contrast": { enabled: false } } };

function Harness({
  role,
  withInitial,
  fallbackFocusId,
}: {
  role?: "dialog" | "alertdialog";
  withInitial?: boolean;
  fallbackFocusId?: string;
}) {
  const [open, setOpen] = useState(false);
  const keepRef = useRef<HTMLButtonElement>(null);
  return (
    <div>
      <button onClick={() => setOpen(true)}>Opener</button>
      <button onClick={() => setOpen(false)}>Hide opener</button>
      <p id="fallback" tabIndex={-1}>
        fallback
      </p>
      {open && (
        <ModalShell
          labelledBy="t"
          role={role}
          onClose={() => setOpen(false)}
          initialFocusRef={withInitial ? keepRef : undefined}
          fallbackFocusId={fallbackFocusId}
        >
          <h2 id="t">Title</h2>
          <button>First</button>
          <button ref={keepRef}>Keep it</button>
          <button>Last</button>
        </ModalShell>
      )}
    </div>
  );
}

describe("ModalShell", () => {
  it("exposes dialog semantics with an accessible name and moves focus to the first control", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(screen.getByText("Opener"));
    const dialog = screen.getByRole("dialog", { name: "Title" });
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    expect(document.activeElement).toBe(screen.getByText("First"));
  });

  it("uses alertdialog and an initial focus ref", async () => {
    const user = userEvent.setup();
    render(<Harness role="alertdialog" withInitial />);
    await user.click(screen.getByText("Opener"));
    expect(screen.getByRole("alertdialog", { name: "Title" })).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByText("Keep it"));
  });

  it("traps Tab and Shift+Tab inside the dialog", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(screen.getByText("Opener"));
    await user.tab({ shift: true });
    expect(document.activeElement).toBe(screen.getByText("Last"));
    await user.tab();
    expect(document.activeElement).toBe(screen.getByText("First"));
    await user.tab();
    await user.tab();
    await user.tab();
    expect(document.activeElement).toBe(screen.getByText("First"));
  });

  it("makes the rest of the page inert and locks scroll, then restores both", async () => {
    const user = userEvent.setup();
    const { container } = render(<Harness />);
    await user.click(screen.getByText("Opener"));
    expect(container.hasAttribute("inert")).toBe(true);
    expect(document.body.style.overflow).toBe("hidden");
    await user.keyboard("{Escape}");
    expect(container.hasAttribute("inert")).toBe(false);
    expect(document.body.style.overflow).toBe("");
  });

  it("closes on Esc and returns focus to the opener", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    const opener = screen.getByText("Opener");
    await user.click(opener);
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(opener);
  });

  it("falls back to the given id when the opener is gone", async () => {
    const user = userEvent.setup();
    function Gone() {
      const [open, setOpen] = useState(false);
      const [showOpener, setShowOpener] = useState(true);
      return (
        <div>
          {showOpener && <button onClick={() => setOpen(true)}>Opener</button>}
          <p id="fallback" tabIndex={-1}>
            fallback
          </p>
          {open && (
            <ModalShell label="Item" fallbackFocusId="fallback" onClose={() => setOpen(false)}>
              <button
                onClick={() => {
                  setShowOpener(false);
                  setOpen(false);
                }}
              >
                Remove
              </button>
            </ModalShell>
          )}
        </div>
      );
    }
    render(<Gone />);
    await user.click(screen.getByText("Opener"));
    await user.click(screen.getByText("Remove"));
    expect(document.activeElement).toBe(document.getElementById("fallback"));
  });

  it("closes on backdrop click for dialogs but not alertdialogs", async () => {
    const user = userEvent.setup();
    const a = render(<Harness />);
    await user.click(screen.getByText("Opener"));
    await user.pointer({ keys: "[MouseLeft]", target: screen.getByRole("dialog").parentElement! });
    expect(screen.queryByRole("dialog")).toBeNull();
    a.unmount();

    render(<Harness role="alertdialog" />);
    await user.click(screen.getByText("Opener"));
    await user.pointer({ keys: "[MouseLeft]", target: screen.getByRole("alertdialog").parentElement! });
    expect(screen.getByRole("alertdialog")).toBeTruthy();
  });

  it("clamps rotation to 1 degree for text modals", () => {
    render(
      <ModalShell label="Letter" rotate={5} onClose={() => {}}>
        <button>ok</button>
      </ModalShell>,
    );
    expect(screen.getByRole("dialog").style.transform).toBe("rotate(1deg)");
  });

  it("has no axe violations (contrast excluded)", async () => {
    const user = userEvent.setup();
    render(<Harness role="alertdialog" withInitial />);
    await user.click(screen.getByText("Opener"));
    const results = await axe.run(document.body, axeOptions);
    expect(results.violations.map((v) => v.id)).toEqual([]);
  });
});
