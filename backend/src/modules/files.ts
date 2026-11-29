import type { APIGatewayProxyEvent, APIGatewayProxyResult } from "aws-lambda";
import { randomUUID } from "node:crypto";
import type { FileRecord, FileStore } from "../lib/fileStore";
import { MIN_COPY_LEASE_MS } from "../lib/fileConstants";
import {
  matchesFileSignature,
  validateLink,
  validateNote,
  validatePhotoDeclaration,
} from "../lib/fileValidation";
import type { ObjectStore } from "../lib/objectStore";
import {
  currentFileStore,
  currentObjectStore,
  setFileStore,
  setObjectStore,
} from "../lib/storeProviders";
import {
  badRequest,
  conflict,
  conflictWithRetry,
  created,
  notFound,
  ok,
  serverError,
  unauthorized,
} from "../lib/response";
import { parseRequestBody } from "../lib/validation";
import { authenticateRequest, getRepository, isValidDiskId, validationError } from "./disks";

// --- Injectable stores -----------------------------------------------------

// The overrides live in lib/storeProviders so the disks module shares them.
export { setFileStore, setObjectStore };

function fileStore(): FileStore {
  return currentFileStore();
}

function objectStore(): ObjectStore {
  return currentObjectStore();
}

// --- Public shapes ---------------------------------------------------------

export interface PublicFile {
  fileId: string;
  type: "photo" | "note" | "link";
  addedInGeneration: number;
  fileName?: string;
  sizeBytes?: number;
  mimeType?: string;
  uploadStatus?: "committed";
  downloadUrl?: string;
  downloadUrlExpiresAt?: string;
  text?: string;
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

/** Pending photo as returned by the request and retry endpoints. */
type PublicPendingFile = PublicPendingUpload & { type: "photo"; uploadStatus: "pending" };

function toPublicPending(file: FileRecord): PublicPendingUpload {
  return {
    fileId: file.fileId,
    fileName: file.fileName ?? "",
    sizeBytes: file.sizeBytes ?? 0,
    mimeType: file.mimeType ?? "",
    addedInGeneration: file.addedInGeneration,
  };
}

function toPendingFile(file: FileRecord): PublicPendingFile {
  return { ...toPublicPending(file), type: "photo", uploadStatus: "pending" };
}

/** Maps a stored record to the public shape. Never emits keys, lease fields or tokens. */
async function toPublicFile(file: FileRecord, diskId: string): Promise<PublicFile> {
  const base: PublicFile = {
    fileId: file.fileId,
    type: file.type,
    addedInGeneration: file.addedInGeneration,
  };
  if (file.type === "photo") {
    base.fileName = file.fileName;
    base.sizeBytes = file.sizeBytes;
    base.mimeType = file.mimeType;
    base.uploadStatus = "committed";
    const download = await objectStore().createDownloadUrl({
      diskId,
      fileId: file.fileId,
      mimeType: file.mimeType ?? "",
      fileName: file.fileName ?? "",
    });
    base.downloadUrl = download.url;
    base.downloadUrlExpiresAt = download.expiresAt;
  } else if (file.type === "note") {
    base.text = file.text;
  } else {
    base.url = file.url;
    base.label = file.label;
  }
  return base;
}

function withNoStore(result: APIGatewayProxyResult): APIGatewayProxyResult {
  return { ...result, headers: { ...result.headers, "Cache-Control": "no-store" } };
}

// --- Handlers --------------------------------------------------------------

export async function requestUploadHandler(
  event: APIGatewayProxyEvent,
  params: Record<string, string> = {},
): Promise<APIGatewayProxyResult> {
  const auth = await authenticateRequest(event);
  if (!auth.ok) return unauthorized();

  const diskId = params.diskId ?? "";
  if (!isValidDiskId(diskId)) return notFound();

  // Validate the declaration before any S3 or DynamoDB effect.
  const parsed = parseRequestBody(event.body);
  if (!parsed.ok) return validationError(parsed.field, parsed.message);
  const declaration = validatePhotoDeclaration(parsed.value);
  if (!declaration.ok) {
    return badRequest(`${declaration.field}: ${declaration.message}`, declaration.code);
  }

  const disk = await getRepository().getDiskById(diskId);
  if (!disk || disk.GSI1PK !== `MGMT#${auth.tokenHash}` || disk.deleting === true) {
    return notFound();
  }

  const fileId = randomUUID();
  const result = await fileStore().reservePhotoUpload(
    diskId,
    auth.tokenHash,
    { fileId, ...declaration.value },
    disk.publishedGeneration,
  );
  switch (result.outcome) {
    case "created": {
      const upload = await objectStore().createUploadUrl({
        diskId,
        fileId,
        sizeBytes: declaration.value.sizeBytes,
        mimeType: declaration.value.mimeType,
      });
      return created(
        {
          file: toPendingFile(result.file),
          uploadUrl: upload.url,
          uploadUrlExpiresAt: upload.expiresAt,
        },
        { noStore: true },
      );
    }
    case "stale":
      return conflict("Disk was changed elsewhere; reload and try again", "STALE_WRITE");
    case "disk-full":
      return conflict("Disk does not have room for this file", "DISK_FULL");
    case "item-limit":
      return conflict("Disk already holds the maximum number of items", "ITEM_LIMIT_REACHED");
    case "not-found":
      return notFound();
  }
}

export async function retryUploadHandler(
  event: APIGatewayProxyEvent,
  params: Record<string, string> = {},
): Promise<APIGatewayProxyResult> {
  const auth = await authenticateRequest(event);
  if (!auth.ok) return unauthorized();

  const diskId = params.diskId ?? "";
  const fileId = params.fileId ?? "";
  if (!isValidDiskId(diskId) || !isValidDiskId(fileId)) return notFound();

  const file = await fileStore().getFile(diskId, auth.tokenHash, fileId);
  if (
    !file ||
    file.type !== "photo" ||
    file.uploadStatus !== "pending" ||
    file.removedInGeneration !== undefined
  ) {
    return notFound();
  }

  const upload = await objectStore().createUploadUrl({
    diskId,
    fileId,
    sizeBytes: file.sizeBytes ?? 0,
    mimeType: file.mimeType ?? "",
  });
  return withNoStore(
    ok({
      file: toPendingFile(file),
      uploadUrl: upload.url,
      uploadUrlExpiresAt: upload.expiresAt,
    }),
  );
}

export async function listFilesHandler(
  event: APIGatewayProxyEvent,
  params: Record<string, string> = {},
): Promise<APIGatewayProxyResult> {
  const auth = await authenticateRequest(event);
  if (!auth.ok) return unauthorized();

  const diskId = params.diskId ?? "";
  if (!isValidDiskId(diskId)) return notFound();

  const listing = await fileStore().listWorkingFiles(diskId, auth.tokenHash);
  if (!listing) return notFound();

  const files = await Promise.all(listing.files.map((f) => toPublicFile(f, diskId)));
  const pendingUploads = listing.pendingUploads.map(toPublicPending);
  return withNoStore(ok({ files, pendingUploads }));
}

// --- Notes, links and removal ------------------------------------------------

/** Generation of an owned, non-deleting disk, or null (the caller answers 404). */
async function ownedGeneration(diskId: string, tokenHash: string): Promise<number | null> {
  const disk = await getRepository().getDiskById(diskId);
  if (!disk || disk.GSI1PK !== `MGMT#${tokenHash}` || disk.deleting === true) return null;
  return disk.publishedGeneration;
}

type NoteLinkContent = { text?: string; url?: string; label?: string };

function validateContent(
  type: "note" | "link",
  body: unknown,
): { ok: true; value: NoteLinkContent } | { ok: false; field: string; message: string } {
  return type === "note" ? validateNote(body) : validateLink(body);
}

export async function createFileHandler(
  event: APIGatewayProxyEvent,
  params: Record<string, string> = {},
): Promise<APIGatewayProxyResult> {
  const auth = await authenticateRequest(event);
  if (!auth.ok) return unauthorized();

  const diskId = params.diskId ?? "";
  if (!isValidDiskId(diskId)) return notFound();

  const parsed = parseRequestBody(event.body);
  if (!parsed.ok) return validationError(parsed.field, parsed.message);
  const type = (parsed.value as Record<string, unknown> | null)?.type;
  if (type !== "note" && type !== "link") {
    return validationError("type", "type must be note or link");
  }
  const content = validateContent(type, parsed.value);
  if (!content.ok) return validationError(content.field, content.message);

  const generation = await ownedGeneration(diskId, auth.tokenHash);
  if (generation === null) return notFound();

  const result = await fileStore().createNoteOrLink(
    diskId,
    auth.tokenHash,
    { fileId: randomUUID(), type, ...content.value },
    generation,
  );
  switch (result.outcome) {
    case "created":
      return created({ file: await toPublicFile(result.file, diskId) }, { noStore: true });
    case "stale":
      return conflict("Disk was changed elsewhere; reload and try again", "STALE_WRITE");
    case "disk-full":
      return conflict("Disk does not have room for this file", "DISK_FULL");
    case "item-limit":
      return conflict("Disk already holds the maximum number of items", "ITEM_LIMIT_REACHED");
    case "not-found":
      return notFound();
  }
}

export async function editFileHandler(
  event: APIGatewayProxyEvent,
  params: Record<string, string> = {},
): Promise<APIGatewayProxyResult> {
  const auth = await authenticateRequest(event);
  if (!auth.ok) return unauthorized();

  const diskId = params.diskId ?? "";
  const fileId = params.fileId ?? "";
  if (!isValidDiskId(diskId) || !isValidDiskId(fileId)) return notFound();

  const parsed = parseRequestBody(event.body);
  if (!parsed.ok) return validationError(parsed.field, parsed.message);

  const old = await fileStore().getFile(diskId, auth.tokenHash, fileId);
  if (!old || old.removedInGeneration !== undefined || (old.type !== "note" && old.type !== "link")) {
    return notFound();
  }
  // The stored type decides which fields are valid; a photo is never editable.
  const content = validateContent(old.type, parsed.value);
  if (!content.ok) return validationError(content.field, content.message);

  const generation = await ownedGeneration(diskId, auth.tokenHash);
  if (generation === null) return notFound();

  const result = await fileStore().editNoteOrLink(
    diskId,
    auth.tokenHash,
    fileId,
    { newFileId: randomUUID(), type: old.type, ...content.value },
    generation,
  );
  switch (result.outcome) {
    case "created":
      return withNoStore(ok({ file: await toPublicFile(result.file, diskId) }));
    case "stale":
      return conflict("Disk was changed elsewhere; reload and try again", "STALE_WRITE");
    case "not-found":
    case "disk-full":
    case "item-limit":
      return notFound();
  }
}

export async function removeFileHandler(
  event: APIGatewayProxyEvent,
  params: Record<string, string> = {},
): Promise<APIGatewayProxyResult> {
  const auth = await authenticateRequest(event);
  if (!auth.ok) return unauthorized();

  const diskId = params.diskId ?? "";
  const fileId = params.fileId ?? "";
  if (!isValidDiskId(diskId) || !isValidDiskId(fileId)) return notFound();

  const generation = await ownedGeneration(diskId, auth.tokenHash);
  if (generation === null) return notFound();

  const result = await fileStore().removeFile(diskId, auth.tokenHash, fileId, generation);
  switch (result.outcome) {
    case "removed":
      return withNoStore(ok({ fileId }));
    case "stale":
      return conflict("Disk was changed elsewhere; reload and try again", "STALE_WRITE");
    case "not-found":
      return notFound();
  }
}

// --- Confirmation and cancellation -----------------------------------------

const RETRY_AFTER_SECONDS = 2;
const SIGNATURE_BYTES = 16;

const pendingKeyOf = (diskId: string, fileId: string) => `uploads/pending/${diskId}/${fileId}`;
const committedKeyOf = (diskId: string, fileId: string) => `uploads/committed/${diskId}/${fileId}`;

function inProgress(): APIGatewayProxyResult {
  return conflictWithRetry(
    "Another request is working on this upload; try again shortly",
    "CONFIRMATION_IN_PROGRESS",
    RETRY_AFTER_SECONDS,
  );
}

/** Logs only the error name and a fixed label. Never keys, URLs, tokens or contents. */
function logHandlerError(err: unknown, context: string): void {
  const errorName = err instanceof Error ? err.name : "UnknownError";
  console.error(JSON.stringify({ errorName, context }));
}

async function deleteBothKeysBestEffort(diskId: string, fileId: string): Promise<void> {
  for (const key of [pendingKeyOf(diskId, fileId), committedKeyOf(diskId, fileId)]) {
    try {
      await objectStore().deleteObject(key);
    } catch (err) {
      logHandlerError(err, "deleteObject");
    }
  }
}

export async function confirmUploadHandler(
  event: APIGatewayProxyEvent,
  params: Record<string, string> = {},
): Promise<APIGatewayProxyResult> {
  const auth = await authenticateRequest(event);
  if (!auth.ok) return unauthorized();

  const diskId = params.diskId ?? "";
  const fileId = params.fileId ?? "";
  if (!isValidDiskId(diskId) || !isValidDiskId(fileId)) return notFound();

  const store = fileStore();
  const claim = await store.claimConfirmation(diskId, auth.tokenHash, fileId);
  switch (claim.outcome) {
    case "not-found":
      return notFound();
    case "lease-live":
      return inProgress();
    case "already-committed":
      // A retry after success: nothing to do and no S3 calls except the download URL.
      return withNoStore(ok({ file: await toPublicFile(claim.file, diskId) }));
    case "claimed":
      break;
  }

  const { file, leaseId } = claim;
  const pendingKey = pendingKeyOf(diskId, fileId);
  const committedKey = committedKeyOf(diskId, fileId);
  const release = () => store.releaseLeaseBestEffort(diskId, fileId, leaseId);

  try {
    let head: { sizeBytes: number; contentType: string } | null;
    try {
      head = await objectStore().headObject(pendingKey);
    } catch (err) {
      // 403 and every other error: a misconfiguration, never "upload missing".
      logHandlerError(err, "confirm.headObject");
      await release();
      return serverError();
    }
    if (head === null) {
      await release();
      return conflict("The uploaded file was not found; upload it again", "UPLOAD_NOT_FOUND");
    }

    const sizeMatches = head.sizeBytes === file.sizeBytes;
    const typeMatches = head.contentType === file.mimeType;
    let signatureMatches = false;
    if (sizeMatches && typeMatches) {
      const bytes = await objectStore().readFirstBytes(pendingKey, SIGNATURE_BYTES);
      if (bytes === null) {
        await release();
        return conflict("The uploaded file was not found; upload it again", "UPLOAD_NOT_FOUND");
      }
      signatureMatches = matchesFileSignature(file.mimeType ?? "", bytes);
    }

    if (!sizeMatches || !typeMatches || !signatureMatches) {
      const released = await store.releaseReservation(diskId, auth.tokenHash, fileId, {
        requireLeaseId: leaseId,
      });
      if (released.outcome !== "released") {
        // Nothing changed; do not touch S3 while the item may still be in use.
        return inProgress();
      }
      await deleteBothKeysBestEffort(diskId, fileId);
      return badRequest("The uploaded file does not match what was declared", "UPLOAD_INVALID");
    }

    const leaseLeft = (file.confirmLeaseUntil ?? 0) - Date.now();
    if (leaseLeft < MIN_COPY_LEASE_MS) {
      await release();
      return inProgress();
    }

    await objectStore().copyObject(pendingKey, committedKey);

    const finalized = await store.finalizeConfirmation(diskId, fileId, leaseId, committedKey);
    if (finalized.outcome === "failed") {
      // Token lost or lease expired. The copied object stays for a retry or the delete sweep.
      const current = await store.getFile(diskId, auth.tokenHash, fileId);
      return current ? inProgress() : notFound();
    }

    try {
      await objectStore().deleteObject(pendingKey);
    } catch (err) {
      logHandlerError(err, "confirm.deletePending");
    }
    const committed: FileRecord = { ...file, uploadStatus: "committed", s3Key: committedKey };
    return withNoStore(ok({ file: await toPublicFile(committed, diskId) }));
  } catch (err) {
    logHandlerError(err, "confirm");
    await release();
    return serverError();
  }
}

export async function cancelUploadHandler(
  event: APIGatewayProxyEvent,
  params: Record<string, string> = {},
): Promise<APIGatewayProxyResult> {
  const auth = await authenticateRequest(event);
  if (!auth.ok) return unauthorized();

  const diskId = params.diskId ?? "";
  const fileId = params.fileId ?? "";
  if (!isValidDiskId(diskId) || !isValidDiskId(fileId)) return notFound();

  // The store reports a missing, foreign or deleting disk as "already-gone", so check
  // ownership here to answer 404 for those.
  const disk = await getRepository().getDiskById(diskId);
  if (!disk || disk.GSI1PK !== `MGMT#${auth.tokenHash}` || disk.deleting === true) {
    return notFound();
  }

  const result = await fileStore().cancelPendingUpload(diskId, auth.tokenHash, fileId);
  switch (result.outcome) {
    case "cancelled":
      await deleteBothKeysBestEffort(diskId, fileId);
      return withNoStore(ok({ fileId }));
    case "already-gone":
      return withNoStore(ok({ fileId }));
    case "already-committed":
      return conflict("This photo is already saved to the disk; remove it instead", "ALREADY_COMMITTED");
    case "lease-live":
      return inProgress();
  }
}
