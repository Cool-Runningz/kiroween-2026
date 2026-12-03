// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import axe from "axe-core";
import Crt from "./Crt";
afterEach(cleanup);

describe("Crt", () => {
  it("exposes the screen text in a named group and hides drive decoration", () => {
    const { container } = render(
      <Crt diskName="SUMMER_24">
        <p>DISK READY.</p>
      </Crt>,
    );
    expect(screen.getByRole("group", { name: "Disk reader screen" }).textContent).toContain("DISK READY.");
    const hidden = container.querySelectorAll('[aria-hidden="true"]');
    expect(hidden.length).toBe(4); // slot, drive letter, LED, stand
    expect(Array.from(hidden).some((el) => el.textContent?.includes("A:"))).toBe(true);
  });
  it("keeps a drive control (the eject button) in the accessibility tree", () => {
    render(
      <Crt diskName="X" driveControl={<button type="button">Eject disk</button>}>
        ok
      </Crt>,
    );
    expect(screen.getByRole("button", { name: "Eject disk" })).toBeTruthy();
  });

  it("keeps a persistent status region that carries the text equivalent", () => {
    const { rerender } = render(<Crt diskName="X">…</Crt>);
    const region = screen.getByRole("status");
    expect(region.textContent).toBe("");
    rerender(<Crt diskName="X" status="Disk ready">…</Crt>);
    expect(screen.getByRole("status")).toBe(region);
    expect(region.textContent).toBe("Disk ready");
  });

  it("uses phosphor for ready and amber glow for warn", () => {
    const { rerender } = render(<Crt diskName="X">ok</Crt>);
    const screenEl = () => screen.getByRole("group");
    expect(screenEl().className).toContain("text-phos");
    expect(screenEl().className).not.toContain("glow-amber");
    rerender(<Crt diskName="X" tone="warn">NO DISK FOUND</Crt>);
    expect(screenEl().className).toContain("glow-amber");
    expect(screenEl().className).not.toContain("text-phos");
  });

  it("has no text below 12px or dimmer than ink/70", () => {
    const { container } = render(<Crt diskName="X">ok</Crt>);
    const html = container.innerHTML;
    expect(html).not.toMatch(/text-\[(9|10|11)px\]/);
    expect(html).not.toMatch(/text-ink\/([0-6]\d)\b/);
    expect(html).toContain("text-xs");
  });

  it("passes axe", async () => {
    const { container } = render(
      <main>
        <Crt diskName="SUMMER_24" status="Disk ready">
          <p>A:\SUMMER_24</p>
          <p>DISK READY.</p>
        </Crt>
      </main>,
    );
    const result = await axe.run(container, { rules: { "color-contrast": { enabled: false }, region: { enabled: false } } });
    expect(result.violations).toEqual([]);
  });
});
