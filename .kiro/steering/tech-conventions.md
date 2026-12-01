---
inclusion: always
---

# Floppygram — Technical Conventions

## Tech Stack

**Frontend:** React + TypeScript (strict) + Vite, hosted on AWS Amplify Hosting (Gen 3; Vercel is the documented fallback)
**Backend:** AWS SAM — API Gateway (REST) + Lambda (single function, internal modules) + DynamoDB + S3 (private bucket)

## Frontend Libraries

- **Zustand** for state management — lightweight, no additional libraries without a clear need
- **Tailwind CSS v4** for styling, matching the approved design reference in `docs/design/`
- No window-management library for the MVP. `react-rnd` is deferred; it may return only for the stretch goal of draggable desk objects, which must keep a keyboard equivalent
- Essential interactions must remain keyboard-accessible (accessibility is non-negotiable)

## Data Model (DynamoDB — Single Table)

### Items

**Disk item** — one per disk:
- `PK`: `DISK#<diskId>`, `SK`: `METADATA`
- `GSI1PK`: `MGMT#<managementTokenHash>` — enables "list creator's disks" via management token
- `GSI2PK`: `SHARE#<sharingTokenHash>` — enables "get disk by sharing token"
- Attributes: `diskId`, `name`, `creatorLabel`, `colors`, `labelStyle`, `publishedGeneration` (integer, starts at 0), `pendingUploadCount` (integer, default 0), `savedAt`, `sharingEnabled`, `totalWorkingSize`, `totalPublishedSize`, `createdAt`
- `name`, `creatorLabel`, `colors`, `labelStyle` are the **published** values (what recipients see). `draft` is a map holding the same four fields as the **working** values the creator edits. Edits write only `draft`; Save copies `draft` into the published fields.

**Identity item** — one per management identity, keyed directly in the main table so authentication is a strongly consistent `GetItem` (GSI reads are eventually consistent):
- `PK`: `OWNER#<managementTokenHash>`, `SK`: `METADATA`
- Attributes: `createdAt` only. No GSI keys. Written together with a creator's first disk in one `TransactWriteItems`.

**File item** — one per file/note/link, stored separately (never embedded in disk item):
- `PK`: `DISK#<diskId>`, `SK`: `FILE#<fileId>`
- `type`: `photo` | `note` | `link`
- `addedInGeneration`: generation in which this item entered the working state
- `removedInGeneration`: generation in which the creator removed or replaced it (null if active)
- `uploadStatus` (photos only): `pending` | `committed`
- `s3Key` (photos only): `uploads/pending/<diskId>/<fileId>` while pending, `uploads/committed/<diskId>/<fileId>` once confirmed
- Notes store text content directly in the item. Links store URL and display label directly.

### Working vs. Published State

**Creator sees:** file items where `removedInGeneration IS NULL` AND `uploadStatus != 'pending'`

**Recipients see:** file items where `addedInGeneration <= publishedGeneration` AND (`removedInGeneration IS NULL` OR `removedInGeneration > publishedGeneration`)

**On Save:** single conditional `UpdateItem` on the disk item — no file items are updated.

Condition: `publishedGeneration = :expected AND pendingUploadCount = 0`
Effect: `publishedGeneration += 1`, `savedAt = now`, and the `draft` fields are copied into the published fields (`name`, `creatorLabel`, `colors`, `labelStyle`) in the same update.

If the condition fails, Save returns 409:
- `publishedGeneration != :expected` → stale client; creator must reload
- `pendingUploadCount != 0` → uploads still in flight (also blocked in the UI)

This is a stale-write guard, not a concurrency coordination system. Only one creator session is expected to modify a disk at a time.

### Note and Link Edits (Non-Destructive)

Editing a note or link does not overwrite the existing item. Instead:
1. Old item: set `removedInGeneration = publishedGeneration + 1`
2. New item: written with updated content and `addedInGeneration = publishedGeneration + 1`

Recipients see the old item until Save. After Save the generation filter switches them to the new item. Logic is identical to adds and removes — no special cases.

### Upload Confirmation Sequence

The confirmation sequence is ordered so the system is never in an inconsistent state at any step boundary:

1. **S3 CopyObject:** `uploads/pending/<diskId>/<fileId>` → `uploads/committed/<diskId>/<fileId>`
2. **DynamoDB UpdateItem:** set `uploadStatus = committed`, update `s3Key` to the committed path, decrement `pendingUploadCount` by 1 — conditional on `uploadStatus = 'pending'` (see idempotency below)
3. **S3 DeleteObject:** remove `uploads/pending/<diskId>/<fileId>`

After step 2 completes, the file item points to the committed object and `pendingUploadCount` is decremented. The pending object's deletion in step 3 has no correctness consequence — if it fails or is skipped, the 7-day lifecycle rule cleans it up. DynamoDB is the source of truth; S3 is the object store.

**Idempotency of step 2:** The `UpdateItem` carries the condition `uploadStatus = 'pending'`. On a retry, if step 2 already succeeded, `uploadStatus` is now `'committed'` and the condition fails — the update is skipped and `pendingUploadCount` is not decremented again. The backend treats this conditional failure as success (the file is already committed). This prevents double-decrementing `pendingUploadCount` on retry.

**If confirmation fails and the client never retries:** The file item stays `pending`, `pendingUploadCount` remains elevated (blocking Save), and the committed S3 object becomes unreferenced. The pending object expires via the lifecycle rule. The committed orphan is an accepted MVP limitation — tolerable at hackathon scale.

### S3 Object Lifecycle

**Two prefixes — separated by physical location, not DynamoDB state:**
- `uploads/pending/<diskId>/<fileId>` — where every upload lands initially
- `uploads/committed/<diskId>/<fileId>` — where photos live after confirmed

**S3 lifecycle rule:** 7-day expiration on `uploads/pending/` prefix only. No lifecycle rule on `uploads/committed/`.

| Scenario | S3 outcome |
|----------|------------|
| Upload abandoned (tab closed before confirmation) | `pending/` object expires after 7 days |
| Upload confirmed, file later removed from working state | Object stays at `committed/`; swept on disk deletion |
| File present in a saved version | Object stays at `committed/`; swept on disk deletion |
| Disk deleted by creator | Backend `DeleteObjects` sweeps all `s3Key` values from all file items for that disk |

No cleanup Lambda. Committed objects are protected by physical prefix, not DynamoDB status.

## Repository Structure

```
floppygram/
├── .kiro/          # Kiro steering docs and specs
├── frontend/       # React + Vite app
├── backend/        # AWS SAM project (template.yaml + Lambda source)
└── README.md
```

One initial development deployment. No separate production environment initially.

## Coding Conventions

- TypeScript strict mode throughout
- Functional React components with hooks
- Backend: single Lambda handler routes to internal modules by API path and method — no microservices
- Isolate AWS-specific integrations behind interfaces so they can be tested or replaced
- No premature abstractions — YAGNI
- Do not implement deferred features without explicit approval

## Local Development

- **Frontend:** `npm run dev` (Vite dev server)
- **Backend:** `sam local start-api` with DynamoDB Local for offline development
- Isolate AWS-specific code so it can be mocked or replaced in tests

## Testing Approach

Lightweight — this is a hackathon:
- Critical user journey checks where practical
- Keyboard and focus testing
- Screen-reader checks for essential workflows
- Final smoke testing
- Testing integrated into implementation, not a separate phase
