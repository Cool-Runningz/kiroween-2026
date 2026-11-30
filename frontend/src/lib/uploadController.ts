/**
 * Runs photo uploads for the Desk: at most 2 at a time, through requestUpload, the signed PUT
 * (XHR with progress) and confirmUpload. The pure transitions live in `uploadMachine.ts`; this
 * module turns API outcomes into machine events and writes the result into the store.
 *
 * Secrets: signed upload URLs exist only as local variables inside `transfer`'s call chain.
 * They are never put in state, events, notices or logs. Nothing here logs. File contents are
 * never read, only handed to `uploadToUrl`.
 *
 * Requirements 11.1-11.5, 11.7-11.12, 11.14, 11.17, 11.18.
 */
import { getDisk } from "../api/disks";
import {
  cancelUpload,
  confirmUpload,
  requestUpload,
  retryUpload,
  uploadToUrl,
  type PublicFile,
  type PublicPendingUpload,
} from "../api/files";
import { handleUnauthorized } from "../router/unauthorized";
import { useStore } from "../store";
import { bytesToMb, TOTAL_MB } from "./capacity";
import { messageFor, type ErrorContext } from "./errorMessages";
import { playUploadComplete } from "./soundEngine";
import { isDiskStale, noteStaleWrite } from "./staleGuard";
import {
  isAbort,
  MAX_CANCEL_ATTEMPTS,
  retryAfterSecondsOf,
  retryDelayMs,
  uploadErrorCode,
  uploadReducer,
  type UploadEvent,
} from "./uploadMachine";
import { validatePhoto } from "./validation";

/** Transfers running at once (Requirement 11.5). */
export const MAX_CONCURRENT_UPLOADS = 2;
/** Progress writes to the store are spaced at least this far apart. */
export const PROGRESS_THROTTLE_MS = 150;

/** A message for a live region. Contains file names at most, never URLs or tokens. */
export interface UploadNotice {
  message: string;
  /** `alert` is for problems that need attention, `status` for routine progress. */
  level: "status" | "alert";
  /** A status that is an error's "still finishing" wording, to show beside the add controls. */
  shown?: boolean;
}

type NoticeListener = (notice: UploadNotice) => void;
type DiskListener = (diskId: string) => void;

const noticeListeners = new Set<NoticeListener>();
const diskListeners = new Set<DiskListener>();

/** Announcements (start, complete, fail) and add problems. Returns an unsubscribe function. */
export function subscribeUploadNotices(listener: NoticeListener): () => void {
  noticeListeners.add(listener);
  return () => noticeListeners.delete(listener);
}

/** Called after the disk's counts (size, pending uploads, item count) were refetched. */
export function subscribeDiskRefreshed(listener: DiskListener): () => void {
  diskListeners.add(listener);
  return () => diskListeners.delete(listener);
}

function notify(level: UploadNotice["level"], message: string, shown = false): void {
  if (message === "") return;
  noticeListeners.forEach((l) => l({ level, message, shown }));
}

const isBusyCode = (code: string): boolean => code === "CONFIRMATION_IN_PROGRESS" || code === "OPERATION_IN_PROGRESS";

/** Shows the Desk_App's wording for an error code beside the add controls: polite for "still finishing", assertive otherwise. */
function notifyError(code: string, context?: ErrorContext): void {
  notify(isBusyCode(code) ? "status" : "alert", messageFor(code, context), true);
}

/** Megabytes of room left on the disk, from the last disk read in the store. */
function remainingMbOf(diskId: string): number | undefined {
  const disk = useStore.getState().disks.find((d) => d.diskId === diskId);
  if (!disk) return undefined;
  return Math.max(0, TOTAL_MB - bytesToMb(disk.totalWorkingSize));
}

// ---- module state (memory only) ----

/** Local File objects, for "Try again" without choosing the file again. Never rendered or logged. */
const localFiles = new Map<string, File>();
const controllers = new Map<string, AbortController>();
const cancelling = new Set<string>();
const queuedRetries = new Set<string>();
const queue: Array<() => Promise<void>> = [];
let running = 0;

function pump(): void {
  while (running < MAX_CONCURRENT_UPLOADS && queue.length > 0) {
    const job = queue.shift() as () => Promise<void>;
    running += 1;
    void job()
      .catch(() => {
        // Jobs handle their own errors; this only keeps the queue moving.
      })
      .finally(() => {
        running -= 1;
        pump();
      });
  }
}

function enqueue(job: () => Promise<void>): void {
  queue.push(job);
  pump();
}

// ---- store helpers ----

function token(): string | null {
  return useStore.getState().managementToken;
}

function dispatch(fileId: string, event: UploadEvent): void {
  const state = useStore.getState();
  const current = state.uploads[fileId] ?? null;
  const next = uploadReducer(current, event);
  if (next === current) return;
  if (next === null) state.clearUpload(fileId);
  else state.patchUpload(fileId, next);
}

function rowOf(fileId: string) {
  return useStore.getState().uploads[fileId] ?? null;
}

/** Refetches the disk so size, item count and pendingUploadCount are current. Failures are not fatal. */
async function refreshDisk(diskId: string): Promise<void> {
  const t = token();
  if (!t) return;
  try {
    const disk = await getDisk(diskId, t);
    useStore.setState((s) => ({ disks: s.disks.map((d) => (d.diskId === diskId ? disk : d)) }));
    diskListeners.forEach((l) => l(diskId));
  } catch (error) {
    handleUnauthorized(error);
  }
}

function reportApiError(diskId: string, error: unknown): void {
  handleUnauthorized(error);
  noteStaleWrite(diskId, error);
}

function sleep(ms: number, signal: AbortSignal): Promise<boolean> {
  return new Promise((resolve) => {
    if (signal.aborted) return resolve(false);
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve(true);
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      resolve(false);
    };
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

/** The row is gone for good because the upload finished on the server: show the committed photo. */
async function settleCommitted(diskId: string, committed?: PublicFile): Promise<void> {
  const state = useStore.getState();
  if (committed) state.addLocalFile(diskId, committed);
  else await state.loadFiles(diskId);
  state.markDirty(diskId);
  await refreshDisk(diskId);
}

// ---- transfer pipeline ----

async function confirmLoop(diskId: string, fileId: string, fileName: string, signal: AbortSignal): Promise<void> {
  let told = false;
  for (;;) {
    const t = token();
    if (!t) return;
    try {
      const { file } = await confirmUpload(diskId, fileId, t);
      dispatch(fileId, { type: "confirmed" });
      localFiles.delete(fileId);
      await settleCommitted(diskId, file);
      notify("status", `Uploaded ${fileName}`);
      playUploadComplete();
      return;
    } catch (error) {
      if (signal.aborted) return; // the user cancelled; cancel() owns the row now
      reportApiError(diskId, error);
      const code = uploadErrorCode(error);

      if (code === "ALREADY_COMMITTED") {
        dispatch(fileId, { type: "confirmFailed", code });
        localFiles.delete(fileId);
        await settleCommitted(diskId);
        notify("status", `Uploaded ${fileName}`);
        return;
      }
      if (code === "UPLOAD_INVALID") {
        // The machine removes the row, so show the message before dispatching.
        notify("alert", messageFor("UPLOAD_INVALID", { fileName }));
        dispatch(fileId, { type: "confirmFailed", code });
        localFiles.delete(fileId);
        await refreshDisk(diskId);
        return;
      }

      dispatch(fileId, { type: "confirmFailed", code, retryAfterSeconds: retryAfterSecondsOf(error) });
      const row = rowOf(fileId);
      if (!row) return;
      if (row.status === "failed") {
        notify("status", `${fileName} did not upload`);
        return;
      }
      // Still confirming (CONFIRMATION_IN_PROGRESS): say so once, wait as the machine says, then confirm again.
      if (!told) notifyError(code, { fileName });
      told = true;
      const waited = await sleep(row.retryAfterMs ?? retryDelayMs(), signal);
      if (!waited) return;
    }
  }
}

/** PUTs the file, then confirms. `uploadUrl` stays in this closure. */
async function transfer(diskId: string, fileId: string, file: File, uploadUrl: string): Promise<void> {
  const controller = new AbortController();
  controllers.set(fileId, controller);
  let lastWrite = 0;
  try {
    try {
      await uploadToUrl(
        uploadUrl,
        file,
        (fraction) => {
          const now = Date.now();
          if (fraction < 1 && now - lastWrite < PROGRESS_THROTTLE_MS) return;
          lastWrite = now;
          dispatch(fileId, { type: "progress", fraction });
        },
        { mimeType: file.type, signal: controller.signal },
      );
    } catch (error) {
      if (isAbort(error) || controller.signal.aborted) return;
      dispatch(fileId, { type: "transferFailed" });
      notify("status", `${file.name} did not upload`);
      return;
    }
    dispatch(fileId, { type: "transferred" });
    await confirmLoop(diskId, fileId, file.name, controller.signal);
  } finally {
    controllers.delete(fileId);
  }
}

async function runNewUpload(diskId: string, file: File): Promise<void> {
  const t = token();
  if (!t) return;
  let reservation;
  try {
    reservation = await requestUpload(diskId, { fileName: file.name, mimeType: file.type, sizeBytes: file.size }, t);
  } catch (error) {
    reportApiError(diskId, error);
    const code = uploadErrorCode(error);
    notifyError(code, { fileName: file.name, remainingMb: remainingMbOf(diskId) });
    if (code === "NOT_FOUND") void useStore.getState().loadFiles(diskId);
    return;
  }
  const { fileId } = reservation.file;
  localFiles.set(fileId, file);
  dispatch(fileId, { type: "started", fileId, diskId, fileName: file.name, sizeBytes: file.size });
  notify("status", `Uploading ${file.name}`);
  void refreshDisk(diskId);
  await transfer(diskId, fileId, file, reservation.uploadUrl);
}

async function runRetry(diskId: string, fileId: string, file: File): Promise<void> {
  queuedRetries.delete(fileId);
  const t = token();
  const row = rowOf(fileId);
  if (!t || !row || row.status !== "failed") return;
  let reservation;
  try {
    reservation = await retryUpload(diskId, fileId, t);
  } catch (error) {
    reportApiError(diskId, error);
    const code = uploadErrorCode(error);
    dispatch(fileId, { type: "retryFailed", code });
    if (code === "ALREADY_COMMITTED") {
      localFiles.delete(fileId);
      await settleCommitted(diskId);
      notify("status", `Uploaded ${row.fileName}`);
    } else {
      notify("status", `${row.fileName} did not upload`);
    }
    return;
  }
  localFiles.set(fileId, file);
  dispatch(fileId, { type: "retryStarted" });
  notify("status", `Uploading ${row.fileName}`);
  await transfer(diskId, fileId, file, reservation.uploadUrl);
}

// ---- public actions ----

/**
 * Validates the chosen files and queues the valid ones. Invalid files raise an alert notice
 * naming the file and the limit. Does nothing for a stale disk (writes are blocked).
 */
export function startUploads(diskId: string, files: readonly File[]): void {
  if (isDiskStale(diskId)) {
    notify("alert", messageFor("STALE_WRITE"));
    return;
  }
  for (const file of files) {
    const result = validatePhoto({ name: file.name, type: file.type, size: file.size });
    if (!result.ok) {
      notify("alert", messageFor(result.code === "EMPTY_FILE" ? "UPLOAD_INVALID" : result.code, { fileName: file.name }));
      continue;
    }
    enqueue(() => runNewUpload(diskId, file));
  }
}

/**
 * "Try again" on a failed row. Uses the file kept in memory, or `chosen` when the bytes are gone
 * (a row restored after a reload). Returns "needs-file" when neither exists.
 */
export function retryUploadRow(fileId: string, chosen?: File): "queued" | "needs-file" | "ignored" {
  const row = rowOf(fileId);
  if (!row || row.status !== "failed" || queuedRetries.has(fileId) || cancelling.has(fileId)) return "ignored";
  if (isDiskStale(row.diskId)) {
    notify("alert", messageFor("STALE_WRITE"));
    return "ignored";
  }
  let file = localFiles.get(fileId);
  if (!file) {
    if (!chosen) return "needs-file";
    const result = validatePhoto({ name: chosen.name, type: chosen.type, size: chosen.size });
    if (!result.ok) {
      notify("alert", messageFor(result.code === "EMPTY_FILE" ? "UPLOAD_INVALID" : result.code, { fileName: chosen.name }));
      return "ignored";
    }
    file = chosen;
  }
  const chosenFile = file;
  queuedRetries.add(fileId);
  enqueue(() => runRetry(row.diskId, fileId, chosenFile));
  return "queued";
}

/** Cancel on an active row, or Remove on a failed one. Aborts the transfer, then tells the backend. */
export async function cancelUploadRow(fileId: string): Promise<void> {
  const row = rowOf(fileId);
  if (!row || cancelling.has(fileId)) return;
  cancelling.add(fileId);
  controllers.get(fileId)?.abort();
  const { diskId, fileName } = row;
  try {
    for (let attempt = 1; ; attempt += 1) {
      const t = token();
      if (!t) return;
      try {
        await cancelUpload(diskId, fileId, t);
        dispatch(fileId, { type: "cancelled" });
        localFiles.delete(fileId);
        notify("status", `Removed ${fileName}`);
        await refreshDisk(diskId);
        return;
      } catch (error) {
        reportApiError(diskId, error);
        const code = uploadErrorCode(error);
        if (code === "ALREADY_COMMITTED") {
          dispatch(fileId, { type: "cancelFailed", code });
          localFiles.delete(fileId);
          await settleCommitted(diskId);
          notify("status", `${fileName} had already finished uploading`);
          return;
        }
        if (code === "UPLOAD_NOT_FOUND") {
          // Nothing left on the server to cancel.
          dispatch(fileId, { type: "cancelled" });
          localFiles.delete(fileId);
          await refreshDisk(diskId);
          return;
        }
        const busy = code === "CONFIRMATION_IN_PROGRESS" || code === "OPERATION_IN_PROGRESS";
        if (busy && attempt < MAX_CANCEL_ATTEMPTS) {
          await sleep(retryDelayMs(retryAfterSecondsOf(error)), new AbortController().signal);
          continue;
        }
        // Give up for now: leave a failed row so the creator can try Remove or Try again.
        useStore.getState().patchUpload(fileId, { status: "failed", errorCode: code, retryAfterMs: null });
        notifyError(code, { fileName });
        return;
      }
    }
  } finally {
    cancelling.delete(fileId);
  }
}

/**
 * Turns the server's pending uploads (found after a reload) into failed rows with Try again and
 * Remove. Skips files that already have a row or are already committed in local state.
 */
export function restorePendingUploads(diskId: string, pending?: readonly PublicPendingUpload[]): void {
  const state = useStore.getState();
  const list = pending ?? state.pendingUploadsByDisk[diskId] ?? [];
  const committed = new Set((state.filesByDisk[diskId] ?? []).map((f) => f.fileId));
  for (const p of list) {
    if (state.uploads[p.fileId] || committed.has(p.fileId)) continue;
    dispatch(p.fileId, {
      type: "restored",
      fileId: p.fileId,
      diskId,
      fileName: p.fileName,
      sizeBytes: p.sizeBytes,
    });
  }
}

/** True when the row has no file in memory, so "Try again" must ask for the file. */
export function needsFileForRetry(fileId: string): boolean {
  return !localFiles.has(fileId);
}

/** Aborts running transfers and forgets in-memory files and queued work. For unmount and tests. */
export function resetUploadController(): void {
  controllers.forEach((c) => c.abort());
  controllers.clear();
  localFiles.clear();
  cancelling.clear();
  queuedRetries.clear();
  queue.length = 0;
  running = 0;
  noticeListeners.clear();
  diskListeners.clear();
}
