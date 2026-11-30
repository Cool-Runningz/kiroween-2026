// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import AddControls from "./AddControls";
import { resetUploadController, startUploads } from "../lib/uploadController";
import { useStore } from "../store";

const axeOptions = { rules: { "color-contrast": { enabled: false } } };
const props = { variant: "stack" as const, photosDisabled: false, othersDisabled: false, itemLimitMessage: "", uploadNote: "", onChooseFiles: vi.fn(), onAddLetter: vi.fn(), onAddLink: vi.fn() };
const photo = (name: string) => new File(["x"], name, { type: "image/jpeg" });

function respond(status: number, body: unknown, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...headers } });
}

beforeEach(() => {
  resetUploadController();
  useStore.setState({
    managementToken: "tok",
    uploads: {},
    staleDisk: {},
    disks: [{ diskId: "d1", totalWorkingSize: 49 * 1024 * 1024 } as never],
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("AddNotices", () => {
  it("shows a DISK_FULL notice beside the add controls with the file and the room left, then dismisses it", async () => {
    const fetchFn = vi.fn(async () => respond(409, { code: "DISK_FULL", error: "backend words 409 secret" }));
    vi.stubGlobal("fetch", fetchFn);
    const { container } = render(<AddControls {...props} />);
    act(() => startUploads("d1", [photo("big.jpg")]));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toMatch(/big\.jpg would not fit/);
    expect(alert.textContent).toMatch(/about 1 MB of room left/);
    expect(alert.textContent).not.toMatch(/backend words|409/);
    expect(screen.getAllByRole("alert")).toHaveLength(1);
    expect((await axe.run(container, axeOptions)).violations.map((v) => v.id)).toEqual([]);
    await userEvent.setup().click(screen.getByRole("button", { name: /Dismiss/ }));
    expect(screen.queryByRole("alert")).toBeNull();
    // The rest stays usable.
    expect((screen.getByRole("button", { name: "Add letter" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("names the file and the limit for a client-rejected file and calls no endpoint", async () => {
    const fetchFn = vi.fn();
    vi.stubGlobal("fetch", fetchFn);
    render(<AddControls {...props} />);
    const big = new File(["x"], "huge.jpg", { type: "image/jpeg" });
    Object.defineProperty(big, "size", { value: 11 * 1024 * 1024 });
    act(() => startUploads("d1", [big]));
    expect((await screen.findByRole("alert")).textContent).toMatch(/huge\.jpg is too big.*10 MB/);
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("shows OPERATION_IN_PROGRESS as a polite status, not an alert", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => respond(409, { code: "OPERATION_IN_PROGRESS", error: "x" }, { "Retry-After": "1" })));
    render(<AddControls {...props} />);
    act(() => startUploads("d1", [photo("a.jpg")]));
    await waitFor(() => expect(screen.getAllByRole("status").some((s) => /finishing/.test(s.textContent ?? ""))).toBe(true));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("offers a way back to My Disks when the disk is gone (404)", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => respond(404, { code: "NOT_FOUND", error: "x" })));
    render(<AddControls {...props} />);
    act(() => startUploads("d1", [photo("a.jpg")]));
    await screen.findByRole("alert");
    expect(screen.getByRole("link", { name: "Back to My Disks" })).toBeTruthy();
  });

  it("shows the generic retryable message for a network failure, with no status codes", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("Failed to fetch https://secret.example"); }));
    render(<AddControls {...props} />);
    act(() => startUploads("d1", [photo("a.jpg")]));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toMatch(/Can't reach Floppygram/);
    expect(alert.textContent).not.toMatch(/secret|Failed to fetch/);
  });
});
