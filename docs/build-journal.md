# Floppygram Build Journal

A running log of what we built, why, and what it teaches. Newest entries first. Maintained by the Build Journal hook (.kiro/hooks/build-journal.json).

---

## 2026-11-29 - Phase 1: Local DynamoDB table via the AWS SDK, and design synced to the template

**Covers:** phase-1-technical-foundation, task 7.1 (redone) and design.md, requirements.md (13.1), and tasks.md updates

**What was built:**
- `backend/scripts/create-local-table.mjs`: a Node script that creates `FloppygramTable` on DynamoDB Local with the existing `@aws-sdk/client-dynamodb` package. It replaces the AWS CLI shell script, which was deleted.
- Checked: the first run printed `Table 'FloppygramTable' created.`, a second run printed `already exists` (exit 0), and a wrong endpoint printed `connection refused` with a hint (exit 1). `DescribeTable` showed the table `ACTIVE` with GSI1 and GSI2.
- `design.md` now matches the validated `template.yaml`: `Handler: app.handler`, no `VersioningConfiguration` on the bucket, and `MaxAge` instead of `MaxAgeSeconds`. The local setup docs no longer mention the AWS CLI.

**Concepts explained:**
- **AWS SDK vs AWS CLI:** Both send the same API calls to AWS. The CLI is a separate program you type commands into. The SDK is an npm package your code imports, like calling a REST API through a typed client library instead of `curl`. The SDK was already installed for the Lambda, so the script adds no new tool.
- **Table keys and GSIs:** Every DynamoDB item is found by its key. Here the key is `PK` (partition key, which picks the group of items) plus `SK` (sort key, which picks an item within that group). A GSI (global secondary index) is a second lookup path keyed on a different attribute. GSI1 on `GSI1PK` finds disks by management token hash, and GSI2 on `GSI2PK` finds a disk by sharing token hash. Unlike SQL, you can only query efficiently by a key or an index, so they are designed up front around the app's lookups.
- **Dummy credentials locally:** The SDK refuses to send a request without credentials and a region. DynamoDB Local doesn't check them, so the script fills in placeholder values when none are set. That is why no AWS account is needed yet.
- **Idempotent setup script:** "Idempotent" means running it twice leaves the same result as running it once. The script treats "table already exists" (`ResourceInUseException`) as success, so it is safe to rerun. DynamoDB Local runs with `-inMemory`, so the table disappears every time the container stops and must be recreated.
- **Versioning "never enabled" vs "Suspended":** An S3 bucket is unversioned until versioning is turned on. "Suspended" is a third state that only exists after versioning has been on. Leaving `VersioningConfiguration` out keeps the bucket unversioned, as Requirement 5.2 asks.

**Decisions:**
- **Node script with the SDK instead of installing the AWS CLI** (your choice). The alternative was installing the CLI just for this. The CLI is still needed later for deployment.
- **Docs follow the code:** `template.yaml` was treated as the source of truth, and `design.md` was corrected to match it, not the other way round.

**Challenges:**
- **Empty error message on connection refused.** The first version printed a blank message when DynamoDB Local wasn't reachable. The script now prints "connection refused" plus the `docker run` command. Kiro re-ran that case after the fix to confirm the output.

**Takeaways:**
- Recreate the local table after every DynamoDB Local restart:
  ```bash
  cd backend && node scripts/create-local-table.mjs
  ```
- Treat the template as what actually runs. When the template and the design disagree, check the file before trusting either description.

**Who did what:**
- **You did:** chose the SDK script over installing the AWS CLI, asked for `design.md` to be synced to the validated template, and asked for the handler value to be checked in the file instead of assumed.
- **Kiro implemented:** the table script, the README update, and the spec edits. Understanding not confirmed.
- **Check yourself:**
  1. If you need to look up a disk by its sharing token, why is a GSI needed instead of querying the main table?
  2. Why does the script need credentials at all when DynamoDB Local ignores them?

---

## 2026-11-29 - Phase 1: Local technical foundation works end to end

**Covers:** phase-1-technical-foundation, tasks 1-8 (tasks 9-11, the AWS deployment, are on hold until the AWS account exists)

**What was built:**
- `backend/`: an AWS SAM project. `template.yaml` defines a DynamoDB table, a private S3 bucket, a REST API, and one Lambda function. `src/app.ts` is the router, and the only route so far is `GET /health`.
- `frontend/`: a Vite + React + TypeScript app. `HealthCheck` calls `/health` through `src/api/client.ts` and shows "API is healthy."
- 13 backend unit tests, and a README for running DynamoDB Local.
- Checked locally: `/health` returns 200, `/unknown-path` returns 404, and the browser shows the health response.

**Concepts explained:**
- **AWS SAM (Serverless Application Model):** A shorthand layer over CloudFormation, which is AWS's "infrastructure as a text file" tool. `template.yaml` lists every AWS resource the backend needs. `sam build` bundles the code and `sam deploy` creates the resources. Closest frontend analogy: `package.json` plus a build tool, except it also describes the servers.
- **Lambda:** A function that AWS runs only when a request arrives. There is no server to keep running, and the free tier covers 1M calls a month. We use one function with an internal router (`app.ts`) instead of one function per endpoint. That keeps deployment simple. The function receives an `event` object (method, path, headers, body) and returns `{ statusCode, headers, body }`.
- **API Gateway:** The public front door. It receives HTTPS requests and hands them to Lambda. Our template uses `/{proxy+}` with `ANY`, which means "send every path and method to the Lambda" and lets our own router decide what to do.
- **Docker:** `sam local invoke` and `sam local start-api` run the function inside a container that copies the real Lambda environment (Node.js 24, arm64). That is why Docker had to be running. The same tool runs DynamoDB Local, a fake database on `localhost:8000`. From inside a container, the host machine is reached at `host.docker.internal`, which is why `env.json` uses that name.
- **CORS (Cross-Origin Resource Sharing):** A browser rule. An origin is scheme + host + port. The page at `http://localhost:5173` calling the API at `http://127.0.0.1:3000` is a cross-origin request. The browser only lets the page read the response if the server replies with `Access-Control-Allow-Origin` naming the page's exact origin. Here it is set in two places from one parameter, `AllowedOrigin`: Lambda adds the headers to every response (`lib/response.ts`), and API Gateway answers preflight `OPTIONS` requests when deployed. Our current `GET` with no custom headers is a "simple request", so no preflight happens yet. Preflight appears once we send JSON or `Authorization` headers.

**Decisions:**
- **Single Lambda with internal routing** instead of one function per route. Simpler to deploy and cheaper to reason about for a hackathon, at the cost of less isolation.
- **One `AllowedOrigin` parameter feeds both CORS layers**, so they can't drift apart. The deployed value is overridden with the Vercel domain in Phase 6.
- **DynamoDB on-demand billing and point-in-time recovery off**, to avoid surprise costs.
- **AWS CLI not installed yet.** Deployment waits for the AWS account, so the local DynamoDB table has not been created. It must exist before Phase 2.

**Challenges:**
- **Build failed to find esbuild.** SAM bundles the code in a scratch copy that installs only production dependencies. `esbuild` was a dev dependency, so it was missing. Fix: move it to `dependencies` and allow its install script. It is a build tool and is not shipped in the deployed function.
- **Lambda could not find its handler.** The template said `src/app.handler`, but esbuild puts the bundle at `app.js` in the build root. Fix: `Handler: app.handler`. `design.md` still shows the old path.
- **A CORS error that wasn't a CORS bug.** The browser reported a CORS problem, but another Vite project was already using port 5173. After that process was stopped and Floppygram restarted on 5173, it worked with no code changes. Likely mechanism (inferred, not confirmed): Vite moves to the next free port when the configured one is taken, so the page loaded from an origin that didn't match `ALLOWED_ORIGIN`.

**Takeaways:**
- When you see a CORS error, first compare the page's exact origin in the address bar with the allowed origin. Wrong port, `localhost` vs `127.0.0.1`, and `http` vs `https` all count as different origins.
- Find what is using a port: `lsof -i :5173`
- `sam local invoke` runs the function once with a test event. Use it for quick checks without starting servers: `sam local invoke -e events/get-health.json --env-vars env.json`
- A build error that mentions a missing tool often means SAM's isolated build copy lacks a dependency.

**Who did what:**
- **You did:** ran the SAM and Vite servers in your own terminals, ran the curl and browser checks, found the port conflict behind the CORS error, and chose to keep deployment on hold and not install the AWS CLI yet.
- **Kiro implemented:** the SAM template, Lambda router and response helpers, frontend client and `HealthCheck`, unit tests, test events, and the esbuild and handler-path fixes. Understanding not confirmed for any of these.
- **Check yourself:**
  1. Why does the browser need `Access-Control-Allow-Origin` when `curl` to the same URL works without it?
  2. Why did the handler path change from `src/app.handler` to `app.handler` after bundling?
