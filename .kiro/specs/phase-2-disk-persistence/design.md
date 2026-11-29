# Design Document: Phase 2 — Disk Persistence

## Overview

Phase 2 turns the Phase 1 skeleton into a working disk backend: a guest can create a disk, get a management token back, and use that token to list, read, rename/restyle, Save, and delete disks. Everything runs locally against DynamoDB Local and SAM Local — no AWS account needed, and deployment stays on hold from Phase 1.

Three things make this phase more than "add some Lambda routes":

1. **Path parameters don't exist yet.** API Gateway's `/{proxy+}` resource gives the Lambda the raw path as a string, not parsed parameters. `/disks/{diskId}` needs a small matcher that the router runs itself.
2. **Nobody has an account, but access still has to be exclusive.** A "management token" (a long random secret) stands in for a login. The backend never stores the raw token — only its hash — so a database leak can't be turned into working credentials.
3. **Save has to be safe against stale tabs.** Save is one conditional database write with a condition baked in: "only apply this if the generation I expect is still the generation you have." If a second tab saved first, the condition fails and the first tab gets a clear `409` instead of silently overwriting newer work.

This document explains the routing change, the token scheme, the exact DynamoDB calls (with plain-language explanations of each concept as it comes up, since AWS and DynamoDB are new ground here), validation, error codes, logging rules, CORS verification, the frontend client and dev test page, and the local test/validation plan.

### Why a repository interface

`Disks_Module` (the route handlers) will not call DynamoDB directly. Instead it calls a small set of functions — `createDisk`, `getDiskById`, `listDisksByTokenHash`, `updateDiskMetadata`, `saveDisk`, `deleteDisk` — defined by an interface and implemented in `lib/disksRepository.ts`. The handlers depend only on that interface.

This matters for testing: unit tests can hand the handler a fake in-memory implementation of the interface and assert on status codes and response bodies without Docker, DynamoDB Local, or network calls. It also matters for Phase 3+: if the storage pattern needs to change (e.g., batched file-item sweeps on delete), only `lib/disksRepository.ts` changes — the handler logic and its tests stay put.

---

## Architecture

```mermaid
graph TD
    Browser["Browser\n(Vite dev server, localhost:5173)"]
    SAMLocal["SAM Local API\n(localhost:3000)"]
    Lambda["Lambda — app.ts\nRouter + path matcher"]
    DisksModule["modules/disks.ts\nroute handlers"]
    AuthLib["lib/auth.ts\ntoken parsing + lookup"]
    TokensLib["lib/tokens.ts\ngenerate + hash"]
    ValidationLib["lib/validation.ts"]
    OptionsLib["lib/diskOptions.ts\ncurated colors/labelStyles"]
    Repo["lib/disksRepository.ts\nDynamoDB calls, isolated"]
    DDBLocal["DynamoDB Local\n(localhost:8000)"]

    Browser -->|"fetch, Authorization header"| SAMLocal
    SAMLocal --> Lambda
    Lambda --> DisksModule
    DisksModule --> AuthLib
    DisksModule --> ValidationLib
    DisksModule --> OptionsLib
    AuthLib --> TokensLib
    DisksModule --> Repo
    AuthLib --> Repo
    Repo -->|"DocumentClient"| DDBLocal
```

**Layering rule carried over from Phase 1:** only `lib/` modules import AWS SDK packages. `modules/disks.ts` imports from `lib/` only. This is what makes the handler unit-testable — see "Why a repository interface" above.

---

## Components and Interfaces

### `src/lib/router.ts` (new) — path-parameter matching

Phase 1's router did exact string matching on `method + path`. Phase 2 needs `/disks/{diskId}` and `/disks/{diskId}/save` to match and to hand `diskId` to the handler as a named parameter — and it has to do this itself, because the API Gateway proxy resource (`/{proxy+}`) never populates `event.pathParameters`.

```typescript
export interface Route {
  method: string;
  template: string; // e.g. "/disks/{diskId}/save"
  handler: (event: APIGatewayProxyEvent, params: Record<string, string>) => Promise<APIGatewayProxyResult>;
}

/** Splits a template into segments, matches a concrete path segment-by-segment,
 *  and returns the extracted {name} values, or null if the path doesn't match. */
export function matchRoute(template: string, path: string): Record<string, string> | null;

export function findRoute(routes: Route[], method: string, path: string):
  { route: Route; params: Record<string, string> } | null;
```

**How the matcher works:** split both the template and the incoming path on `/`, drop empty segments from leading/trailing slashes, and compare the two segment lists:

- Different segment counts → no match (this is Requirement 1.4 — extra segments must not match).
- A template segment starting with `{` and ending with `}` → always matches, and its value (which must be non-empty — an empty segment from `//` in the path does not count) is captured under the name between the braces.
- Any other template segment → must be byte-identical to the path segment.

`app.ts` keeps one flat `routes` array (same shape as Phase 1, with `template` replacing `path`) and calls `findRoute` once per request. `GET /health` becomes a route with no `{}` segments, so it keeps working unchanged (Requirement 1.6).

**Why not a routing library:** the whole route table is 7 entries with at most one dynamic segment each. A hand-rolled ~20-line matcher is easier to unit-test exhaustively than it would be to vet a new dependency for this.

### `src/app.ts` (extended)

```typescript
const routes: Route[] = [
  { method: "GET", template: "/health", handler: healthHandler },
  { method: "POST", template: "/disks", handler: createDiskHandler },
  { method: "GET", template: "/disks", handler: listDisksHandler },
  { method: "GET", template: "/disks/{diskId}", handler: getDiskHandler },
  { method: "PUT", template: "/disks/{diskId}", handler: updateDiskHandler },
  { method: "POST", template: "/disks/{diskId}/save", handler: saveDiskHandler },
  { method: "DELETE", template: "/disks/{diskId}", handler: deleteDiskHandler },
];

export const handler = async (event: APIGatewayProxyEvent): Promise<APIGatewayProxyResult> => {
  const match = findRoute(routes, event.httpMethod, event.path);
  if (!match) return notFound();

  try {
    return await match.route.handler(event, match.params);
  } catch (err) {
    console.error("Unhandled error in handler:", (err as Error)?.name ?? "UnknownError");
    return serverError();
  }
};
```

The catch block logs only the error's name, never the error object, the event, headers, or body (Requirement 1.7, Requirement 13.1).

### `src/modules/disks.ts` (new) — route handlers

One function per endpoint. Each handler:

1. Authenticates (except create, which authenticates conditionally — see Requirement 5.3).
2. Validates path params / body.
3. Calls the repository.
4. Maps the repository result to a `Response_Builder` call.

```typescript
export async function createDiskHandler(event, params): Promise<APIGatewayProxyResult>;
export async function listDisksHandler(event, params): Promise<APIGatewayProxyResult>;
export async function getDiskHandler(event, params): Promise<APIGatewayProxyResult>;
export async function updateDiskHandler(event, params): Promise<APIGatewayProxyResult>;
export async function saveDiskHandler(event, params): Promise<APIGatewayProxyResult>;
export async function deleteDiskHandler(event, params): Promise<APIGatewayProxyResult>;
```

Handlers accept the repository as an injectable dependency (module-level default, overridable in tests) rather than importing a singleton directly — the same pattern Phase 1 established for `getDocumentClient()`, one level up.

### `src/lib/auth.ts` (new) — Authorization header parsing + verification

**Plain-language concept — what "authenticating" means here:** there's no username/password and no session. The client just holds a long random string (the management token) and sends it on every request. The backend's only job is: (a) pull that string out of the `Authorization` header, (b) hash it, (c) check whether any disk's `GSI1PK` equals `MGMT#<hash>`. If yes, the caller is treated as whoever owns those disks.

```typescript
export interface AuthResult {
  ok: true;
  tokenHash: string;
} | {
  ok: false;
};

/** Reads the Authorization header case-insensitively, requires the "Bearer <token>" form,
 *  requires the token to pass isValidTokenFormat, hashes it, and confirms the hash owns
 *  at least one disk via the repository. Returns ok:false for every failure mode, with
 *  no distinction in the return type between "missing header" and "unknown token" —
 *  by construction, callers can't leak which check failed. */
export async function authenticate(
  event: APIGatewayProxyEvent,
  repo: DisksRepository
): Promise<AuthResult>;
```

**Case-insensitive header lookup:** `event.headers` keys can arrive as `Authorization`, `authorization`, or any other casing depending on the client and API Gateway's normalization. The implementation finds the key by comparing `key.toLowerCase() === "authorization"` rather than indexing `event.headers.Authorization` directly (Requirement 4.2).

Every handler except `createDiskHandler`'s no-token branch calls `authenticate` first and returns `unauthorized()` immediately on `ok: false` (Requirement 4.4–4.7).

### `src/lib/tokens.ts` (implemented)

```typescript
/** 32 cryptographically random bytes, base64url-encoded without padding → 43 characters. */
export function generateManagementToken(): string;

/** Lowercase hex SHA-256 digest of the token string. Deterministic: same input → same output. */
export function hashToken(token: string): string;

/** True iff the string is exactly 43 characters, all from the base64url alphabet
 *  (A–Z, a–z, 0–9, -, _), with no padding character. */
export function isValidTokenFormat(token: string): boolean;
```

**Plain-language concept — why hash instead of store the raw token:** SHA-256 is a one-way function — easy to compute forward, computationally infeasible to reverse. Storing only `hashToken(token)` means that even if someone read the entire DynamoDB table, they would have hashes, not usable tokens; they could not reconstruct a token from its hash and manage anyone's disks. `crypto.randomBytes(32)` (Node's built-in `crypto` module, no new dependency) is the random source — it draws from the OS's cryptographically secure generator, unlike `Math.random()`, which is predictable enough to be guessable.

```typescript
import { randomBytes, createHash } from "node:crypto";

export function generateManagementToken(): string {
  return randomBytes(32).toString("base64url"); // no padding, 43 chars for 32 bytes
}

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function isValidTokenFormat(token: string): boolean {
  return /^[A-Za-z0-9_-]{43}$/.test(token);
}
```

### `src/lib/diskOptions.ts` (new) — curated palette and label styles

```typescript
export const ALLOWED_COLORS = [
  "classic-gray", "sunset-orange", "midnight-purple", "mint-green",
  "cherry-red", "ocean-blue", "ghost-white", "pumpkin",
] as const;

export const ALLOWED_LABEL_STYLES = [
  "handwritten", "typewriter", "label-maker", "neon",
] as const;

export type DiskColor = (typeof ALLOWED_COLORS)[number];
export type LabelStyle = (typeof ALLOWED_LABEL_STYLES)[number];
```

This is the one place these lists are defined (Requirement 11.1). The exact names are placeholders for the Phase 4 visual design — only `lib/diskOptions.ts` needs to change when the real palette is picked; `lib/validation.ts` imports from here and never hard-codes a value list.

### `src/lib/validation.ts` (implemented)

```typescript
export type ValidationResult<T> =
  | { ok: true; value: T }
  | { ok: false; field: string; message: string };

export interface DiskMetadataInput {
  name: string;
  creatorLabel: string;
  colors: DiskColor[];
  labelStyle: LabelStyle;
}

export function parseRequestBody(rawBody: string | null): ValidationResult<Record<string, unknown>>;
export function validateDiskMetadata(body: unknown): ValidationResult<DiskMetadataInput>;
export function validateExpectedGeneration(body: unknown): ValidationResult<number>;
```

- `parseRequestBody` rejects absent/non-JSON/non-object/over-16KB bodies with `VALIDATION_ERROR` (Requirement 11.6) before any field-level check runs.
- `validateDiskMetadata` trims `name` and `creatorLabel`, checks length bounds (1–50 and 0–50), checks `colors` is an array of 1–4 strings each in `ALLOWED_COLORS`, and checks `labelStyle` is in `ALLOWED_LABEL_STYLES`. On failure it returns the first invalid field's name, never the submitted value (Requirement 11.7).
- `validateExpectedGeneration` checks the body has an integer `expectedGeneration` ≥ 0.

### `src/lib/disksRepository.ts` (new) — the only module that talks to DynamoDB for disks

```typescript
export interface DisksRepository {
  createDisk(input: CreateDiskInput): Promise<DiskRecord>;
  countDisksForTokenHash(tokenHash: string): Promise<number>;
  listDisksByTokenHash(tokenHash: string): Promise<DiskRecord[]>;
  getDiskById(diskId: string): Promise<DiskRecord | null>;
  updateDiskMetadata(diskId: string, tokenHash: string, metadata: DiskMetadataInput): Promise<DiskRecord | null>;
  saveDisk(diskId: string, tokenHash: string, expectedGeneration: number):
    Promise<{ outcome: "saved"; disk: DiskRecord } | { outcome: "stale" } | { outcome: "uploads-in-flight" } | { outcome: "not-found" }>;
  deleteDisk(diskId: string, tokenHash: string): Promise<boolean>;
}

export function getDisksRepository(): DisksRepository; // DynamoDB-backed singleton, same caching pattern as getDocumentClient()
```

`DiskRecord` is the full DynamoDB item shape (including `PK`, `SK`, `GSI1PK`). Mapping a `DiskRecord` down to the public, key-free `Public_Disk` shape happens in `modules/disks.ts`, not in the repository — so the repository stays a thin, swappable data-access layer and the "never leak keys" rule (Requirement 13.3) lives in exactly one place, right next to where responses are built.

---

## Data Models

The Disk item shape is unchanged from `tech-conventions.md` and the Phase 1 design — Phase 2 is the first phase to actually write and read it. Restating the relevant parts here for traceability to the DynamoDB operations below:

```typescript
interface DiskItem {
  PK: `DISK#${string}`;        // DISK#<diskId>
  SK: "METADATA";
  GSI1PK: `MGMT#${string}`;    // MGMT#<tokenHash> — present from creation
  // GSI2PK intentionally absent in Phase 2 (sharing is Phase 5)

  diskId: string;               // UUID v4, server-generated
  name: string;
  creatorLabel: string;
  colors: string[];
  labelStyle: string;
  publishedGeneration: number;  // starts at 0
  pendingUploadCount: number;   // starts at 0; Phase 3 increments/decrements it
  savedAt?: string;             // absent until first Save
  sharingEnabled: boolean;      // false; Phase 5 toggles it
  totalWorkingSize: number;     // 0; Phase 3 maintains it
  totalPublishedSize: number;   // 0; Phase 3 maintains it
  createdAt: string;            // ISO 8601, set once at creation
}
```

`Public_Disk` (the JSON shape returned to clients) is this same object minus `PK`, `SK`, `GSI1PK`, and `GSI2PK`:

```typescript
interface PublicDisk {
  diskId: string;
  name: string;
  creatorLabel: string;
  colors: string[];
  labelStyle: string;
  publishedGeneration: number;
  pendingUploadCount: number;
  savedAt?: string;
  sharingEnabled: boolean;
  totalWorkingSize: number;
  totalPublishedSize: number;
  createdAt: string;
}

interface CreateDiskResponse extends PublicDisk {
  managementToken?: string; // present only when a new Management_Identity was created
}
```

---

## DynamoDB Access Patterns

**Plain-language concepts used throughout this section:**

- **GetItem** — fetch one item by its exact `PK`+`SK`. Like a dictionary lookup by key.
- **Query on a GSI (Global Secondary Index)** — DynamoDB's main table can only be looked up by `PK`+`SK`. A GSI is a second, parallel index over the same items, keyed on different attributes (`GSI1PK` here), so "find all disks for this token hash" doesn't require scanning the whole table.
- **ConditionExpression** — an extra clause attached to a write ("only do this write if X is currently true"). DynamoDB checks the condition and the write atomically on its own servers; there's no window where two requests could both pass the check and then both write. If the condition is false, DynamoDB rejects the write with a `ConditionalCheckFailedException` and nothing changes. This is what makes Save race-safe without any application-level locking.
- **attribute_not_exists(PK)** — a condition meaning "no item currently has this key." Used on create so two concurrent creates can never silently overwrite each other (they'd need the same UUID, which is astronomically unlikely, but the condition is cheap insurance).

### Create Disk — `PutItem`

```
PutItem
  TableName: FloppygramTable
  Item: { PK: "DISK#<uuid>", SK: "METADATA", GSI1PK: "MGMT#<hash>", diskId, name, creatorLabel,
          colors, labelStyle, publishedGeneration: 0, pendingUploadCount: 0, sharingEnabled: false,
          totalWorkingSize: 0, totalPublishedSize: 0, createdAt }
  ConditionExpression: attribute_not_exists(PK)
```

If no `Authorization` header is present, a new token is generated first (`generateManagementToken`), hashed, and used as `GSI1PK`; the raw token is returned once in the response and never written anywhere (Requirement 5.1). If a valid token is presented, its existing hash is reused as `GSI1PK` (Requirement 5.2). The 50-disk cap is checked beforehand with `countDisksForTokenHash` (see List, below) — not as a DynamoDB condition, since DynamoDB can't express "count of a GSI query < 50" as a single-item condition; this is a check-then-write rather than a strict atomic guarantee, which is fine at hackathon scale (Requirement 21.4 already documents that rate limiting and determined abuse are out of scope).

### List Disks — `Query` on `GSI1`

```
Query
  TableName: FloppygramTable
  IndexName: GSI1
  KeyConditionExpression: GSI1PK = :hash
  ExpressionAttributeValues: { ":hash": "MGMT#<hash>" }
```

Returns every disk item whose `GSI1PK` matches — exactly the set of disks in the caller's Management_Identity (Requirement 6.1–6.2). No `FilterExpression`, no client-side search/sort (Requirement 6.3 — that's Phase 4's job). `countDisksForTokenHash` runs this same query and reads `Count`/length rather than items, to decide the 50-disk check without transferring full item bodies.

### Get Disk — `GetItem`

```
GetItem
  TableName: FloppygramTable
  Key: { PK: "DISK#<diskId>", SK: "METADATA" }
```

If the item doesn't exist, or exists but its `GSI1PK` doesn't equal the caller's `MGMT#<hash>`, the handler returns `404 NOT_FOUND` in both cases with an identical body (Requirement 7.2, Requirement 12.2). This is why the ownership check happens in `modules/disks.ts` after a successful `GetItem`, rather than being folded into the DynamoDB call: there is no "conditional GetItem" in DynamoDB, so the check is: fetch, then compare `GSI1PK` in code, then decide 200 vs. 404.

**Why 404 and not 403 for "this disk isn't yours":** a `403 Forbidden` would tell an attacker "this `diskId` exists, you're just not allowed to see it" — confirming the ID is real. Returning the same `404` for "doesn't exist" and "exists but isn't yours" means guessing IDs reveals nothing either way (Requirement 12.2–12.3).

### Update Disk Metadata — conditional `UpdateItem`

```
UpdateItem
  TableName: FloppygramTable
  Key: { PK: "DISK#<diskId>", SK: "METADATA" }
  UpdateExpression: SET #name = :name, creatorLabel = :label, colors = :colors, labelStyle = :style
  ConditionExpression: attribute_exists(PK) AND GSI1PK = :hash
  ExpressionAttributeNames: { "#name": "name" }   // "name" is not reserved, but kept consistent/defensive
  ExpressionAttributeValues: { ":name": ..., ":label": ..., ":colors": ..., ":style": ..., ":hash": "MGMT#<hash>" }
  ReturnValues: ALL_NEW
```

The condition does two jobs in one round trip: `attribute_exists(PK)` catches "no such disk," and `GSI1PK = :hash` catches "exists but belongs to someone else." Both failures surface as the same `ConditionalCheckFailedException`, which the handler maps to the same `404 NOT_FOUND` either way (Requirement 8.3–8.4, Requirement 12.1). Because the `UpdateExpression` only names four attributes, every other attribute (`publishedGeneration`, `savedAt`, counts, `createdAt`, all keys) is physically untouched by this write (Requirement 8.2).

### Save Disk — conditional `UpdateItem`

```
UpdateItem
  TableName: FloppygramTable
  Key: { PK: "DISK#<diskId>", SK: "METADATA" }
  UpdateExpression: SET publishedGeneration = publishedGeneration + :one, savedAt = :now
  ConditionExpression: attribute_exists(PK) AND GSI1PK = :hash
                        AND publishedGeneration = :expected AND pendingUploadCount = :zero
  ExpressionAttributeValues: { ":one": 1, ":now": "<iso8601>", ":hash": "MGMT#<hash>",
                                ":expected": <client's expectedGeneration>, ":zero": 0 }
  ReturnValues: ALL_NEW
```

One write, one round trip, and the condition encodes the entire business rule from `tech-conventions.md`: generation must match what the client last saw, and no uploads can be in flight. `UpdateItem` does not report which clause of a compound `ConditionExpression` failed — DynamoDB only says "the condition failed" — so to return the correct `409` code (`STALE_WRITE` vs. `UPLOADS_IN_FLIGHT`, Requirement 9.4–9.5) the handler does a plain `GetItem` immediately after a condition failure, compares the fetched `publishedGeneration` and `pendingUploadCount` against what was expected, and picks the error code from that. This costs one extra read only on the failure path; the common (success) path is still a single write.

```mermaid
sequenceDiagram
    participant C as Creator (tab A)
    participant L as Lambda (saveDiskHandler)
    participant D as DynamoDB

    C->>L: POST /disks/{id}/save { expectedGeneration: 3 }
    L->>D: UpdateItem (condition: generation=3 AND pendingUploadCount=0 AND GSI1PK=mine)
    alt condition true
        D-->>L: new item (generation=4, savedAt=now)
        L-->>C: 200 Public_Disk
    else condition false (another tab already saved to generation 4)
        D-->>L: ConditionalCheckFailedException
        L->>D: GetItem (read current state)
        D-->>L: generation=4, pendingUploadCount=0
        L-->>C: 409 STALE_WRITE
    end
```

### Delete Disk — conditional `DeleteItem`

```
DeleteItem
  TableName: FloppygramTable
  Key: { PK: "DISK#<diskId>", SK: "METADATA" }
  ConditionExpression: attribute_exists(PK) AND GSI1PK = :hash
```

Same ownership condition as update/save. A repeat delete of an already-deleted disk fails `attribute_exists(PK)` and returns `404` — identical to deleting a `diskId` that never existed (Requirement 10.3). Phase 2 deletes only this one item; Phase 3 is expected to add a `Query` for `PK = DISK#<diskId>` (to find file items) and S3 `DeleteObjects` calls around this same `DeleteItem`, in this same function (Requirement 10.5, see "Boundaries" below).

### Error-code → DynamoDB-outcome mapping

| Repository outcome | HTTP | `code` |
|---|---|---|
| Item not found / `attribute_exists` condition failed on its own | 404 | `NOT_FOUND` |
| `GSI1PK` condition failed (wrong owner) | 404 | `NOT_FOUND` |
| Save: `publishedGeneration` condition failed | 409 | `STALE_WRITE` |
| Save: `pendingUploadCount` condition failed | 409 | `UPLOADS_IN_FLIGHT` |
| 50-disk count reached | 409 | `DISK_LIMIT_REACHED` |
| Body/field validation failed | 400 | `VALIDATION_ERROR` |
| No/malformed/unknown token | 401 | `UNAUTHORIZED` |
| Any unexpected DynamoDB error | 500 | `INTERNAL_ERROR` |

---

## Response Builder Additions (`src/lib/response.ts`)

```typescript
export function unauthorized(message = "Unauthorized"): APIGatewayProxyResult; // 401 UNAUTHORIZED
export function created(body: unknown, options?: { noStore?: boolean }): APIGatewayProxyResult; // 201
```

`badRequest`, `conflict`, `notFound`, and `serverError` are reused as-is from Phase 1 (Requirement 2.2). `created` sets `Cache-Control: no-store` when `options.noStore` is true — used exactly once, on the create-disk response when it contains a fresh `managementToken` (Requirement 5.5), so neither a browser cache nor an intermediary ever stores a response containing a secret.

The full Phase 2 error-code vocabulary is exactly: `UNAUTHORIZED`, `NOT_FOUND`, `VALIDATION_ERROR`, `STALE_WRITE`, `UPLOADS_IN_FLIGHT`, `DISK_LIMIT_REACHED`, `INTERNAL_ERROR` (Requirement 2.5) — matching the table above.

---

## Create-Disk Sequence (new token)

```mermaid
sequenceDiagram
    participant C as Guest (no token)
    participant L as Lambda (createDiskHandler)
    participant T as lib/tokens.ts
    participant D as DynamoDB

    C->>L: POST /disks { name, creatorLabel, colors, labelStyle } (no Authorization header)
    L->>L: validateDiskMetadata(body)
    L->>T: generateManagementToken()
    T-->>L: rawToken (43 chars)
    L->>T: hashToken(rawToken)
    T-->>L: tokenHash
    L->>D: PutItem (GSI1PK = MGMT#tokenHash, condition attribute_not_exists(PK))
    D-->>L: success
    L-->>C: 201 { ...PublicDisk, managementToken: rawToken }, Cache-Control: no-store
```

The raw token leaves the server exactly once, in this response body, and is never logged (Requirement 13.1) or written to DynamoDB (Requirement 3.5) — only `tokenHash` is persisted.

---

## Logging Rules

- `app.ts`'s catch-all logs the error's `name` only (e.g., `"ConditionalCheckFailedException"`), never the error object, `event`, headers, or body (Requirement 1.7, 13.1).
- `disksRepository.ts` catches DynamoDB SDK errors, logs `{ errorName, context: "<operation name>" }` (e.g., `{ errorName: "ResourceNotFoundException", context: "saveDisk" }`), and rethrows a generic error for the handler to turn into `500 INTERNAL_ERROR` — the original AWS error message text never reaches the response body (Requirement 13.4).
- No module logs `Authorization` header values, raw tokens, or `GSI1PK`/`GSI2PK`/token-hash values, under any log level, success or failure (Requirement 13.1–13.2).
- The local end-to-end journey (see below) explicitly greps SAM Local's console output for the issued token after running the full flow, to catch a regression (Requirement 20.10).

---

## CORS and Preflight Verification Plan

Phase 1's `template.yaml` already sets `AllowHeaders: "'Content-Type,Authorization'"` and `AllowMethods: "'GET,POST,PUT,DELETE,OPTIONS'"` at the API Gateway level, and `response.ts` mirrors `Content-Type,Authorization` and `GET,POST,PUT,DELETE,OPTIONS` on every Lambda response. Phase 2 uses exactly `GET`, `POST`, `PUT`, `DELETE` — no `PATCH`, no other new verbs — so **no change to `template.yaml` or `response.ts` CORS configuration is expected**.

Verification steps (run against `sam local start-api`, not assumed from reading the config):

1. `curl -i -X OPTIONS http://127.0.0.1:3000/disks -H "Origin: http://localhost:5173" -H "Access-Control-Request-Method: POST" -H "Access-Control-Request-Headers: authorization,content-type"` and confirm the response includes `Access-Control-Allow-Origin: http://localhost:5173`, `Access-Control-Allow-Headers` containing `Authorization` and `Content-Type`, and `Access-Control-Allow-Methods` containing all four verbs (Requirement 15.1–15.2).
2. Repeat for `/disks/{diskId}` and `/disks/{diskId}/save` paths (SAM Local resolves `OPTIONS` per matched resource; the proxy catch-all should cover all of them, but this is confirmed rather than assumed, per Requirement 15.4).
3. Trigger at least one `401`, one `404`, and one `409` from the browser (dev test page) and confirm the response body is readable in the Network tab / fetch promise, not swallowed by a CORS error (Requirement 15.3, 15.5).

If any of these fail under SAM Local, the fix is scoped strictly to CORS headers or `OPTIONS` handling (Requirement 15.4) — no other Phase 2 behavior changes because of a CORS finding.

---

## Frontend API Client (`frontend/src/api/`)

### Generalizing the request helper

Phase 1's `get<T>(path)` is replaced by a general `request` helper that `get` now calls internally, so `getHealth()` keeps working unchanged (Requirement 16.5):

```typescript
// frontend/src/api/client.ts
export interface RequestOptions {
  method?: "GET" | "POST" | "PUT" | "DELETE";
  body?: unknown;              // JSON-serialized if present
  token?: string;              // sent as Authorization: Bearer <token>; never put in the URL
}

export async function request<T>(path: string, options?: RequestOptions): Promise<T>;
export function get<T>(path: string, token?: string): Promise<T>;
```

`request` builds headers as `{ "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) }`, serializes `body` with `JSON.stringify` when present, and throws the existing `ApiError(status, code, message)` on any non-2xx response — unchanged behavior from Phase 1, just reachable from more call shapes (Requirement 16.6).

### Typed disk functions (`frontend/src/api/disks.ts`, new)

```typescript
export interface PublicDisk {
  diskId: string; name: string; creatorLabel: string; colors: string[]; labelStyle: string;
  publishedGeneration: number; pendingUploadCount: number; savedAt?: string;
  sharingEnabled: boolean; totalWorkingSize: number; totalPublishedSize: number; createdAt: string;
}
export interface DiskMetadataInput { name: string; creatorLabel: string; colors: string[]; labelStyle: string; }
export interface CreateDiskResponse extends PublicDisk { managementToken?: string; }

export function createDisk(input: DiskMetadataInput, token?: string): Promise<CreateDiskResponse>;
export function listDisks(token: string): Promise<{ disks: PublicDisk[] }>;
export function getDisk(diskId: string, token: string): Promise<PublicDisk>;
export function updateDisk(diskId: string, input: DiskMetadataInput, token: string): Promise<PublicDisk>;
export function saveDisk(diskId: string, expectedGeneration: number, token: string): Promise<PublicDisk>;
export function deleteDisk(diskId: string, token: string): Promise<{ diskId: string }>;
```

Every function that needs a token takes it as a parameter and passes it straight through to `request`'s `token` option — never into a store, `localStorage`, or the URL (Requirement 16.3–16.4). Callers (the dev test page now; Phase 4's UI later) decide where the token is held in memory.

### Dev Test Page (`frontend/src/dev/DisksDevTestPage.tsx`, new)

A single plain page, rendered only when `import.meta.env.DEV` is true:

```tsx
// App.tsx
{import.meta.env.DEV && <DisksDevTestPage />}
```

It holds the management token in a `useState<string>` only (Requirement 17.4, 17.6) — no persistence anywhere, no `console.log` of the token. It renders:

- A labeled text input for the token (so a pasted stale/wrong token can be tried, Requirement 17.5), plus an "Create disk" form with labeled `name`/`creatorLabel`/color-checkboxes/`labelStyle`-select fields and a native `button`.
- Buttons for "List disks," "Get disk" (with a `diskId` input), "Save disk" (with an `expectedGeneration` input), and "Update disk" (reusing the metadata fields). Delete is optional per Requirement 17.1 and included for convenience.
- A `<pre>` block showing the most recent response (status + body, or `ApiError.status`/`code`/`message`) (Requirement 17.3).
- An `aria-live="polite"` region that receives a short text summary ("Created disk 1234… — 201", "Save failed: STALE_WRITE — 409") after every request, independent of the `<pre>` block (Requirement 17.9).
- A visible "Development tool — not part of the product" banner (Requirement 17.7).

No My Disks grid, no search/sort, no retro styling (Requirement 17.8) — this page exists only to prove the `Authorization` header and CORS round-trip in a real browser before Phase 4 builds the real UI.

---

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system — essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

These properties test the pure decision logic in `modules/disks.ts`, `lib/tokens.ts`, `lib/validation.ts`, and `lib/router.ts` against an in-memory fake `DisksRepository` — no DynamoDB Local or network calls are needed to run them.

### Property 1: Route matcher agrees with segment-by-segment comparison

For any route template and any request path, `matchRoute(template, path)` returns a non-null result if and only if the path has the same number of segments as the template and every non-`{}` template segment is identical to the corresponding path segment; when non-null, each `{name}` segment's captured value equals the corresponding non-empty path segment.

**Validates: Requirements 1.1, 1.2, 1.4**

### Property 2: Token format and uniqueness

For any sample of independently generated management tokens, every token satisfies `isValidTokenFormat`, no two tokens in the sample are equal, and `isValidTokenFormat` returns false for any string that is not exactly 43 base64url characters.

**Validates: Requirements 3.1, 3.4, 19.4**

### Property 3: Token hashing is deterministic, one-way-shaped, and non-revealing

For any string used as a token, hashing it twice produces the same lowercase 64-character hex digest; the digest is never equal to the input string; and the digest never contains the input string as a substring.

**Validates: Requirements 3.2, 3.3, 19.3**

### Property 4: Authorization header lookup is case-insensitive

For any header map containing a `Bearer <token>` value under any casing of the key `"authorization"` (e.g. `Authorization`, `AUTHORIZATION`, `aUtHoRiZaTiOn`), header parsing extracts the same token value.

**Validates: Requirements 4.2**

### Property 5: Every authentication failure produces an identical, generic 401

For any combination of a missing `Authorization` header, a header not shaped as `Bearer <token>`, a token that fails the format check, or a well-formed token whose hash owns no disk, calling an authenticated endpoint returns status 401 with the same `{ error, code: "UNAUTHORIZED" }` body in every case.

**Validates: Requirements 4.4, 4.5, 4.7**

### Property 6: Created disks have server-controlled defaults and ignore extra fields

For any valid metadata input, optionally combined with extra request-body fields (including attempts to set `diskId`, `publishedGeneration`, `pendingUploadCount`, or any key attribute), creating a disk always yields a disk with a server-generated UUID `diskId`, `publishedGeneration = 0`, `pendingUploadCount = 0`, `totalWorkingSize = 0`, `totalPublishedSize = 0`, `sharingEnabled = false`, a `createdAt` timestamp, no `savedAt`, and `name`/`creatorLabel`/`colors`/`labelStyle` equal to the validated (trimmed) input — never to any extra field supplied by the client.

**Validates: Requirements 5.6, 5.7**

### Property 7: Update replaces exactly four fields and nothing else

For any existing disk state and any valid metadata update, after the update the disk's `name`, `creatorLabel`, `colors`, and `labelStyle` equal the submitted (trimmed) values, and every other attribute (`publishedGeneration`, `savedAt`, `pendingUploadCount`, `totalWorkingSize`, `totalPublishedSize`, `sharingEnabled`, `createdAt`, and all key attributes) is unchanged from before the update.

**Validates: Requirements 8.1, 8.2**

### Property 8: Save succeeds exactly when generation and upload count agree, and is otherwise a no-op

For any disk state (current `publishedGeneration`, current `pendingUploadCount`) and any requested `expectedGeneration`: if `expectedGeneration` equals the current `publishedGeneration` and `pendingUploadCount` is 0, Save returns 200 with `publishedGeneration` increased by exactly 1 and a fresh `savedAt`; otherwise Save returns 409 with `STALE_WRITE` when the generation mismatches or `UPLOADS_IN_FLIGHT` when uploads are pending, and in both 409 cases the stored disk is byte-for-byte unchanged.

**Validates: Requirements 9.1, 9.2, 9.4, 9.5, 9.9, 19.5, 19.6**

### Property 9: Validation accepts exactly the inputs within the documented bounds

For any generated `name`/`creatorLabel` string and any generated `colors` array / `labelStyle` string, `validateDiskMetadata` accepts the input if and only if: `name` trims to 1–50 characters, `creatorLabel` trims to 0–50 characters, `colors` is an array of 1–4 strings each drawn from `ALLOWED_COLORS`, and `labelStyle` is a string drawn from `ALLOWED_LABEL_STYLES`; on acceptance, the stored `name`/`creatorLabel` equal the trimmed input.

**Validates: Requirements 11.2, 11.3, 11.4, 11.5, 19.9**

### Property 10: Cross-tenant requests never succeed and never reveal existence

For any two distinct management token hashes A and B, and any disk owned by B, a request authenticated as A to get, update, Save, or delete that disk returns 404 with `NOT_FOUND`, leaves the disk's stored state unchanged, and is indistinguishable in status and body from the same request against a `diskId` that does not exist at all.

**Validates: Requirements 7.2, 8.4, 9.6, 10.3, 12.1, 12.2, 12.4**

### Property 11: Public responses never contain internal keys, and the token field appears only once

For any sequence of create/list/get/update/save operations performed through the handlers, no response body — serialized to JSON — contains the keys `PK`, `SK`, `GSI1PK`, or `GSI2PK`; the key `managementToken` appears in a response body if and only if that response is a create response that established a brand-new management identity.

**Validates: Requirements 5.4, 13.2, 13.3, 19.8**

### Property 12: Create-then-get round trip preserves submitted metadata

For any valid disk metadata, creating a disk and then getting it by ID with the same management token returns a `PublicDisk` whose `name`, `creatorLabel`, `colors`, and `labelStyle` equal the originally submitted values after trimming.

**Validates: Requirements 19.7**

### Redundancy Review

Several prework candidates were folded into the properties above rather than kept separate:

- The "ownership check fails → 404" half of Requirements 7.2, 8.4, 9.6, and 10.3 is one property (Property 10) applied across all four endpoints, instead of four near-identical properties — the underlying check (`GSI1PK` comparison → `404`) is the same code path in every handler.
- "Save decrements/holds generation correctly" and "Save picks the right 409 code" were combined into one property (Property 8) with a single state machine (`expectedGeneration` vs. current generation and pending-upload count), since both outcomes come from evaluating the same condition.
- "No key leakage" and "token appears only on first-create" were combined into one property (Property 11) because both are instances of "the response serializer only emits an allowed field set," checked against the same generated response set.
- Requirement 19.3's determinism/non-reversibility claims and Requirement 3.2/3.3 were merged into Property 3 — they are the same hashing function examined from the requirements doc and the testing doc.

---

## Error Handling

| Scenario | Status | `code` | Notes |
|---|---|---|---|
| Unmatched route | 404 | `NOT_FOUND` | Unchanged from Phase 1 |
| Missing/malformed/unknown token | 401 | `UNAUTHORIZED` | Identical body for every failure mode (Property 5) |
| Disk missing or owned by another identity | 404 | `NOT_FOUND` | Never 403 (see "Get Disk" rationale above) |
| Request body missing/invalid JSON/not an object/>16KB | 400 | `VALIDATION_ERROR` | Checked before field-level validation |
| A specific field fails validation | 400 | `VALIDATION_ERROR` | Message names the field, never echoes the value |
| 50-disk cap reached on create | 409 | `DISK_LIMIT_REACHED` | Checked via `countDisksForTokenHash` before `PutItem` |
| Save: generation mismatch | 409 | `STALE_WRITE` | Disk unchanged |
| Save: uploads pending | 409 | `UPLOADS_IN_FLIGHT` | Disk unchanged |
| Unexpected DynamoDB/SDK error | 500 | `INTERNAL_ERROR` | Original error text never reaches the client or logs |
| Unhandled exception anywhere in a handler | 500 | `INTERNAL_ERROR` | Caught once in `app.ts`; only `error.name` is logged |

---

## Testing Strategy

**Unit tests** (no DynamoDB Local, Docker, or AWS credentials — run via `npm test` / `vitest --run` in `backend/`):

- `lib/router.ts`: template/path matching, including extra-segment rejection and empty-segment rejection, as concrete examples alongside Property 1.
- `lib/tokens.ts`: format/hash example cases alongside Properties 2–3.
- `lib/validation.ts`: boundary examples (exactly 50 chars, exactly 1 color, empty `creatorLabel`) alongside Property 9.
- `lib/auth.ts`: case-insensitive header example, the "same 401 for every failure" cases alongside Property 5.
- `modules/disks.ts`: each handler tested against a hand-written in-memory fake `DisksRepository` — one fake, shared across tests, that stores items in a `Map` and implements the same conditional semantics (ownership check, generation check) as the real DynamoDB calls, so handler tests exercise real decision logic without AWS.
- The Save "which 409 code" fallback read (GetItem after a failed conditional UpdateItem) gets one explicit unit test per branch, since Property 8 can cover the logic once mocked but the fallback-read code path is worth a named example.
- Frontend: `frontend/src/api/disks.ts` — at least one test confirming the `Authorization: Bearer` header is attached when a token is passed, and that a non-2xx mock response throws `ApiError` with the right `status`/`code` (Requirement 19.11).

**Property tests**: implemented with [`fast-check`](https://fast-check.dev/) (the de facto standard property-based testing library for TypeScript/JavaScript; MIT-licensed, zero runtime dependencies, integrates directly with Vitest). This is a new dev dependency in `backend/package.json` — justified because Requirement 19.3–19.9 explicitly ask for property-style coverage over generated inputs, and hand-rolled "loop over generated inputs" code (the fallback Requirement 19.10 allows) would end up re-implementing shrinking and reporting that `fast-check` already provides well. Each property test:

- Runs a minimum of 100 iterations (`fc.assert(fc.property(...), { numRuns: 100 })` or higher where the input space is large, e.g. token generation).
- Is tagged with a comment referencing its design property, e.g.:
  ```typescript
  // Feature: phase-2-disk-persistence, Property 8: Save succeeds exactly when generation
  // and upload count agree, and is otherwise a no-op
  ```
- Uses the same in-memory fake repository as the handler unit tests, so property tests exercise the real handler code with generated inputs and states rather than a separate re-implementation.

**Integration-style checks** (require DynamoDB Local + SAM Local; run manually per the local journey below, not part of `npm test`):

- CORS/preflight verification steps listed above.
- The scripted `curl` journey (Requirement 20) covering: create without token → 201 with token; list/get with no token and wrong token → 401; second create with token → 201 without token; list → both disks; get with a different token → 404 identical to nonexistent; update → name changes, generation doesn't; save at generation 0 → 200 generation 1; repeat save at generation 0 → 409 `STALE_WRITE`; delete → 200; repeat delete → 404; preflight → correct CORS headers; grep SAM Local console output for the issued token (expect no match).
- The same journey repeated by hand through the Dev Test Page in a browser, watching the console for CORS errors (Requirement 20.9).

---

## Local Validation Environment

No change to the Phase 1 local setup — Phase 2 reuses the same `env.json` variables (`DYNAMODB_ENDPOINT`, `TABLE_NAME`, `BUCKET_NAME`, `ALLOWED_ORIGIN`), the same `scripts/create-local-table.mjs`, and the same `sam local start-api` / DynamoDB Local / `npm run dev` commands documented in the Phase 1 design and `README.md`. No AWS credentials or AWS CLI are required (Requirement 18.1–18.3).

Because DynamoDB Local runs `-inMemory`, every restart wipes the table — any previously issued management tokens stop working immediately, since their only record (a disk's `GSI1PK`) is gone. The README will state this plainly next to the DynamoDB Local start command (Requirement 18.4–18.5).

---

## Boundaries (not designed here)

These are named so later phases know where to extend, not designed in this document:

- **Phase 3** — file items (photo/note/link), S3 uploads, upload confirmation sequence, capacity enforcement (`totalWorkingSize`/`totalPublishedSize` maintenance). Phase 2's `deleteDisk` is written as a single function specifically so Phase 3 can extend it with a file-item query and S3 `DeleteObjects` call in one place (see "Delete Disk" above).
- **Phase 4** — retro desktop UI, My Disks grid with search/sort, and the bookmarkable management link (expected to carry the token in a URL fragment, never sent to the server). The Dev Test Page is explicitly not this UI.
- **Phase 5** — sharing links, `GSI2PK`, recipient-facing read access, and revocation. Phase 2 never writes `GSI2PK`.

---

## Known Limitations (carried into README / Phase 2 documentation)

- Losing the create response (network failure, closed tab) before saving the `managementToken` leaves the disk orphaned but still occupying a slot in its Management_Identity — unmanageable until Phase 4 mitigates this (Requirement 21.1).
- Deleting every disk in a Management_Identity silently ends that identity; there is no separate owner record, so the token simply stops matching anything and later requests get `401` (Requirement 21.2).
- Anyone holding a management token fully controls every disk in its identity; there is no secondary factor or recovery mechanism (Requirement 21.3).
- The 50-disk cap applies per Management_Identity, not per caller — nothing stops a caller from creating unlimited identities. Rate limiting is explicitly out of scope for Phase 2 (Requirement 21.4).
- Metadata edits (Requirement 8) apply to the Disk_Item immediately, ahead of Save; whether recipients ever see unsaved metadata is a Phase 5 decision, since recipients don't exist as a concept until sharing ships (Requirement 21.5).
- Phase 2 is validated locally only; deployment stays on hold from Phase 1 (Requirement 21.6).
