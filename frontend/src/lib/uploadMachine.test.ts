import { describe, expect, it } from "vitest";
import {
  activeCount,
  canRetry,
  failedCount,
  isAbort,
  MAX_CONFIRM_ATTEMPTS,
  pendingCount,
  reduceUploads,
  retryAfterSecondsOf,
  retryDelayMs,
  uploadErrorCode,
  uploadReducer,
  type UploadEvent,
  type UploadRowState,
} from "./uploadMachine";

const start: UploadEvent = { type: "started", fileId: "f1", diskId: "d1", fileName: "a.jpg", sizeBytes: 100 };

function run(events: UploadEvent[], row: UploadRowState | null = null): UploadRowState | null {
  return events.reduce(uploadReducer, row);
}

const confirming = () => run([start, { type: "transferred" }]) as UploadRowState;
const failed = () => run([start, { type: "transferFailed" }]) as UploadRowState;
const busy: UploadEvent = { type: "confirmFailed", code: "CONFIRMATION_IN_PROGRESS", retryAfterSeconds: 3 };

describe("uploadReducer", () => {
  it("starts uploading, tracks clamped progress, then confirming", () => {
    const row = run([start, { type: "progress", fraction: 1.7 }])!;
    expect(row).toMatchObject({ status: "uploading", progress: 1, attempts: 0, errorCode: null });
    expect(run([start, { type: "progress", fraction: 0.4 }])!.progress).toBe(0.4);
    expect(confirming()).toMatchObject({ status: "confirming", progress: 1, attempts: 1 });
  });

  it("removes the row on confirmed", () => {
    expect(run([start, { type: "transferred" }, { type: "confirmed" }])).toBeNull();
  });

  it("fails on a transfer error, defaulting to NETWORK_ERROR", () => {
    expect(failed()).toMatchObject({ status: "failed", errorCode: "NETWORK_ERROR" });
    expect(run([start, { type: "transferFailed", code: "X" }])!.errorCode).toBe("X");
  });

  it("stays confirming on CONFIRMATION_IN_PROGRESS with a backoff hint, up to 5 attempts", () => {
    let row: UploadRowState | null = confirming();
    row = uploadReducer(row, busy)!;
    expect(row).toMatchObject({ status: "confirming", attempts: 2, retryAfterMs: 3000 });
    for (let i = 0; i < MAX_CONFIRM_ATTEMPTS - 2; i += 1) row = uploadReducer(row, busy)!;
    expect(row).toMatchObject({ status: "confirming", attempts: MAX_CONFIRM_ATTEMPTS });
    row = uploadReducer(row, busy)!;
    expect(row).toMatchObject({ status: "failed", errorCode: "CONFIRMATION_IN_PROGRESS", retryAfterMs: null });
  });

  it("uses a 2 second fallback when Retry-After is missing", () => {
    const row = uploadReducer(confirming(), { type: "confirmFailed", code: "CONFIRMATION_IN_PROGRESS" })!;
    expect(row.retryAfterMs).toBe(2000);
  });

  it("treats ALREADY_COMMITTED on confirm as success and UPLOAD_INVALID as removal", () => {
    expect(uploadReducer(confirming(), { type: "confirmFailed", code: "ALREADY_COMMITTED" })).toBeNull();
    expect(uploadReducer(confirming(), { type: "confirmFailed", code: "UPLOAD_INVALID" })).toBeNull();
  });

  it("fails with a retryable row on UPLOAD_NOT_FOUND and other errors", () => {
    const nf = uploadReducer(confirming(), { type: "confirmFailed", code: "UPLOAD_NOT_FOUND" })!;
    expect(nf).toMatchObject({ status: "failed", errorCode: "UPLOAD_NOT_FOUND" });
    expect(canRetry(nf)).toBe(true);
    expect(uploadReducer(confirming(), { type: "confirmFailed", code: "NETWORK_ERROR" })!.status).toBe("failed");
  });

  it("retries from failed with a fresh cycle, and keeps the error if retryUpload fails", () => {
    const row = uploadReducer(failed(), { type: "retryStarted" })!;
    expect(row).toMatchObject({ status: "uploading", progress: 0, attempts: 0, errorCode: null });
    expect(uploadReducer(failed(), { type: "retryFailed", code: "NETWORK_ERROR" })).toMatchObject({
      status: "failed",
      errorCode: "NETWORK_ERROR",
    });
    expect(uploadReducer(failed(), { type: "retryFailed", code: "ALREADY_COMMITTED" })).toBeNull();
  });

  it("restores a reloaded pending upload as a failed, retryable row", () => {
    const row = run([{ ...start, type: "restored" }])!;
    expect(row).toMatchObject({ status: "failed", errorCode: "UPLOAD_NOT_FOUND" });
  });

  it("cancel removes the row from any state", () => {
    for (const row of [run([start])!, confirming(), failed()]) {
      expect(uploadReducer(row, { type: "cancelled" })).toBeNull();
    }
  });

  it("handles cancel conflicts: ALREADY_COMMITTED removes, CONFIRMATION_IN_PROGRESS keeps the row", () => {
    const row = confirming();
    expect(uploadReducer(row, { type: "cancelFailed", code: "ALREADY_COMMITTED" })).toBeNull();
    expect(uploadReducer(row, { type: "cancelFailed", code: "CONFIRMATION_IN_PROGRESS" })).toBe(row);
    expect(uploadReducer(failed(), { type: "cancelFailed", code: "NETWORK_ERROR" })!.errorCode).toBe("NETWORK_ERROR");
  });

  it("ignores events that do not fit the current state", () => {
    const uploading = run([start])!;
    expect(uploadReducer(uploading, { type: "confirmed" })).toBe(uploading);
    expect(uploadReducer(uploading, busy)).toBe(uploading);
    expect(uploadReducer(uploading, { type: "retryStarted" })).toBe(uploading);
    const c = confirming();
    expect(uploadReducer(c, { type: "progress", fraction: 0.2 })).toBe(c);
    expect(uploadReducer(c, { type: "transferFailed" })).toBe(c);
    expect(uploadReducer(null, { type: "progress", fraction: 0.5 })).toBeNull();
    expect(uploadReducer(null, { type: "confirmed" })).toBeNull();
    expect(uploadReducer(uploading, start)).toBe(uploading);
  });

  it("never stores a URL on the row", () => {
    const row = run([start, { type: "progress", fraction: 0.5 }, { type: "transferred" }])!;
    expect(JSON.stringify(row)).not.toMatch(/https?:/);
  });
});

describe("reduceUploads and counts", () => {
  it("adds, updates and removes rows by fileId and keeps the map identity when unchanged", () => {
    let map = reduceUploads({}, "f1", start);
    map = reduceUploads(map, "f2", { ...start, fileId: "f2", diskId: "d2" });
    expect(Object.keys(map)).toEqual(["f1", "f2"]);
    expect(reduceUploads(map, "f1", { type: "confirmed" })).toBe(map);
    map = reduceUploads(map, "f1", { type: "transferFailed" });
    expect(pendingCount(map)).toBe(2);
    expect(pendingCount(map, "d1")).toBe(1);
    expect(failedCount(map)).toBe(1);
    expect(activeCount(map)).toBe(1);
    map = reduceUploads(map, "f1", { type: "cancelled" });
    expect(Object.keys(map)).toEqual(["f2"]);
    expect(reduceUploads(map, "missing", { type: "cancelled" })).toBe(map);
  });
});

describe("helpers", () => {
  it("clamps the retry delay", () => {
    expect(retryDelayMs(undefined)).toBe(2000);
    expect(retryDelayMs(0)).toBe(1000);
    expect(retryDelayMs(5)).toBe(5000);
    expect(retryDelayMs(999)).toBe(30000);
    expect(retryDelayMs(Number.NaN)).toBe(2000);
  });

  it("maps thrown values to codes without reading messages", () => {
    expect(uploadErrorCode({ code: "UPLOAD_INVALID", message: "https://secret" })).toBe("UPLOAD_INVALID");
    expect(uploadErrorCode(new TypeError("Failed to fetch"))).toBe("NETWORK_ERROR");
    expect(uploadErrorCode(null)).toBe("NETWORK_ERROR");
    expect(retryAfterSecondsOf({ retryAfterSeconds: 4 })).toBe(4);
    expect(retryAfterSecondsOf(new Error("x"))).toBeUndefined();
    expect(isAbort({ aborted: true })).toBe(true);
    expect(isAbort(new Error("x"))).toBe(false);
  });
});
