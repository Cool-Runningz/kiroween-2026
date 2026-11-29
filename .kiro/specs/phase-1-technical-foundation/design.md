# Design Document: Phase 1 — Technical Foundation

## Overview

Phase 1 scaffolds the complete Floppygram technical stack and validates the frontend → API Gateway → Lambda path end-to-end. No product features are built. The only functional endpoint is `GET /health`. Phase 1 is complete when a browser running the Vite dev server can call the deployed AWS API via API Gateway, receive a `200 OK` with the expected JSON shape, and display the result — and when the same flow works against the local SAM + DynamoDB Local environment. DynamoDB and S3 are provisioned as part of Phase 1 infrastructure but application-level connectivity to them is validated in Phase 2 (DynamoDB) and Phase 3 (S3).

This document covers repository structure, infrastructure-as-code decisions, the Lambda routing pattern, the API contract, local development setup, deployment, and the specific checks that confirm Phase 1 is done.

---

## Architecture

```mermaid
graph TD
    Browser["Browser\n(localhost:5173 / Vercel)"]
    APIGW["API Gateway\n(REST API)"]
    Lambda["Lambda\napp.ts — single function"]
    DynamoDB["DynamoDB\nSingle table"]
    S3["S3\nPrivate bucket"]

    Browser -->|"HTTPS REST calls"| APIGW
    APIGW -->|"Proxy event"| Lambda
    Lambda -->|"DocumentClient"| DynamoDB
    Lambda -->|"S3Client"| S3
```

**Data flow for `GET /health` (Phase 1 only):**

```mermaid
sequenceDiagram
    participant B as Browser
    participant AG as API Gateway
    participant L as Lambda (app.ts)
    participant H as health module

    B->>AG: GET /health
    AG->>L: APIGatewayProxyEvent { httpMethod: GET, path: /health }
    L->>H: dispatch to healthHandler()
    H-->>L: { status: "ok", timestamp: "..." }
    L-->>AG: 200 { status, timestamp, version }
    AG-->>B: 200 JSON
```

**All other paths in Phase 1:** Lambda returns `404 { error: "Not found" }` via the router's fallthrough case.

---

## Repository and Project Structure

```
floppygram/
├── .kiro/
│   ├── steering/
│   └── specs/
├── frontend/
│   ├── index.html
│   ├── vite.config.ts
│   ├── tsconfig.json
│   ├── tsconfig.node.json
│   ├── package.json
│   ├── public/
│   └── src/
│       ├── main.tsx
│       ├── App.tsx
│       ├── api/
│       │   └── client.ts          # Base fetch wrapper; GET /health call
│       ├── store/
│       │   └── index.ts           # Zustand store (empty placeholder in Phase 1)
│       └── components/
│           └── HealthCheck.tsx    # Displays /health result — Phase 1 only
├── backend/
│   ├── template.yaml              # SAM template — all AWS infrastructure
│   ├── samconfig.toml             # Deployment defaults (stack name, region, S3 bucket)
│   ├── env.json.example           # Template for local env var overrides (commit this)
│   ├── package.json               # Root backend deps (aws-sdk v3, dev deps)
│   ├── tsconfig.json
│   ├── scripts/
│   │   └── create-local-table.mjs # Creates the table on DynamoDB Local (AWS SDK)
│   ├── events/                    # JSON test events for `sam local invoke`
│   └── src/
│       ├── app.ts                 # Lambda handler — parses event, routes to modules
│       ├── modules/
│       │   └── health.ts          # GET /health implementation
│       └── lib/
│           ├── response.ts        # Builds APIGatewayProxyResult with CORS headers
│           ├── db.ts              # DynamoDBDocumentClient factory (respects DYNAMODB_ENDPOINT)
│           ├── s3.ts              # S3Client factory (placeholder in Phase 1)
│           ├── tokens.ts          # Token generation/hashing utilities (placeholder)
│           └── validation.ts      # Input validation helpers (placeholder)
└── README.md
```

**Key structural decisions:**

- `lib/` isolates every AWS SDK call. `app.ts` and all module files import from `lib/` only — never directly from `@aws-sdk/*`. This makes modules testable without AWS credentials.
- `modules/` contains one file per logical domain (health, disks, files, shares in later phases). Each file exports named handler functions; `app.ts` imports and dispatches to them.
- Frontend `api/client.ts` reads `VITE_API_BASE_URL` from environment. `.env.development` points to `http://127.0.0.1:3000`; a future `.env.production` points to the deployed API Gateway URL.

---

## Infrastructure as Code — `template.yaml`

The SAM template defines all AWS resources. Key sections and decisions are explained below. The full file is generated during implementation; this section captures the decisions that must be reflected in it.

### Transform and Globals

```yaml
Transform: AWS::Serverless-2016-10-31

Globals:
  Function:
    Runtime: nodejs24.x
    Architectures: [arm64]          # Graviton2 — lower Lambda cost
    Environment:
      Variables:
        TABLE_NAME: !Ref FloppygramTable
        BUCKET_NAME: !Ref FloppygramBucket
        ALLOWED_ORIGIN: !Ref AllowedOrigin
        DYNAMODB_ENDPOINT: !Ref DynamoDbEndpoint   # Empty when deployed; overridden by env.json for SAM Local

Parameters:
  AllowedOrigin:
    Type: String
    Default: http://localhost:5173   # Local development default; override with the Vercel domain at deploy time
    Description: Origin allowed in CORS responses (API Gateway and Lambda) — local development default; override with the Vercel domain at deploy time
  DynamoDbEndpoint:
    Type: String
    Default: ""
    Description: DynamoDB endpoint override for local development only. Leave empty when deployed.
```

**Why `DYNAMODB_ENDPOINT` is declared in the template:** `sam local start-api --env-vars env.json` only overrides environment variables the template already declares, and silently ignores any others. The variable is therefore declared here from the `DynamoDbEndpoint` parameter, whose default is an empty string. Deployed stacks leave it empty, and `db.ts` treats an empty value as unset, so the Lambda uses the standard regional DynamoDB endpoint. SAM Local sets it to `http://host.docker.internal:8000` through `env.json`. This was found and added during Phase 2, when the first database call from SAM Local failed.

`arm64` is chosen for cost efficiency (20% cheaper than x86 at the same memory). Node.js 24 is the current LTS runtime.

### Lambda Function

```yaml
FloppygramFunction:
  Type: AWS::Serverless::Function
  Properties:
    Handler: app.handler
    CodeUri: .
    MemorySize: 256
    Timeout: 10
    Policies:
      - DynamoDBCrudPolicy:
          TableName: !Ref FloppygramTable
      - S3CrudPolicy:
          BucketName: !Ref FloppygramBucket
      - Version: "2012-10-17"
        Statement:
          - Effect: Allow
            Action:
              - logs:CreateLogGroup
              - logs:CreateLogStream
              - logs:PutLogEvents
            Resource: !Sub "arn:aws:logs:${AWS::Region}:${AWS::AccountId}:log-group:/aws/lambda/*"
    Events:
      ProxyAny:
        Type: Api
        Properties:
          RestApiId: !Ref FloppygramApi
          Path: /{proxy+}
          Method: ANY
      Root:
        Type: Api
        Properties:
          RestApiId: !Ref FloppygramApi
          Path: /
          Method: ANY
  Metadata:
    BuildMethod: esbuild
    BuildProperties:
      Minify: false
      Target: es2020
      Sourcemap: true
      EntryPoints:
        - src/app.ts
```

SAM's esbuild build writes the bundle to `app.js` at the root of the build artifact, so the handler path has no `src/` prefix.

**IAM scope:** `DynamoDBCrudPolicy` and `S3CrudPolicy` are SAM policy templates that expand to least-privilege statements scoped to the specific table and bucket ARNs — no wildcard actions or resources on those services. The CloudWatch Logs policy uses a wildcard on the log-group suffix (`/aws/lambda/*`) because the per-function log group name is only known after first invocation; this is standard practice for SAM/Lambda deployments and is acceptable.

**Routing:** `/{proxy+}` catches all paths and methods. `app.ts` does the routing internally — API Gateway is a dumb proxy. This matches the steering doc requirement for a single-function backend.

### API Gateway

```yaml
FloppygramApi:
  Type: AWS::Serverless::Api
  Properties:
    StageName: prod
    Cors:
      AllowMethods: "'GET,POST,PUT,DELETE,OPTIONS'"
      AllowHeaders: "'Content-Type,Authorization'"
      AllowOrigin: !Sub "'${AllowedOrigin}'"
      MaxAge: "'600'"
```

**CORS note:** Both the API Gateway-level `Cors.AllowOrigin` and the Lambda-level `ALLOWED_ORIGIN` env var are driven by the single `AllowedOrigin` stack parameter, so they cannot drift. The default (`http://localhost:5173`) supports the full local stack (Vite dev server calling SAM local). Deployed environments pass the Vercel domain as a parameter override.

> **Unresolved:** The Vercel domain is unknown until Phase 6. Until then, deploy with the localhost default for validation from a local browser, and once the domain is known, redeploy with `AllowedOrigin` overridden — no template edits required.

### DynamoDB Table

```yaml
FloppygramTable:
  Type: AWS::DynamoDB::Table
  Properties:
    BillingMode: PAY_PER_REQUEST
    AttributeDefinitions:
      - AttributeName: PK
        AttributeType: S
      - AttributeName: SK
        AttributeType: S
      - AttributeName: GSI1PK
        AttributeType: S
      - AttributeName: GSI2PK
        AttributeType: S
    KeySchema:
      - AttributeName: PK
        KeyType: HASH
      - AttributeName: SK
        KeyType: RANGE
    GlobalSecondaryIndexes:
      - IndexName: GSI1
        KeySchema:
          - AttributeName: GSI1PK
            KeyType: HASH
        Projection:
          ProjectionType: ALL
      - IndexName: GSI2
        KeySchema:
          - AttributeName: GSI2PK
            KeyType: HASH
        Projection:
          ProjectionType: ALL
    PointInTimeRecoverySpecification:
      PointInTimeRecoveryEnabled: false   # Disabled — cost saving for hackathon
```

**GSI design:**
- `GSI1` on `GSI1PK` enables `ListMyDisks` — query `MGMT#<managementTokenHash>` to find all disks owned by a creator.
- `GSI2` on `GSI2PK` enables `GetDiskByShareLink` — query `SHARE#<sharingTokenHash>` to look up a disk from a sharing URL.
- Both GSIs project `ALL` attributes. At hackathon scale this is simpler than managing projected attribute sets.

No data is written in Phase 1. The table is created and validated empty.

### S3 Bucket

```yaml
FloppygramBucket:
  Type: AWS::S3::Bucket
  Properties:
    PublicAccessBlockConfiguration:
      BlockPublicAcls: true
      BlockPublicPolicy: true
      IgnorePublicAcls: true
      RestrictPublicBuckets: true
    CorsConfiguration:
      CorsRules:
        - AllowedOrigins:
            - "https://your-app.vercel.app"   # PLACEHOLDER
            - "http://localhost:5173"
          AllowedMethods: [GET, PUT, POST, DELETE, HEAD]
          AllowedHeaders: ["*"]
          MaxAge: 3000
    LifecycleConfiguration:
      Rules:
        - Id: ExpirePendingUploads
          Status: Enabled
          Prefix: "uploads/pending/"
          ExpirationInDays: 7
```

The bucket has no `VersioningConfiguration`, so versioning is never enabled. `Suspended` is not used because it is a separate state that only applies to buckets that previously had versioning enabled.

**Bucket CORS** includes `localhost:5173` explicitly for local development (browser uploads in Phase 3+). The `uploads/pending/` lifecycle rule is defined now so the infrastructure is correct from the start, even though no uploads happen in Phase 1.

---

## API Contract

### `GET /health`

**Request:** No headers, no body, no query parameters required.

**Success response — `200 OK`:**

```json
{
  "status": "ok",
  "timestamp": "2026-10-31T12:00:00.000Z",
  "version": "1.0.0"
}
```

| Field | Type | Description |
|-------|------|-------------|
| `status` | `"ok"` | Literal string — always `"ok"` on success |
| `timestamp` | ISO 8601 string | Server time at response generation |
| `version` | Semver string | Application version from package.json |

**Error response format (all endpoints, Phase 2+):**

```json
{
  "error": "Human-readable message",
  "code": "MACHINE_READABLE_CODE"
}
```

HTTP status codes used throughout:

| Status | Meaning |
|--------|---------|
| 200 | Success |
| 400 | Client error (validation failure, malformed request) |
| 404 | Route not found or resource not found |
| 409 | Conflict (stale write guard, e.g., save with wrong generation) |
| 500 | Unexpected server error |

The `code` field on error responses is a stable machine-readable identifier (e.g., `NOT_FOUND`, `VALIDATION_ERROR`, `STALE_WRITE`). It is established now so Phase 2+ clients can branch on it programmatically.

---

## Lambda Routing Structure

### `src/app.ts` — Handler and Router

```typescript
import { APIGatewayProxyEvent, APIGatewayProxyResult } from "aws-lambda";
import { healthHandler } from "./modules/health";
import { notFound, serverError } from "./lib/response";

type RouteHandler = (event: APIGatewayProxyEvent) => Promise<APIGatewayProxyResult>;

interface Route {
  method: string;
  path: string;
  handler: RouteHandler;
}

const routes: Route[] = [
  { method: "GET", path: "/health", handler: healthHandler },
  // Phase 2+: add routes here
  // { method: "POST", path: "/disks", handler: createDiskHandler },
];

export const handler = async (
  event: APIGatewayProxyEvent
): Promise<APIGatewayProxyResult> => {
  const { httpMethod, path } = event;

  const route = routes.find(
    (r) => r.method === httpMethod && r.path === path
  );

  if (!route) {
    return notFound();
  }

  try {
    return await route.handler(event);
  } catch (err) {
    console.error("Unhandled error in handler:", err);
    return serverError();
  }
};
```

**Routing invariants:**
- Every path through `handler` returns a `APIGatewayProxyResult` with a numeric `statusCode` and a `string` body.
- Unknown method/path combinations always return `404`.
- Route matching is exact (no path parameters in Phase 1; parameterized routes added in Phase 2 with a path pattern matcher).

**Adding a Phase 2+ route:** import the handler from its module file and add one entry to the `routes` array. No changes to the router logic itself.

### `src/lib/response.ts` — Response Builder

```typescript
const CORS_HEADERS = {
  // ALLOWED_ORIGIN must be set explicitly in all deployed environments (see template.yaml Globals).
  // "*" is a development-only fallback for local convenience and must never reach a deployed stack.
  "Access-Control-Allow-Origin": process.env.ALLOWED_ORIGIN ?? "*",
  "Access-Control-Allow-Headers": "Content-Type,Authorization",
  "Access-Control-Allow-Methods": "GET,POST,PUT,DELETE,OPTIONS",
};

export function ok(body: unknown): APIGatewayProxyResult {
  return {
    statusCode: 200,
    headers: { "Content-Type": "application/json", ...CORS_HEADERS },
    body: JSON.stringify(body),
  };
}

export function notFound(message = "Not found"): APIGatewayProxyResult {
  return {
    statusCode: 404,
    headers: { "Content-Type": "application/json", ...CORS_HEADERS },
    body: JSON.stringify({ error: message, code: "NOT_FOUND" }),
  };
}

export function serverError(message = "Internal server error"): APIGatewayProxyResult {
  return {
    statusCode: 500,
    headers: { "Content-Type": "application/json", ...CORS_HEADERS },
    body: JSON.stringify({ error: message, code: "INTERNAL_ERROR" }),
  };
}
```

All module handlers import from `lib/response.ts` only. CORS headers are injected once here; they are never duplicated in module files.

### `src/modules/health.ts`

```typescript
import { APIGatewayProxyEvent, APIGatewayProxyResult } from "aws-lambda";
import { ok } from "../lib/response";

export async function healthHandler(
  _event: APIGatewayProxyEvent
): Promise<APIGatewayProxyResult> {
  return ok({
    status: "ok",
    timestamp: new Date().toISOString(),
    version: process.env.APP_VERSION ?? "1.0.0",
  });
}
```

### `src/lib/db.ts` — DynamoDB Client Factory

```typescript
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient } from "@aws-sdk/lib-dynamodb";

let client: DynamoDBDocumentClient | null = null;

export function getDocumentClient(): DynamoDBDocumentClient {
  if (client) return client;

  const ddbClient = new DynamoDBClient(
    process.env.DYNAMODB_ENDPOINT
      ? { endpoint: process.env.DYNAMODB_ENDPOINT }
      : {}
  );

  client = DynamoDBDocumentClient.from(ddbClient, {
    marshallOptions: { removeUndefinedValues: true },
  });

  return client;
}
```

`DYNAMODB_ENDPOINT` is set to `http://host.docker.internal:8000` in `env.json` (passed via `--env-vars`) for SAM local runs, since the Lambda container resolves the host machine via `host.docker.internal`. When deployed to AWS, the variable is an empty string (the `DynamoDbEndpoint` parameter default), `db.ts` treats it as unset, and the client uses the standard regional endpoint. The variable must stay declared in `template.yaml`, or SAM Local ignores the `env.json` value. The module-level singleton avoids re-initializing the client on every warm invocation.

---

## Components and Interfaces

### Frontend — API Client (`src/api/client.ts`)

**Purpose:** Thin wrapper around `fetch` that constructs requests to the backend API, reads `VITE_API_BASE_URL` from environment, and handles JSON parsing and error propagation.

**Interface:**

```typescript
interface ApiClient {
  get<T>(path: string): Promise<T>;
}

interface HealthResponse {
  status: "ok";
  timestamp: string;   // ISO 8601
  version: string;     // semver
}
```

**Responsibilities:**
- Read `VITE_API_BASE_URL` at call time (not module load time) so tests can override it.
- Return parsed JSON on `2xx` responses.
- Throw a typed `ApiError` on non-`2xx` responses, including the HTTP status code and the `code` field from the response body.

---

### Frontend — Zustand Store (`src/store/index.ts`)

**Purpose:** Centralized client state. Empty in Phase 1; the structure is established so Phase 2+ slices have a consistent home.

**Interface:**

```typescript
interface AppStore {
  // Phase 1: no state
  // Phase 2+: disks, activeWindow, uiState, etc.
}
```

**Responsibilities:**
- Export a single `useStore` hook created with Zustand's `create`.
- Phase 1 store body is an empty object — no actions yet.

---

### Backend — Lambda Handler (`src/app.ts`)

**Purpose:** Single Lambda entry point. Receives every API Gateway event, matches the route, and delegates to the appropriate module handler.

**Interface:**

```typescript
// AWS-provided types
type Handler = (event: APIGatewayProxyEvent) => Promise<APIGatewayProxyResult>;

interface Route {
  method: string;   // HTTP method, uppercase
  path: string;     // Exact path string (Phase 1); pattern matching added Phase 2+
  handler: (event: APIGatewayProxyEvent) => Promise<APIGatewayProxyResult>;
}
```

**Responsibilities:**
- Export a `handler` function conforming to the Lambda `Handler` signature.
- Maintain an ordered `routes` array; find first match by `method` + `path`.
- Return `notFound()` from `lib/response.ts` for any unmatched event.
- Never throw — catch unexpected errors and return `serverError()`.

---

### Backend — Response Builder (`src/lib/response.ts`)

**Purpose:** Single source of truth for API response shape and CORS headers. All module handlers use these helpers; none construct `APIGatewayProxyResult` objects directly.

**Interface:**

```typescript
function ok(body: unknown): APIGatewayProxyResult;
function notFound(message?: string): APIGatewayProxyResult;
function badRequest(message: string, code: string): APIGatewayProxyResult;
function conflict(message: string, code: string): APIGatewayProxyResult;
function serverError(message?: string): APIGatewayProxyResult;
```

**Responsibilities:**
- Inject CORS headers (`Access-Control-Allow-Origin`, etc.) on every response.
- Serialize `body` argument to JSON string.
- Include `code` field in all error responses.

---

### Backend — DynamoDB Client Factory (`src/lib/db.ts`)

**Purpose:** Creates and caches a `DynamoDBDocumentClient` singleton, switching between local and AWS endpoints via `DYNAMODB_ENDPOINT`.

**Interface:**

```typescript
function getDocumentClient(): DynamoDBDocumentClient;
```

**Responsibilities:**
- Return a cached instance if one already exists (Lambda warm-start optimization).
- Use `endpoint` option only when `DYNAMODB_ENDPOINT` is set.
- Apply `removeUndefinedValues: true` marshalling option so undefined fields are not written to DynamoDB.

---

### Backend — S3 Client Factory (`src/lib/s3.ts`)

**Purpose:** Creates and caches an `S3Client` singleton. Placeholder in Phase 1; used from Phase 3 onward for presigned URLs and object operations.

**Interface:**

```typescript
function getS3Client(): S3Client;
```

**Responsibilities:**
- Return a cached instance (same warm-start pattern as `db.ts`).
- No local endpoint override — S3 is not mocked locally in Phase 1.

---

## Data Models

Phase 1 creates the DynamoDB table but writes no data. The models below define the item shapes that Phase 2+ will write; they are established here so the table schema (key names, GSI key attributes) is correct from the start.

### Disk Item

Represents one virtual floppy disk created by a user.

```typescript
interface DiskItem {
  // DynamoDB keys
  PK: `DISK#${string}`;          // e.g., "DISK#abc123"
  SK: "METADATA";
  GSI1PK: `MGMT#${string}`;      // e.g., "MGMT#<managementTokenHash>"
  GSI2PK?: `SHARE#${string}`;    // e.g., "SHARE#<sharingTokenHash>" — only when sharing enabled

  // Disk attributes
  diskId: string;                 // UUID v4
  name: string;                   // User-provided disk name
  creatorLabel: string;           // Label displayed on the floppy
  colors: string[];               // Curated palette selection
  labelStyle: string;             // Label template identifier
  publishedGeneration: number;    // Integer; starts at 0, incremented on each Save
  pendingUploadCount: number;     // Count of in-flight photo uploads; Save blocked when > 0
  savedAt?: string;               // ISO 8601; absent until first Save
  sharingEnabled: boolean;
  totalWorkingSize: number;       // Bytes — sum of working-state file sizes
  totalPublishedSize: number;     // Bytes — sum of published-state file sizes
  createdAt: string;              // ISO 8601
}
```

**Validation rules:**
- `publishedGeneration` ≥ 0, integer
- `pendingUploadCount` ≥ 0, integer
- `name` non-empty string
- `totalWorkingSize` ≤ 52,428,800 (50 MB limit)

---

### File Item

Represents one content item (photo, note, or link) on a disk. Stored separately from the Disk item — never embedded.

```typescript
interface FileItemBase {
  PK: `DISK#${string}`;
  SK: `FILE#${string}`;           // e.g., "FILE#<fileId>"
  fileId: string;                 // UUID v4
  diskId: string;
  type: "photo" | "note" | "link";
  addedInGeneration: number;      // Generation in which this item entered working state
  removedInGeneration?: number;   // Generation in which creator removed it; absent if active
}

interface PhotoFileItem extends FileItemBase {
  type: "photo";
  uploadStatus: "pending" | "committed";
  s3Key: string;                  // uploads/pending/<diskId>/<fileId> or uploads/committed/...
  sizeBytes: number;
  mimeType: "image/jpeg" | "image/png" | "image/webp";
}

interface NoteFileItem extends FileItemBase {
  type: "note";
  content: string;                // Text stored directly in the item
}

interface LinkFileItem extends FileItemBase {
  type: "link";
  url: string;
  label: string;
}

type FileItem = PhotoFileItem | NoteFileItem | LinkFileItem;
```

**Visibility rules (enforced by query filters, not table structure):**
- **Creator sees:** `removedInGeneration` is absent AND (`type !== "photo"` OR `uploadStatus === "committed"`)
- **Recipients see:** `addedInGeneration <= disk.publishedGeneration` AND (`removedInGeneration` is absent OR `removedInGeneration > disk.publishedGeneration`)

---

## Error Handling

### Unknown Route

**Condition:** `httpMethod` + `path` combination does not match any entry in the `routes` array.
**Response:** `404 { error: "Not found", code: "NOT_FOUND" }`
**Recovery:** Client should not retry; this is a programming error or a stale bookmark.

### Unhandled Exception in Module Handler

**Condition:** A module handler throws an unexpected error (e.g., AWS SDK connectivity failure, programming bug).
**Response:** `500 { error: "Internal server error", code: "INTERNAL_ERROR" }`
**Recovery:** The Lambda handler wraps every `route.handler(event)` call in a `try/catch`. The error is logged to CloudWatch before the 500 is returned. Never propagate raw exception messages to the client.

### CORS Preflight (`OPTIONS` request)

**Condition:** Browser sends a preflight `OPTIONS` request before a cross-origin call.
**Response:** `200` with CORS headers and empty body. API Gateway handles OPTIONS at the gateway layer when CORS is configured in `template.yaml`; the Lambda handler is not invoked for preflight requests.

---

## Testing Strategy

### Unit Testing Approach

Each module in `src/modules/` and each helper in `src/lib/` is tested in isolation. Tests import the function directly and pass mock `APIGatewayProxyEvent` objects. No AWS credentials or running infrastructure required.

Key unit tests for Phase 1:
- `healthHandler` returns `200` with correct shape on every invocation
- `notFound()` returns `404` with `code: "NOT_FOUND"`
- `handler` dispatches to `healthHandler` for `GET /health`
- `handler` returns `notFound()` for any unregistered path
- `getDocumentClient()` returns the same instance on repeated calls
- `getDocumentClient()` passes `endpoint` option when `DYNAMODB_ENDPOINT` is set

### Integration Testing Approach

After `sam local start-api` is running, an integration smoke test hits `http://127.0.0.1:3000/health` with `curl` or a minimal Node script and asserts the response shape. This is a manual step in the Phase 1 validation checklist, not an automated CI check (consistent with the hackathon testing approach).

---

## Local Development Setup

### Prerequisites

- Node.js 24+ and npm
- AWS SAM CLI (`brew install aws-sam-cli`)
- Docker Desktop (required by SAM CLI for local Lambda emulation and DynamoDB Local)
- No AWS account or credentials are needed for local development. The AWS CLI is only needed later, for deployment.

### Step 1 — Start DynamoDB Local

```bash
docker run --rm -p 8000:8000 amazon/dynamodb-local \
  -jar DynamoDBLocal.jar -sharedDb -inMemory
```

The `-inMemory` flag means data does not persist between restarts — acceptable for development. `-sharedDb` ensures SAM local and any CLI commands share the same in-memory database.

Create the table locally after DynamoDB Local starts, from the `backend/` directory:

```bash
node scripts/create-local-table.mjs
```

`backend/scripts/create-local-table.mjs` is a small Node.js script that uses the `@aws-sdk/client-dynamodb` dependency already in the backend. It targets `http://localhost:8000` by default and uses dummy local credentials and region `us-east-1` when none are set. It creates `FloppygramTable` with the same schema as `template.yaml` (PK/SK, GSI1 on `GSI1PK`, GSI2 on `GSI2PK`, `ALL` projection, `PAY_PER_REQUEST`). If the table already exists, it reports that and exits successfully.

### Step 2 — Start the SAM Local API

Create a `backend/env.json` file (do not commit this file — add it to `.gitignore`):

```json
{
  "FloppygramFunction": {
    "DYNAMODB_ENDPOINT": "http://host.docker.internal:8000",
    "TABLE_NAME": "FloppygramTable",
    "BUCKET_NAME": "floppygram-local-bucket",
    "ALLOWED_ORIGIN": "http://localhost:5173"
  }
}
```

> **Note:** `FloppygramFunction` must match the logical resource name in `template.yaml`. `env.json` contains local-only configuration and should not be committed; commit a `env.json.example` alongside it so other developers know to create it. `ALLOWED_ORIGIN: http://localhost:5173` here matches the `AllowedOrigin` parameter default in `template.yaml`, so the local stack is consistent without any extra configuration.

Then start the local API:

```bash
# From the backend/ directory
sam local start-api --port 3000 --env-vars env.json
```

`host.docker.internal` resolves to the host machine from inside a Docker container (macOS/Windows). On Linux, use `172.17.0.1` or the host's Docker bridge IP.

Confirm it works:

```bash
curl http://127.0.0.1:3000/health
# Expected: {"status":"ok","timestamp":"...","version":"1.0.0"}
```

### Step 3 — Start the Frontend Dev Server

```bash
# From the frontend/ directory
npm run dev
```

Vite serves on `http://localhost:5173`. It reads `VITE_API_BASE_URL` from `.env.development`:

```
VITE_API_BASE_URL=http://127.0.0.1:3000
```

The `HealthCheck` component calls `GET ${VITE_API_BASE_URL}/health` on mount and displays the response. A successful render confirms full local stack connectivity.

### Environment Files

```
frontend/
├── .env.development          # VITE_API_BASE_URL=http://127.0.0.1:3000
└── .env.production           # VITE_API_BASE_URL=https://<deployed-api-id>.execute-api.<region>.amazonaws.com/prod
                              # (filled in after first deploy)

backend/
└── .env.local                # Not committed; used for local overrides if needed
```

`.env.production` is committed after the first successful deployment. `.env.local` files are gitignored.

---

## Deployment

### Pre-Deploy Checklist

1. Set up billing alert: AWS Console → Billing → Free Tier Usage Alerts → enable
2. Create CloudWatch alarm: `EstimatedCharges > 5` USD → SNS email notification
3. Confirm AWS account type (legacy 12-month free tier vs. credit-based plan) at https://aws.amazon.com/free
4. Confirm Node.js 24 / arm64 Lambda is available in target region

### `samconfig.toml`

```toml
version = 0.1

[default.deploy.parameters]
stack_name = "floppygram"
region = "us-east-1"
capabilities = "CAPABILITY_IAM"
resolve_s3 = true
s3_prefix = "floppygram"
confirm_changeset = true
```

`resolve_s3 = true` tells SAM CLI to auto-create an S3 bucket for deployment artifacts — no manual bucket management. `confirm_changeset = true` shows a diff before applying changes.

### First Deploy

```bash
# From the backend/ directory
sam build
sam deploy --guided
```

`--guided` on first run prompts for region, stack name, and parameter values, then writes them to `samconfig.toml`. Subsequent deploys use `sam deploy` (no `--guided`).

After deployment, SAM CLI outputs the API Gateway endpoint URL:

```
Outputs:
  ApiUrl: https://<id>.execute-api.<region>.amazonaws.com/prod
```

Post-deploy steps:

1. Copy `ApiUrl` into `frontend/.env.production` as `VITE_API_BASE_URL`.
2. Once the Vercel domain is known, redeploy with `sam deploy --parameter-overrides AllowedOrigin=https://<vercel-domain>` — this updates both the API Gateway CORS config and the Lambda env var in one change; no template edit is needed.
3. Confirm `GET <ApiUrl>/health` returns `200` with correct JSON.

### Teardown

```bash
sam delete --stack-name floppygram
```

This deletes the CloudFormation stack and all resources it created. The S3 bucket must be emptied first (CloudFormation cannot delete a non-empty bucket by default). Run before closing the AWS account post-hackathon.

---

## Phase 1 Validation Checklist

These checks confirm Phase 1 is complete. All must pass before Phase 2 begins.

> **Scope note:** Phase 1 validates infrastructure provisioning (DynamoDB table and S3 bucket exist and are correctly configured) and the frontend → API Gateway → Lambda smoke test path. Application-level connectivity to DynamoDB is validated in Phase 2; application-level connectivity to S3 is validated in Phase 3.

### Local Environment

- [ ] `docker run amazon/dynamodb-local` starts without error on port 8000
- [ ] `node scripts/create-local-table.mjs` reports that `FloppygramTable` was created (or already exists) on DynamoDB Local
- [ ] `sam build` completes without TypeScript compilation errors
- [ ] `sam local start-api` starts without error on port 3000
- [ ] `curl http://127.0.0.1:3000/health` returns HTTP 200 with `{"status":"ok","timestamp":"...","version":"1.0.0"}`
- [ ] `curl http://127.0.0.1:3000/unknown-path` returns HTTP 404
- [ ] `npm run dev` starts Vite on port 5173
- [ ] Browser at `http://localhost:5173` renders the health check response from local SAM API
- [ ] No TypeScript errors in frontend (`tsc --noEmit` passes)

### AWS Deployment

- [ ] Billing alert (Free Tier Usage) is enabled before first deploy
- [ ] CloudWatch `EstimatedCharges > $5` alarm is active before first deploy
- [ ] `sam deploy` completes without CloudFormation errors
- [ ] CloudFormation stack shows `CREATE_COMPLETE` or `UPDATE_COMPLETE`
- [ ] `GET <ApiUrl>/health` returns HTTP 200 with correct JSON shape
- [ ] `GET <ApiUrl>/unknown-path` returns HTTP 404
- [ ] DynamoDB table `FloppygramTable` exists in AWS Console with GSI1 and GSI2 indexes
- [ ] S3 bucket exists with Block Public Access fully enabled
- [ ] S3 bucket lifecycle rule `ExpirePendingUploads` appears in bucket lifecycle configuration
- [ ] Lambda function appears in AWS Console; test invocation with a `GET /health` event succeeds
- [ ] IAM role review: no wildcard actions; the only wildcard resource is the documented CloudWatch Logs log-group suffix (`/aws/lambda/*`); DynamoDB and S3 permissions are scoped to the specific table and bucket ARNs

### Frontend ↔ Deployed Backend

- [ ] `VITE_API_BASE_URL` in `.env.production` points to deployed API Gateway URL
- [ ] Browser (via Vite dev server in production-env mode, or deployed frontend) calls deployed API and renders `200 ok`
- [ ] No CORS errors in browser console

---

## Dependencies

### Frontend (`frontend/package.json`)

| Package | Version | Purpose |
|---------|---------|---------|
| `react` | ^18 | UI framework |
| `react-dom` | ^18 | DOM renderer |
| `typescript` | ^5 | Type safety |
| `vite` | ^5 | Dev server and bundler |
| `@vitejs/plugin-react` | ^4 | React fast-refresh for Vite |
| `zustand` | ^4 | State management (placeholder in Phase 1) |
| `react-rnd` | ^10 | Window drag/resize (placeholder in Phase 1) |

### Backend (`backend/package.json`)

| Package | Version | Purpose |
|---------|---------|---------|
| `@aws-sdk/client-dynamodb` | ^3 | DynamoDB client |
| `@aws-sdk/lib-dynamodb` | ^3 | DynamoDB DocumentClient |
| `@aws-sdk/client-s3` | ^3 | S3 client (placeholder in Phase 1) |
| `@aws-sdk/s3-request-presigner` | ^3 | Signed URL generation (Phase 3+) |
| `typescript` | ^5 | Type safety |
| `esbuild` | ^0.20 | Bundler (via SAM build) |
| `@types/aws-lambda` | ^8 | Lambda event/result types |

> All `@aws-sdk/client-*` packages are v3 (modular). Do not introduce v2 (`aws-sdk`).

---

## Open Items

| Item | Status | Blocking |
|------|--------|---------|
| Vercel domain for CORS `AllowOrigin` | Unknown until Phase 6 deploy | No — deploy with the localhost:5173 default; override the AllowedOrigin parameter with the Vercel domain at Phase 6 |
| AWS account type (legacy vs. credit-based free tier) | To be confirmed by creator | No — but confirm before first deploy |
| Target AWS region | Not yet set — `us-east-1` assumed | No — update `samconfig.toml` if different |
