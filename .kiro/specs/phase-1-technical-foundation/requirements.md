# Requirements Document

## Introduction

Phase 1 of Floppygram scaffolds and validates the complete technical stack with no product features. It establishes the monorepo structure, provisions all AWS infrastructure (API Gateway, Lambda, DynamoDB, S3), implements the Lambda routing foundation with a single `GET /health` endpoint, and validates the full frontend → API Gateway → Lambda path end-to-end. DynamoDB and S3 are provisioned and structurally verified but application-level connectivity to them is deferred to later phases.

## Glossary

- **Frontend**: The React + TypeScript + Vite application located in `frontend/`.
- **Backend**: The AWS SAM project located in `backend/`, consisting of `template.yaml`, `samconfig.toml`, and Lambda source under `src/`.
- **Lambda_Handler**: The single AWS Lambda function (`src/app.ts`) that receives every API Gateway proxy event, routes to a module handler, and returns an `APIGatewayProxyResult`.
- **Router**: The routing logic inside `Lambda_Handler` that matches `httpMethod` + `path` against the `routes` array and dispatches to the appropriate handler function.
- **Health_Module**: The `src/modules/health.ts` module that handles `GET /health` requests.
- **Response_Builder**: The `src/lib/response.ts` module that constructs all `APIGatewayProxyResult` objects and injects CORS headers.
- **DB_Factory**: The `src/lib/db.ts` module that creates and caches the `DynamoDBDocumentClient` singleton.
- **S3_Factory**: The `src/lib/s3.ts` module that creates and caches the `S3Client` singleton.
- **API_Client**: The frontend `src/api/client.ts` module — a thin `fetch` wrapper that reads `VITE_API_BASE_URL` and handles JSON parsing and error propagation.
- **Health_Check_UI**: The `src/components/HealthCheck.tsx` React component that calls `GET /health` on mount and displays the response.
- **SAM_Template**: The `backend/template.yaml` AWS SAM template that declares all AWS infrastructure resources.
- **DynamoDB_Table**: The single DynamoDB table (`FloppygramTable`) with composite primary key (`PK`, `SK`) and two GSIs (`GSI1`, `GSI2`).
- **S3_Bucket**: The private S3 bucket (`FloppygramBucket`) used for uploaded photos with Block Public Access fully enabled.
- **DynamoDB_Local**: The local DynamoDB emulator run via Docker (`amazon/dynamodb-local`) on port 8000.
- **SAM_Local**: The local Lambda + API Gateway emulator run via `sam local start-api` on port 3000.
- **AllowedOrigin**: The SAM stack parameter that drives both the API Gateway CORS configuration and the Lambda `ALLOWED_ORIGIN` environment variable.

---

## Requirements

### Requirement 1: Monorepo Structure

**User Story:** As a developer, I want a consistent monorepo layout with separate `frontend/` and `backend/` directories, so that the project is organized and each layer can be developed and deployed independently.

#### Acceptance Criteria

1. THE Frontend SHALL be located under a `frontend/` directory containing `index.html`, `vite.config.ts`, `tsconfig.json`, `package.json`, and a `src/` directory with `main.tsx`, `App.tsx`, `api/client.ts`, `store/index.ts`, and `components/HealthCheck.tsx`.
2. THE Backend SHALL be located under a `backend/` directory containing `template.yaml`, `samconfig.toml`, `env.json.example`, `package.json`, `tsconfig.json`, and a `src/` directory with `app.ts`, `modules/health.ts`, and `lib/` containing `response.ts`, `db.ts`, `s3.ts`, `tokens.ts`, and `validation.ts`.
3. THE Frontend SHALL compile without TypeScript errors when `tsc --noEmit` is run.
4. THE Backend SHALL compile without TypeScript errors when `sam build` is run.

---

### Requirement 2: AWS Infrastructure — API Gateway

**User Story:** As a developer, I want an API Gateway REST API defined in the SAM template, so that the frontend can reach the Lambda function over HTTPS with correct CORS configuration.

#### Acceptance Criteria

1. THE SAM_Template SHALL declare an `AWS::Serverless::Api` resource with stage name `prod`.
2. THE SAM_Template SHALL define an `AllowedOrigin` parameter with a default value of `http://localhost:5173`.
3. THE SAM_Template SHALL configure API Gateway CORS using the `AllowedOrigin` parameter so that the `Access-Control-Allow-Origin` response header matches the parameter value.
4. THE SAM_Template SHALL configure API Gateway CORS to allow methods `GET`, `POST`, `PUT`, `DELETE`, and `OPTIONS`.
5. THE SAM_Template SHALL configure API Gateway CORS to allow headers `Content-Type` and `Authorization`.
6. WHEN the SAM stack is deployed with an `AllowedOrigin` parameter override, THE SAM_Template SHALL apply that value to both the API Gateway CORS configuration and the Lambda `ALLOWED_ORIGIN` environment variable without any template edits.

---

### Requirement 3: AWS Infrastructure — Lambda Function

**User Story:** As a developer, I want the Lambda function declared in the SAM template with correct runtime, architecture, IAM policies, and environment variables, so that it can handle API requests securely and cost-effectively.

#### Acceptance Criteria

1. THE SAM_Template SHALL declare the Lambda function with runtime `nodejs24.x` and architecture `arm64`.
2. THE SAM_Template SHALL set the Lambda function memory to 256 MB and timeout to 10 seconds.
3. THE SAM_Template SHALL configure the Lambda function to receive all API Gateway events via `/{proxy+}` (ANY method) and `/` (ANY method) event sources.
4. THE SAM_Template SHALL grant the Lambda function a `DynamoDBCrudPolicy` scoped to the `DynamoDB_Table` ARN — no wildcard DynamoDB resource.
5. THE SAM_Template SHALL grant the Lambda function an `S3CrudPolicy` scoped to the `S3_Bucket` ARN — no wildcard S3 resource.
6. THE SAM_Template SHALL grant the Lambda function CloudWatch Logs permissions (`CreateLogGroup`, `CreateLogStream`, `PutLogEvents`) scoped to the log-group ARN suffix `arn:aws:logs:*:*:log-group:/aws/lambda/*`.
7. THE SAM_Template SHALL set the `ALLOWED_ORIGIN` Lambda environment variable to the value of the `AllowedOrigin` stack parameter.
8. THE SAM_Template SHALL set the `TABLE_NAME` Lambda environment variable to the logical reference of the `DynamoDB_Table` resource.
9. THE SAM_Template SHALL set the `BUCKET_NAME` Lambda environment variable to the logical reference of the `S3_Bucket` resource.
10. THE SAM_Template SHALL configure esbuild as the build method with entry point `src/app.ts`, target `es2020`, and source maps enabled.

---

### Requirement 4: AWS Infrastructure — DynamoDB Table

**User Story:** As a developer, I want the DynamoDB table provisioned with the correct key schema and GSIs, so that Phase 2+ operations can be implemented without schema changes.

#### Acceptance Criteria

1. THE SAM_Template SHALL declare the `DynamoDB_Table` with billing mode `PAY_PER_REQUEST` (on-demand).
2. THE SAM_Template SHALL define a composite primary key with hash key `PK` (String) and range key `SK` (String).
3. THE SAM_Template SHALL define a Global Secondary Index `GSI1` with hash key `GSI1PK` (String) and `ALL` attribute projection.
4. THE SAM_Template SHALL define a Global Secondary Index `GSI2` with hash key `GSI2PK` (String) and `ALL` attribute projection.
5. THE SAM_Template SHALL disable Point-in-Time Recovery on the `DynamoDB_Table`.
6. WHEN the SAM stack is deployed, THE DynamoDB_Table SHALL exist in the AWS Console with `GSI1` and `GSI2` indexes visible.
7. WHEN the SAM stack is deployed, THE DynamoDB_Table SHALL contain no items.

---

### Requirement 5: AWS Infrastructure — S3 Bucket

**User Story:** As a developer, I want the S3 bucket provisioned as fully private with lifecycle rules and CORS defined, so that uploaded photos are secure and orphaned pending uploads are automatically cleaned up from Phase 3 onward.

#### Acceptance Criteria

1. THE SAM_Template SHALL declare the `S3_Bucket` with `BlockPublicAcls`, `BlockPublicPolicy`, `IgnorePublicAcls`, and `RestrictPublicBuckets` all set to `true`.
2. THE SAM_Template SHALL disable S3 object versioning on the `S3_Bucket`.
3. THE SAM_Template SHALL define a CORS rule on the `S3_Bucket` allowing `GET`, `PUT`, `POST`, `DELETE`, and `HEAD` from `http://localhost:5173` and the placeholder Vercel origin.
4. THE SAM_Template SHALL define an S3 lifecycle rule named `ExpirePendingUploads` on the `S3_Bucket` that expires objects under the `uploads/pending/` prefix after 7 days.
5. WHEN the SAM stack is deployed, THE S3_Bucket SHALL have Block Public Access fully enabled as confirmed in the AWS Console.
6. WHEN the SAM stack is deployed, THE S3_Bucket SHALL show the `ExpirePendingUploads` lifecycle rule in its lifecycle configuration.

---

### Requirement 6: Lambda Routing Foundation

**User Story:** As a developer, I want a single Lambda handler that routes requests to module handlers, returns 404 for unknown paths, and catches all unexpected errors, so that the routing pattern is established and extensible for Phase 2+.

#### Acceptance Criteria

1. THE Lambda_Handler SHALL export a `handler` function that accepts an `APIGatewayProxyEvent` and returns a `Promise<APIGatewayProxyResult>`.
2. WHEN a request matches a registered route by `httpMethod` and `path`, THE Router SHALL invoke the corresponding module handler and return its result.
3. WHEN a request does not match any registered route, THE Router SHALL return a `404` response with body `{ "error": "Not found", "code": "NOT_FOUND" }`.
4. WHEN a module handler throws an unexpected error, THE Lambda_Handler SHALL catch the error, log it, and return a `500` response with body `{ "error": "Internal server error", "code": "INTERNAL_ERROR" }`.
5. THE Lambda_Handler SHALL never propagate raw exception messages to the client response body.

---

### Requirement 7: GET /health Endpoint

**User Story:** As a developer, I want a `GET /health` endpoint that returns a structured JSON response, so that I can verify the Lambda function is reachable and running.

#### Acceptance Criteria

1. WHEN a `GET /health` request is received, THE Health_Module SHALL return HTTP `200` with a JSON body containing `status`, `timestamp`, and `version` fields.
2. WHEN a `GET /health` request is received, THE Health_Module SHALL set `status` to the literal string `"ok"`.
3. WHEN a `GET /health` request is received, THE Health_Module SHALL set `timestamp` to the current server time in ISO 8601 format.
4. WHEN a `GET /health` request is received, THE Health_Module SHALL set `version` to the value of the `APP_VERSION` environment variable, or `"1.0.0"` if the variable is absent.

---

### Requirement 8: Response Builder and CORS Headers

**User Story:** As a developer, I want all API responses constructed through a single `Response_Builder` module that injects CORS headers, so that CORS headers are consistent across every endpoint and never duplicated in module code.

#### Acceptance Criteria

1. THE Response_Builder SHALL expose `ok`, `notFound`, `badRequest`, `conflict`, and `serverError` functions that each return a valid `APIGatewayProxyResult`.
2. WHEN any `Response_Builder` function is called, THE Response_Builder SHALL include the `Access-Control-Allow-Origin` header set to `process.env.ALLOWED_ORIGIN` (falling back to `"*"` only when the variable is absent).
3. WHEN any `Response_Builder` function is called, THE Response_Builder SHALL include `Content-Type: application/json` and the `Access-Control-Allow-Headers` and `Access-Control-Allow-Methods` CORS headers.
4. WHEN an error `Response_Builder` function (`notFound`, `badRequest`, `conflict`, `serverError`) is called, THE Response_Builder SHALL include a `code` field in the JSON body containing a machine-readable error code string.
5. THE Lambda_Handler and all module handlers SHALL import response construction exclusively from `Response_Builder` and SHALL NOT construct `APIGatewayProxyResult` objects directly.

---

### Requirement 9: DynamoDB Client Factory

**User Story:** As a developer, I want a `DB_Factory` module that creates and caches a `DynamoDBDocumentClient` singleton, so that the same client instance is reused across Lambda warm invocations and local development can target DynamoDB Local.

#### Acceptance Criteria

1. WHEN `getDocumentClient` is called for the first time, THE DB_Factory SHALL create and cache a `DynamoDBDocumentClient` instance.
2. WHEN `getDocumentClient` is called on a subsequent invocation, THE DB_Factory SHALL return the existing cached instance without creating a new one.
3. WHEN the `DYNAMODB_ENDPOINT` environment variable is set, THE DB_Factory SHALL pass it as the `endpoint` option to the underlying `DynamoDBClient`.
4. WHEN the `DYNAMODB_ENDPOINT` environment variable is absent, THE DB_Factory SHALL create the `DynamoDBClient` without an `endpoint` option, using the standard AWS regional endpoint.
5. THE DB_Factory SHALL configure the `DynamoDBDocumentClient` with `removeUndefinedValues: true` in the marshall options.

---

### Requirement 10: S3 Client Factory

**User Story:** As a developer, I want an `S3_Factory` module that creates and caches an `S3Client` singleton, so that the warm-start optimization pattern is established and S3 operations can be added in Phase 3 without structural changes.

#### Acceptance Criteria

1. WHEN `getS3Client` is called for the first time, THE S3_Factory SHALL create and cache an `S3Client` instance.
2. WHEN `getS3Client` is called on a subsequent invocation, THE S3_Factory SHALL return the existing cached instance without creating a new one.

---

### Requirement 11: Frontend API Client

**User Story:** As a developer, I want a frontend `API_Client` module that wraps `fetch` with base URL resolution and error handling, so that all backend calls share consistent behavior and can be tested independently.

#### Acceptance Criteria

1. THE API_Client SHALL read `VITE_API_BASE_URL` from the environment at call time to construct request URLs.
2. WHEN a backend request returns a `2xx` response, THE API_Client SHALL parse and return the JSON response body.
3. WHEN a backend request returns a non-`2xx` response, THE API_Client SHALL throw a typed `ApiError` containing the HTTP status code and the `code` field from the response body.

---

### Requirement 12: Frontend Health Check Component

**User Story:** As a developer, I want a `Health_Check_UI` component that calls `GET /health` on mount and displays the result, so that I can visually confirm full stack connectivity in the browser.

#### Acceptance Criteria

1. WHEN the `Health_Check_UI` component mounts, THE Health_Check_UI SHALL call `GET /health` via `API_Client`.
2. WHEN the `GET /health` call succeeds, THE Health_Check_UI SHALL display the `status`, `timestamp`, and `version` values from the response.
3. WHEN the `GET /health` call fails, THE Health_Check_UI SHALL display an error message indicating that the health check failed.

---

### Requirement 13: Local Development Environment

**User Story:** As a developer, I want a fully functional local development stack using DynamoDB Local and SAM local, so that I can develop and test without deploying to AWS.

#### Acceptance Criteria

1. WHEN DynamoDB Local is started via Docker on port 8000, THE DynamoDB_Local SHALL accept table creation commands from a Node.js script using the AWS SDK targeting `http://localhost:8000`.
2. WHEN the SAM local API is started with `--env-vars env.json`, THE SAM_Local SHALL pass `DYNAMODB_ENDPOINT`, `TABLE_NAME`, `BUCKET_NAME`, and `ALLOWED_ORIGIN` to the Lambda function environment.
3. WHEN the SAM local API is running, THE SAM_Local SHALL route `GET /health` to the `Lambda_Handler` and return the health response on port 3000.
4. THE Backend SHALL commit an `env.json.example` file showing all required Lambda environment variable keys so that other developers can create their own `env.json`.
5. WHEN the Vite dev server is running, THE Frontend SHALL read `VITE_API_BASE_URL` from `.env.development` (pointing to `http://127.0.0.1:3000`) to route API calls to SAM Local.

---

### Requirement 14: Deployment

**User Story:** As a developer, I want to deploy the backend via `sam deploy` with configurable `AllowedOrigin`, so that the stack is reproducible and CORS can be updated for different environments without editing the template.

#### Acceptance Criteria

1. THE Backend SHALL include a `samconfig.toml` with defaults for `stack_name`, `region`, `capabilities`, `resolve_s3`, and `confirm_changeset`.
2. WHEN `sam build` is run, THE Backend SHALL compile the TypeScript Lambda source via esbuild and produce a deployable artifact without errors.
3. WHEN `sam deploy` completes successfully, THE SAM_Template SHALL output the API Gateway endpoint URL as `ApiUrl`.
4. WHEN `sam deploy` completes successfully, THE DynamoDB_Table SHALL be present in the target AWS region.
5. WHEN `sam deploy` completes successfully, THE S3_Bucket SHALL be present in the target AWS region with Block Public Access fully enabled.

---

### Requirement 15: Billing Alerts

**User Story:** As a developer, I want billing alerts configured before the first deploy, so that unexpected AWS charges are detected early and costs are kept within the hackathon budget.

#### Acceptance Criteria

1. BEFORE the first `sam deploy` is run, THE developer SHALL enable AWS Free Tier Usage Alerts in Billing Preferences.
2. BEFORE the first `sam deploy` is run, THE developer SHALL create a CloudWatch alarm on the `EstimatedCharges` metric that triggers at a threshold of $5 USD and delivers a notification to an SNS email endpoint.

---

### Requirement 16: End-to-End Smoke Test

**User Story:** As a developer, I want to verify the complete frontend → API Gateway → Lambda path in both local and deployed environments, so that I can confirm Phase 1 is complete before beginning Phase 2.

#### Acceptance Criteria

1. WHEN the local stack (DynamoDB Local, SAM Local, Vite dev server) is running, THE Health_Check_UI SHALL render the health response received from SAM Local at `http://127.0.0.1:3000/health`.
2. WHEN the full local stack is running, A `curl` request to `http://127.0.0.1:3000/health` SHALL return HTTP 200 with body `{"status":"ok","timestamp":"...","version":"1.0.0"}`.
3. WHEN the full local stack is running, A `curl` request to `http://127.0.0.1:3000/unknown-path` SHALL return HTTP 404.
4. WHEN the deployed API Gateway URL is called at `GET <ApiUrl>/health`, THE Lambda_Handler SHALL return HTTP 200 with the correct JSON shape.
5. WHEN the deployed API Gateway URL is called at `GET <ApiUrl>/unknown-path`, THE Lambda_Handler SHALL return HTTP 404.
6. WHEN the browser calls the deployed API Gateway from the Vite dev server or deployed frontend, THE browser console SHALL show no CORS errors.
