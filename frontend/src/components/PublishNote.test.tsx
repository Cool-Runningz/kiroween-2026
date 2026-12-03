// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import axe from "axe-core";
import PublishNote from "./PublishNote";

afterEach(cleanup);

describe("PublishNote", () => {
  it("tells a never-published disk that it is a scratch pad", () => {
    render(<PublishNote state="scratch" />);
    expect(screen.getByText("Scratch pad")).toBeTruthy();
    expect(screen.getByText("Nobody can open this floppy until you publish it.")).toBeTruthy();
  });

  it("says recipients still see the last published version while there are changes", () => {
    render(<PublishNote state="unpublished" />);
    expect(screen.getByText("Unpublished changes")).toBeTruthy();
    expect(screen.getByText("Recipients still see the last published version until you publish.")).toBeTruthy();
  });

  it("says recipients see this version once published", () => {
    render(<PublishNote state="published" />);
    expect(screen.getByText("Published")).toBeTruthy();
    expect(screen.getByText("Recipients see this version.")).toBeTruthy();
  });

  it("is real, readable text (a named region, never aria-hidden) and has no axe violations", async () => {
    const { container } = render(
      <main>
        <PublishNote state="scratch" />
      </main>,
    );
    expect(screen.getByRole("region", { name: "Publishing" })).toBeTruthy();
    expect(container.querySelector('[aria-hidden="true"]')).toBeNull();
    const results = await axe.run(container, { rules: { "color-contrast": { enabled: false } } });
    expect(results.violations.map((v) => v.id)).toEqual([]);
  });
});
