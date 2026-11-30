// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import axe from "axe-core";
import AddControls from "./AddControls";
import { addDisabledReasons } from "../lib/capacity";

afterEach(cleanup);
const axeOptions = { rules: { "color-contrast": { enabled: false } } };

const base = {
  itemLimitMessage: "",
  uploadNote: "",
  onChooseFiles: vi.fn(),
  onAddLetter: vi.fn(),
  onAddLink: vi.fn(),
};

describe("addDisabledReasons", () => {
  it("full disables photos only, with a reason", () => {
    const r = addDisabledReasons({ full: true, itemLimitReached: false, stale: false });
    expect(r.photos).toContain("full");
    expect(r.others).toBe("");
  });
  it("item limit gives both the same reason", () => {
    const r = addDisabledReasons({ full: false, itemLimitReached: true, stale: false });
    expect(r.photos).toContain("100 items");
    expect(r.others).toBe(r.photos);
  });
  it("is empty when nothing is wrong", () => {
    expect(addDisabledReasons({ full: false, itemLimitReached: false, stale: false })).toEqual({ photos: "", others: "" });
  });
});

describe("AddControls disabled reasons", () => {
  for (const variant of ["stack", "tiles"] as const) {
    it(`${variant}: disabled photos button is described by its reason; letters stay enabled`, async () => {
      const { container } = render(
        <AddControls {...base} variant={variant} photosDisabled othersDisabled={false} photosReason="The disk is full. Remove something to add photos." />,
      );
      const photos = screen.getByRole("button", { name: "Add photos" }) as HTMLButtonElement;
      expect(photos.disabled).toBe(true);
      const id = photos.getAttribute("aria-describedby")!;
      expect(document.getElementById(id)!.textContent).toContain("disk is full");
      const letter = screen.getByRole("button", { name: "Add letter" }) as HTMLButtonElement;
      expect(letter.disabled).toBe(false);
      expect(letter.getAttribute("aria-describedby")).toBeNull();
      const results = await axe.run(container, axeOptions);
      expect(results.violations.map((v) => v.id)).toEqual([]);
    });

    it(`${variant}: no description when enabled`, () => {
      render(<AddControls {...base} variant={variant} photosDisabled={false} othersDisabled={false} photosReason="x" />);
      expect(screen.getByRole("button", { name: "Add photos" }).getAttribute("aria-describedby")).toBeNull();
    });
  }
});
