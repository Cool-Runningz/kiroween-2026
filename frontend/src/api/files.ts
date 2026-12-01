import type { CreatorToken } from "../lib/sharingToken";
import { request } from "./client";

export interface PublicFile {
  fileId: string;
  type: "photo" | "note" | "link";
  addedInGeneration: number;
  // photo
  fileName?: string;
  sizeBytes?: number;
  mimeType?: string;
  uploadStatus?: "committed";
  downloadUrl?: string;
  downloadUrlExpiresAt?: string;
  // note
  text?: string;
  // link
  url?: string;
  label?: string;
}

export interface PublicPendingUpload {
  fileId: string;
  fileName: string;
  sizeBytes: number;
  mimeType: string;
  addedInGeneration: number;
}

export interface UploadRequestInput {
  fileName: string;
  mimeType: string;
  sizeBytes: number;
}

/** `uploadUrl` is a short-lived signed URL: keep it in memory only, never log or persist it. */
export interface UploadReservation {
  file: PublicFile;
  uploadUrl: string;
  uploadUrlExpiresAt: string;
}

export interface ListFilesResponse {
  files: PublicFile[];
  pendingUploads: PublicPendingUpload[];
}

export type NoteInput = { type: "note"; text: string };
export type LinkInput = { type: "link"; url: string; label: string };
export type FileContentInput = NoteInput | LinkInput;

// Tokens are passed in by the caller and forwarded straight to `request`.

function filesPath(diskId: string, suffix = ""): string {
  return `/disks/${encodeURIComponent(diskId)}/files${suffix}`;
}

function uploadPath(diskId: string, fileId: string, action: string): string {
  return filesPath(diskId, `/uploads/${encodeURIComponent(fileId)}/${action}`);
}

export function requestUpload(
  diskId: string,
  input: UploadRequestInput,
  token: CreatorToken,
): Promise<UploadReservation> {
  return request<UploadReservation>(filesPath(diskId, "/uploads"), {
    method: "POST",
    body: input,
    token,
  });
}

export function confirmUpload(
  diskId: string,
  fileId: string,
  token: CreatorToken,
): Promise<{ file: PublicFile }> {
  return request<{ file: PublicFile }>(uploadPath(diskId, fileId, "confirm"), {
    method: "POST",
    token,
  });
}

export function retryUpload(
  diskId: string,
  fileId: string,
  token: CreatorToken,
): Promise<UploadReservation> {
  return request<UploadReservation>(uploadPath(diskId, fileId, "retry"), {
    method: "POST",
    token,
  });
}

export function cancelUpload(
  diskId: string,
  fileId: string,
  token: CreatorToken,
): Promise<{ fileId: string }> {
  return request<{ fileId: string }>(uploadPath(diskId, fileId, "cancel"), {
    method: "POST",
    token,
  });
}

export function listFiles(diskId: string, token: CreatorToken): Promise<ListFilesResponse> {
  return request<ListFilesResponse>(filesPath(diskId), { method: "GET", token });
}

export function addNote(
  diskId: string,
  text: string,
  token: CreatorToken,
): Promise<{ file: PublicFile }> {
  return request<{ file: PublicFile }>(filesPath(diskId), {
    method: "POST",
    body: { type: "note", text } satisfies NoteInput,
    token,
  });
}

export function addLink(
  diskId: string,
  url: string,
  label: string,
  token: CreatorToken,
): Promise<{ file: PublicFile }> {
  return request<{ file: PublicFile }>(filesPath(diskId), {
    method: "POST",
    body: { type: "link", url, label } satisfies LinkInput,
    token,
  });
}

/** Edits are non-destructive: the returned file has a NEW `fileId`. */
export function editFile(
  diskId: string,
  fileId: string,
  input: FileContentInput,
  token: CreatorToken,
): Promise<{ file: PublicFile }> {
  return request<{ file: PublicFile }>(filesPath(diskId, `/${encodeURIComponent(fileId)}`), {
    method: "PUT",
    body: input,
    token,
  });
}

export function removeFile(
  diskId: string,
  fileId: string,
  token: CreatorToken,
): Promise<{ fileId: string }> {
  return request<{ fileId: string }>(filesPath(diskId, `/${encodeURIComponent(fileId)}`), {
    method: "DELETE",
    token,
  });
}

/** Thrown when the transfer to the signed object-store URL fails (network error or non-2xx). */
export class UploadTransferError extends Error {
  /** HTTP status from the object store, or 0 for a network failure/abort. */
  readonly status: number;
  readonly aborted: boolean;

  constructor(message: string, status: number, aborted = false) {
    super(message);
    this.name = "UploadTransferError";
    this.status = status;
    this.aborted = aborted;
  }
}

/**
 * PUTs `file` to a signed URL using XHR (for progress and abort). Sends only the declared
 * `Content-Type`; never an `Authorization` header or the management token. The URL is never
 * logged or included in error messages. `onProgress` receives a fraction in [0, 1].
 */
export function uploadToUrl(
  uploadUrl: string,
  file: File,
  onProgress?: (fraction: number) => void,
  options: { mimeType?: string; signal?: AbortSignal } = {},
): Promise<void> {
  const mimeType = options.mimeType ?? file.type;
  const { signal } = options;

  return new Promise<void>((resolve, reject) => {
    if (signal?.aborted) {
      reject(new UploadTransferError("Upload cancelled", 0, true));
      return;
    }

    const xhr = new XMLHttpRequest();
    const onAbortSignal = () => xhr.abort();
    const cleanup = () => signal?.removeEventListener("abort", onAbortSignal);

    xhr.open("PUT", uploadUrl);
    xhr.setRequestHeader("Content-Type", mimeType);

    xhr.upload.onprogress = (event: ProgressEvent) => {
      if (onProgress && event.lengthComputable && event.total > 0) {
        onProgress(Math.min(1, event.loaded / event.total));
      }
    };
    xhr.onload = () => {
      cleanup();
      if (xhr.status >= 200 && xhr.status < 300) {
        onProgress?.(1);
        resolve();
      } else {
        reject(new UploadTransferError(`Upload failed with status ${xhr.status}`, xhr.status));
      }
    };
    xhr.onerror = () => {
      cleanup();
      reject(new UploadTransferError("Upload failed: network error", 0));
    };
    xhr.onabort = () => {
      cleanup();
      reject(new UploadTransferError("Upload cancelled", 0, true));
    };

    signal?.addEventListener("abort", onAbortSignal, { once: true });
    xhr.send(file);
  });
}
