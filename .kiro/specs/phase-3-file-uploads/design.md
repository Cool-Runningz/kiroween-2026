
# Design Document: Phase 3 — File Uploads

## Overview

Phase 3 gives disks contents. A creator asks for permission to upload a photo, the browser sends the bytes straight to S3, the backend verifies what arrived and commits it, and the creator can add notes and links without S3 at all. Every file lives as its own DynamoDB item (`FILE#<fileId>`), counted against three limits on the Disk_Item: 100 items, 50 MB of working size, 10 MB per file. Deleting a disk has to clean up everything it owns, including photos that are mid-upload.

Four pieces of engineering make this more than "CRUD plus S3":

1. **A presigned URL is a one-time key the backend hands out without ever seeing the file.** The backend signs a `PUT` URL for a single S3 key and a short lifetime; the browser uses it to talk to S3 directly. This keeps file bytes out of API Gateway and Lambda (both have payload limits and per-request cost), but it means the backend cannot simply trust what the browser claims it sent — see point 2.
2. **The backend verifies the object after the fact.** `HeadObject` is a cheap call that returns an S3 object's size and content type without downloading it. Confirmation uses `HeadObject` plus a peek at the first bytes (the file signature) as the authoritative check, because enforcing the declared size and type purely through signed request headers is unproven for this stack and unverified against the local S3 stand-in (MinIO).
3. **A confirmation and a disk delete can happen at the same instant.** Confirmation does three steps — copy the object, update DynamoDB, delete the old copy — and disk delete has to be sure no object is still mid-copy when it does its final sweep. A short-lived "lease" on the file item is the coordination device: delete waits for leases to clear (never inside the Lambda — it returns a retryable response instead) and a crashed confirmation's lease simply expires.
4. **Every mutation must agree on one fact: is this disk still here.** Phase 2 made "owned by someone else" and "does not exist" look identical (404). Phase 3 adds a third reason a disk can act like it doesn't exist: it is being deleted. Every write — Phase 2's and Phase 3's — now carries that check in its own conditional expression, not as a separate read beforehand.

This document extends, and does not change, the Phase 2 pieces: the router, the Identity_Item/token scheme, the draft/published split, and Save's single conditional write (now with one more condition and one more field).

### Plain-language concepts used throughout (for a reader new to AWS)

- **Presigned URL** — a URL that embeds a cryptographic signature proving the holder was authorized, at the moment it was created, to perform one specific operation (e.g. `PUT` this exact object key) before a specific expiry time. The server that creates it (our Lambda) never transmits the file; the browser uses the URL to talk to S3 directly. Anyone holding the URL can use it until it expires — it is a bearer credential, so it is never logged and never stored in DynamoDB.
- **HeadObject** — an S3 request that returns an object's metadata (size, content type, last-modified) without transferring its body. Used here to verify an upload without downloading megabytes just to check them.
- **CopyObject** — an S3-to-S3 copy that never passes through the Lambda or the browser; S3 performs it server-side.
- **TransactWriteItems** — up to 100 DynamoDB writes applied as one all-or-nothing unit, each optionally guarded by a condition. If any condition fails, nothing is written. This is how Phase 3 makes "check a limit" and "apply the change that depends on it" atomic, so two simultaneous requests can't both pass the same check.
- **ConditionExpression** — a clause attached to a single write ("only apply this if X is true right now"), checked and applied atomically by DynamoDB itself. No window exists where two requests could both pass the check and then both write.
- **Lease** — not a DynamoDB or AWS concept; a pattern this design uses. A lease is a token plus an expiry time written onto an item, meaning "whoever holds this token, until this time, has exclusive permission to finish a specific multi-step job." If the job crashes partway, the lease simply times out — nothing needs to notice the crash or run cleanup. See Requirement 4 / Design decision 1.

---

## Architecture

```mermaid
graph TD
    Browser["Browser (Vite, :5173)\nAPI_Client + Dev_Test_Page"]
    SAMLocal["SAM Local API (:3000)"]
    Lambda["Lambda — app.ts router"]
    FilesModule["modules/files.ts\nroute handlers"]
    DisksModule["modules/disks.ts\n(extended: deleting-marker condition)"]
    FileStore["lib/fileStore.ts\nDynamoDB calls for File_Items\n+ Disk_Item counters"]
    ObjectStore["lib/objectStore.ts\nS3 interface"]
    DDBLocal["DynamoDB Local (:8000)"]
    MinIO["MinIO (:9000)\nlocal S3 stand-in"]
    S3["Amazon S3\n(deployed only)"]

    Browser -- "Backend calls: Authorization Bearer" --> SAMLocal
    Browser -- "PUT Upload_URL / GET Download_URL\n(direct, no Authorization)" --> MinIO
    Browser -- "(deployed)" --> S3
    SAMLocal --> Lambda
    Lambda --> FilesModule
    Lambda --> DisksModule
    FilesModule --> FileStore
    FilesModule --> ObjectStore
    DisksModule --> FileStore
    FileStore --> DDBLocal
    ObjectStore -- "S3_ENDPOINT (local)" --> MinIO
    ObjectStore -- "default (deployed)" --> S3
```

**Layering rule (carried over, extended):** `modules/files.ts` imports only from `lib/`. `lib/objectStore.ts` is the only module that imports `@aws-sdk/client-s3` or `@aws-sdk/s3-request-presigner`. `lib/fileStore.ts` is the only module that issues DynamoDB calls for File_Items (it also owns the Disk_Item counter fields, since every file operation touches one hot Disk_Item attribute). `modules/disks.ts` (Phase 2) is extended to add the deleting-marker condition to its existing writes, inside `lib/disksRepository.ts`; it otherwise keeps its Phase 2 shape.

---

## Components and Interfaces

### `src/lib/objectStore.ts` (new) — the only module that touches the S3 SDK

```typescript
export interface ObjectStore {
  /** Presigned PUT for uploads/pending/<diskId>/<fileId>. Signs Content-Length and
   *  Content-Type (via signableHeaders). 15-minute expiry. */
  createUploadUrl(input: {
    diskId: string; fileId: string; sizeBytes: number; mimeType: string;
  }): Promise<{ url: string; expiresAt: string }>;

  /** Presigned GET for uploads/committed/<diskId>/<fileId>, with response overrides
   *  forcing Content-Disposition and Content-Type. 5-minute expiry. */
  createDownloadUrl(input: {
    diskId: string; fileId: string; mimeType: string; fileName: string;
  }): Promise<{ url: string; expiresAt: string }>;

  /** HeadObject. Returns null on a 404 (object missing). Throws on any other error
   *  (callers distinguish "missing" from "everything else" themselves). */
  headObject(key: string): Promise<{ sizeBytes: number; contentType: string } | null>;

  /** Reads only the first N bytes of an object (an S3 ranged GET, Range: bytes=0-N),
   *  for file-signature ("magic byte") checks. Returns null on a 404. */
  readFirstBytes(key: string, byteCount: number): Promise<Buffer | null>;

  copyObject(fromKey: string, toKey: string): Promise<void>;

  /** Best-effort single delete. Resolves even if the key was already gone. */
  deleteObject(key: string): Promise<void>;

  /** Batched delete, chunked internally into groups of at most 1000 keys (the S3
   *  DeleteObjects limit). Returns the keys S3 reported as failed, if any — S3 can
   *  return 200 with a populated Errors list, so callers must check this return value
   *  rather than assume success from a non-throwing call. */
  deleteObjects(keys: string[]): Promise<{ failedKeys: string[] }>;

  /** Lists every key under a prefix, paginating internally on ContinuationToken /
   *  IsTruncated, and returns the complete key list. */
  listByPrefix(prefix: string): Promise<string[]>;
}

export function getObjectStore(): ObjectStore; // S3-backed singleton (real S3 or MinIO, by endpoint)
```

Handlers and `fileStore.ts` depend on this interface only, never on `@aws-sdk/client-s3` directly — this is what makes `Fake_Object_Store` possible for unit and property tests (Requirement 14.1).

#### Real/MinIO implementation

```typescript
import { S3Client, HeadObjectCommand, GetObjectCommand, CopyObjectCommand,
         DeleteObjectCommand, DeleteObjectsCommand, ListObjectsV2Command, NotFound } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

function makeS3Client(): S3Client {
  const endpoint = process.env.S3_ENDPOINT; // e.g. http://host.docker.internal:9000, set only for local
  return new S3Client({
    ...(endpoint ? { endpoint, forcePathStyle: true } : {}),
    // WHEN_REQUIRED (not the SDK's current default) keeps the presigned PUT free of
    // x-amz-checksum-* / x-amz-sdk-checksum-algorithm parameters — see Decision 5.
    requestChecksumCalculation: "WHEN_REQUIRED",
    responseChecksumValidation: "WHEN_REQUIRED",
  });
}
```

- **`forcePathStyle: true`** — S3 normally addresses a bucket as a subdomain (`bucket.s3.amazonaws.com`). MinIO (and most S3-compatible servers) only understands the older `host/bucket/key` form. `forcePathStyle` is set only when `S3_ENDPOINT` is set (i.e. only for local MinIO); deployed AWS S3 keeps its default virtual-hosted addressing.
- **Why the Lambda-side and signing-side endpoints differ:** the Lambda container and the browser reach MinIO at different network addresses (Requirement 14.6). A presigned URL embeds its host in the signature, so the URL has to be signed for the address the *browser* will actually call, while the Lambda's own `HeadObject`/`CopyObject`/etc. calls use the address the *Lambda container* can reach.

```typescript
function s3Client(): S3Client { /* uses S3_ENDPOINT, forcePathStyle when set */ }

function presignClient(): S3Client {
  const publicEndpoint = process.env.S3_PUBLIC_ENDPOINT; // e.g. http://localhost:9000
  return publicEndpoint
    ? new S3Client({ endpoint: publicEndpoint, forcePathStyle: true, ...checksumOptions })
    : s3Client(); // deployed: same client, default AWS endpoint
}
```

`createUploadUrl` and `createDownloadUrl` call `getSignedUrl(presignClient(), command, { expiresIn })`; every other method uses `s3Client()`. When neither `S3_ENDPOINT` nor `S3_PUBLIC_ENDPOINT` is set (deployed), both resolve to the same default-AWS-endpoint client, so deployed behavior is unaffected by this split existing (Requirement 14.7).

**`createUploadUrl` exact signing:**

```typescript
const command = new PutObjectCommand({
  Bucket: BUCKET_NAME,
  Key: `uploads/pending/${diskId}/${fileId}`,
  ContentLength: sizeBytes,
  ContentType: mimeType,
});
const url = await getSignedUrl(presignClient(), command, {
  expiresIn: 900, // 15 minutes
  signableHeaders: new Set(["content-type"]), // without this, only content-length + host sign
});
```

This matches Decided 5 and Requirement 3.10: the signed query string's `X-Amz-SignedHeaders` reads `content-length;content-type;host`, and (because of the checksum options above) carries no `x-amz-checksum-*` or `x-amz-sdk-checksum-algorithm` parameter. A unit test asserts this directly by parsing the returned URL's query string — no network call needed, since `getSignedUrl` computes the signature locally from the command and credentials.

**`createDownloadUrl` exact signing:**

```typescript
const command = new GetObjectCommand({
  Bucket: BUCKET_NAME,
  Key: `uploads/committed/${diskId}/${fileId}`,
  ResponseContentDisposition: "attachment",
  ResponseContentType: mimeType,
});
const url = await getSignedUrl(presignClient(), command, { expiresIn: 300 }); // 5 minutes
```

**`headObject` 404 vs. everything else:**

```typescript
async headObject(key) {
  try {
    const res = await s3Client().send(new HeadObjectCommand({ Bucket: BUCKET_NAME, Key: key }));
    return { sizeBytes: res.ContentLength ?? 0, contentType: res.ContentType ?? "" };
  } catch (err) {
    if (err instanceof NotFound || (err as any).$metadata?.httpStatusCode === 404) return null;
    throw err; // 403 and anything else propagate — see "HEAD 404 vs 403" below
  }
}
```

**`readFirstBytes`** issues `GetObjectCommand` with `Range: bytes=0-15` (16 bytes is enough to distinguish JPEG/PNG/WebP signatures — see Data Models) and reads the response body into a `Buffer`. A `416`/`NotFound` maps to `null`; anything else propagates, mirroring `headObject`.

**`deleteObjects`** batches the input into chunks of at most 1000 (the hard S3 `DeleteObjects` limit), sends each as one `DeleteObjectsCommand`, and inspects `response.Errors` on every batch (a `200` HTTP response can still carry per-key failures — this is explicitly not optional, per Requirement 10.12). It accumulates every failed key (from a thrown error on the whole batch, treated as every key in that batch failing, or from `Errors`) and returns them; it never throws for a partial failure, so the caller (the delete sweep) can decide what a partial failure means.

**`listByPrefix`** loops `ListObjectsV2Command` with `ContinuationToken` while `IsTruncated` is true, collecting every `Contents[].Key`.

#### Fake_Object_Store (`src/test/fakeObjectStore.ts`, new)

An in-memory `Map<string, { sizeBytes: number; contentType: string; firstBytes: Buffer }>` keyed by S3 key. Implements every method above against that map: `headObject` returns `null` for an absent key (mirroring S3's 404), `copyObject` throws if the source is absent (mirroring S3), `deleteObject`/`deleteObjects` are no-ops for absent keys (mirroring S3 — deleting something already gone is not an error), `listByPrefix` filters keys by `startsWith`. It exposes test-only helpers: `seedPendingUpload(diskId, fileId, bytes, contentType)` (so tests can simulate "the browser already PUT this object") and `forceHeadError(key, status)` (so tests can simulate a `403` distinct from a `404`, exercising Requirement 4.14). `createUploadUrl`/`createDownloadUrl` return deterministic fake URLs (e.g. `fake://upload/<diskId>/<fileId>`) with a real-looking `expiresAt`; nothing dereferences them in unit tests.

### `src/lib/fileStore.ts` (new) — the only module that writes File_Items or the counter fields

```typescript
export type FileType = "photo" | "note" | "link";

export interface FileRecord {
  PK: string; SK: string; // DISK#<diskId> / FILE#<fileId>
  fileId: string; diskId: string; type: FileType;
  addedInGeneration: number; removedInGeneration?: number;
  // photo only:
  uploadStatus?: "pending" | "committed";
  s3Key?: string; sizeBytes?: number; mimeType?: string; fileName?: string;
  confirmLeaseId?: string; confirmLeaseUntil?: number; // epoch ms
  // note only:
  text?: string;
  // link only:
  url?: string; label?: string;
}

export type ItemAddOutcome =
  | { outcome: "created"; file: FileRecord }
  | { outcome: "stale" } | { outcome: "disk-full" }
  | { outcome: "item-limit" } | { outcome: "not-found" };

export type ClaimOutcome =
  | { outcome: "claimed"; file: FileRecord; leaseId: string }
  | { outcome: "already-committed"; file: FileRecord }
  | { outcome: "lease-live" } | { outcome: "not-found" };

export type FinalizeOutcome = { outcome: "finalized" } | { outcome: "already-done" } | { outcome: "failed" };

export type ReleaseOutcome = { outcome: "released"; file: FileRecord } | { outcome: "failed" };

export type CancelOutcome =
  | { outcome: "cancelled" } | { outcome: "already-gone" }
  | { outcome: "already-committed" } | { outcome: "lease-live" };

export type RemoveOutcome = { outcome: "removed" } | { outcome: "not-found" } | { outcome: "stale" };

export interface FileStore {
  reservePhotoUpload(diskId: string, tokenHash: string, input: {
    fileId: string; fileName: string; mimeType: string; sizeBytes: number;
  }): Promise<ItemAddOutcome>;

  createNoteOrLink(diskId: string, tokenHash: string, input: {
    fileId: string; type: "note" | "link"; text?: string; url?: string; label?: string;
  }): Promise<ItemAddOutcome>;

  editNoteOrLink(diskId: string, tokenHash: string, oldFileId: string, input: {
    newFileId: string; type: "note" | "link"; text?: string; url?: string; label?: string;
  }): Promise<ItemAddOutcome | { outcome: "not-found" }>;

  claimConfirmation(diskId: string, tokenHash: string, fileId: string): Promise<ClaimOutcome>;
  finalizeConfirmation(diskId: string, fileId: string, leaseId: string, committedKey: string): Promise<FinalizeOutcome>;
  releaseLeaseBestEffort(diskId: string, fileId: string, leaseId: string): Promise<void>;

  releaseReservation(diskId: string, tokenHash: string, fileId: string, options: {
    requireLeaseId?: string; // set only on the failed-verification path
  }): Promise<ReleaseOutcome>;

  cancelPendingUpload(diskId: string, tokenHash: string, fileId: string): Promise<CancelOutcome>;

  removeFile(diskId: string, tokenHash: string, fileId: string): Promise<RemoveOutcome>;

  listWorkingFiles(diskId: string, tokenHash: string): Promise<FileRecord[] | null>; // null = not found/owner mismatch/deleting
  getFile(diskId: string, tokenHash: string, fileId: string): Promise<FileRecord | null>;

  /** Sets the Deleting_Marker; idempotent (succeeds whether already set or not). */
  startDiskDeletion(diskId: string, tokenHash: string): Promise<boolean>;
  /** Consistent-read query of every File_Item under the disk, paginated internally. */
  listAllFileItemsForDelete(diskId: string): Promise<FileRecord[]>;
  /** Deletes File_Items in BatchWriteItem chunks of 25, retrying UnprocessedItems. */
  deleteFileItems(diskId: string, fileIds: string[]): Promise<void>;
  /** Final step: deletes the Disk_Item. Only called after the sweep's final listing is clean. */
  finishDiskDeletion(diskId: string, tokenHash: string): Promise<void>;
}

export function getFileStore(): FileStore;
```

`FileStore` is the single place that knows the shape of the item-adding `TransactWriteItems`, the claim/finalize transactions, and the Disk_Item counter fields — this mirrors how `DisksRepository` is the one place that knows the Phase 2 write shapes, so `modules/files.ts` never builds a DynamoDB expression itself.

### `src/modules/files.ts` (new) — route handlers

```typescript
export async function requestUploadHandler(event, params): Promise<APIGatewayProxyResult>;      // POST /disks/{diskId}/files/uploads
export async function confirmUploadHandler(event, params): Promise<APIGatewayProxyResult>;       // POST /disks/{diskId}/files/uploads/{fileId}/confirm
export async function retryUploadHandler(event, params): Promise<APIGatewayProxyResult>;         // POST /disks/{diskId}/files/uploads/{fileId}/retry
export async function cancelUploadHandler(event, params): Promise<APIGatewayProxyResult>;        // POST /disks/{diskId}/files/uploads/{fileId}/cancel
export async function listFilesHandler(event, params): Promise<APIGatewayProxyResult>;           // GET /disks/{diskId}/files
export async function createFileHandler(event, params): Promise<APIGatewayProxyResult>;          // POST /disks/{diskId}/files  (note | link)
export async function editFileHandler(event, params): Promise<APIGatewayProxyResult>;             // PUT /disks/{diskId}/files/{fileId}  (note | link)
export async function removeFileHandler(event, params): Promise<APIGatewayProxyResult>;           // DELETE /disks/{diskId}/files/{fileId}
```

Each handler: authenticate (Phase 2's `authenticateRequest`) → validate path/body → call `FileStore`/`ObjectStore` → map the outcome to a `Response_Builder` call. None imports `@aws-sdk/*` directly.

### Routes (`src/app.ts`, extended) — Requirement 19

| Method | Template | Handler |
|---|---|---|
| `POST` | `/disks/{diskId}/files/uploads` | `requestUploadHandler` |
| `POST` | `/disks/{diskId}/files/uploads/{fileId}/confirm` | `confirmUploadHandler` |
| `POST` | `/disks/{diskId}/files/uploads/{fileId}/retry` | `retryUploadHandler` |
| `POST` | `/disks/{diskId}/files/uploads/{fileId}/cancel` | `cancelUploadHandler` |
| `GET` | `/disks/{diskId}/files` | `listFilesHandler` |
| `POST` | `/disks/{diskId}/files` | `createFileHandler` |
| `PUT` | `/disks/{diskId}/files/{fileId}` | `editFileHandler` |
| `DELETE` | `/disks/{diskId}/files/{fileId}` | `removeFileHandler` |

The existing router (`lib/router.ts`) already supports multi-segment templates with more than one `{}` placeholder — no router change is needed; `/disks/{diskId}/files/uploads/{fileId}/confirm` matches the same way `/disks/{diskId}/save` does, just with more segments.

**Request/response shapes:**

```typescript
// POST /disks/{diskId}/files/uploads
// body: { fileName: string, mimeType: string, sizeBytes: number }
// 201: { file: PublicFile, uploadUrl: string, uploadUrlExpiresAt: string }

// POST /disks/{diskId}/files/uploads/{fileId}/confirm
// body: none
// 200: { file: PublicFile }

// POST /disks/{diskId}/files/uploads/{fileId}/retry
// body: none
// 200: { file: PublicFile, uploadUrl: string, uploadUrlExpiresAt: string }

// POST /disks/{diskId}/files/uploads/{fileId}/cancel
// body: none
// 200: { fileId: string }

// GET /disks/{diskId}/files
// 200: { files: PublicFile[], pendingUploads: PublicPendingUpload[] }

// POST /disks/{diskId}/files
// body: { type: "note", text: string } | { type: "link", url: string, label: string }
// 201: { file: PublicFile }

// PUT /disks/{diskId}/files/{fileId}
// body: same shape as create, for the same type the file already has
// 200: { file: PublicFile }   // file.fileId is the NEW id — Requirement 13.7

// DELETE /disks/{diskId}/files/{fileId}
// 200: { fileId: string }
```

```typescript
export interface PublicFile {
  fileId: string;
  type: "photo" | "note" | "link";
  addedInGeneration: number;
  // photo:
  fileName?: string; sizeBytes?: number; mimeType?: string;
  uploadStatus?: "committed"; // pending photos never appear here — see Pending_Uploads_List
  downloadUrl?: string; downloadUrlExpiresAt?: string;
  // note:
  text?: string;
  // link:
  url?: string; label?: string;
}

export interface PublicPendingUpload {
  fileId: string; fileName: string; sizeBytes: number; mimeType: string;
  addedInGeneration: number;
}
```

`PublicFile`/`PublicPendingUpload` never include `PK`, `SK`, `s3Key`, `confirmLeaseId`, `confirmLeaseUntil`, or any token (Requirement 7.3, 6.12).

### Error codes (`src/lib/response.ts`, extended) — Requirement 17

```typescript
export function conflictWithRetry(message: string, code: string, retryAfterSeconds: number): APIGatewayProxyResult {
  const result = conflict(message, code);
  result.headers = { ...result.headers, "Retry-After": String(retryAfterSeconds) };
  return result;
}
```

| Code | HTTP | Meaning |
|---|---|---|
| `UNSUPPORTED_FILE_TYPE` | 400 | MIME type or extension not one of the three allowed |
| `FILE_TOO_LARGE` | 400 | declared size > 10 MB |
| `UPLOAD_INVALID` | 400 | stored object's size/type/signature disagrees with the declaration |
| `DISK_FULL` | 409 | would exceed 50 MB working size |
| `ITEM_LIMIT_REACHED` | 409 | would exceed 100 active items |
| `STALE_WRITE` | 409 | `publishedGeneration` condition failed |
| `UPLOAD_NOT_FOUND` | 409 | confirm ran but the pending object is missing (retryable by re-uploading) |
| `ALREADY_COMMITTED` | 409 | cancel arrived for an already-committed photo |
| `CONFIRMATION_IN_PROGRESS` | 409 (`Retry-After`) | confirm/cancel collided with a live lease |
| `OPERATION_IN_PROGRESS` | 409 (`Retry-After`) | DELETE blocked by a live lease or its own time budget |
| `NOT_FOUND` | 404 | unchanged from Phase 2; also used for "disk is deleting" |
| `UNAUTHORIZED` | 401 | unchanged |
| `VALIDATION_ERROR` | 400 | unchanged |
| `INTERNAL_ERROR` | 500 | unchanged |

`CONFIRMATION_IN_PROGRESS` and `OPERATION_IN_PROGRESS` always carry `Retry-After` (whole seconds); the `API_Client` reads it and exposes it to its caller (Requirement 17.5).

</text>

---

## Data Models

### Named constants (one place, `src/lib/fileConstants.ts`, new)

```typescript
export const FILE_SIZE_LIMIT_BYTES = 10 * 1024 * 1024;       // 10 MB per file
export const CAPACITY_LIMIT_BYTES = 50 * 1024 * 1024;        // 50 MB per disk (reservation cap — see Decision 4)
export const ITEM_LIMIT = 100;                                // creator-visible items per disk
export const UPLOAD_URL_TTL_SECONDS = 15 * 60;                 // 15 minutes
export const DOWNLOAD_URL_TTL_SECONDS = 5 * 60;                // 5 minutes
export const LEASE_MS = 30_000;                                // Confirmation_Lease duration
export const MIN_COPY_LEASE_MS = 15_000;                       // must remain before starting CopyObject
export const LEASE_SAFETY_MS = 5_000;                           // extra margin before cancel/delete treat a lease as dead
export const DELETE_TIME_BUDGET_MS = 6_000;                     // one DELETE invocation's working budget
export const ALLOWED_PHOTO_TYPES = {
  "image/jpeg": [".jpg", ".jpeg"],
  "image/png": [".png"],
  "image/webp": [".webp"],
} as const;
```

A unit test (`fileConstants.test.ts`) reads `backend/template.yaml`'s `Timeout: 10` with a YAML/regex parse and asserts `LEASE_MS >= 3 * timeoutSeconds * 1000`, with a comment pointing future editors at this test if the Lambda timeout ever changes (Requirement 4.3).

### File_Item

Extends the shape `tech-conventions.md` already defines, adding the three photo attributes and the two lease attributes named in the requirements' "Extension of the steering data model":

```typescript
interface FileItem {
  PK: `DISK#${string}`;
  SK: `FILE#${string}`;
  fileId: string;
  type: "photo" | "note" | "link";
  addedInGeneration: number;
  removedInGeneration?: number;

  // photo only
  uploadStatus?: "pending" | "committed";
  s3Key?: string;            // uploads/pending/<diskId>/<fileId> while pending, uploads/committed/... once committed
  sizeBytes?: number;        // the declared size, authoritative after HeadObject confirms it
  mimeType?: string;
  fileName?: string;         // display only; never used to build s3Key
  confirmLeaseId?: string;   // present only while a confirmation holds the lease
  confirmLeaseUntil?: number; // epoch ms; present only while a confirmation holds the lease

  // note only
  text?: string;

  // link only
  url?: string;
  label?: string;
}
```

**Magic-byte signatures used by the file-signature check (Requirement 4.5):**

| Type | First bytes (hex) |
|---|---|
| JPEG | `FF D8 FF` |
| PNG | `89 50 4E 47 0D 0A 1A 0A` |
| WebP | `52 49 46 46 .. .. .. .. 57 45 42 50` (`RIFF????WEBP`) |

`readFirstBytes(key, 16)` is enough to check all three (WebP's signature spans 12 bytes with a 4-byte size field in the middle that is not checked).

### Disk_Item (extended)

Adds exactly the two attributes the requirements name — no other steering field changes:

```typescript
interface DiskItem {
  // ...Phase 2 fields unchanged...
  activeItemCount?: number;  // missing = 0 (if_not_exists everywhere); creator-visible File_Items
  deleting?: boolean;         // Deleting_Marker; absent = not deleting
}
```

### Counter Transition Table (Requirement 21)

Every row is one DynamoDB write (a single `UpdateItem`, or the Disk_Item side of one `TransactWriteItems`). "Condition" is what must hold for the write to apply; "Disk_Item effect" and "File_Item effect" describe what changes if it does. A failed condition changes nothing (the whole point of a `ConditionExpression`).

| # | Operation | Condition (all must hold) | Disk_Item effect | File_Item effect |
|---|---|---|---|---|
| 1 | Create photo Reservation | `deleting` not set; `publishedGeneration = expected`; `activeItemCount` (missing→0) `< 100`; `totalWorkingSize + declaredSize <= 50 MB` | `activeItemCount += 1`; `totalWorkingSize += declaredSize`; `pendingUploadCount += 1` | new item: `uploadStatus="pending"`, `s3Key=pending/<id>`, `sizeBytes`, `mimeType`, `fileName`, `addedInGeneration = publishedGeneration+1` |
| 2 | Confirm claim | item `uploadStatus="pending"`; (`confirmLeaseUntil` absent OR `< now`); Disk_Item `deleting` not set | none | sets `confirmLeaseId=<new>`, `confirmLeaseUntil=now+LEASE_MS` |
| 3 | Confirm finalize | item `uploadStatus="pending"` AND `confirmLeaseId = <this invocation's token>` AND `confirmLeaseUntil > now` (now passed as a value) | `pendingUploadCount -= 1` | sets `uploadStatus="committed"`, `s3Key=committed/<id>`, clears `confirmLeaseId`/`confirmLeaseUntil` |
| 4 | Cancel pending | item `uploadStatus="pending"`; (no Lease_Live OR `confirmLeaseId` = caller's own token) | `pendingUploadCount -= 1`; `activeItemCount -= 1`; `totalWorkingSize -= sizeBytes` | item **deleted** |
| 5 | Failed-verification release | same as #4 (identical procedure, called with the confirming invocation's own lease token) | same as #4 | item **deleted** |
| 6 | Remove committed photo | item has no `removedInGeneration`; Disk_Item `publishedGeneration = expected`; `deleting` not set | `activeItemCount -= 1`; `totalWorkingSize -= sizeBytes` | sets `removedInGeneration = publishedGeneration+1` |
| 7 | Create note | `deleting` not set; `publishedGeneration = expected`; `activeItemCount < 100` (no size check) | `activeItemCount += 1` | new item: `type="note"`, `text`, `addedInGeneration = publishedGeneration+1` |
| 8 | Create link | same as #7 | `activeItemCount += 1` | new item: `type="link"`, `url`, `label`, `addedInGeneration = publishedGeneration+1` |
| 9 | Edit note | old item has no `removedInGeneration`; Disk_Item `publishedGeneration = expected`; `deleting` not set (no item-limit check) | `activeItemCount` **unchanged** | old item: `removedInGeneration = publishedGeneration+1`; new item created with new `fileId`, `text`, `addedInGeneration = publishedGeneration+1` |
| 10 | Edit link | same as #9 | `activeItemCount` unchanged | same as #9, with `url`/`label` |
| 11 | Remove note | same as #6, no size field | `activeItemCount -= 1` (no size change) | sets `removedInGeneration` |
| 12 | Remove link | same as #6, no size field | `activeItemCount -= 1` (no size change) | sets `removedInGeneration` |
| 13 | Disk delete | ownership; (set phase: none — always succeeds, idempotent) | sets `deleting=true` (first write); eventually the whole item is deleted | eventually every item for the disk is deleted |
| 14 | Save | `publishedGeneration = expected`; `pendingUploadCount = 0`; `deleting` not set | `publishedGeneration += 1`; `savedAt = now`; published fields `= draft`; **`totalPublishedSize = totalWorkingSize`** | none |

Rows 1, 7, 8 are the three "item-adding" operations and share one `TransactWriteItems` shape (Requirement 2.8). Rows 4/5 share one procedure (Release_Procedure, Requirement 6.3) with the only difference being which lease condition variant applies. Rows 9/10 share one procedure (the non-destructive edit, Requirement 12.6). Row 14 is Phase 2's Save with two additions: `totalPublishedSize` copy and the `deleting` condition.

**Invariants the table is meant to make checkable by inspection:**
- `activeItemCount` = count of File_Items with no `removedInGeneration` (rows 1, 4, 5, 6, 7, 8, 9/10 net zero, 11, 12 are the only rows that touch it, and each matches exactly one item entering or leaving that set).
- `pendingUploadCount` = count of File_Items with `uploadStatus="pending"` and no `removedInGeneration` (rows 1, 3, 4, 5 are the only rows that touch it).
- `totalWorkingSize` = sum of `sizeBytes` over photo File_Items with no `removedInGeneration` (rows 1, 4, 5, 6 are the only rows that touch it; note/link rows never touch it, Requirement 12.9).

---

## Lease Design (Requirement 4, Decision 1)

### Why a lease and not a simpler counter

The problem: confirmation does `HeadObject` → `CopyObject` → `UpdateItem` → `DeleteObject` (steering steps). If a disk delete runs between the copy and the update, delete can see an empty `committed/` prefix, let the confirmation finish copying into it a moment later, then fail its own DynamoDB update (because the disk is now `deleting`) — and the delete has already decided the disk is gone. The committed object becomes permanently unreachable (no lifecycle rule on `committed/`).

A disk-wide "confirmations in flight" counter was rejected (Decided 6): a crashed Lambda leaves the counter raised forever unless it too has a lease/expiry, so it doesn't remove the need for a lease — it just adds one more counter to the busy Disk_Item. The per-file lease is simpler: it lives on the item already being confirmed, and nothing besides that one confirmation's own retry, cancel, or delete ever has reason to touch it.

### The claim: one TransactWriteItems, no read-then-write

```typescript
await doc.send(new TransactWriteCommand({
  TransactItems: [
    {
      Update: {
        TableName, Key: fileKey(diskId, fileId),
        UpdateExpression: "SET confirmLeaseId = :lid, confirmLeaseUntil = :until",
        ConditionExpression:
          "uploadStatus = :pending AND (attribute_not_exists(confirmLeaseUntil) OR confirmLeaseUntil < :now)",
        ExpressionAttributeValues: { ":pending": "pending", ":lid": newLeaseId, ":until": now + LEASE_MS, ":now": now },
      },
    },
    {
      ConditionCheck: {
        TableName, Key: diskKey(diskId),
        ConditionExpression: "attribute_not_exists(deleting) OR deleting = :false",
        ExpressionAttributeValues: { ":false": false },
      },
    },
  ],
}));
```

Both items are checked and (for the first) written in one atomic unit — there is no window between "read the disk's `deleting` flag" and "write the lease" where a delete could start. `TransactWriteItems` is exactly the DynamoDB primitive for this: either both conditions hold and the lease is written, or neither write happens.

A `publishedGeneration` check is deliberately not part of the claim (Requirement 4.2) — Save is already blocked by `pendingUploadCount != 0` while any upload (including one being confirmed) is pending, so staleness on this path is a non-issue; adding a generation check here would only add a spurious failure mode.

### Finalize: what happens while deleting, and what happens if the lease already expired

Finalize is the one write Requirement 20 exempts from "reject while deleting" (besides DELETE itself):

```typescript
await doc.send(new TransactWriteCommand({
  TransactItems: [
    {
      Update: {
        TableName, Key: fileKey(diskId, fileId),
        UpdateExpression:
          "SET uploadStatus = :committed, s3Key = :committedKey REMOVE confirmLeaseId, confirmLeaseUntil",
        ConditionExpression: "uploadStatus = :pending AND confirmLeaseId = :myLeaseId AND confirmLeaseUntil > :now",
        ExpressionAttributeValues: { ":pending": "pending", ":committed": "committed", ":committedKey": key, ":myLeaseId": leaseId, ":now": nowMs }, // nowMs computed in code
      },
    },
    {
      Update: {
        TableName, Key: diskKey(diskId),
        UpdateExpression: "SET pendingUploadCount = pendingUploadCount - :one",
        ConditionExpression: "pendingUploadCount > :zero", // guards against going negative; see note below
        ExpressionAttributeValues: { ":one": 1, ":zero": 0 },
      },
    },
  ],
}));
```

Finalize deliberately carries **no** `deleting` condition on either write (Requirement 4.9) — it updates only the item already claimed by this invocation and decrements a counter; it creates nothing and copies nothing.

**Why the decrement is safe even while a disk is deleting:** the Disk_Item still exists at this point (delete removes it only after every lease has cleared and the final S3 sweep found nothing left — see the Disk Delete section), so `pendingUploadCount` on it is a real, currently-meaningful number right up until the moment delete deletes the whole item. A finalize that lands after the Disk_Item is gone fails outright (`ConditionCheckFailedException` on a key that no longer exists — not a logic bug, just "the item doesn't exist to update"), which is exactly `FinalizeOutcome: "failed"`; the caller's `409 CONFIRMATION_IN_PROGRESS` vs `404 NOT_FOUND` branching (Requirement 4.16) re-reads to decide which.

**Three "lease expired before finalize" cases, worked through explicitly:**

1. **Normal timing — finalize lands well inside the lease.** The `confirmLeaseId` condition matches; both writes succeed; the usual path.
2. **Finalize's own condition check (`confirmLeaseId = :myLeaseId`) fails because a *second* claim already took over.** This can only happen if this invocation's lease already expired (the claim's own condition requires the old lease to be absent-or-expired) — so by the time finalize runs, a newer lease, with a different ID, is now live, held by a different invocation that will itself finalize or let its own lease expire. This invocation's `finalize` returns `FinalizeOutcome: "failed"`; the handler maps this to `409 CONFIRMATION_IN_PROGRESS` if the item still exists (Requirement 4.16) — the client retries and the newer invocation (or its lease's eventual expiry) resolves things. No committed object is lost: either the newer invocation finalizes correctly (because it did its own claim→copy→finalize, including its own copy at the committed key — an idempotent overwrite), or nothing finalizes and the stray committed object from *this* invocation's abandoned copy is cleaned up by the next successful confirmation (which overwrites it), a cancel (Requirement 6.10, which checks for Lease_Live before deleting), or disk delete.
3. **The lease expired, nothing re-claimed it yet, and this invocation still tries to finalize.** The added condition `confirmLeaseUntil > :now` fails, so finalize returns `FinalizeOutcome: "failed"` even though the token still matches and nobody else touched the item. The handler treats this like case 2 (`409 CONFIRMATION_IN_PROGRESS`, retryable). The already-copied committed object is left in place for the retry (which overwrites it) or the delete sweep. This keeps finalize from committing on a lease that delete or cancel may already regard as dead (they treat a lease as dead once `LEASE_SAFETY_MS` past expiry).

### Confirmation sequence, concretely (Requirement 4)

1. **Claim** (TransactWriteItems above). Failure → read the item to classify (missing/other-owner/deleting → 404; already committed → success without touching S3, Requirement 4.10; lease live → 409 `CONFIRMATION_IN_PROGRESS`).
2. **HeadObject** on the pending key. `null` (404) → release lease best-effort, return 409 `UPLOAD_NOT_FOUND`, leave the Reservation (Requirement 4.13). Any other thrown error → release lease best-effort, return 500 `INTERNAL_ERROR`, never `UPLOAD_NOT_FOUND` (Requirement 4.14 — see "HEAD 404 vs 403" below). Size or content-type mismatch → **no release yet**, continue to step 5 (criterion 15 applies the Release_Procedure once, after both checks, not twice).
3. **readFirstBytes** (16 bytes) and compare against the declared type's signature.
4. If size, content-type, or signature disagree with the declaration: apply the Release_Procedure using this invocation's own `leaseId` (so the condition `confirmLeaseId = :myLeaseId` lets it through even though `uploadStatus` is still `"pending"`), return 400 `UPLOAD_INVALID`. No copy has happened.
5. **Lease-remaining check**: if `confirmLeaseUntil - now < MIN_COPY_LEASE_MS` (15 s), release best-effort, return 409 `CONFIRMATION_IN_PROGRESS` (retryable) without copying (Requirement 4.6).
6. **CopyObject** pending → committed.
7. **Finalize** (TransactWriteItems above). Already-committed condition failure → success, no further S3 calls (idempotent retry, Requirement 4.10). Any other failure → 409/404 per Requirement 4.16; the committed object is left in place for a later retry/cancel/delete to clean up (Requirement 4.16, 22).
8. **DeleteObject** on the pending key, best-effort; failure here still returns success to the client (Requirement 4.11).

### Timing proof — no permanent orphan in `committed/`, and the delete-safety argument (Requirement 4.19, 4.22, 10.8)

**Claim:** once disk delete's consistent-read drain check (see Disk Delete section) finds every File_Item either not Lease_Live or has no lease, no new object can ever appear under `uploads/committed/<diskId>/` afterward.

**Argument, step by step:**

1. Every `CopyObject` into `committed/` is immediately preceded, in the same invocation, by a successful **claim** that required the Disk_Item's `deleting` flag to be false at the moment of the claim (call that moment `t_claim`).
2. A Lambda invocation is hard-killed at its configured timeout (10 seconds today) by the Lambda runtime itself — this is a platform guarantee, not something the application has to enforce. So the invocation that claimed at `t_claim` is guaranteed to have stopped doing anything — including sending a `CopyObject` request — by `t_claim + 10s`.
3. `LEASE_MS` (30 s) is required by a unit test to be at least `3 ×` the configured timeout, i.e. at least 30 s when the timeout is 10 s. So the lease taken at `t_claim` does not expire before `t_claim + 30s`, which is comfortably after the invocation that holds it has already been killed.
4. A `CopyObject` *request* that was already in flight when the Lambda was killed still completes inside S3 within, practically, low seconds (S3-to-S3 copies of objects at or under 10 MB are not multi-minute operations) — well inside the remaining lease window from step 3.
5. Disk delete's drain check is a consistent read taken at some moment `t_drain`, strictly after the `deleting` flag was set (call that `t_deleting`). It proceeds to the S3 sweep only when every File_Item it reads is either not Lease_Live, meaning (by definition) `confirmLeaseUntil + LEASE_SAFETY_MS <= t_drain`.
6. Combine: any claim that could still produce a copy after `t_drain` would need `t_claim > t_deleting` (claims after that moment are rejected by the `ConditionCheck` in the claim transaction) — impossible by construction — **or** a lease taken before `t_deleting` whose `CopyObject` finishes after `t_drain`. Step 4 bounds that completion to well under `LEASE_MS` after `t_claim`; `LEASE_SAFETY_MS` is extra margin layered on top of the plain expiry so that even generous clock skew between the Lambda that claimed and the Lambda that runs the drain check cannot make the second case true.
7. Therefore every copy that could ever land in `committed/<diskId>/` for this disk finished strictly before `t_drain`, and the drain check — by only proceeding once every lease has cleared past its safety margin — is exactly the gate that proves no copy is still in flight when the final listing (described below) runs.

**Clock assumption stated explicitly (Requirement 4.18):** all lease comparisons use each Lambda invocation's own wall-clock `Date.now()`. The argument above assumes clock skew between any two Lambda invocations (and between a Lambda and the DynamoDB server that evaluates `confirmLeaseUntil < :now` using the *caller's* supplied `:now` value) is on the order of milliseconds to low seconds — far smaller than the 15 s / 5 s margins (`MIN_COPY_LEASE_MS`, `LEASE_SAFETY_MS`) layered on top of the base 20-second gap between `LEASE_MS` and the 10-second timeout. This is a standard assumption for same-region AWS infrastructure and is not independently verified by this design; it is the one timing assumption the whole lease scheme rests on.

### Cancellation and confirmation racing (Requirement 4.21, 6.9, 6.10)

| State found by cancel | Result |
|---|---|
| `uploadStatus="pending"`, no Lease_Live | Release_Procedure runs normally → success |
| `uploadStatus="pending"`, Lease_Live (another invocation's token) | `409 CONFIRMATION_IN_PROGRESS`, nothing changes, client retries |
| `uploadStatus="committed"` | `409 ALREADY_COMMITTED` (because committing only happens via finalize, which already cleared the lease — so "committed" here always means no confirmation is still running for this photo) |
| item absent | `200` success (idempotent — Requirement 6.8) |

Confirmation "wins" any race because cancel's own delete step (Release_Procedure step 1) carries the same Lease_Live condition the claim does — cancel simply cannot remove an item whose lease another invocation currently holds.
</text>

---

## Disk Delete (Requirement 10)

### Exact step order, per DELETE invocation

```
1. Set Deleting_Marker
   UpdateItem Disk_Item: SET deleting = true
   ConditionExpression: attribute_exists(PK) AND GSI1PK = :hash
   (Succeeds whether `deleting` was already true or not — plain SET, no "only if absent" guard,
    so a repeated DELETE after a crash reaches this step and it is a no-op the second time.)
   Failure -> 404 NOT_FOUND (not owned / doesn't exist), exactly Phase 2's existing delete response.

2. Drain check (consistent read, paginated)
   Query PK = DISK#<diskId>, SK begins_with FILE#, ConsistentRead: true, following
   LastEvaluatedKey until exhausted.
   For each item: Lease_Live if confirmLeaseUntil present AND confirmLeaseUntil + LEASE_SAFETY_MS > now.
   If ANY item is Lease_Live:
     -> compute retryAfterSeconds = ceil((confirmLeaseUntil + LEASE_SAFETY_MS - now) / 1000)
        over the maximum such value found
     -> return 409 OPERATION_IN_PROGRESS, Retry-After: <that value>
     -> the Deleting_Marker and all data are left exactly as they are; nothing else in this
        invocation runs. A repeated DELETE re-does the drain check from scratch.

3. Sweep S3 (only reached once step 2 found nothing Lease_Live)
   a. Collect every s3Key referenced by the File_Items read in step 2 (pending and committed keys).
   b. listByPrefix("uploads/committed/<diskId>/") and listByPrefix("uploads/pending/<diskId>/");
      union with (a) (catches S3 objects an orphaned/edited-away File_Item no longer references).
   c. deleteObjects(unionOfKeys) in batches of <= 1000, inspecting each batch's returned
      failedKeys.
      If any key failed -> return 500 INTERNAL_ERROR (or, if the time budget below is already
      exhausted, the retryable in-progress response instead); the Deleting_Marker stays set;
      the Disk_Item is NOT deleted. A repeated DELETE redoes the whole sweep (deleting an
      already-gone key is not an error, so re-running is safe).

4. Delete File_Items
   BatchWriteItem, chunks of <= 25 DeleteRequests, retrying UnprocessedItems with backoff.
   (Every key here was already read in step 2's consistent query, so this never races a
   finalize that could still be creating a NEW item — finalize only ever updates an existing
   item, never creates one, and claims are blocked by the marker set in step 1.)

5. Final committed-prefix listing
   keys = listByPrefix("uploads/committed/<diskId>/")
   If keys is non-empty:
     -> this means something was copied into committed/ after step 3's sweep ran, which the
        timing proof above says cannot happen once the drain check (step 2) passed — so this
        branch exists only as a defensive backstop (e.g. a bug, or a future change that
        violates an assumption), never expected to trigger in normal operation.
     -> deleteObjects(keys) and loop back to this same listing; if time budget is exhausted,
        return the retryable 409 OPERATION_IN_PROGRESS instead of looping further in this
        invocation.
   Only once this listing returns empty:

6. Delete Disk_Item
   DeleteItem Disk_Item, Key only (ownership was already proven in step 1; no condition needed
   beyond attribute_exists, which also can't fail here since this invocation is the one holding
   the deleting marker).
   This is the ONLY step that removes the Disk_Item. Steps 1-5 never do.
```

**Why the Disk_Item is deleted last:** while it exists, `GSI1` (the creator's disk list) and, from Phase 5 onward, `GSI2` (the sharing lookup) both keep pointing at a disk whose files are being swept — but step 1 already hid it from `GET /disks` and from every mutation (Requirement 10.2–10.3), so this is invisible to the creator. Keeping the item until the very end means a crash at any step before 6 leaves something a repeated `DELETE` can resume from; deleting it first would leave no record that this diskId was ever mid-sweep, and no ownership to re-check on a retry.

### Time-budget loop (Requirement 10.10)

Each of steps 3 and 5 is page-based (one S3 listing page / one `DeleteObjects` batch / one `BatchWriteItem` chunk at a time). Before starting the next page of work in any step, the handler checks `Date.now() - invocationStart < DELETE_TIME_BUDGET_MS` (6 s, chosen to stay comfortably under the 10 s Lambda timeout so the response itself — not just the AWS calls — has time to be written and returned). If the budget is exhausted mid-step, the handler stops after finishing the in-flight page (never mid-batch) and returns `409 OPERATION_IN_PROGRESS` with a short fixed `Retry-After` (e.g. `2`), rather than letting the Lambda itself hit its hard timeout. Every step is safe to re-run from scratch on the next invocation: re-querying File_Items is a plain read; re-listing and re-deleting S3 keys that are already gone is a no-op by S3's own semantics; re-running `BatchWriteItem` deletes on already-deleted keys is likewise a no-op.

### Idempotency and resumability summary

| Failure point | What a repeated DELETE does |
|---|---|
| Crash before step 1 | Step 1 runs normally (first attempt) |
| Crash after step 1, before step 2 | Step 1 is a no-op (already `true`); step 2 runs |
| Step 2 finds a live lease | Returns `409` immediately; later DELETE re-checks, eventually finds no live lease (the lease that blocked it has, by definition, a bounded remaining lifetime) |
| Crash mid-step-3 | Later DELETE re-collects keys (some already deleted — harmless), re-sweeps |
| Step 3 reports a failed key | Returns `500`; later DELETE retries the same keys |
| Crash mid-step-4 | Later DELETE re-queries File_Items (a diminishing set, since some were already deleted), re-deletes |
| Step 5 finds leftover keys | Deletes them, re-lists; loops until clean or budget runs out |
| Crash after step 6 | DELETE on an already-gone disk: step 1's `attribute_exists(PK)` fails -> `404`, same as Phase 2's existing "deleting twice" response |

Every step is a plain idempotent operation (conditional set, consistent read, delete-if-present, delete-if-present, delete-if-present) with no step whose repetition could corrupt state, which is what makes "just redo from the top" a correct resumption strategy rather than something needing a saved cursor.
</text>

---

## Rejecting Mutations While Deleting (Requirement 20)

### Phase 2 repository changes

`lib/disksRepository.ts`'s three conditional writes (`updateDiskDraft`, `saveDisk`, `deleteDisk`) each gain `AND (attribute_not_exists(deleting) OR deleting = :false)` in their `ConditionExpression`, with `:false` added to `ExpressionAttributeValues`. `deleteDisk`'s behavior changes more: instead of one `DeleteItem`, it becomes the six-step sweep described above (so the Phase 2 function signature changes from "returns boolean" to the richer outcome the sweep needs — this is the one Phase 2 file Phase 3 substantially rewrites, exactly as flagged as a boundary in the Phase 2 design). `updateDiskDraft` and `saveDisk` keep returning `null`/their existing outcome shapes on *any* condition failure (owner mismatch, missing disk, or now deleting) — all three continue to collapse to the same `404 NOT_FOUND` the handler already returns for "not found," so `modules/disks.ts` needs no new branch (Requirement 20.1–20.2): deleting a disk looks, to every other endpoint, identical to that disk never having existed.

This is why the condition lives on the write itself rather than being a prior read: a read-then-write (read `deleting`, decide, then write) has a gap a concurrent `DELETE` could land in between the read and the write, producing exactly the race Requirement 20.2 forbids. A single `ConditionExpression` has no such gap — DynamoDB evaluates the condition and performs the write as one atomic server-side operation.

### Phase 3 writes

Every Phase 3 write that touches the Disk_Item (Counter Transition Table rows 1–12 except claim/finalize's finalize half) carries the same `deleting` condition, folded into whatever `TransactWriteItems`/`UpdateItem` the operation already needs — no extra round trip, since the condition rides along with the write that was happening anyway.

### One-test-per-route matrix (Requirement 20.4)

| Route | Test: disk has `deleting=true` -> expected response |
|---|---|
| `PUT /disks/{diskId}` (rename/restyle draft edit) | 404 `NOT_FOUND` |
| `POST /disks/{diskId}/save` | 404 `NOT_FOUND` |
| `POST /disks/{diskId}/files/uploads` | 404 `NOT_FOUND` |
| `POST .../uploads/{fileId}/confirm` (claim step only — finalize is exempt) | 404 `NOT_FOUND` |
| `POST .../uploads/{fileId}/retry` | 404 `NOT_FOUND` |
| `POST .../uploads/{fileId}/cancel` | 404 `NOT_FOUND` |
| `DELETE /disks/{diskId}/files/{fileId}` (remove) | 404 `NOT_FOUND` |
| `POST /disks/{diskId}/files` (note create) | 404 `NOT_FOUND` |
| `POST /disks/{diskId}/files` (link create) | 404 `NOT_FOUND` |
| `PUT /disks/{diskId}/files/{fileId}` (note edit) | 404 `NOT_FOUND` |
| `PUT /disks/{diskId}/files/{fileId}` (link edit) | 404 `NOT_FOUND` |
| `DELETE /disks/{diskId}` (repeated delete) | resumes the sweep (not 404 — the one route exempted) |
| finalize for a confirmation already claimed before `deleting` was set | proceeds (the other exemption) |

---

## Atomic Capacity, Item-Count and Type Enforcement (Requirement 2)

All three limits (100 items, 50 MB working size, 10 MB per file) are checked **in the same conditional write** that applies their effect — never by a separate read followed by a decision followed by a write, because that pattern has the same race-window problem as the deleting-marker check above: two concurrent requests could both read "activeItemCount = 99," both decide "that's under 100," and both write, landing at 101.

```typescript
// reservePhotoUpload / createNoteOrLink's shared shape
await doc.send(new TransactWriteCommand({
  TransactItems: [
    {
      Update: {
        TableName, Key: diskKey(diskId),
        UpdateExpression:
          "SET activeItemCount = if_not_exists(activeItemCount, :zero) + :one" +
          (isPhoto ? ", totalWorkingSize = totalWorkingSize + :size, pendingUploadCount = pendingUploadCount + :one" : ""),
        // DynamoDB condition expressions can only compare values: no arithmetic and no
        // if_not_exists. Arithmetic is done in code (maxBefore = capacity - size) and
        // passed in as a value. if_not_exists is valid only in the UpdateExpression.
        ConditionExpression:
          "attribute_exists(PK) AND GSI1PK = :mgmt " +
          "AND (attribute_not_exists(deleting) OR deleting = :false) " +
          "AND publishedGeneration = :expectedGen " +
          "AND (attribute_not_exists(activeItemCount) OR activeItemCount < :limit)" +
          (isPhoto ? " AND totalWorkingSize <= :maxBefore" : ""),
        ExpressionAttributeValues: {
          ":mgmt": mgmtKey, ":false": false, ":zero": 0, ":one": 1, ":limit": 100, ":expectedGen": expectedGeneration,
          ...(isPhoto ? { ":size": declaredSize, ":maxBefore": CAPACITY_LIMIT_BYTES - declaredSize } : {}),
        },
      },
    },
    {
      Put: {
        TableName, Item: newFileItem,
        ConditionExpression: "attribute_not_exists(PK)", // fileId collision guard, cheap insurance
      },
    },
  ],
}));
```

On a `TransactionCanceledException`, the handler re-reads the Disk_Item (a plain `GetItem`, outside the transaction) to classify which condition failed, in the same "one extra read, failure path only" pattern Phase 2 uses for Save's `STALE_WRITE` vs `UPLOADS_IN_FLIGHT` split:

| Re-read finds | Response |
|---|---|
| Disk missing / not owned | 404 `NOT_FOUND` |
| `deleting = true` | 404 `NOT_FOUND` |
| `publishedGeneration != expected` | 409 `STALE_WRITE` |
| `activeItemCount >= 100` | 409 `ITEM_LIMIT_REACHED` |
| `totalWorkingSize + size > capacity` (photos only) | 409 `DISK_FULL` |

A disk created before Phase 3 has no `activeItemCount` attribute. The condition `attribute_not_exists(activeItemCount) OR activeItemCount < :limit` treats it as 0, and `if_not_exists(activeItemCount, :zero)` in the update starts it at 1, so no migration step is needed (Requirement 2.20). The capacity check is written as `totalWorkingSize <= :maxBefore`, where `:maxBefore` is `CAPACITY_LIMIT_BYTES - declaredSize` computed in code, because DynamoDB conditions cannot add numbers (found while implementing task 7.2 and confirmed against DynamoDB Local).

**Type/size validation happens before any of this, and before any S3 call:** `mimeType` must be exactly one of the three allowed values; the file name's extension (case-insensitive) must match that MIME type's allowed extensions; `sizeBytes` must be an integer from 1 to `FILE_SIZE_LIMIT_BYTES`. All three are checked in `modules/files.ts` before calling `fileStore.reservePhotoUpload`, so a bad type or an oversized declaration never reaches DynamoDB or S3 (Requirement 2.7).

### Why the 50 MB cap does not bound actual S3 storage (Decision 4 — stated here, not softened)

**The `Capacity_Limit` is a reservation accounting cap on `totalWorkingSize`, computed from *declared* sizes. It is not, and cannot be, an upload-time enforcement of how many bytes actually land in S3.** Three separate facts combine to make this true, and none of them is fixed by Phase 3:

1. **The declared size is what gets reserved**, checked against the cap *before* a URL is even signed. But the signed `Content-Length` header is defense in depth only (Decision 5) — nothing today proves S3 or MinIO rejects a `PUT` body whose actual length differs from the signed value.
2. **A browser can therefore stream more bytes than it declared into the presigned URL.** A single presigned `PUT` can in principle carry up to 5 GB on real S3 (S3's own single-`PUT` limit), regardless of what the signed `Content-Length` said, if the server does not enforce the signature's length claim.
3. **The 100-item limit bounds the *count* of simultaneously-pending reservations, not their size.** 100 pending photo reservations, each claiming a modest declared size that sums to under 50 MB on paper, could in the worst case each actually deliver up to 5 GB — the item-count cap and the size cap are both accounting limits on the same untrusted declared numbers, and neither constrains the real byte count an uncooperative or buggy client sends.

**What actually stops an oversized object from counting as part of the disk:** `HeadObject` at confirmation compares the *stored* size against the *declared* `sizeBytes`; any mismatch fails verification (`400 UPLOAD_INVALID`), the Reservation is released, and the object is never promoted to `committed/` (Decided 5, Requirement 2.17). So an oversized object can exist, temporarily, under `uploads/pending/<diskId>/` — using real S3 storage and costing real (if small) money — without ever becoming a counted, committed file.

**Cost exposure and mitigations, named explicitly rather than minimized:**
- **Bounded by URL lifetime:** a presigned upload URL is valid for only 15 minutes; after that, no further bytes can be sent to that key through that URL.
- **Bounded to one reservation per URL:** each Upload_Request creates exactly one pending File_Item and one URL; a client cannot reuse a confirmed or cancelled URL to stream more data under the same key (confirmation/cancel/release remove or replace the item; `retry` issues a fresh URL for the same key, which is the same exposure window renewed, not compounded).
- **Bounded by the 100-item cap on concurrently open reservations.**
- **Gated by the Management_Token:** obtaining an Upload_URL at all requires an authenticated, owned disk — this is not an open, unauthenticated upload endpoint.
- **Cleaned up by the 7-day lifecycle rule** on `uploads/pending/`, which removes any object — oversized or not — that was never confirmed.

**No requirement, test, or piece of documentation produced by this design may describe the system as "limited to 50 MB of actual storage."** The 50 MB figure describes the creator-facing capacity meter and the reservation accounting it is built from, nothing about physical bytes an adversarial or malfunctioning client could place in `uploads/pending/`.

---

## HEAD 404 vs 403, and why 403 is never treated as "missing" (Requirement 4.14, Finding)

S3's behavior for `HeadObject` on a nonexistent key depends on whether the caller has `s3:ListBucket`: with it, S3 answers plain `404`; without it, S3 answers `403` for a missing key — indistinguishable from "you don't have permission to read an object that does exist." `template.yaml`'s `S3CrudPolicy` SAM policy template already includes `s3:ListBucket` alongside the object actions, so a deployed Lambda gets `404` for a missing key with no IAM change needed. `objectStore.headObject` therefore maps a `404`-status error to `null` and **re-throws everything else, including `403`**, so a confirmation handler that sees `403` goes to the generic `500 INTERNAL_ERROR` path, never `UPLOAD_NOT_FOUND` — a `403` means something is mis-configured (wrong bucket policy, wrong credentials, wrong MinIO access key), and silently treating it as "upload missing, please retry" would hide that misconfiguration behind a message that tells the creator to do something that cannot fix it. MinIO's IAM/policy model differs enough from AWS S3's that this exact mapping (`404` for missing-with-list-permission) needs to be re-verified against the local MinIO run (Requirement 14.9) — it is not assumed correct just because it is correct on deployed AWS.

---

## Signed Download URLs and the Preview Conflict (Requirement 8)

`createDownloadUrl` sets `ResponseContentDisposition: "attachment"` on every signed `GET`, matching the steering rule that a download must never be served in a way a browser could execute as HTML/script. This creates a tension with the Dev_Test_Page wanting an `<img>` preview: browsers generally still *render* an `attachment`-disposition response when it's requested as an `<img src>` (the disposition header governs how a top-level navigation/download is handled, not how an image decode request is treated) — this is the common case across Chrome/Firefox, but it is not part of the HTTP or Fetch spec and is listed in "Unresolved Issues" below as something only an actual browser check against MinIO can settle for this project's exact combination of browser and MinIO response headers (Requirement 8.8). If the local check finds a browser that refuses to render it, the fallback (not built unless the check fails) would be a second response-override variant with `inline` disposition used only for the `<img>` preview path, keeping `attachment` as the default for an explicit "download" action.

---

## Save Change (Requirement 5)

Save's `UpdateItem` (Phase 2) gains exactly one more `SET` clause and one more `ConditionExpression` term — still a single write, still touching no File_Item:

```
UpdateItem Disk_Item
  SET #name = draft.#name, creatorLabel = draft.creatorLabel, colors = draft.colors,
      labelStyle = draft.labelStyle, publishedGeneration = publishedGeneration + :one,
      savedAt = :now, totalPublishedSize = totalWorkingSize
  ConditionExpression: attribute_exists(PK) AND GSI1PK = :hash
                        AND publishedGeneration = :expected AND pendingUploadCount = :zero
                        AND (attribute_not_exists(deleting) OR deleting = :false)
```

`totalPublishedSize = totalWorkingSize` is another same-item attribute-to-attribute copy, the same DynamoDB capability Phase 2's `colors = draft.colors` already relies on. Because this condition still requires `pendingUploadCount = 0`, `totalWorkingSize` at the moment of Save already excludes every pending reservation — so what gets published as `totalPublishedSize` is exactly the size of the committed, creator-visible photos plus nothing (notes/links never contribute to either size field, Requirement 12.9).

---

## Pending Uploads List (Requirement 6.11, Decision/Assumption 6)

`GET /disks/{diskId}/files` returns two arrays: `files` (the Working_View — committed photos, notes, links, none with `removedInGeneration`) and `pendingUploads` (every photo File_Item with `uploadStatus="pending"` and no `removedInGeneration`, mapped to the narrower `PublicPendingUpload` shape that omits `s3Key`/lease fields/any URL). This lets a creator who reloaded mid-upload see an abandoned upload and retry or cancel it, rather than being stuck with a disk that can never Save because `pendingUploadCount` stays above zero with no visible way to clear it.

`listWorkingFiles` is one `Query` on `PK = DISK#<diskId>`, `SK` begins_with `FILE#`, consistent read, partitioning the results client-side (in `fileStore.ts`) into the two arrays by `uploadStatus`/`removedInGeneration` rather than two separate queries — DynamoDB has no server-side filter that avoids reading the excluded items anyway, so a single query is strictly cheaper. Each committed photo in `files` gets a fresh `downloadUrl`/`downloadUrlExpiresAt` from `objectStore.createDownloadUrl` on every list call (Requirement 8.6) — URLs are never cached in DynamoDB (Requirement 1.11, 11.1).
</text>

---

## Presigned PUT, Kept Provisionally (Decision 5, Requirement 3)

### What is signed, and what is verified where

| Header | Signed? | Enforced by S3/MinIO? | Authoritative check |
|---|---|---|---|
| `Content-Length` | Yes, by default (part of the base signature) | Unverified for this stack/MinIO version — see below | `HeadObject` size comparison at confirmation |
| `Content-Type` | Yes, but only because `createUploadUrl` passes `signableHeaders: new Set(["content-type"])` — without it, the presigner treats `Content-Type` as unsignable and silently omits it | Unverified | `HeadObject` content-type comparison, plus the first-bytes signature check |
| `x-amz-checksum-*` / `x-amz-sdk-checksum-algorithm` | Deliberately **absent** — `requestChecksumCalculation`/`responseChecksumValidation` set to `"WHEN_REQUIRED"` suppress the SDK's newer default of always adding a checksum parameter, which (per Requirement 3.8) can otherwise make a plain browser `PUT` (which doesn't compute or send that checksum) fail signature validation | N/A — the whole point is these parameters are not present to be enforced | N/A |

**Why this is "provisional," not settled:** nothing in this design claims S3 or MinIO rejects a `PUT` whose body disagrees with its signed `Content-Length` or `Content-Type` — that claim can only be made true by running the scripted test described below and recording the result (Requirement 14.14). Until then, every piece of documentation in this spec treats the signed headers as defense in depth and treats `HeadObject` as the only check anything relies on (Decided 5).

### The scripted MinIO test (how, not the result — the result is recorded in `docs/build-journal.md`, not edited here)

A script (e.g. `backend/scripts/check-upload-enforcement.sh`, or a vitest integration test gated behind an env var so it only runs when MinIO is up) performs, against the running local MinIO:

1. Sign an upload URL for a declared size of, say, 1024 bytes.
2. `PUT` a body of a different length (e.g. 2048 bytes) to that URL and record whether MinIO's response is a success or a signature-mismatch error.
3. Sign a second upload URL with `Content-Type: image/png`, `PUT` a body with a `Content-Type: image/jpeg` header instead, and record the result.
4. Record the exact MinIO image tag in use (pinned explicitly in `docker-compose.yml` or the run command — not `latest`; see "MinIO Setup" below for why a pin matters right now).

The script's output (pass/fail for each of the two checks, plus the image tag) is written into `docs/build-journal.md` by hand after the run, as a dated entry, the same way other Phase 1/2 findings were recorded there — this design does not pre-write that entry, because the result is not yet known. Requirement 14.15 is explicit: until both this local check and the later real-S3 check pass, nothing in the system relies on upload-time enforcement; `HeadObject` remains the sole authority regardless of what this script finds.

### The fallback that was rejected for now, sketched

If the scripted check (or the later real-S3 check) shows signed-header enforcement is not reliable and a hard guarantee becomes necessary, the fallback is **presigned POST with a `content-length-range` condition**:

- Adds the `@aws-sdk/s3-presigned-post` dependency (not currently installed).
- The browser sends a multipart form POST instead of a raw `PUT` — `API_Client`'s upload function would need a second code path (building `FormData` instead of setting a request body), and its progress-reporting approach (currently `XMLHttpRequest.upload.onprogress`, which works the same way for a POST) does not need to change.
- CORS rules need `POST` (already allowed) and the multipart `Content-Type: multipart/form-data; boundary=...` the browser sets itself (would need adding to the bucket's `AllowedHeaders`, which is currently `["*"]`, so no change needed there specifically).
- `content-length-range` only enforces a *range* (e.g. 1 to 10,485,760 bytes) — it still would not catch a client that reserved 1 KB and sent exactly 10,485,760 bytes of garbage; `HeadObject`'s *exact*-size-against-*declared*-size comparison would remain the authoritative check regardless. The gain would be narrowing the pending-storage exposure window described in the capacity section from "up to 5 GB" to "up to the per-file 10 MB cap," not eliminating the need for `HeadObject` verification.
- Not built now, because Decided 5 keeps presigned `PUT` provisionally and no verification has yet shown it insufficient.

---

## `template.yaml` Changes (Requirement 14.4–14.5)

Exactly one parameter/variable pair is added, following the existing `DynamoDbEndpoint` pattern:

```yaml
Parameters:
  S3Endpoint:
    Type: String
    Default: ""
    Description: S3 endpoint override for the Lambda's own S3 calls (local MinIO only). Leave empty when deployed.
  S3PublicEndpoint:
    Type: String
    Default: ""
    Description: S3 endpoint used when SIGNING urls for the browser (local MinIO only, reached as localhost rather than host.docker.internal). Leave empty when deployed.

Globals:
  Function:
    Environment:
      Variables:
        # ...existing TABLE_NAME, BUCKET_NAME, ALLOWED_ORIGIN, DYNAMODB_ENDPOINT...
        S3_ENDPOINT: !Ref S3Endpoint
        S3_PUBLIC_ENDPOINT: !Ref S3PublicEndpoint
```

No other `template.yaml` change is made or expected (Requirement 14.5) — the existing `S3CrudPolicy` already grants `PutObject`/`GetObject`/`DeleteObject`/`ListBucket` on the one bucket, which covers every `ObjectStore` operation Phase 3 adds (`HeadObject` and `CopyObject` are covered by the same policy's object-read/write actions; no new IAM statement is needed, matching the "Finding: IAM and HEAD behavior" already recorded in the requirements). `backend/env.json.example` gains the two new keys under `FloppygramFunction`, following the same shape `DYNAMODB_ENDPOINT` already uses.

---

## MinIO Setup (Requirement 14.8, with the Docker-image caveat)

**A caveat that affects this whole section:** MinIO's Community Edition Docker distribution has recently become unreliable to depend on by a floating tag — reporting from late 2025 onward describes the `minio/minio` Docker Hub image being deprecated/removed from Docker Hub for the community line, with MinIO steering users toward a commercial product (AIStor) for new images; mirrors and rebuilds of the last published community tag exist on other registries, but none of this was true when MinIO was originally chosen as the local S3 stand-in. **This design still names MinIO as Decided 1's local S3 stand-in** (changing that decision is out of scope for this document), but the implementation task should pin an explicit, already-pulled-and-verified image tag or digest (not `latest`, and not a bare `minio/minio` reference assumed to resolve) and record exactly which tag/registry worked, in `docs/build-journal.md`, the same way the scripted-test result above is recorded. If no working MinIO image can be pulled at implementation time, this is listed under "Unresolved Issues" below, because it would force a reconsideration of Decided 1 that this design is not positioned to make unilaterally.

**A second caveat specific to CORS:** MinIO's Community Edition does not support per-bucket S3-style `PutBucketCors` — it answers `NotImplemented` for that API call. CORS on MinIO Community is configured **server-wide**, via the `MINIO_API_CORS_ALLOW_ORIGIN` environment variable (a comma-separated origin list, or `*`), not through a bucket-level XML configuration the way the real `FloppygramBucket`'s `CorsConfiguration` in `template.yaml` works. This is a real divergence between the local stand-in and the deployed target, not a gap in this design — it means the local MinIO CORS setup is "set one server-wide env var to include `http://localhost:5173`," while the deployed S3 bucket keeps its existing per-bucket `CorsRules`. Requirement 14.9's instruction to record any difference found between MinIO and real S3 behavior applies here directly.

**Setup steps:**

1. Run MinIO with a pinned image/digest, publishing the API port (`9000`) and exposing credentials via `MINIO_ROOT_USER`/`MINIO_ROOT_PASSWORD` env vars (or the newer access/secret-key equivalents the pinned version uses), and `MINIO_API_CORS_ALLOW_ORIGIN=http://localhost:5173`.
2. Create the bucket (`floppygram-local-bucket`, matching `env.json.example`'s `BUCKET_NAME`) using the MinIO client (`mc mb`) or the AWS SDK's `CreateBucketCommand` against the MinIO endpoint — a one-time local setup step, not part of the Lambda's runtime path.
3. Configure the pending-prefix lifecycle rule's local equivalent: `mc ilm add --expiry-days 7 --prefix "uploads/pending/" local/floppygram-local-bucket` (MinIO Community does support S3 Lifecycle rules, unlike bucket CORS) — no rule on `uploads/committed/`.
4. Set `S3_ENDPOINT=http://host.docker.internal:9000` (the SAM-Local-container-to-host path, matching the existing `DYNAMODB_ENDPOINT` pattern already in `env.json.example`) and `S3_PUBLIC_ENDPOINT=http://localhost:9000` (the browser-to-host path) in `backend/env.json`.
5. `backend/env.json.example` gets the two new keys committed with placeholder/local values, following the existing convention.

---

## Dev_Test_Page Extension (Requirement 15)

The existing `frontend/src/dev/DisksDevTestPage.tsx` (Phase 2, dev-only, plain styling) gains a files section per selected disk, reusing the same token `useState` the page already holds:

- **File picker:** a native `<input type="file" accept="image/jpeg,image/png,image/webp">` with a visible `<label>` — no drag-and-drop target (Requirement 15.1, matching the design-language MVP scope decision that drag-and-drop/`react-rnd` stay deferred).
- **Upload flow:** selecting a file calls `requestUpload` (gets back `{ file, uploadUrl, uploadUrlExpiresAt }`), then the API_Client's upload function (`XMLHttpRequest` chosen over `fetch` specifically because `XHR` exposes `upload.onprogress`, which `fetch` does not — this is the one place the client needs byte-level progress), reporting `loaded / total` into a `<progress value=... max="1">` with an accessible name built from the file name (Requirement 15.2), then calls `confirmUpload`. Failure at any stage surfaces a retry button (calls `retryUpload`, then re-attempts the same PUT) and a cancel button (calls `cancelUpload`), each a native `<button>` whose accessible name includes the file name (Requirement 15.4).
- **Live region:** one `aria-live="polite"` element announces "Uploading <name>… 42%", "Uploaded <name>", "Upload failed: <code>", capacity/item-limit/type errors, note/link added/edited/removed, and disk-delete progress (Requirement 15.3).
- **Previews:** committed photos render as `<img src={downloadUrl} alt={fileName}>` (Requirement 15.5); the download URL is held in component state only, refreshed on each list reload, never written to `localStorage` or logged.
- **Counters:** `pendingUploadCount`, `totalWorkingSize`, the 50 MB `Capacity_Limit`, `activeItemCount`, and the 100-item `Item_Limit` are shown as plain numbers (Requirement 15.6), read straight from the list response.
- **Error display:** a `role="alert"` region shows the most recent rejection's message/code (Requirement 15.7), separate from the general live region so a screen reader treats rejections with alert-level urgency.
- **Notes and links:** a labeled textarea + "Add note" button; a labeled URL input + labeled label input + "Add link" button; each existing note/link renders with an "Edit" button (opens the same form pre-filled, submits to `editFileHandler`) and a "Remove" button (Requirement 15.11).
- Rendered only under `import.meta.env.DEV`, as in Phase 2 (Requirement 15.8); no retro styling, no gallery grid (Requirement 15.9); every control is a native, keyboard-operable element with visible focus — no custom widgets that would need extra keyboard wiring (Requirement 15.10).

### `frontend/src/api/files.ts` (new) — Requirement 13

```typescript
export function requestUpload(diskId: string, input: { fileName: string; mimeType: string; sizeBytes: number }, token: string):
  Promise<{ file: PublicFile; uploadUrl: string; uploadUrlExpiresAt: string }>;

export function uploadToUrl(uploadUrl: string, file: File, onProgress: (fraction: number) => void): Promise<void>;
// Implemented with XMLHttpRequest (not fetch) specifically for upload.onprogress.
// Throws a distinct UploadTransferError (not ApiError) on network failure or non-2xx from S3,
// since this call never goes through the Backend's response shape at all.

export function confirmUpload(diskId: string, fileId: string, token: string): Promise<{ file: PublicFile }>;
export function retryUpload(diskId: string, fileId: string, token: string): Promise<{ file: PublicFile; uploadUrl: string; uploadUrlExpiresAt: string }>;
export function cancelUpload(diskId: string, fileId: string, token: string): Promise<{ fileId: string }>;
export function listFiles(diskId: string, token: string): Promise<{ files: PublicFile[]; pendingUploads: PublicPendingUpload[] }>;
export function addNote(diskId: string, text: string, token: string): Promise<{ file: PublicFile }>;
export function addLink(diskId: string, url: string, label: string, token: string): Promise<{ file: PublicFile }>;
export function editNoteOrLink(diskId: string, fileId: string, input: { type: "note"; text: string } | { type: "link"; url: string; label: string }, token: string): Promise<{ file: PublicFile }>;
export function removeFile(diskId: string, fileId: string, token: string): Promise<{ fileId: string }>;
```

Every function routes the Management_Token through the existing `request()` helper's `token` option (`Authorization: Bearer`), never into a URL (Requirement 13.2). `uploadToUrl` is the one function in this module that does **not** call `request()` — it talks to S3/MinIO directly and sends no `Authorization` header at all (Requirement 3.6), which a unit test confirms by inspecting the `XMLHttpRequest` mock's set headers.

---

## Phase 4 / Phase 5 Boundary Notes

- **Phase 4** builds the desk UI (Polaroids, letters, luggage tags) on top of `frontend/src/api/files.ts`; the Dev_Test_Page's upload state machine (request → transfer → confirm → retry/cancel) is reusable logic, but its markup is explicitly not reused — Phase 4 has its own tactile-object components per `design-language.md`.
- **Phase 5** adds the recipient-facing read path (`addedInGeneration <= publishedGeneration AND (removedInGeneration absent OR removedInGeneration > publishedGeneration)`), `GSI2PK`, and share-link revocation. Phase 3 writes the generation fields that filter will read but implements no recipient endpoint and no `GSI2PK` write (Requirement 7.8). The Counter Transition Table's `addedInGeneration`/`removedInGeneration` columns are exactly the fields Phase 5's filter will use — unit tests reference the filter logic only as a same-file test helper, never as a shipped endpoint (Requirement 16.4).

---

## Logging Rules (Requirement 11)

Extending Phase 2's existing rules verbatim: `app.ts`'s catch-all still logs only `error.name`. `fileStore.ts` and `objectStore.ts` catch SDK errors and log `{ errorName, context }` only, exactly like `disksRepository.ts`. Explicitly never logged, under any log level or outcome: `Authorization` header values, raw management tokens, any Upload_URL or Download_URL (full or as query-string fragments), file bytes, file names are logged only as part of the generic error-context label (e.g. `"reservePhotoUpload"`), never interpolated with the actual submitted `fileName` or `mimeType` value, note text, or link URLs/labels. The local journey script explicitly greps SAM Local's console output for signed-URL query-string markers (`X-Amz-Signature=`) in addition to Phase 2's existing token grep (Requirement 14.11).

---

## Note and Link Transactions (Requirement 12)

Create (rows 7/8 of the Counter Transition Table) reuses the exact same `TransactWriteItems` shape as the photo Reservation (Requirement 2.8), with the photo-only `totalWorkingSize`/`pendingUploadCount` clauses omitted — this is why `reservePhotoUpload` and `createNoteOrLink` are described as sharing one shape above rather than being two unrelated code paths.

Edit (rows 9/10) is the non-destructive pattern `tech-conventions.md` already specifies, built as one `TransactWriteItems`:

```
TransactWriteItems
  1. Update old File_Item: SET removedInGeneration = :newGen
     ConditionExpression: attribute_not_exists(removedInGeneration)
  2. Put new File_Item: { fileId: <new uuid>, type, <content>, addedInGeneration: :newGen }
     ConditionExpression: attribute_not_exists(PK)
  3. ConditionCheck Disk_Item: publishedGeneration = :expectedGen AND attribute_not_exists(deleting) (or deleting = false)
```

No item-limit check — `activeItemCount` nets to zero (one item leaves the active set, one enters), so a disk already at exactly 100 items can still edit a note or link (Requirement 12.7). The response returns the **new** `fileId` (Requirement 12.3, 13.7); a caller that kept the old `fileId` around and tries to edit it again gets `404 NOT_FOUND` (it now has `removedInGeneration` set), matching Requirement 9.3's "already-removed item" rule, which this reuses rather than duplicating.

Validation: notes trim to 1–10,000 characters; links require a syntactically valid `http`/`https` URL (checked with the platform `URL` constructor plus a protocol allowlist, rejecting e.g. `javascript:` and `file:` with `VALIDATION_ERROR`) of at most 2,048 characters, and a label trimming to 1–100 characters. Note/link bodies are stored and returned as plain strings; nothing in the Backend parses or renders them as HTML/Markdown (Requirement 12.11).
</text>

---

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system — essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

These properties exercise `fileStore.ts` and `modules/files.ts` against `Fake_Repository`/`Fake_Object_Store` — no DynamoDB Local, MinIO, or network calls are needed to run them. PBT applies strongly here because the core of Phase 3 is counter bookkeeping and a lease state machine under random orderings, exactly the class of problem property tests expose that example tests do not.

### Property 1: Counters always equal their defining sets

For any sequence of operations (create photo reservation, confirm claim, confirm finalize, cancel pending, failed-verification release, remove committed photo, create note, create link, edit note, edit link, remove note, remove link) applied in any order to one disk, after every operation: `activeItemCount` equals the number of File_Items with no `removedInGeneration`; `pendingUploadCount` equals the number of File_Items with `uploadStatus = "pending"` and no `removedInGeneration`; `totalWorkingSize` equals the sum of `sizeBytes` over photo File_Items with no `removedInGeneration`. None of the three ever goes negative, `activeItemCount` never exceeds 100, and `totalWorkingSize` never exceeds the Capacity_Limit.

**Validates: Requirements 2.15, 5.1, 5.2, 5.3, 5.11, 9.1, 9.4, 12.7, 12.9, 21.3**

### Property 2: A failed condition changes nothing

For any disk/file state and any operation whose documented condition does not hold (stale generation, item limit reached, capacity exceeded, disk deleting, item already removed, lease held by another invocation), the operation returns the documented error and the stored disk and file state (every counter, every field) is byte-for-byte identical to before the attempt.

**Validates: Requirements 2.11, 2.12, 2.13, 2.14, 4.12, 6.5, 9.3, 9.7, 12.12, 21.4**

### Property 3: Repeating confirmation or cancellation is the same as doing it once

For any Photo_Item and any number of repeated Upload_Confirmation calls after the first succeeds, `pendingUploadCount` and `totalWorkingSize` are identical to after a single successful confirmation, and no additional S3 call is made. For any Photo_Item and any number of repeated cancellations after the first succeeds, the counters are identical to after a single successful cancellation, and every later cancellation returns success without changing anything.

**Validates: Requirements 4.10, 6.6, 6.8**

### Property 4: Exactly one lease is ever live for a given file

For any sequence of claim attempts against one Photo_Item, with or without an intervening successful finalize or a simulated lease expiry, at most one claim holds a non-expired lease at any simulated point in time; a second claim attempted while a lease is live always fails with `lease-live`, and a claim attempted after the held lease's `confirmLeaseUntil` has passed always succeeds and invalidates the previous lease holder's ability to finalize (its `confirmLeaseId` no longer matches).

**Validates: Requirements 4.2, 4.16, 4.21**

### Property 5: Verification failure always releases the reservation and leaves nothing committed

For any Photo_Item whose stored object (in the Fake_Object_Store) has a size, content type, or first-byte signature that disagrees with its declared values, confirming it returns `UPLOAD_INVALID`, the Release_Procedure removes the File_Item and decrements every counter the Reservation had raised, and no object exists under the committed key for that `fileId` afterward.

**Validates: Requirements 2.17, 4.4, 4.5, 4.15**

### Property 6: Type and size declarations outside the documented bounds are always rejected before any S3 or DynamoDB effect

For any declared MIME type outside the three allowed values, any file name extension inconsistent with the declared type, or any declared size outside 1 to the File_Size_Limit, an Upload_Request is rejected with the documented code and no File_Item is created, no counter changes, and no Upload_URL is signed.

**Validates: Requirements 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 2.7**

### Property 7: The Working_View and Pending_Uploads_List are exactly the filtered sets the generation rule defines

For any set of File_Items (random types, `addedInGeneration`/`removedInGeneration` values, `uploadStatus`) and any `publishedGeneration`, the files returned to the creator are exactly those with no `removedInGeneration` and (for photos) `uploadStatus = "committed"`; the pending-uploads list is exactly those with `uploadStatus = "pending"` and no `removedInGeneration`; neither list contains `PK`, `SK`, `s3Key`, `confirmLeaseId`, or `confirmLeaseUntil`. Save never changes any File_Item in this set.

**Validates: Requirements 7.1, 7.3, 7.4, 6.11, 6.12, 7.8**

### Property 8: Every Phase 2 and Phase 3 mutation is rejected identically while a disk is deleting

For any disk with the Deleting_Marker set and any of the thirteen mutation operations listed in the one-test-per-route matrix (excluding DELETE itself and a confirmation finalize for a lease already claimed before the marker was set), the operation returns `404 NOT_FOUND`, and the stored disk and file state is unchanged.

**Validates: Requirements 20.1, 20.2, 20.3**

### Property 9: Non-destructive edit preserves `activeItemCount` and never fails on the item limit

For any disk at any `activeItemCount` (including exactly 100) and any existing note or link with no `removedInGeneration`, editing it succeeds (given a matching generation and a non-deleting disk), leaves `activeItemCount` unchanged, sets `removedInGeneration` on the old item, creates a new item with a new `fileId` and the submitted content, and a subsequent edit attempt using the old `fileId` fails with `NOT_FOUND`.

**Validates: Requirements 12.6, 12.7, 12.3, 13.7**

### Property 10: Validation accepts exactly the inputs within the documented bounds

For any generated note text, link URL, link label, file name, and declared MIME type/size, the corresponding validator accepts the input if and only if it falls within the documented bounds (note text 1–10,000 trimmed characters; link URL a syntactically valid `http`/`https` URL of at most 2,048 characters; link label 1–100 trimmed characters; file name extension consistent with the declared MIME type; declared size 1 to the File_Size_Limit).

**Validates: Requirements 2.1, 2.2, 2.3, 12.3, 12.4, 12.5**

### Redundancy Review

- A separate "remove decreases counters correctly" property and a separate "cancel decreases counters correctly" property would both be instances of Property 1 (the counter-equals-defining-set invariant already covers every operation that touches a counter) — folded in rather than kept as their own properties.
- "Confirmation succeeding sets `uploadStatus = committed`" and "cancellation succeeding deletes the item" are specific outcomes already implied by Property 1 holding after those operations (the defining sets could not match unless the underlying field changes happened) — not restated as separate properties.
- A property stating "edit decrements then increments `activeItemCount`, netting to zero" would be subsumed by Property 9's direct "leaves `activeItemCount` unchanged" statement, which is the comprehensive version.
- The lease exclusivity property (Property 4) and a hypothetical separate "second claim during a live lease fails" property are the same claim; the second is folded into Property 4's statement rather than kept separate.
- Type/extension/size rejection (Property 6) and the general validation-bounds property (Property 10) were kept distinct rather than merged: Property 6 is specifically about the photo-upload path's effect on *system state* (no File_Item, no counter change, no signed URL), while Property 10 is about the *validators themselves* accepting/rejecting independent of any state effect — different code paths, worth testing independently (validators are also used by note/link, which have no S3/counter interaction to verify).

---

## Error Handling

| Scenario | Status | `code` |
|---|---|---|
| Unsupported MIME type or mismatched extension | 400 | `UNSUPPORTED_FILE_TYPE` |
| Declared size above 10 MB | 400 | `FILE_TOO_LARGE` |
| Declared size not a positive integer, or note/link/field out of bounds | 400 | `VALIDATION_ERROR` |
| Stored object disagrees with its declaration at confirmation | 400 | `UPLOAD_INVALID` |
| Would exceed 50 MB working size | 409 | `DISK_FULL` |
| Would exceed 100 active items | 409 | `ITEM_LIMIT_REACHED` |
| `publishedGeneration` condition failed (add, remove, edit) | 409 | `STALE_WRITE` |
| Confirmation's `HeadObject` found no pending object | 409 | `UPLOAD_NOT_FOUND` |
| Cancel arrived for an already-committed photo | 409 | `ALREADY_COMMITTED` |
| Confirm/cancel collided with another invocation's live lease | 409 (`Retry-After`) | `CONFIRMATION_IN_PROGRESS` |
| DELETE blocked by a live lease or its own time budget | 409 (`Retry-After`) | `OPERATION_IN_PROGRESS` |
| Disk missing, not owned, or deleting (any Phase 2/3 mutation or read) | 404 | `NOT_FOUND` |
| Missing/invalid Management_Token | 401 | `UNAUTHORIZED` |
| `HeadObject` returns `403` or any unexpected error | 500 | `INTERNAL_ERROR` |
| Any unexpected S3/DynamoDB error | 500 | `INTERNAL_ERROR` |

---

## Testing Strategy

**Why the fake alone cannot prove DynamoDB semantics (and why DynamoDB Local is still used for the critical transactions):** `Fake_Repository`/`Fake_Object_Store` are hand-written TypeScript that *re-implement* the conditional-write and lease rules this design specifies — they do not run DynamoDB's actual condition evaluator, its actual transaction isolation, or S3's actual `DeleteObjects`/`HeadObject` error shapes. A bug in the *design* of a condition (e.g. an `AND` that should have been an `OR`) could be faithfully reproduced in both the fake and the real implementation and every property test would still pass, having validated internal consistency rather than correctness against the real service. Two things are deliberately kept outside the fake-only loop for this reason:

1. **The local journey script** (Requirement 14.10) runs the full upload → confirm → list → remove → cancel → capacity/item-limit/type rejections → note/link → delete path against real SAM Local + DynamoDB Local + MinIO, exercising the actual `TransactWriteItems` calls, the actual `ConditionalCheckFailedException` shapes, and the actual S3 responses the fakes only approximate.
2. **A focused set of integration tests** (not property tests — single representative examples, per the PBT decision rules) run the claim transaction, the finalize transaction, and the item-adding transaction directly against DynamoDB Local, asserting the exact `TransactWriteCommand` succeeds/fails as designed. This is the minimum needed to catch a condition-expression typo that both the design and the fake might share by construction.

**Unit tests** (no Docker, no AWS credentials; `npm test` in `backend/`):
- `fileConstants.test.ts`: the `LEASE_MS >= 3x template.yaml timeout` check (reads the YAML).
- `objectStore.test.ts` (against the real S3-SDK-backed implementation, but with `getSignedUrl` — which computes signatures locally and makes no network call): asserts the upload URL's `X-Amz-SignedHeaders` contains `content-length`, `content-type`, `host`, and that no `x-amz-checksum-*`/`x-amz-sdk-checksum-algorithm` parameter is present; asserts the download URL carries the `response-content-disposition=attachment` and `response-content-type` query parameters.
- `modules/files.ts` handler tests against `Fake_Repository`/`Fake_Object_Store`: one test per row of the one-test-per-route "rejected while deleting" matrix; the 404-vs-403 HeadObject mapping (Property 5's partner example); the exact error-code table above, one example per row.
- `frontend/src/api/files.ts`: `Authorization` header attached to Backend calls and absent on the `uploadToUrl` call to S3 (mocked `fetch`/`XMLHttpRequest`).

**Property tests**: [`fast-check`](https://fast-check.dev/) is already a `backend` dev dependency (added in Phase 2), so no new dependency is introduced. Each property test:
- Runs a minimum of 100 iterations.
- Is tagged with a comment referencing its design property, e.g. `// Feature: phase-3-file-uploads, Property 1: Counters always equal their defining sets`.
- Generates random operation sequences (a `fc.array` of tagged operation objects: add-photo, confirm, cancel, release, remove, add-note, add-link, edit, remove-note, remove-link, with randomized sizes/types/content) and random interleavings for the lease properties (Property 4), replayed against the shared `Fake_Repository`/`Fake_Object_Store`, checking the stated invariant after every step rather than only at the end — this catches a transient violation that a final-state-only check would miss.

**Scripted/integration checks** (require Docker, DynamoDB Local, MinIO; Requirement 14):
- The local journey script (described above).
- The scripted MinIO signed-header-enforcement check (Decision 5 section), result recorded in `docs/build-journal.md`.
- Interleaving scenarios for confirmation vs. delete (Requirement 16.13): delete-before-claim, claim-before-delete, crash-after-copy-with-no-finalize, lease-expires-during-margin — each a single controlled-ordering example against the fakes (these test a specific timing argument, not a universally-quantified input shape, so they are examples per the PBT decision rules in this workflow, not properties).
- A manual/scripted browser check of the `Content-Disposition: attachment` vs. `<img>` preview question (Requirement 8.8) — see Unresolved Issues.
- The cross-tenant and response-leakage checks (Requirement 16.5, 16.8) as example tests: one identity's token against another identity's disk/file returns `404` identical to nonexistent; no response body ever contains `PK`, `SK`, `s3Key`, or a token field (checked by scanning every test's response JSON for those keys as a shared test helper, not a generated-input property, since this doesn't vary meaningfully with input).
</text>

---

## Local Validation Environment

Reuses Phase 1/2's `DYNAMODB_ENDPOINT`/`sam local start-api`/`npm run dev` setup unchanged, adding only `S3_ENDPOINT`/`S3_PUBLIC_ENDPOINT` (see `template.yaml` Changes above) and the MinIO container (see MinIO Setup above). `scripts/create-local-table.mjs` needs no change — Phase 3 adds attributes, not indexes. A new `scripts/create-local-bucket.mjs` (or an `mc` command, implementation's choice) performs the one-time MinIO bucket + lifecycle setup, mirroring how `create-local-table.mjs` performs DynamoDB Local's one-time setup. The existing `check-cors.sh` is extended with the preflight checks for the four new route templates; a new local script performs the MinIO CORS/lifecycle verification described above.

---

## Known Limitations (carried into README / Phase 3 documentation)

Restates Requirement 18.2's list in the design's own words, for traceability — the authoritative wording belongs in `README.md`, not duplicated here at length: a crashed confirmation's committed copy is cleaned up by retry, cancel, or disk delete, never left permanently; an oversized object can sit temporarily under `uploads/pending/` because upload-time size enforcement is unproven (see Decision 4); DELETE can return a retryable `409` for up to `LEASE_MS + LEASE_SAFETY_MS` after a crashed confirmation; presigned `PUT` is provisional, with presigned POST as the fallback; removed/superseded photos keep their S3 objects until disk deletion; removed/superseded File_Items remain as rows until disk deletion, so stored rows can exceed 100; no rate limiting; abandoned pending uploads expire in S3 after 7 days but their File_Items persist until cancelled; a signed URL (including one issued just before a delete) stays valid until it expires; a disk being deleted is hidden until the delete completes.

---

## Traceability: Requirements to Design Sections

| Requirement | Design section(s) |
|---|---|
| 1 (Photo Upload Request) | Components → `ObjectStore`/`createUploadUrl`; Routes table; Data Models → File_Item; Counter Transition Table row 1 |
| 2 (Type/Size/Capacity/Item-Count) | Atomic Capacity, Item-Count and Type Enforcement; Decision 4 (why the cap doesn't bound real storage); Named constants |
| 3 (Browser Upload to S3) | Presigned PUT section; `objectStore.ts` signing code; `template.yaml` CORS (unchanged, Phase 1) |
| 4 (Upload Confirmation / Lease) | Lease Design section in full (claim, finalize, timing proof, racing table) |
| 5 (Maintaining Counters and Save) | Counter Transition Table; Save Change section |
| 6 (Retry, Cancellation, Release) | Lease Design → Cancellation and confirmation racing; Counter Transition Table rows 4/5; Pending Uploads List |
| 7 (Listing Files) | Pending Uploads List; `PublicFile`/`PublicPendingUpload` shapes; Property 7 |
| 8 (Preview and Download URLs) | Signed Download URLs and the Preview Conflict section |
| 9 (Removing Files) | Counter Transition Table row 6; Property 1/2 |
| 10 (Deleting a Disk) | Disk Delete section in full; Timing proof (shared with Requirement 4) |
| 11 (Security and Logging) | Logging Rules section |
| 12 (Notes and Links) | Note and Link Transactions section; Counter Transition Table rows 7–12 |
| 13 (Frontend API Client) | `frontend/src/api/files.ts` section |
| 14 (Local Validation/MinIO) | MinIO Setup; `template.yaml` Changes; Presigned PUT → scripted MinIO test; Testing Strategy |
| 15 (Dev Test Page) | Dev_Test_Page Extension section |
| 16 (Tests) | Testing Strategy section; Correctness Properties section |
| 17 (Error Codes) | Error codes table (Components); Error Handling section |
| 18 (Known Limitations) | Known Limitations section (this document) + README (authoritative) |
| 19 (File API Shape) | Routes table; request/response shapes |
| 20 (Mutations Rejected While Deleting) | Rejecting Mutations While Deleting section; Property 8 |
| 21 (Counter Transition Table) | Counter Transition Table (Data Models); Property 1 |

---

## Self-Check

- **Lease ownership and expiry.** Every write that depends on lease state names its exact condition (claim: absent-or-expired; finalize: `uploadStatus=pending AND confirmLeaseId=mine AND confirmLeaseUntil>now`; cancel/release: no-Lease_Live-or-mine; delete's drain check: expired past `LEASE_SAFETY_MS`). No code path infers lease state from a prior read without re-checking it in the write's own condition — confirmed by re-reading the Lease Design section's claim/finalize transactions and the Release_Procedure/cancel table.
- **Confirmation crashes.** Covered at every step: crash before claim (nothing happened, retry from scratch); crash after claim before `HeadObject` (lease expires, a later confirmation or delete proceeds); crash after copy before finalize (committed object orphaned until retry/cancel/delete removes it — never permanently, per the timing proof); crash after finalize before the pending-object delete (client still gets success, the stray pending object is cleaned by the 7-day rule).
- **Cancellation races.** The table under "Cancellation and confirmation racing" enumerates all four states cancel can find (pending-no-lease, pending-with-live-lease, committed, absent) with a documented, tested outcome for each — no fifth state exists, because `uploadStatus` only ever takes two values and a lease is either live or not.
- **Deletion retries.** Every one of the six delete steps has a documented idempotent re-run behavior in the "Idempotency and resumability summary" table; nothing in the sweep depends on in-memory state surviving across invocations, since Lambda invocations do not share memory by design.
- **Counter consistency.** Property 1 is written as a per-step invariant (checked after every operation in a random sequence, not just at the end), which is the strongest form this design proposes; the Counter Transition Table's per-row conditions are the thing Property 1 is checking against.
- **Phase 2 mutations vs. the deleting marker.** The one-test-per-route matrix explicitly lists every Phase 2 mutation (not just Phase 3's new ones) and Property 8 generalizes it into one property — this was checked specifically because it would be easy to extend only the new Phase 3 writes and forget that Phase 2's `updateDiskDraft`/`saveDisk`/`deleteDisk` also need the new condition term.

---

## Unresolved Issues

These are the genuine open items — things this design cannot settle by reasoning alone, because the answer depends on running real software this design has not run:

1. **Whether S3/MinIO actually rejects a `PUT` body whose length or type disagrees with the signed `Content-Length`/`Content-Type`.** Only the scripted MinIO test (and later, the real-S3 equivalent) can answer this. Until both pass, the system does not rely on the answer either way (`HeadObject` remains authoritative regardless) — but the answer determines whether Decision 5's "provisional" status can ever be upgraded to "settled," and whether the capacity section's cost-exposure discussion can be narrowed.
2. **Whether a `Content-Disposition: attachment` response is actually usable in an `<img>` tag against this project's specific MinIO + browser combination.** Common browser behavior suggests yes, but this is not standardized, and only an actual run (Requirement 8.8) resolves it for certain. If it fails, the design's sketched `inline`-override fallback would need to be built.
3. **Whether a working, pinned MinIO Community Edition image can still be pulled and run at implementation time.** Recent reporting (gathered during design research, not independently verified against this project's Docker setup) describes the `minio/minio` Community Edition image becoming hard to obtain from Docker Hub. If no usable image can be pulled, Decided 1 (MinIO as the local S3 stand-in) would need to be revisited — a decision outside this document's scope, since it was handed in as settled. This should be checked early in implementation, before other Phase 3 work depends on it, precisely because it could force a scope conversation rather than a pure implementation detail.
4. **The exact MinIO IAM/policy behavior for `HeadObject` on a missing key (404 vs. 403).** The "Finding" recorded in the requirements document is proven correct for deployed AWS (via `S3CrudPolicy`'s inclusion of `s3:ListBucket`) but is explicitly unverified for MinIO's own access-key/policy model — Requirement 14.9 calls for this to be checked locally, and this design's `headObject` error-mapping code is written to handle whichever way MinIO answers it (treating only `404` as "missing"), but cannot guarantee MinIO's actual status code without running it.
</text>
