// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import axe from "axe-core";
import Sleeve from "./Sleeve";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function stubMotion(reduce: boolean) {
  vi.stubGlobal("matchMedia", (q: string) => ({
    matches: reduce && q.includes("reduce"),
    media: q,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
}

const disk = { color: "#d8452a", title: "SUMMER_24", subtitle: "for Maya", labelStyle: "typed" as const, edition: "kiro" as const };

describe("Sleeve", () => {
  it("renders the empty variant with no disk", () => {
    const { container } = render(<Sleeve />);
    expect(container.textContent).toContain("Nothing in here");
    expect(container.querySelector("svg")).toBeNull();
  });

  it("is fully aria-hidden and has no interactive content", () => {
    const { container } = render(<Sleeve disk={disk} />);
    expect(container.firstElementChild?.getAttribute("aria-hidden")).toBe("true");
    expect(container.querySelector("button, a, input, [tabindex]")).toBeNull();
  });

  it("passes the label through to the Floppy and rises when motion is allowed", () => {
    stubMotion(false);
    const { container } = render(<Sleeve disk={disk} />);
    expect(container.querySelector("svg")?.textContent).toContain("SUMMER_24");
    expect(container.querySelector(".rise")).not.toBeNull();
    expect(container.textContent).toContain("Handle with care");
    // Phase 6 contrast fix: ink/70 on kraft was 4.36:1; ink/80 passes 4.5:1.
    expect(container.querySelector("p.text-ink\\/80")?.textContent).toContain("Handle with care");
  });

  it("shows the disk already risen under reduced motion", () => {
    stubMotion(true);
    const { container } = render(<Sleeve disk={disk} />);
    expect(container.querySelector("svg")).not.toBeNull();
    expect(container.querySelector(".rise")).toBeNull();
  });

  it("has no axe violations in either variant", async () => {
    const opts = { rules: { "color-contrast": { enabled: false } } };
    for (const props of [{}, { disk }]) {
      const { container, unmount } = render(<main><Sleeve {...props} /></main>);
      const results = await axe.run(container, opts);
      expect(results.violations).toEqual([]);
      unmount();
    }
  });
});
