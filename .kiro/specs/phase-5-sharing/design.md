# Design Document

## Overview

Phase 5 lets a creator hand a disk to someone. The creator opens a Share dialog on My Disks, turns the link on, copies it and can turn it off again. A recipient opens the link with no account and goes through the sleeve, the CRT reading screen and a desk that shows only the **last saved version** of the disk. The recipient can open a photo or letter in a modal and keep one item at a time. A link that is off, wrong or deleted shows "Link unavailable". The creator can preview what a recipient gets.

This document designs the change. It changes no code. It follows the shape of the Phase 2 to 4 designs: a table of assumed decisions, the architecture, the backend routes and modules, the frontend screens and components, data models, correctness properties, error handling, testing, delivery steps, the backend and template changes for approval, and the open blockers.

Everything here was checked against the code as it is today (`backend/src/**`, `frontend/src/**`, `backend/template.yaml`, `backend/env.json.example`, `backend/scripts/*`) and against the Magic Patterns frames Recipient desk (`p4HqPrwLmQfwhGaVP3tJYS`), Sleeve arrival (`stbNUztgFUmNP3dZSHt4Gb`), Reading the disk (`65ZwgpivWgKwaRoLY1thbn`), Link unavailable (`ampZPXYj4yaLRdPYuU37NT`) and Share dialog (`mKPu9TjDn2kgpohwgc4aLg`). The frames were read only. Nothing was written to Magic Patterns.

### Plain-language concepts used in this document

- **HMAC (keyed hash).** A one-way scramble that mixes in a secret key. Given the same key and the same input it always gives the same output. Without the key nobody can produce or predict the output. Here, the share token is the HMAC of `share:<diskId>:<counter>` under a server secret, so the Backend can rebuild a link whenever the creator asks for it without storing the link.
- **SHA-256 hash.** A one-way scramble with no key. The Backend stores only the SHA-256 of the share token, so the table never holds anything that opens a disk.
- **base64url.** A way to write bytes as text using only `A-Z a-z 0-9 - _`, safe in URLs. 32 bytes become 43 characters. The management token already uses this format.
- **Constant-time compare.** Comparing two strings in a way whose speed does not depend on where they first differ, so an attacker cannot learn a secret by timing many guesses. Node provides `crypto.timingSafeEqual`.
- **GSI (Global Secondary Index).** A second lookup key on the same DynamoDB table. `GSI2` lets the Backend find a disk from `SHARE#<hash>`. A GSI is updated a moment after the main table, so it can be briefly out of date. A **strongly consistent read** (`ConsistentRead: true`) reads the main table and is never out of date. GSIs cannot be read strongly consistently.
- **Sparse index.** An item appears in a GSI only if it has that index's key attribute. Disks that were never shared have no `GSI2PK`, so `GSI2` holds only shared-once disks.
- **Conditional UpdateItem.** One DynamoDB write with a rule ("only if this is true right now"). DynamoDB checks the rule and applies the write as one step, so two requests cannot both pass a check that only one should pass.
- **`if_not_exists(attr, value)`.** A DynamoDB update function: use the stored value if there is one, else `value`. It lets "create the first link" and "turn the existing link back on" be the same single write.
- **Signed URL (presigned URL).** A short-lived S3 address with a built-in permission. Whoever holds it can fetch that one object until it expires. The Backend cannot cancel it early.
- **`Content-Disposition: attachment; filename="..."`.** A response header that tells the browser to save the file under that name instead of showing it. S3 sets it on the download when the signed URL asks for it (`response-content-disposition`).
- **URL fragment.** The part of an address after `#`. Browsers never send it to any server, so it does not reach Vercel, API Gateway or S3 logs.
- **Referrer policy.** Controls the `Referer` header a browser sends when a page loads an image or follows a link. `no-referrer` sends nothing.
- **Branded type.** A TypeScript trick that gives two kinds of string different types, so the compiler rejects passing one where the other is expected. It costs nothing at run time.

## Decisions this design assumes

None of the Open Decisions in `requirements.md` has been answered. This design uses the recommended option for each. Every place that depends on one says "Assumes recommended option for Decision N (pending user approval)". Changing a decision changes the rows listed in the last column.

| # | Assumed option (pending user approval) | Impact if the alternative is chosen | Sections that change |
|---|---|---|---|
| 1 | Token created on first share (B). Derived with HMAC-SHA256 from a server secret, a `diskId` and a `shareCounter` (option 2). Only `shareCounter` and `GSI2PK = SHARE#<sha256(token)>` are stored. Confirmed regeneration (ii) is one conditional UpdateItem on `shareCounter = :expected`, with no denylist. | Option 1 (store the token): no secret or template change, but the steering rule "hashes only" must be amended and the table then holds every live link. Option 3 (show once): the Share dialog cannot show the link again and the frame's "same link again" copy goes. | Token module, sharing routes, template change, Share dialog |
| 2 | Token sent to the Backend only in `Authorization: Bearer`. Recipient URL is `/d#s=<token>` (fragment, key `s`, distinct from the management `#t=`). A `<meta name="referrer" content="no-referrer">` tag on every page. The fragment is **left in the address bar** (the page reads it with `readSharingFragment` and never removes it), so a reload keeps access. | Path `/d/<token>`: the token reaches Vercel request logs, the router needs a path parser and Phase 6 needs a rewrite rule. A body or path token on the API would change the recipient routes. | Router, `sharingToken.ts`, recipient API |
| 3 | "Keep this" for photos mints a fresh signed URL at click time with a 60-second lifetime and a sanitized file name, through a new optional `downloadName` (and `ttlSeconds`) on `createDownloadUrl`. Omitting them keeps today's `attachment` behavior, so the existing `objectStore` test is untouched. Previews stay 5 minutes. | Option A (5 minutes for everything): one constant fewer, a revoked link can expose a download URL for 5 minutes. | Download route, object store |
| 4 | Only "off" is distinct for recipients (option 3): `410 LINK_OFF`. Unknown, malformed, deleted, being deleted, index miss, stale hash and never saved all answer the same `404 NOT_FOUND`. The Share switch is disabled for a never-saved disk, and the Backend also refuses to turn sharing on for one (`409 NOT_SAVED_YET`). | Option 2 (all generic): the 410 branch and the "taken back" screen variant are dropped. Option 1: a third "not ready yet" answer and screen. | Recipient read path, Link unavailable, Share dialog |
| 5 | Creator-authenticated preview (B): `GET /disks/{diskId}/preview` reuses the same published-view builder with an ownership check instead of a share-token check. Works with sharing off. | A: no route, no banner. C: opens the real link, mixes creator and recipient state in one tab. | Preview route, Preview mode |
| 6 | Code-only backend changes plus exactly one `template.yaml` change: a `NoEcho` parameter `ShareTokenSecret` passed to the Lambda as `SHARE_TOKEN_SECRET`, also added to `env.json.example` and the local `env.json`. No other template change. | Option 1 of Decision 1 would remove the template change. | Backend and template changes section |
| 7 | Entropy and format check only (A). No throttling. | B adds a few lines of `MethodSettings` on the API stage. | None now |
| 8 | Delivery order from requirements (Open Decision 8). | Reordering moves steps, not designs. | Delivery steps |
| 9 | Testing per Requirement 17 (already settled). | — | Testing strategy |
| 10 | Quieter Kiro Edition treatment on recipient screens (A): disk art, label line, sparkles and lavender sleeve with stamp only. No chip, no spare sticker, no CRT edition line. Accessible names keep "Kiro Edition". | B or C restores the chip, sticker or CRT line from the frames. | Recipient screens |
| 11 | No Send step first (A). Share lives on My Disks. | B adds a step reusing `SharePanel`. | Delivery step 7 |
| 12 | Letters: "Keep this" saves a `.txt` file made in the browser. Links: a "Copy link" button. | Other options remove buttons. | Recipient desk, item modal |
| 13 | The recipient CRT follows the frames: disk name and creator as plain, uppercase, truncated text. | (b) moves names beside the CRT. | CRT reading view |

## Decision checklist for approval

None of these has been approved yet. "Blocks backend" means no backend or `template.yaml` work starts until the row is approved. "Can wait" means the decision is only needed before the screen it affects is built.

### A. Blocks backend implementation

| Decision | Recommended option | Why | If rejected |
|---|---|---|---|
| 1. Token creation, storage, regeneration | Create the token on first share. Derive it with HMAC-SHA256 from a server secret made with `crypto.randomBytes(32)`, the `diskId` and a counter. Store only the counter and the token's hash. Offer a confirmed "Make a new link". | Keeps the "store hashes only" rule and still lets the dialog show the same link again. | Store the token instead (option 1): no secret and no template change, but the steering rule must be amended and the table then holds every live link. |
| 2. Token transport (not the URL shape) | The token goes to the Backend only in the `Authorization: Bearer` header. | Needs no CORS or template change and keeps the token out of API paths and logs. | A body or path token changes the two recipient routes and the CORS list. |
| 3. Download link lifetime | Create the "Keep this" URL when the button is pressed, valid 60 seconds, with an optional `downloadName`. Previews stay 5 minutes. | A revoked link stops "Keep this" at once and the exposure window is short. | One 5-minute value for everything (no new constant), with a longer exposure after revocation. |
| 4. Recipient responses | Only "off" is distinct (`410 LINK_OFF`). Unknown, malformed, deleted, never-saved and index-miss all give the same `404`. The Share switch is disabled for a never-saved disk. | Reveals nothing about which disks exist, and keeps the friendly "taken back" screen. | All generic (drop the 410), or a third "not ready yet" answer. |
| 6. Backend and template changes | Code-only backend changes plus one `NoEcho` parameter `ShareTokenSecret` passed to the Lambda as `SHARE_TOKEN_SECRET`. | The secret is the only thing that cannot live in code. | Decision 1 option 1 removes the template change. |
| 8. Delivery order | The order in "Delivery Steps". | Backend first so the screens have something real to call. | Steps move; designs do not change. |
| Design approval: `needsNewLink` | A link whose secret changed is detected on each read and repaired with "Make a new link" (Remaining blockers, item 2). | Prevents the dialog from ever showing a link that does not open anything. | The dialog could show a dead link after a secret change. |
| Design approval: requirements wording edits | Edit the six listed places and add criteria 1.16 and 2.20 (Remaining blockers, "Requirements wording to update"). | Requirements currently describe random tokens, but the design derives them. | Requirements and design disagree. |
| Design approval: `sam local` check | In step 1, confirm `sam local` accepts the `NoEcho` parameter with an empty default. | Not verified yet. | Fall back to a plain parameter locally. |

### B. Can wait until its UI step

| Decision | Recommended option | Why | When it is needed |
|---|---|---|---|
| 2. URL shape | Fragment `/d#s=<token>`, left in the address bar. | The browser never sends a fragment to any server. | Before the recipient-flow step (step 5). It does not block the backend: the Backend only reads the token from the `Authorization` header, and the frontend builds the link from `window.location.origin` (see "Response shapes"). |
| 5. Creator preview | Creator-authenticated `GET /disks/{diskId}/preview`. The Desk "Preview" button skips the unsaved-changes dialog and is disabled while uploads are pending. | Creator sees exactly what a recipient sees, with no link. | Before step 6. The route is code-only and reuses the same read path. |
| 7. Abuse limits | Token entropy and format check only. Throttling is deferred to Phase 6. | No new configuration at hackathon scale. | Phase 6. |
| 9. Testing approach | As in Requirement 17. | Already settled. | Settled. |
| 10 and 13. Edition and CRT text | Quiet edition treatment (disk and sleeve only). Recipient CRT shows the disk and creator names as plain, uppercase, truncated text, as in the frames. | Consistent with Phase 4, and the frames are the approved design. | Before step 5. |
| 11. Send step | No Send step first. | Share on My Disks is enough. | Optional step 7. |
| 12. Keep for letters and links | Letters save as a `.txt` file made in the browser. Links get a "Copy link" button. | The button label matches what happens. | Before the item-modal part of step 5. |
| No-referrer and CORS check | Confirm in the browser smoke check that `no-referrer` does not break `POST` and `PUT` calls. | Phase 2 to 4 never ran with it. | Step 5 and step 8. |

## Architecture

```mermaid
graph TD
  subgraph Browser
    MD[My Disks] --> SD[ShareDialog]
    CD[Creator Desk] -->|Preview| RF
    R[/d#s=token/] --> RF[RecipientFlow]
    RF --> SV[SleeveView] --> CV[CrtReadingView] --> RD[RecipientDesk]
    RF --> LU[LinkUnavailable]
    RD --> IM[ItemModal + Keep]
    SD -.-> CAPI[api/sharing.ts - management token]
    RF -.-> RAPI[api/shared.ts - sharing token]
    RF -.-> RS[(recipientStore - memory only)]
  end
  CAPI --> APIGW[API Gateway /{proxy+}]
  RAPI --> APIGW
  APIGW --> L[Lambda app.ts router]
  L --> SM[modules/sharing.ts - creator]
  L --> SH[modules/shared.ts - recipient]
  SM & SH --> PV[lib/publishedView.ts]
  SM --> ST[lib/shareTokens.ts]
  SH --> ST
  SM & SH --> DR[DisksRepository]
  PV --> FS[FileStore]
  SH --> OS[ObjectStore]
  DR & FS --> DDB[(DynamoDB table + GSI2)]
  OS --> S3[(S3 private bucket)]
```

Two separate token paths never meet. The creator path uses the Management_Token from the existing token slice and calls `/disks/...`. The recipient path uses a Sharing_Token held only in `recipientStore` (memory) and calls `/shared/...`. Different TypeScript types make it a compile error to pass one where the other belongs.

### Recipient request, step by step

```mermaid
sequenceDiagram
  participant B as Browser
  participant H as shared.ts
  participant D as DynamoDB
  B->>H: GET /shared/disk (Authorization: Bearer token)
  H->>H: 43 base64url chars? else 404 (no DB call)
  H->>D: Query GSI2 SHARE#hash (eventually consistent)
  D-->>H: diskId (or none -> 404)
  H->>D: GetItem DISK#id, ConsistentRead
  H->>H: (a) stored GSI2PK == SHARE#hash (constant time)? else 404
  H->>H: (b) not deleting? else 404
  H->>H: (c) savedAt present? else 404
  H->>H: (d) sharingEnabled? else 410 LINK_OFF
  H->>D: Query DISK#id FILE# pages, ConsistentRead, filter with generation N
  H->>D: GetItem DISK#id, ConsistentRead (final check)
  H->>H: same order (a) to (d): GSI2PK mismatch or deleting? 404. sharing now off? 410
  H-->>B: 200 published view (Cache-Control: no-store)
```

The recipient classification order is fixed (Requirement 4.2): (a) a missing or non-matching stored `GSI2PK` gives 404, (b) a Deleting_Marker gives 404, (c) a never-saved disk gives 404, (d) `sharingEnabled` false gives 410 `LINK_OFF`, (e) otherwise access is granted. A 410 is therefore reachable only by a holder of the disk's current token, and only for a saved disk that is not being deleted.

## Components and Interfaces

The backend is described first, then the frontend.

### Backend

#### Routes

All six routes go into the existing `routes` array in `backend/src/app.ts`, which `deletingMatrix.test.ts` reads. `/{proxy+}` with `ANY` already forwards every path to the Lambda, so API Gateway needs no change. Every new response carries `Cache-Control: no-store` (a helper `noStore()` moves from `modules/files.ts` into `lib/response.ts` so both modules share it).

| Method and path | Who | Handler file | Success | Errors |
|---|---|---|---|---|
| `GET /disks/{diskId}/sharing` | Creator (Management_Token) | `modules/sharing.ts` | 200 `SharingState` | 401 `UNAUTHORIZED`, 404 `NOT_FOUND`, 500 `INTERNAL_ERROR` (secret missing) |
| `PUT /disks/{diskId}/sharing` body `{ "enabled": boolean }` | Creator | `modules/sharing.ts` | 200 `SharingState` | 400 `VALIDATION_ERROR`, 401, 404, 409 `NOT_SAVED_YET` (enable on a never-saved disk), 500 |
| `POST /disks/{diskId}/sharing/regenerate` (no body) | Creator | `modules/sharing.ts` | 200 `SharingState` | 401, 404, 409 `NO_LINK_YET`, 409 `STALE_WRITE` (lost a race with another regenerate), 500 |
| `GET /disks/{diskId}/preview` | Creator | `modules/sharing.ts` | 200 `PublishedView` | 401, 404, 409 `NOT_SAVED_YET` |
| `GET /shared/disk` | Recipient (Sharing_Token in `Authorization: Bearer`) | `modules/shared.ts` | 200 `PublishedView` | 404 `NOT_FOUND` (generic), 410 `LINK_OFF`, 500 |
| `POST /shared/files/{fileId}/download` (no body) | Recipient | `modules/shared.ts` | 200 `{ url, expiresAt }` | 404, 410, 500 |

Assumes recommended option for Decisions 1, 2, 4 and 5 (pending user approval).

Rules every route follows:

- Creator routes authenticate exactly like today (`authenticateRequest`, generic 401) and check ownership with `GSI1PK === MGMT#<hash>` and `deleting !== true`, so a disk being deleted gets the same 404 as every other disk route (Requirement 1.9).
- Recipient routes never return 401. A missing, non-Bearer or malformed header gets the generic 404 before any DynamoDB call (Requirements 4.8, 14.2). This also keeps the frontend's 401 handling (which forgets the creator's token) away from recipients.
- Error bodies use the existing `{ error, code }` shape with fixed messages. No request value is echoed (Requirement 14.5).
- Recipient routes never write to DynamoDB or S3 (Requirement 14.6). Signing a URL is a local computation, not an S3 request.

#### Response shapes

```ts
// modules/sharing.ts
interface SharingState {
  sharingEnabled: boolean;
  /** A Sharing_Token exists for this disk (shared at least once). */
  hasLink: boolean;
  /** Present only while sharingEnabled is true AND needsNewLink is false (Requirement 1.7, 2.4). 43 base64url characters. */
  sharingToken?: string;
  /** Bounded GSI2 probe result (Requirement 1.15). false when sharing is off, or when needsNewLink is true (the probe is skipped). */
  linkReady: boolean;
  /**
   * COMPUTED on every read, never stored. true when the link can no longer be shown
   * because the server secret changed since the link was made (see "Secret rotation and needsNewLink").
   * Always false for a disk with no link yet (hasLink false).
   */
  needsNewLink: boolean;
  /** savedAt is present, so the disk can be shared (Decision 4). */
  saved: boolean;
}

// lib/publishedView.ts
interface PublishedDisk {
  name: string; creatorLabel: string; colors: string[]; labelStyle: string; savedAt: string;
}
interface PublishedFile {
  fileId: string;
  type: "photo" | "note" | "link";
  fileName?: string; sizeBytes?: number; mimeType?: string; // photo
  previewUrl?: string; previewUrlExpiresAt?: string;         // photo, 5 minutes
  text?: string;                                             // note
  url?: string; label?: string;                              // link
}
interface PublishedView { disk: PublishedDisk; files: PublishedFile[] }
```

The frontend builds the Share_Link itself as `${window.location.origin}/d#s=<sharingToken>`, so the Backend does not need to know the frontend's address. `shareCounter`, `GSI2PK`, hashes, `diskId` (on recipient routes), `addedInGeneration`, `removedInGeneration`, `s3Key`, lease fields, `pendingUploadCount` and working counters are never in any of these shapes (Requirements 4.7, 4.9).

#### Token module: `backend/src/lib/shareTokens.ts` (new)

```ts
export const SHARE_SECRET_ENV = "SHARE_TOKEN_SECRET";
/** Reads SHARE_TOKEN_SECRET as hex. Throws ShareSecretUnavailable if missing, not hex, or under 32 bytes. Never logs the value. */
export function getShareSecret(): Buffer;
/** base64url(HMAC-SHA256(secret, `share:${diskId}:${counter}`)), always 43 characters. */
export function deriveSharingToken(secret: Buffer, diskId: string, counter: number): string;
/** `SHARE#${hashToken(token)}`, reusing the existing SHA-256 hex helper in lib/tokens.ts. */
export function shareKeyFor(token: string): string;
/**
 * Computes needsNewLink for one read. Derives T from the CURRENT secret, the diskId and the stored shareCounter,
 * hashes it, and compares with the stored GSI2PK in constant time.
 * Equal -> { needsNewLink: false, token: T }. Different -> { needsNewLink: true } with no token.
 * Nothing is written. A disk with no shareCounter returns { needsNewLink: false } and no token (no link yet).
 */
export function checkDisplayableLink(secret: Buffer, disk: { diskId: string; shareCounter?: number; GSI2PK?: string }):
  { needsNewLink: false; token?: string } | { needsNewLink: true };
/** timingSafeEqual on equal-length buffers; false for different lengths or a missing value. */
export function shareKeysEqual(stored: string | undefined, presented: string): boolean;
```

- The format check reuses `isValidTokenFormat` from `lib/tokens.ts` (exactly 43 base64url characters). HMAC-SHA256 output is 32 bytes, so every derived token passes it.
- `SHARE#` and `MGMT#` prefixes keep the two token kinds apart (Requirement 14.3). The derivation input includes the literal `share:` and never the management token, so neither token reveals the other (Requirement 1.8).
- **Fail closed.** If the secret is missing or short, creator sharing routes answer 500 `INTERNAL_ERROR` and log only `{"errorName":"ShareSecretUnavailable","context":"shareTokens"}`. The secret is read on each call (cheap), not cached at module load, so tests can change it.
- **Recipient routes do not need the secret.** They hash the presented token and compare it with the stored `GSI2PK`. Only creator routes derive tokens. The secret is needed to **show** a link again, not to **check** one.

#### Secret rotation and `needsNewLink`

Plain-language version: the Backend does not store the link, so to show it again it rebuilds it from the secret. If someone changes the secret (for example by editing `backend/env.json` during local work), the rebuilt link is different from the one that was made, and showing it would hand the creator a link that opens nothing. The Backend notices this and says so instead.

How it works (assumes recommended option for Decision 1, pending user approval):

1. `needsNewLink` is **computed on every read and never stored**. On `GET /disks/{diskId}/sharing`, and in the response of the `PUT` and `regenerate` routes, the Backend calls `checkDisplayableLink`: it derives `T = base64url(HMAC-SHA256(current secret, "share:<diskId>:<shareCounter>"))`, hashes it, and compares the result with the stored `GSI2PK`.
2. **Equal:** `needsNewLink: false`. The link is returned (only while sharing is on, as before).
3. **Different:** `needsNewLink: true`. The Backend returns **no link** (never a wrong link) and skips the `linkReady` probe, so `linkReady: false`.
4. **Who still works:** recipients who already hold the old link. The stored `GSI2PK` still equals the hash of the token they hold, so their request passes the check in Requirement 4.2. Rotation only breaks re-displaying a link.
5. **Turning sharing on or off** works the same as before and adds no new error code. Turning sharing **on** while `needsNewLink` is true is allowed and idempotent: it sets `sharingEnabled`, returns `needsNewLink: true` and no link, and the dialog then prompts for "Make a new link".
6. **Repair is "Make a new link".** It is the same conditional UpdateItem as regeneration (see "Repository additions"), with the new `GSI2PK` computed from the **current** secret. The stored hash and the derivation then match again, so the next read returns `needsNewLink: false` and the new link. The old token (made under the old secret) no longer matches the stored hash and is refused, even if `GSI2` still returns the disk (Requirement 4.2).

Short example:

1. The secret is A. The creator turns sharing on. The Backend derives link L1 and stores `shareCounter = 1` and the hash of L1.
2. Someone changes the secret to B.
3. The creator opens the Share dialog. The Backend derives a token with B, its hash does not equal the stored hash, so it answers `needsNewLink: true` with no link. A recipient who already has L1 can still open the disk.
4. The creator chooses "Make a new link". The Backend sets `shareCounter = 2` and stores the hash of L2, derived with secret B.
5. The next read answers `needsNewLink: false` with L2. L2 opens the disk. L1 is refused.
- Wording note for the user: Requirements 1.3 and 14.1 say the token comes from `crypto.randomBytes`. Under this design the 256 bits are HMAC output keyed by a secret that itself comes from `crypto.randomBytes(32)`. See "Remaining blockers".

#### Repository additions: `backend/src/lib/disksRepository.ts`

`DiskRecord` gains `shareCounter?: number` (and `GSI2PK?: string` already exists). New methods, each one DynamoDB call unless noted:

```ts
type SharingWriteResult =
  | { outcome: "ok"; disk: DiskRecord }
  | { outcome: "not-found" }   // missing, not owned or deleting
  | { outcome: "not-saved" }   // enable on a never-saved disk
  | { outcome: "no-link" }     // regenerate before any link exists
  | { outcome: "stale" };      // regenerate lost the counter race

interface DisksRepository {
  // ...existing methods unchanged
  /** enabled=true: SET sharingEnabled, and shareCounter/GSI2PK only if absent. enabled=false: SET sharingEnabled=false. */
  setSharingEnabled(diskId: string, tokenHash: string, enabled: boolean, firstShareKey: string): Promise<SharingWriteResult>;
  /** SET shareCounter = shareCounter + 1, GSI2PK = :newKey IF shareCounter = :expected. */
  regenerateShareLink(diskId: string, tokenHash: string, expectedCounter: number, newKey: string): Promise<SharingWriteResult>;
  /** Query GSI2 on GSI2PK = shareKey. Eventually consistent. Returns diskIds only; callers always re-read the Disk_Item. */
  findDiskIdsByShareKey(shareKey: string): Promise<string[]>;
}
```

**Turn on** (one conditional UpdateItem, Requirements 1.3, 1.4, 1.6):

```
UpdateExpression: SET sharingEnabled = :true,
                      shareCounter = if_not_exists(shareCounter, :one),
                      GSI2PK = if_not_exists(GSI2PK, :firstKey)
ConditionExpression: attribute_exists(PK) AND GSI1PK = :mgmt AND <NOT_DELETING> AND attribute_exists(savedAt)
ReturnValues: ALL_NEW
```

`:firstKey` is `shareKeyFor(deriveSharingToken(secret, diskId, 1))`. Because derivation is deterministic, two first-share requests racing each other compute the same key. Whichever lands second finds the attributes already set and keeps them. No retry and no second code path. The handler derives the token to return from the stored `shareCounter` in `ALL_NEW`, so the response always matches what is stored. Invariant: `shareCounter` and `GSI2PK` are always written together, so one never exists without the other.

**Turn off** (Requirements 1.5, 1.6): `SET sharingEnabled = :false` with `attribute_exists(PK) AND GSI1PK = :mgmt AND <NOT_DELETING>`. `shareCounter` and `GSI2PK` are kept, so turning it on again restores the same link.

**Regenerate** (Requirement 1.13, Decision 1 subsection): the handler reads the disk strongly, takes `expected = disk.shareCounter` (missing → 409 `NO_LINK_YET`), derives the token for `expected + 1`, then:

```
UpdateExpression: SET shareCounter = shareCounter + :one, GSI2PK = :newKey
ConditionExpression: attribute_exists(PK) AND GSI1PK = :mgmt AND <NOT_DELETING> AND shareCounter = :expected
```

`sharingEnabled` is not touched, so regeneration works with sharing on or off, and a disk that is off stays off. Because `:newKey` is derived with the **current** secret, this write also repairs a link that `needsNewLink` flagged. If two regenerations race, one fails its condition and gets 409 `STALE_WRITE`; the dialog re-reads the state. `shareCounter` is never returned to the creator, because the Backend supplies the expected value itself.

**Classifying a failed condition.** Like `saveDisk`, a failed condition triggers one strongly consistent read: missing, not owned or deleting → `not-found`; no `savedAt` → `not-saved`; counter moved → `stale`. All three writes change only `sharingEnabled`, `shareCounter` and `GSI2PK` (Requirement 1.11).

#### File store additions: `backend/src/lib/fileStore.ts`

```ts
interface FileStore {
  // ...existing methods unchanged
  /** Every File_Item of the disk, consistent reads, all pages, filtered with isInPublishedView(file, generation). No ownership check: callers check access first. */
  listPublishedFiles(diskId: string, generation: number): Promise<FileRecord[]>;
  /** One consistent GetItem; returns the record only if isInPublishedView(file, generation). */
  getPublishedFile(diskId: string, fileId: string, generation: number): Promise<FileRecord | null>;
}
```

Both use one pure function in a new `backend/src/lib/publishedView.ts`, so the real store, the fake store and the download route cannot disagree:

```ts
/** Generation_Filter (tech-conventions.md) plus "photos must be committed". */
export function isInPublishedView(f: FileRecord, n: number): boolean {
  if (f.addedInGeneration > n) return false;
  if (f.removedInGeneration !== undefined && f.removedInGeneration <= n) return false;
  return f.type !== "photo" || f.uploadStatus === "committed";
}
/** Same rule as frontend orderDeskItems (Phase 4 Open Decision 6): photo, note, link; then addedInGeneration; then fileId. */
export function orderPublishedFiles(files: FileRecord[]): FileRecord[];
```

A note on "committed" photos: a photo uploaded after the last Save has `addedInGeneration = N + 1`, so it is already excluded by generation. The `committed` check is the belt to that brace, for Requirement 4.5.

#### Object store change: `backend/src/lib/objectStore.ts`

```ts
createDownloadUrl(input: {
  diskId: string; fileId: string; mimeType: string; fileName: string;
  /** NEW, optional. When set: ResponseContentDisposition = `attachment; filename="<downloadName>"`. Caller must pass a sanitized value. */
  downloadName?: string;
  /** NEW, optional. Defaults to DOWNLOAD_URL_TTL_SECONDS (300). */
  ttlSeconds?: number;
}): Promise<{ url: string; expiresAt: string }>;
```

Omitting both gives exactly today's URL (`response-content-disposition=attachment`), so `objectStore.test.ts` line 98 stays as it is (Requirement 10.3). `ResponseContentType` stays the stored MIME type, so a download is never rendered as HTML or script (Requirement 10.4). A new constant `KEEP_URL_TTL_SECONDS = 60` goes in `fileConstants.ts`. Assumes recommended option for Decision 3 (pending user approval).

#### File name sanitizer: `backend/src/lib/downloadName.ts` (new)

`sanitizeDownloadName(fileName: string, mimeType: string): string`:

1. Normalize with NFKD and drop combining marks, so "é" becomes "e".
2. Replace every character outside `A-Z a-z 0-9 space . _ - ( )` with `_`. This removes control characters, quotes, backslashes, `/`, `;` and all non-ASCII, which are the characters that could break or extend a header (header injection).
3. Collapse runs of `_` and spaces, trim leading and trailing dots, spaces and underscores, and cut the base name to 100 characters.
4. Make the extension match the MIME type (`.jpg` for `image/jpeg`, `.png`, `.webp`). If the name ends in another extension, append the right one.
5. If nothing is left, use `photo.<ext>`.

The result always matches `^[A-Za-z0-9 ._()-]{1,104}$` and ends in an allowed extension, so `attachment; filename="<result>"` is always a well-formed header.

#### Published view builder: `lib/publishedView.ts`

One function serves both the recipient route and the creator preview, so the two cannot show different things (Requirement 12.11):

```ts
type Access = (disk: DiskRecord) => "ok" | "off" | "deny" | "not-saved";
async function readPublishedSnapshot(diskId: string, access: Access):
  Promise<{ outcome: "ok"; view: PublishedView } | { outcome: "off" } | { outcome: "deny" } | { outcome: "not-saved" }>;
```

Steps, exactly per Requirements 4.2 and 4.6:

1. `getDiskById(diskId)` (strong). `access(disk)`: `deny` → 404, `not-saved` → 404 for a recipient (preview answers 409 `NOT_SAVED_YET`), `off` → 410 (recipient only). `off` is returned only after the other checks pass (see the recipient access function below).
2. `access` returned `ok`, so the disk is saved and `savedAt` is present.
3. `N = disk.publishedGeneration`. Copy `name`, `creatorLabel`, `colors`, `labelStyle`, `savedAt` from this one read. `draft` is never read (Requirement 4.3).
4. `listPublishedFiles(diskId, N)`: every page, consistent reads, each page filtered with the same `N`. No re-read of the generation and no retry.
5. Final `getDiskById(diskId)` (strong). `access(final)` uses the same order as step 1. A `deny` (stored `GSI2PK` no longer matches, or a Deleting_Marker) → generic 404, and `off` (sharing now off) → 410 `LINK_OFF`, as Requirement 4.6(v) requires. Only `ok` returns the snapshot (owned and not deleting for preview). A Save during step 4 does not fail this check, and the response is the generation-N snapshot (Requirement 4.6(vi)).
6. Order with `orderPublishedFiles`, project each record through an explicit allow-list (`toPublishedFile`; never `...record`), and sign a 5-minute preview URL per photo without `downloadName`.

Recipient access function, in this order (Requirement 4.2): (a) disk missing, or `shareKeysEqual(disk.GSI2PK, presentedKey)` false → `deny`; (b) `deleting === true` → `deny`; (c) no `savedAt` → `not-saved`; (d) `sharingEnabled` false → `off`; (e) otherwise `ok`. `off` is returned only after the hash match, not-deleting and saved checks have passed, so a mismatched hash, a deleting disk or a never-saved disk with sharing off answers 404, not 410. Checking the hash before `sharingEnabled` matters: after "Make a new link", a holder of the **old** token gets the generic 404, not "taken back", even if the index still points at the disk (Requirements 3.2, 4.2).

Preview access function: not (`exists && GSI1PK === MGMT#<hash> && deleting !== true`) → `deny`; no `savedAt` → `not-saved`; otherwise `ok`. It never returns `off` and is independent of sharing (Requirement 12.7).

#### Recipient module: `backend/src/modules/shared.ts` (new)

`GET /shared/disk`:

1. Find the Bearer token. Not 43 base64url characters → generic 404, no database call.
2. `presentedKey = shareKeyFor(token)`.
3. `findDiskIdsByShareKey(presentedKey)`. None → 404. More than one cannot happen (keys are hashes of HMAC outputs over distinct `diskId`s); if it did, each is tried in order and the first that passes access wins.
4. `readPublishedSnapshot(diskId, recipientAccess)`. Map `deny` and `not-saved` → 404, `off` → 410 `LINK_OFF`.

The 404 body is the existing `notFound()` output, byte-identical for every refusal (Requirement 4.8). The 410 body is `{ "error": "This link is off", "code": "LINK_OFF" }`. Assumes recommended option for Decision 4 (pending user approval).

`POST /shared/files/{fileId}/download`:

1. Steps 1 to 3 as above. `fileId` not a UUID → 404.
2. Strong `getDiskById`, then the recipient access function in the order of Requirement 4.2 (a) to (e) (hash match, not deleting, saved, then sharing on). `deny` and `not-saved` → 404, `off` → 410 `LINK_OFF`.
3. Only after access is `ok`: `getPublishedFile(diskId, fileId, N)`. Missing, not in the published view (fails the Generation_Filter), or not a photo → 404.
4. `createDownloadUrl({ ..., downloadName: sanitizeDownloadName(file.fileName, file.mimeType), ttlSeconds: 60 })`. One URL per request (Requirement 10.12).
5. 200 `{ url, expiresAt }` with `no-store`.

Because the URL is minted when the button is pressed, turning the link off stops every later "Keep this" at step 2 (Requirements 3.3, 10.2). A request that read the disk before the switch completes on the state it read (Requirement 3.4).

#### Creator sharing module: `backend/src/modules/sharing.ts` (new)

- `GET /disks/{diskId}/sharing`: authenticate, strong read, ownership. Build `SharingState`: call `checkDisplayableLink` to compute `needsNewLink`. If `sharingEnabled` and `needsNewLink` is false, return the token and run the `linkReady` probe. If `needsNewLink` is true, return no token and skip the probe (`linkReady: false`).
- `PUT /disks/{diskId}/sharing`: validate `{ enabled: boolean }` with `parseRequestBody` (anything else → 400 `VALIDATION_ERROR`), call `setSharingEnabled`, then build the state from `ALL_NEW` the same way as the `GET` (including `needsNewLink`). Turning on runs the probe only when `needsNewLink` is false. Turning on while `needsNewLink` is true succeeds (idempotent) and returns no link.
- `POST /disks/{diskId}/sharing/regenerate`: as described above. After the write it builds the state from `ALL_NEW` (so `needsNewLink` is false) and runs the probe when sharing is on.
- `GET /disks/{diskId}/preview`: `readPublishedSnapshot(diskId, previewAccess)`.

**`linkReady` probe** (Requirement 1.15): up to 3 `findDiskIdsByShareKey` calls, 150 ms apart, stopping at the first that returns this `diskId`. Worst case about 300 ms of waiting plus 3 index queries. `false` is not an error and does not undo anything. DynamoDB Local updates indexes immediately, so locally it is almost always `true`; the lagging-index fake covers `false`.

#### Why the 10-second Lambda timeout is safe

The slowest new request is `GET /shared/disk` on a full disk: one GSI query, two GetItems, and the file query. A disk's published set holds at most 100 items (the item limit at Save). The query also returns items removed since the last Save, so up to a few hundred items and, with 10,000-character notes, a handful of 1 MB pages. Each call is tens of milliseconds on AWS. Signing up to 100 preview URLs is local CPU work, about a millisecond each. Total: well under one second. Sharing writes add at most the 300 ms probe. The first request after a cold start adds roughly a second on AWS and several seconds in SAM Local (Docker start), which the journey script tolerates with a generous `curl` timeout. `LEASE_MS` and its 3x-timeout rule are unaffected.

#### Logging

No new log lines except the fixed `failGeneric`-style `{ errorName, context }` entries already used by the repository and file store, plus the `ShareSecretUnavailable` entry. Nothing logs a token, hash, `GSI2PK`, signed URL, note text, link URL or label, file name or the secret (Requirements 1.14, 4.18, 14.4). The new tests spy on `console.log`, `console.error` and `console.warn` during every sharing and recipient test and assert that none of those values appear (the same technique as `files.notesLinks.test.ts`). The journey script greps the SAM Local log for issued sharing tokens and `X-Amz-Signature`, as `phase3-journey.sh` does.

### Frontend

#### Routes and the in-house router

`frontend/src/router/routes.ts` gains two route names. No new dependency.

| Path | Route name | Screen | Needs Management_Token |
|---|---|---|---|
| `/d` (token in `#s=`) | `shared` | `RecipientFlow` with the shared source | No, and it must not use one |
| `/disks/:diskId/preview` | `diskPreview` | `RecipientFlow` with the preview source | Yes |

`matchRoute` adds `parts[0] === "d" && parts.length === 1 → shared` and `parts.length === 3 && parts[2] === "preview" → diskPreview`. `screenTitles.shared = "A disk for you"` and `screenTitles.diskPreview = "Preview"`. Neither title holds a disk or creator name (Requirement 5.10).

Assumes recommended option for Decision 2 (pending user approval).

#### Sharing token reader: `frontend/src/lib/sharingToken.ts` (new)

```ts
declare const sharingBrand: unique symbol;
/** A Sharing_Token. Only api/shared.ts accepts it. */
export type SharingToken = string & { readonly [sharingBrand]: true };
/** Any string that is not a SharingToken. Creator API functions take this instead of `string`. */
export type CreatorToken = string & { readonly [sharingBrand]?: never };

export type FragmentResult = { kind: "token"; token: SharingToken } | { kind: "malformed" } | { kind: "none" };
/** Reads `#s=<43 base64url chars>` from location.hash. A pure reader: it does NOT call history.replaceState and does not remove the fragment. Safe to call any number of times. */
export function readSharingFragment(): FragmentResult;
/** Drops the in-memory copy (recipientStore.reset calls this). The address bar is not touched. */
export function forgetSharingToken(): void;
```

- The pattern is `^#s=([A-Za-z0-9_-]{43})$`. Any other `#s=` value is `malformed` and shows Link unavailable without a Backend call (Requirement 5.13).
- **The fragment stays in the address bar.** `RecipientFlow` calls `readSharingFragment()` when it mounts and copies the token into `recipientStore` (memory) for the page's lifetime. Because the store holds the copy, React StrictMode's double effects and in-app screen changes (Sleeve, reading, Desk, Eject) never need to read the address bar again. Eject and screen changes keep the fragment. A **page refresh** re-reads the fragment, so the recipient keeps access after a reload or when reopening the tab from browser history. Assumes recommended option for Decision 2 (pending user approval).
- Why leaving it is safe, and where it is not:
  - (a) A browser never sends the fragment to any server: not to the static host, not to API Gateway, and not in the `Referer` header.
  - (b) The API call carries the token only in the `Authorization: Bearer` header, never in a query string or path.
  - (c) The token is not written to `localStorage`, `sessionStorage`, IndexedDB or a cookie (Requirement 5.2). It lives in memory. The address bar and the browser's own history entry are the only places it remains, which is the same exposure as any link the person opened.
  - (d) The management reader (`#t=`) ignores `#s=`, and the sharing reader ignores `#t=`. A creator who opens their own link in the same browser leaves the management token untouched.
- `tokenStorage.ts` already matches only `^#t=`, so it never consumes `#s=`. One change: `initialToken()` returns `loadStoredToken()` without calling `consumeTokenFromFragment()` when `location.pathname === "/d"`, so a `#t=` fragment on a recipient page is left alone (Requirement 5.4). The stored management token is still loaded into the existing token slice at startup; recipient code never reads it, and `api/shared.ts` cannot accept it (see branded types).
- **The brand was checked with this repo's TypeScript** (`frontend/node_modules/.bin/tsc --strict`): passing a `SharingToken` to a `CreatorToken` parameter is error TS2345, passing a plain string to a `SharingToken` parameter is error TS2345, and plain strings still pass to `CreatorToken`. So existing creator call sites compile unchanged.

#### API modules

- `api/client.ts`: `RequestOptions.token` becomes `CreatorToken` (typing only). A new internal `send(path, init, bearer)` is shared by `request()` and a new `sharedRequest<T>(path, token: SharingToken, method)`. Neither ever puts a token in a URL.
- `api/sharing.ts` (new, creator, Management_Token): `getSharing(diskId, token)`, `setSharing(diskId, enabled, token)`, `regenerateLink(diskId, token)`, `getPreview(diskId, token): PublishedView`.
- `api/shared.ts` (new, recipient): `getPublishedView(token: SharingToken)`, `requestKeepUrl(token: SharingToken, fileId)`. It imports nothing from `api/disks.ts` or `api/files.ts` (Requirement 5.9).
- `api/disks.ts` and `api/files.ts`: parameter type `token: CreatorToken` instead of `string`. No behavior change.

#### Recipient store: `frontend/src/store/recipientStore.ts` (new)

A separate Zustand store, not a slice of `useStore`, so creator code cannot reach it by accident (Requirement 16.4). Memory only.

```ts
type RecipientSource = { kind: "shared"; token: SharingToken } | { kind: "preview"; diskId: string };
type RecipientStatus = "idle" | "loading" | "ready" | "unavailable" | "off" | "notSaved" | "error";
interface RecipientState {
  source: RecipientSource | null;
  status: RecipientStatus;
  view: PublishedView | null;
  stage: "arrival" | "reading" | "desk";
  refreshedAfterImageError: boolean; // one refresh only (Requirement 8.13)
  openItemFileId: string | null;
  start(source: RecipientSource): void;   // loads the view once
  refresh(): Promise<void>;               // replaces view; 404 -> unavailable, 410 -> off
  setStage(stage: RecipientState["stage"]): void;
  reset(): void;                          // also calls forgetSharingToken()
}
```

The preview source reads the Management_Token from `useStore` at call time inside `api/sharing.getPreview`, never copying it into `recipientStore` (Requirement 12.9). `muted` and `playSounds` stay in the existing UI slice; they are preferences, not secrets.

#### Presentational extraction (Requirement 16.2)

Phase 4's `SleeveScreen`, `CrtReadingScreen` and `Desk` take a `diskId` and read the store and creator API. Each keeps its props, file name, markup and behavior, and becomes a thin wrapper around a new view component. Every existing test renders the wrapper, so it keeps passing unchanged.

| New file | Extracted from | Props (data and handlers only) | Creator wrapper passes | Recipient passes |
|---|---|---|---|---|
| `components/SleeveView.tsx` | `screens/SleeveScreen.tsx` (ready branch) | `disk: { name, creatorLabel, colors, labelStyle }`, `eyebrow`, `headline`, `tagline?`, `privacyLine`, `playSounds`, `onPlaySoundsChange`, `onChoose(choice)` | "Your disk", "<name> is ready.", "from <creator>", "This disk is private to you." | "A private delivery", "<creator> sent you something.", "it's addressed to you", "Only people with this link can open it" |
| `components/CrtReadingView.tsx` | `screens/CrtReadingScreen.tsx` | `disk \| null`, `counts \| null`, `state: "reading" \| "ready" \| "notFound" \| "error"`, `progress`, `extraLines?: string[]`, `zeroAsItems?: boolean`, `footnote`, `onOpen`, `onRetry`, `notFoundAction` | today's lines and footnote | lines with name and creator (Decision 13), `zeroAsItems`, recipient footnote |
| `components/DeskSurface.tsx` | the `<ul>` of desk objects in `screens/Desk.tsx` | `files` (already ordered), `cols`, `single`, `onOpen(fileId)`, `onPreviewError`, `actions?: { onEdit, onRemove }`, `linkExtra?: (file) => ReactNode`, `leading?: ReactNode` (upload rows) | `actions`, `leading` = upload rows | no `actions`; `linkExtra` = "Copy link" button |

Small optional props so the recipient reuses Phase 4 components without their creator controls (Requirement 16.5):

- `DeskPolaroid`, `Letter`, `Tag`: `onEdit` and `onRemove` become optional. When both are absent, `DeskActions` is not rendered. Creator call sites pass them as today.
- `ItemModal`: `onEdit` and `onRemove` optional (absent → no Edit or Remove buttons), new `closeLabel` (default "Close"; recipient "Put it back") and `footer?: ReactNode` (recipient "Keep this").
- `Crt`: new optional `inserted` (default `true`) so Link unavailable can show an empty drive as in the frame.
- `CrtReadingView`'s `zeroAsItems` makes an empty published view log "FOUND 0 ITEMS" (Requirement 7.9) without changing the creator screen's zero line.

The markup inside `DeskSurface` is moved, not rewritten, so the `ul > li:not([data-upload-row])` selector and the `Open ...` accessible names that Desk tests and focus code use stay identical.

#### New frontend files

| File | Purpose |
|---|---|
| `screens/RecipientFlow.tsx` | Owns the source, loads the view once, switches Sleeve → CRT → Desk, Link unavailable, loading and error. Adds and removes `<meta name="robots" content="noindex">` while mounted (Requirement 5.8). Announces stage names through a `LiveRegion` (Requirement 5.11). |
| `screens/RecipientSleeve.tsx` | Wraps `SleeveView` with recipient copy and the loading and retry states. |
| `screens/RecipientReading.tsx` | Wraps `CrtReadingView`; runs a timed boot log over the already-loaded view (no second request, Requirement 7.7). |
| `screens/RecipientDesk.tsx` | Top bar, CRT summary, disk, "From <creator>", Eject, hint line, `DeskSurface`, `ItemModal` with Keep, Copy link on tags, empty and single states. |
| `screens/LinkUnavailable.tsx` | "NO DISK FOUND" screen with "missing" and "off" variants. |
| `components/RecipientBar.tsx` | Thin cream bar: wordmark, `A:\NAME · from X`, `MuteButton`. No clock, tour or "Sound on" text. |
| `components/PreviewBanner.tsx` | "Preview" banner, unsaved note, "Back to editing". |
| `components/KeepButton.tsx` | Photo (fresh URL), letter (`.txt`) and preview-disabled states. |
| `components/ShareDialog.tsx`, `components/SharePanel.tsx` | Dialog shell and its content (the panel is reusable for a later Send step, Requirement 13.7). |
| `components/NewLinkDialog.tsx` | `alertdialog` confirming "Make a new link". |
| `lib/useSharing.ts` | Loads, toggles and regenerates sharing state; bounded `linkReady` re-reads. |
| `lib/crtText.ts` | `crtText(s, max)`: strip control characters, collapse spaces, uppercase, truncate with "…". |
| `lib/keepLetter.ts` | Builds a `text/plain` Blob and a safe `.txt` name from `noteTitle`. |
| `lib/sharingToken.ts`, `store/recipientStore.ts`, `api/sharing.ts`, `api/shared.ts` | As above. |

#### Share dialog (Requirement 2)

Built on `ModalShell` with the default paper panel, which already applies `.on-paper` (ink focus ring). Ported from the Share dialog frame.

- Heading "Share <name>" is an `h2` with `tabIndex={-1}`, passed as `initialFocusRef`, so focus lands on the heading first (Requirement 2.14). Caveat lead-in "hand it over" sits above it (`aria-hidden` is not used; it is a short visual line read once).
- Share link box: mustard when on, dashed when off. Read-only `input` labelled "Share link", value in Courier Prime (`font-type`). "Copy link" uses `DialogBtn` primary (`#a8321c`, white text, 6.7:1) instead of the frame's tomato `danger` button (4.4:1, fails AA).
- Off: field value "No link while sharing is off", "Copy link" disabled, sentence "Turn it back on to use the same link again."
- **`needsNewLink` while sharing is ON** (the secret changed since the link was made, see "Secret rotation and `needsNewLink`"): the link field is replaced with the plain text "This link can't be shown any more. Make a new link to get one you can copy." "Copy link" is disabled. The switch stays available. "Make a new link" is the repair action and is the visible next step. The notice is announced through the existing polite status region. `linkReady` is false but "Getting your link ready…" is **not** shown (nothing is being waited for), and the bounded re-reads do not run.
- **`needsNewLink` while sharing is OFF:** the same notice appears under the "No link while sharing is off" text. "Make a new link" is still available, because regeneration works while sharing is off and does not change `sharingEnabled`. After the repair the dialog stays **off** and says "Turn sharing on to show your new link."
- **Turning sharing ON while `needsNewLink`:** allowed. The dialog then shows the notice above and prompts for "Make a new link".
- On: sentence "Turning it off stops the link from opening new visits. A download that already started will finish." (Requirements 2.9, 3.6). "Anyone with this link can open the saved disk" stays as the box label (Requirement 14.11).
- Two bullets from the frame: "They see the last version you saved. Unsaved edits stay private until you save." and "They don't need an account, and they can't change anything."
- Switch: `DialogBtn` "Turn link off" (ghost) or "Turn link on" (primary). While the request runs it is disabled and its text is "Working…" (Requirement 2.8).
- Never saved: switch disabled, text "Save the disk first. Nobody can open it until it has been saved once." (Requirement 2.12, Decision 4).
- `linkReady: false`: "Copy link" disabled, polite status "Getting your link ready…", then up to 3 re-reads 1.5 s apart. Still not ready: "Your link may need a moment." plus a "Check again" button (Requirement 2.19).
- "Make a new link" (ghost button, below the switch) opens `NewLinkDialog`: `role="alertdialog"`, heading "Make a new link for <name>?", text "The old link stops working right away. Anyone you sent it to will need the new one.", buttons "Keep this link" (default focus) and "Make new link" (Requirement 2.18). `ModalShell`'s stack already supports a modal over a modal.
- Close: an "×" button named "Close" and Esc. `ModalShell` returns focus to the "Share" button that opened it (Requirements 2.13, 13.5).
- Announcements through persistent `LiveRegion`s: "Link copied to your clipboard", "Sharing is off", "Sharing is on", "New link made. The old link no longer works." (when sharing is off: "New link made. Turn sharing on to show it."), and, when `needsNewLink` is true, "This link can't be shown any more. Make a new link." The confirmation text for "Make a new link" always says the old link stops working, including when it is opened to repair a `needsNewLink` notice. Clipboard failure: `role="alert"` "Couldn't copy the link. Select it and copy it by hand.", and the field text is selected (Requirement 2.6).
- The Share_Link exists only in `useSharing`'s component state. It is dropped when the dialog unmounts (Requirement 2.17).
- Fonts: headings and buttons Fraunces, link Courier Prime, lead-in Caveat, small labels IBM Plex Mono at 12px (the frame's 11px status line becomes 12px) (Requirement 2.16).

#### My Disks (Requirement 13)

- Each card's action row becomes Edit, Share, Rename, Delete. "Share" is a real `button` named "Share <name>" that opens `ShareDialog`.
- The existing saved line ("Saved <date>" or "Never saved") stays. A new line below it shows "Shared" or "Link off" as text, only when `savedAt` is present. A never-saved disk shows only "Never saved" (Requirement 13.2). The decorative dot stays `aria-hidden`; the word carries the meaning (Requirement 13.3).
- The action row and status lines move from 10 and 11px to 12px (`text-xs`) because the new Share control must be at least 12px (Requirement 15.11).
- When the dialog changes sharing, `useSharing` calls a new `disksSlice.patchDisk(diskId, { sharingEnabled })`, so the card updates without a reload (Requirement 13.4).
- Optional copy update for Delete (screens.md): add "Its share link stops working." to the delete dialog text. Checked against the Phase 4 tests during implementation; skipped if it breaks an unrelated assertion.

#### Recipient screens

**Sleeve** (Requirement 6). Eyebrow "A private delivery". Headline `"<creatorLabel> sent you something."`, or "Someone sent you something." when the trimmed label is empty. The frame's 104px headline becomes `text-5xl sm:text-7xl lg:text-[104px]` with `break-words`, so a 50-character name wraps inside 320px. Caveat tagline "it's addressed to you". Rising disk with the published color, label style, name and edition. "Open it", "Play sounds", "Skip the intro" and "Only people with this link can open it". The frame's second button around the sleeve is dropped; the sleeve stays a decorative click target, as on the creator side. Loading: `role="status"` "Getting your disk", no headline with a placeholder name. Error (network or 5xx): "We couldn't open this disk" with `role="alert"` text from `messageFor` and a focused "Try again".

**CRT reading** (Requirement 7). Lines: `FLOPPYGRAM BIOS 1.44 · DRIVE A: OK`, `READING DISK ........ <crtText(name, 20)>`, `FROM <crtText(creatorLabel, 20)>` (omitted when empty), then `FOUND n PHOTOS  n LETTERS  n LINKS` or `FOUND 0 ITEMS`, then `DISK READY.` and a polite "Disk ready" announcement. The frame's `LABEL "FOR MAYA"` line is omitted, because there is no `labelLine` field (Phase 4 Open Decision 9). Lines appear about 300 ms apart; with reduced motion the ready state shows at once with no sweep or cursor. Footnote: "Nothing is installed, and nothing is saved to your computer unless you choose Keep this." (Requirement 7.6). Sound: `playReading()` after the sleeve gesture, honoring mute. Assumes recommended option for Decision 13 (pending user approval).

**Desk** (Requirement 8). Layout from the Recipient desk frame, computed with `computeDeskLayout` like the creator desk:

- `RecipientBar`, then an aside with the CRT (`A:\NAME`, `n ITEMS`, `DISK READY` or `DISK EMPTY`), the disk, Caveat "From <creator>." and "Eject" (a 24px-minimum button that returns to the sleeve and focuses its `h1`).
- `DeskSurface` with no edit or remove controls. Photos and letters are `button`s named "Open photo: <file name>" and "Open letter: <first line>". Links are `a` elements named "Open link: <label>, <host>, in a new tab", rendered only for `http` and `https` (existing `isNavigableUrl`). Next to each tag, a "Copy link" button named "Copy link: <label>" (Decision 12).
- Zero files: the dashed "nothing on the desk yet" box and a sticky "This disk is empty. <creator or Someone> may still be filling it. Try this link again later."
- One file: centered and larger, with the sticky "just one thing this time, but it's a good one."
- Hint line at 12px in `text-paper/90`: "Tab moves between items · Enter opens one · Esc puts it back".
- No Add, Edit, Remove, Save, Rename, Share, capacity, upload, clock, tour or taskbar (Requirements 8.2, 8.3).
- Preview image error: one `refresh()`; a second failure leaves the placeholder with the file name and does not loop (Requirement 8.13). If the refresh answers 404 or 410, the flow shows Link unavailable (Requirement 3.7).

**Item modal** (Requirement 9). `ItemModal` with `closeLabel="Put it back"`, no Edit or Remove, and a `KeepButton` in the footer. Photos show the image, caption in Caveat, file name and size. Letters show the full text in Courier Prime as plain text; notes have no signature field, so none is shown. Rotation stays within 1 degree for text. If a refresh removes the open file, the modal closes and focus moves to the next object, reusing the creator desk's index logic.

**Keep this** (Requirement 10). Photo: `requestKeepUrl` then `window.location.assign(url)`. S3 answers with `Content-Disposition: attachment`, so the browser saves the file and stays on the page; with `no-referrer` the request carries no `Referer`. Letter: `keepLetter` builds a Blob, clicks a temporary `<a download="<title>.txt">`, then revokes the object URL. Both announce "Download started" politely. Failure: `role="alert"` with the existing network or generic message, button stays available. `410` announces "This disk was taken back" and then shows Link unavailable. The URL is kept only in a local variable (Requirement 10.11).

**Link unavailable** (Requirement 11). CRT with `inserted={false}` and a `role="alert"` region: "A:\ NO DISK FOUND", then "NOTHING LIVES AT THIS ADDRESS." (missing) or "THE OWNER TURNED THIS LINK OFF." (off) in dim phosphor, then "INSERT DISK_" in amber with a blinking cursor (no blink with reduced motion). Beside it: `h1` "We can't find that disk." or "This disk was taken back.", the explanation ("Check that the whole link was copied, including the end." or "The person who sent it turned the link off. Ask them for a new one."), "Make your own disk" and the sticky "nothing's wrong with your computer". The frame's "☺" is an emoji glyph, so it is dropped (design-language rule). "Make your own disk" does a full page load of `/`, which also discards the Sharing_Token from memory and loads any stored creator token normally. No retry control. An index-miss shows the same missing variant (Requirement 11.9).

#### Preview mode (Requirement 12)

- The creator Desk gains a "Preview" button in the controls aside, disabled while uploads are pending ("Finish uploads to preview"). It navigates to `/disks/:diskId/preview` with `force: true`, because the server already holds every change and the session's unsaved flag stays in the store, so the leave dialog would only get in the way.
- `PreviewBanner` sits above every recipient screen in preview: "Preview" as text, then "Showing your last saved version. Save to include recent changes." when `dirtyByDisk[diskId]` is true, and "Back to editing".
- The headline is the recipient one, so the creator sees exactly what a recipient sees. Assumes recommended option for Decision 5 (pending user approval).
- "Keep this" and "Copy link" are disabled with the visible reason "Keep this is off in preview." No download starts (Requirement 12.5).
- Never saved (`409 NOT_SAVED_YET`): "Nothing has been saved yet, so there is nothing to preview." and "Back to editing" (Requirement 12.6).
- "Back to editing" navigates to `/disks/:diskId`, sets that disk's desk stage to `desk`, and sets a one-shot UI flag so the Desk focuses its Preview button after mounting (Requirement 12.10).

#### Accessibility, motion, sound and contrast

- Every recipient screen uses `Screen`: one `main`, one `h1`, focus to the `h1` after a stage change. The shell's "Skip to content" link stays first (Requirement 5.10).
- Every control is at least 24 by 24 px, including Eject, Copy link and the dialog close button (Requirement 15.5).
- Reduced motion: `usePrefersReducedMotion()` removes the sleeve rise, the disk slide, the boot-log timing, the progress sweep, the cursor blink and modal fades (Requirements 6.9, 7.5, 9.7, 15.3).
- Sound: `startSound` runs inside the "Open it" or "Skip the intro" handler only, as today. Nothing plays before it (Requirement 6.8). `MuteButton` ("Mute sounds", `aria-pressed`) is in `RecipientBar` (Requirement 8.11).
- Contrast: small mono labels on felt use `text-paper/90` or stronger, not the frame's `paper/80` at 11px; the browser contrast pass in the manual checklist confirms felt, walnut and slate. Mustard focus ring on felt, ink ring on paper panels. Text on Kiro purple stays white or cream (Requirement 15.9).
- Kiro Edition: disk art and lavender sleeve with stamp only; the accessible description says "Kiro Edition". Assumes recommended option for Decision 10 (pending user approval).

#### Frame deviations

| Frame | Deviation | Reason |
|---|---|---|
| Recipient desk | No clock, no "▶ Guided tour", no "♪ Sound on" text | Requirements 8.3, 8.11; tour deferred |
| Recipient desk | Tag is a real `a` plus a Copy link button | Requirement 8.5; Decision 12 |
| Recipient desk | Inline modal replaced by `ItemModal` on `ModalShell` | Focus trap and return (Requirement 9.2) |
| Recipient desk | Fixed pixel positions replaced by `computeDeskLayout` | Any count 0 to 100 (Requirement 8.4) |
| Recipient desk, Sleeve | No edition chip, spare sticker or CRT edition line | Decision 10 |
| Recipient desk, Reading, Share | 10 and 11px mono labels become 12px | Requirement 15.11 |
| Reading | "Your files stay in this browser tab" replaced | Requirement 7.6 |
| Reading | `LABEL "FOR MAYA"` line dropped | No `labelLine` field |
| Sleeve | Headline scales down below `lg` | 320px without horizontal scroll (Requirement 6.3) |
| Share | Tomato `danger` Copy button becomes `DialogBtn` `#a8321c` | AA contrast (Requirement 2.15) |
| Link unavailable | "☺" dropped | No emoji as icons |

#### Magic Patterns briefs still needed

These states are not designed. The app builds them from existing pieces with the copy above and does not invent new visuals; the user may run the briefs listed in `requirements.md` ("Design Briefs for Undesigned States") to replace them: brief 1 (Share dialog never-saved, copy failed, working, new-link confirm, error), brief 2 (recipient loading and error, Keep error), brief 3 (unavailable reached from a revoked desk), brief 4 (Preview banner and disabled Keep), brief 5 (Keep states, letter and link variants), brief 6 (My Disks sharing status and Share button placement), brief 8 (mute control in the recipient bar). Brief 7 is not needed (no Send step, Decision 11).

## Data Models

### Disk_Item: two attributes added, no table change

| Attribute | Type | Written by | Meaning |
|---|---|---|---|
| `shareCounter` | number | first "Turn link on" (set to 1), "Make a new link" (+1) | Which derived token is current. Never returned to any client. |
| `GSI2PK` | string `SHARE#<sha256 hex of the current token>` | written together with `shareCounter` | Lookup key for `GSI2`. Never returned to any client. |
| `sharingEnabled` | boolean (exists since Phase 2, default `false`) | Turn on / off | Whether recipient requests are allowed. |

Why no `template.yaml` or table change: `GSI2` on `GSI2PK` with `ProjectionType: ALL` already exists in `template.yaml` and in `scripts/create-local-table.mjs`. DynamoDB has no fixed schema for non-key attributes, so `shareCounter` needs no declaration. `DynamoDBCrudPolicy` already covers the table's indexes.

`GSI2` is sparse: only disks shared at least once have `GSI2PK`, so it holds only those. File_Items and Identity_Items never have it.

**Interaction with Save.** `saveDisk` is unchanged. Its update expression does not touch `sharingEnabled`, `shareCounter` or `GSI2PK`, so a Save never changes the link. Recipients see the new generation on their next request.

**Interaction with delete.** The resumable delete sweep sets `deleting = true` first, then deletes File_Items and objects, and deletes the Disk_Item last. While `deleting` is set, every recipient request gets the generic 404 (access check). When the Disk_Item is deleted, its `GSI2PK` goes with it, so the index entry disappears too. Nothing in `sweepDeleteDisk` changes (Requirements 1.12, 3.9, 13.6).

**Never-saved rule.** A disk is never saved when `savedAt` is absent (then `publishedGeneration` is 0). The Backend refuses to turn sharing on for it and answers recipients with the generic 404 if it were ever reached.

**Creator `PublicDisk`.** Unchanged. It already includes `sharingEnabled`. `toPublicDisk` is an explicit allow-list, so the new attributes cannot leak through it.

### Frontend types

```ts
// api/sharing.ts
interface SharingState { sharingEnabled: boolean; hasLink: boolean; sharingToken?: string; linkReady: boolean; needsNewLink: boolean; saved: boolean }
// api/shared.ts: PublishedDisk, PublishedFile, PublishedView exactly as the backend shapes above.
// lib/sharingToken.ts: SharingToken, CreatorToken (branded), FragmentResult.
// store/recipientStore.ts: RecipientSource, RecipientStatus, RecipientState.
```

`DeskSurface` takes a narrow `DeskFile = { fileId; type; fileName?; text?; url?; label?; previewUrl? }`. Creator `PublicFile` maps to it with `previewUrl: downloadUrl`; `PublishedFile` maps directly.

### New error codes

| Code | Status | Where | Message (`lib/errorMessages.ts`) |
|---|---|---|---|
| `NOT_SAVED_YET` | 409 | Turn on, preview | "Save the disk first. Nobody can open it until it has been saved once." |
| `NO_LINK_YET` | 409 | Regenerate | "This disk doesn't have a link yet. Turn the link on first." |
| `LINK_OFF` | 410 | Recipient routes | "This disk was taken back." |
| `CLIPBOARD_FAILED` | client only | Copy link | "Couldn't copy the link. Select it and copy it by hand." |

Existing codes keep their messages. The recipient 404 maps to the Link unavailable screen, not to the creator wording "That disk or item isn't there anymore."

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system, essentially a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

These cover the parts of Phase 5 whose behavior varies meaningfully with input: the pure Generation_Filter and ordering, the token derivation, the access rule under a lagging index, the projection to the safe public shape, and the file-name sanitizer. They run with `fast-check` (already a dev dependency in both packages) against the in-memory fakes, never against AWS. Fixed-shape screens, the finite error table, infrastructure wiring and single on/off checks are example, integration or smoke tests instead (see Testing Strategy). After drafting, redundant properties were merged: "re-enable keeps the same link" (1.4/1.5) and "off then on restores the link" fold into Property 4; the three "indistinguishable response" criteria (1.12, 4.8, 11.9) fold into Property 6; "no secret in logs, URL or storage" (1.14, 2.17, 4.18, 5.14, 14.4) folds into Property 8.

### Property 1: Published view equals the working view at the last Save

For any sequence of add, edit, remove and Save operations on a disk, the published view returned after the final Save equals the creator's working view (the committed, non-removed items by the Phase 4 order) at the moment of that Save.

**Validates: Requirements 4.13**

### Property 2: Edits between saves never change the published view

For any disk with a published generation N, and any sequence of add, edit and remove operations performed after the last Save and before the next, the published view computed at generation N is unchanged, and a letter or link edited after a Save keeps the old item and omits the new one until the next Save.

**Validates: Requirements 4.14, 4.15**

### Property 3: The snapshot is one generation even if a Save lands mid-read

For any disk and any interleaving where a Save and further edits occur while the file pages are being read, the published view returned is exactly the committed, non-removed set for the single generation established by the first disk read, or a refusal, and never a mixture of two generations.

**Validates: Requirements 4.6, 3.4**

### Property 4: Revocation and regeneration control access correctly

For any disk and any sequence of turn-on, turn-off and regenerate operations, a recipient read is granted if and only if the presented token's hash equals the disk's current `GSI2PK`, the disk is not being deleted, the disk has been saved, and sharing is currently on; the read answers 410 `LINK_OFF` only when the first three hold and sharing is off, and answers 404 in every other refusal, checked in that order; turning off then on again restores access to the same token; and after a regenerate the immediately preceding token is refused even when the eventually consistent index still returns the disk.

**Validates: Requirements 1.4, 1.5, 1.6, 1.13, 3.1, 3.2, 3.3, 3.8, 4.2**

### Property 5: A refused recipient read returns no disk, file or URL data

For any disk state that refuses a recipient read (off with a matching token, deleting, never saved, token mismatch, or index miss), the response body contains none of the disk fields, file fields or signed URLs, only the generic error shape.

**Validates: Requirements 3.1, 4.6**

### Property 6: Unknown, malformed, deleted, index-miss and stale-hash reads are indistinguishable

For any malformed token, any token that matches no disk, any token for a deleted or being-deleted disk, any token for a never-saved disk, any token whose lookup misses because the index has not caught up, and any superseded token after a regenerate, with `sharingEnabled` either true or false, the recipient read returns the identical 404 body (distinct only from the single "off" case, which needs the current token on a saved disk that is not being deleted).

**Validates: Requirements 1.12, 4.8, 11.9**

### Property 7: The published shape never carries forbidden fields

For any disk and any set of files, every object in the published view contains only the allow-listed fields for its type (and, for a photo, a preview URL and its expiry), and never `diskId`, any key, `GSI2PK`, the management hash, `addedInGeneration`, `removedInGeneration`, `s3Key`, lease fields, `pendingUploadCount` or any working counter.

**Validates: Requirements 4.7, 4.9**

### Property 8: Sharing secrets never reach a log, a URL or persistent storage

For any generated value shaped like a Sharing_Token, a Share_Link or a signed URL, passing it through the sharing and recipient code never results in that value appearing in any `console.*` call, in any URL path or query the client builds, or in `localStorage`, `sessionStorage`, IndexedDB or a cookie.

**Validates: Requirements 1.14, 2.17, 4.18, 5.14, 14.4**

### Property 9: Token derivation is deterministic, distinct and independent

For any server secret and any disk ids and counters, deriving a token twice with the same inputs gives the same 43-character base64url string; different `(diskId, counter)` pairs give different tokens; and no derived token equals or reveals the management token or its hash.

**Validates: Requirements 1.3, 1.8, 14.1**

### Property 10: Idempotence of a repeated published read

For any disk with no Save between two recipient reads, the two responses have the same disk fields and the same set of files (by `fileId`), apart from the preview URLs and their expiry times.

**Validates: Requirements 4.16**

### Property 11: The file-name sanitizer always produces a safe header value

For any file name string and any allowed MIME type, `sanitizeDownloadName` returns a non-empty string that contains no control character, quote, backslash, slash, semicolon or non-ASCII character, is at most 104 characters, and ends in the extension that matches the MIME type, so `attachment; filename="<result>"` is always a well-formed header.

**Validates: Requirements 10.3**

### Property 12: Recipient desk tab order equals visual order

For any set of 0, 1, 8 or 100 published files passed to the recipient desk, the DOM order of the rendered objects equals the computed layout order (the Phase 4 top-to-bottom, left-to-right order), so keyboard tab order matches the visual arrangement.

**Validates: Requirements 8.4**

## Error Handling

- **One mapping, extended.** `lib/errorMessages.ts` gains `NOT_SAVED_YET`, `NO_LINK_YET`, `LINK_OFF` and `CLIPBOARD_FAILED`. Screens never write their own text for a Backend error (Requirement 14.9). The recipient flow maps 404 to the Link unavailable "missing" screen and 410 to the "off" screen, not to a sentence.
- **Recipient failures.** A recognized `ApiError` with 404 or 410 routes to Link unavailable. Anything else (a thrown `TypeError` from `fetch`, a 5xx) shows a retryable error on the sleeve with "Try again". No status code, stack trace or response body is shown (Requirements 6.14, 14.9).
- **Keep failures.** Network or 5xx: `role="alert"` with the generic or network message, button stays. 410: announce "This disk was taken back", then Link unavailable (Requirement 10.9).
- **Sharing failures.** Any failed sharing op keeps the previous dialog state on screen, shows a `role="alert"` and leaves the switch available (Requirement 2.10). A 401 uses the existing `handleUnauthorized` path (Requirement 2.11). A 409 `NOT_SAVED_YET` cannot normally happen (the switch is disabled) but is mapped anyway. A regenerate 409 `STALE_WRITE` re-reads the state.
- **Secret missing.** A creator sharing route answers 500 and the dialog shows the generic "Something went wrong. Try again." The user is told in the blockers section that the secret must be set before these routes work.
- **No retry on an unavailable result** (Requirement 11.6): Link unavailable shows "Try again" only for the network and 5xx case, which arrives as the sleeve error state, not as Link unavailable.

## Testing Strategy

Dual approach, per Requirement 17 and Decision 9: property tests for the varying pure logic, example and integration tests for everything else, plus a local journey script, a browser smoke check and a manual screen-reader pass. `npm test` and `npm run typecheck` run clean in `backend/` and `frontend/` after every delivery step (Requirement 17.10).

### Property tests (minimum 100 iterations each, tagged)

Each is one `fc.assert(fc.property(...))`, tagged `// Feature: phase-5-sharing, Property N: <text>`.

| Property | Where | Generators and oracle |
|---|---|---|
| 1, 2, 3, 10 | `backend/src/modules/shared.publishedView.test.ts` | Random op sequences (add photo/note/link, edit, remove, save) applied to the fake stores; a simple model recomputes the expected set. Property 3 uses a fake file store whose paging hook runs a Save and edits between pages (Requirement 17.11). |
| 4, 6 | `backend/src/modules/shared.revocation.test.ts` | Random on/off/regenerate sequences; a lagging-index fake that can still return an old or a not-yet-present key (Requirement 17.11). Asserts grant rule, same-link restore, old-token refusal, byte-identical 404 bodies, and the classification order: with sharing off, a mismatched hash, a deleting disk and a never-saved disk (matching or stale hash) each answer 404, and only a matching hash on a saved, non-deleting disk answers 410. |
| 5, 7 | `backend/src/modules/shared.projection.test.ts` | Random disks and files; assert refusals carry only the error shape and that granted responses have only allow-listed fields (deep key scan). |
| 8 | `frontend/src/lib/sharingSecrets.test.ts` | Random token-shaped strings through `sharingToken.ts`, `api/shared.ts` and `recipientStore`; spy `console.*`, scan built URLs and all storages. |
| 9 | `backend/src/lib/shareTokens.test.ts` | Random secrets, diskIds, counters; determinism, distinctness, format, independence from a random management token. |
| 11 | `backend/src/lib/downloadName.test.ts` | Random strings including control characters, quotes, slashes and non-ASCII; assert the safe-header regex and extension. |
| 12 | `frontend/src/screens/RecipientDesk.a11y.test.tsx` | 0, 1, 8, 100 files; assert DOM object order equals `computeDeskLayout` order and each is a `button` or `a` with a name. |

### Example and integration tests

- `backend/src/modules/sharing.needsNewLink.test.ts` (run once with sharing **on** and once with sharing **off**): derive a link with secret A and turn sharing on, then off and on as needed; change the secret to B; assert `GET /sharing` answers `needsNewLink: true`, no `sharingToken`, `linkReady: false` and no `GSI2` probe call; assert the old link L1 still opens `GET /shared/disk` when sharing is on; call `regenerate`; assert `needsNewLink: false`, a new link L2 (when sharing is on) that opens the disk, L1 now refused with the generic 404 (also when the lagging index still returns the disk), and that `sharingEnabled` is unchanged by the repair. Also assert `PUT enabled=true` while `needsNewLink` succeeds with no link and no new error code, and that `needsNewLink` is never written to the Disk_Item.
- `backend/src/modules/sharing.test.ts`: GET/PUT/regenerate/preview happy paths and each error code; first-share creates `shareCounter=1` and a `GSI2PK`; a concurrent first-share race (two `setSharingEnabled(true)` on the fake with a yield hook) ends with one token and `shareCounter=1`; never-saved enable → 409; `no-store` present; token absent when off; `linkReady` true and false with the lagging fake, at most 3 probe calls.
- `backend/src/modules/shared.test.ts`: happy read; off with the current token on a saved disk → 410; off with a mismatched hash → 404 not 410; deleting disk with sharing off → 404 not 410; never-saved disk (matching or stale hash, sharing off or on) → 404; sharing turned off between the last file page and the final check → 410; stale hash or Deleting_Marker at the final check → 404; download route follows the same order, then a file that fails the Generation_Filter → 404; deleted, unknown, malformed, index-miss → identical 404; download mints one 60-second URL with a sanitized name and the stored content type; no write happens in a recipient op (fakes assert zero writes).
- `backend/src/modules/deletingMatrix.test.ts`: **update the route-coverage list.** Add matrix rows for `GET/PUT /disks/{diskId}/sharing`, `POST /disks/{diskId}/sharing/regenerate` and `GET /disks/{diskId}/preview` (each must answer the generic 404 on a deleting disk). Add `GET /shared/disk` and `POST /shared/files/{fileId}/download` to `EXEMPT` with the reason "recipient route; a deleting disk is indistinguishable from unknown (covered in shared.test.ts)". This is one of the three known test updates (Requirement 16.3).
- `backend/src/lib/objectStore.test.ts`: **unchanged.** A new test in the same file checks that passing `downloadName` adds `attachment; filename="..."` and that `ttlSeconds` shortens the expiry; the existing line-98 assertion stays because the default path is untouched (Requirement 16.3).
- Frontend: `ShareDialog.test.tsx` (open, `needsNewLink` on and off: notice shown instead of the link, Copy link disabled, switch available, "Make a new link" repairs it and the dialog stays off when it was off, announcement made, copy with announcement, toggle off with announcement, never-saved disabled, `linkReady` false with fake timers, regenerate confirm, focus return), `RecipientFlow.test.tsx` (sleeve→reading→desk, malformed token → unavailable without a fetch, 410 → off screen, `noindex` added and removed; **fragment kept**: after mount, Eject and screen changes `location.hash` still equals `#s=<token>` and `history.replaceState` was never called; **reload**: unmount, reset the store and mount again with the same hash → the view loads and access is kept; `#t=` is ignored by the sharing reader and `#s=` by the management reader), `RecipientDesk.test.tsx` (open/close modal with focus return, Keep this photo and letter, Copy link), `LinkUnavailable.test.tsx`, `PreviewBanner.test.tsx` (disabled Keep, back to editing focus). Each adds an `axe-core` check with no serious or critical violations (Requirement 17.5).
- `MyDisks.a11y.test.tsx`: **update the assertion** `expect(screen.queryByText(/Share|Link off/)).toBeNull()` to expect the Share button and the new status text instead (Requirements 13.1, 13.2). The third known test update (Requirement 16.3).
- Reduced-motion check for the new screens, and a console-clean check that no token or signed URL is printed during the checked flows (Requirement 17.6).

### Local journey, browser smoke and manual pass

- `backend/scripts/phase5-journey.sh` (in the style of `phase3-journey.sh`): create a disk, add items, save, read the empty-then-saved sharing state, turn sharing on, read `GET /shared/disk` and check the item set, edit without saving and confirm the published view is unchanged, Save and confirm it changes, turn sharing off and confirm `GET /shared/disk` is 410 then that a fresh read is 404-equivalent after delete, regenerate and confirm the old token is refused. It passes the token only in `Authorization`, keeps secrets in shell variables fed to `curl` via stdin, and fails if a sharing token or `X-Amz-Signature` appears in the SAM Local log. It needs `SHARE_TOKEN_SECRET` set in `env.json`.
- Browser smoke via the chrome-devtools MCP against the local stack: open a real `/d#s=<token>`, **reload the page while on the desk and confirm access is kept (the fragment is still in the address bar)**, check reduced motion, a 320px width with no horizontal scroll, the focus ring, a clean console, and that the network panel shows no token in any URL the browser sends to S3 (Requirement 17.9).
- A short manual VoiceOver checklist appended to `docs/a11y-manual-checklist.md`: sharing, arrival, reading, opening an item, keeping an item, the unavailable screen.

### Local ports and process rules

Verification is local only (no AWS account yet). The user starts SAM Local and Vite in their own terminals; Kiro never runs a long-lived server. Expected processes: DynamoDB Local on 8000 started with `-sharedDb -inMemory` (a restart wipes the table, so rerun `create-local-table.mjs`), MinIO on 9000 and 9001 with `create-local-bucket.mjs` run once, SAM Local on 3000 (`sam build` then `sam local start-api --port 3000 --env-vars env.json`, with `SHARE_TOKEN_SECRET` in `env.json`), and Vite on 5173. These match the Phase 3 and 4 README and checklist.

### Fakes and test helpers needed

| File | Change |
|---|---|
| `backend/src/test/fakeDisksRepository.ts` | Implement `setSharingEnabled`, `regenerateShareLink` and `findDiskIdsByShareKey` with the same conditions as the DynamoDB versions. Keep a separate in-memory `GSI2` map. `freezeIndex()` stops the map from following writes (a new key is not found yet, an old key is still found), `thawIndex()` rebuilds it. `writeCount()` lets recipient tests assert zero writes. |
| `backend/src/test/fakeFileStore.ts` | Implement `listPublishedFiles` and `getPublishedFile` using `isInPublishedView`. Options `pageSize` (default unlimited) and `onPage(pageNumber)` (async hook) so a test can run a Save or edits between pages. |
| `backend/src/test/fakeObjectStore.ts` | `createDownloadUrl` records its input (`downloadCalls`) and honors `ttlSeconds` in `expiresAt`. |
| `frontend/src/test/` (or beside tests) | A `stubSharedApi` helper that serves `/shared/disk` and `/shared/files/*/download`, and a clipboard stub. |

## Delivery Steps

Mirrors Open Decision 8. Each step ends with `npm test` and `npm run typecheck` in the touched package, an `axe` check for any screen it adds, and a commit. The user approves each step before it starts, and approves "Backend and template changes" below before step 1.

| Step | Touches | Ends with | Commit |
|---|---|---|---|
| 1. Backend sharing and published read path | `lib/shareTokens.ts`, `lib/publishedView.ts`, `lib/downloadName.ts`, `lib/disksRepository.ts`, `lib/fileStore.ts`, `lib/response.ts`, `modules/sharing.ts`, `modules/shared.ts` (read route), `app.ts`, fakes, `template.yaml` (parameter), `env.json.example`, `deletingMatrix.test.ts` | Backend tests and typecheck green | "Phase 5: sharing routes and published view" |
| 2. Recipient download and file name | `lib/objectStore.ts`, `lib/fileConstants.ts`, `modules/shared.ts` (download route), `scripts/phase5-journey.sh` | Journey script passes against local stack with the user's SAM Local | "Phase 5: Keep this download and journey script" |
| 3. Frontend API, Share dialog, My Disks | `api/sharing.ts`, `api/client.ts` typing, `lib/useSharing.ts`, `ShareDialog`, `SharePanel`, `NewLinkDialog`, `MyDisks.tsx`, `disksSlice.ts`, `errorMessages.ts`, `MyDisks.a11y.test.tsx` | Frontend tests, typecheck, axe | "Phase 5: Share dialog and My Disks status" |
| 4. Presentational seam | `SleeveView`, `CrtReadingView`, `DeskSurface`, optional props on `Polaroid`, `Letter`, `Tag`, `ItemModal`, `Crt`, `Screen`; wrappers in the three Phase 4 screens | **All 386 existing tests pass unchanged** | "Phase 5: extract presentational views" |
| 5. Recipient flow | `sharingToken.ts`, `recipientStore.ts`, `api/shared.ts`, `routes.ts`, `Router.tsx`, recipient screens, `KeepButton`, `keepLetter`, `crtText`, `index.html` meta tags | Tests, axe, then the browser smoke check on `/d#s=...` | "Phase 5: recipient flow" |
| 6. Creator preview | `PreviewBanner`, `/disks/:diskId/preview`, Desk "Preview" button, `uiSlice` focus flag | Tests, axe | "Phase 5: creator preview" |
| 7. Optional Send step | Only if the user chooses it (Decision 11 B) | — | — |
| 8. Browser smoke and manual checklist | `docs/a11y-manual-checklist.md`, build journal | Smoke notes recorded | "Phase 5: smoke check and checklist" |

## Backend and Template Changes: What and Why

For approval before any implementation. Nothing here has been done.

**New backend files**

- `lib/shareTokens.ts`: builds the share token from a server secret (HMAC), hashes it, checks its format and compares keys in constant time. Reads the secret from the environment and refuses to run without it.
- `lib/publishedView.ts`: the rule for which files a recipient may see, their order, and the safe public shape. Used by both the recipient route and the creator preview.
- `lib/downloadName.ts`: turns a file name into one that is safe in a download header.
- `modules/sharing.ts`: the creator's four routes (read state, turn on or off, make a new link, preview).
- `modules/shared.ts`: the recipient's two routes (read the disk, download one photo).

**Changed backend files**

- `app.ts`: six new entries in `routes`.
- `lib/disksRepository.ts`: three new methods and one new optional attribute (`shareCounter`). Existing methods are untouched.
- `lib/fileStore.ts`: two new read methods. Existing methods are untouched.
- `lib/objectStore.ts`: `createDownloadUrl` accepts two optional inputs. Without them it behaves as today.
- `lib/fileConstants.ts`: one new constant (60 seconds).
- `lib/response.ts`: one small shared helper that adds `Cache-Control: no-store`.
- `lib/auth.ts`: exports the existing header-reading helper so the recipient routes can read their Bearer token the same way. No behavior change.
- Tests and fakes as listed in Testing Strategy. `deletingMatrix.test.ts` gets the new routes. `objectStore.test.ts` keeps its existing assertions.

**The one template change**

`backend/template.yaml` gets a parameter `ShareTokenSecret` (`Type: String`, `NoEcho: true`, `Default: ""`) and one line in `Globals.Function.Environment.Variables`: `SHARE_TOKEN_SECRET: !Ref ShareTokenSecret`. `NoEcho` hides the value in the CloudFormation console and CLI output. The declaration in `Globals` is also what lets `sam local start-api --env-vars env.json` override it (SAM ignores undeclared variable names, as the existing comments in the file note). No table, index, bucket, CORS, IAM or API Gateway change. The empty default means `sam build` and local runs still work; a Lambda with an empty or short secret refuses sharing requests instead of working with a weak key.

`backend/env.json.example` gets `"SHARE_TOKEN_SECRET": "<at least 64 hex characters; generate with: openssl rand -hex 32>"`. The user's local `backend/env.json` (git-ignored) gets a real value. The secret is read as 32 bytes of hex.

**What does not change:** `GSI2` (already in the template and local table script), Lambda permissions, the `/{proxy+}` route, CORS (the Bearer header and `GET`, `POST`, `PUT` are already allowed), the S3 bucket and its CORS and lifecycle rules, the delete sweep, Save, and all Phase 2 to 4 behavior.

## Requirements Traceability

| Requirement | Covered by |
|---|---|
| 1 Sharing state and link creation | `modules/sharing.ts`, `lib/shareTokens.ts`, repository methods; Properties 4, 9; probe example tests |
| 2 Share dialog | `ShareDialog`, `SharePanel`, `NewLinkDialog`, `useSharing`, `errorMessages` |
| 3 Server-enforced revocation | Access function in `publishedView.ts`, download re-check; Properties 4, 5 |
| 4 Published view | `readPublishedSnapshot`, `isInPublishedView`, `orderPublishedFiles`; Properties 1, 2, 3, 7, 10 |
| 5 Recipient route, token handling, isolation | `sharingToken.ts`, `recipientStore`, `api/shared.ts`, `index.html` meta tag, `noindex`; Property 8 |
| 6 Recipient Sleeve | `SleeveView`, `RecipientSleeve` |
| 7 Recipient CRT reading | `CrtReadingView`, `RecipientReading`, `crtText` |
| 8 Recipient desk | `RecipientDesk`, `DeskSurface`, `RecipientBar`; Property 12 |
| 9 Opened-item modal | `ItemModal` (`closeLabel`, `footer`) |
| 10 Keep this | `KeepButton`, `keepLetter`, `modules/shared.ts` download, `downloadName.ts`; Property 11 |
| 11 Link unavailable | `LinkUnavailable` |
| 12 Creator preview | `PreviewBanner`, preview route, Desk Preview button |
| 13 My Disks status and entry | `MyDisks.tsx` Share button and status lines, `disksSlice.patchDisk` |
| 14 Security, privacy, limits | `shareTokens.ts`, generic recipient errors, no writes in recipient ops, logging rules |
| 15 Accessibility, motion, design | All new components; axe, keyboard, reduced-motion tests; manual checklist |
| 16 Reuse and data-source seam | "Presentational extraction"; the three test updates |
| 17 Testing and gates | Testing Strategy; `phase5-journey.sh`; browser smoke |

## Remaining Blockers and Decisions Needing Approval

### Decisions this design assumes (all pending user approval)

Decisions 1 to 8 and 10 to 13 are assumed at their recommended option as listed in the table at the top. Decision 9 is already settled. No decision has been answered by the user.

### New issues found while reading the code

1. **Wording of Requirements 1.3 and 14.1.** They say the token comes from `crypto.randomBytes`. With a derived token the 256 bits are HMAC output, keyed by a secret that does come from `crypto.randomBytes(32)`. The exact places and proposed replacement text are listed in "Requirements wording to update (not edited yet)" below. Nothing in requirements.md has been edited.
2. **A changed secret breaks the displayed link. Proposed handling, needs your OK.** If `SHARE_TOKEN_SECRET` differs from the value used when a link was made (for example a local `env.json` edit), the Backend would rebuild a different token than the one that was sent. Recipients holding the old link still work, because the stored `GSI2PK` still equals the hash of the token they hold (the secret is only needed to re-display a link, not to verify one). Proposed handling, in plain words:
   - `needsNewLink` is computed on every read and never stored. The Backend derives T from the current secret, the `diskId` and `shareCounter`, hashes it, and compares with the stored `GSI2PK`. Equal: `needsNewLink: false` and the link is returned. Different: `needsNewLink: true`, no link is returned (never a wrong link), and the `linkReady` probe is skipped (`linkReady: false`).
   - The Share dialog shows "This link can't be shown any more. Make a new link to get one you can copy.", disables "Copy link", keeps the switch available, and offers "Make a new link" as the repair. This works with sharing on or off, and a disk that was off stays off.
   - "Make a new link" is the same conditional UpdateItem as regeneration, with the new `GSI2PK` computed from the current secret, so the stored hash and the derivation match again. The old token is then refused.
   - Example: (1) secret A, link L1 made. (2) The secret is changed to B. (3) A read answers `needsNewLink: true` and no link, while L1 still opens the disk for people who have it. (4) The creator chooses "Make a new link". (5) The next read answers `needsNewLink: false` with L2; L2 opens the disk and L1 is refused.
   - Full detail: "Secret rotation and `needsNewLink`" and the `sharing.needsNewLink.test.ts` test. This adds a `needsNewLink` field to `SharingState` and a requirements change (proposed criteria 1.16 and 2.20, below).
3. **`NoEcho` hides the secret in CloudFormation output but the value is still in the Lambda's environment variables**, readable by anyone with `lambda:GetFunctionConfiguration`. That is acceptable for a hackathon; Secrets Manager would cost money and add a call per cold start. Also unverified: whether `sam local` accepts `NoEcho` parameters with an empty default (expected yes, to be checked in step 1). Adding `MinLength` or `AllowedPattern` to force a value at deploy time might break `sam local`, so it is left out and enforced in code instead.
4. **The recipient fragment stays in the address bar. Changed per your instruction; confirm with Decision 2.** `readSharingFragment` only reads `#s=<token>` and never removes it, and the token is also held in `recipientStore` (memory), so a reload or reopening the tab from history keeps access. Residual exposure: the token stays visible in the address bar and browser history, and is shared if the person copies the page URL, which already carries the secret by design. The reasons it is otherwise safe are listed under "Sharing token reader".
5. **`no-referrer` and CORS.** A global `no-referrer` meta tag is expected not to change cross-origin API calls (the `Origin` header is still sent for CORS-mode fetches), but this must be confirmed in the browser smoke check for `POST` and `PUT` calls, since Phase 2 to 4 never ran with it.
6. **Preview via forced navigation.** The Desk's "Preview" button skips the unsaved-changes dialog because nothing is lost (edits are already on the server and the unsaved flag stays in the store), but a photo upload in flight is not safe to abandon, so the button is disabled while uploads are pending. Needs a quick yes.
7. **Recipient "off" is distinct, and it applies in the final check too.** A request that sees sharing turned off only in its final check answers 410 `LINK_OFF` (Requirement 4.6(v)), while a stale hash or a Deleting_Marker at that point answers the generic 404. Recorded so nobody files it as a bug.
8. **Existing code assumption: `listWorkingFiles` returns files in key order, not display order.** The creator's order is applied in the browser (`orderDeskItems`). The Backend therefore needs its own copy of the ordering rule (`orderPublishedFiles`), and one test compares it with `orderDeskItems` on a shared example list.
9. **Ordering and counts with many removed items.** The file query returns removed items too, so a disk edited many times has more rows than its 100-item limit. Reads stay well inside the 10-second timeout (see above), but there is no hard cap. Not worth guarding for the MVP.
10. **Cold start and local env.** The recipient path adds no new dependency, so Lambda cold start does not change. SAM Local's first request after `sam build` starts a Docker container and can take several seconds; the journey script uses generous timeouts. `SHARE_TOKEN_SECRET` must be in `backend/env.json` or every creator sharing call returns 500.
11. **CORS and S3.** No change: the API already allows `Authorization`, `Content-Type`, `GET`, `POST`, `PUT`. Preview images and the "Keep this" download are plain image loads and a navigation, which need no S3 CORS. The existing bucket CORS rule stays.
12. **Referrer-Policy and SPA rewrite for Phase 6.** The meta tag covers local use. A `Referrer-Policy` response header and a rewrite of `/d` to `index.html` on Vercel belong to Phase 6.
13. **Known gaps carried over from requirements.md:** no mobile layout and no guided tour (Finding 12), and an already-issued signed URL stays valid until it expires after revocation (60 seconds for downloads, 5 minutes for previews).


### Requirements wording to update (not edited yet)

requirements.md has **not** been edited. The design derives the Sharing_Token with HMAC-SHA256 from a server secret made with `crypto.randomBytes(32)`, so the places below, which describe a random token, need new wording once you approve. Proposed replacement text is given for each.

| Location in requirements.md | Currently says | Proposed replacement |
|---|---|---|
| Glossary, "Sharing_Token" | "A long random secret, independent of the Management_Token, that opens one disk read-only..." | "A long secret, independent of the Management_Token, derived by the Backend as base64url(HMAC-SHA256(server secret, `share:<diskId>:<shareCounter>`)). It opens one disk read-only. Anyone holding it can see the last saved version of that disk. It cannot manage anything. The Backend stores only its hash and the counter, never the token." |
| Requirement 1.3 | "create a Sharing_Token from at least 32 bytes of cryptographically secure randomness, independent of the Management_Token..." | "WHEN sharing is turned on for a disk that has no Sharing_Token, THE Backend SHALL derive the Sharing_Token as base64url(HMAC-SHA256(server secret, `share:<diskId>:<shareCounter>`)) with `shareCounter` starting at 1, where the server secret is at least 32 bytes generated with `crypto.randomBytes(32)`, and SHALL store `shareCounter` and `GSI2PK = SHARE#<Sharing_Token_Hash>` and never the token itself." |
| Requirement 14.1 | "create each Sharing_Token from `crypto.randomBytes` with at least 32 bytes (256 bits), and store only its SHA-256 hash for lookup..." | "THE Backend SHALL create each Sharing_Token with at least 256 bits that cannot be guessed without the server secret (a secret of at least 32 bytes from `crypto.randomBytes(32)`), and SHALL store only the token's SHA-256 hash and the `shareCounter`." |
| Open Decision 1, bullet "Wording note for the user to approve" | Says 1.3 and 14.1 would be read as "at least 256 bits and unguessable". | Becomes obsolete once 1.3 and 14.1 are edited. Delete the bullet. |
| Requirement 1.13 | "...replace `GSI2PK` with the hash of a new Sharing_Token so the old Share_Link stops working at once." | Add: "...by incrementing `shareCounter` and deriving the new Sharing_Token from the incremented counter, in one conditional write that requires the expected counter." |
| Requirement 5.2 | "...keep it in memory only for the lifetime of the page, and SHALL NOT write it to `localStorage`, `sessionStorage`, IndexedDB or a cookie." | Add: "The Sharing_Token MAY remain in the address bar fragment (`#s=`), and the Desk_App SHALL NOT remove it. It SHALL NOT be written to any browser storage." |

Proposed new criteria (not edited, not numbered in the file yet):

- **1.16 (computed `needsNewLink`).** "WHEN the Sharing_State is read or changed, THE Backend SHALL compute `needsNewLink` by deriving the Sharing_Token from the current server secret, the `diskId` and the stored `shareCounter`, hashing it, and comparing the hash with the stored `GSI2PK`. IF they are equal, THEN THE Backend SHALL return `needsNewLink: false` and, while sharing is on, the Share_Link. IF they differ, THEN THE Backend SHALL return `needsNewLink: true`, SHALL return no Share_Link, SHALL skip the `linkReady` probe and return `linkReady: false`, and SHALL NOT store `needsNewLink`. A Sharing_Token that matches the stored `GSI2PK` SHALL keep opening the disk regardless of `needsNewLink`."
- **2.20 (Share dialog and `needsNewLink`).** "WHILE `needsNewLink` is true, THE Share dialog SHALL replace the link field with the text 'This link can't be shown any more. Make a new link to get one you can copy.', disable 'Copy link', keep the sharing switch available, announce the notice through a polite `role="status"` Live_Region, and offer 'Make a new link' as the repair action, whether sharing is on or off. WHEN sharing is off, THE Share dialog SHALL stay off after the repair and SHALL say that turning sharing on shows the new link. The 'Make a new link' confirmation SHALL say that the old link stops working."

Requirements 3.2 and 4.2 already cover why the old link is refused after the repair, so they need no change.
