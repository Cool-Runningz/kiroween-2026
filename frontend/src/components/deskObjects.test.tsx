// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { DeskPolaroid } from "./Polaroid";
import Letter from "./Letter";
import Tag from "./Tag";

const axeOptions = { rules: { "color-contrast": { enabled: false } } };
afterEach(cleanup);

function renderAll(url = "https://open.spotify.com/playlist/x?si=secret") {
  const h = { open: vi.fn(), edit: vi.fn(), remove: vi.fn() };
  const view = render(
    <ul>
      <DeskPolaroid fileName="dock.jpg" previewUrl="blob:preview" rotate={20} onOpen={h.open} onRemove={h.remove} />
      <Letter fileName="note1.txt" text={"Read me first\nMaya, hello."} rotate={-3} onOpen={h.open} onEdit={h.edit} onRemove={h.remove} />
      <Tag label="Our playlist" url={url} rotate={-9} onEdit={h.edit} onRemove={h.remove} />
    </ul>,
  );
  return { ...view, h };
}

describe("desk objects", () => {
  it("exposes separate Open, Edit and Remove controls with the shared names", () => {
    renderAll();
    expect(screen.getByRole("button", { name: "Open photo: dock.jpg" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Remove photo: dock.jpg" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Edit photo/ })).toBeNull();
    expect(screen.getByRole("button", { name: "Open letter: Read me first" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Edit letter: Read me first" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Remove letter: Read me first" })).toBeTruthy();
    const link = screen.getByRole("link", { name: "Open link: Our playlist, open.spotify.com, in a new tab" });
    expect(link.getAttribute("target")).toBe("_blank");
    expect(link.getAttribute("rel")).toBe("noopener noreferrer");
    expect(screen.getByRole("button", { name: "Edit link: Our playlist" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Remove link: Our playlist" })).toBeTruthy();
  });

  it("never nests an interactive element inside another", () => {
    const { container } = renderAll();
    for (const el of container.querySelectorAll("button, a")) {
      expect(el.querySelector("button, a, input, select, textarea")).toBeNull();
    }
  });

  it("calls the right handler for each control", async () => {
    const { h } = renderAll();
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Open letter: Read me first" }));
    await user.click(screen.getByRole("button", { name: "Edit letter: Read me first" }));
    await user.click(screen.getByRole("button", { name: "Remove photo: dock.jpg" }));
    expect([h.open.mock.calls.length, h.edit.mock.calls.length, h.remove.mock.calls.length]).toEqual([1, 1, 1]);
  });

  it("keeps Actions reachable by keyboard", async () => {
    renderAll();
    const user = userEvent.setup();
    await user.tab();
    expect(document.activeElement?.getAttribute("aria-label")).toBe("Remove photo: dock.jpg");
  });

  it("clamps rotation to -6..6", () => {
    const { container } = renderAll();
    const rotations = [...container.querySelectorAll<HTMLElement>("li > div:not(.absolute)")].map((d) => d.style.transform);
    expect(rotations).toEqual(["rotate(6deg)", "rotate(-3deg)", "rotate(-6deg)"]);
  });

  it("renders no anchor for a non-navigable URL", () => {
    const { container } = renderAll("javascript:alert(1)");
    expect(screen.queryByRole("link")).toBeNull();
    expect(container.querySelector("a")).toBeNull();
    expect(screen.getByRole("button", { name: "Remove link: Our playlist" })).toBeTruthy();
  });

  it("shows a placeholder, not an image, when the preview URL is missing", () => {
    const { container } = render(
      <ul><DeskPolaroid fileName="a.png" previewUrl={null} onOpen={() => {}} onRemove={() => {}} /></ul>,
    );
    expect(container.querySelector("img")).toBeNull();
    expect(screen.getByTestId("polaroid-placeholder")).toBeTruthy();
  });

  it("has no axe violations", async () => {
    const { container } = renderAll();
    const results = await axe.run(container, axeOptions);
    expect(results.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
  });
});
