# Implementation Plan: Phase 2 — Disk Persistence

## Overview

Add disk persistence and guest management access to the backend, validated locally only (SAM Local + DynamoDB Local, no AWS credentials, no AWS CLI, no deployment). Work proceeds backend-first so the core logic is proven early: path-parameter router, response helpers, tokens and auth, validation and disk options, the repository interface with a DynamoDB implementation and an in-memory fake, the six disk handlers, then unit and property tests against the fake. After that come a scripted `curl` journey and CORS preflight check against the local stack, the frontend typed API client and dev-only test page, and README updates. TypeScript throughout. No Phase 3+ features (file items, S3, sharing, retro UI).

## Tasks

- [x] 1. Add test dependency and curated disk options
  - [x] 1.1 Add `fast-check` and create `src/lib/diskOptions.ts`
    - Add `fast-check` as a dev dependency in `backend/package.json` (design documents the need) and run `npm install` in `backend/`
    - Create `backend/src/lib/diskOptions.ts` exporting `ALLOWED_COLORS`, `ALLOWED_LABEL_STYLES`, and the `DiskColor` and `LabelStyle` types, as specified in the design
    - No other new npm dependency in the backend
    - _Requirements: 11.1, 14.4, 19.14_

- [x] 2. Implement path-parameter routing
  - [x] 2.1 Create `src/lib/router.ts` and refactor `src/app.ts`
    - `Route` interface (`method`, `template`, `handler(event, params)`), `matchRoute(template, path)`, `findRoute(routes, method, path)`
    - Strip at most one leading and one trailing slash, split on `/`, reject any remaining empty segment, require equal segment counts, capture `{name}` segments as non-empty values; do not use `event.pathParameters`
    - Update `app.ts` to use `findRoute`, with only `GET /health` registered for now; the catch-all logs only `error.name` and returns `serverError()`
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.7, 1.8, 1.9, 13.1_

  - [x] 2.2 Write tests for the router
    - Examples: `/disks//123` and `/disks/123//save` do not match; `/disks/123/` matches `/disks/{diskId}`; `/` still matches; extra segments do not match; unknown path returns 404 `NOT_FOUND`; `GET /health` still returns 200; a throwing handler returns 500 `INTERNAL_ERROR` and logs no event, headers, or body
    - **Property 1: Route matcher agrees with segment-by-segment comparison** (fast-check, at least 100 runs)
    - **Validates: Requirements 1.1, 1.2, 1.4, 1.8, 1.9**
    - _Requirements: 1.1, 1.2, 1.4, 1.5, 1.6, 1.7, 1.8, 1.9, 19.1_

- [x] 3. Add response helpers
  - [x] 3.1 Extend `src/lib/response.ts`
    - Add `unauthorized(message?)` returning 401 with code `UNAUTHORIZED`
    - Add `created(body, { noStore? })` returning 201 and setting `Cache-Control: no-store` when `noStore` is true
    - Keep `badRequest`, `conflict`, `notFound`, `serverError` unchanged; CORS headers on every response
    - Error codes used in Phase 2 are limited to the seven in the design
    - _Requirements: 2.1, 2.2, 2.3, 2.5, 5.6, 15.3_

  - [x] 3.2 Write unit tests for the new response helpers
    - `unauthorized()` returns 401 and `UNAUTHORIZED` with CORS and `Content-Type` headers; `created()` returns 201; `no-store` present only when requested
    - _Requirements: 2.1, 2.3, 5.6, 15.3_

- [x] 4. Implement management tokens
  - [x] 4.1 Implement `src/lib/tokens.ts`
    - `generateManagementToken()` (32 bytes from `node:crypto`, base64url, 43 characters), `hashToken(token)` (lowercase hex SHA-256), `isValidTokenFormat(token)` (`/^[A-Za-z0-9_-]{43}$/`)
    - _Requirements: 3.1, 3.2, 3.3, 3.4_

  - [x] 4.2 Write tests for token utilities
    - **Property 2: Token format and uniqueness** (sample of at least 1,000 tokens)
    - **Validates: Requirements 3.1, 3.4, 19.4**
    - **Property 3: Token hashing is deterministic, one-way-shaped, and non-revealing**
    - **Validates: Requirements 3.2, 3.3, 19.3**
    - _Requirements: 3.1, 3.2, 3.3, 3.4, 19.3, 19.4_

- [x] 5. Implement input validation
  - [x] 5.1 Implement `src/lib/validation.ts`
    - `parseRequestBody(rawBody)`: reject absent, non-JSON, non-object, or over 16 KB bodies
    - `validateDiskMetadata(body)`: trim `name` (1–50) and `creatorLabel` (0–50), `colors` array of 1–4 values from `ALLOWED_COLORS`, `labelStyle` from `ALLOWED_LABEL_STYLES`; on failure return the field name and never the submitted value
    - `validateExpectedGeneration(body)`: integer ≥ 0
    - Import option lists only from `diskOptions.ts`; export `ValidationResult` and `DiskMetadataInput`
    - _Requirements: 11.1, 11.2, 11.3, 11.4, 11.5, 11.6, 11.7, 11.8, 9.8_

  - [x] 5.2 Write tests for validation
    - Boundary examples: exactly 50 characters, 51 characters, empty `name` after trim, empty `creatorLabel`, exactly 1 and 4 colors, 5 colors, unknown color, unknown label style, body over 16 KB, error message does not echo the value
    - **Property 11: Validation accepts exactly the inputs within the documented bounds**
    - **Validates: Requirements 11.2, 11.3, 11.4, 11.5, 19.9**
    - _Requirements: 11.2, 11.3, 11.4, 11.5, 11.6, 11.7, 9.8, 19.1, 19.9_

- [x] 6. Implement the repository, DynamoDB-backed and in-memory
  - [x] 6.1 Define repository types and interface in `src/lib/disksRepository.ts`
    - `DiskRecord` (full item shape including keys, published fields, and `draft`), `CreateDiskInput`, and the `DisksRepository` interface: `identityExists`, `createDiskWithNewIdentity`, `createDisk`, `countDisksForTokenHash`, `listDisksByTokenHash`, `getDiskById`, `updateDiskDraft`, `saveDisk` (outcomes `saved`, `stale`, `uploads-in-flight`, `not-found`), `deleteDisk`
    - Export `getDisksRepository()` singleton following the `getDocumentClient()` caching pattern
    - _Requirements: 14.1, 14.2_

  - [x] 6.2 Implement the DynamoDB repository
    - `identityExists`: `GetItem` on `OWNER#<hash>` with `ConsistentRead: true`; never queries `GSI1`
    - `createDiskWithNewIdentity`: one `TransactWriteItems` with two Puts (Identity_Item and Disk_Item), each `attribute_not_exists(PK)`; Disk_Item has `GSI1PK = MGMT#<hash>`, published fields and `draft` set to the same values, counters 0, `sharingEnabled` false, no `savedAt`, no `GSI2PK`
    - `createDisk`: single conditional `PutItem` of the Disk_Item
    - `countDisksForTokenHash` and `listDisksByTokenHash`: `Query` on `GSI1` with no filter
    - `getDiskById`: `GetItem` with `ConsistentRead: true`
    - `updateDiskDraft`: `UpdateItem` with `SET draft = :draft`, condition `attribute_exists(PK) AND GSI1PK = :hash`, `ReturnValues: ALL_NEW`; return null on conditional failure
    - `saveDisk`: single `UpdateItem` copying `draft` fields into the published fields (alias `#name`), `publishedGeneration + :one`, `savedAt = :now`, condition on existence, owner, `publishedGeneration = :expected`, and `pendingUploadCount = :zero`; on `ConditionalCheckFailedException` do one `GetItem` to choose `stale`, `uploads-in-flight`, or `not-found`; no file items read or written
    - `deleteDisk`: conditional `DeleteItem` (`attribute_exists(PK) AND GSI1PK = :hash`) in one function; never touches the Identity_Item
    - All values passed as expression attribute values; on SDK errors log only `{ errorName, context }` and throw a generic error; no S3 access
    - _Requirements: 3.5, 4.5, 4.8, 5.1, 5.2, 5.3, 5.7, 5.8, 6.1, 6.2, 8.1, 8.2, 8.3, 9.1, 9.2, 9.3, 10.1, 10.2, 10.5, 11.8, 13.4, 14.1, 14.3, 14.5, 18.2_

  - [x] 6.3 Implement the in-memory fake repository for tests
    - Create `backend/src/test/fakeDisksRepository.ts` implementing `DisksRepository` with `Map`s for Disk_Items (with `draft` and published fields) and Identity_Items
    - Reproduce the same conditional semantics: ownership by `GSI1PK`, generation and `pendingUploadCount` checks, draft-to-published copy on Save, identity-based auth
    - Allow tests to force `listDisksByTokenHash` and `countDisksForTokenHash` to return empty or a fixed count, set `pendingUploadCount` directly, and inspect stored state
    - _Requirements: 14.2, 19.2_

- [x] 7. Implement authentication
  - [x] 7.1 Implement `src/lib/auth.ts`
    - `authenticate(event, repo)`: find the `Authorization` header case-insensitively, require `Bearer <token>`, require `isValidTokenFormat`, hash, then `repo.identityExists`; return `{ ok: true, tokenHash }` or `{ ok: false }` with no distinction between failure modes
    - Never read the token from the path, query string, or body
    - _Requirements: 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 4.7, 4.8, 4.9_

  - [x] 7.2 Write tests for authentication
    - Examples: header casings, missing header, wrong scheme, malformed token, unknown token all return `ok: false`; valid token with an Identity_Item and zero disks authenticates
    - **Property 4: Authorization header lookup is case-insensitive**
    - **Validates: Requirements 4.2**
    - **Property 13: Authentication depends only on the Identity_Item** (covers the auth outcome here; the empty-list and 401 handler checks are in task 8.6)
    - **Validates: Requirements 4.5, 4.6, 4.7, 4.8, 19.13**
    - _Requirements: 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 4.7, 4.9, 19.13_

- [x] 8. Implement disk handlers and wire routes
  - [x] 8.1 Create `src/modules/disks.ts` with shared helpers, create, and list
    - Injectable repository dependency (module-level default `getDisksRepository()`, overridable in tests); all responses built through `response.ts`
    - Mapper from `DiskRecord` to `PublicDisk`: take `name`, `creatorLabel`, `colors`, `labelStyle` from `draft`; never emit `PK`, `SK`, `GSI1PK`, `GSI2PK`, or `draft`
    - `createDiskHandler`: with no `Authorization` header, validate, generate and hash a token, call `createDiskWithNewIdentity`, return `created(..., { noStore: true })` with `managementToken`; with a header, authenticate (401 and no writes on failure), check the 50-disk limit via `countDisksForTokenHash` (409 `DISK_LIMIT_REACHED`), call `createDisk`, return 201 without `managementToken`; ignore body fields other than the four metadata fields; invalid body returns 400 before any write; no idempotency
    - `listDisksHandler`: authenticate, query by token hash, return `{ disks }` with no filtering or sorting
    - _Requirements: 2.4, 5.1, 5.2, 5.3, 5.4, 5.5, 5.6, 5.7, 5.8, 5.9, 5.10, 5.11, 5.12, 5.13, 5.14, 6.1, 6.2, 6.3, 6.4, 6.5, 13.2, 13.3_

  - [x] 8.2 Add get and update handlers to `src/modules/disks.ts`
    - `getDiskHandler`: authenticate, validate `diskId` as a UUID, `getDiskById`, compare `GSI1PK` with `MGMT#<hash>`; identical 404 `NOT_FOUND` body for non-UUID, missing, and other-owner disks
    - `updateDiskHandler`: authenticate, validate UUID and body, call `updateDiskDraft`; return 200 with the Public_Disk (Working_Values from `draft`); null result maps to 404; validation failure leaves the disk unchanged
    - _Requirements: 7.1, 7.2, 7.3, 8.1, 8.2, 8.3, 8.4, 8.5, 8.6, 12.1, 12.2, 12.3_

  - [x] 8.3 Add save and delete handlers to `src/modules/disks.ts`
    - `saveDiskHandler`: authenticate, validate UUID and `expectedGeneration`, call `saveDisk`; `saved` returns 200, `stale` returns 409 `STALE_WRITE`, `uploads-in-flight` returns 409 `UPLOADS_IN_FLIGHT`, `not-found` returns 404
    - `deleteDiskHandler`: authenticate, validate UUID, call `deleteDisk`; true returns 200 `{ diskId }`, false returns 404; delete logic stays in the single repository function
    - Unexpected repository errors propagate to the `app.ts` catch-all (500, generic body)
    - _Requirements: 9.1, 9.2, 9.4, 9.5, 9.6, 9.7, 9.8, 9.9, 9.10, 10.1, 10.2, 10.3, 10.4, 10.5, 12.1, 12.2, 13.4_

  - [x] 8.4 Register disk routes in `src/app.ts`
    - Add `POST /disks`, `GET /disks`, `GET /disks/{diskId}`, `PUT /disks/{diskId}`, `POST /disks/{diskId}/save`, `DELETE /disks/{diskId}` alongside `GET /health`
    - Run `npx tsc --noEmit` and `sam build` in `backend/` to confirm compilation
    - `template.yaml` gets one change only: a `DynamoDbEndpoint` parameter (default `""`) that sets `DYNAMODB_ENDPOINT` in the function's environment. SAM Local ignores `env.json` values for undeclared variables, so this is the only infrastructure change needed for the Lambda to reach DynamoDB Local. Deployed stacks leave it empty.
    - _Requirements: 1.1, 1.2, 1.6, 14.3, 14.4_

  - [x] 8.5 Write handler tests for create, list, get, and update
    - Use the in-memory fake; first create writes an Identity_Item and a Disk_Item and returns `managementToken` with `no-store`; create with a token writes only a Disk_Item and returns no token; a bad `Authorization` header on create returns 401 and writes nothing; invalid body writes nothing; the 50-disk limit returns 409; two token-less creates yield two identities, two tokens, two disks, and the first token cannot see the second disk
    - **Property 5: Every authentication failure produces an identical, generic 401**
    - **Validates: Requirements 4.4, 4.7, 4.9**
    - **Property 6: Created disks have server-controlled defaults and ignore extra fields**
    - **Validates: Requirements 5.7, 5.8, 5.9, 19.7**
    - **Property 7: Update changes only the draft**
    - **Validates: Requirements 8.1, 8.2, 19.10**
    - **Property 12: Cross-tenant requests never succeed and never reveal existence** (get, update; save and delete are covered in 8.6)
    - **Validates: Requirements 7.2, 8.4, 12.1, 12.2, 12.4**
    - **Property 14: Public responses never contain internal keys or the draft map, and the token field appears only once**
    - **Validates: Requirements 5.3, 5.5, 5.6, 13.2, 13.3, 19.8**
    - **Property 15: Create-then-get round trip preserves submitted metadata**
    - **Validates: Requirements 19.7**
    - _Requirements: 5.1, 5.3, 5.4, 5.10, 5.12, 5.13, 6.1, 7.1, 7.2, 8.1, 8.4, 19.1, 19.2_

  - [x] 8.6 Write handler tests for save and delete
    - Examples: a stale Save and an uploads-in-flight Save each return the right 409 code and leave the disk unchanged (one named test per branch of the fallback read); repeat delete returns 404; deleting the last disk leaves the Identity_Item and `GET /disks` returns 200 with an empty `disks` array even when the fake's list returns empty
    - **Property 8: Save succeeds exactly when generation and upload count agree, and is otherwise a no-op**
    - **Validates: Requirements 9.1, 9.2, 9.5, 9.6, 9.10, 19.5, 19.6**
    - **Property 9: Save publishes the draft**
    - **Validates: Requirements 9.2, 9.4, 19.11**
    - **Property 10: Published fields reflect only the most recent Save**
    - **Validates: Requirements 8.2, 9.2, 19.12**
    - **Property 12: Cross-tenant requests never succeed and never reveal existence** (save, delete)
    - **Validates: Requirements 9.7, 10.3, 12.1, 12.2, 12.4**
    - **Property 13: Authentication depends only on the Identity_Item** (handler level: zero-disk identity gets 200 and an empty list; unknown hash gets 401)
    - **Validates: Requirements 4.6, 4.7, 10.2, 19.13**
    - _Requirements: 9.1, 9.2, 9.4, 9.5, 9.6, 9.7, 9.8, 10.1, 10.2, 10.3, 19.1, 19.2_

- [x] 9. Checkpoint — backend unit tests
  - Run `npx vitest --run` and `npx tsc --noEmit` in `backend/`. Ensure all tests pass, ask the user if questions arise.

- [x] 10. Local end-to-end journey and CORS scripts
  - [x] 10.1 Create the local journey script `backend/scripts/phase2-journey.sh`
    - Bash script using `curl` and no AWS tooling; takes `API_URL` (default `http://127.0.0.1:3000`); the script itself must not start Docker, DynamoDB Local, SAM Local, or any server
    - Verifies, printing PASS/FAIL per step and exiting non-zero on failure: token-less `POST /disks` returns 201 with `managementToken`; `GET /disks` with the token returns the disk; no token and a wrong well-formed token return 401; a second `POST /disks` with the token returns 201 without `managementToken` and the list then holds both; a second identity's `GET /disks/{diskId}` returns 404 with a body identical to a nonexistent id; `PUT` changes `name` without changing `publishedGeneration`; `POST .../save` with `expectedGeneration: 0` returns 200 with `publishedGeneration` 1 and a repeat returns 409 `STALE_WRITE`; `DELETE` returns 200 and a repeat returns 404; after deleting every disk, `GET /disks` returns 200 with an empty `disks` array
    - Every `GET /disks` assertion in the journey uses a shared bounded-retry helper to allow for GSI1 eventual consistency: a fixed number of attempts (for example 10) with a short sleep between them (for example 0.5 s), repeated until the expected condition holds. This covers the first list showing the new disk, the list showing both disks after the second create, the list being empty after all disks are deleted, and any other list assertion. Failing to meet the condition after the last attempt is a journey failure (FAIL, non-zero exit). DynamoDB Local rarely needs the retries, but real AWS may
    - Optional argument to a SAM Local log file; when given, the script greps it and fails if the issued token appears
    - _Requirements: 5.1, 5.3, 6.1, 6.4, 7.2, 8.1, 9.2, 9.5, 10.1, 10.2, 10.3, 12.2, 13.1, 20.1, 20.2, 20.3, 20.4, 20.5, 20.6, 20.7, 20.10_

  - [x] 10.2 Create the CORS preflight script `backend/scripts/check-cors.sh`
    - `curl -i -X OPTIONS` against `/disks`, `/disks/{diskId}`, and `/disks/{diskId}/save` with `Origin: http://localhost:5173`, `Access-Control-Request-Method`, and `Access-Control-Request-Headers: authorization,content-type`
    - Assert `Access-Control-Allow-Origin` equals the allowed origin, `Access-Control-Allow-Headers` includes `Authorization` and `Content-Type`, and `Access-Control-Allow-Methods` includes `GET`, `POST`, `PUT`, `DELETE`; also assert the CORS headers on a 401 and a 404 response
    - If the check fails under SAM Local, limit any fix to CORS headers or OPTIONS handling
    - _Requirements: 15.1, 15.2, 15.3, 15.4, 20.8_

- [x] 11. Frontend typed API client and dev test page
  - [x] 11.1 Generalize `frontend/src/api/client.ts` and add `frontend/src/api/disks.ts`
    - Replace `get` internals with a `request<T>(path, { method, body, token })` helper that sets `Content-Type`, adds `Authorization: Bearer <token>` only when a token is passed, JSON-serializes `body`, and throws the existing `ApiError(status, code, message)` on non-2xx; keep `get` and `getHealth` working
    - `disks.ts`: `PublicDisk`, `DiskMetadataInput`, `CreateDiskResponse` types and `createDisk`, `listDisks`, `getDisk`, `updateDisk`, `saveDisk`, `deleteDisk`; the token is a function argument and is never stored in `localStorage`, `sessionStorage`, cookies, or the URL
    - Verify `tsc --noEmit` passes in `frontend/`
    - _Requirements: 16.1, 16.2, 16.3, 16.4, 16.5, 16.6, 16.7_

  - [x] 11.2 Add frontend test setup and API client tests
    - Add `vitest` as a frontend dev dependency and a `test` script (`vitest --run`); run `npm install` in `frontend/`
    - Mock `fetch`: assert the `Authorization: Bearer <token>` header is set when a token is passed and absent otherwise, and a non-2xx response throws `ApiError` with the right `status` and `code`; `getHealth` still works
    - _Requirements: 16.3, 16.5, 16.6, 19.15_

  - [x] 11.3 Create the dev-only test page and mount it
    - `frontend/src/dev/DisksDevTestPage.tsx`: labeled inputs and native `button` elements for create, list, get by id, update, save with `expectedGeneration`, and delete; a labeled token field that is filled from a create response and can be pasted over
    - Show the latest status and body (or `ApiError` status, code, message) in a `<pre>`; announce each outcome in an `aria-live="polite"` region; show a visible "Development tool" banner
    - Hold the token in component state only; no `localStorage`, `sessionStorage`, cookies, URL, or console output of the token
    - Render from `App.tsx` only when `import.meta.env.DEV`; no My Disks grid, search, sorting, or retro styling
    - Verify `tsc --noEmit` passes in `frontend/`
    - _Requirements: 17.1, 17.2, 17.3, 17.4, 17.5, 17.6, 17.7, 17.8, 17.9_

- [x] 12. Update README for local Phase 2 validation
  - [x] 12.1 Document the Phase 2 local workflow and known limitations in `README.md`
    - Commands, each to be run by the user in a separate terminal: DynamoDB Local via Docker, `node scripts/create-local-table.mjs`, `sam local start-api --port 3000 --env-vars env.json`, `npm run dev` in `frontend/`, then `scripts/phase2-journey.sh` and `scripts/check-cors.sh`
    - State that DynamoDB Local is in-memory, so a restart wipes all data and every issued management token stops working
    - Record the known limitations from Requirement 21: lost create response, no first-create idempotency (cross-reference the lost-response item), persistent Identity_Items, token holder controls all disks in the identity, approximate 50-disk limit with no rate limiting, eventually consistent `GET /disks` that DynamoDB Local does not reproduce, draft versus published behavior and the Phase 5 note, and that Phase 1 deployment tasks remain on hold and Phase 2 is not deployed
    - _Requirements: 18.4, 18.5, 21.1, 21.2, 21.3, 21.4, 21.5, 21.6, 21.7, 21.8_

- [x] 13. Checkpoint — local stack journey and CORS (user-run)
  - The user starts the long-running pieces in their own terminals (Docker with DynamoDB Local, the table script, `sam local start-api`); tasks must not start these servers.
  - Run `scripts/phase2-journey.sh` (passing the SAM Local log file if captured) and `scripts/check-cors.sh` and confirm every step passes.
  - Ensure all tests pass, ask the user if questions arise.

- [x] 14. Checkpoint — browser journey through the dev test page (user-run)
  - With the local stack from task 13 and `npm run dev` running in the user's terminals, repeat the journey in the browser at `http://localhost:5173` through the dev test page: create, list, get, update, save, stale save, delete, wrong token.
  - Confirm no CORS errors in the browser console and that 401, 404, and 409 bodies are readable on the page.
  - Ensure all tests pass, ask the user if questions arise.

- [x] 15. Final checkpoint — Phase 2 complete
  - Run `npx vitest --run` in `backend/` and in `frontend/`, and `tsc --noEmit` in both; confirm `template.yaml` has no changes beyond the `DynamoDbEndpoint` parameter from task 8.4 and no AWS calls or credentials were needed.
  - Ensure all tests pass, ask the user if questions arise.

## Notes

- No tasks are marked optional, matching Phase 1: tests are core validation. Property tests use `fast-check` (added in task 1.1) and run at least 100 iterations each, tagged with a comment naming the design property.
- Each task references specific requirements for traceability. The design document holds the exact DynamoDB expressions and signatures; implement what it specifies with no extra scope.
- Phase 1 deployment tasks (9, 10, 11 there) remain on hold. This plan has no AWS credentials, AWS CLI, or deployment tasks. The only `template.yaml` change is the `DynamoDbEndpoint` parameter in task 8.4.
- Tasks 13 and 14 need the user to run Docker, DynamoDB Local, the table script, `sam local start-api`, and the Vite dev server themselves. No task starts a long-running server.
- The user's build journal hook may record progress as tasks complete; no task edits `docs/build-journal.md`.
- Out of scope: file items, S3, uploads, sharing, `GSI2PK`, the retro UI, and the My Disks grid (Phases 3 to 5).

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1"] },
    { "id": 1, "tasks": ["2.1", "3.1", "4.1", "5.1", "6.1", "11.1"] },
    { "id": 2, "tasks": ["2.2", "3.2", "4.2", "5.2", "6.2", "6.3", "7.1", "11.2", "11.3"] },
    { "id": 3, "tasks": ["7.2", "8.1"] },
    { "id": 4, "tasks": ["8.2"] },
    { "id": 5, "tasks": ["8.3"] },
    { "id": 6, "tasks": ["8.4"] },
    { "id": 7, "tasks": ["8.5", "8.6", "10.1", "10.2", "12.1"] },
    { "id": 8, "tasks": ["9"] },
    { "id": 9, "tasks": ["13"] },
    { "id": 10, "tasks": ["14"] },
    { "id": 11, "tasks": ["15"] }
  ]
}
```
