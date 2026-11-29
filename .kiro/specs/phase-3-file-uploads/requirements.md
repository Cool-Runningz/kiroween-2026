# Requirements Document

## Introduction

Phase 3 of Floppygram adds file storage to the disks built in Phase 2. A creator can put photos (JPEG, PNG, WebP), text notes and links on a disk. Photos upload straight to a private S3 bucket through short-lived signed URLs, with progress, retry and cancellation, and committed photos can be previewed through short-lived signed download URLs. The backend enforces the limits: 10 MB per file, 50 MB per disk and 100 items per disk. File metadata lives in separate DynamoDB file items, using the generation model already settled in `tech-conventions.md` (`addedInGeneration`, `removedInGeneration`, `uploadStatus`). Phase 3 also completes the delete boundary Phase 2 left open: deleting a disk removes its file items and its S3 objects, and does so safely when other requests are running at the same time.

Phase 2 is the base. Routing, token authentication, the repository interface, draft and published metadata, and Save all stay as built. Save keeps its single conditional write on the disk item and touches no file items.

Phase 3 is validated locally (SAM Local, DynamoDB Local, MinIO as a local S3 stand-in, Vite). No AWS account exists and nothing is deployed. One check against a real S3 bucket is deferred until an AWS account exists.

### Scope boundaries

- **In scope:** photo upload, confirmation and preview; notes and links; file item metadata; capacity, item-count and type enforcement; removal of files; maintenance of `pendingUploadCount`, `totalWorkingSize`, `totalPublishedSize` and `activeItemCount`; disk delete sweeping file items and S3 objects with a deleting state; typed frontend API client functions; an extension of the Dev_Test_Page; log and security rules for signed URLs.
- **Phase 4 (not built here):** the desk UI and the Polaroid, letter and tag components. The Phase 3 frontend is a plain development tool, not product UI. No drag and drop and no gallery styling.
- **Phase 5 (not built here):** sharing links, `GSI2PK`, recipient access and revocation. Phase 3 writes the generation fields that the recipient filter in `tech-conventions.md` will use, and implements no recipient endpoint. Recipient download URLs and the recipient file list are Phase 5.
- **Deferred features** in `product-context.md` remain deferred (audio and video, ZIP downloads, custom artwork, drag to reorder, and the rest).

### Extension of the steering data model

`tech-conventions.md` defines the Disk_Item attributes. Phase 3 adds two attributes to it: `activeItemCount` (integer) and `deleting` (boolean marker). Phase 3 also adds the File_Item attributes `sizeBytes`, `mimeType` and `fileName` for photos, and two short-lived attributes on a pending photo, `confirmLeaseId` (random token) and `confirmLeaseUntil` (epoch milliseconds), which implement the Confirmation_Lease (Requirement 4). These are additions. No existing rule in the steering files is changed. Save, the generation filters, the non-destructive edit rule and the confirmation sequence all work as the steering file describes. Two things go beyond the steering text and are listed under "Assumptions to Confirm": the disk-delete sweep also deletes by S3 prefix (Requirement 10), and the confirmation sequence is wrapped by a claim step and a finalize condition (Requirement 4). The three steering steps (copy, conditional DynamoDB update, delete pending object) keep their order. The steering file accepts an orphaned committed object when a confirmation fails after the copy; Phase 3 tightens that, so a committed object can no longer be orphaned permanently by a race with disk delete or cancel.

### Concepts used in this document

- **Presigned URL:** A URL that carries a temporary, cryptographic permission to do exactly one S3 operation (for example, `PUT` one object at one key). The backend creates it using its own credentials, and the browser then talks to S3 directly. The backend never receives the file bytes, which keeps Lambda small and API Gateway out of the data path. Anyone holding the URL can use it until it expires, so it is treated like a password: short lifetime, never logged, never stored. A presigned URL acts with the permissions of the Lambda role that signed it.
- **Signed headers (defense in depth, not a guarantee):** When the backend signs a `PUT` URL, it can include request headers in the signature. S3 recomputes the signature from the request it receives, so a header whose value differs from the signed one should be rejected. This was checked offline for the installed versions (`@aws-sdk/client-s3` 3.1179.0, `@aws-sdk/s3-request-presigner` 3.1179.0, `@smithy/signature-v4` 5.7.5): with `ContentLength` and `ContentType` set on the command, the URL signs `content-length;host` by default. `Content-Type` is NOT signed by default, because the presigner treats it as unsignable. It is signed only when `getSignedUrl` is called with `signableHeaders: new Set(["content-type"])`, which gives `content-length;content-type;host`. What has NOT been verified is whether real S3 and the MinIO version we will run actually reject a body whose length differs from the signed `Content-Length`. MinIO has been reported to ignore it, and no MinIO image is installed locally and no AWS account exists. Phase 3 therefore signs these headers but never relies on the storage service to enforce them. The `HeadObject` check at confirmation is the authoritative size and type check.
- **Presigned POST (rejected alternative, for now):** A presigned POST can carry a `content-length-range` condition. That is a range (minimum to maximum), not an exact size, so a client could reserve 1 KB and upload 10 MB, and AWS guidance names it as the way to get a size guarantee from a browser upload. It needs another dependency (`@aws-sdk/s3-presigned-post`), a multipart form upload, and different CORS and progress handling, and emulators have also been reported to enforce POST policy fields inconsistently. Presigned `PUT` is kept provisionally (Decided 5).
- **S3 CORS:** The bucket has its own CORS rules, separate from the API's. The browser sends the upload straight to S3, so S3 must answer the browser's preflight and allow the page's origin. Phase 1 already configured this for `http://localhost:5173` on the real bucket. MinIO needs its own equivalent setting.
- **HEAD object check:** `HeadObject` asks S3 for an object's metadata (size, content type) without downloading it. The backend uses it to confirm that what arrived is what the client said it would send, because the client's claim is untrusted. It is the authoritative check, because enforcement of signed headers at upload time is unproven (see "Signed headers"). A mismatch at this point fails verification.
- **HEAD 404 versus 403:** When the caller may list the bucket (`s3:ListBucket`), S3 answers `404` for a missing object. Without that permission, S3 answers `403` for a missing object, which is indistinguishable from a real permission problem. Phase 3 relies on `404` meaning "missing" and treats `403` as a configuration error.
- **Content-type validation:** The `Content-Type` a browser sends is a label the client chooses. The backend therefore checks the declared type, the file extension, and the first bytes of the stored object (the "magic bytes" that identify JPEG, PNG and WebP files) before accepting a photo.
- **Conditional transaction:** `TransactWriteItems` applies up to 100 writes to DynamoDB as one all-or-nothing unit. Each write can carry a condition. If any condition is false, nothing is written. Phase 3 uses it so that a check (for example "fewer than 100 items") and the change that depends on it happen in one step, and two parallel requests cannot both pass the same check. DynamoDB transactions cover DynamoDB only. S3 cannot join them.
- **Reservation:** When an upload is requested, its declared size is added to `totalWorkingSize`, `pendingUploadCount` and `activeItemCount` are incremented, and the pending Photo_Item is created, all in one conditional transaction. This stops two parallel uploads from together exceeding 50 MB or 100 items.
- **Deleting state:** A marker on the Disk_Item that is set before a disk delete starts. After it is set, no new file item can be created and no file item can be changed, so the sweep cannot race with new writes. The two exceptions are DELETE itself (it resumes) and the finalize step of a confirmation that is already running (Requirement 4). A failed or unfinished delete leaves the marker in place so the delete can be repeated.
- **Confirmation lease:** The problem it solves: a confirmation checks the pending object, copies it to `uploads/committed/`, and only then updates DynamoDB. If a disk delete runs in the middle, the delete lists `committed/` (still empty), the confirmation then copies a new object into it, its DynamoDB update fails because the disk is deleting, and the delete removes the disk. The committed object is now permanent, because `committed/` has no lifecycle rule. A cancel can race with a running confirmation in the same way. The fix is a lease: before doing any S3 work, a confirmation writes a random token and an expiry time (30 seconds ahead) onto the pending file item, in a transaction that also checks the disk is not deleting. While a lease is live, cancel and delete refuse to proceed and tell the client to retry. If the confirmation crashes, the lease simply expires by time, so nothing needs manual repair. Only confirmation ever writes to `uploads/committed/` (presigned `PUT` URLs write only to `uploads/pending/`), so coordinating confirmation is enough. Tradeoff: each confirmation costs one extra DynamoDB write, and after a crash a DELETE can answer "retry shortly" for up to 30 seconds.

## Glossary

- **Backend**: The AWS SAM project in `backend/` (single Lambda with internal routing).
- **Disks_Module**: The existing `src/modules/disks.ts` module for disk endpoints.
- **Files_Module**: The module (in `Backend`) that implements the file endpoints, parallel to `Disks_Module`.
- **Response_Builder**: The `src/lib/response.ts` module that builds every API response and injects CORS headers.
- **Disk_Item**: The DynamoDB item with `PK = DISK#<diskId>` and `SK = METADATA`, as defined in `tech-conventions.md` and extended in Phase 2 and Phase 3.
- **File_Item**: A DynamoDB item with `PK = DISK#<diskId>` and `SK = FILE#<fileId>`, as defined in `tech-conventions.md`. One per photo, note or link. Never embedded in the Disk_Item.
- **Photo_Item**: A File_Item with `type = photo`. It carries `uploadStatus`, `s3Key`, `sizeBytes`, `mimeType` and `fileName`.
- **File_Store**: The `src/lib/` repository module that performs all DynamoDB reads and writes for File_Items and the file-related updates to the Disk_Item. AWS SDK calls stay inside `lib/`.
- **Object_Store**: The `src/lib/` interface that wraps every S3 operation (create presigned URLs, `HeadObject`, read first bytes, `CopyObject`, `DeleteObject`, `DeleteObjects`, list by prefix). Handlers depend on this interface and never import the S3 SDK.
- **Pending_Object**: The S3 object at `uploads/pending/<diskId>/<fileId>`, where every upload first lands.
- **Committed_Object**: The S3 object at `uploads/committed/<diskId>/<fileId>`, where a photo lives after confirmation.
- **Upload_URL**: A presigned `PUT` URL for exactly one Pending_Object.
- **Download_URL**: A presigned `GET` URL for exactly one Committed_Object.
- **Upload_Request**: The creator's call that declares a photo (file name, MIME type, size in bytes) and asks for an Upload_URL.
- **Upload_Confirmation**: The creator's call that tells the Backend the browser finished uploading a Pending_Object and asks the Backend to verify and commit it.
- **Confirmation_Sequence**: The ordered three-step commit defined in `tech-conventions.md`: copy to committed, conditional DynamoDB update, delete the pending object.
- **Reservation**: The increase of `pendingUploadCount` by 1, `activeItemCount` by 1 and `totalWorkingSize` by the declared size, made when an Upload_Request is accepted.
- **Release_Procedure**: The two-step ordered procedure in Requirement 6 that undoes a Reservation: one DynamoDB transaction first, then best-effort S3 deletion.
- **Generation**: The integer `publishedGeneration` on a Disk_Item (Phase 2).
- **activeItemCount**: An integer on the Disk_Item counting the creator-visible File_Items: those with no `removedInGeneration`, including pending photo Reservations. A missing attribute is treated as 0.
- **Item_Limit**: 100 creator-visible items per disk (`activeItemCount` below 100 is required to add one).
- **Deleting_Marker**: The boolean attribute `deleting` on the Disk_Item, set to `true` when a disk delete begins.
- **Working_View**: The creator's view of a disk's files: File_Items where `removedInGeneration` is absent and `uploadStatus` is not `pending`.
- **Pending_Uploads_List**: The creator's list of Photo_Items with `uploadStatus = pending` and no `removedInGeneration`, returned separately from the Working_View so the creator can retry or cancel them.
- **Capacity_Limit**: 52,428,800 bytes (50 MB) of `totalWorkingSize` per disk.
- **File_Size_Limit**: 10,485,760 bytes (10 MB) per file.
- **Creator**: A caller who presents a valid Management_Token (Phase 2).
- **Public_File**: The JSON representation of a File_Item returned to creators. It never contains `PK`, `SK`, `s3Key`, or any token value.
- **API_Client**: The frontend module(s) under `frontend/src/api/` that call the Backend.
- **Dev_Test_Page**: The existing plain, dev-only React page from Phase 2 (`frontend/src/dev/DisksDevTestPage.tsx`).
- **MinIO**: The S3-compatible server run in Docker for the local browser journey.
- **S3_Internal_Endpoint**: The MinIO address the Lambda container uses (`host.docker.internal`), set through the `S3_ENDPOINT` environment variable.
- **S3_Public_Endpoint**: The MinIO address the browser uses (`localhost`), set through the `S3_PUBLIC_ENDPOINT` environment variable. Presigned URLs are signed for this host.
- **Fake_Object_Store**: An in-memory implementation of Object_Store used in unit and property tests.
- **Fake_Repository**: The in-memory repository implementations used by handler tests (Phase 2 pattern, extended for File_Items).
- **Confirmation_Lease**: The pair `confirmLeaseId` and `confirmLeaseUntil` on a pending Photo_Item, owned by one running confirmation.
- **LEASE_MS**: Named constant, 30,000 ms. The length of a Confirmation_Lease.
- **MIN_COPY_LEASE_MS**: Named constant, 15,000 ms. The minimum lease time that must remain before a confirmation may start `CopyObject`.
- **LEASE_SAFETY_MS**: Named constant, 5,000 ms. Extra time added after a lease expires before cancel or delete treat it as dead.
- **Lease_Live**: A Photo_Item is Lease_Live when `confirmLeaseUntil` is present and `confirmLeaseUntil + LEASE_SAFETY_MS` is greater than the current time. Cancel and delete use this test. A new claim uses the plain test "absent or `confirmLeaseUntil` earlier than now".
- **Claim**: The first step of a confirmation, which takes the Confirmation_Lease (Requirement 4).
- **Finalize**: The DynamoDB step of a confirmation that marks the photo committed and clears the lease (steering step 2).
- **DELETE_TIME_BUDGET_MS**: Named constant, 6,000 ms, below the Lambda timeout. How long one DELETE invocation works before it returns a retryable response.
- **Counter_Transition_Table**: The table in the design that lists, for every file operation, the conditions checked and the effect on every counter and file-item field (Requirement 21).

## Decisions

The four open questions are decided. They are kept here so the reasoning stays visible.

### Decided 1: How S3 is tested without an AWS account

**Decision: Option B.** Run MinIO in Docker for the local browser journey, and use the in-memory Fake_Object_Store for automated tests. One real-bucket check is deferred until an AWS account exists.
**Rationale:** MinIO gives a full local browser-to-S3 upload with real presigned URLs and matches how DynamoDB Local is used. The Fake_Object_Store keeps unit and property tests free of Docker. MinIO can differ from real S3 in CORS and permission errors, so it does not replace the deferred real-bucket check.
**Effect:** Requirement 14 carries the details.

### Decided 2: Notes and links ship in Phase 3

**Decision: Option A.** Notes and links are included.
**Rationale:** The work is small, needs no AWS service, and proves the non-destructive edit rule early, which every later phase depends on.
**Effect:** Requirement 12 applies without conditions.

### Decided 3: Frontend scope

**Decision: Option B.** Typed API client functions, plus an extension of the existing Dev_Test_Page with file selection, upload progress, retry, cancellation and previews. No drag and drop, no gallery styling.
**Rationale:** Browser uploads are where S3 CORS and header mismatches show up, and the upload state machine is needed by Phase 4 anyway.
**Effect:** Requirements 13 and 15 apply without conditions.

### Decided 4: API shape

**Decision: Option A.** One generic file collection, with the type in the body. Editing a note or link is one transactional call that expires the old item and adds the new one, and returns the new `fileId`. Upload-specific actions (request, confirm, retry, cancel) are sub-resources of the collection.
**Rationale:** Fewer routes, one list endpoint, and a single transaction keeps the old and new items consistent.
**Effect:** Requirement 19 describes the operations. The design fixes the exact paths.

### Decided 5: Presigned PUT, provisionally, with HeadObject as the authority

**Decision:** Keep presigned `PUT`. Sign `Content-Length` (the declared size) and sign `Content-Type` through `signableHeaders`, as defense in depth. Do not rely on S3 or MinIO to reject a mismatched body. The `HeadObject` check at confirmation is the authoritative check of size and type.
**Rationale:** The size and type limits are enforced where we can prove it: the declared size is validated against the 10 MB and 50 MB caps before any URL is signed, and a stored object whose size or type differs from the declaration fails verification and is never promoted to `committed/`. Presigned POST is rejected for now: it enforces only a size range, needs an extra dependency and a multipart flow, changes CORS and progress handling, and emulators are reported to enforce its policy fields inconsistently (see Concepts).
**Tradeoff (accepted MVP risk):** Because upload-time enforcement is unproven, a client may temporarily store an oversized object under `uploads/pending/` (up to 5 GB in a single `PUT` on real S3) before confirmation rejects it. That object is never copied to `committed/`, is deleted on failed verification (best effort), and otherwise expires after 7 days. Exposure is bounded by the 15-minute URL lifetime, one reserved upload per signed URL, the 100-item and 50 MB reservation caps, and the Management_Token needed to obtain a URL. A hard guarantee would need presigned POST with `content-length-range`.
**Effect:** Requirements 1, 2, 3, 4 and 14. No document may claim upload-time enforcement until the verification in Requirement 14 passes.

### Decided 6: Confirmation lease instead of a disk-wide in-flight counter

**Decision:** Coordinate confirmation with disk delete and cancel using a per-file Confirmation_Lease (see Concepts).
**Rejected alternatives:**
1. A disk-level in-flight counter that delete waits to drain. Rejected: a crashed invocation leaves the counter raised forever, so it needs a lease or expiry anyway, and it adds writes to the already busy Disk_Item.
2. Reorder confirmation to commit DynamoDB first and copy afterwards. Rejected: it contradicts the settled steering sequence.
3. Have a failed confirmation delete its own committed object. Rejected as the only fix: a crash between the copy and the cleanup still leaks an object. The design MAY add it as an extra best-effort cleanup.
**Cost:** One extra DynamoDB write per confirmation, and DELETE can return a retryable `409 OPERATION_IN_PROGRESS` for up to LEASE_MS after a crash.
**Effect:** Requirements 4, 6 and 10.

### Finding: IAM and HEAD behavior

`backend/template.yaml` gives the function the SAM policy template `S3CrudPolicy` scoped to the stack's bucket. That template includes `s3:ListBucket` together with the object read, write and delete actions. Because of `s3:ListBucket`, `HeadObject` on a missing key returns `404` in a deployed environment, not `403`. No IAM change is required. Presigned URLs act with the Lambda role's permissions, so `PutObject`, `DeleteObject` and `ListBucket` are already covered. MinIO uses its own credentials and policy, so the `404` versus `403` behavior must be verified in the local run (Requirement 14).

## Requirements

### Requirement 1: Photo Upload Request

**User Story:** As a creator, I want to ask for permission to upload a photo, so that I can send it straight to private storage without it passing through the API.

#### Acceptance Criteria

1. WHEN a Creator submits an Upload_Request for a disk the Creator owns, THE Files_Module SHALL create a Photo_Item with `uploadStatus = pending`, a server-generated UUID `fileId`, `addedInGeneration` equal to the disk's `publishedGeneration + 1`, no `removedInGeneration`, `fileName`, `mimeType`, `sizeBytes` equal to the declared size, and `s3Key` equal to `uploads/pending/<diskId>/<fileId>`.
2. WHEN a Creator submits an Upload_Request, THE Files_Module SHALL return the Public_File, the Upload_URL, and the Upload_URL's expiry time.
3. THE Object_Store SHALL create each Upload_URL with a lifetime of 15 minutes, for the `PUT` operation on that single Pending_Object key only, with `Content-Length` (the declared size) and `Content-Type` (the declared MIME type, signed by calling `getSignedUrl` with `signableHeaders: new Set(["content-type"])`) included in the signed headers. These signed headers are defense in depth only (Requirement 2, criterion 17).
4. THE Files_Module SHALL derive the S3 key from `diskId` and `fileId` only, and SHALL NOT use any client-supplied file name or path in the key.
5. THE Files_Module SHALL store the client-supplied file name only as the display attribute `fileName`, trimmed and limited to 1 to 100 characters.
6. WHEN an Upload_Request is accepted, THE File_Store SHALL perform the Reservation and the creation of the Photo_Item as one conditional `TransactWriteItems` defined in Requirement 2.
7. WHEN an Upload_Request is accepted, THE Files_Module SHALL ignore any client-supplied value for `fileId`, `uploadStatus`, `s3Key`, `addedInGeneration`, or `removedInGeneration`.
8. IF the disk does not exist, is owned by another identity, or has the Deleting_Marker set, THEN THE Files_Module SHALL return `404` with code `NOT_FOUND`, identical to a disk that does not exist.
9. IF the request carries no valid Management_Token, THEN THE Files_Module SHALL return `401` with code `UNAUTHORIZED`, as in Phase 2.
10. THE Files_Module SHALL send the Upload_URL with `Cache-Control: no-store`.
11. THE Files_Module SHALL NOT store an Upload_URL in DynamoDB.

### Requirement 2: Type, Size, Capacity and Item-Count Enforcement

**User Story:** As a creator, I want clear limits enforced by the server, so that a disk stays within its size and item count and cannot hold unsafe files.

#### Acceptance Criteria

1. THE Files_Module SHALL accept an Upload_Request only when the declared MIME type is exactly one of `image/jpeg`, `image/png` or `image/webp`.
2. THE Files_Module SHALL accept an Upload_Request only when the file name extension, compared case-insensitively, is consistent with the declared MIME type: `.jpg` or `.jpeg` for `image/jpeg`, `.png` for `image/png`, `.webp` for `image/webp`.
3. THE Files_Module SHALL accept an Upload_Request only when the declared size is an integer from 1 to the File_Size_Limit inclusive.
4. IF the declared MIME type or extension is not accepted, THEN THE Files_Module SHALL return `400` with code `UNSUPPORTED_FILE_TYPE`.
5. IF the declared size is above the File_Size_Limit, THEN THE Files_Module SHALL return `400` with code `FILE_TOO_LARGE`.
6. IF the declared size is not a positive integer, THEN THE Files_Module SHALL return `400` with code `VALIDATION_ERROR`.
7. THE Files_Module SHALL check the File_Size_Limit against the declared size before the Object_Store signs any Upload_URL.
8. THE File_Store SHALL perform every item-adding operation (photo Upload_Request, note create, link create) as one `TransactWriteItems` made of an `Update` on the Disk_Item and a `Put` of the new File_Item, where the `Put` is guarded by `attribute_not_exists(PK)`.
9. THE `Update` on the Disk_Item in criterion 8 SHALL carry a condition requiring all of the following: the Deleting_Marker is not set; `publishedGeneration` equals the value the Files_Module used to compute `addedInGeneration`; `activeItemCount` (a missing attribute counted as 0) is below the Item_Limit; and, for photos, `totalWorkingSize` plus the declared size does not exceed the Capacity_Limit.
10. THE `Update` on the Disk_Item in criterion 8 SHALL, in the same write, increase `activeItemCount` by 1 and, for photos, increase `totalWorkingSize` by the declared size and `pendingUploadCount` by 1.
11. IF the condition on `publishedGeneration` fails, THEN THE Files_Module SHALL return `409` with code `STALE_WRITE` and SHALL create no File_Item.
12. IF the condition on capacity fails, THEN THE Files_Module SHALL return `409` with code `DISK_FULL` and SHALL create no File_Item.
13. IF the condition on the Item_Limit fails, THEN THE Files_Module SHALL return `409` with code `ITEM_LIMIT_REACHED` and SHALL create no File_Item.
14. IF the condition on the Deleting_Marker fails, THEN THE Files_Module SHALL return `404` with code `NOT_FOUND` and SHALL create no File_Item.
15. WHEN several item-adding requests for the same disk run concurrently, THE File_Store SHALL accept them only if their combined effect keeps `activeItemCount` at or below the Item_Limit and `totalWorkingSize` at or below the Capacity_Limit, because each check and its counter change happen in one conditional write on one item.
16. THE File_Store SHALL NOT decide capacity or the Item_Limit by querying File_Items and then writing.
17. THE Object_Store SHALL sign `Content-Length` and `Content-Type` into each Upload_URL as defense in depth, and THE Backend SHALL NOT rely on the storage service to reject a body whose length or type differs from the declaration. THE `HeadObject` check at confirmation (Requirement 4) SHALL be the authoritative size and type check: the stored length must equal the declared `sizeBytes`, and the declared size was already validated against the File_Size_Limit and the Capacity_Limit before signing. Anything else SHALL fail verification, the Reservation SHALL be released and the objects SHALL be deleted.
18. THE error message in every rejection SHALL name the failed rule and SHALL NOT echo the submitted file name or other submitted values.
19. THE `activeItemCount` SHALL count creator-visible items only. Removed and superseded File_Items stay in the table until the disk is deleted (the recipient generation filter needs them), so the number of stored rows can exceed the Item_Limit; this is accepted, is bounded by the creator's own edit actions, and does not affect the creator-visible limit.
20. WHERE a disk existed before Phase 3 and has no `activeItemCount`, THE File_Store SHALL treat the missing attribute as 0 in every condition and update, using `if_not_exists`, so no migration is required.

### Requirement 3: Browser Upload to S3

**User Story:** As a creator, I want my browser to send the photo directly to storage with visible progress, so that large photos upload without the API being in the way.

#### Acceptance Criteria

1. THE S3 bucket SHALL remain private, with Block Public Access fully enabled.
2. THE S3 bucket CORS rules SHALL allow the origin given by the `AllowedOrigin` stack parameter to perform `PUT`, `GET` and `HEAD` requests, including the headers that the Upload_URL requires.
3. WHEN the API_Client uploads a photo, THE API_Client SHALL send the file bytes with a `PUT` to the Upload_URL, with a `Content-Type` header equal to the declared MIME type.
4. WHEN bytes are being transferred, THE API_Client SHALL report the fraction of bytes sent to its caller as the transfer progresses.
5. IF the transfer fails or is interrupted, THEN THE API_Client SHALL report a failure to its caller and SHALL allow the same upload to be retried (Requirement 6).
6. THE API_Client SHALL send no `Authorization` header to S3.
7. THE Backend SHALL NOT receive file bytes through API Gateway.
8. THE Backend SHALL configure the S3 client used for presigning with `requestChecksumCalculation` set to `"WHEN_REQUIRED"` and `responseChecksumValidation` set to `"WHEN_REQUIRED"`, so that a presigned `PUT` URL carries only the signed `Content-Length` and `Content-Type` headers and no `x-amz-checksum-*` or `x-amz-sdk-checksum-algorithm` parameters. Recent AWS SDK v3 versions add these checksum parameters by default, which can make browser uploads fail or be rejected.
9. THE design SHALL verify the checksum configuration in criterion 8 against both MinIO and the installed SDK version (`@aws-sdk/client-s3` and `@aws-sdk/s3-request-presigner`), and SHALL record the result.
10. THE Object_Store SHALL call `getSignedUrl` for uploads with `signableHeaders: new Set(["content-type"])` so that `content-type` appears in `X-Amz-SignedHeaders`, and a unit test SHALL assert that the generated URL signs `content-length`, `content-type` and `host`, and carries no `x-amz-checksum-*` or `x-amz-sdk-checksum-algorithm` parameter.
11. THE design SHALL NOT state that S3 or MinIO rejects mismatched uploads until the verification in Requirement 14, criterion 14 has passed.

### Requirement 4: Upload Confirmation (with Confirmation Lease)

**User Story:** As a creator, I want the server to verify an uploaded photo before it counts as part of my disk, and I want that to stay safe if I delete the disk or cancel at the same moment, so that a bad upload never appears as a real photo and no stray photo is left in storage.

#### Acceptance Criteria

1. THE Backend SHALL write to `uploads/committed/` only from the confirmation procedure in this requirement, and every Upload_URL SHALL be signed for a key under `uploads/pending/` only.
2. WHEN a Creator submits an Upload_Confirmation for a Photo_Item with `uploadStatus = pending`, THE File_Store SHALL first perform the CLAIM as one `TransactWriteItems` made of: an `Update` on the File_Item that requires `uploadStatus = pending` and (`confirmLeaseUntil` absent or earlier than the current time) and sets `confirmLeaseId` to a new random token and `confirmLeaseUntil` to the current time plus LEASE_MS; and a `ConditionCheck` on the Disk_Item that the Deleting_Marker is not set. A `publishedGeneration` check is not needed, because Save is blocked while `pendingUploadCount` is above 0.
3. THE constant LEASE_MS SHALL be 30,000 ms, and SHALL be at least 3 times the Lambda timeout configured in `template.yaml` (currently 10 seconds). A unit test SHALL read the timeout from `template.yaml` and fail if this rule is broken, and a comment SHALL tell the reader to revisit LEASE_MS whenever the timeout changes.
4. AFTER a successful claim, THE Files_Module SHALL perform `HeadObject` on the Pending_Object and SHALL continue only if the object exists, its content length equals the declared `sizeBytes`, and its stored content type equals the declared `mimeType`, which must be one of the three allowed types. A content length mismatch, and a content type mismatch, SHALL each count as failed verification.
5. WHEN the Pending_Object passes the checks in criterion 4, THE Object_Store SHALL read the first bytes of the Pending_Object, and THE Files_Module SHALL continue only if they match the file signature of the declared type (JPEG, PNG or WebP).
6. BEFORE starting `CopyObject`, THE Files_Module SHALL check that at least MIN_COPY_LEASE_MS of the lease remains. IF less remains, THEN THE Files_Module SHALL NOT copy, SHALL release its lease on a best-effort basis, and SHALL return `409` with code `CONFIRMATION_IN_PROGRESS` so the client retries.
7. WHEN the checks pass, THE Files_Module SHALL perform steering step 1: `CopyObject` from the Pending_Object to the Committed_Object.
8. AFTER the copy, THE File_Store SHALL perform FINALIZE (steering step 2) as one `TransactWriteItems` that sets `uploadStatus = committed`, sets `s3Key` to the committed key, removes `confirmLeaseId` and `confirmLeaseUntil`, and decrements `pendingUploadCount` by 1 on the Disk_Item. The File_Item update SHALL be conditional on `uploadStatus = pending` AND `confirmLeaseId` equal to the token this invocation holds AND `confirmLeaseUntil` greater than the current time (computed in code and passed as a value), so a lease that has expired fails FINALIZE even if no other invocation re-claimed it. FINALIZE SHALL NOT change `activeItemCount` or `totalWorkingSize`, because the Reservation already counted the photo.
9. FINALIZE SHALL be allowed while the Deleting_Marker is set. This is the one exception to "reject mutations while deleting" besides DELETE itself. The reason: FINALIZE creates no new item and no new object, and it clears the lease, which lets a waiting delete finish sooner.
10. IF FINALIZE fails its condition because `uploadStatus` is already `committed`, THEN THE Files_Module SHALL treat the confirmation as successful and SHALL NOT decrement `pendingUploadCount` again (idempotency, as in `tech-conventions.md`). A retry that finds the photo already committed SHALL return success with the Public_File without calling S3.
11. AFTER FINALIZE, THE Files_Module SHALL perform steering step 3: `DeleteObject` on the Pending_Object. IF step 3 fails, THEN THE Files_Module SHALL still report success, because the Photo_Item already points to the Committed_Object and the 7-day lifecycle rule removes the Pending_Object.
12. IF the CLAIM fails, THEN THE Files_Module SHALL read the item and return: `404 NOT_FOUND` if the File_Item or disk does not exist, belongs to another identity or disk, or the disk is deleting; success if the photo is already committed (criterion 10); `409 CONFIRMATION_IN_PROGRESS` if another invocation holds a lease that has not expired.
13. IF `HeadObject` reports that the Pending_Object does not exist (`404`), THEN THE Files_Module SHALL release its lease on a best-effort basis (so a retry need not wait for it to expire), SHALL return `409` with code `UPLOAD_NOT_FOUND`, and SHALL leave the Photo_Item and the Reservation unchanged so the creator can retry.
14. IF `HeadObject` fails with `403` or any other unexpected error, THEN THE Files_Module SHALL release its lease on a best-effort basis, SHALL return `500` with code `INTERNAL_ERROR`, SHALL NOT return `UPLOAD_NOT_FOUND`, and SHALL leave the Photo_Item and the Reservation unchanged. A `403` means a configuration error, not a missing upload.
15. IF the Pending_Object exists but its content length, content type or file signature differs from the declaration, THEN THE Files_Module SHALL return `400` with code `UPLOAD_INVALID` and SHALL apply the Release_Procedure (Requirement 6) using its own lease token. No copy has happened at this point.
16. IF FINALIZE fails for a reason other than criterion 10 (for example the lease token no longer matches, the lease has expired, or the disk was deleted), THEN THE Files_Module SHALL return `409 CONFIRMATION_IN_PROGRESS` when the item still exists and `404 NOT_FOUND` when it does not, and SHALL leave any Committed_Object in place. Such an object is removed by the creator's later retry (which overwrites it), by cancel (Requirement 6, criterion 4) or by disk delete (Requirement 10).
17. IF an invocation crashes or times out after the claim, THEN THE lease SHALL expire by time, and a later confirmation, cancellation or delete SHALL proceed without manual repair and without any counter to correct.
18. THE lease SHALL be compared using Lambda wall-clock time. THE design SHALL state the assumption that clock skew between invocations is far smaller than the margins (LEASE_MS minus the Lambda timeout, MIN_COPY_LEASE_MS, and LEASE_SAFETY_MS).
19. THE design SHALL record the reasoning for safety: a Lambda invocation is killed at its timeout, so an invocation that claimed at time `t_c` stops by `t_c` plus the timeout, which is before the lease expires; and a `CopyObject` request already sent finishes inside S3 within seconds.
20. THE Files_Module SHALL return the same `404` with code `NOT_FOUND` for a `fileId` that does not exist, belongs to a different disk, or belongs to a disk owned by another identity.
21. WHEN a confirmation and a cancellation of the same Photo_Item overlap, THE File_Store SHALL let the confirmation win while its lease is Lease_Live: cancel returns `409 CONFIRMATION_IN_PROGRESS` (Requirement 6), and the client retries.
22. THE tests and the design SHALL show that a confirmation never leaves a permanent orphan in `uploads/committed/` through a race with delete or cancel. A committed copy whose finalize did not happen is always removed by a later retry, cancel or disk delete.

### Requirement 5: Maintaining Disk Counters and Save

**User Story:** As a creator, I want the disk's size, item and pending counts to stay accurate, so that the capacity meter is right and Save is only blocked when uploads are really in flight.

#### Acceptance Criteria

1. THE File_Store SHALL maintain `pendingUploadCount` as the number of Photo_Items on the disk with `uploadStatus = pending` and no `removedInGeneration`.
2. THE File_Store SHALL maintain `totalWorkingSize` as the sum of `sizeBytes` over Photo_Items with no `removedInGeneration`, including pending ones (through the Reservation).
3. THE File_Store SHALL maintain `activeItemCount` as the number of File_Items with no `removedInGeneration`, including pending photos.
4. THE File_Store SHALL change these counters only inside the same transaction that changes the File_Items they describe, so the counters cannot drift. Orphaned S3 objects do not affect the counters.
5. WHEN a File_Item is removed or a pending upload is cancelled, THE File_Store SHALL decrease `activeItemCount` by 1 and, for a Photo_Item, decrease `totalWorkingSize` by its `sizeBytes`, in the same transaction that sets `removedInGeneration` or deletes the item.
6. THE Save operation SHALL remain one conditional `UpdateItem` on the Disk_Item and SHALL NOT read or write any File_Item.
7. WHEN Save succeeds, THE Save operation SHALL also set `totalPublishedSize` to the value of `totalWorkingSize` in the same `UpdateItem`.
8. THE Save operation SHALL keep its existing conditions (`publishedGeneration` equals the expected value and `pendingUploadCount` equals 0) and SHALL add the condition that the Deleting_Marker is not set.
9. WHILE `pendingUploadCount` is greater than 0, THE Save operation SHALL return `409` with code `UPLOADS_IN_FLIGHT`, as in Phase 2.
10. THE Public_Disk SHALL continue to carry `pendingUploadCount`, `totalWorkingSize` and `totalPublishedSize`, now with live values.
11. THE counters SHALL NOT go below 0 under any sequence of requests, including repeated confirmations, repeated removals and repeated cancellations.
12. THE counters live on one hot Disk_Item, which adds a write to that item for each file operation. This is accepted because only one creator session is expected to modify a disk at a time, the same stale-write-guard reasoning that Save uses.

### Requirement 6: Upload Retry, Cancellation and Releasing a Reservation

**User Story:** As a creator, I want to retry a failed upload or give up on it, so that a flaky connection or a closed tab does not leave my disk unable to Save.

#### Acceptance Criteria

1. WHEN a Creator asks to retry a Photo_Item with `uploadStatus = pending`, THE Files_Module SHALL return a new Upload_URL for the same `fileId` and the same Pending_Object key, without changing any counter.
2. THE Files_Module SHALL release a Reservation, for both a cancellation and a failed verification at confirmation, by the Release_Procedure in criteria 3 to 5.
3. Release_Procedure step 1: THE File_Store SHALL, in one DynamoDB-only `TransactWriteItems`, delete the pending File_Item conditional on `uploadStatus = pending` AND (no Lease_Live, OR `confirmLeaseId` equal to the caller's own token, which only the failed-verification path holds), and on the Disk_Item decrement `pendingUploadCount` by 1, decrement `totalWorkingSize` by the item's `sizeBytes`, and decrement `activeItemCount` by 1.
4. Release_Procedure step 2: AFTER step 1 succeeds, THE Files_Module SHALL on a best-effort basis delete BOTH the Pending_Object and the Committed_Object for that `fileId`. This is safe because step 1 can only succeed when no confirmation holds a live lease, so no copy can still be running. THE Files_Module SHALL NOT delete S3 objects before step 1.
5. IF step 1 fails, THEN THE Files_Module SHALL return an error and nothing SHALL have changed, so the client may retry.
6. IF step 1 succeeds and step 2 fails, THEN THE Files_Module SHALL still report success. The Reservation is already released, and a stray Pending_Object holds no reservation and is removed by the 7-day lifecycle rule on `uploads/pending/`.
7. THE reverse order (S3 first) is rejected: a crash after deleting the object and before releasing the Reservation would leave capacity used and Save blocked by an item whose object is gone. DynamoDB is the source of truth, as in the Confirmation_Sequence.
8. WHEN a cancellation is repeated for a Photo_Item that no longer exists on a disk the Creator owns, THE Files_Module SHALL return success and SHALL leave the counters unchanged, so a retry after a lost response is safe.
9. IF a cancellation arrives for a Photo_Item whose `uploadStatus` is already `committed`, THEN THE Files_Module SHALL return `409` with code `ALREADY_COMMITTED` and SHALL leave the counters unchanged. The creator then uses normal file removal (Requirement 9). Because a photo becomes committed only through FINALIZE, which clears the lease, `ALREADY_COMMITTED` now also means that no confirmation is still running for that photo.
10. IF a cancellation arrives for a Photo_Item with a Lease_Live held by another invocation, THEN THE Files_Module SHALL return `409` with code `CONFIRMATION_IN_PROGRESS`, SHALL leave everything unchanged, and the client SHALL retry. The limitation "a cancellation that commits between a confirmation's copy and its update leaves a committed orphan" is removed.
11. WHEN a Creator lists a disk's files, THE Files_Module SHALL return the Pending_Uploads_List separately from the Working_View, so that a creator who reloaded the page can retry or cancel an abandoned upload.
12. THE Files_Module SHALL NOT include `s3Key`, `confirmLeaseId`, `confirmLeaseUntil` or any Upload_URL in the Pending_Uploads_List.
13. WHEN the client retries an upload, THE API_Client SHALL reuse the same `fileId` and SHALL request a new Upload_URL only if the previous one has expired or failed.

### Requirement 7: Listing Files (Working View)

**User Story:** As a creator, I want to see the files currently on my disk, so that I can manage them before I Save.

#### Acceptance Criteria

1. WHEN a Creator requests the file list of a disk the Creator owns, THE Files_Module SHALL return File_Items where `removedInGeneration` is absent and, for photos, `uploadStatus` is `committed`.
2. THE File_Store SHALL read the disk's File_Items with a single `Query` on `PK = DISK#<diskId>` and `SK` beginning with `FILE#`, using a consistent read.
3. THE Files_Module SHALL map each File_Item to a Public_File and SHALL NOT include `PK`, `SK`, `s3Key` or any token in the response.
4. THE Public_File SHALL include `fileId`, `type`, `addedInGeneration`, for photos `fileName`, `sizeBytes`, `mimeType` and `uploadStatus`, for notes the text, and for links the URL and display label.
5. THE file list response SHALL include, for each committed photo, a Download_URL and its expiry time (Requirement 8).
6. THE Files_Module SHALL send the file list response with `Cache-Control: no-store`.
7. WHEN a Creator requests the file list for a disk that does not exist, is owned by another identity, or has the Deleting_Marker set, THE Files_Module SHALL return `404` with code `NOT_FOUND`.
8. THE Files_Module SHALL NOT implement the recipient view. Recipients see items where `addedInGeneration <= publishedGeneration` and (`removedInGeneration` is absent or `removedInGeneration > publishedGeneration`); that endpoint belongs to Phase 5.

### Requirement 8: Photo Preview and Download URLs

**User Story:** As a creator, I want to see my uploaded photos, so that I can check what is on the disk.

#### Acceptance Criteria

1. THE Object_Store SHALL create each Download_URL with a lifetime of 5 minutes, for the `GET` operation on one Committed_Object key only.
2. THE Object_Store SHALL create each Download_URL with response overrides `Content-Disposition: attachment` and a `Content-Type` equal to the stored `mimeType`, so that S3 never serves an uploaded file as HTML or script.
3. THE Files_Module SHALL create a Download_URL only for a Photo_Item with `uploadStatus = committed` that belongs to a disk the Creator owns.
4. THE Files_Module SHALL create a Download_URL only after checking the Creator's ownership of the disk on the same request.
5. THE Files_Module SHALL NOT make any S3 object public and SHALL NOT use a bucket policy or ACL that grants public read.
6. WHEN a Creator needs a fresh Download_URL after expiry, THE Files_Module SHALL return one on a repeated file list or single-file request.
7. THE Files_Module SHALL NOT return a Download_URL for a Photo_Item that has `removedInGeneration`.
8. WHERE the Dev_Test_Page shows a photo preview, THE Download_URL SHALL be usable in an `img` element despite `Content-Disposition: attachment`, and the design SHALL verify this against MinIO.

### Requirement 9: Removing Files

**User Story:** As a creator, I want to remove a photo, note or link from my disk, so that it no longer appears in my working view, while recipients keep seeing it until I Save.

#### Acceptance Criteria

1. WHEN a Creator removes a committed File_Item that has no `removedInGeneration`, THE File_Store SHALL in one `TransactWriteItems` set `removedInGeneration` to `publishedGeneration + 1` on that item (conditional on the item having no `removedInGeneration`), and on the Disk_Item decrement `activeItemCount` by 1 and, for a Photo_Item, decrease `totalWorkingSize` by its `sizeBytes`, conditional on `publishedGeneration` equal to the value used and the Deleting_Marker not being set.
2. THE File_Store SHALL NOT delete the File_Item or its Committed_Object when a file is removed. The Committed_Object stays until the disk is deleted (`tech-conventions.md`).
3. WHEN a removal is applied to a File_Item that already has `removedInGeneration`, THE Files_Module SHALL return `404` with code `NOT_FOUND` and SHALL leave the counters unchanged.
4. WHEN a file is removed, THE Working_View SHALL stop including it immediately, and `totalPublishedSize` SHALL stay unchanged until the next Save.
5. THE removal SHALL NOT modify any other File_Item and SHALL NOT change `publishedGeneration`.
6. THE removal of a pending photo SHALL follow Requirement 6 (cancellation), not this requirement.
7. IF the condition on `publishedGeneration` fails, THEN THE Files_Module SHALL return `409` with code `STALE_WRITE`.

### Requirement 10: Deleting a Disk Sweeps File Items and Objects

**User Story:** As a creator, I want deleting a disk to remove everything stored for it, even if a confirmation or another request is running at the same moment, so that no photos remain after I delete it.

#### Acceptance Criteria

1. WHEN a Creator deletes a disk the Creator owns, THE Disks_Module SHALL first set the Deleting_Marker on the Disk_Item with a conditional `UpdateItem` that requires ownership and that succeeds whether the marker is unset or already set, so a repeated delete can resume.
2. WHILE the Deleting_Marker is set, THE Backend SHALL return `404` with code `NOT_FOUND` for every read, list, update, Save and file operation on that disk, and SHALL accept only `DELETE` and the FINALIZE step of a confirmation that is already running (Requirement 4, criterion 9).
3. WHILE the Deleting_Marker is set, THE Backend SHALL exclude the disk from the creator's disk list.
4. THE File_Store SHALL include "Deleting_Marker not set" in the condition of every file operation that updates the Disk_Item or claims a lease (upload request, claim, cancellation, release, retry, note and link create, edit, remove), so no File_Item can be created, changed or leased after the marker is set. FINALIZE is the only exception.
5. AFTER the Deleting_Marker is set, THE Backend SHALL run the DRAIN CHECK: a consistent-read `Query` (base table, not a GSI) of all File_Items under `PK = DISK#<diskId>`, following `LastEvaluatedKey` until the end. IF any File_Item is Lease_Live, THEN THE Backend SHALL NOT wait inside the Lambda, SHALL return `409` with code `OPERATION_IN_PROGRESS` and a `Retry-After` header giving the seconds until that lease can be treated as dead, and SHALL leave the Deleting_Marker and all data in place. A repeated `DELETE` SHALL redo the check.
6. A confirmation that crashed SHALL NOT block deletion for longer than LEASE_MS plus LEASE_SAFETY_MS, because its lease expires by time.
7. ONLY AFTER the drain check finds no Lease_Live File_Item, THE Backend SHALL run the sweep in this order: (a) delete every `s3Key` referenced by the File_Items, and list and delete every object under `uploads/committed/<diskId>/` and `uploads/pending/<diskId>/`; (b) delete the File_Items; (c) run a final paginated listing of `uploads/committed/<diskId>/`, deleting anything it returns; (d) delete the Disk_Item, and only if that final committed-prefix listing returned zero keys. IF the final listing returned keys, THEN THE Backend SHALL loop or return the retryable `409 OPERATION_IN_PROGRESS`, and SHALL NOT delete the Disk_Item. Deleting the Disk_Item last keeps the `GSI1` listing entry and the `GSI2` share lookup until everything else is clean.
8. THE design SHALL satisfy and demonstrate this obligation: "No object can be created in `uploads/committed/<diskId>/` after the final committed-prefix listing that precedes Disk_Item deletion." The short argument is: every `CopyObject` into `committed/` is preceded by a successful claim at time `t_c` while the disk was not deleting, so `t_c` is earlier than `t_deleting` (the moment the marker was set); the copy finishes before `t_c + LEASE_MS`, because the Lambda timeout bounds the invocation and a request already sent finishes inside S3 within seconds; DELETE lists `committed/` only after a consistent read taken after `t_deleting` showed every lease cleared or expired (plus LEASE_SAFETY_MS); therefore every copy finished before the listing, and none can start after it, because new claims are blocked by the marker.
9. THE sweep of `uploads/pending/<diskId>/` SHALL be best effort. A late presigned `PUT` into `pending/` after the sweep is cleaned by the 7-day lifecycle rule (known residue, criterion 17).
10. EACH `DELETE` invocation SHALL work page by page until DELETE_TIME_BUDGET_MS (6,000 ms, below the Lambda timeout) is nearly used, then SHALL return the retryable `409 OPERATION_IN_PROGRESS` with a `Retry-After` header. A repeated `DELETE` SHALL continue, and every step SHALL be idempotent, because deleting an absent S3 object or DynamoDB item is not an error.
11. THE Backend SHALL paginate DynamoDB queries with `LastEvaluatedKey` and S3 prefix listings with `ContinuationToken` and `IsTruncated`. It SHALL delete S3 objects in `DeleteObjects` batches of at most 1000 keys and DynamoDB items in `BatchWriteItem` batches of at most 25, retrying unprocessed items.
12. THE Backend SHALL inspect the per-key `Errors` list in every `DeleteObjects` response, because a `200` response can still contain failed keys. IF any key failed, THEN THE Backend SHALL return `500` with code `INTERNAL_ERROR` (or the retryable in-progress response), SHALL NOT delete the Disk_Item, and SHALL leave the marker in place.
13. THE Object_Store SHALL provide list-by-prefix with continuation, and THE Lambda role SHALL use `s3:ListBucket` for it (already granted by `S3CrudPolicy`).
14. IF any step fails, THEN THE Backend SHALL return `500` with code `INTERNAL_ERROR`, SHALL leave the Deleting_Marker and all remaining data in place, and a repeated `DELETE` SHALL re-run every step.
15. THE Disks_Module SHALL keep its Phase 2 ownership check and Phase 2 responses for the cases that already existed: `404` for a disk that does not exist or is owned by another identity, and `200` for a completed delete. Phase 3 adds the retryable `409 OPERATION_IN_PROGRESS` response, which Phase 2 did not have. The Phase 2 delete tests SHALL be updated accordingly.
16. THE delete SHALL leave the Identity_Item unchanged, as in Phase 2, and SHALL NOT delete any S3 object belonging to another disk. Prefix listings SHALL use the exact prefix including the trailing `/`.
17. KNOWN RESIDUE: an Upload_URL issued before the delete stays valid until it expires (up to 15 minutes). A late `PUT` could write an object under `uploads/pending/<diskId>/` after the sweep. That object can never be confirmed, because the disk no longer exists, and the 7-day lifecycle rule removes it. This is the same class as the known limitation that a signed URL stays valid until it expires. It cannot reach `committed/`, because only confirmation writes there.
18. TRADEOFF: DELETE can answer "retry shortly" instead of finishing in one call. This is accepted so the Lambda never waits on a lease, and it keeps the system free of any counter or manual cleanup.

### Requirement 11: Security and Logging

**User Story:** As a creator, I want my token, my photos and my signed links kept private, so that nobody else can reach my data.

#### Acceptance Criteria

1. THE Backend SHALL NOT write Management_Tokens, Upload_URLs, Download_URLs, signed URL query parameters, file bytes, file contents or note text to any log.
2. THE Backend SHALL log, for unexpected errors, only the error name and an operation label, as in Phase 2.
3. THE Files_Module SHALL authenticate every file endpoint using the Phase 2 token check and SHALL enforce ownership of the disk before any S3 call.
4. THE Files_Module SHALL treat every client-supplied value (MIME type, size, file name, `fileId`) as untrusted and validate it on the server.
5. THE Backend SHALL return the same generic `500 INTERNAL_ERROR` body for unexpected S3 and DynamoDB errors, without the AWS error message text.
6. THE API_Client and the Dev_Test_Page SHALL keep Upload_URLs and Download_URLs in memory only, and SHALL NOT write them to `localStorage`, cookies, the page URL or the console.
7. THE Backend SHALL NOT serve any file from a public URL, and SHALL NOT share Download_URLs with an identity other than the owning Creator in Phase 3.
8. THE Backend SHALL restrict IAM permissions to the specific table and bucket, as already configured in `template.yaml`, and no IAM change is required (see "Finding: IAM and HEAD behavior").

### Requirement 12: Notes and Links

**User Story:** As a creator, I want to add text notes and links to my disk and edit them, so that a disk can hold more than photos.

#### Acceptance Criteria

1. WHEN a Creator adds a note, THE Files_Module SHALL create a File_Item with `type = note`, the text stored in the item, `addedInGeneration = publishedGeneration + 1` and no `removedInGeneration`, using the item-adding transaction in Requirement 2 (which increases `activeItemCount` and leaves the size counters unchanged).
2. WHEN a Creator adds a link, THE Files_Module SHALL create a File_Item with `type = link`, the URL and display label stored in the item, `addedInGeneration = publishedGeneration + 1` and no `removedInGeneration`, using the same item-adding transaction.
3. THE Files_Module SHALL accept a note only when its text is 1 to 10,000 characters after trimming.
4. THE Files_Module SHALL accept a link only when its URL is a syntactically valid `http` or `https` URL of at most 2,048 characters and its label is 1 to 100 characters after trimming.
5. IF a link URL uses a scheme other than `http` or `https`, THEN THE Files_Module SHALL return `400` with code `VALIDATION_ERROR`.
6. WHEN a Creator edits a note or link, THE File_Store SHALL in one `TransactWriteItems` set `removedInGeneration = publishedGeneration + 1` on the old File_Item (conditional on it having no `removedInGeneration`), write a new File_Item with the updated content, a new `fileId` and `addedInGeneration = publishedGeneration + 1`, and check on the Disk_Item that the Deleting_Marker is not set and `publishedGeneration` equals the value used.
7. THE edit in criterion 6 SHALL leave `activeItemCount` unchanged (the old item leaves and the new item arrives) and SHALL NOT fail on the Item_Limit, so a disk with 100 items can still edit a note.
8. WHEN a note or link is removed, THE File_Store SHALL apply Requirement 9, with `activeItemCount` decreasing by 1 and the size counters unchanged.
9. THE File_Store SHALL NOT add the size of notes or links to `totalWorkingSize`, and the 10,000-character and 2,048-character limits SHALL bound their storage instead.
10. THE Working_View SHALL include notes and links where `removedInGeneration` is absent.
11. THE note and link bodies SHALL be treated as plain text by the Backend, which SHALL NOT interpret or render them.
12. IF the edit's condition on `publishedGeneration` fails, THEN THE Files_Module SHALL return `409` with code `STALE_WRITE`.

### Requirement 13: Frontend API Client

**User Story:** As a frontend developer, I want typed functions for the file endpoints, so that Phase 4 can use them and I can check them from a browser.

#### Acceptance Criteria

1. THE API_Client SHALL provide typed functions for each file operation exposed by the Backend: request an upload, confirm an upload, retry an upload, cancel an upload, list files, remove a file, add a note, add a link, and edit a note or link.
2. THE API_Client SHALL pass the Management_Token as an `Authorization: Bearer` header through the existing `request` helper and SHALL NOT place it in a URL.
3. THE API_Client SHALL provide one function that uploads a `File` to an Upload_URL and reports progress to a caller-supplied callback.
4. THE API_Client SHALL throw the existing `ApiError` with `status` and `code` for non-2xx responses from the Backend, and SHALL throw a distinct upload error for a failed transfer to S3.
5. THE API_Client SHALL type each response so that the TypeScript compiler (`tsc` with strict mode) accepts the client with no errors.
6. THE API_Client tests SHALL confirm that the `Authorization` header is attached to Backend calls and not to the S3 `PUT`.
7. WHEN an edit of a note or link succeeds, THE API_Client SHALL return the new File_Item so the caller adopts the new `fileId`.

### Requirement 14: Local Validation with MinIO and Testability

**User Story:** As a developer without an AWS account, I want to test the S3 behavior locally, so that I can trust Phase 3 before deployment.

#### Acceptance Criteria

1. THE Backend SHALL perform every S3 operation through the Object_Store interface, so that handlers can be tested with the Fake_Object_Store and without AWS credentials.
2. THE Fake_Object_Store SHALL implement the same observable rules as the real Object_Store for the operations Phase 3 uses: `HeadObject` size and content type, reading first bytes, copy, delete, batch delete, list by prefix, and missing-object behavior (`404`).
3. THE Backend unit tests SHALL run without Docker, DynamoDB Local, MinIO, or AWS credentials.
4. THE `template.yaml` SHALL declare the `S3_ENDPOINT` and `S3_PUBLIC_ENDPOINT` environment variables, backed by stack parameters with empty defaults (the pattern used for `DynamoDbEndpoint`), so that `sam local start-api --env-vars env.json` can override them. SAM Local drops any `env.json` value whose name the template does not declare. The same applies to any local-only credential variable the design shows is needed.
5. THE `template.yaml` change in criterion 4 SHALL be the only template change expected in Phase 3. THE design SHALL state any additional change with its reason.
6. WHEN `S3_ENDPOINT` is set, THE Backend SHALL send its own S3 calls (`HeadObject`, `CopyObject`, deletes, listing, reading first bytes) to the S3_Internal_Endpoint with path-style addressing, and WHEN `S3_PUBLIC_ENDPOINT` is set, THE Object_Store SHALL sign Upload_URLs and Download_URLs for the S3_Public_Endpoint host, because the signature covers the host and the Lambda container (`host.docker.internal`) and the browser (`localhost`) reach MinIO at different addresses.
7. WHEN neither variable is set, THE Backend SHALL use the default AWS S3 endpoint and SHALL behave as it would when deployed.
8. THE local setup SHALL create the MinIO bucket, SHALL configure MinIO CORS so the origin `http://localhost:5173` can perform `PUT`, `GET` and `HEAD`, and SHALL configure the equivalent of the 7-day expiration on `uploads/pending/` and no expiration on `uploads/committed/`.
9. THE local journey SHALL verify against MinIO that `HeadObject` on a missing key returns `404` and that a `403` is surfaced as `INTERNAL_ERROR` and not `UPLOAD_NOT_FOUND`. Real S3 and MinIO can differ here, so the design SHALL record any difference found.
10. THE local journey script SHALL cover the full path against DynamoDB Local and MinIO: request, upload, confirm, list with a preview URL, remove, cancel, capacity rejection, item-limit rejection, type rejection, note and link add and edit, and disk delete with object sweep.
11. THE journey script SHALL verify that no Management_Token and no signed URL appears in the SAM Local console output.
12. THE local journey SHALL retry list checks that read from `GSI1`, as in Phase 2.
13. THE `README.md` SHALL state that one check against a real S3 bucket (signing, CORS, `HeadObject` `404`, signed-header enforcement) requires AWS credentials and a bucket, and is deferred until an AWS account exists.
14. THE tasks SHALL include a scripted or automated test that uploads, to MinIO, a body whose length differs from the signed `Content-Length` (and one whose `Content-Type` differs from the signed value), and records whether MinIO rejects each. THE test SHALL record the exact MinIO image tag used. THE result SHALL be written into `docs/build-journal.md`, whichever way it goes.
15. THE same check SHALL be repeated once against the real bucket when an AWS account exists. UNTIL both checks pass, no requirement or document SHALL claim that upload-time enforcement of size or type exists, and the system SHALL keep relying on the `HeadObject` check at confirmation.
16. THE local journey SHALL include a case where a confirmation is paused after its claim while a DELETE runs, showing the retryable `409 OPERATION_IN_PROGRESS`, and a case where the lease expires and the DELETE completes with no object left under either prefix.

### Requirement 15: Dev Test Page Extension

**User Story:** As a developer, I want to try uploads in a real browser, so that S3 CORS, headers and progress behavior are checked before Phase 4.

#### Acceptance Criteria

1. THE Dev_Test_Page SHALL provide a native file input with a visible label for choosing a photo, and SHALL work without drag and drop.
2. THE Dev_Test_Page SHALL show per-file upload progress using a `progress` element with an accessible name.
3. THE Dev_Test_Page SHALL announce upload start, completion, failure and capacity, item-limit or type errors in an `aria-live` region.
4. THE Dev_Test_Page SHALL provide native `button` elements to retry, cancel and remove, each with an accessible name that includes the file name.
5. THE Dev_Test_Page SHALL display photo previews from Download_URLs with alternative text taken from the file name.
6. THE Dev_Test_Page SHALL show `pendingUploadCount`, `totalWorkingSize`, the Capacity_Limit, `activeItemCount` and the Item_Limit as numbers.
7. THE Dev_Test_Page SHALL show an error message in a `role="alert"` element when the Backend rejects an Upload_Request.
8. THE Dev_Test_Page SHALL render only in development builds, as in Phase 2.
9. THE Dev_Test_Page SHALL carry no retro or Phase 4 styling and no gallery layout.
10. THE Dev_Test_Page SHALL remain operable by keyboard alone, with visible focus.
11. THE Dev_Test_Page SHALL provide labeled controls to add a note, add a link, edit a note or link, and remove an item.

### Requirement 16: Tests

**User Story:** As a developer, I want focused tests over the file rules, so that the capacity, item-count, generation and cleanup logic can be trusted without exercising AWS.

#### Acceptance Criteria

1. THE Backend tests SHALL exercise the Files_Module against the Fake_Repository and the Fake_Object_Store.
2. THE Backend tests SHALL include property tests (`fast-check`, at least 100 iterations each) for these properties: for any sequence of upload requests, confirmations, cancellations, removals, and note and link adds, edits and removals, `totalWorkingSize` equals the sum of `sizeBytes` over non-removed Photo_Items and never exceeds the Capacity_Limit; `pendingUploadCount` equals the number of pending, non-removed Photo_Items and never goes below 0; `activeItemCount` equals the number of non-removed File_Items and never exceeds the Item_Limit; any declared size above the File_Size_Limit or any type outside the three allowed types is rejected without a state change.
3. THE Backend tests SHALL include a property test that repeating an Upload_Confirmation any number of times leaves `pendingUploadCount` and `totalWorkingSize` the same as confirming once, and that repeating a cancellation leaves the counters the same as cancelling once.
4. THE Backend tests SHALL include a property test for the generation filter: for any set of File_Items and any `publishedGeneration`, the Working_View and the recipient filter from `tech-conventions.md` (used in the test only) return the expected sets, and Save never changes any File_Item.
5. THE Backend tests SHALL cover the cross-tenant case: a Creator of one identity gets `404` for every file operation on another identity's disk and file, identical to a nonexistent one.
6. THE Backend tests SHALL cover disk delete: the Deleting_Marker is set first; file operations on a deleting disk return `404`; every Photo_Item's pending and committed keys and every object under the disk's two prefixes are removed from the Fake_Object_Store, including an orphan that no File_Item references; no other disk's objects are removed; a failure at each step leaves the marker and the remaining data in place; and a repeated delete completes.
7. THE Backend tests SHALL cover the confirmation failure cases: missing object (`404`), `403` mapped to `INTERNAL_ERROR`, size mismatch, content type mismatch, wrong signature, and failure of step 3; and the Release_Procedure failure cases: step 1 failure changes nothing, step 2 failure still succeeds.
8. THE Backend tests SHALL check that no response body contains `PK`, `SK`, `s3Key` or a management token field.
9. THE Backend tests SHALL cover the conditional-failure mapping for item-adding operations: `STALE_WRITE`, `DISK_FULL`, `ITEM_LIMIT_REACHED` and `NOT_FOUND` (deleting), including a disk with no `activeItemCount` attribute.
10. THE Backend tests SHALL cover the confirm and cancel race: a cancellation during a live lease returns `CONFIRMATION_IN_PROGRESS` and changes nothing; a cancellation after commit returns `ALREADY_COMMITTED`; a cancellation after the lease expired succeeds and deletes both the pending and the committed key from the Fake_Object_Store.
11. THE frontend tests SHALL cover the API_Client behaviors in Requirement 13.
12. THE Phase 2 tests SHALL continue to pass, with Save's tests updated for the `totalPublishedSize` copy and the Deleting_Marker condition, and the Phase 2 delete tests updated for the retryable response (Requirement 10, criterion 15).
13. THE Backend tests SHALL cover each interleaving of confirmation and delete using the Fake_Object_Store and Fake_Repository with controlled step ordering: delete before claim (claim returns `404`); claim before delete (delete returns `OPERATION_IN_PROGRESS` while the lease is live, finalizes allowed, then delete completes and no object remains); a crash after copy with no finalize (the lease expires and delete removes the copied object); and a lease that expires during the margin.
14. THE Backend tests SHALL cover the lease rules: a second claim during a live lease fails; a claim after expiry succeeds and invalidates the old token's finalize; finalize with a wrong token fails; the constant rule LEASE_MS at least 3 times the `template.yaml` timeout.
15. THE Backend tests SHALL cover the delete mechanics: pagination of DynamoDB queries and S3 listings across more than one page, `DeleteObjects` responses that contain per-key errors, `BatchWriteItem` unprocessed items, the time budget returning the retryable response, and no Disk_Item deletion before a committed-prefix listing that returned zero keys.
16. THE Backend tests SHALL cover the size and type authority: a stored length that differs from the declaration, and a stored content type that differs from the declaration, each fail verification, release the Reservation, and leave nothing in `committed/`.

### Requirement 17: Error Codes and Responses

**User Story:** As a frontend developer, I want stable error codes for upload failures, so that the UI can tell the creator what went wrong.

#### Acceptance Criteria

1. THE Response_Builder SHALL use these new error codes in Phase 3 in addition to the Phase 2 codes: `UNSUPPORTED_FILE_TYPE`, `FILE_TOO_LARGE`, `DISK_FULL`, `ITEM_LIMIT_REACHED`, `UPLOAD_NOT_FOUND`, `UPLOAD_INVALID`, `ALREADY_COMMITTED`, `CONFIRMATION_IN_PROGRESS` (confirm or cancel found a live lease; retryable) and `OPERATION_IN_PROGRESS` (DELETE has not finished or a lease is still live; retryable).
2. THE Files_Module SHALL build every response through the Response_Builder.
3. THE Backend SHALL return `400` for `UNSUPPORTED_FILE_TYPE`, `FILE_TOO_LARGE` and `UPLOAD_INVALID`, and `409` for `DISK_FULL`, `ITEM_LIMIT_REACHED`, `UPLOAD_NOT_FOUND`, `ALREADY_COMMITTED`, `STALE_WRITE`, `CONFIRMATION_IN_PROGRESS` and `OPERATION_IN_PROGRESS`.
4. THE Backend SHALL include the `{ error, code }` body on every error response, as in Phase 2.
5. THE Response_Builder SHALL support a `Retry-After` header (whole seconds) on `OPERATION_IN_PROGRESS` and `CONFIRMATION_IN_PROGRESS` responses, and THE API_Client SHALL expose it to callers.
6. THE API Gateway CORS configuration SHALL continue to allow `GET`, `POST`, `PUT`, `DELETE` and the `Authorization` and `Content-Type` headers, so no new API-level CORS change is expected.

### Requirement 18: Known Limitations and Documentation

**User Story:** As a developer, I want the Phase 3 gaps written down, so that later phases and reviewers know what is deliberate.

#### Acceptance Criteria

1. THE `README.md` SHALL document how to run the Phase 3 local setup (DynamoDB Local, MinIO, bucket and CORS setup, SAM Local with the endpoint variables, Vite), and SHALL state that no AWS account is required for it.
2. THE `README.md` SHALL list these known limitations: a Committed_Object copied by a confirmation that crashed before finalizing stays until the creator retries, cancels (which deletes it) or deletes the disk (the sweep deletes it), and a confirmation can no longer leave a permanent orphan through a race with delete or cancel; an oversized object can be stored temporarily under `uploads/pending/` because upload-time size enforcement is unproven, is never promoted, and is deleted on failed verification or expires after 7 days; DELETE can return a retryable `409` for up to LEASE_MS plus LEASE_SAFETY_MS after a crashed confirmation; presigned `PUT` is kept provisionally and presigned POST with `content-length-range` is the fallback if enforcement is needed; removed and replaced photos keep their S3 objects until the disk is deleted, so storage that is no longer counted toward capacity can accumulate; superseded and removed File_Items stay as rows until the disk is deleted, so stored rows can exceed 100; no rate limiting on Upload_Requests; abandoned Pending_Objects expire after 7 days but their Photo_Items stay until cancelled; a signed URL stays valid until it expires, including a presigned upload URL issued before a disk delete, whose late object the 7-day lifecycle rule removes; a disk being deleted is hidden until its delete completes.
3. THE `README.md` SHALL state that Phase 3 has not been deployed and that the real-bucket check is deferred until an AWS account exists.
4. THE `README.md` SHALL state the Phase 3 constants in one place: 10 MB per file, 50 MB per disk, 100 items per disk, 15 minutes for Upload_URLs and 5 minutes for Download_URLs.

### Requirement 19: File API Shape

**User Story:** As a frontend developer, I want one consistent file API, so that all three item types are handled the same way.

#### Acceptance Criteria

1. THE Files_Module SHALL expose one generic file collection per disk, with the item type given in the request body, for listing files, adding a note or link, editing a note or link, and removing a file.
2. THE Files_Module SHALL expose upload-specific actions as sub-resources of the same collection: request an upload, confirm an upload, retry an upload, and cancel an upload.
3. WHEN a note or link is edited, THE Files_Module SHALL perform the expire-and-add as one transaction (Requirement 12) and SHALL return the new File_Item with its new `fileId`.
4. THE design SHALL fix the exact paths and methods, and SHALL route them inside the existing single Lambda handler through the Phase 2 Router.

### Requirement 20: Mutations Rejected While Deleting

**User Story:** As a creator, I want a disk that is being deleted to stop accepting changes, so that nothing is written after the delete begins.

#### Acceptance Criteria

1. WHILE the Deleting_Marker is set, THE Backend SHALL reject every Phase 2 disk mutation (rename, restyle, draft edits, Save) and every Phase 3 file operation, and SHALL answer them as a disk that does not exist (`404 NOT_FOUND`).
2. THE rejection SHALL be made by the same atomic conditional write that performs the mutation (a condition on the Disk_Item that the Deleting_Marker is not set), and SHALL NOT be made by a prior read followed by a write, because a read-then-write can be overtaken by a delete.
3. THE only exceptions SHALL be `DELETE` (it resumes) and the FINALIZE step of a confirmation that is already running (Requirement 4, criterion 9).
4. THE tests SHALL check this rule for each Phase 2 mutation route and each Phase 3 file operation route: rename, restyle, draft edit, Save, upload request, confirm claim, retry, cancel, remove, note create, link create, note edit and link edit.
5. THE Phase 2 repository SHALL be extended so each Phase 2 mutation carries the "Deleting_Marker not set" condition and maps its failure to `404 NOT_FOUND`.

### Requirement 21: Counter Transition Table and Invariants

**User Story:** As a developer, I want every counter change written down in one table, so that the counters can be reviewed and tested as a whole instead of operation by operation.

#### Acceptance Criteria

1. THE design SHALL contain a Counter_Transition_Table with one row for each of these operations: photo upload Reservation, confirm claim, confirm finalize, cancel pending, failed-verification release, remove committed photo, create note, create link, edit note, edit link, remove note, remove link, disk delete, and Save.
2. FOR EACH row, THE table SHALL state the conditions checked and the effect on `activeItemCount`, `pendingUploadCount`, `totalWorkingSize`, `totalPublishedSize` and `publishedGeneration` on the Disk_Item, and on the File_Item fields `addedInGeneration`, `removedInGeneration`, `uploadStatus`, `confirmLeaseId` and `confirmLeaseUntil`.
3. THE tests SHALL check, after random operation sequences that include concurrent attempts against the Fake_Repository, that: `activeItemCount` equals the number of creator-visible File_Items; `pendingUploadCount` equals the number of pending File_Items; and `totalWorkingSize` equals the sum of `sizeBytes` over creator-visible Photo_Items.
4. THE tests SHALL check that no operation in the table changes a counter unless its conditions held, and that a failed conditional write changes nothing.

## Assumptions to Confirm

These values and choices were set to keep the phase MVP-sized. They are not all in the steering files, so the owner should confirm or change them during review.

1. Upload_URL lifetime is 15 minutes and Download_URL lifetime is 5 minutes.
2. The Item_Limit is 100 creator-visible items per disk, enforced atomically with the `activeItemCount` attribute on the Disk_Item (a missing attribute counts as 0). This replaces the earlier "count with a consistent query" approach.
3. The Disk_Item gains two attributes beyond the steering data model: `activeItemCount` and the `deleting` marker. This extends the model. It changes no existing rule.
4. The disk-delete sweep also lists and deletes objects by prefix (`uploads/pending/<diskId>/` and `uploads/committed/<diskId>/`). This is a superset of the steering rule, which sweeps only the `s3Key` values of file items, and it needs `s3:ListBucket` (already granted). It exists to remove orphaned committed objects.
5. Verified versus unverified. VERIFIED offline with `@aws-sdk/client-s3` 3.1179.0, `@aws-sdk/s3-request-presigner` 3.1179.0 and `@smithy/signature-v4` 5.7.5: `Content-Length` is signed by default; `Content-Type` is signed only with `signableHeaders: new Set(["content-type"])`; the default client adds `x-amz-checksum-crc32` and `x-amz-sdk-checksum-algorithm` parameters, which disappear with `requestChecksumCalculation: "WHEN_REQUIRED"` (so that setting stays, together with `responseChecksumValidation: "WHEN_REQUIRED"`). NOT VERIFIED: whether real S3 or the MinIO version we run rejects a body of a different length or type. Until Requirement 14, criteria 14 and 15 pass, nothing relies on it.
6. A creator can see and cancel abandoned pending uploads through a separate Pending_Uploads_List, which `tech-conventions.md` does not describe. Without it, a closed tab during an upload would block Save until the creator found the `fileId` again.
7. Save also copies `totalWorkingSize` into `totalPublishedSize` in its existing single `UpdateItem`, and adds the condition that the Deleting_Marker is not set. This stays one conditional write and still touches no File_Item.
8. The backend checks file signatures (the first bytes of the object) in addition to the declared type, as the project brief asks for content checks "where practical".
9. A photo that fails verification at confirmation is released through the Release_Procedure (DynamoDB first, then best-effort S3 deletion), so the creator is not blocked from Save by a bad file.
10. Notes and links do not count toward capacity and are bounded by their own length limits, but they do count toward the Item_Limit.
11. Superseded and removed File_Items remain as rows until the disk is deleted, so stored rows can exceed 100 over many edits.
12. Cancelling a Photo_Item that no longer exists on an owned disk returns success (safe retry), which differs from the `404` that other operations return for an unknown `fileId`.
13. A disk being deleted is hidden from the creator's disk list, and every operation except `DELETE` returns `404`, until the delete completes.
14. The confirmation lease: LEASE_MS is 30,000 ms and must be at least 3 times the Lambda timeout (10 seconds today), with MIN_COPY_LEASE_MS of 15,000 ms and LEASE_SAFETY_MS of 5,000 ms. Cancel and delete both treat a lease as live until LEASE_SAFETY_MS after it expires (slightly more cautious than a plain expiry check for cancel).
15. FINALIZE is allowed while a disk is deleting. It is the one exception, besides DELETE, to rejecting mutations on a deleting disk.
16. DELETE returns a retryable `409 OPERATION_IN_PROGRESS` with `Retry-After` instead of waiting inside the Lambda, both for live leases and when its time budget (6,000 ms) is used up. The Phase 2 delete response set gains this one case.
17. Oversized objects may sit temporarily under `uploads/pending/` (up to 5 GB with a single `PUT` on real S3) because upload-time size enforcement is unproven. This is accepted for the MVP, bounded by the 15-minute URL lifetime, one reserved upload per URL, the 100-item and 50 MB reservation caps, and the Management_Token needed to obtain a URL.
18. Presigned `PUT` is kept provisionally. Presigned POST with `content-length-range` is the fallback if the MinIO or real-bucket check shows signed `Content-Length` is not enforced and a hard guarantee is wanted.
19. Confirmation gains one extra DynamoDB write (the claim), accepted as the price for the lease.
