// @vitest-environment jsdom

import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import Btn from "./Btn";
import Field from "./Field";
import Floppy from "./Floppy";

afterEach(cleanup);

describe("Floppy", () => {
  it("truncates the label text but keeps the full name accessible", () => {
    const long = "A very long disk name that goes on and on and on forever and ever";
    render(<Floppy title={long} subtitle="for Maya" edition="kiro" />);
    const svg = screen.getByRole("img");
    expect(svg.getAttribute("aria-label")).toBe(`Floppy disk: ${long}, for Maya, Kiro Edition`);
    expect(svg.textContent).toContain("…");
    expect(svg.textContent).not.toContain("forever");
  });

  it("wraps a long title onto two lines instead of cutting it", () => {
    const { container } = render(<Floppy title="Our Sedona Adventure" subtitle="It was fun!" />);
    const spans = container.querySelectorAll("text")[0]?.querySelectorAll("tspan") ?? [];
    expect(spans.length).toBe(2);
    expect(container.textContent).toContain("Our Sedona");
    expect(container.textContent).toContain("Adventure");
    expect(container.textContent).not.toContain("…");
  });

  it("keeps a short title on one line", () => {
    const { container } = render(<Floppy title="SUMMER_90" subtitle="for Maya" />);
    expect(container.querySelectorAll("text")[0]?.querySelectorAll("tspan").length).toBe(1);
  });

  it("fits the label by width: a wide mono font shows fewer characters than narrow Caveat", () => {
    const shown = (font: string) => {
      const { container, unmount } = render(<Floppy title={"abcdefghij".repeat(6)} font={font} />);
      const text = container.querySelectorAll("text")[0]?.textContent ?? "";
      unmount();
      return text;
    };
    const mono = shown("'IBM Plex Mono', monospace");
    const hand = shown("Caveat, cursive");
    expect(mono.endsWith("…")).toBe(true);
    expect(hand.endsWith("…")).toBe(true);
    expect(mono.length).toBeLessThan(hand.length);
  });

  it("leaves a short name untouched", () => {
    render(<Floppy title="SUMMER_90" subtitle="for Maya" />);
    expect(screen.getByRole("img").textContent).toContain("SUMMER_90");
    expect(screen.getByRole("img").textContent).not.toContain("…");
  });

  it("hides decorative copies from assistive tech", () => {
    render(<Floppy title="SUMMER_24" decorative />);
    expect(screen.queryByRole("img")).toBeNull();
  });
});

describe("Btn", () => {
  it("renders each variant as a button without rounded corners", () => {
    for (const variant of ["primary", "paper", "ghost", "danger"] as const) {
      const { unmount } = render(<Btn variant={variant}>Go {variant}</Btn>);
      const button = screen.getByRole("button", { name: `Go ${variant}` });
      expect(button.className).not.toMatch(/rounded/);
      unmount();
    }
  });
});

describe("Field", () => {
  it("links the label, hint and error to the control", () => {
    render(<Field label="Disk name" hint="Up to 40 characters" error="Name is required" defaultValue="" />);
    const input = screen.getByLabelText("Disk name");
    expect(input.getAttribute("aria-invalid")).toBe("true");
    const described = input.getAttribute("aria-describedby")?.split(" ") ?? [];
    expect(described).toHaveLength(2);
    expect(screen.getByRole("alert").id).toBe(described[1]);
  });

  it("supports textarea and select", () => {
    render(
      <>
        <Field as="textarea" label="Letter" />
        <Field as="select" label="Style">
          <option>Plain</option>
        </Field>
      </>,
    );
    expect(screen.getByLabelText("Letter").tagName).toBe("TEXTAREA");
    expect(screen.getByLabelText("Style").tagName).toBe("SELECT");
  });
});
