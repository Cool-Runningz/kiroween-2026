# Implementation Plan: Phase 1 — Technical Foundation

## Overview

Scaffold the complete Floppygram stack: a backend SAM project (single Lambda handler, `GET /health` route, client factories) and a React + Vite frontend (API client, Zustand placeholder, HealthCheck component). Provision AWS infrastructure via `template.yaml` (API Gateway, Lambda, DynamoDB table, private S3 bucket), set up the local development stack (DynamoDB Local + SAM Local), and validate the full browser → API Gateway → Lambda path locally and deployed. No product features. TypeScript throughout.

## Tasks

- [x] 1. Scaffold backend SAM project structure
  - [x] 1.1 Create backend project files and configuration
    - Create `backend/package.json` with dependencies: `@aws-sdk/client-dynamodb`, `@aws-sdk/lib-dynamodb`, `@aws-sdk/client-s3`, `@aws-sdk/s3-request-presigner`; dev deps: `typescript`, `esbuild`, `@types/aws-lambda`, `vitest`
    - Create `backend/tsconfig.json` (strict mode, `commonjs` module, `es2020` target, outDir `.aws-sam/build` or as appropriate for esbuild builds)
    - Create `backend/src/app.ts`, `backend/src/modules/health.ts`, and `backend/src/lib/` with empty `response.ts`, `db.ts`, `s3.ts`, `tokens.ts`, `validation.ts` placeholder modules
    - Run `npm install` in `backend/`
    - _Requirements: 1.2, 1.4_

- [x] 2. Scaffold frontend Vite + React project
  - [x] 2.1 Create frontend project files
    - Create `frontend/package.json` with `react`, `react-dom`, `zustand`, `react-rnd`; dev deps: `typescript`, `vite`, `@vitejs/plugin-react`, `@types/react`, `@types/react-dom`
    - Create `frontend/vite.config.ts` (React plugin, port 5173), `frontend/tsconfig.json` (strict) and `tsconfig.node.json`, `frontend/index.html`
    - Create `frontend/src/main.tsx` (React root) and minimal `frontend/src/App.tsx`
    - Create `frontend/src/store/index.ts` with an empty Zustand store placeholder (`create` returning an empty object, exported as `useStore`)
    - Create `frontend/.env.development` with `VITE_API_BASE_URL=http://127.0.0.1:3000`
    - Run `npm install` in `frontend/`
    - Verify `tsc --noEmit` passes
    - _Requirements: 1.1, 1.3_

- [x] 3. Define AWS infrastructure in template.yaml
  - [x] 3.1 Create SAM template with parameters and globals
    - `Transform: AWS::Serverless-2016-10-31`
    - `AllowedOrigin` parameter, type String, default `http://localhost:5173`
    - `Globals.Function`: `Runtime: nodejs24.x`, `Architectures: [arm64]`, env vars `TABLE_NAME: !Ref FloppygramTable`, `BUCKET_NAME: !Ref FloppygramBucket`, `ALLOWED_ORIGIN: !Ref AllowedOrigin`
    - _Requirements: 2.1, 2.2, 3.1, 3.7, 3.8, 3.9_

  - [x] 3.2 Define DynamoDB table resource
    - `FloppygramTable`: `PAY_PER_REQUEST`, PK (S, HASH) + SK (S, RANGE), `GSI1` on `GSI1PK`, `GSI2` on `GSI2PK`, both with `ALL` projection, PointInTimeRecovery disabled
    - _Requirements: 4.1, 4.2, 4.3, 4.4, 4.5_

  - [x] 3.3 Define S3 bucket resource
    - `FloppygramBucket`: full Block Public Access, CORS rule (GET/PUT/POST/DELETE/HEAD from `http://localhost:5173` and placeholder Vercel origin), lifecycle rule `ExpirePendingUploads` (7 days, prefix `uploads/pending/`)
    - Do NOT set `VersioningConfiguration` on `FloppygramBucket` at all, so the bucket is unversioned (versioning never enabled). Do not use `Status: Suspended`: Suspended is a different S3 state that only applies to a bucket that previously had versioning enabled. This satisfies Requirement 5.2 and matches design.md.
    - _Requirements: 5.1, 5.2, 5.3, 5.4_

  - [x] 3.4 Define API Gateway resource
    - `AWS::Serverless::Api`, `StageName: prod`, CORS `AllowMethods: "'GET,POST,PUT,DELETE,OPTIONS'"`, `AllowHeaders: "'Content-Type,Authorization'"`, `AllowOrigin: !Sub "'${AllowedOrigin}'"`, `MaxAge: "'600'"`
    - _Requirements: 2.1, 2.3, 2.4, 2.5_

  - [x] 3.5 Define Lambda function resource
    - `FloppygramFunction`: `Handler: app.handler` (esbuild writes the bundle to `app.js` at the build root), `CodeUri: .`, MemorySize 256, Timeout 10, `Policies`: `DynamoDBCrudPolicy` (table-scoped), `S3CrudPolicy` (bucket-scoped), CloudWatch Logs statement limited to `!Sub "arn:aws:logs:${AWS::Region}:${AWS::AccountId}:log-group:/aws/lambda/*"`
    - Events: `ProxyAny` (`/{proxy+}`, ANY) and `Root` (`/`, ANY), both referencing `FloppygramApi`
    - `Metadata.BuildMethod: esbuild`, `BuildProperties`: Minify false, Target es2020, Sourcemap true, EntryPoints `src/app.ts`
    - Add stack `Outputs` entry `ApiUrl` with the API Gateway endpoint URL (`!Sub "https://${FloppygramApi}.execute-api.${AWS::Region}.amazonaws.com/prod/"`)
    - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 3.10, 14.3_

  - [x] 3.6 Create samconfig.toml and env.json.example
    - `samconfig.toml`: `stack_name = "floppygram"`, `region = "us-east-1"`, `capabilities = "CAPABILITY_IAM"`, `resolve_s3 = true`, `confirm_changeset = true`
    - `env.json.example` with `FloppygramFunction` keys: `DYNAMODB_ENDPOINT: "http://host.docker.internal:8000"`, `TABLE_NAME: "FloppygramTable"`, `BUCKET_NAME: "floppygram-local-bucket"`, `ALLOWED_ORIGIN: "http://localhost:5173"`
    - Add `backend/env.json` and `.env.local` patterns to the root `.gitignore`
    - _Requirements: 13.2, 13.4, 14.1_

- [x] 4. Implement backend libraries and routing
  - [x] 4.1 Implement `src/lib/response.ts`
    - `CORS_HEADERS` constant reading `process.env.ALLOWED_ORIGIN ?? "*"` plus `Access-Control-Allow-Headers` and `Access-Control-Allow-Methods`
    - Export `ok(body)`, `notFound(message?)`, `badRequest(message, code)`, `conflict(message, code)`, `serverError(message?)` — each returns `APIGatewayProxyResult` with `Content-Type: application/json`, CORS headers, and a `code` field in error bodies
    - `notFound(message?)` defaults its body to `{ error: "Not found", code: "NOT_FOUND" }` and `serverError(message?)` defaults to `{ error: "Internal server error", code: "INTERNAL_ERROR" }`; callers are never required to supply a code for these two helpers
    - `badRequest(message, code)` and `conflict(message, code)` keep requiring an explicit code
    - Task 6.1 tests call `notFound()` and `serverError()` with no arguments and assert those codes
    - _Requirements: 8.1, 8.2, 8.3, 8.4_

  - [x] 4.2 Implement `src/lib/db.ts` and `src/lib/s3.ts`
    - `db.ts`: `getDocumentClient()` singleton; `DynamoDBClient` with `endpoint` option only when `DYNAMODB_ENDPOINT` is set; `DynamoDBDocumentClient.from` with `removeUndefinedValues: true`
    - `s3.ts`: `getS3Client()` singleton `S3Client` factory (no local endpoint override)
    - Leave `tokens.ts` and `validation.ts` as typed placeholders
    - _Requirements: 9.1, 9.2, 9.3, 9.4, 9.5, 10.1, 10.2_

  - [x] 4.3 Implement `src/modules/health.ts`
    - `healthHandler(_event)` returning `ok({ status: "ok", timestamp: new Date().toISOString(), version: process.env.APP_VERSION ?? "1.0.0" })`
    - _Requirements: 7.1, 7.2, 7.3, 7.4_

  - [x] 4.4 Implement `src/app.ts` router and handler
    - `Route` interface (`method`, `path`, `handler`), `routes` array containing `GET /health → healthHandler`
    - Exported `handler`: exact method+path match, `notFound()` fallthrough, `try/catch` around dispatch logging the error and returning `serverError()`
    - _Requirements: 6.1, 6.2, 6.3, 6.4, 6.5_

  - [x] 4.5 Verify backend compiles
    - Run `sam build` in `backend/` and confirm no TypeScript compilation errors
    - _Requirements: 1.4, 14.2_

- [x] 5. Implement frontend API client and HealthCheck
  - [x] 5.1 Implement `src/api/client.ts`
    - Typed `ApiError` class carrying HTTP status and body `code`
    - `get<T>(path)` reading `import.meta.env.VITE_API_BASE_URL` at call time; parse JSON on 2xx; throw `ApiError` otherwise
    - `HealthResponse` interface (`status: "ok"`, `timestamp: string`, `version: string`)
    - _Requirements: 11.1, 11.2, 11.3_

  - [x] 5.2 Implement `src/components/HealthCheck.tsx` and wire into App
    - `useEffect` on mount calling `GET /health` via the API client
    - Render `status`, `timestamp`, `version` on success; render an error message on failure
    - Render `<HealthCheck />` from `App.tsx`
    - Verify `tsc --noEmit` passes in `frontend/`
    - _Requirements: 12.1, 12.2, 12.3, 1.3_

- [x] 6. Backend unit tests
  - [x] 6.1 Write unit tests for router, health handler, and response builder
    - Vitest suite in `backend/` testing with mock `APIGatewayProxyEvent` objects (no AWS credentials):
      - `handler` dispatches `GET /health` to `healthHandler` and returns 200 with `status`/`timestamp`/`version`
      - `handler` returns 404 `{ error: "Not found", code: "NOT_FOUND" }` for unregistered paths and methods
      - A throwing route handler results in a 500 `{ code: "INTERNAL_ERROR" }` response with no raw exception message in the body
      - `notFound()`/`serverError()` include CORS and `Content-Type` headers
    - Run `npx vitest --run`
    - _Requirements: 6.1, 6.2, 6.3, 6.4, 6.5, 7.1, 8.1, 8.2, 8.3, 8.4_

  - [x] 6.2 Write unit tests for client factories
    - `getDocumentClient()` returns the same instance on repeated calls
    - `DynamoDBClient` receives `endpoint` when `DYNAMODB_ENDPOINT` is set, and no `endpoint` option when absent (reset the module singleton between cases)
    - `getS3Client()` returns the same instance on repeated calls
    - _Requirements: 9.1, 9.2, 9.3, 9.4, 10.1, 10.2_

- [x] 7. Create local development helper script
  - [x] 7.1 Create `backend/scripts/create-local-table.mjs`
    - Node.js script using `@aws-sdk/client-dynamodb` (endpoint `http://localhost:8000`, key schema PK/SK, GSI1/GSI2, `PAY_PER_REQUEST`); exits successfully if the table already exists
    - Document usage in the root `README.md`
    - _Requirements: 13.1_

- [x] 8. Checkpoint — local stack validation
  - Start DynamoDB Local (`docker run --rm -p 8000:8000 amazon/dynamodb-local -jar DynamoDBLocal.jar -sharedDb -inMemory`), create the table by running `node scripts/create-local-table.mjs` from `backend/`, start `sam local start-api --port 3000 --env-vars env.json` from `backend/`, and run `npm run dev` for the frontend.
  - Verify with curl: `http://127.0.0.1:3000/health` returns 200 with the correct JSON shape; `http://127.0.0.1:3000/unknown-path` returns 404.
  - Verify the browser at `http://localhost:5173` renders the health response with no CORS errors.
  - Ensure all tests pass, ask the user if questions arise.

- [ ] 9. Billing alerts and deployment
  - [ ] 9.1 Set up billing alerts before first deploy
    - Manual console steps (document in README, not automated): enable AWS Free Tier Usage Alerts in Billing Preferences; create CloudWatch alarm on `EstimatedCharges` at $5 USD with an SNS email notification
    - _Requirements: 15.1, 15.2_

  - [ ] 9.2 First deployment
    - Confirm with the user the frontend origin to allow (for Phase 1 validation with the Vite dev server this is `http://localhost:5173`; the Vercel domain is added in Phase 6)
    - Run `sam build`, then `sam deploy --guided` from `backend/`, entering that origin for the `AllowedOrigin` parameter (or pass `--parameter-overrides AllowedOrigin=<origin>`), so the value is saved to `samconfig.toml` and the deploy does not rely on the template default
    - After deploy, verify the deployed Lambda `ALLOWED_ORIGIN` env var and the API Gateway CORS header both equal that origin (for example `curl -i -H "Origin: <origin>" <ApiUrl>health` shows the matching `Access-Control-Allow-Origin`)
    - Capture the `ApiUrl` output
    - Create `frontend/.env.production` with `VITE_API_BASE_URL=<ApiUrl>`
    - _Requirements: 2.6, 14.2, 14.3_

- [ ] 10. Deployed-environment and end-to-end validation
  - [ ] 10.1 Verify deployed AWS resources
    - Script/console verification: DynamoDB table exists with GSI1/GSI2 and zero items; S3 bucket has Block Public Access fully enabled and the `ExpirePendingUploads` lifecycle rule; CloudFormation stack `CREATE_COMPLETE`
    - _Requirements: 4.6, 4.7, 5.5, 5.6, 14.4, 14.5_

  - [ ] 10.2 Deployed smoke test
    - `GET <ApiUrl>/health` returns 200 with correct JSON shape; `GET <ApiUrl>/unknown-path` returns 404
    - Browser (Vite dev server in production-env mode or deployed frontend) calls the deployed API and renders the response with no CORS errors in the console
    - _Requirements: 16.4, 16.5, 16.6_

- [ ] 11. Final checkpoint — full validation checklist
  - Run every remaining item from the design's Phase 1 Validation Checklist (local and deployed), including Lambda console test invocation and IAM role wildcard review.
  - Ensure all tests pass, ask the user if questions arise.

## Notes

- Tasks marked with `*` are optional and can be skipped for faster MVP (none are marked optional in this phase; unit tests are considered core validation for Phase 1)
- Each task references specific requirements for traceability
- The design document contains all implementation details (template.yaml sections, code for `app.ts`, `response.ts`, `db.ts`, `health.ts`, and local dev commands) — implement exactly what it specifies, no additional scope
- No property-based testing tasks (design has no Correctness Properties section)
- No Phase 2+ features; `tokens.ts`, `validation.ts`, and the Zustand store are placeholders only

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1", "2.1"] },
    { "id": 1, "tasks": ["3.1", "3.2", "3.3", "3.4", "3.5", "3.6"] },
    { "id": 2, "tasks": ["4.1", "4.2", "4.3", "4.4"] },
    { "id": 3, "tasks": ["4.5"] },
    { "id": 4, "tasks": ["5.1", "5.2", "6.1", "6.2", "7.1"] },
    { "id": 5, "tasks": ["8"] },
    { "id": 6, "tasks": ["9.1"] },
    { "id": 7, "tasks": ["9.2"] },
    { "id": 8, "tasks": ["10.1", "10.2"] },
    { "id": 9, "tasks": ["11"] }
  ]
}
```
