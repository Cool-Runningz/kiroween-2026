// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../api/client";
import type { PublicFile } from "../api/files";

vi.mock("../api/disks", () => ({ getDisk: vi.fn() }));
vi.mock("../api/files", async () => {
  const actual = await vi.importActual<typeof import("../api/files")>("../api/files");
  return {
    ...actual,
    requestUpload: vi.fn(),
    confirmUpload: vi.fn(),
    retryUpload: vi.fn(),
    cancelUpload: vi.fn(),
    listFiles: vi.fn(),
    uploadToUrl: vi.fn(),
  };
});

import * as disksApi from "../api/disks";
import * as filesApi from "../api/files";
import { useStore } from "../store";
import {
  cancelUploadRow,
  needsFileForRetry,
  resetUploadController,
  restorePendingUploads,
  retryUploadRow,
  startUploads,
  subscribeUploadNotices,
  type UploadNotice,
} from "./uploadController";

const SECRET_URL = "https://bucket.example/signed?X-Amz-Signature=SECRET";
const photo = (fileId: string, name = "a.jpg"): PublicFile => ({
  fileId,
  type: "photo",
  addedInGeneration: 1,
  fileName: name,
  sizeBytes: 10,
  mimeType: "image/jpeg",
  uploadStatus: "committed",
});
const makeFile = (name: string) => new File(["x"], name, { type: "image/jpeg" });
const diskBody = { diskId: "d1", pendingUploadCount: 0, totalWorkingSize: 10 };

const requestUpload = vi.mocked(filesApi.requestUpload);
const confirmUpload = vi.mocked(filesApi.confirmUpload);
const retryUpload = vi.mocked(filesApi.retryUpload);
const cancelUpload = vi.mocked(filesApi.cancelUpload);
const listFiles = vi.mocked(filesApi.listFiles);
const uploadToUrl = vi.mocked(filesApi.uploadToUrl);
const getDisk = vi.mocked(disksApi.getDisk);

let notices: UploadNotice[];
const flush = () => new Promise((r) => setTimeout(r, 0));
const reserve = (fileId: string) => ({ file: photo(fileId), uploadUrl: SECRET_URL, uploadUrlExpiresAt: "" });
const row = (id: string) => useStore.getState().uploads[id];

async function until(check: () => boolean) {
  for (let i = 0; i < 50 && !check(); i += 1) await flush();
  expect(check()).toBe(true);
}

beforeEach(() => {
  resetUploadController();
  notices = [];
  subscribeUploadNotices((n) => notices.push(n));
  useStore.setState({ managementToken: "tok", uploads: {}, dirtyByDisk: {}, staleDisk: {}, disks: [] });
  useStore.getState().clearFiles("d1");
  useStore.getState().setFiles("d1", [], []);
  vi.resetAllMocks();
  getDisk.mockResolvedValue(diskBody as never);
  listFiles.mockResolvedValue({ files: [], pendingUploads: [] });
  uploadToUrl.mockResolvedValue(undefined);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("uploadController", () => {
  it("uploads, adds the committed file, marks dirty and announces", async () => {
    requestUpload.mockResolvedValue(reserve("f1"));
    confirmUpload.mockResolvedValue({ file: photo("f1") });
    startUploads("d1", [makeFile("a.jpg")]);
    await until(() => useStore.getState().filesByDisk.d1?.length === 1);
    expect(row("f1")).toBeUndefined();
    expect(useStore.getState().dirtyByDisk.d1).toBe(true);
    expect(notices.map((n) => n.message)).toEqual(["Uploading a.jpg", "Uploaded a.jpg"]);
    expect(getDisk).toHaveBeenCalled();
  });

  it("runs at most 2 uploads at a time", async () => {
    const releases: Array<() => void> = [];
    let n = 0;
    requestUpload.mockImplementation(async () => reserve(`f${++n}`));
    uploadToUrl.mockImplementation(() => new Promise<void>((r) => releases.push(r)));
    confirmUpload.mockImplementation(async (_d, id) => ({ file: photo(id) }));
    startUploads("d1", [makeFile("a.jpg"), makeFile("b.jpg"), makeFile("c.jpg")]);
    await until(() => releases.length === 2);
    await flush();
    expect(requestUpload).toHaveBeenCalledTimes(2);
    releases[0]();
    await until(() => requestUpload.mock.calls.length === 3);
  });

  it("never puts the signed URL in state or notices", async () => {
    const spies = (["log", "warn", "error", "info", "debug"] as const).map((m) =>
      vi.spyOn(console, m).mockImplementation(() => {}),
    );
    requestUpload.mockResolvedValue(reserve("f1"));
    uploadToUrl.mockImplementation(() => new Promise(() => {}));
    startUploads("d1", [makeFile("a.jpg")]);
    await until(() => row("f1") !== undefined);
    const dump = JSON.stringify([useStore.getState().uploads, notices]);
    expect(dump).not.toContain("SECRET");
    spies.forEach((s) => expect(s).not.toHaveBeenCalled());
  });

  it("waits and confirms again on CONFIRMATION_IN_PROGRESS", async () => {
    vi.useFakeTimers();
    requestUpload.mockResolvedValue(reserve("f1"));
    confirmUpload
      .mockRejectedValueOnce(new ApiError(409, "CONFIRMATION_IN_PROGRESS", "", 3))
      .mockResolvedValueOnce({ file: photo("f1") });
    startUploads("d1", [makeFile("a.jpg")]);
    await vi.advanceTimersByTimeAsync(10);
    expect(row("f1")).toMatchObject({ status: "confirming", retryAfterMs: 3000 });
    expect(confirmUpload).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(3000);
    expect(confirmUpload).toHaveBeenCalledTimes(2);
    expect(row("f1")).toBeUndefined();
  });

  it("announces UPLOAD_INVALID before the row disappears, with no retry", async () => {
    requestUpload.mockResolvedValue(reserve("f1"));
    confirmUpload.mockRejectedValue(new ApiError(409, "UPLOAD_INVALID", ""));
    startUploads("d1", [makeFile("a.jpg")]);
    await until(() => notices.some((n) => n.level === "alert"));
    await until(() => row("f1") === undefined);
    expect(notices.find((n) => n.level === "alert")?.message).toContain("a.jpg");
    expect(retryUpload).not.toHaveBeenCalled();
  });

  it("fails on a transfer error, then retries through retryUpload with a new PUT", async () => {
    requestUpload.mockResolvedValue(reserve("f1"));
    uploadToUrl.mockRejectedValueOnce(new Error("net")).mockResolvedValueOnce(undefined);
    retryUpload.mockResolvedValue(reserve("f1"));
    confirmUpload.mockResolvedValue({ file: photo("f1") });
    startUploads("d1", [makeFile("a.jpg")]);
    await until(() => row("f1")?.status === "failed");
    expect(retryUploadRow("f1")).toBe("queued");
    await until(() => useStore.getState().filesByDisk.d1?.length === 1);
    expect(retryUpload).toHaveBeenCalledTimes(1);
    expect(uploadToUrl).toHaveBeenCalledTimes(2);
  });

  it("cancels: aborts the transfer, calls cancelUpload and removes the row", async () => {
    let signal: AbortSignal | undefined;
    requestUpload.mockResolvedValue(reserve("f1"));
    uploadToUrl.mockImplementation((_u, _f, _p, o) => {
      signal = o?.signal;
      return new Promise(() => {});
    });
    cancelUpload.mockResolvedValue({ fileId: "f1" });
    startUploads("d1", [makeFile("a.jpg")]);
    await until(() => signal !== undefined);
    await cancelUploadRow("f1");
    expect(signal?.aborted).toBe(true);
    expect(cancelUpload).toHaveBeenCalledTimes(1);
    expect(row("f1")).toBeUndefined();
  });

  it("treats ALREADY_COMMITTED on cancel as success and refreshes the files", async () => {
    requestUpload.mockResolvedValue(reserve("f1"));
    uploadToUrl.mockImplementation(() => new Promise(() => {}));
    cancelUpload.mockRejectedValue(new ApiError(409, "ALREADY_COMMITTED", ""));
    listFiles.mockResolvedValue({ files: [photo("f1")], pendingUploads: [] });
    startUploads("d1", [makeFile("a.jpg")]);
    await until(() => row("f1") !== undefined);
    await cancelUploadRow("f1");
    expect(row("f1")).toBeUndefined();
    expect(listFiles).toHaveBeenCalled();
    expect(useStore.getState().dirtyByDisk.d1).toBe(true);
  });

  it("restores pending uploads as failed rows that need the file again", async () => {
    restorePendingUploads("d1", [
      { fileId: "p1", fileName: "old.jpg", sizeBytes: 5, mimeType: "image/jpeg", addedInGeneration: 1 },
    ]);
    expect(row("p1")).toMatchObject({ status: "failed", errorCode: "UPLOAD_NOT_FOUND" });
    expect(needsFileForRetry("p1")).toBe(true);
    expect(retryUploadRow("p1")).toBe("needs-file");
    retryUpload.mockResolvedValue(reserve("p1"));
    confirmUpload.mockResolvedValue({ file: photo("p1", "old.jpg") });
    expect(retryUploadRow("p1", makeFile("old.jpg"))).toBe("queued");
    await until(() => useStore.getState().filesByDisk.d1?.length === 1);
  });

  it("rejects an invalid file with an alert naming it and makes no request", () => {
    startUploads("d1", [new File(["x"], "doc.pdf", { type: "application/pdf" })]);
    expect(requestUpload).not.toHaveBeenCalled();
    expect(notices[0]).toMatchObject({ level: "alert" });
    expect(notices[0].message).toContain("doc.pdf");
  });

  it("blocks adds for a stale disk", () => {
    useStore.getState().markStale("d1");
    startUploads("d1", [makeFile("a.jpg")]);
    expect(requestUpload).not.toHaveBeenCalled();
    expect(notices[0].level).toBe("alert");
  });
});
