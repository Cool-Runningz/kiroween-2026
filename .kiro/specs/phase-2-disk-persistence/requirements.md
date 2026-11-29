# Requirements Document

## Introduction

Phase 2 of Floppygram adds disk persistence and guest management access to the backend. A guest can create virtual floppy disks, list them, read one, edit its metadata, Save it (publish a new generation), and delete it. No account is needed. Access is controlled by a private management token that the backend generates on the creator's first disk creation, returns once, and stores only as a hash. Token validity is recorded in a small identity record written in the same transaction as the first disk, so authentication does not depend on an eventually consistent index. Disk metadata edits are staged in a working copy (`draft`) and become the published values only on Save.

Phase 2 is validated entirely locally (SAM Local + DynamoDB Local, no AWS credentials, no AWS CLI). Deployment remains on hold. The frontend gets typed API client functions and one plain, dev-only test page so the `Authorization` header and CORS preflight can be checked in a real browser.

### Scope boundaries

- **In scope:** create, list, get, update (rename/restyle of the working copy), Save (publishes the working copy), and delete of disk items; the Identity_Item; management token generation, hashing, and verification; path-parameter routing; input validation; typed frontend API functions; a dev-only test page.
- **Phase 3 (not built here):** file items (photo, note, link), uploads, S3, upload confirmation, capacity enforcement. Phase 2 disks have no file items. The fields `pendingUploadCount`, `totalWorkingSize`, `totalPublishedSize`, and `sharingEnabled` are initialised per the data model and not otherwise operated on. Delete in Phase 2 removes the disk item only; Phase 3 extends delete to sweep file items and S3 objects.
- **Phase 4 (not built here):** retro desktop UI, My Disks grid, search, sort, and the bookmarkable management link. In Phase 4 that link is expected to carry the token in the URL fragment (`#`), which browsers never send to servers.
- **Phase 5 (not built here):** sharing links, `GSI2PK`, recipient access, and revocation. Phase 2 creates disk items without `GSI2PK`. Recipient views are expected to read the top-level published fields and to treat a disk with no `savedAt` as not yet shared; this is a boundary note, not designed here.
- **Deferred features** listed in `product-context.md` remain deferred.

## Glossary

- **Backend**: The AWS SAM project in `backend/` (single Lambda with internal routing).
- **Lambda_Handler**: The `src/app.ts` handler that receives every API Gateway proxy event.
- **Router**: The routing logic in `Lambda_Handler` that matches method and path to a handler.
- **Path_Template**: A route path such as `/disks/{diskId}` in which `{name}` segments are variables.
- **Disks_Module**: The `src/modules/disks.ts` module that implements the disk endpoints.
- **Response_Builder**: The `src/lib/response.ts` module that builds every API response and injects CORS headers.
- **Token_Utils**: The `src/lib/tokens.ts` module that generates and hashes management tokens.
- **Validation_Utils**: The `src/lib/validation.ts` module that validates request input.
- **Disk_Options**: The single module (in `Backend`) that defines the allowed disk colors and label styles.
- **Disk_Store**: The `src/lib/` module that performs all DynamoDB reads and writes for disk items. AWS SDK calls stay inside `lib/`.
- **Disk_Item**: The DynamoDB item with `PK = DISK#<diskId>` and `SK = METADATA`, as defined in `tech-conventions.md`, extended in Phase 2 with a `draft` map.
- **Published_Fields**: The top-level `name`, `creatorLabel`, `colors`, and `labelStyle` attributes of a Disk_Item. They hold the values from the most recent Save (or the initial values before the first Save). A future Phase 5 recipient reads these.
- **Draft**: The `draft` map attribute of a Disk_Item, holding the working values of `name`, `creatorLabel`, `colors`, and `labelStyle`. Update writes only the Draft; Save copies the Draft into the Published_Fields.
- **Working_Values**: The values stored in the Draft. Creator-facing responses present these values.
- **Management_Token**: A random secret (32 random bytes, base64url-encoded) that lets its holder manage a creator's disks. Anyone holding it controls those disks.
- **Token_Hash**: The SHA-256 hash (hex) of a `Management_Token`. Only the hash is stored, so a database leak does not reveal usable tokens.
- **Identity_Item**: A DynamoDB item in the main table with `PK = OWNER#<Token_Hash>` and `SK = METADATA`. Its only attributes besides the keys are `createdAt`. It has no `GSI1PK` or `GSI2PK` and no counters. Its existence proves a Management_Token is valid.
- **Management_Identity**: The Identity_Item for a Token_Hash together with the set of disks whose `GSI1PK` equals `MGMT#<Token_Hash>`.
- **Eventual_Consistency**: A property of GSI reads: a query on a GSI may briefly omit an item that was just written. GSI reads cannot be made strongly consistent.
- **Consistent_Read**: A DynamoDB `GetItem` with `ConsistentRead` set to true, which reflects all earlier successful writes. Available on the main table only.
- **GSI1**: A global secondary index (a second lookup path on the table) keyed on `GSI1PK`. Used to find all disks for one `Token_Hash`.
- **Conditional_Write**: A DynamoDB write that only applies if a stated condition is true at write time. If the condition is false, DynamoDB rejects the write and nothing changes.
- **Generation**: The integer `publishedGeneration` on a `Disk_Item`. It starts at 0 and increases by 1 on each successful Save.
- **Save**: The explicit publish action: one `Conditional_Write` that copies the Draft into the Published_Fields, increases `Generation`, and sets `savedAt`.
- **Creator**: A caller who presents a valid `Management_Token`.
- **Public_Disk**: The JSON representation of a disk returned to creators. It contains `diskId`, `name`, `creatorLabel`, `colors`, `labelStyle`, `publishedGeneration`, `pendingUploadCount`, `savedAt`, `sharingEnabled`, `totalWorkingSize`, `totalPublishedSize`, and `createdAt`. The `name`, `creatorLabel`, `colors`, and `labelStyle` fields carry the Working_Values (from the Draft); the Published_Fields and the `draft` map itself are not exposed in Phase 2 responses. It never contains `PK`, `SK`, `GSI1PK`, `GSI2PK`, or any token value.
- **API_Client**: The frontend module(s) under `frontend/src/api/` that call the Backend.
- **Dev_Test_Page**: The single plain, unstyled, development-only React page that exercises the disk endpoints.
- **DynamoDB_Local**: The local DynamoDB emulator (Docker, port 8000), in-memory.
- **SAM_Local**: `sam local start-api` on port 3000.

---

## Requirements

### Requirement 1: Path-Parameter Routing

**User Story:** As a developer, I want the Router to match paths that contain variables, so that endpoints like `/disks/{diskId}` can be implemented.

#### Acceptance Criteria

1. THE Router SHALL support routes declared with a `Path_Template` in which each `{name}` segment matches exactly one non-empty path segment.
2. WHEN a request matches a route whose `Path_Template` contains variables, THE Router SHALL pass the extracted values to the route handler as named path parameters.
3. THE Router SHALL populate path parameters itself and SHALL NOT depend on `event.pathParameters`, because the API Gateway proxy resource `/{proxy+}` does not provide them.
4. WHEN a request path contains extra segments beyond a `Path_Template`, THE Router SHALL NOT match that route.
5. WHEN a request matches no route, THE Router SHALL return the existing `404` response with code `NOT_FOUND`.
6. THE Router SHALL continue to route `GET /health` exactly as in Phase 1.
7. WHEN a route handler throws an unexpected error, THE Lambda_Handler SHALL log a message that excludes the event, request headers, and request body, and return `500` with code `INTERNAL_ERROR`.
8. IF a request path contains an empty segment between two slashes, such as `/disks//123` or `/disks/123//save`, THEN THE Router SHALL NOT match the request to any route, including a route with a `{diskId}` variable, and SHALL return the `404` response with code `NOT_FOUND`.
9. THE Router SHALL tolerate a single leading slash and a single trailing slash on a request path, so `/disks/123/` matches the same route as `/disks/123`.

---

### Requirement 2: Response Builder Additions

**User Story:** As a developer, I want all Phase 2 error responses built by the Response_Builder, so that every error uses the `{ error, code }` format.

#### Acceptance Criteria

1. THE Response_Builder SHALL provide an `unauthorized` function that returns HTTP `401` with a `{ error, code }` body where `code` is `UNAUTHORIZED`.
2. THE Response_Builder SHALL reuse the existing `badRequest` (400), `conflict` (409), `notFound` (404), and `serverError` (500) functions for Phase 2 errors.
3. THE Response_Builder SHALL provide a way to build a `201` success response for resource creation.
4. THE Disks_Module SHALL import response construction exclusively from the Response_Builder.
5. THE Response_Builder SHALL use only these error codes in Phase 2: `UNAUTHORIZED`, `NOT_FOUND`, `VALIDATION_ERROR`, `STALE_WRITE`, `UPLOADS_IN_FLIGHT`, `DISK_LIMIT_REACHED`, `INTERNAL_ERROR`.

---

### Requirement 3: Management Token Generation and Hashing

**User Story:** As a creator, I want a hard-to-guess management token whose raw value is never stored, so that only I can manage my disks and a database leak does not expose working tokens.

#### Acceptance Criteria

1. WHEN Token_Utils generates a Management_Token, THE Token_Utils SHALL produce 32 bytes from a cryptographically secure random source, encoded as base64url without padding (43 characters).
2. WHEN Token_Utils hashes a Management_Token, THE Token_Utils SHALL return the lowercase hex SHA-256 digest of the token string.
3. THE Token_Utils SHALL produce the same Token_Hash every time it hashes the same Management_Token.
4. THE Token_Utils SHALL expose a function that reports whether a string has the format of a Management_Token (43 base64url characters).
5. THE Disk_Store SHALL store the Token_Hash only in `GSI1PK` (as `MGMT#<Token_Hash>`) and in the Identity_Item key (`OWNER#<Token_Hash>`), and SHALL NOT store the raw Management_Token in any attribute or key.

---

### Requirement 4: Management Token Authentication

**User Story:** As a creator, I want the backend to verify my token on every request, so that nobody else can read or change my disks.

#### Acceptance Criteria

1. THE Backend SHALL read the Management_Token from the `Authorization` request header in the form `Bearer <token>`.
2. THE Backend SHALL look up the `Authorization` header name case-insensitively.
3. THE Backend SHALL NOT accept a Management_Token from the URL path, query string, or request body.
4. WHEN a request to an endpoint other than create-disk has no `Authorization` header, a header that is not `Bearer <token>`, or a token that does not have the Management_Token format, THE Backend SHALL return `401` with code `UNAUTHORIZED`.
5. WHEN a request presents a well-formed Management_Token, THE Backend SHALL compute the Token_Hash and perform a `GetItem` with Consistent_Read on the Identity_Item with `PK = OWNER#<Token_Hash>` and `SK = METADATA`.
6. WHEN the Identity_Item exists, THE Backend SHALL treat the caller as a Creator, regardless of how many disks the Management_Identity currently has.
7. IF the Identity_Item does not exist, THEN THE Backend SHALL return `401` with code `UNAUTHORIZED`.
8. THE Backend SHALL NOT use a query on `GSI1` to authenticate a request.
9. THE Backend SHALL return the same `401` body for every authentication failure, so the response does not reveal which check failed.

---

### Requirement 5: Create Disk

**User Story:** As a guest, I want to create a disk without registering, so that I can start using Floppygram immediately and receive a management token the first time.

#### Acceptance Criteria

1. WHEN a `POST /disks` request has a valid body and no `Authorization` header, THE Disks_Module SHALL generate a new Management_Token, write the Identity_Item and the Disk_Item together in one `TransactWriteItems` call so that both are written or neither is, and return `201` with the Public_Disk and the raw `managementToken` in the body.
2. THE Disk_Store SHALL make the Identity_Item write in that transaction conditional on `attribute_not_exists(PK)`, and SHALL write the Disk_Item with `GSI1PK = MGMT#<Token_Hash>`.
3. WHEN a `POST /disks` request has a valid body and a valid Management_Token (authenticated per Requirement 4), THE Disks_Module SHALL write only the Disk_Item, with the `GSI1PK` derived from that token, and return `201` with the Public_Disk and no `managementToken` field.
4. IF a `POST /disks` request has an `Authorization` header that fails Requirement 4 criteria 4 or 7, THEN THE Disks_Module SHALL return `401` with code `UNAUTHORIZED` and SHALL NOT create a disk, an Identity_Item, or a new Management_Token.
5. THE Disks_Module SHALL return a raw Management_Token only in a `201` create response that created a new Management_Identity, and SHALL NOT return it from any other endpoint.
6. WHEN a create response contains a Management_Token, THE Response_Builder SHALL include the header `Cache-Control: no-store`.
7. WHEN a disk is created, THE Disks_Module SHALL generate `diskId` as a UUID v4 on the server and set `publishedGeneration = 0`, `pendingUploadCount = 0`, `totalWorkingSize = 0`, `totalPublishedSize = 0`, `sharingEnabled = false`, and `createdAt` to the current ISO 8601 time, with `savedAt` absent and `GSI2PK` absent.
8. WHEN a disk is created, THE Disks_Module SHALL set the Published_Fields and the Draft to the same validated initial values, so the `draft` map always exists.
9. THE Disks_Module SHALL ignore request body fields other than `name`, `creatorLabel`, `colors`, and `labelStyle`, so a client cannot set `diskId`, `publishedGeneration`, or any key attribute.
10. IF the Management_Identity already has 50 disks according to a `GSI1` query, THEN THE Disks_Module SHALL return `409` with code `DISK_LIMIT_REACHED` and SHALL NOT create a disk.
11. THE Disks_Module SHALL treat the 50-disk count as approximate, because `GSI1` reads are eventually consistent and concurrent creates can briefly exceed the limit.
12. IF the request body fails validation (Requirement 11), THEN THE Disks_Module SHALL return `400` with code `VALIDATION_ERROR` and SHALL NOT create a disk, an Identity_Item, or a Management_Token.
13. WHEN a `POST /disks` request has no `Authorization` header, THE Disks_Module SHALL treat the request as a new first create, including when the client is repeating an earlier first-create request after a lost response or a timeout, and SHALL create a separate Identity_Item, a new Management_Token, and a separate Disk_Item. The Backend SHALL NOT provide idempotency keys or request deduplication in Phase 2.
14. WHERE a client still holds the original Management_Token, THE client SHOULD send it in the `Authorization` header when repeating a create request, so that the new Disk_Item joins the original Management_Identity (criterion 3).

---

### Requirement 6: List Disks

**User Story:** As a creator, I want to retrieve all of my disks with my token, so that a future My Disks area can display them.

#### Acceptance Criteria

1. WHEN a Creator sends `GET /disks`, THE Disks_Module SHALL query `GSI1` for `MGMT#<Token_Hash>` and return `200` with a `disks` array of Public_Disk objects presenting the Working_Values.
2. THE Disks_Module SHALL return only disks whose `GSI1PK` matches the caller's Token_Hash.
3. THE Disks_Module SHALL NOT filter, search, or sort the list; search and sort are Phase 4 client concerns.
4. WHEN a request to `GET /disks` fails authentication, THE Backend SHALL return `401` with code `UNAUTHORIZED`.
5. THE Backend SHALL accept that, because `GSI1` reads are eventually consistent, a just-created disk may be absent from the list for a short time, and the Backend SHALL NOT treat this as an error. The create response already gives the client the new Public_Disk.

---

### Requirement 7: Get Disk

**User Story:** As a creator, I want to read one of my disks by ID, so that I can open it for editing.

#### Acceptance Criteria

1. WHEN a Creator sends `GET /disks/{diskId}` for a disk in the Creator's Management_Identity, THE Disks_Module SHALL return `200` with the Public_Disk presenting the Working_Values.
2. IF `diskId` does not exist, is not a valid UUID, or belongs to a different Management_Identity, THEN THE Disks_Module SHALL return `404` with code `NOT_FOUND` and an identical response body in all three cases.
3. WHEN a request to `GET /disks/{diskId}` fails authentication, THE Backend SHALL return `401` with code `UNAUTHORIZED`.

---

### Requirement 8: Update Disk Metadata

**User Story:** As a creator, I want to rename a disk and change its appearance as a working copy, so that I can personalise it and publish the change only when I choose to Save.

#### Acceptance Criteria

1. WHEN a Creator sends `PUT /disks/{diskId}` with a valid body containing `name`, `creatorLabel`, `colors`, and `labelStyle`, THE Disks_Module SHALL replace all four fields of the Draft on the Disk_Item and return `200` with the updated Public_Disk presenting the Working_Values.
2. WHEN a disk is updated, THE Disks_Module SHALL leave the Published_Fields, `publishedGeneration`, `savedAt`, `pendingUploadCount`, `totalWorkingSize`, `totalPublishedSize`, `sharingEnabled`, `createdAt`, and all key attributes unchanged.
3. THE Disks_Module SHALL apply the update as a Conditional_Write that requires the Disk_Item to exist with `GSI1PK` equal to the caller's `MGMT#<Token_Hash>`.
4. IF `diskId` does not exist, is not a valid UUID, or belongs to a different Management_Identity, THEN THE Disks_Module SHALL return `404` with code `NOT_FOUND`.
5. IF the request body fails validation (Requirement 11), THEN THE Disks_Module SHALL return `400` with code `VALIDATION_ERROR` and leave the Disk_Item unchanged.
6. WHEN a request to `PUT /disks/{diskId}` fails authentication, THE Backend SHALL return `401` with code `UNAUTHORIZED`.

---

### Requirement 9: Save Disk

**User Story:** As a creator, I want an explicit Save that publishes a new generation only when my view is current, so that stale tabs cannot overwrite newer work.

#### Acceptance Criteria

1. WHEN a Creator sends `POST /disks/{diskId}/save` with a body containing integer `expectedGeneration` ≥ 0, THE Disks_Module SHALL perform one Conditional_Write on the Disk_Item with the condition `publishedGeneration = :expected AND pendingUploadCount = 0 AND GSI1PK = MGMT#<Token_Hash>`.
2. WHEN the Save condition is true, THE Disks_Module SHALL, in that same single write, copy `draft.name`, `draft.creatorLabel`, `draft.colors`, and `draft.labelStyle` into the Published_Fields, increase `publishedGeneration` by 1, set `savedAt` to the current ISO 8601 time, and return `200` with the updated Public_Disk.
3. THE Disks_Module SHALL NOT read or update any file item during Save.
4. WHEN Save succeeds, THE Public_Disk Working_Values SHALL equal the Published_Fields now stored on the Disk_Item.
5. IF the Save condition fails because `publishedGeneration` differs from `expectedGeneration`, THEN THE Disks_Module SHALL return `409` with code `STALE_WRITE` and leave the Disk_Item unchanged.
6. IF the Save condition fails because `pendingUploadCount` is not 0, THEN THE Disks_Module SHALL return `409` with code `UPLOADS_IN_FLIGHT` and leave the Disk_Item unchanged.
7. IF `diskId` does not exist, is not a valid UUID, or belongs to a different Management_Identity, THEN THE Disks_Module SHALL return `404` with code `NOT_FOUND`.
8. IF the request body is missing `expectedGeneration` or it is not a non-negative integer, THEN THE Disks_Module SHALL return `400` with code `VALIDATION_ERROR`.
9. WHEN a request to `POST /disks/{diskId}/save` fails authentication, THE Backend SHALL return `401` with code `UNAUTHORIZED`.
10. WHEN Save succeeds on a disk that has no changes since the previous Save, THE Disks_Module SHALL still increase `publishedGeneration`, because unsaved-change detection is a client concern.

---

### Requirement 10: Delete Disk

**User Story:** As a creator, I want to permanently delete a disk, so that I can remove disks I no longer want.

#### Acceptance Criteria

1. WHEN a Creator sends `DELETE /disks/{diskId}` for a disk in the Creator's Management_Identity, THE Disks_Module SHALL delete the Disk_Item with a Conditional_Write that requires `GSI1PK` to equal the caller's `MGMT#<Token_Hash>`, and return `200` with the deleted `diskId`.
2. THE Disks_Module SHALL delete only the Disk_Item in Phase 2, because Phase 2 disks have no file items and no S3 objects, and SHALL NOT delete the Identity_Item, so the Management_Token remains valid after the last disk is deleted.
3. IF `diskId` does not exist, is not a valid UUID, or belongs to a different Management_Identity, THEN THE Disks_Module SHALL return `404` with code `NOT_FOUND`, so repeating a successful delete returns `404`.
4. WHEN a request to `DELETE /disks/{diskId}` fails authentication, THE Backend SHALL return `401` with code `UNAUTHORIZED`.
5. THE Disks_Module SHALL keep the delete logic in one place so Phase 3 can extend it to remove file items and S3 objects.

---

### Requirement 11: Input Validation and Curated Options

**User Story:** As a developer, I want all request input checked at the API boundary against limits and allowed values, so that bad data never reaches DynamoDB and Phase 4 can extend the options in one place.

#### Acceptance Criteria

1. THE Disk_Options module SHALL define the allowed `colors` values and allowed `labelStyle` values in one place, and no other module SHALL hard-code them. The final curated values are chosen in the design phase and Phase 4 extends them there.
2. THE Validation_Utils SHALL require `name` to be a string that, after trimming leading and trailing whitespace, has 1 to 50 characters, and SHALL store the trimmed value.
3. THE Validation_Utils SHALL require `creatorLabel` to be a string, after trimming, of 0 to 50 characters, and SHALL store the trimmed value.
4. THE Validation_Utils SHALL require `colors` to be an array of 1 to 4 strings, each present in the Disk_Options allowed colors.
5. THE Validation_Utils SHALL require `labelStyle` to be a string present in the Disk_Options allowed label styles.
6. IF the request body is absent, is not valid JSON, is not a JSON object, or exceeds 16 KB, THEN THE Disks_Module SHALL return `400` with code `VALIDATION_ERROR`.
7. IF any field fails validation, THEN THE Disks_Module SHALL return `400` with code `VALIDATION_ERROR` and an `error` message that names the invalid field and does not echo submitted values.
8. THE Validation_Utils SHALL treat all string values as plain text and SHALL NOT interpret them as markup or as DynamoDB expressions; the Disk_Store SHALL pass values only as expression attribute values, never by string concatenation into an expression.

---

### Requirement 12: Ownership and Non-Disclosure

**User Story:** As a creator, I want other people to be unable to learn whether my disks exist, so that guessing disk IDs reveals nothing.

#### Acceptance Criteria

1. THE Disks_Module SHALL authorise every disk read, update, Save, and delete by comparing the Disk_Item `GSI1PK` with the caller's `MGMT#<Token_Hash>`.
2. THE Disks_Module SHALL return `404 NOT_FOUND` (not `403`) when the disk is missing or owned by another Management_Identity. This is chosen because a `403` would confirm to an unauthorised caller that the disk ID exists.
3. THE Disks_Module SHALL return `401 UNAUTHORIZED` only when the caller's token itself is missing, malformed, or unknown, which reveals nothing about any disk.
4. FOR ALL pairs of distinct Management_Identities A and B, a request authenticated as A SHALL NOT read, list, update, Save, or delete any disk owned by B.

---

### Requirement 13: Secret Hygiene

**User Story:** As a creator, I want my management token kept out of logs and stray responses, so that nobody can recover it from operational data.

#### Acceptance Criteria

1. THE Backend SHALL NOT write the raw API Gateway event, request headers, request body, or any Management_Token to logs.
2. THE Backend SHALL NOT include a Management_Token, `GSI1PK`, or Token_Hash in any response body other than the single `managementToken` field allowed by Requirement 5.
3. THE Backend SHALL NOT include `PK`, `SK`, `GSI1PK`, `GSI2PK`, or the `draft` map in any Public_Disk.
4. IF the Disk_Store receives a DynamoDB error, THEN THE Backend SHALL log the error name and a short context message and SHALL return a generic `500` response without the error message text.

---

### Requirement 14: AWS Isolation and Infrastructure Stability

**User Story:** As a developer, I want AWS calls kept in `lib/` and no new infrastructure, so that Phase 2 stays small and testable without AWS.

#### Acceptance Criteria

1. THE Disk_Store SHALL be the only module that issues DynamoDB commands for disk items, and SHALL obtain its client from the existing `getDocumentClient`.
2. THE Disks_Module SHALL depend on the Disk_Store through functions that can be replaced with test doubles, so Disks_Module logic can be tested without DynamoDB.
3. THE Phase 2 implementation SHALL NOT change the DynamoDB table schema, add GSIs, or add AWS resources to `template.yaml`, except for any change required by Requirement 15. The Identity_Item and the `draft` attribute use the existing table and key schema.
4. THE Phase 2 implementation SHALL NOT add a new Lambda function, an authorizer, or a new npm dependency in the Backend unless the design phase documents a need.
5. THE Phase 2 implementation SHALL NOT read from or write to S3.

---

### Requirement 15: CORS and Preflight for the Authorization Header

**User Story:** As a developer, I want browser calls that send the `Authorization` header to work against SAM Local, so that the token flow is proven in a real browser before Phase 4.

#### Acceptance Criteria

1. WHEN a browser at `http://localhost:5173` sends a cross-origin request with an `Authorization` or JSON `Content-Type` header, THE SAM_Local API SHALL answer the `OPTIONS` preflight with `Access-Control-Allow-Origin` equal to the allowed origin and an `Access-Control-Allow-Headers` value that includes `Authorization` and `Content-Type`.
2. THE preflight response SHALL list every method used by Phase 2 (`GET`, `POST`, `PUT`, `DELETE`) in `Access-Control-Allow-Methods`.
3. THE Response_Builder SHALL include the same CORS headers on every Phase 2 response, including `401`, `404`, `409`, and `500` responses, so the browser can read error bodies.
4. IF the preflight does not succeed under SAM_Local with the existing Phase 1 CORS configuration, THEN THE Backend SHALL change the configuration so that it succeeds, and the change SHALL be limited to CORS headers or OPTIONS handling.
5. WHEN the Dev_Test_Page is used, THE preflight and actual requests SHALL show no CORS errors in the browser console.

---

### Requirement 16: Frontend API Client Functions

**User Story:** As a frontend developer, I want typed functions for each disk endpoint, so that Phase 4 can reuse them.

#### Acceptance Criteria

1. THE API_Client SHALL provide typed functions for create disk, list disks, get disk, update disk, save disk, and delete disk under `frontend/src/api/`.
2. THE API_Client SHALL define TypeScript types for Public_Disk, the create/update request bodies, and the create response (Public_Disk plus optional `managementToken`).
3. WHEN a function calls an endpoint that needs authentication, THE API_Client SHALL send the token in the `Authorization: Bearer <token>` header and SHALL NOT place it in the URL.
4. THE API_Client SHALL accept the token as a function argument and SHALL NOT store it in `localStorage`, `sessionStorage`, cookies, or the URL.
5. THE API_Client SHALL generalise the existing request helper to support methods other than `GET`, JSON request bodies, and extra headers, and SHALL keep `getHealth` working.
6. WHEN the Backend returns a non-`2xx` response, THE API_Client SHALL throw the existing typed `ApiError` with the HTTP status and the `code` from the response body.
7. THE API_Client SHALL compile without TypeScript errors under strict mode.

---

### Requirement 17: Dev Test Page

**User Story:** As a developer, I want one plain test page that exercises the disk endpoints in a browser, so that I can validate the Authorization header and CORS preflight before building the retro UI.

#### Acceptance Criteria

1. THE Dev_Test_Page SHALL provide controls to create a disk, list disks, get a disk by ID, save a disk with an `expectedGeneration`, and update a disk's metadata. Deleting a disk is optional on this page.
2. THE Dev_Test_Page SHALL use labeled form fields for every input and native `button` elements for every action.
3. THE Dev_Test_Page SHALL show the most recent response status and body (or `ApiError` code and message) in a text area or preformatted block.
4. WHEN a create response contains a `managementToken`, THE Dev_Test_Page SHALL hold the token in component state and make it available to later requests.
5. THE Dev_Test_Page SHALL allow the token to be pasted into a labeled field, so a stale-token and wrong-token request can be tried.
6. THE Dev_Test_Page SHALL NOT write the token to `localStorage`, `sessionStorage`, cookies, the URL, or the console.
7. THE Dev_Test_Page SHALL be rendered only in development builds (`import.meta.env.DEV`) and SHALL be marked on screen as a development tool, so production builds exclude it.
8. THE Dev_Test_Page SHALL NOT include a My Disks grid, search, sorting, or retro styling.
9. THE Dev_Test_Page SHALL report each request's outcome as text announced through an `aria-live` region.

---

### Requirement 18: Local-Only Validation Environment

**User Story:** As a developer without an AWS account, I want Phase 2 to run fully locally, so that I can build and verify it now.

#### Acceptance Criteria

1. THE Backend SHALL run Phase 2 against DynamoDB_Local and SAM_Local using the existing `env.json` variables (`DYNAMODB_ENDPOINT`, `TABLE_NAME`, `BUCKET_NAME`, `ALLOWED_ORIGIN`).
2. THE Phase 2 implementation SHALL work with the table created by `node scripts/create-local-table.mjs`, run from `backend/`, without changes to that table definition.
3. THE Phase 2 implementation SHALL NOT require AWS credentials or the AWS CLI.
4. WHEN DynamoDB_Local restarts, THE data SHALL be lost because the table is in-memory, and the README SHALL state that previously issued Management_Tokens then stop working.
5. THE README SHALL document the commands to run DynamoDB_Local, create the table, start SAM_Local, and start the Vite dev server for Phase 2.

---

### Requirement 19: Testing

**User Story:** As a developer, I want a lightweight but meaningful set of tests, so that the security- and consistency-critical behavior is checked without building a large test suite.

#### Acceptance Criteria

1. THE Backend SHALL include unit tests for: Router path-template matching, Token_Utils, Validation_Utils, and Disks_Module handlers using a replaced Disk_Store.
2. THE unit tests SHALL run without DynamoDB_Local, Docker, or AWS credentials, using a replaced Disk_Store that models the Identity_Item, the Draft, and the Published_Fields.
3. FOR ALL generated Management_Tokens, hashing then comparing SHALL satisfy: the Token_Hash is deterministic, differs from the raw token, and does not contain the raw token as a substring.
4. FOR ALL generated Management_Tokens in a sample of at least 1,000, THE Token_Utils SHALL produce no duplicates and every token SHALL satisfy the Management_Token format check.
5. FOR ALL sequences of successful Save operations on one disk, `publishedGeneration` SHALL increase by exactly 1 per Save and SHALL never decrease.
6. FOR ALL Save requests where `expectedGeneration` differs from the stored `publishedGeneration`, THE Disks_Module SHALL return `409` with code `STALE_WRITE` and the stored disk SHALL remain unchanged.
7. FOR ALL valid disk metadata, creating a disk then getting it with the same token SHALL return a Public_Disk with the same `name`, `creatorLabel`, `colors`, and `labelStyle` as submitted, after trimming (round-trip), and the stored Published_Fields and Draft SHALL both equal those values.
8. FOR ALL Public_Disk objects returned by any endpoint, the serialised response SHALL NOT contain the keys `PK`, `SK`, `GSI1PK`, or `GSI2PK`.
9. FOR ALL invalid inputs generated outside the limits of Requirement 11, THE Validation_Utils SHALL reject the input with a `VALIDATION_ERROR` result.
10. FOR ALL valid disk metadata updates, THE Disks_Module SHALL change only the Draft: the stored Published_Fields, `publishedGeneration`, and `savedAt` SHALL be unchanged after Update.
11. FOR ALL disk states with a Draft that differs from the Published_Fields, a successful Save SHALL leave the Published_Fields equal to the Draft that existed before Save, and the Public_Disk returned afterward SHALL equal the Published_Fields.
12. FOR ALL sequences of Update and Save operations, the Published_Fields SHALL equal the Draft values captured at the most recent successful Save (or the initial values if none), and SHALL never reflect an Update made after that Save.
13. FOR ALL requests authenticated with a Token_Hash that has an Identity_Item, THE Backend SHALL treat the caller as a Creator even when the Management_Identity has zero disks; FOR ALL Token_Hashes with no Identity_Item, THE Backend SHALL return `401`.
14. WHERE a property-testing library is not already installed, THE tests MAY express properties as loops over generated inputs and SHALL NOT add a dependency unless the design phase documents the need.
15. THE frontend API_Client SHALL have at least one test that checks the `Authorization: Bearer` header is set and that a non-`2xx` response throws `ApiError`.

---

### Requirement 20: Local End-to-End Journey

**User Story:** As a developer, I want a scripted local journey that proves the whole Phase 2 flow, so that I can confirm Phase 2 is complete.

#### Acceptance Criteria

1. WHEN the local stack (DynamoDB_Local with the table created, SAM_Local, Vite dev server) is running, THE journey SHALL verify with `curl` that `POST /disks` without a token returns `201` with a `managementToken`.
2. THE journey SHALL verify that `GET /disks` with that token returns the created disk (allowing for a brief delay because the list is eventually consistent), and that `GET /disks` with no token and with a wrong well-formed token each return `401`.
3. THE journey SHALL verify that a second `POST /disks` with the token returns `201` without a `managementToken`, and that `GET /disks` then returns both disks.
4. THE journey SHALL verify that `GET /disks/{diskId}` with a second, separate Management_Token returns `404`, and that the body is identical to that for a nonexistent `diskId`.
5. THE journey SHALL verify that `PUT /disks/{diskId}` changes the returned `name` without changing `publishedGeneration`, and that the Published_Fields are unchanged until Save (checked in unit tests, because Phase 2 responses do not expose them).
6. THE journey SHALL verify that `POST /disks/{diskId}/save` with `expectedGeneration: 0` returns `200` with `publishedGeneration = 1`, and that repeating it with `expectedGeneration: 0` returns `409` with code `STALE_WRITE`.
7. THE journey SHALL verify that `DELETE /disks/{diskId}` returns `200`, that a repeat of the same request returns `404`, and that after the last disk of a Management_Identity is deleted, `GET /disks` with the same token returns `200` with an empty `disks` array.
8. THE journey SHALL verify that an `OPTIONS` preflight request with `Access-Control-Request-Headers: authorization,content-type` against SAM_Local returns the CORS headers from Requirement 15.
9. THE journey SHALL be repeated through the Dev_Test_Page in a browser, with no CORS errors in the console.
10. THE journey SHALL verify that the SAM_Local console output and Lambda logs for the journey do not contain the Management_Token.

---

### Requirement 21: Documented Known Limitations

**User Story:** As a developer, I want the known gaps of Phase 2 written down, so that later phases and the Phase 4 UI handle them deliberately.

#### Acceptance Criteria

1. THE README or the design document SHALL record that if the create response that returns a Management_Token is lost (network failure, closed tab), the disk exists but is unmanageable by that creator, and that the Phase 4 UI is expected to mitigate this.
2. THE README or the design document SHALL record that Identity_Items persist after all disks of a Management_Identity are deleted, that the token stays valid, and that the storage cost is tiny and accepted.
3. THE README or the design document SHALL record that any holder of a Management_Token can control all disks in its Management_Identity, and that losing the token means losing access.
4. THE README or the design document SHALL record that the 50-disk limit per Management_Identity is approximate, does not limit how many Management_Identities a caller can create, and that rate limiting is outside Phase 2.
5. THE README or the design document SHALL record that `GET /disks` and the 50-disk count read `GSI1`, which is eventually consistent, so a just-created disk may be briefly absent from a list, and that DynamoDB Local does not reproduce this behavior.
6. THE README or the design document SHALL record that metadata edits (Requirement 8) apply only to the Draft until Save, that Save copies the Draft into the Published_Fields, and that Phase 5 recipient views are expected to read the Published_Fields and treat a disk with no `savedAt` as not yet shared.
7. THE README or the design document SHALL record that Phase 1 deployment tasks remain on hold and that Phase 2 has not been deployed to AWS.
8. THE README or the design document SHALL record that Phase 2 has no idempotency for first create: a repeated `POST /disks` without a token creates a separate Identity_Item, a new Management_Token, and a separate disk, the earlier identity and disk remain unreachable by the new token, a client that still holds the original token should send it, and idempotency keys and deduplication are out of scope for the MVP. This is the retry variant of the lost-response limitation in criterion 1 and SHALL cross-reference that criterion instead of repeating it.
