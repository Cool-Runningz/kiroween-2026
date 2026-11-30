// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import type { PublicDisk } from "../api/disks";
import type { ListFilesResponse } from "../api/files";

vi.mock("../api/disks", () => ({
  getDisk: vi.fn(),
  createDisk: vi.fn(),
  listDisks: vi.fn(),
  updateDisk: vi.fn(),
  saveDisk: vi.fn(),
  deleteDisk: vi.fn(),
}));

vi.mock("../api/files", async () => {
  const actual = await vi.importActual<typeof import("../api/files")>("../api/files");
  return {
    ...actual,
    requestUpload: vi.fn(),
    confirmUpload: vi.fn(),
    retryUpload: vi.fn(),
    cancelUpload: vi.fn(),
    listFiles: vi.fn(),
    addNote: vi.fn(),
    addLink: vi.fn(),
    editFile: vi.fn(),
    removeFile: vi.fn(),
    uploadToUrl: vi.fn(),
  };
});

import * as disksApi from "../api/disks";
import * as filesApi from "../api/files";
import FilesDevSection from "./FilesDevSection";
import DisksDevTestPage from "./DisksDevTestPage";

const DISK: PublicDisk = {
  diskId: "11111111-1111-4111-8111-111111111111",
  name: "Test",
  creatorLabel: "Me",
  colors: ["classic-gray"],
  labelStyle: "handwritten",
  publishedGeneration: 0,
  pendingUploadCount: 1,
  sharingEnabled: false,
  totalWorkingSize: 1234,
  totalPublishedSize: 0,
  activeItemCount: 3,
  createdAt: "2026-01-01T00:00:00.000Z",
};

const LIST: ListFilesResponse = {
  files: [
    {
      fileId: "p1",
      type: "photo",
      addedInGeneration: 1,
      fileName: "cat.png",
      sizeBytes: 100,
      mimeType: "image/png",
      uploadStatus: "committed",
      downloadUrl: "https://storage.invalid/photo",
    },
    { fileId: "n1", type: "note", addedInGeneration: 1, text: "Hello there" },
    { fileId: "l1", type: "link", addedInGeneration: 1, url: "https://example.com", label: "Example" },
  ],
  pendingUploads: [
    { fileId: "x1", fileName: "old.jpg", sizeBytes: 5, mimeType: "image/jpeg", addedInGeneration: 1 },
  ],
};

const TOKEN = "test-token-value";
const axeOptions = { rules: { "color-contrast": { enabled: false } } };

async function runAxe(node: Element) {
  const results = await axe.run(node, axeOptions);
  return results.violations.map((v) => `${v.id}: ${v.help} (${v.nodes.map((n) => n.target.join(" ")).join("; ")})`);
}

async function renderSection() {
  const user = userEvent.setup();
  const view = render(<FilesDevSection diskId={DISK.diskId} token={TOKEN} />);
  await user.click(screen.getByRole("button", { name: "Reload files" }));
  await screen.findByText("Note: Hello there");
  return { user, ...view };
}

function pngFile(name = "dog.png") {
  return new File([new Uint8Array([1, 2, 3])], name, { type: "image/png" });
}

beforeEach(() => {
  vi.mocked(disksApi.getDisk).mockResolvedValue(DISK);
  vi.mocked(filesApi.listFiles).mockResolvedValue(LIST);
  vi.mocked(filesApi.removeFile).mockResolvedValue({ fileId: "n1" } as never);
  vi.mocked(filesApi.cancelUpload).mockResolvedValue({} as never);
  vi.mocked(filesApi.requestUpload).mockResolvedValue({
    file: { fileId: "f-new", type: "photo", addedInGeneration: 1 },
    uploadUrl: "https://storage.invalid/put",
    uploadUrlExpiresAt: "2026-01-01T00:15:00.000Z",
  });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("FilesDevSection accessibility", () => {
  it("has no axe violations when empty and when populated", async () => {
    const empty = render(<FilesDevSection diskId="" token="" />);
    expect(await runAxe(empty.container)).toEqual([]);
    empty.unmount();

    const { container } = await renderSection();
    expect(await runAxe(container)).toEqual([]);
  });

  it("has no axe violations with an upload in progress and a failed upload", async () => {
    vi.mocked(filesApi.uploadToUrl).mockImplementation(
      (_url: string, file: File) =>
        file.name === "bad.png"
          ? Promise.reject(new filesApi.UploadTransferError("fail", 500))
          : new Promise(() => {}),
    );
    const { user, container } = await renderSection();
    const input = screen.getByLabelText(/Choose photos/);
    await user.upload(input, [pngFile("busy.png"), pngFile("bad.png")]);
    await screen.findByRole("button", { name: "Retry bad.png" });
    expect(await runAxe(container)).toEqual([]);
  });

  it("gives every control an accessible name and every image alt text", async () => {
    const { container } = await renderSection();
    for (const el of container.querySelectorAll("button, input, textarea, select")) {
      const name = el.id
        ? container.querySelector(`label[for="${el.id}"]`)?.textContent
        : undefined;
      expect(
        (name ?? el.getAttribute("aria-label") ?? el.textContent ?? "").trim(),
        `unnamed ${el.tagName} #${el.id}`,
      ).not.toBe("");
    }
    expect(screen.getByRole("img", { name: "cat.png" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Remove cat.png" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Edit Example" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Cancel old.jpg" })).toBeTruthy();
    expect(screen.getByLabelText("Choose photos (JPEG, PNG or WebP)")).toBeTruthy();
  });

  it("exposes status and alert live regions, always present in the DOM", async () => {
    const { container } = render(<FilesDevSection diskId="" token="" />);
    expect(container.querySelector('[role="status"][aria-live="polite"]')).not.toBeNull();
    expect(container.querySelector('[role="alert"]')).not.toBeNull();
  });

  it("announces upload failures in the alert region and statuses in the status region", async () => {
    vi.mocked(filesApi.requestUpload).mockRejectedValueOnce(
      new (await import("../api/client")).ApiError(409, "DISK_FULL", "full"),
    );
    const { user, container } = await renderSection();
    await user.upload(screen.getByLabelText(/Choose photos/), pngFile());
    const alert = container.querySelector('[role="alert"]') as HTMLElement;
    await waitFor(() => expect(alert.textContent).toContain("DISK_FULL"));
    const status = container.querySelector('[role="status"]') as HTMLElement;
    await waitFor(() => expect(status.textContent).toContain("failed"));
  });

  it("follows a logical tab order through the section", async () => {
    const { user } = await renderSection();
    (document.activeElement as HTMLElement)?.blur();
    const order: string[] = [];
    for (let i = 0; i < 14; i += 1) {
      await user.tab();
      const el = document.activeElement as HTMLElement;
      order.push(el.getAttribute("aria-label") || el.textContent?.trim() || el.id);
    }
    expect(order.slice(0, 5)).toEqual([
      "Reload files",
      "dev-photo-input",
      "Cancel old.jpg",
      "dev-note-text",
      "Add note",
    ]);
    // Notes form, then link form, then items, in DOM order.
    const idx = (s: string) => order.indexOf(s);
    expect(idx("Add note")).toBeGreaterThan(idx("Cancel old.jpg"));
    expect(idx("Add link")).toBeGreaterThan(idx("Add note"));
    expect(idx("Remove cat.png")).toBeGreaterThan(idx("Add link"));
    expect(idx("Remove Example")).toBeGreaterThan(idx("Remove cat.png"));
  });

  it("lets the keyboard operate the file picker", async () => {
    vi.mocked(filesApi.uploadToUrl).mockImplementation(() => new Promise(() => {}));
    const { user } = await renderSection();
    const input = screen.getByLabelText(/Choose photos/) as HTMLInputElement;
    input.focus();
    expect(document.activeElement).toBe(input);
    expect(input.disabled).toBe(false);
    expect(input.accept).toBe("image/jpeg,image/png,image/webp");
    await user.upload(input, pngFile());
    expect(filesApi.requestUpload).toHaveBeenCalledTimes(1);
  });

  it("lets the keyboard cancel an upload, retry a failed one, and remove an item", async () => {
    let attempt = 0;
    vi.mocked(filesApi.retryUpload).mockResolvedValue({
      file: { fileId: "f-new", type: "photo", addedInGeneration: 1 },
      uploadUrl: "https://storage.invalid/put2",
      uploadUrlExpiresAt: "2026-01-01T00:15:00.000Z",
    });
    vi.mocked(filesApi.uploadToUrl).mockImplementation(() => {
      attempt += 1;
      return attempt === 1
        ? Promise.reject(new filesApi.UploadTransferError("fail", 500))
        : new Promise(() => {});
    });
    const { user } = await renderSection();
    await user.upload(screen.getByLabelText(/Choose photos/), pngFile());

    const retry = await screen.findByRole("button", { name: "Retry dog.png" });
    retry.focus();
    await user.keyboard("{Enter}");
    await waitFor(() => expect(filesApi.retryUpload).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Retry dog.png" })).toBeNull());

    const cancel = screen.getByRole("button", { name: "Cancel dog.png" });
    cancel.focus();
    await user.keyboard(" ");
    await waitFor(() => expect(filesApi.cancelUpload).toHaveBeenCalledTimes(1));

    const remove = screen.getByRole("button", { name: "Remove cat.png" });
    remove.focus();
    await user.keyboard("{Enter}");
    await waitFor(() => expect(filesApi.removeFile).toHaveBeenCalledWith(DISK.diskId, "p1", TOKEN));
  });

  it("moves focus into the form when editing a note and lets the keyboard cancel the edit", async () => {
    const { user } = await renderSection();
    await user.click(screen.getByRole("button", { name: /^Edit note/ }));
    expect(document.activeElement).toBe(screen.getByLabelText("Edit note text"));
    const cancel = screen.getByRole("button", { name: "Cancel note edit" });
    cancel.focus();
    await user.keyboard("{Enter}");
    expect(screen.queryByRole("button", { name: "Cancel note edit" })).toBeNull();
  });

  it("keeps focus reachable after removing an item", async () => {
    // Focus must not be lost to <body> when the focused Remove button disappears.
    vi.mocked(filesApi.listFiles)
      .mockResolvedValueOnce(LIST)
      .mockResolvedValue({ ...LIST, files: LIST.files.filter((f) => f.fileId !== "n1") });
    const { user } = await renderSection();
    const remove = screen.getByRole("button", { name: /^Remove note/ });
    remove.focus();
    await user.keyboard("{Enter}");
    await waitFor(() => expect(screen.queryByRole("button", { name: /^Remove note/ })).toBeNull());
    await waitFor(() => expect(document.activeElement).not.toBe(document.body));
  });
});

describe("DisksDevTestPage accessibility", () => {
  it("has no axe violations and keeps both live regions", async () => {
    const user = userEvent.setup();
    const { container } = render(<DisksDevTestPage />);
    await user.type(screen.getByLabelText("Management token"), TOKEN);
    await user.type(screen.getByLabelText("Disk ID"), DISK.diskId);
    await user.click(screen.getByRole("button", { name: "Reload files" }));
    await screen.findByText("Note: Hello there");
    expect(await runAxe(container)).toEqual([]);
    expect(within(container).getAllByRole("status").length).toBeGreaterThanOrEqual(2);
    expect(container.querySelector('[role="alert"]')).not.toBeNull();
  });
});
