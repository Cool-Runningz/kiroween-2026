// @vitest-environment jsdom

import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import axe from "axe-core";
import Capacity from "./Capacity";

afterEach(cleanup);

// jsdom cannot judge color contrast; the contrast pass covers it.
const axeOptions = { rules: { "color-contrast": { enabled: false } } };

const fills = (container: HTMLElement, cls: string) => container.querySelectorAll(`[role="progressbar"] .${cls}`).length;

describe("Capacity", () => {
  it("exposes progressbar semantics with valuetext from lib/capacity", () => {
    render(<Capacity usedMb={9.2} />);
    const bar = screen.getByRole("progressbar", { name: "Disk space used" });
    expect(bar.getAttribute("aria-valuemin")).toBe("0");
    expect(bar.getAttribute("aria-valuemax")).toBe("100");
    expect(bar.getAttribute("aria-valuenow")).toBe("37");
    expect(bar.getAttribute("aria-valuetext")).toBe("9.2 of 25 megabytes used");
    expect(bar.children).toHaveLength(25);
    expect(screen.getByText("9.2 / 25 MB")).toBeTruthy();
  });

  it("uses ink below 70%, mustard from 70%, tomato from 90%", () => {
    const a = render(<Capacity usedMb={17.25} />);
    expect(fills(a.container, "bg-ink")).toBe(Math.round(0.69 * 25));
    a.unmount();
    const b = render(<Capacity usedMb={17.5} />);
    expect(fills(b.container, "bg-mustard")).toBeGreaterThan(0);
    expect(fills(b.container, "bg-tomato")).toBe(0);
    b.unmount();
    const c = render(<Capacity usedMb={22.5} />);
    expect(fills(c.container, "bg-tomato")).toBeGreaterThan(0);
    expect(fills(c.container, "bg-mustard")).toBe(0);
  });

  it("switches the unfilled and default fill colors for the dark tone", () => {
    const { container } = render(<Capacity usedMb={5} tone="dark" />);
    expect(fills(container, "bg-paper")).toBe(5);
    expect(fills(container, "bg-ink")).toBe(0);
  });

  it("shows Almost full and Full as text, never by color alone", () => {
    const { rerender } = render(<Capacity usedMb={10} />);
    expect(screen.queryByText("Almost full")).toBeNull();
    rerender(<Capacity usedMb={22.5} />);
    expect(screen.getByText("Almost full")).toBeTruthy();
    expect(screen.getByRole("progressbar").getAttribute("aria-valuetext")).toBe("22.5 of 25 megabytes used, almost full");
    rerender(<Capacity usedMb={25} />);
    expect(screen.getByText("Full")).toBeTruthy();
  });

  it("keeps one persistent status region and changes only its text, in font-mono", () => {
    const { rerender } = render(<Capacity usedMb={10} />);
    const region = screen.getByRole("status");
    expect(region.textContent).toBe("");
    rerender(<Capacity usedMb={22.6} />);
    expect(screen.getByRole("status")).toBe(region);
    expect(region.textContent).toBe("only about 2.4 MB left.");
    rerender(<Capacity usedMb={25} />);
    expect(screen.getByRole("status")).toBe(region);
    expect(region.textContent).toBe("the disk is full. Remove something to add more.");
    expect(region.className).toContain("font-mono");
    expect(region.className).not.toContain("font-hand");
    rerender(<Capacity usedMb={5} />);
    expect(region.textContent).toBe("");
  });

  it("clamps out-of-range values", () => {
    render(<Capacity usedMb={80} />);
    expect(screen.getByRole("progressbar").getAttribute("aria-valuenow")).toBe("100");
    expect(screen.getByText("25.0 / 25 MB")).toBeTruthy();
  });

  it("shows tiny sizes in bytes and KB instead of 0.0", () => {
    const { rerender } = render(<Capacity usedMb={70 / 1048576} />);
    expect(screen.getByText("70 B / 25 MB")).toBeTruthy();
    expect(screen.getByRole("progressbar").getAttribute("aria-valuetext")).toBe("70 bytes of 25 megabytes used");
    rerender(<Capacity usedMb={(12 * 1024) / 1048576} />);
    expect(screen.getByText("12 KB / 25 MB")).toBeTruthy();
  });
  it("has no axe violations in each state and tone", async () => {
    for (const tone of ["light", "dark"] as const) {
      for (const used of [0, 70 / 1048576, 18, 22.6, 25]) {
        const { container, unmount } = render(<Capacity usedMb={used} tone={tone} />);
        const results = await axe.run(container, axeOptions);
        expect(results.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
        unmount();
      }
    }
  });
});
