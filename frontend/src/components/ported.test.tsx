// @vitest-environment jsdom

import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import Btn from "./Btn";
import Field from "./Field";
import Floppy from "./Floppy";

afterEach(cleanup);

describe("Floppy", () => {
  it("truncates the label text but keeps the full name accessible", () => {
    render(<Floppy title="A very long disk name indeed" subtitle="for Maya" edition="kiro" />);
    const svg = screen.getByRole("img");
    expect(svg.getAttribute("aria-label")).toBe("Floppy disk: A very long disk name indeed, for Maya, Kiro Edition");
    expect(svg.textContent).toContain("A very long…");
    expect(svg.textContent).not.toContain("indeed");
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
