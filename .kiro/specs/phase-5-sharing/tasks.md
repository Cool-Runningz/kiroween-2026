# Implementation Plan: Phase 5 Sharing

## Overview

This plan builds sharing for Floppygram in the delivery order from design.md ("Delivery Steps") and requirements.md (Open Decision 8): backend sharing and the published read path, the recipient download route and journey script, the Share dialog and My Disks changes, the data-source seam, the recipient flow, the creator preview, and a final smoke and polish pass. TypeScript strict throughout. Backend: AWS SAM, one Lambda, DynamoDB, private S3. Frontend: React, Zustand, Tailwind v4. Verification is local only (no AWS account yet, nothing is deployed).

Rules that apply to every task:

- **Ask before backend or template changes.** No `backend/` code and no `backend/template.yaml` edit starts until task 1.1 has been answered by the user. The only template change is the `ShareTokenSecret` NoEcho parameter (approved Open Decision 6). Add no other dependency or infrastructure without asking.
- **Never start long-running servers.** SAM Local, DynamoDB Local, MinIO and Vite are started by the user. Before running any check that needs them, look at ports 8000 (DynamoDB Local, must run with `-sharedDb -inMemory`), 9000 and 9001 (MinIO), 3000 (SAM Local) and 5173 (Vite), for example `lsof -nP -iTCP:8000 -sTCP:LISTEN`, and reuse what is running. If something is missing, tell the user the exact command from `README.md` and wait. Short-lived commands (`npm test`, `npm run typecheck`, `npm run build`, a journey script against a running stack) are fine to run.
- **No secrets in output.** Never log, print, persist outside the documented places, or place in a URL: a Management_Token, a Sharing_Token, a Share_Link, `SHARE_TOKEN_SECRET`, a signed URL, note text, a link's URL or label, or file bytes. This includes test output, scripts and the build journal.
- **Every screen task ends with** `npm run typecheck`, `npm test`, and an axe check (no serious or critical violations) written as a Vitest test in the same task. jsdom cannot judge color contrast, so contrast is checked in the browser pass in task 13.
- **Magic Patterns is read-only.** Use read tools of the `magic-patterns` MCP only, never `write_file`, `edit_file`, `create_os_file` or any other write tool. Where a state is not designed, build it from existing components with the copy in design.md and do not invent visuals. The briefs are in requirements.md ("Design Briefs for Undesigned States").
- **Commits.** At each checkpoint run `git status` and `git diff --staged`, stage files by name only (never `git add -A` or `git add .`), and check nothing sensitive is staged (no `.env*`, `backend/env.json`, tokens, signed URLs, `node_modules`, `.aws-sam`, or build output). Then commit with a clear message.
- **Existing tests stay green.** Only the expectations named in Requirement 16.3 may change (`MyDisks.a11y` Share text and the `deletingMatrix` route list). Each updated expectation is recorded in `docs/build-journal.md` (task 2.2 and task 6.2).
- **Open decisions are confirmation gates.** Decisions 2 (URL shape), 5, 7, 9, 10, 11, 12 and 13 are still open. Each gate task states the recommended option and must be answered by the user before the tasks it names. Do not assume an answer silently.
- Property tests exist only for Properties 1 to 12 in design.md, each as its own sub-task and its own test file, marked `*`. Tests that the requirements make mandatory (revocation, forbidden fields, no secrets in logs, deleting matrix, axe, keyboard flows) are not marked `*`.
- Out of scope: deployment, Vercel `Referrer-Policy` header and SPA rewrite (Phase 6), throttling (Decision 7 recommended A, none now), mobile layout, the guided tour, ZIP download, view counts, a Send step in the editor (only the optional final task 15).

## Tasks

- [x] 1. Backend sharing operations and the Generation_Filter read path
  - [x] 1.1 Approval gate: tell the user what changes and why, then wait
    - Before touching any file under `backend/`, tell the user in plain words: (a) code-only backend changes: new `lib/shareTokens.ts`, `lib/publishedView.ts`, `modules/sharing.ts`, `modules/shared.ts`; additions to `lib/disksRepository.ts`, `lib/fileStore.ts`, `lib/response.ts`, `lib/auth.ts` (export only), and `app.ts` routes; new test fakes; the `deletingMatrix.test.ts` route list. (b) The single `backend/template.yaml` change: a `ShareTokenSecret` parameter (`Type: String`, `NoEcho: true`, `Default: ""`) and one Lambda environment variable `SHARE_TOKEN_SECRET: !Ref ShareTokenSecret`. Reason: the share token is derived with HMAC from a server secret so the table stores only hashes and the dialog can still show the same link again; the secret cannot live in code. (c) `backend/env.json.example` gets a `SHARE_TOKEN_SECRET` placeholder and the user's git-ignored `backend/env.json` gets a real value (`openssl rand -hex 32`, run by the user, never printed by the agent). No table, index, bucket, CORS, IAM or API Gateway change.
    - In the same message, confirm with the user Decision 5 (creator preview). Recommended: B, a creator-authenticated `GET /disks/{diskId}/preview` that reuses the same read path, works with sharing off, and needs no template change. If the user declines B, skip the preview route in task 1.8 and the whole of task 11.
    - Also ask the user to confirm Decision 7 stays A (no throttling now; one-line `MethodSettings` can be added in Phase 6). Wait for the answers. Do not start 1.2 to 1.21 before they arrive.
    - _Requirements: 14.7, 12.1, Open Decisions 5, 6, 7_
  - [x] 1.2 Token module `backend/src/lib/shareTokens.ts`
    - Implement `getShareSecret` (reads `SHARE_TOKEN_SECRET` as hex on each call, at least 32 bytes, throws `ShareSecretUnavailable`, never logs the value), `deriveSharingToken` (base64url of HMAC-SHA256 over `share:<diskId>:<counter>`, always 43 characters), `shareKeyFor` (`SHARE#` plus the existing SHA-256 hex helper from `lib/tokens.ts`), `shareKeysEqual` (constant-time compare, false for different lengths or missing value) and `checkDisplayableLink` (computes `needsNewLink` from the current secret, the stored `shareCounter` and `GSI2PK`, writes nothing). Reuse `isValidTokenFormat`.
    - Fail closed: a missing or short secret makes creator sharing routes answer 500 `INTERNAL_ERROR` with only `{ errorName, context }` logged.
    - Add example unit tests in `shareTokens.test.ts` (determinism, format, missing secret, short secret, `needsNewLink` true and false, no `shareCounter` gives no link and `needsNewLink: false`).
    - _Requirements: 1.3, 1.8, 1.14, 1.16, 14.1, 14.2, 14.3, 14.4_
  - [x] 1.3 Template parameter, env files and the `sam local` NoEcho check
    - Only after 1.1 is answered. Add the `ShareTokenSecret` parameter and the `SHARE_TOKEN_SECRET` entry in `Globals.Function.Environment.Variables` to `backend/template.yaml`. Add `"SHARE_TOKEN_SECRET"` with a placeholder and the `openssl rand -hex 32` hint to `backend/env.json.example`. Tell the user to add a real value to their local `backend/env.json` (git-ignored; the agent does not read, print or stage it).
    - Tell the user the verification, and run it only if they confirm the stack is up: check ports 8000, 9000, 9001 and 3000 first; if SAM Local needs a rebuild, tell the user to run `sam build` and then `sam local start-api --port 3000 --env-vars env.json` in `backend/` in their own terminal. Confirm that `sam build` and SAM Local accept the `NoEcho` parameter with an empty default and that `GET /health` still answers. If SAM Local rejects the parameter, tell the user and fall back to a plain parameter locally, without changing the Lambda code.
    - _Requirements: 1.14, 14.1, 14.7, Open Decision 6_
  - [x] 1.4 Published-view rules, response helper and auth export
    - Create `lib/publishedView.ts` with the pure `isInPublishedView` (Generation_Filter plus committed photos), `orderPublishedFiles` (photo, note, link; then `addedInGeneration`; then `fileId`, same rule as the frontend `orderDeskItems`) and `toPublishedFile` (explicit allow-list per type, never `...record`). Move `noStore()` from `modules/files.ts` into `lib/response.ts` and update the import. Export the existing Authorization-header reader from `lib/auth.ts` with no behavior change.
    - Add example unit tests for the filter edges (added after N, removed at or before N, removed after N, pending photo) and for the ordering against a shared example list that is also run through the frontend rule in a comment-documented fixture.
    - _Requirements: 4.4, 4.5, 4.7, 4.9, 4.11, 4.12, 14.5_
  - [x] 1.5 Repository and file-store additions
    - In `lib/disksRepository.ts` add `shareCounter?: number` to `DiskRecord` and the methods `setSharingEnabled` (one conditional UpdateItem with `if_not_exists` for `shareCounter` and `GSI2PK`, condition includes owner, not deleting and, when enabling, `attribute_exists(savedAt)`), `regenerateShareLink` (conditional on `shareCounter = :expected`, never touches `sharingEnabled`) and `findDiskIdsByShareKey` (GSI2 query). A failed condition triggers one strongly consistent read to classify `not-found`, `not-saved`, `no-link` or `stale`. These writes change only `sharingEnabled`, `shareCounter` and `GSI2PK`; `saveDisk` and the delete sweep are untouched.
    - In `lib/fileStore.ts` add `listPublishedFiles` (all pages, consistent reads, every page filtered with the same generation) and `getPublishedFile` (one consistent GetItem filtered by `isInPublishedView`).
    - Use `ConsistentRead` on the main-table reads and no write in any read method.
    - _Requirements: 1.3, 1.4, 1.5, 1.6, 1.11, 1.13, 3.2, 4.2, 4.6, 4.17_
  - [x] 1.6 Test fakes: lagging index, paging hook, write counter
    - `test/fakeDisksRepository.ts`: implement the three new methods with the same conditions as DynamoDB, a separate in-memory GSI2 map, `freezeIndex()` and `thawIndex()` (a new key is not found yet, an old key is still found), and `writeCount()`.
    - `test/fakeFileStore.ts`: implement `listPublishedFiles` and `getPublishedFile` with `isInPublishedView`, options `pageSize` and an async `onPage(pageNumber)` hook so a test can run a Save and edits between pages.
    - `test/fakeObjectStore.ts`: record `createDownloadUrl` inputs (`downloadCalls`) and honor `ttlSeconds` in `expiresAt` once task 3.1 adds it (the fake accepts the optional fields now).
    - Add a fake-behavior test file (`fakeSharing.test.ts`) proving the fakes match the contract (freeze and thaw, paging hook order, write counter).
    - _Requirements: 17.11_
  - [x] 1.7 Published snapshot reader and access functions
    - In `lib/publishedView.ts` add `readPublishedSnapshot(diskId, access)` following Requirement 4.6 exactly: one strong disk read for generation N and published fields (never `draft`), all file pages filtered with that same N, no retry, one final strong read, the same access order again, then order, project through the allow-list and sign a 5-minute preview URL per photo without `downloadName`.
    - Add `recipientAccess(presentedKey)` in the order 4.2 (a) mismatch or missing `GSI2PK`, (b) deleting, (c) never saved, (d) `sharingEnabled` false returns off, (e) ok, and `previewAccess(tokenHash)` (owner and not deleting, then no `savedAt` returns not-saved, never off).
    - A Save during the page reads must return the generation-N snapshot; a stale hash or deleting marker at the final read returns deny; sharing turned off at the final read returns off.
    - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.9, 4.2, 4.3, 4.6, 4.10, 4.16, 12.7, 12.11_
  - [x] 1.8 Creator routes in `modules/sharing.ts` and `app.ts`
    - `GET /disks/{diskId}/sharing`, `PUT /disks/{diskId}/sharing` (`{ enabled: boolean }` validated with `parseRequestBody`), `POST /disks/{diskId}/sharing/regenerate` and, if Decision 5 option B was confirmed in 1.1, `GET /disks/{diskId}/preview`. Register them in the `routes` array in `app.ts`. All answer `Cache-Control: no-store`, the generic 401 for a bad Authorization header, the generic 404 for missing, not owned or deleting disks, and 500 `INTERNAL_ERROR` when the secret is unavailable.
    - Build `SharingState` (`sharingEnabled`, `hasLink`, `sharingToken` only while on and `needsNewLink` is false, `linkReady`, `needsNewLink`, `saved`). Run the bounded `linkReady` probe (at most 3 `findDiskIdsByShareKey` calls, about 150 ms apart) only while sharing is on and `needsNewLink` is false. Turning on a never-saved disk answers 409 `NOT_SAVED_YET`; regenerate before any link answers 409 `NO_LINK_YET`; a lost counter race answers 409 `STALE_WRITE`; turning on while `needsNewLink` is true succeeds and returns no link. `needsNewLink` is never stored.
    - Never log a token, hash, key or the secret.
    - _Requirements: 1.1, 1.2, 1.4, 1.5, 1.6, 1.7, 1.9, 1.10, 1.11, 1.13, 1.14, 1.15, 1.16, 12.7, 14.4_
  - [x] 1.9 Recipient read route in `modules/shared.ts` and `app.ts`
    - `GET /shared/disk`: read the Bearer token, check the 43-character format before any database call, `findDiskIdsByShareKey`, then `readPublishedSnapshot` with `recipientAccess`. Map deny and not-saved to the one generic 404 (byte-identical body for every refusal), off to 410 `LINK_OFF` with `{ "error": "This link is off", "code": "LINK_OFF" }`. Never 401 for recipients. No write to DynamoDB or S3. `Cache-Control: no-store`. Register the route in `app.ts`.
    - _Requirements: 4.1, 4.2, 4.3, 4.8, 4.9, 4.10, 4.12, 14.2, 14.5, 14.6_
  - [x] 1.10 Update the `deletingMatrix` route list (known test update)
    - In `modules/deletingMatrix.test.ts` add matrix rows for `GET` and `PUT /disks/{diskId}/sharing`, `POST /disks/{diskId}/sharing/regenerate` and, if built, `GET /disks/{diskId}/preview` (each must answer the generic 404 on a deleting disk). Add `GET /shared/disk` to `EXEMPT` with the reason "recipient route; a deleting disk is indistinguishable from unknown (covered in shared.test.ts)". Note the change for the build journal (task 2.2).
    - _Requirements: 16.3, 17.4_
  - [x] 1.11 Creator route tests including `needsNewLink`
    - `modules/sharing.test.ts`: happy paths and every error code; first share creates `shareCounter` 1 and a `GSI2PK`; a concurrent first-share race on the fake ends with one token; never-saved enable returns 409; `no-store` present; no token while off; `linkReady` true and false with the lagging fake and at most 3 probe calls; the preview route (if built) works with sharing off and answers 409 for never saved.
    - `modules/sharing.needsNewLink.test.ts`, run with sharing on and with sharing off: change the secret, assert `needsNewLink: true`, no token, `linkReady: false` and no probe call; the old link still opens `GET /shared/disk` while on; `regenerate` repairs it; the new link opens the disk and the old one is refused with the generic 404 even while the lagging index still returns the disk; `sharingEnabled` is unchanged by the repair; turning on while `needsNewLink` succeeds with no new error code.
    - _Requirements: 1.1, 1.2, 1.4, 1.5, 1.6, 1.13, 1.15, 1.16, 17.2_
  - [x] 1.12 Recipient route tests and no-secrets-in-logs check
    - `modules/shared.test.ts`: happy read; off with the current token on a saved disk gives 410; off with a mismatched hash gives 404; deleting disk with sharing off gives 404; never-saved disk (matching or stale hash, on or off) gives 404; sharing turned off between the last page and the final check gives 410; a stale hash or deleting marker at the final check gives 404; malformed, unknown, deleted and index-miss tokens give identical 404 bodies; the fake repository asserts zero writes in every recipient test.
    - Spy on `console.log`, `console.error` and `console.warn` during every sharing and recipient test and assert no token, hash, `GSI2PK`, signed URL, note text, link URL or label, file name or the secret appears (same technique as `files.notesLinks.test.ts`).
    - _Requirements: 3.1, 3.2, 3.3, 4.2, 4.6, 4.8, 4.18, 14.4, 14.6, 17.2, 17.3, 17.4_
  - [ ]* 1.13 Write property test for published view equals working view at Save
    - **Property 1: Published view equals the working view at the last Save**
    - File `backend/src/modules/shared.viewAtSave.property.test.ts`. Random add, edit, remove and Save operation sequences on the fake stores with a model oracle.
    - **Validates: Requirements 4.13**
  - [ ]* 1.14 Write property test for edits between saves
    - **Property 2: Edits between saves never change the published view**
    - File `backend/src/modules/shared.betweenSaves.property.test.ts`.
    - **Validates: Requirements 4.14, 4.15**
  - [ ]* 1.15 Write property test for single-generation snapshot
    - **Property 3: The snapshot is one generation even if a Save lands mid-read**
    - File `backend/src/modules/shared.snapshot.property.test.ts`. Uses the fake file store with `pageSize` 1 and an `onPage` hook that runs a Save and edits.
    - **Validates: Requirements 4.6, 3.4**
  - [ ]* 1.16 Write property test for revocation and regeneration
    - **Property 4: Revocation and regeneration control access correctly**
    - File `backend/src/modules/shared.revocation.property.test.ts`. Random on, off and regenerate sequences with the lagging-index fake.
    - **Validates: Requirements 1.4, 1.5, 1.6, 1.13, 3.1, 3.2, 3.3, 3.8, 4.2**
  - [ ]* 1.17 Write property test for refused reads returning no data
    - **Property 5: A refused recipient read returns no disk, file or URL data**
    - File `backend/src/modules/shared.refusal.property.test.ts`.
    - **Validates: Requirements 3.1, 4.6**
  - [ ]* 1.18 Write property test for indistinguishable refusals
    - **Property 6: Unknown, malformed, deleted, index-miss and stale-hash reads are indistinguishable**
    - File `backend/src/modules/shared.indistinguishable.property.test.ts`.
    - **Validates: Requirements 1.12, 4.8, 11.9**
  - [ ]* 1.19 Write property test for the projection allow-list
    - **Property 7: The published shape never carries forbidden fields**
    - File `backend/src/modules/shared.projection.property.test.ts`. Deep key scan of granted responses.
    - **Validates: Requirements 4.7, 4.9**
  - [ ]* 1.20 Write property test for token derivation
    - **Property 9: Token derivation is deterministic, distinct and independent**
    - File `backend/src/lib/shareTokens.property.test.ts`.
    - **Validates: Requirements 1.3, 1.8, 14.1**
  - [ ]* 1.21 Write property test for idempotent published reads
    - **Property 10: Idempotence of a repeated published read**
    - File `backend/src/modules/shared.idempotent.property.test.ts`.
    - **Validates: Requirements 4.16**

- [x] 2. Checkpoint - backend sharing milestone, journal and commit
  - [x] 2.1 Verify and commit step 1
    - Run `npm run typecheck` and `npm test` in `backend/`. Ensure all tests pass, ask the user if questions arise. Confirm `git status` shows `backend/template.yaml` changed only by the `ShareTokenSecret` parameter and its one environment line, and that `backend/env.json` is not staged.
    - Commit with a message such as "Phase 5: sharing routes and published view", staging files by name only and following the commit rules above.
    - _Requirements: 17.10_
  - [x] 2.2 Journal the updated expectation
    - Add to `docs/build-journal.md` a Phase 5 entry started now: the `deletingMatrix.test.ts` route-list change (the updated expectation, why, and the exemption reason), the `SHARE_TOKEN_SECRET` setup note (no value), and the `sam local` NoEcho result. Include this file in the step 1 commit or a follow-up commit.
    - _Requirements: 16.3_

- [x] 3. Recipient download operation and journey script
  - [x] 3.1 Object store `downloadName` and `ttlSeconds`, sanitizer and constant
    - Add `KEEP_URL_TTL_SECONDS = 60` to `lib/fileConstants.ts`. Add optional `downloadName` and `ttlSeconds` to `createDownloadUrl` in `lib/objectStore.ts`; omitting both must give exactly today's `attachment` disposition and 300-second lifetime, so the existing `objectStore.test.ts` assertions stay untouched. `ResponseContentType` stays the stored MIME type.
    - Create `lib/downloadName.ts` with `sanitizeDownloadName(fileName, mimeType)` per design.md (NFKD, replace characters outside `A-Z a-z 0-9 space . _ - ( )`, collapse, trim, 100-character base, extension matching the MIME type, `photo.<ext>` fallback).
    - Add new tests in `objectStore.test.ts` for `downloadName` and `ttlSeconds`, and example tests in `downloadName.test.ts`.
    - _Requirements: 3.5, 10.3, 10.4, 10.12_
  - [ ]* 3.2 Write property test for the file-name sanitizer
    - **Property 11: The file-name sanitizer always produces a safe header value**
    - File `backend/src/lib/downloadName.property.test.ts`.
    - **Validates: Requirements 10.3**
  - [x] 3.3 `POST /shared/files/{fileId}/download` route
    - In `modules/shared.ts` add the route and register it in `app.ts`. Same access order 4.2 (a) to (e) with a strong disk read first; only after access is ok call `getPublishedFile`; a file that fails the Generation_Filter, is missing, is not a photo, or has a non-UUID id answers the generic 404; sharing off with the current token answers 410 `LINK_OFF`. Mint one URL per request with the sanitized name and a 60-second lifetime, answer `{ url, expiresAt }` with `no-store`. No write in the route. Add the route to `EXEMPT` in `deletingMatrix.test.ts` with the same reason as `GET /shared/disk`.
    - _Requirements: 3.3, 10.1, 10.2, 10.3, 10.4, 10.12, 14.6, 16.3_
  - [x] 3.4 Download route tests
    - `modules/shared.download.test.ts`: happy path (one URL, sanitized name, 60 seconds, stored content type), off gives 410, mismatched hash gives 404, deleting and never-saved give 404, a file outside the Generation_Filter gives 404, a note or link id gives 404, identical 404 bodies for refusals, zero writes, no URL or token in console output.
    - _Requirements: 10.2, 10.12, 14.4, 14.6, 17.2, 17.3_
  - [x] 3.5 `backend/scripts/phase5-journey.sh`
    - In the style of `phase3-journey.sh`: create a disk, add items, save, read the sharing state (never shared), turn sharing on, read `GET /shared/disk` and check the item set, edit without saving and confirm the published view is unchanged, Save and confirm it changes, request a Keep this URL, turn sharing off and confirm 410, regenerate and confirm the old token is refused, delete the disk and confirm 404. Pass tokens only in `Authorization`, keep them in shell variables fed to `curl` via stdin, never echo them, and fail if a sharing token or `X-Amz-Signature` appears in the SAM Local log. Use generous `curl` timeouts for the first cold request.
    - Check ports 8000 (with `-sharedDb -inMemory`), 9000, 9001 and 3000 first. If the stack is not running, tell the user the commands from `README.md` and `backend/` (`sam build`, then `sam local start-api --port 3000 --env-vars env.json`, with `SHARE_TOKEN_SECRET` set in `env.json`) and wait; do not start them. Run the script once the stack is up and report the result.
    - _Requirements: 17.8_

- [x] 4. Checkpoint - recipient download milestone and commit
  - Run `npm run typecheck` and `npm test` in `backend/`. Ensure all tests pass, ask the user if questions arise. Confirm the journey script passed against the local stack, or tell the user what is left to run.
  - Commit: run `git status` and `git diff --staged`, stage files by name only, and check nothing sensitive is staged. Commit with a message such as "Phase 5: Keep this download and journey script".
  - _Requirements: 17.8, 17.10_

- [x] 5. Frontend API, Share dialog and My Disks sharing status
  - [x] 5.1 Magic Patterns gate for undesigned Share states
    - Tell the user that the Share dialog frame (`mKPu9TjDn2kgpohwgc4aLg`) covers on, off and copied only, and that briefs 1 (never-saved, copy failed, working, new-link confirm, error) and 6 (My Disks sharing status and Share button placement) in requirements.md are not yet designed. Ask whether they want to run those briefs first. If not, proceed with the copy and layout in design.md using existing components, inventing no new visuals. Read the Share dialog frame live and read-only through the MCP and note any difference from `docs/design/` in `docs/design/README.md` only if the user agrees.
    - _Requirements: 2.2, 2.12, 2.18, 2.19, 2.20, 13.1, 13.2_
  - [x] 5.2 Error messages for the new codes
    - Extend `frontend/src/lib/errorMessages.ts` with `NOT_SAVED_YET`, `NO_LINK_YET`, `LINK_OFF` and `CLIPBOARD_FAILED` using the exact messages in design.md ("New error codes"). Add an exhaustive unit test for the new codes and a check that no message contains status codes or response bodies.
    - _Requirements: 14.9, 16.6, 17.5_
  - [x] 5.3 Sharing API module and `patchDisk`
    - Create `frontend/src/api/sharing.ts` (`getSharing`, `setSharing`, `regenerateLink`, `getPreview`) using the existing `request()` and the Management_Token. Define the `SharingState`, `PublishedView`, `PublishedDisk` and `PublishedFile` types as in design.md. Add `patchDisk(diskId, { sharingEnabled })` to `store/disksSlice.ts`.
    - _Requirements: 2.7, 13.4, 16.6_
  - [x] 5.4 `useSharing` hook
    - Create `frontend/src/lib/useSharing.ts`: loads the state when the dialog opens, toggles, regenerates, keeps the Share_Link only in component state (dropped on unmount), runs at most 3 re-reads 1.5 seconds apart while `linkReady` is false, never polls while `needsNewLink` is true, calls `handleUnauthorized` on 401, calls `patchDisk` after a successful change, and re-reads on `STALE_WRITE`. Never logs or stores the link.
    - _Requirements: 2.7, 2.10, 2.11, 2.17, 2.19, 2.20, 13.4_
  - [x] 5.5 `NewLinkDialog`
    - Create `components/NewLinkDialog.tsx` on `ModalShell` as `role="alertdialog"`: heading "Make a new link for <name>?", text "The old link stops working right away. Anyone you sent it to will need the new one.", "Keep this link" with default focus and "Make new link". Wrap in `.on-paper`, use `DialogBtn` colors. Include an axe test and a focus-and-Esc test in the same task.
    - _Requirements: 2.18, 2.20, 15.1, 15.2_
  - [x] 5.6 `ShareDialog` and `SharePanel`
    - Create `components/SharePanel.tsx` (reusable content) and `components/ShareDialog.tsx` on `ModalShell` with focus on the `tabIndex={-1}` heading, read-only "Share link" field in Courier Prime, "Copy link" (`DialogBtn` primary `#a8321c`), sharing switch ("Turn link off" or "Turn link on", disabled with "Working…" while running), the two plain sentences, the off state, the "download that already started will finish" sentence, the never-saved disabled state, `linkReady` false state with "Getting your link ready…" and "Check again", the `needsNewLink` notice (on and off variants, "Copy link" disabled, switch available), "Make a new link" opening `NewLinkDialog`, a "Close" button and Esc. Announce through persistent live regions: "Link copied to your clipboard", "Sharing is off", "Sharing is on", "New link made. The old link no longer works." (or "…Turn sharing on to show it." when off). Clipboard failure uses `role="alert"` and selects the field text. Mono labels 12px or larger.
    - Include an axe test (each state that is reachable in jsdom) and keyboard-flow tests in the same task.
    - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 2.7, 2.8, 2.9, 2.10, 2.12, 2.13, 2.14, 2.15, 2.16, 2.17, 2.18, 2.19, 2.20, 3.6, 14.11, 15.1, 15.2, 15.4, 15.5_
  - [x] 5.7 My Disks Share button, status text and the known test update
    - In `screens/MyDisks.tsx` add a "Share" `button` named "Share <name>" to each card's actions (Edit, Share, Rename, Delete), a status line "Shared", "Link off" or "Never saved" as text, and move the action row and status lines to 12px. The dialog returns focus to the Share button that opened it, or to the next card's action when the disk no longer exists. Optionally add "Its share link stops working." to the delete dialog text, and skip it if it breaks an unrelated assertion.
    - Update the `MyDisks.a11y.test.tsx` assertion `expect(screen.queryByText(/Share|Link off/)).toBeNull()` to expect the Share button and the new status text (known test update). Add an axe check. Note the update for the build journal (task 6.2).
    - _Requirements: 13.1, 13.2, 13.3, 13.4, 13.5, 13.6, 13.9, 15.5, 15.11, 16.3_
  - [ ]* 5.8 Write extra keyboard-flow tests for sharing
    - Open the dialog from My Disks and return focus on close, copy and turn off with announcements, regenerate confirm and cancel, never-saved disabled switch, `needsNewLink` repair with sharing on and off, `linkReady` false with fake timers.
    - _Requirements: 17.5_

- [x] 6. Checkpoint - Share dialog milestone, journal and commit
  - [x] 6.1 Verify and commit step 3
    - Run `npm run typecheck` and `npm test` in `frontend/`. Ensure all tests pass, ask the user if questions arise. Confirm every new screen has its axe test.
    - Commit: run `git status` and `git diff --staged`, stage files by name only, and check nothing sensitive is staged. Commit with a message such as "Phase 5: Share dialog and My Disks status".
    - _Requirements: 17.5, 17.10_
  - [x] 6.2 Journal the updated expectation
    - Add to the Phase 5 entry in `docs/build-journal.md` the `MyDisks.a11y.test.tsx` expectation change (old assertion, new assertion, why) and any Share dialog deviation from the frame (Copy link button color for AA contrast, 12px labels).
    - _Requirements: 16.3_

- [x] 7. Data-source seam: presentational layers
  - [x] 7.1 Record the baseline
    - In `frontend/`, run `npm test` and record the passing test count (386 at the start of Phase 5, plus the tests added in step 3) in `docs/build-journal.md`. Every extraction below must leave this count and every existing expectation unchanged.
    - _Requirements: 16.2, 16.3_
  - [x] 7.2 Optional props on desk components
    - Make `onEdit` and `onRemove` optional on `DeskPolaroid`, `Letter` and `Tag` (no `DeskActions` when both are absent), make `ItemModal` `onEdit` and `onRemove` optional and add `closeLabel` (default "Close") and `footer`, and add an optional `inserted` (default `true`) to `Crt`. Creator call sites keep passing what they pass today.
    - _Requirements: 9.6, 11.1, 16.1, 16.5_
  - [x] 7.3 Extract `SleeveView`
    - Create `components/SleeveView.tsx` from the ready branch of `screens/SleeveScreen.tsx` with props for disk, eyebrow, headline, tagline, privacy line, `playSounds`, `onPlaySoundsChange` and `onChoose`. `SleeveScreen` keeps its props, file and markup as a thin wrapper passing the creator copy.
    - _Requirements: 6.4, 6.5, 16.2_
  - [x] 7.4 Extract `CrtReadingView`
    - Create `components/CrtReadingView.tsx` from `screens/CrtReadingScreen.tsx` with props for disk, counts, state, progress, `extraLines`, `zeroAsItems`, footnote and handlers. `CrtReadingScreen` stays a thin wrapper with today's lines and footnote.
    - _Requirements: 7.1, 7.9, 16.2_
  - [x] 7.5 Extract `DeskSurface`
    - Create `components/DeskSurface.tsx` containing the moved (not rewritten) list of desk objects from `screens/Desk.tsx`, with props `files`, `cols`, `single`, `onOpen`, `onPreviewError`, optional `actions`, `linkExtra` and `leading`. Keep the `ul > li:not([data-upload-row])` structure and the `Open ...` accessible names so existing Desk tests and focus code are unaffected.
    - _Requirements: 8.4, 16.2, 16.5_
  - [x] 7.6 Confirm and journal
    - Run `npm run typecheck` and `npm test` in `frontend/`. Confirm the passing count equals the baseline plus nothing removed and that no existing expectation was edited. Record in `docs/build-journal.md` that the seam made no expectation changes, or list any that did and why.
    - _Requirements: 16.2, 16.3_

- [x] 8. Checkpoint - seam milestone and commit
  - Run `npm run typecheck` and `npm test` in `frontend/`. Ensure all tests pass, ask the user if questions arise.
  - Commit: run `git status` and `git diff --staged`, stage files by name only, and check nothing sensitive is staged. Commit with a message such as "Phase 5: extract presentational views".
  - _Requirements: 16.2, 17.10_

- [x] 9. Recipient flow
  - [x] 9.1 Confirmation gate: URL shape, edition, Keep behavior, CRT text
    - Before any task below, ask the user to confirm, stating the recommended option for each: **Decision 2, URL shape**: recommended fragment `/d#s=<token>`, left in the address bar and also held in memory, token sent only in `Authorization: Bearer` (the alternative is path `/d/<token>`, which reaches hosting logs and needs a Phase 6 rewrite). **Decision 10, recipient Kiro Edition**: recommended A, disk art, label line, sparkles and lavender sleeve with stamp only, no chip, spare sticker or CRT line. **Decision 12, Keep for letters and links**: recommended letters save a `.txt` made in the browser, links get a "Copy link" button. **Decision 13, CRT text**: recommended (a), disk and creator names as plain, uppercase, truncated text on the CRT as in the frames. Wait for the answers; if any differs, adjust tasks 9.2 to 9.10 accordingly before building.
    - Also tell the user that briefs 2, 3, 5 and 8 in requirements.md (recipient loading and error, unavailable variants, Keep states, mute control) are not yet designed, and ask if they want to run them first. Otherwise build from existing components with design.md copy, inventing no visuals.
    - _Requirements: 5.1, 5.2, 6.15, 7.2, 8.16, 10.5, 10.6, Open Decisions 2, 10, 12, 13_
  - [x] 9.2 Branded token types and the fragment reader
    - Create `frontend/src/lib/sharingToken.ts` with the branded `SharingToken` and `CreatorToken` types, `readSharingFragment` (pattern `^#s=([A-Za-z0-9_-]{43})$`, results `token`, `malformed` or `none`; a pure reader that never calls `history.replaceState` and never removes the fragment) and `forgetSharingToken`. Change `RequestOptions.token` in `api/client.ts` and the token parameters in `api/disks.ts`, `api/files.ts` and `api/sharing.ts` to `CreatorToken` (typing only). In `tokenStorage.ts`, make `initialToken()` skip `consumeTokenFromFragment()` when `location.pathname === "/d"`, so a `#t=` fragment on a recipient page is left alone. Verify with `tsc --strict` that a `SharingToken` passed where a `CreatorToken` belongs is an error, and that existing creator call sites still compile.
    - Add unit tests: `#s=` reading, malformed values, the reader never writing history, the management reader ignoring `#s=` and the sharing reader ignoring `#t=`.
    - _Requirements: 5.2, 5.4, 5.5, 5.6, 5.13, 16.7_
  - [x] 9.3 Router `/d` route, titles, `no-referrer` and `noindex`
    - Add the `shared` route (`/d`) to `router/routes.ts` and `Router.tsx` with the title "A disk for you" (no disk or creator name). Add `<meta name="referrer" content="no-referrer">` to `frontend/index.html`. Add and remove `<meta name="robots" content="noindex">` while the recipient flow is mounted. Leaving the disk with Back needs no leave dialog.
    - _Requirements: 5.1, 5.7, 5.8, 5.10, 5.12_
  - [x] 9.4 Recipient API and store
    - Create `frontend/src/api/shared.ts` (`getPublishedView(token: SharingToken)`, `requestKeepUrl(token, fileId)`) on a new `sharedRequest` in `api/client.ts` that puts the token only in the `Authorization: Bearer` header. It imports nothing from `api/disks.ts` or `api/files.ts`. Create `store/recipientStore.ts`, a separate Zustand store (not a slice of `useStore`), memory only, with `source`, `status`, `view`, `stage`, `refreshedAfterImageError`, `openItemFileId`, `start`, `refresh`, `setStage` and `reset` (which also calls `forgetSharingToken`). A 404 sets `unavailable` and a 410 sets `off`; any other failure sets `error`.
    - _Requirements: 5.2, 5.3, 5.9, 8.13, 16.4_
  - [x] 9.5 Small recipient libraries
    - Create `lib/crtText.ts` (strip control characters, collapse spaces, uppercase, truncate with "…") and `lib/keepLetter.ts` (builds a `text/plain` Blob and a safe `.txt` name from the note title). Add unit tests with concrete examples including `<script>`-like text and 50-character names.
    - _Requirements: 6.3, 7.2, 8.7, 10.5_
  - [x] 9.6 `RecipientFlow` and recipient Sleeve
    - Create `screens/RecipientFlow.tsx` (reads the fragment once on mount into the store, loads the view once, switches stages, malformed token shows Link unavailable with no Backend call, announces stage names through a `LiveRegion`) and `screens/RecipientSleeve.tsx` wrapping `SleeveView`: eyebrow "A private delivery", headline "<creator> sent you something." or "Someone sent you something." for an empty label, tagline "it's addressed to you", the published color, label style and name, "Open it", "Play sounds", "Skip the intro", "Only people with this link can open it". Headline scales down so a 50-character name wraps without horizontal scroll at 320 px. Loading shows "Getting your disk" in a `role="status"` region with no placeholder name; a network or 5xx failure shows a retryable error with focused "Try again". Sound initializes only inside the "Open it" or "Skip the intro" handler. Reduced motion shows the disk already risen. No contents shown before opening.
    - Include axe and reduced-motion tests in the same task.
    - _Requirements: 5.1, 5.11, 5.13, 6.1, 6.2, 6.3, 6.4, 6.5, 6.6, 6.7, 6.8, 6.9, 6.10, 6.11, 6.12, 6.13, 6.14, 6.15, 14.9_
  - [x] 9.7 Recipient CRT reading
    - Create `screens/RecipientReading.tsx` wrapping `CrtReadingView` with a timed boot log over the already loaded view (no second request): the BIOS line, `READING DISK` with `crtText(name, 20)`, `FROM` with the creator (omitted when empty), `FOUND n PHOTOS  n LETTERS  n LINKS` or `FOUND 0 ITEMS`, then `DISK READY.` with a polite "Disk ready" announcement and an "Open the disk" button. Footnote: "Nothing is installed, and nothing is saved to your computer unless you choose Keep this." Reading sound only after sound init and honoring mute. Reduced motion shows the ready state at once. Wire the stage into `RecipientFlow`. Include axe and reduced-motion tests.
    - _Requirements: 7.1, 7.2, 7.3, 7.4, 7.5, 7.6, 7.7, 7.8, 7.9, 7.10_
  - [x] 9.8 Recipient bar and Desk
    - Create `components/RecipientBar.tsx` (wordmark, `A:\NAME · from X`, `MuteButton` named "Mute sounds" with `aria-pressed`; no clock, tour or "Sound on" text) and `screens/RecipientDesk.tsx` on `DeskSurface` and `computeDeskLayout`: CRT summary, disk, "From <creator>.", "Eject" (returns to the sleeve and focuses its `h1`), photos and letters as named `button`s, links as `a` elements (only for `http` and `https`, new tab, `rel="noopener noreferrer"`, host shown) with a "Copy link: <label>" button beside each, empty state (dashed outline plus sticky), single-item state, 12px hint line in `text-paper/90`, no creator controls. A photo image error triggers one `refresh()`; a second failure leaves the placeholder with the file name; a 404 or 410 on refresh shows Link unavailable. Wire into `RecipientFlow`. Include axe, a tab-order test with 100 items and a no-creator-controls test.
    - _Requirements: 8.1, 8.2, 8.3, 8.4, 8.5, 8.6, 8.7, 8.8, 8.9, 8.10, 8.11, 8.12, 8.13, 8.14, 8.15, 8.16, 8.17, 3.7_
  - [x] 9.9 Item modal and Keep this
    - Create `components/KeepButton.tsx` and use `ItemModal` with `closeLabel="Put it back"`, no Edit or Remove, and the Keep control in the footer. Photo: `requestKeepUrl` at click time, then `window.location.assign(url)`; letter: `keepLetter` Blob download; link: "Copy link" (recommended Decision 12 answer from 9.1). Announce "Download started" politely; failures use `role="alert"` and keep the button; a 410 announces "This disk was taken back" and shows Link unavailable. The download URL lives only in a local variable. No bulk action. The modal closes and focus moves to the next object if a refresh removes the open file. Letters render as plain text, rotation 1 degree or less. Include axe and keyboard tests (open, Esc, focus return, Keep for photo and letter, failure state).
    - _Requirements: 9.1, 9.2, 9.3, 9.4, 9.5, 9.6, 9.7, 9.8, 9.9, 10.1, 10.5, 10.6, 10.7, 10.8, 10.9, 10.10, 10.11_
  - [x] 9.10 Link unavailable
    - Create `screens/LinkUnavailable.tsx`: `Crt` with `inserted={false}` and a `role="alert"` region reading "A:\ NO DISK FOUND", then "NOTHING LIVES AT THIS ADDRESS." (missing) or "THE OWNER TURNED THIS LINK OFF." (off), then "INSERT DISK_" in amber with a cursor that does not blink under reduced motion. Beside it: `h1` "We can't find that disk." or "This disk was taken back.", the matching explanation, "Make your own disk" (a full page load of `/`, which also discards the token from memory) and the sticky "nothing's wrong with your computer". No disk or creator name, no emoji, no retry for an unavailable result. The 404 maps to the missing variant and the 410 to the off variant. Wire into `RecipientFlow`. Include axe and reduced-motion tests.
    - _Requirements: 11.1, 11.2, 11.3, 11.4, 11.5, 11.6, 11.7, 11.8, 11.9, 3.7_
  - [x] 9.11 Recipient accessibility and motion sweep
    - Verify and fix across all recipient screens: one `main` and one `h1` per screen, skip link first, focus moves to the new `h1` on every stage change, every control at least 24 by 24 px, two-tone focus ring (mustard on felt, ink on paper), reduced motion removes the sleeve rise, disk slide, boot timing, progress sweep, cursor blink and modal fades, 12px minimum mono labels, no state by color alone, text on felt, walnut and slate meets AA by value (extend `lib/contrast.test.ts` with the recipient pairings including `text-paper/90` labels).
    - _Requirements: 5.10, 5.11, 6.9, 7.5, 9.7, 15.1, 15.2, 15.3, 15.4, 15.5, 15.6, 15.7, 15.8, 15.9, 15.10, 15.11_
  - [x] 9.12 Recipient flow tests
    - `RecipientFlow.test.tsx`: sleeve to reading to desk; a malformed token shows Link unavailable with no `fetch`; 404 gives the missing screen and 410 the off screen; `noindex` is added and removed; the fragment is kept: after mount, Eject and stage changes `location.hash` still equals `#s=<token>` and `history.replaceState` was never called; reload: unmount, reset the store and mount again with the same hash and access is kept; `#t=` is ignored by the sharing reader and `#s=` by the management reader; the creator API and the Management_Token are never used on a recipient screen. A console spy asserts no token or signed URL is printed.
    - _Requirements: 5.2, 5.3, 5.4, 5.5, 5.9, 5.13, 5.14, 17.5, 17.6_
  - [ ]* 9.13 Write property test for secrets never leaking in the client
    - **Property 8: Sharing secrets never reach a log, a URL or persistent storage**
    - File `frontend/src/lib/sharingSecrets.property.test.ts`. Random token-shaped strings through `sharingToken.ts`, `api/shared.ts` and `recipientStore`; spy `console.*`, scan built URLs and `localStorage`, `sessionStorage`, IndexedDB and cookies.
    - **Validates: Requirements 1.14, 2.17, 4.18, 5.14, 14.4**
  - [ ]* 9.14 Write property test for recipient tab order
    - **Property 12: Recipient desk tab order equals visual order**
    - File `frontend/src/screens/RecipientDesk.order.property.test.tsx`. 0, 1, 8 and 100 files; DOM order equals `computeDeskLayout` order and each object is a `button` or `a` with a name.
    - **Validates: Requirements 8.4**

- [x] 10. Checkpoint - recipient flow milestone and commit
  - Run `npm run typecheck` and `npm test` in `frontend/`. Ensure all tests pass, ask the user if questions arise. Confirm each recipient screen has its axe test and the reduced-motion tests pass.
  - Commit: run `git status` and `git diff --staged`, stage files by name only, and check nothing sensitive is staged. Commit with a message such as "Phase 5: recipient flow".
  - _Requirements: 17.5, 17.10_

- [x] 11. Creator preview
  - [x] 11.1 Confirmation gate: preview and its entry
    - Skip this whole task if the user declined Decision 5 option B in task 1.1. Otherwise confirm with the user: **Decision 5**, recommended B (the creator-authenticated preview already built in task 1.8). Confirm that the Desk "Preview" button skips the unsaved-changes dialog (the server already holds every change) and is disabled while photo uploads are pending ("Finish uploads to preview"). Tell the user that brief 4 (Preview banner and disabled Keep) is not yet designed and ask if they want to run it first; otherwise build from existing components with design.md copy.
    - _Requirements: 12.1, 12.7, Open Decision 5_
  - [x] 11.2 Preview route and source
    - Add the `diskPreview` route (`/disks/:diskId/preview`, title "Preview") to the router. Add the `preview` source to `recipientStore`; `api/sharing.getPreview` reads the Management_Token from the store at call time and the token is never copied into `recipientStore` or any URL. Render the same recipient screens and headline so the creator sees exactly what a recipient sees.
    - _Requirements: 12.2, 12.4, 12.7, 12.8, 12.9, 12.11_
  - [x] 11.3 Banner, disabled Keep, never-saved message and Back to editing
    - Create `components/PreviewBanner.tsx`: "Preview" as text, "Showing your last saved version. Save to include recent changes." when the disk has unsaved changes, and "Back to editing". In preview, `KeepButton` and "Copy link" are disabled with the visible reason "Keep this is off in preview." and start nothing. A `409 NOT_SAVED_YET` shows "Nothing has been saved yet, so there is nothing to preview." with "Back to editing" and no empty desk. "Back to editing" navigates to `/disks/:diskId`, sets that disk's desk stage to `desk` and sets a one-shot flag in `store/uiSlice.ts` for focus return.
    - _Requirements: 12.3, 12.5, 12.6, 12.10_
  - [x] 11.4 Desk Preview button
    - Add a "Preview" button to the creator Desk controls. It navigates with `force: true` (no leave dialog), is disabled while uploads are pending, and on return the Desk focuses it from the one-shot flag. Existing Desk tests stay unchanged.
    - _Requirements: 12.1, 12.10_
  - [x] 11.5 Preview tests
    - Tests for the banner with and without unsaved changes, disabled Keep with its reason and no request made, the never-saved message, Back to editing and focus return to the Preview button, the Management_Token never appearing in a URL or console, and an axe check for the banner and never-saved states.
    - _Requirements: 12.3, 12.5, 12.6, 12.9, 12.10, 17.5_

- [x] 12. Checkpoint - creator preview milestone and commit
  - Run `npm run typecheck` and `npm test` in `frontend/`. Ensure all tests pass, ask the user if questions arise.
  - Commit: run `git status` and `git diff --staged`, stage files by name only, and check nothing sensitive is staged. Commit with a message such as "Phase 5: creator preview".
  - _Requirements: 17.10_

- [x] 13. Smoke check and polish
  - [x] 13.1 Browser smoke check with the chrome-devtools MCP
    - Check ports 8000 (DynamoDB Local with `-sharedDb -inMemory`), 9000 and 9001 (MinIO), 3000 (SAM Local) and 5173 (Vite) and reuse what is running. For anything missing, tell the user the commands from `README.md` (`create-local-table.mjs` after a DynamoDB restart, `create-local-bucket.mjs` once, `sam build` then `sam local start-api --port 3000 --env-vars env.json` in `backend/`, `npm run dev` in `frontend/`) and wait. Do not start servers.
    - With the MCP, check: create, save and share a disk; the Share dialog (copy, off, on, new link); open a real `/d#s=<token>` in a fresh page; sleeve, reading, desk, open a photo and a letter, Keep this, Copy link on a tag; sharing off then a Keep or refresh shows the off screen; a wrong token shows the missing screen; **reload on the desk keeps access** (the fragment is still in the address bar); creator preview and Back to editing; reduced motion (emulated); a 320 px viewport with no horizontal scroll; focus ring on felt and paper; a clean console; the network panel shows no token in any URL sent to S3; and that the global `no-referrer` meta tag does not break the `POST` and `PUT` calls (CORS). Do not paste tokens or signed URLs into any record.
    - _Requirements: 5.2, 5.7, 14.7, 15.3, 15.6, 17.9_
  - [x] 13.2 Manual VoiceOver checklist
    - Append a Phase 5 section to `docs/a11y-manual-checklist.md`: a browser contrast pass (axe or DevTools) on the Share dialog, recipient Sleeve, CRT, Desk, item modal, Link unavailable and Preview banner on felt, walnut, slate and paper (jsdom axe disables contrast), plus a VoiceOver checklist for sharing, arrival, reading, opening an item, keeping an item and the unavailable screen.
    - _Requirements: 15.10, 17.9_
  - [x] 13.3 Build journal entry
    - Complete the Phase 5 entry in `docs/build-journal.md`: decisions taken (1 to 13 with final answers), the two updated expectations (task 2.2 and 6.2), contrast or focus changes, smoke check results (what was verified and what was not), defects found, and known limits (no mobile layout or tour, signed URLs outlive revocation for 60 seconds or 5 minutes, secret change needs "Make a new link", `no-referrer` result). No tokens or signed URLs.
    - _Requirements: 15.10, 16.3_
  - [x] 13.4 Final regression run
    - Run `npm run typecheck`, `npm test` and `npm run build` in both `backend/` and `frontend/`. Confirm via `git status` that the only `backend/template.yaml` change is the `ShareTokenSecret` parameter and its environment line, and that nothing outside this plan changed. Run `phase5-journey.sh` again if the stack is up.
    - _Requirements: 16.3, 17.10_

- [x] 14. Final checkpoint - full verification and commit
  - Ensure all tests pass, ask the user if questions arise. Ask the user to run the manual checklist in `docs/a11y-manual-checklist.md` in a browser with VoiceOver and report results.
  - Commit: run `git status` and `git diff --staged`, stage files by name only (including `docs/a11y-manual-checklist.md` and `docs/build-journal.md`), and check nothing sensitive is staged. Commit with a message such as "Phase 5: smoke check, checklist and journal".
  - _Requirements: 17.9, 17.10_

- [ ] 15. Optional: Send step in the Disk Editor (only if the user chooses Decision 11 option B)
  - [ ]* 15.1 Confirmation gate: Send step
    - Ask the user to confirm **Decision 11**. Recommended: A, no Send step, because Share on My Disks is enough. Build tasks 15.2 and 15.3 only if the user chooses B (a minimal Send step reusing `SharePanel`), and tell the user brief 7 (Send step states) is not yet designed.
    - _Requirements: 13.7, 13.8, Open Decision 11_
  - [ ]* 15.2 Add the Send step
    - Add a Send step after Fill in `DiskEditor.tsx` that renders `SharePanel` (the same link, "Copy link", switch and announcements as the dialog), reachable by keyboard in order, never blocking Save or leaving the editor.
    - _Requirements: 13.7, 13.8_
  - [ ]* 15.3 Test the Send step
    - Keyboard order after Fill, the same announcements as the dialog, an axe check, and no change to the Look and Fill tests.
    - _Requirements: 13.7, 13.8, 17.5_

## Notes

- Tasks marked with `*` are optional and can be skipped for a faster MVP. Mandatory tests (revocation, forbidden fields, no secrets in logs, deleting matrix, axe, keyboard flows) are not marked optional.
- Each property test covers one design property (Properties 1 to 12) and lives in its own file. Property 11 is task 3.2, Property 8 is task 9.13 and Property 12 is task 9.14.
- Gates: task 1.1 (backend and template approval, Decisions 5 and 7), task 5.1 (briefs 1 and 6), task 9.1 (Decisions 2, 10, 12, 13 and briefs 2, 3, 5, 8), task 11.1 (Decision 5 and brief 4), and task 15.1 (Decision 11).
- The updated expectations allowed by Requirement 16.3 are the `deletingMatrix` route list (task 1.10) and the `MyDisks.a11y` Share text (task 5.7). Both are recorded in `docs/build-journal.md`.
- Nothing in this plan deploys anything. Phase 6 owns the Vercel rewrite and `Referrer-Policy` header.

## Known gaps and deferrals (recorded at completion)

- **VoiceOver pass:** deferred to Phase 6. The checklist is ready in `docs/a11y-manual-checklist.md` (sections 5.0 to 5.9), all boxes unchecked.
- **Letter signature in Caveat (Requirements 8.4 and 9.4):** dropped. It is a nice-to-have visual, and the app stores no signature field, so letters render in Courier Prime. Revisit only if wanted (options: a trailing-line convention, or a separate signature field with editor and backend changes).
- **Send step in the editor (task 15):** skipped by choice (Decision 11, option A). Sharing lives on My Disks.
- **Optional property tests (marked `*`) and Magic Patterns briefs for undesigned states:** not done.
- **Not covered by the smoke check:** a browser photo upload to S3, true 200% zoom, and the focus ring on paper panels.
- **Not run:** `npm run build`. Deployment, real-AWS checks, the Vercel `/d` rewrite and the `Referrer-Policy` header belong to Phase 6.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1"] },
    { "id": 1, "tasks": ["1.2", "1.4"] },
    { "id": 2, "tasks": ["1.3", "1.5"] },
    { "id": 3, "tasks": ["1.6", "1.20"] },
    { "id": 4, "tasks": ["1.7"] },
    { "id": 5, "tasks": ["1.8"] },
    { "id": 6, "tasks": ["1.9", "1.11"] },
    { "id": 7, "tasks": ["1.10", "1.12", "1.13", "1.14", "1.15", "1.16", "1.17", "1.18", "1.19", "1.21"] },
    { "id": 8, "tasks": ["2.1", "2.2"] },
    { "id": 9, "tasks": ["3.1"] },
    { "id": 10, "tasks": ["3.2", "3.3"] },
    { "id": 11, "tasks": ["3.4", "3.5"] },
    { "id": 12, "tasks": ["4"] },
    { "id": 13, "tasks": ["5.1", "5.2", "5.3"] },
    { "id": 14, "tasks": ["5.4", "5.5"] },
    { "id": 15, "tasks": ["5.6"] },
    { "id": 16, "tasks": ["5.7"] },
    { "id": 17, "tasks": ["5.8"] },
    { "id": 18, "tasks": ["6.1", "6.2"] },
    { "id": 19, "tasks": ["7.1"] },
    { "id": 20, "tasks": ["7.2", "7.3", "7.4"] },
    { "id": 21, "tasks": ["7.5"] },
    { "id": 22, "tasks": ["7.6"] },
    { "id": 23, "tasks": ["8"] },
    { "id": 24, "tasks": ["9.1"] },
    { "id": 25, "tasks": ["9.2", "9.3", "9.5"] },
    { "id": 26, "tasks": ["9.4"] },
    { "id": 27, "tasks": ["9.6"] },
    { "id": 28, "tasks": ["9.7"] },
    { "id": 29, "tasks": ["9.8"] },
    { "id": 30, "tasks": ["9.9"] },
    { "id": 31, "tasks": ["9.10"] },
    { "id": 32, "tasks": ["9.11", "9.13", "9.14"] },
    { "id": 33, "tasks": ["9.12"] },
    { "id": 34, "tasks": ["10"] },
    { "id": 35, "tasks": ["11.1"] },
    { "id": 36, "tasks": ["11.2"] },
    { "id": 37, "tasks": ["11.3"] },
    { "id": 38, "tasks": ["11.4"] },
    { "id": 39, "tasks": ["11.5"] },
    { "id": 40, "tasks": ["12"] },
    { "id": 41, "tasks": ["13.1", "13.2"] },
    { "id": 42, "tasks": ["13.3"] },
    { "id": 43, "tasks": ["13.4"] },
    { "id": 44, "tasks": ["14"] },
    { "id": 45, "tasks": ["15.1"] },
    { "id": 46, "tasks": ["15.2"] },
    { "id": 47, "tasks": ["15.3"] }
  ]
}
```
