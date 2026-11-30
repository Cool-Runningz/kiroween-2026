# Implementation Plan: Phase 3 — File Uploads

## Overview

Add photos, notes and links to disks, validated locally only (SAM Local, DynamoDB Local, MinIO, Vite; no AWS account, no deployment). The riskiest unknowns come first: whether a MinIO image can still be pulled and run, how MinIO handles CORS and lifecycle, whether signed `Content-Length` and `Content-Type` are enforced, and whether `HeadObject` on a missing key returns 404 or 403. A decision checkpoint then stops and asks the user before any feature code is written. After that the plan builds, in order: `template.yaml` endpoint variables, the ObjectStore interface with its fake and S3/MinIO implementations, deleting-marker guards on the Phase 2 mutations, the capacity and counter transactions, photo reservation, confirmation (lease), cancellation and the pending list, notes and links, signed download URLs, the Save change, the resumable DELETE sweep, counter invariant tests, the Dev_Test_Page extension with accessibility checks, the end-to-end journey script, and the build journal and README updates. TypeScript throughout (the design is written in TypeScript). No Phase 4 UI, no recipient endpoints, no `GSI2PK`.

## Tasks

- [x] 1. Pre-flight checks and local S3 feasibility (riskiest unknowns first)
  - [x] 1.1 Check what is already running before starting anything
    - Run read-only checks (`lsof -nP -iTCP:3000 -sTCP:LISTEN`, `:5173`, `:8000`, `:9000`, `:9001`, and `docker ps`) to see whether SAM Local, Vite, DynamoDB Local, or a MinIO container is already up
    - Report what is found. Reuse a running process where it matches; never kill or restart a process or container you did not start. If port 9000 or 9001 is taken by something other than MinIO, stop and ask the user which ports to use
    - Repeat this check at the start of tasks 17 and 19
    - _Requirements: 14.3, 14.4_

  - [x] 1.2 Pull and run a pinned MinIO image
    - Try to pull a specific, explicit tag or digest (never `latest`). Community Edition images on Docker Hub are unreliable, so if the first reference fails, try the alternatives the design names (a mirror or rebuild of the last community tag). This is the one place a task starts a container: `docker run -d` with a fixed container name, ports 9000 and 9001, root credentials passed as environment variables (local-only values, not committed), and `MINIO_API_CORS_ALLOW_ORIGIN=http://localhost:5173`
    - Confirm it answers (`curl http://localhost:9000/minio/health/live`) and record the exact image reference, registry and tag/digest that worked in `docs/build-journal.md` as a dated entry
    - IF no usable image can be pulled, STOP and ask the user (this reopens Decided 1). Do not continue to task 3 or later
    - _Requirements: 14.8, 14.15, Decided 1_

  - [x] 1.3 Create the local bucket, CORS and lifecycle setup script
    - Create `backend/scripts/create-local-bucket.mjs` (mirrors `create-local-table.mjs`; uses `@aws-sdk/client-s3` against `http://localhost:9000` with path-style addressing; add `@aws-sdk/client-s3` and `@aws-sdk/s3-request-presigner` to `backend/package.json` at the versions the design verified if they are missing)
    - Create the bucket named in `env.json.example` (`BUCKET_NAME`). Add a 7-day expiration rule on the `uploads/pending/` prefix and no rule on `uploads/committed/`. Make the script safe to re-run
    - CORS: MinIO Community does not support per-bucket `PutBucketCors`. Document in the script header that CORS is the server-wide `MINIO_API_CORS_ALLOW_ORIGIN` variable set in 1.2, and record this difference from the deployed bucket's `CorsRules` in the build journal
    - Verify with a browser-style preflight (`curl -i -X OPTIONS` with `Origin: http://localhost:5173`, `Access-Control-Request-Method: PUT`) that MinIO allows `PUT`, `GET`, `HEAD` for that origin, and read the lifecycle rule back
    - _Requirements: 3.1, 3.2, 14.8, 14.13_

  - [x] 1.4 Scripted enforcement test and HEAD 404 vs 403 check
    - Create `backend/scripts/check-upload-enforcement.mjs`. It signs upload URLs with the design's exact settings (`ContentLength`, `ContentType`, `signableHeaders: new Set(["content-type"])`, both checksum options `"WHEN_REQUIRED"`, signed for `http://localhost:9000`) and then: (a) `PUT`s a body whose length differs from the signed `Content-Length`; (b) `PUT`s with a `Content-Type` that differs from the signed one; (c) `PUT`s a correct body as a control; (d) confirms the signed URL has no `x-amz-checksum-*` or `x-amz-sdk-checksum-algorithm` parameter; (e) runs `HeadObject` on a missing key with the application credentials and records whether MinIO answers 404 or 403
    - Print PASS or INFO per check and exit zero regardless of the enforcement outcome (the result is data, not a failure). Exit non-zero only if the control upload or the checksum check fails
    - Write the result, the exact MinIO image tag, and the SDK versions into `docs/build-journal.md` as a dated entry, whichever way each check goes. Do not claim upload-time enforcement exists unless both mismatch uploads were rejected, and even then state that the real-bucket check is still outstanding
    - _Requirements: 3.8, 3.9, 3.11, 14.9, 14.14, 14.15, Decided 5_

- [x] 2. Decision checkpoint — keep presigned PUT, or fall back to presigned POST
  - Read the results recorded in task 1.4. Use `user_input` to show the user what MinIO did with the length mismatch, the type mismatch, and the missing-key HEAD, and ask whether to (a) keep presigned `PUT` provisionally with `HeadObject` as the authority (the design's default), or (b) switch to presigned POST with `content-length-range` (adds `@aws-sdk/s3-presigned-post`, a multipart upload path, and changes the design and Requirements 1, 3 and 13)
  - STOP and wait for the answer. Do not start task 3 until the user answers. If the user picks (b), stop and report that the design and requirements need revising before further tasks
  - If (a): record the decision in `docs/build-journal.md`, and keep the documented POST fallback in the README task (18.2)
  - _Requirements: 2.17, 3.11, 14.14, 14.15, Decided 5_

- [x] 3. Add S3 endpoint variables to the template
  - [x] 3.1 Add `S3Endpoint` and `S3PublicEndpoint` to `backend/template.yaml` and `backend/env.json.example`
    - Why first: SAM Local drops any `env.json` value whose name the template does not declare, so without these declarations the Lambda container cannot be pointed at MinIO. The Lambda container reaches MinIO at `host.docker.internal`, but the browser reaches it at `localhost`, and a presigned URL's signature covers the host, so two variables are needed
    - Follow the existing `DynamoDbEndpoint` pattern: two `String` parameters with empty defaults, and `S3_ENDPOINT` and `S3_PUBLIC_ENDPOINT` in the function environment. Make no other template change (`S3CrudPolicy` already grants `ListBucket`, `PutObject`, `GetObject`, `DeleteObject`)
    - Add the two keys to `backend/env.json.example` with local values (`http://host.docker.internal:9000`, `http://localhost:9000`). Do not edit or stage the real `backend/env.json`; tell the user to add the same two keys to it, and to add MinIO's local credentials as the design requires
    - Run `sam build` in `backend/` to confirm the template is valid
    - _Requirements: 14.4, 14.5, 14.6, 14.7, 11.8_

- [x] 4. Constants, response helpers and the ObjectStore
  - [x] 4.1 Create `backend/src/lib/fileConstants.ts`
    - Export the named constants from the design: `FILE_SIZE_LIMIT_BYTES`, `CAPACITY_LIMIT_BYTES`, `ITEM_LIMIT`, `UPLOAD_URL_TTL_SECONDS`, `DOWNLOAD_URL_TTL_SECONDS`, `LEASE_MS`, `MIN_COPY_LEASE_MS`, `LEASE_SAFETY_MS`, `DELETE_TIME_BUDGET_MS`, `ALLOWED_PHOTO_TYPES`
    - Add a comment next to `LEASE_MS` telling the reader to revisit it whenever the Lambda timeout changes
    - _Requirements: 2.3, 4.3, 10.10, 18.4_

  - [x] 4.2 Write the lease-constant test (core, not optional)
    - `fileConstants.test.ts`: read `Timeout` from `backend/template.yaml` and assert `LEASE_MS >= 3 * timeoutSeconds * 1000`; assert `MIN_COPY_LEASE_MS < LEASE_MS` and `DELETE_TIME_BUDGET_MS` is below the timeout
    - _Requirements: 4.3, 16.14_

  - [x] 4.3 Extend `src/lib/response.ts` with the Phase 3 codes
    - Add `conflictWithRetry(message, code, retryAfterSeconds)` that sets a `Retry-After` header, and make sure the 400 and 409 helpers accept the new codes: `UNSUPPORTED_FILE_TYPE`, `FILE_TOO_LARGE`, `UPLOAD_INVALID`, `DISK_FULL`, `ITEM_LIMIT_REACHED`, `UPLOAD_NOT_FOUND`, `ALREADY_COMMITTED`, `CONFIRMATION_IN_PROGRESS`, `OPERATION_IN_PROGRESS`
    - Keep CORS headers on every response, and make sure `Retry-After` is exposed to the browser (add it to `Access-Control-Expose-Headers` if the existing helper sets that header; otherwise add it)
    - Extend `response.test.ts` with one example per new helper
    - _Requirements: 17.1, 17.2, 17.3, 17.4, 17.5_

  - [x] 4.4 Define the ObjectStore interface and the S3/MinIO implementation in `src/lib/objectStore.ts`
    - Interface exactly as in the design: `createUploadUrl`, `createDownloadUrl`, `headObject` (null on 404, rethrow everything else including 403), `readFirstBytes`, `copyObject`, `deleteObject`, `deleteObjects` (returns `failedKeys`, inspects the per-key `Errors` list), `listByPrefix` (paginates on `ContinuationToken`/`IsTruncated`); export `getObjectStore()`
    - Upload URL: key `uploads/pending/<diskId>/<fileId>`, `ContentLength`, `ContentType`, 15-minute expiry, `signableHeaders: new Set(["content-type"])`. Download URL: key `uploads/committed/<diskId>/<fileId>`, `ResponseContentDisposition: "attachment"`, `ResponseContentType`, 5-minute expiry
    - Client setup: `requestChecksumCalculation` and `responseChecksumValidation` both `"WHEN_REQUIRED"`; `S3_ENDPOINT` with `forcePathStyle` for the Lambda's own calls; `S3_PUBLIC_ENDPOINT` for the presigning client; the default AWS endpoint when neither is set. Match whatever the scripted check in 1.4 proved works
    - This is the only module that imports `@aws-sdk/client-s3` or the presigner. Log only `{ errorName, context }`; never log a URL
    - _Requirements: 1.3, 1.4, 3.8, 3.10, 8.1, 8.2, 10.11, 10.12, 10.13, 11.1, 11.2, 11.5, 14.1, 14.6, 14.7_

  - [x] 4.5 Create the Fake_Object_Store in `src/test/fakeObjectStore.ts`
    - In-memory `Map` keyed by S3 key holding size, content type and first bytes. `headObject` returns null for absent keys; `copyObject` throws for an absent source; deletes of absent keys are no-ops; `listByPrefix` filters by `startsWith`
    - Test helpers: `seedPendingUpload(diskId, fileId, bytes, contentType)`, `forceHeadError(key, status)`, `forceDeleteFailure(keys)`, a way to cap page size so tests can force pagination, and inspection of all stored keys
    - Fake URLs are deterministic strings with a real-looking `expiresAt`
    - _Requirements: 14.1, 14.2, 14.3_

  - [x] 4.6 Write the signed-URL tests for the real ObjectStore (core, not optional)
    - `objectStore.test.ts`: `getSignedUrl` computes locally with dummy credentials, so no network or Docker is needed. Assert the upload URL's `X-Amz-SignedHeaders` is `content-length;content-type;host`, no `x-amz-checksum-*` or `x-amz-sdk-checksum-algorithm` parameter is present, the key is under `uploads/pending/`, and expiry is 900 seconds. Assert the download URL carries `response-content-disposition=attachment` and the response content type, key under `uploads/committed/`, expiry 300 seconds. Assert that with `S3_PUBLIC_ENDPOINT` set the URL host is the public host
    - _Requirements: 1.3, 3.10, 8.1, 8.2, 14.6_

- [x] 5. Deleting-marker guards on the Phase 2 mutations
  - [x] 5.1 Extend `src/lib/disksRepository.ts` and the disk types
    - Add `activeItemCount?: number` and `deleting?: boolean` to `DiskRecord`. Expose `pendingUploadCount`, `totalWorkingSize`, `totalPublishedSize` live values in the Public_Disk mapper (they already exist; confirm they pass through) and add `activeItemCount` only if the Dev_Test_Page needs it (it does: Requirement 15.6)
    - `updateDiskDraft` and `saveDisk`: add `AND (attribute_not_exists(deleting) OR deleting = :false)` to each `ConditionExpression`; both keep mapping any condition failure to the existing not-found outcome. `saveDisk` also sets `totalPublishedSize = totalWorkingSize` in the same `UpdateItem` (still one write, no File_Item touched)
    - `listDisksByTokenHash` and `countDisksForTokenHash`: exclude disks with the marker set (a `FilterExpression` on the GSI1 query)
    - Do not rewrite `deleteDisk` here; that happens in task 12
    - _Requirements: 5.6, 5.7, 5.8, 5.10, 10.2, 10.3, 20.1, 20.2, 20.5_

  - [x] 5.2 Update `src/test/fakeDisksRepository.ts` to match
    - Add `deleting`, `activeItemCount`, `totalPublishedSize` handling: draft edit and Save reject a deleting disk with the same not-found outcome, Save copies `totalWorkingSize` into `totalPublishedSize`, list and count skip deleting disks, and tests can set the marker and the counters directly
    - _Requirements: 5.7, 5.8, 10.3, 20.1, 20.5_

  - [x] 5.3 Write guard tests for the Phase 2 mutations (core, not optional)
    - Handler tests against the fake: with `deleting = true`, `PUT /disks/{diskId}` (rename and restyle) and `POST /disks/{diskId}/save` return 404 `NOT_FOUND` with a body identical to a nonexistent disk and change nothing; `GET /disks` omits the disk; Save copies `totalWorkingSize` into `totalPublishedSize` and still touches no file item; the existing Phase 2 tests still pass
    - _Requirements: 5.6, 5.7, 5.8, 10.2, 10.3, 16.12, 20.1, 20.4_

- [x] 6. Checkpoint — ObjectStore and guards, then commit
  - Run `npx vitest --run` and `npx tsc --noEmit` in `backend/`; ensure all tests pass, ask the user if questions arise
  - Before committing, check nothing sensitive is staged: stage files by name only, then run `git diff --cached --name-only` and confirm it contains no `backend/env.json`, no `.aws-sam/`, no `node_modules/`, no MinIO credentials, no signed URLs, and no management tokens (`git diff --cached` searched for `X-Amz-Signature`, `Bearer `, `MINIO_ROOT`). Ask the user to confirm before running `git commit`
  - _Requirements: 11.1, 14.4_

- [x] 7. FileStore foundation, validation and the item-adding transaction
  - [x] 7.1 Create `src/lib/fileValidation.ts` and the `FileStore` types in `src/lib/fileStore.ts`
    - Validators: photo declaration (MIME exactly one of three, extension consistent with type case-insensitively, size an integer from 1 to the File_Size_Limit, file name trimmed to 1 to 100 characters), note text (1 to 10,000 trimmed), link URL (`URL` constructor, `http`/`https` only, at most 2,048 characters), link label (1 to 100 trimmed). Error messages name the rule and never echo the submitted value. Reuse `parseRequestBody` from `validation.ts`
    - In `fileStore.ts`, define `FileRecord`, the outcome types and the `FileStore` interface from the design (stub the methods later tasks implement) and export `getFileStore()` following the `getDisksRepository()` caching pattern
    - _Requirements: 1.5, 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 2.18, 12.3, 12.4, 12.5, 12.11_

  - [x] 7.2 Implement the DynamoDB item-adding transaction and reads in `fileStore.ts`
    - `reservePhotoUpload` and `createNoteOrLink`: one `TransactWriteItems` of an `Update` on the Disk_Item (condition: deleting not set, `publishedGeneration = :expected`, `if_not_exists(activeItemCount, 0) < 100`, and for photos `totalWorkingSize + :size <= 50 MB`; effect: `activeItemCount` plus 1 via `if_not_exists`, and for photos `totalWorkingSize` plus size and `pendingUploadCount` plus 1) and a `Put` of the File_Item guarded by `attribute_not_exists(PK)`. Ownership is part of the Disk_Item condition (`GSI1PK = :mgmt`)
    - On `TransactionCanceledException`, one `GetItem` on the Disk_Item to classify: not found, not owned or deleting gives `not-found`; generation mismatch gives `stale`; item count gives `item-limit`; capacity gives `disk-full`
    - Reads: `listWorkingFiles` (one consistent `Query` on `PK` with `SK` beginning `FILE#`, partitioned into committed working files and pending uploads, returns null for not-found, not-owned or deleting) and `getFile`
    - Never decide a limit by querying and then writing. On SDK errors log only `{ errorName, context }`
    - _Requirements: 1.1, 1.6, 1.7, 2.8, 2.9, 2.10, 2.11, 2.12, 2.13, 2.14, 2.15, 2.16, 2.19, 2.20, 5.12, 6.11, 7.1, 7.2, 12.1, 12.2_

  - [x] 7.3 Create the in-memory fake in `src/test/fakeFileStore.ts`
    - Implements `FileStore` over the same state object as `fakeDisksRepository`, reproducing every condition from 7.2 (ownership, deleting, generation, item limit, capacity, missing `activeItemCount` as 0) and the same outcomes. Add a way for tests to set clock time, set the marker, and inspect every File_Item and counter
    - _Requirements: 14.2, 14.3, 16.1_

  - [ ]* 7.4 Write validation property tests
    - **Property 6: Type and size declarations outside the documented bounds are always rejected before any S3 or DynamoDB effect** (at the validator level here; the state-effect half is checked again in 8.2)
    - **Property 10: Validation accepts exactly the inputs within the documented bounds**
    - **Validates: Requirements 2.1, 2.2, 2.3, 12.3, 12.4, 12.5**
    - Include boundary examples: exactly 10,485,760 bytes and one more; 0 bytes; `.JPG` with `image/jpeg`; `.png` with `image/jpeg`; `javascript:` and `file:` links; 2,048 versus 2,049 characters
    - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 12.3, 12.4, 12.5_

- [x] 8. Photo upload request, retry, listing and previews
  - [x] 8.1 Create `src/modules/files.ts` with the request, retry and list handlers and register the routes
    - `requestUploadHandler` (`POST /disks/{diskId}/files/uploads`): authenticate, validate UUID and body, validate the declaration before any S3 call, generate `fileId`, read the disk for `publishedGeneration`, call `reservePhotoUpload`, then `createUploadUrl`, return 201 with `{ file, uploadUrl, uploadUrlExpiresAt }` and `Cache-Control: no-store`. Map outcomes: `stale` to `STALE_WRITE`, `disk-full` to `DISK_FULL`, `item-limit` to `ITEM_LIMIT_REACHED`, `not-found` to `NOT_FOUND`. Ignore client-supplied `fileId`, `uploadStatus`, `s3Key`, generations. Never store a URL
    - `retryUploadHandler` (`POST .../uploads/{fileId}/retry`): ownership check, pending photo only, return a fresh URL for the same key without changing any counter
    - `listFilesHandler` (`GET /disks/{diskId}/files`): return `{ files, pendingUploads }` with `Cache-Control: no-store`; each committed photo gets a fresh `downloadUrl` and `downloadUrlExpiresAt`; never include `PK`, `SK`, `s3Key`, lease fields, or tokens; no Download_URL for a removed photo
    - Register the three routes in `src/app.ts` (the Phase 2 router needs no change). Injectable store dependencies, as in `disks.ts`
    - Run `npx tsc --noEmit` and `sam build`
    - _Requirements: 1.1, 1.2, 1.4, 1.7, 1.8, 1.9, 1.10, 1.11, 2.7, 6.1, 6.11, 6.12, 6.13, 7.3, 7.4, 7.5, 7.6, 7.7, 8.3, 8.4, 8.6, 8.7, 11.3, 11.4, 19.1, 19.2, 19.4_

  - [x] 8.2 Write handler tests for request, retry and list
    - Against the fakes: successful request creates a pending item with `addedInGeneration = publishedGeneration + 1` and returns a URL with `no-store`; bad type, extension mismatch and 10 MB plus one return `UNSUPPORTED_FILE_TYPE` or `FILE_TOO_LARGE` with no item, no counter change and no URL signed; `STALE_WRITE`, `DISK_FULL`, `ITEM_LIMIT_REACHED` and deleting `NOT_FOUND` each return the right code, including on a disk with no `activeItemCount`; cross-tenant access returns 404 identical to nonexistent; no response contains `PK`, `SK`, `s3Key`, a lease field or a token; retry changes no counter; list separates pending from committed
    - _Requirements: 1.1, 1.8, 2.4, 2.5, 2.7, 2.11, 2.12, 2.13, 2.14, 2.20, 6.1, 6.11, 6.12, 16.5, 16.8, 16.9_

- [x] 9. Confirmation (lease), cancellation and release
  - [x] 9.1 Implement claim, finalize, release and cancel in `fileStore.ts` and `fakeFileStore.ts`
    - `claimConfirmation`: `TransactWriteItems` of an `Update` on the File_Item (condition `uploadStatus = pending` and lease absent or expired; sets a new random `confirmLeaseId` and `confirmLeaseUntil = now + LEASE_MS`) and a `ConditionCheck` on the Disk_Item that the marker is not set. On failure, read the item to return `already-committed`, `lease-live`, or `not-found`
    - `finalizeConfirmation`: `TransactWriteItems` setting `uploadStatus = committed` and the committed `s3Key`, removing the lease fields, and decrementing `pendingUploadCount`; conditional on `uploadStatus = pending` and `confirmLeaseId` equal to the caller's token; no `deleting` condition (the one exemption); never changes `activeItemCount` or `totalWorkingSize`; an already-committed failure returns `already-done`
    - `releaseLeaseBestEffort`; `releaseReservation` (one DynamoDB-only transaction: delete the pending item conditional on pending and (no Lease_Live or the caller's own token), decrement `pendingUploadCount`, `totalWorkingSize` by `sizeBytes` and `activeItemCount`); `cancelPendingUpload` returning `cancelled`, `already-gone`, `already-committed`, or `lease-live`. Counters must never go below 0
    - Lease_Live is `confirmLeaseUntil + LEASE_SAFETY_MS > now`; a new claim uses plain expiry. Take the clock from an injectable function so tests control time
    - _Requirements: 4.2, 4.8, 4.9, 4.10, 4.12, 4.16, 4.17, 4.18, 5.1, 5.2, 5.3, 5.4, 5.5, 5.11, 6.2, 6.3, 6.5, 6.8, 6.9, 6.10, 10.4_

  - [x] 9.2 Add `confirmUploadHandler` and `cancelUploadHandler` to `src/modules/files.ts` and register routes
    - Confirm, in order: claim (map failures per 4.12); `headObject` (null gives release lease best-effort plus 409 `UPLOAD_NOT_FOUND`; any other error gives release lease plus 500 `INTERNAL_ERROR`, never `UPLOAD_NOT_FOUND`); compare length and content type to the declaration; `readFirstBytes` and compare to the JPEG, PNG or WebP signature; on any disagreement apply the Release_Procedure with the invocation's own token and return 400 `UPLOAD_INVALID`, then delete both S3 keys best-effort; check at least `MIN_COPY_LEASE_MS` remains (otherwise release and return `CONFIRMATION_IN_PROGRESS` with `Retry-After`); `copyObject`; finalize; best-effort delete of the pending object. A retry on an already-committed photo returns success without calling S3
    - Cancel: Release_Procedure step 1 in DynamoDB first, then best-effort delete of both the pending and committed keys; `lease-live` returns `CONFIRMATION_IN_PROGRESS` with `Retry-After`; `already-committed` returns `ALREADY_COMMITTED`; already gone returns 200
    - Same 404 for a `fileId` that does not exist, belongs to another disk, or belongs to another identity. Register `POST .../uploads/{fileId}/confirm` and `.../cancel` in `app.ts`
    - _Requirements: 4.1, 4.4, 4.5, 4.6, 4.7, 4.11, 4.13, 4.14, 4.15, 4.20, 4.21, 6.2, 6.3, 6.4, 6.5, 6.6, 6.7, 6.8, 6.9, 6.10, 17.1, 17.3, 17.5_

  - [ ]* 9.3 Write confirmation, lease and cancellation tests
    - Example tests with controlled time: HEAD 404, HEAD 403 mapped to `INTERNAL_ERROR`, size mismatch, content-type mismatch, wrong signature (each releases the Reservation and leaves nothing in `committed/`), step 3 failure still succeeds, release step 2 failure still succeeds, step 1 failure changes nothing; second claim during a live lease fails; claim after expiry succeeds and the old token's finalize fails; finalize with a wrong token fails; cancel during a live lease returns `CONFIRMATION_IN_PROGRESS` and changes nothing; cancel after commit returns `ALREADY_COMMITTED`; cancel after expiry succeeds and removes both keys
    - **Property 3: Repeating confirmation or cancellation is the same as doing it once**
    - **Property 4: Exactly one lease is ever live for a given file**
    - **Property 5: Verification failure always releases the reservation and leaves nothing committed**
    - **Validates: Requirements 2.17, 4.2, 4.4, 4.5, 4.10, 4.15, 4.16, 4.21, 6.6, 6.8, 16.3, 16.7, 16.10, 16.14, 16.16**
    - _Requirements: 4.10, 4.13, 4.14, 4.15, 4.16, 6.5, 6.6, 6.8, 6.9, 6.10, 16.7, 16.10, 16.14, 16.16_

- [x] 10. Notes, links and removal
  - [x] 10.1 Implement `editNoteOrLink` and `removeFile` in `fileStore.ts` and `fakeFileStore.ts`
    - Edit: one `TransactWriteItems` of an `Update` on the old item (`removedInGeneration = publishedGeneration + 1`, conditional on it having none), a `Put` of the new item (new `fileId`, same type, `addedInGeneration = publishedGeneration + 1`), and a `ConditionCheck` on the Disk_Item (owner, deleting not set, `publishedGeneration = :expected`). `activeItemCount` unchanged and no item-limit check
    - Remove: one transaction setting `removedInGeneration` (conditional on none) and decrementing `activeItemCount`, plus `totalWorkingSize` for a photo, on the Disk_Item (deleting not set, generation matches). No File_Item or S3 object is deleted. Removing a pending photo goes through cancel, not here
    - _Requirements: 5.5, 9.1, 9.2, 9.3, 9.4, 9.5, 9.6, 9.7, 12.6, 12.7, 12.8, 12.12_

  - [x] 10.2 Add `createFileHandler`, `editFileHandler` and `removeFileHandler` to `src/modules/files.ts` and register routes
    - `POST /disks/{diskId}/files` (note or link by body `type`, 201 with `{ file }`), `PUT /disks/{diskId}/files/{fileId}` (200 with the new `fileId`; 404 if the old id is already removed), `DELETE /disks/{diskId}/files/{fileId}` (200 `{ fileId }`; 404 if already removed; `STALE_WRITE` on a generation mismatch)
    - Bodies are validated with `fileValidation.ts` and treated as plain text
    - _Requirements: 9.1, 9.3, 9.7, 12.1, 12.2, 12.3, 12.4, 12.5, 12.6, 12.8, 12.10, 12.11, 12.12, 19.1, 19.3_

  - [ ]* 10.3 Write note, link and removal tests
    - **Property 9: Non-destructive edit preserves `activeItemCount` and never fails on the item limit**
    - **Validates: Requirements 12.3, 12.6, 12.7, 13.7**
    - Examples: edit at exactly 100 items succeeds; an edit with the old `fileId` after an edit returns 404; remove sets `removedInGeneration` without deleting the item or S3 object; remove of an already-removed item returns 404; recipients' generation filter (test helper only) still sees the old item until Save
    - _Requirements: 9.1, 9.2, 9.3, 12.6, 12.7, 16.4_

- [x] 11. Counter invariants (core)
  - [x] 11.1 Write the randomized counter invariant tests (core, not optional)
    - `fast-check`, at least 100 runs, tagged with the design property. Generate sequences of reserve, claim, finalize, cancel, failed-verification release, remove, create and edit note and link, remove note and link against the fakes, with random sizes, types and generations
    - **Property 1: Counters always equal their defining sets** (checked after every operation, not just at the end; `activeItemCount` never above 100, `totalWorkingSize` never above the Capacity_Limit, nothing negative)
    - **Property 2: A failed condition changes nothing** (a snapshot before and after every rejected operation is identical)
    - **Property 7: The Working_View and Pending_Uploads_List are exactly the filtered sets the generation rule defines** (include the recipient filter as a test helper; Save never changes any File_Item)
    - **Validates: Requirements 2.15, 5.1, 5.2, 5.3, 5.11, 6.11, 6.12, 7.1, 7.8, 16.2, 16.4, 21.3, 21.4**
    - _Requirements: 2.15, 5.1, 5.2, 5.3, 5.11, 16.2, 16.4, 21.3, 21.4_

  - [x] 11.2 Write the concurrency invariant tests (core, not optional)
    - Using `Promise.all` against the fakes (with the fake yielding between its read and write steps so interleavings occur): many simultaneous reservations near 100 items and near 50 MB; a confirm racing a cancel; repeated simultaneous confirms; a note edit racing a remove. After each run assert the three counter invariants and that the limits were not exceeded
    - _Requirements: 2.15, 2.16, 4.21, 21.3, 21.4_

  - [ ]* 11.3 Write DynamoDB Local integration tests for the critical transactions
    - Gated behind an environment variable so `npm test` needs no Docker. Create the table with `scripts/create-local-table.mjs` logic, then run one representative example each against the real service: the item-adding transaction (success and each classified failure), claim, finalize (including a repeat), release, edit, and the Save change. This catches a condition-expression error that the design and the fakes might share
    - Do not start DynamoDB Local from the task; skip with a clear message when it is not reachable
    - _Requirements: 2.8, 2.9, 4.2, 4.8, 6.3, 12.6, 16.1, 21.4_

- [x] 12. Resumable disk delete with sweep
  - [x] 12.1 Add the delete helpers to `fileStore.ts` and `fakeFileStore.ts`
    - `startDiskDeletion` (conditional `UpdateItem` `SET deleting = true`, condition `attribute_exists(PK) AND GSI1PK = :hash`, succeeds whether or not already set), `listAllFileItemsForDelete` (consistent-read `Query`, follows `LastEvaluatedKey`), `deleteFileItems` (`BatchWriteItem` chunks of 25, retries `UnprocessedItems` with backoff), `finishDiskDeletion` (deletes the Disk_Item only; never the Identity_Item)
    - _Requirements: 10.1, 10.4, 10.5, 10.11, 10.16_

  - [x] 12.2 Rewrite `deleteDisk` as the resumable sweep in `lib/disksRepository.ts` and `modules/disks.ts`
    - Order per invocation: set the marker (404 if not owned or missing); drain check (any Lease_Live item returns 409 `OPERATION_IN_PROGRESS` with `Retry-After` and leaves everything in place); sweep S3 (every `s3Key` plus a listing of `uploads/committed/<diskId>/` and `uploads/pending/<diskId>/`, exact prefixes with the trailing slash, `deleteObjects` in batches with the `failedKeys` check); delete the File_Items; final listing of `committed/<diskId>/`, deleting anything found and never deleting the Disk_Item unless the listing is empty; delete the Disk_Item last
    - Check `DELETE_TIME_BUDGET_MS` before each page of work; when used up, return the retryable 409 with a short `Retry-After`. Any step failure returns 500 `INTERNAL_ERROR` and leaves the marker and remaining data in place. A completed delete still returns 200 `{ diskId }`, a repeat after completion still returns 404
    - Update the existing Phase 2 delete tests for the new response and the S3 sweep
    - _Requirements: 10.1, 10.2, 10.4, 10.5, 10.6, 10.7, 10.8, 10.9, 10.10, 10.11, 10.12, 10.13, 10.14, 10.15, 10.16, 10.17, 10.18, 16.12_

  - [x] 12.3 Write the core delete tests (core, not optional)
    - Marker is set first and file operations on a deleting disk return 404; every pending and committed key and every object under the disk's two prefixes is removed, including an orphan no File_Item references; another disk's objects survive; the Identity_Item survives; a failure at each step leaves the marker and remaining data in place and a repeated DELETE completes; the Disk_Item is not deleted while the final committed listing returns keys
    - _Requirements: 10.1, 10.2, 10.4, 10.7, 10.12, 10.14, 10.16, 16.6, 16.15_

  - [ ]* 12.4 Write the confirm-versus-delete interleaving and mechanics tests
    - Controlled step ordering against the fakes: delete before claim (claim returns 404); claim before delete (delete returns `OPERATION_IN_PROGRESS` while the lease is live, finalize is still allowed, then delete completes with no object left); crash after copy with no finalize (lease expires, delete removes the copied object); lease expiring inside the safety margin. Mechanics: more than one page of DynamoDB results and S3 listings, `DeleteObjects` per-key errors, `BatchWriteItem` unprocessed items, the time budget returning the retryable response
    - _Requirements: 4.22, 10.5, 10.8, 10.10, 10.11, 10.12, 16.13, 16.15_

- [x] 13. One-test-per-route deleting matrix
  - [x] 13.1 Write the deleting-matrix test (core, not optional)
    - One named test per row of the design's matrix, against the fakes and through the router: rename, restyle, draft edit, Save, upload request, confirm claim, retry, cancel, remove, note create, link create, note edit, link edit each return 404 `NOT_FOUND` on a disk with `deleting = true` and leave all state unchanged; DELETE resumes (not 404); a finalize for a lease claimed before the marker was set still proceeds
    - _Requirements: 10.2, 10.4, 20.1, 20.2, 20.3, 20.4, 4.9_

  - [ ]* 13.2 Write the property form of the deleting guard
    - **Property 8: Every Phase 2 and Phase 3 mutation is rejected identically while a disk is deleting**
    - **Validates: Requirements 20.1, 20.2, 20.3**
    - _Requirements: 20.1, 20.2, 20.3_

- [x] 14. Checkpoint — backend complete, then commit
  - Run `npx vitest --run` and `npx tsc --noEmit` in `backend/`, and `sam build`; confirm `template.yaml` changed only by the two endpoint parameters and variables
  - Ensure all tests pass, ask the user if questions arise
  - Before committing, check nothing sensitive is staged (same procedure as task 6: stage by name, `git diff --cached --name-only`, search the staged diff for `X-Amz-Signature`, `Bearer `, `MINIO_ROOT`, and confirm `backend/env.json` is not staged). Ask the user to confirm before running `git commit`
  - _Requirements: 11.1, 14.3, 14.5, 16.1_

- [x] 15. Frontend API client and Dev_Test_Page
  - [x] 15.1 Create `frontend/src/api/files.ts` and expose `Retry-After`
    - Typed functions for request upload, confirm, retry, cancel, list, add note, add link, edit note or link (returns the new file), remove; all use the existing `request()` helper with the token option. `ApiError` gains an optional `retryAfterSeconds` read from the `Retry-After` header
    - `uploadToUrl(uploadUrl, file, onProgress)` uses `XMLHttpRequest` for `upload.onprogress`, sets `Content-Type` to the declared MIME type, sends no `Authorization` header, and throws a distinct `UploadTransferError` on a network failure or non-2xx from S3
    - Keep upload and download URLs in memory only
    - Verify `tsc --noEmit` passes in `frontend/`
    - _Requirements: 3.3, 3.4, 3.5, 3.6, 11.6, 13.1, 13.2, 13.3, 13.4, 13.5, 13.7, 17.5_

  - [ ]* 15.2 Write API client tests
    - Mocked `fetch` and `XMLHttpRequest`: `Authorization` attached to Backend calls and absent on the S3 `PUT`; progress callback receives fractions; non-2xx throws `ApiError` with `status`, `code`, `retryAfterSeconds`; a failed S3 transfer throws `UploadTransferError`; edit returns the new `fileId`
    - _Requirements: 13.4, 13.6, 13.7, 16.11_

  - [x] 15.3 Extend `frontend/src/dev/DisksDevTestPage.tsx` with a files section
    - Labeled native file input (`accept` the three types), no drag and drop; per-file `progress` element with an accessible name; native retry, cancel and remove buttons whose accessible names include the file name; previews as `img` with the file name as alt text; labeled controls to add a note, add a link, edit and remove either; counters shown as numbers (`pendingUploadCount`, `totalWorkingSize` of 50 MB, `activeItemCount` of 100); `role="alert"` for Backend rejections; an `aria-live="polite"` region announcing upload start, progress milestones, completion, failure and item changes; a delete-disk control that repeats on `OPERATION_IN_PROGRESS` using `Retry-After`
    - Dev-only (`import.meta.env.DEV`), plain styling, no retro or gallery layout, fully keyboard-operable with visible focus; URLs and tokens are held in component state only and never logged
    - _Requirements: 8.8, 11.6, 15.1, 15.2, 15.3, 15.4, 15.5, 15.6, 15.7, 15.8, 15.9, 15.10, 15.11_

  - [x] 15.4 Run automated accessibility and keyboard checks on the page
    - Add an axe check (`axe-core` through a vitest and jsdom test, adding dev dependencies and a jsdom environment only if they are missing; say so in the commit notes) that renders the page with a populated state and asserts no violations. Record a manual keyboard pass (file input, upload, retry, cancel, remove, note and link forms, focus visible, live regions) and a short screen-reader check of the upload flow in `docs/build-journal.md`
    - _Requirements: 15.2, 15.3, 15.4, 15.10_

- [x] 16. Journey and CORS scripts
  - [x] 16.1 Create `backend/scripts/phase3-journey.sh`
    - Bash with `curl` and the AWS-free helpers already used by `phase2-journey.sh`; takes `API_URL` and an optional SAM Local log file; must not start Docker, DynamoDB Local, MinIO, SAM Local or Vite. Prints PASS or FAIL per step and exits non-zero on failure; every `GET /disks` assertion uses the same bounded-retry helper as Phase 2
    - Steps: create disk; request upload; `PUT` bytes to the signed URL (a real tiny JPEG, PNG and WebP); confirm; list shows a preview URL that fetches the bytes; remove; cancel a second pending upload; capacity rejection (declare sizes past 50 MB across uploads); item-limit rejection (fill to 100 with notes); type rejection; note and link add and edit and remove; HEAD of a missing key surfaces as `UPLOAD_NOT_FOUND` and a forced 403 case surfaces as `INTERNAL_ERROR` where it can be produced; Save copies `totalPublishedSize`; a confirmation paused after its claim while DELETE runs returns `OPERATION_IN_PROGRESS`, and after the lease expires DELETE completes with nothing left under either prefix (pause by seeding an unexpired lease through a small helper against DynamoDB Local); DELETE sweeps every object
    - With a log file argument, fail if a management token or `X-Amz-Signature` appears in it
    - _Requirements: 4.13, 4.14, 10.7, 10.17, 11.1, 14.9, 14.10, 14.11, 14.12, 14.16_

  - [x] 16.2 Extend `backend/scripts/check-cors.sh` for the new routes
    - Add preflight checks for `/disks/{diskId}/files`, `/disks/{diskId}/files/uploads`, `/disks/{diskId}/files/{fileId}` and `/disks/{diskId}/files/uploads/{fileId}/confirm` with `Origin: http://localhost:5173`, asserting the allowed origin, `Authorization` and `Content-Type` headers, and `GET`, `POST`, `PUT`, `DELETE`; assert the CORS headers on a 409 with `Retry-After` and that `Retry-After` is exposed. Add a MinIO preflight for `PUT` on a signed URL
    - If a check fails, limit the fix to CORS headers or OPTIONS handling
    - _Requirements: 3.2, 17.5, 17.6, 14.8_

- [x] 17. Checkpoint — local stack journey and browser run (user-run)
  - Repeat the process and port check from task 1.1 first, and reuse whatever is already running. The user starts the long-running pieces in their own terminals: DynamoDB Local, MinIO (task 1.2 command), `node scripts/create-local-table.mjs`, `node scripts/create-local-bucket.mjs`, `sam local start-api --port 3000 --env-vars env.json`, and `npm run dev` in `frontend/`. Tasks must not start these servers
  - Run `scripts/phase3-journey.sh` (passing the SAM Local log file if captured) and `scripts/check-cors.sh` and confirm every step passes
  - In the browser at `http://localhost:5173`, through the Dev_Test_Page: upload each of the three types with progress, retry after stopping MinIO briefly, cancel, preview (this settles whether a `Content-Disposition: attachment` response renders in an `img`; if it does not, report it and ask the user before building the `inline` variant), note and link add and edit, remove, capacity and item-limit messages, Save, and delete the disk. Confirm no CORS errors in the console and that 4xx and 409 bodies are readable on the page
  - Ensure all tests pass, ask the user if questions arise
  - _Requirements: 8.8, 14.8, 14.9, 14.10, 14.11, 14.16, 15.10_

- [x] 18. Build journal and README
  - [x] 18.1 Update `docs/build-journal.md`
    - Add a dated Phase 3 entry covering: the MinIO image tag and registry that worked, the enforcement and HEAD results (if not already complete from 1.4), the MinIO CORS difference, the `img` and `attachment` result from task 17, the keyboard and screen-reader pass from 15.4, and what remains unverified against a real bucket
    - _Requirements: 14.9, 14.14, 14.15, 18.3_

  - [x] 18.2 Document the Phase 3 local workflow and limitations in `README.md`
    - Local setup: DynamoDB Local, MinIO (pinned image, credentials via local environment variables, server-wide CORS variable), `create-local-bucket.mjs`, `env.json` keys, SAM Local, Vite, then the journey and CORS scripts; state that no AWS account is needed
    - State the constants in one place (10 MB per file, 50 MB per disk, 100 items, 15-minute upload URLs, 5-minute download URLs)
    - List the known limitations from Requirement 18.2 in full, including that the 50 MB cap is a reservation cap and not a physical storage bound, that presigned `PUT` is provisional with presigned POST and `content-length-range` as the documented fallback, and that MinIO and S3 CORS configuration differ
    - State that Phase 3 is not deployed and that one real-bucket check (signing, CORS, HEAD 404, signed-header enforcement) is deferred until an AWS account exists
    - _Requirements: 13.1, 14.13, 14.15, 18.1, 18.2, 18.3, 18.4_

- [x] 19. Final checkpoint — Phase 3 complete, then commit
  - Repeat the process and port check from task 1.1. Run `npx vitest --run` and `npx tsc --noEmit` in `backend/` and `frontend/`; confirm `template.yaml` changed only by the two endpoint parameters and variables, no AWS account or credentials were needed, and no recipient endpoint, `GSI2PK` write or Phase 4 styling was added
  - Before committing, check nothing sensitive is staged: stage files by name, run `git diff --cached --name-only`, confirm no `backend/env.json`, `.aws-sam/`, `node_modules/`, MinIO credentials, signed URLs, or management tokens, and search the staged diff for `X-Amz-Signature`, `Bearer `, `MINIO_ROOT`. Ask the user to confirm before running `git commit`
  - Ensure all tests pass, ask the user if questions arise
  - _Requirements: 11.1, 14.3, 14.5, 18.1, 18.3_

## Notes

- Tasks marked with `*` are optional test sub-tasks. These tests are deliberately not optional: the lease-constant test (4.2), the signed-URL tests (4.6), the Phase 2 guard tests (5.3), the counter invariant and concurrency tests (11.1, 11.2), the core delete tests (12.3) and the deleting matrix (13.1).
- Tasks 1 and 2 come first because MinIO availability, CORS behavior, signed-header enforcement and HEAD 404 versus 403 are the unknowns most likely to change the design. Task 2 stops and asks the user before any feature work.
- The only container a task starts is the pinned MinIO in task 1.2. No task starts DynamoDB Local, SAM Local, or Vite; the user runs those. Always check for running processes first and never stop one you did not start.
- Presigned `PUT` stays provisional. `HeadObject` size, content-type and signature checks at confirmation are the only enforcement anything relies on. Presigned POST with `content-length-range` is the documented fallback and is not built.
- Phase 2's `deleteDisk` is the one Phase 2 function substantially rewritten (task 12.2). Phase 2's Save gains the `deleting` condition and the `totalPublishedSize` copy and stays one `UpdateItem` that touches no File_Item.
- Out of scope: the desk UI (Phase 4), recipient endpoints, `GSI2PK`, share links (Phase 5), deployment, and any real-bucket check.
- Commit checkpoints are tasks 6, 14 and 19. Each requires the sensitive-file check and the user's confirmation before `git commit`.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1"] },
    { "id": 1, "tasks": ["1.2"] },
    { "id": 2, "tasks": ["1.3"] },
    { "id": 3, "tasks": ["1.4"] },
    { "id": 4, "tasks": ["2"] },
    { "id": 5, "tasks": ["3.1"] },
    { "id": 6, "tasks": ["4.1", "4.3"] },
    { "id": 7, "tasks": ["4.2", "4.4", "5.1"] },
    { "id": 8, "tasks": ["4.5", "4.6", "5.2"] },
    { "id": 9, "tasks": ["5.3"] },
    { "id": 10, "tasks": ["6"] },
    { "id": 11, "tasks": ["7.1"] },
    { "id": 12, "tasks": ["7.2"] },
    { "id": 13, "tasks": ["7.3", "7.4"] },
    { "id": 14, "tasks": ["8.1", "9.1"] },
    { "id": 15, "tasks": ["8.2", "9.2", "10.1"] },
    { "id": 16, "tasks": ["9.3", "10.2", "12.1"] },
    { "id": 17, "tasks": ["10.3", "11.1", "11.2", "11.3", "12.2"] },
    { "id": 18, "tasks": ["12.3", "12.4"] },
    { "id": 19, "tasks": ["13.1", "13.2"] },
    { "id": 20, "tasks": ["14"] },
    { "id": 21, "tasks": ["15.1", "16.1", "16.2"] },
    { "id": 22, "tasks": ["15.2", "15.3"] },
    { "id": 23, "tasks": ["15.4"] },
    { "id": 24, "tasks": ["17"] },
    { "id": 25, "tasks": ["18.1", "18.2"] },
    { "id": 26, "tasks": ["19"] }
  ]
}
```
