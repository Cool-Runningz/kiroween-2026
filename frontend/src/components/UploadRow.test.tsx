// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import type { UploadRowState } from "../lib/uploadMachine";
import UploadRow from "./UploadRow";

const axeOptions = { rules: { "color-contrast": { enabled: false } } };
const base: UploadRowState = {
  fileId: "f1",
  diskId: "d1",
  fileName: "SPARKLERS.JPG",
  sizeBytes: 10,
  status: "uploading",
  progress: 0.62,
  attempts: 0,
  errorCode: null,
  retryAfterMs: null,
};

function setup(row: UploadRowState, needsFile = false) {
  const handlers = { onCancel: vi.fn(), onRetry: vi.fn(), onRemove: vi.fn() };
  const view = render(
    <ul>
      <UploadRow row={row} needsFile={needsFile} {...handlers} />
    </ul>,
  );
  return { ...handlers, view };
}

afterEach(cleanup);

describe("UploadRow", () => {
  it("shows a named progressbar, percent and Cancel by keyboard", async () => {
    const { onCancel, view } = setup(base);
    const bar = screen.getByRole("progressbar", { name: "Uploading SPARKLERS.JPG" });
    expect(bar.getAttribute("aria-valuenow")).toBe("62");
    expect(screen.getByText("62%")).toBeTruthy();
    await userEvent.tab();
    expect(screen.getByRole("button", { name: "Cancel upload: SPARKLERS.JPG" })).toBe(document.activeElement);
    await userEvent.keyboard("{Enter}");
    expect(onCancel).toHaveBeenCalledWith("f1");
    expect((await axe.run(view.container, axeOptions)).violations).toEqual([]);
  });

  it("shows Finishing… while confirming", () => {
    setup({ ...base, status: "confirming", progress: 1, attempts: 1 });
    expect(screen.getByText("Finishing…")).toBeTruthy();
    expect(screen.getByRole("progressbar").getAttribute("aria-valuetext")).toBe("Finishing");
  });

  it("shows a failure in an alert with Try again and Remove", async () => {
    const { onRetry, onRemove, view } = setup({ ...base, status: "failed", errorCode: "NETWORK_ERROR" });
    expect(screen.getByRole("alert").textContent).toContain("Can't reach Floppygram");
    await userEvent.click(screen.getByRole("button", { name: "Try again: SPARKLERS.JPG" }));
    expect(onRetry).toHaveBeenCalledWith("f1");
    await userEvent.click(screen.getByRole("button", { name: "Remove: SPARKLERS.JPG" }));
    expect(onRemove).toHaveBeenCalledWith("f1");
    expect((await axe.run(view.container, axeOptions)).violations).toEqual([]);
  });

  it("asks for the file again when the bytes are gone", async () => {
    const { onRetry } = setup({ ...base, status: "failed", errorCode: "UPLOAD_NOT_FOUND" }, true);
    const file = new File(["x"], "SPARKLERS.JPG", { type: "image/jpeg" });
    await userEvent.upload(screen.getByTestId("retry-file-f1"), file, { applyAccept: false });
    expect(onRetry).toHaveBeenCalledWith("f1", file);
  });
});
