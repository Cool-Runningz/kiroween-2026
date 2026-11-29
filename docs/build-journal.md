# Floppygram Build Journal

A running log of what we built, why, and what it teaches. Newest entries first. Maintained by the Build Journal hook (.kiro/hooks/build-journal.json).

---

## 2026-11-29 - Phase 2: Browser journey through the dev test page

**Covers:** phase-2-disk-persistence, task 14 (checkpoint)

**What was built:**
- Nothing new. Kiro drove a real Chrome window through the chrome-devtools MCP tools and ran the dev page against SAM local and DynamoDB Local. The run covered create, list, get, update, save, a stale save, delete, and a final list.
- Every step passed. The stale save showed 409 `STALE_WRITE`, and the final list was empty.

**Concepts explained:**
- **What a browser test adds over curl:** curl ignores CORS, but a browser enforces it. This run confirmed the browser sent `OPTIONS` preflights for the `Authorization` header, got 200 back, and then reused the cached preflight for later calls. See "Phase 1: Local technical foundation works end to end" for what CORS and preflight are.
- **Checking where the token travels:** The network log showed the token only in the `Authorization: Bearer` request header. No request URL contained it, and the token-less create sent no `Authorization` header at all.
- **Browser automation through MCP:** An MCP server exposes tools to Kiro. Here the tools open pages, fill fields, click, and read the console and network log, similar to Playwright driven step by step.

**Decisions:**
- **Kiro ran the browser check, not you** (your suggestion). This replaced the manual browser run the task planned for you.

**Challenges:**
- None blocking. The console showed two errors, and neither was a CORS problem. One was the expected 409 from the stale save. The other was a 404 for an unidentified resource on page load. It is likely `/favicon.ico`, but that is not confirmed.

**Takeaways:**
- For any auth change, check the browser network log for where the token appears, in addition to the response codes.
- The dev page shows the token in plain text, so do not share screenshots or snapshots of it.

**Who did what:**
- **You did:** started Vite on port 5173 and suggested Kiro use the chrome-devtools tools to check the browser itself.
- **Kiro implemented:** the browser run and its findings. Understanding not confirmed.
- **Check yourself:**
  1. Why can the curl journey pass while the browser still fails?
  2. Why does only the first request to each path send an `OPTIONS` preflight?

---

## 2026-11-29 - Phase 2: First real run against DynamoDB Local

**Covers:** phase-2-disk-persistence, task 13 (checkpoint)

**What was built:**
- `backend/template.yaml` gained a `DynamoDbEndpoint` parameter, default `""`, wired to `DYNAMODB_ENDPOINT` in the function's environment.
- The curl journey passed all 24 steps against SAM local and DynamoDB Local, including the check that no issued token appears in the SAM log. The CORS script passed all 41 checks.

**Concepts explained:**
- **How `sam local` uses `env.json`:** SAM only overrides environment variables that `template.yaml` already declares. A name that appears only in `env.json` is silently dropped. It works like an allowlist: the template says which variables exist, and `env.json` can only change their values.
- **SDK credentials locally:** Inside the Lambda container, SAM supplies its own placeholder AWS credentials, so adding fake keys to `env.json` changed nothing. See "Phase 1: Local DynamoDB table via the AWS SDK, and design synced to the template" for why the SDK wants credentials at all.
- **An empty-string default as "off":** The new parameter is empty when deployed. `db.ts` only sets a custom endpoint when the value is non-empty, so a real deploy still uses AWS's normal DynamoDB endpoint.

**Decisions:**
- **Change `template.yaml`** even though task 8.4 said not to. It was the only way to get the endpoint into the local Lambda. This is flagged for your approval.

**Challenges:**
- **Every create returned 500 with `UnrecognizedClientException`.** The first guess was missing credentials, and placeholder keys were added to `env.json`. That did not help and was reverted. Root cause: `DYNAMODB_ENDPOINT` existed only as a comment in the template. SAM dropped it, and the Lambda tried to reach real AWS DynamoDB with fake keys. Phase 1 never hit this because `/health` does not use the database.
- **The CORS concern did not materialize.** SAM local answered the `Authorization` preflight correctly on the first run.

**Takeaways:**
- If an `env.json` value seems ignored by `sam local`, check that `template.yaml` declares the variable.
- Unit tests against a fake can all pass while the real wiring is broken. Run the journey script before calling a backend feature done.

**Who did what:**
- **You did:** checked for running ports and processes first, and restarted SAM local twice so the fixes took effect.
- **Kiro implemented:** the diagnosis, the template parameter, and the script runs. Understanding not confirmed.
- **Check yourself:**
  1. Why did adding `DYNAMODB_ENDPOINT` to `env.json` alone have no effect?
  2. Why does leaving the parameter empty in a deploy keep the Lambda pointed at real DynamoDB?

---

## 2026-11-29 - Phase 2: Disk handlers, routes, and local journey scripts

**Covers:** phase-2-disk-persistence, tasks 8.1-8.6, 9, 10.1, 10.2, 12.1

**What was built:**
- `modules/disks.ts` has six handlers (create, list, get, update, save, delete). `app.ts` registers them as `POST /disks`, `GET /disks`, `GET`/`PUT`/`DELETE /disks/{diskId}` and `POST /disks/{diskId}/save`.
- Handler tests run against the in-memory fake, including property tests for the save, ownership and draft rules. Checkpoint 9 passed: 95 of 95 backend tests and 6 of 6 frontend tests, with `tsc` clean in both.
- `backend/scripts/phase2-journey.sh` (a curl walk through the whole API) and `check-cors.sh` (preflight checks). Neither has been run yet.
- README sections for the Phase 2 local workflow and known limitations.

**Concepts explained:**
- **Ownership check without leaking existence:** `GET /disks/{id}` returns the same 404 body for a missing disk and for someone else's disk. A 403 would confirm the ID is real.
- **Why the journey script retries list calls:** Every `GET /disks` assertion retries up to 10 times, half a second apart. The list reads from a GSI, so on real AWS a new disk can appear a moment late. See "Phase 2: Spec approved, test library and disk options added".
- **Bundling check (`sam build`):** It compiles the Lambda with esbuild exactly as a deploy would, with no AWS account. A passing build means the new imports resolve and the bundle compiles.
- **What the fake cannot prove:** Unit tests pass against a copy of the rules, not against DynamoDB. The conditional writes and the first-create transaction are only exercised by the journey script.

**Decisions:**
- **Auth runs before body validation** on create-with-token, so a bad token plus a bad body gives 401. The spec did not fix the order, so this was a call made during implementation.
- **A bad `diskId` returns 404 before body validation** on update and save.

**Challenges:**
- **`sam build` was skipped at first.** The task text asks for it, but the agent read your "no AWS CLI" rule as covering SAM too. SAM CLI was already installed in Phase 1 and builds without credentials, so the step was re-run alone and passed. Cause: an over-broad reading of the constraint.

**Takeaways:**
- Run the whole backend suite: `cd backend && npx vitest --run`
- The next step is yours. Checkpoint 13 runs the journey against DynamoDB Local and SAM local.

**Who did what:**
- **You did:** set the no-AWS-credentials rule and asked for retries at every list assertion.
- **Kiro implemented:** the handlers, routes, tests, scripts and README sections. Understanding not confirmed.
- **Check yourself:**
  1. Why can a passing handler test still miss a bug in the Save condition?
  2. What does the journey's retry loop protect against that DynamoDB Local never shows?

---

## 2026-11-29 - Phase 2: In-memory fake database, auth check, and the dev test page

**Covers:** phase-2-disk-persistence, tasks 6.3, 7.1, 11.2, 11.3 (completes top-level tasks 6 and 11)

**What was built:**
- `backend/src/test/fakeDisksRepository.ts`: a fake database held in `Map`s. It applies the same ownership, generation and draft-to-published rules as the DynamoDB repository.
- `lib/auth.ts`: reads the `Authorization` header with a case-insensitive name lookup, hashes the token, and checks the identity record. Every failure returns the same `{ ok: false }`.
- Frontend: vitest set up with API client tests, and `DisksDevTestPage.tsx`, shown only in dev builds.

**Concepts explained:**
- **Test fake vs mock:** A mock records calls and checks them. A fake is a small working copy of the real thing. Handler tests run real decision logic against the fake with no Docker or AWS. The fake has `forceList()` to simulate an index that has not caught up yet. See "Phase 2: Spec approved, test library and disk options added" for why that lag matters.
- **Why every auth failure looks the same:** A missing header, a wrong scheme, a malformed token and an unknown token all return `{ ok: false }`. The caller cannot tell which check failed, so responses give an attacker nothing to probe.
- **Tokens in a browser page:** The dev page keeps the token in `useState` only. Nothing goes to `localStorage`, cookies or the URL, and the raw token is replaced in the displayed output so it does not show twice.

**Decisions:**
- **`Bearer` is case-sensitive.** Requirement 4.2 only makes the header name case-insensitive, so the auth code reads it that way. This is a reading of the spec, not something you chose.
- **Dev page copies the color and label lists** from `diskOptions.ts` instead of importing backend code. They must be updated by hand if the backend list changes.

**Challenges:**
- None hit in these tasks. `fsevents` showed the same npm install-script warning in the frontend as in the backend. Its effect is not confirmed.

**Takeaways:**
- Run the frontend tests with `npm test` in `frontend/`.
- The fake repository has to match the real one. Handler tests only prove the logic, and the later curl journey is what checks the DynamoDB code.

**Who did what:**
- **You did:** chose the frontend scope (API client plus a dev-only page) that these tasks implement.
- **Kiro implemented:** the fake repository, auth module, frontend tests and dev page. Understanding not confirmed.
- **Check yourself:**
  1. What can a handler test not tell you that the curl journey against DynamoDB Local can?
  2. Why does auth return the same failure for a malformed token and an unknown one?

---

## 2026-11-29 - Phase 2: Router, tokens, validation, and the DynamoDB repository

**Covers:** phase-2-disk-persistence, tasks 2, 3, 4, 5, 6.1, 6.2, 11.1

**What was built:**
- `lib/router.ts`: a path matcher that fills in `{diskId}`-style parameters and rejects empty segments such as `/disks//123`.
- `lib/tokens.ts` (token generation and SHA-256 hashing), `lib/validation.ts` (body and field checks), and two new response helpers, `unauthorized` and `created`. Each has tests, including `fast-check` property tests.
- `lib/disksRepository.ts`: the repository interface, plus the DynamoDB implementation. It has not run against DynamoDB yet.
- Frontend: `request()` in `api/client.ts` and typed disk functions in `api/disks.ts`.

**Concepts explained:**
- **Path parameters:** API Gateway forwards `/{proxy+}` as one raw string, so the Lambda has to split it itself. The matcher compares the template and the path segment by segment, like a tiny version of React Router's `:id` matching.
- **Token hashing:** The raw token is 32 random bytes encoded as 43 URL-safe characters. Only its SHA-256 hash is stored. A hash is a one-way fingerprint. Given the hash, nobody can work backwards to the token, so a leaked database does not hand out working tokens. Because the token is random and long, no salt is needed, unlike a human-chosen password.
- **Repository interface:** One TypeScript interface lists every database operation the handlers need. Handlers depend on the interface, and tests will use an in-memory fake. This is the same idea as mocking `fetch` in a frontend test, but at the data layer.
- **Property-based testing:** `fast-check` generates hundreds of random inputs and checks that a rule holds for all of them. For example, any path with an internal empty segment never matches a route.

**Decisions:**
- **Trailing slash allowed, internal empty segments rejected** (your request). `/disks/123/` matches and `/disks/123//save` does not.
- **Error logs keep only the error name.** The handler never logs the event, headers, or token.

**Challenges:**
- **An old test failed after the router change.** Phase 1's test expected `GET /health/` to return 404. The new router follows Requirement 1.9, which tolerates one trailing slash, so it returns 200. The test was updated to match, and an empty-segment 404 case replaced it.
- **A property check was too strict.** "The hash does not contain the input" fails for very short inputs, because a hex digest can legitimately contain a string like `a`. The check was limited to 43-character tokens.

**Takeaways:**
- When a rule changes, an old test that fails may be the test that is out of date. Check the requirement before touching the code.
- Run one test file while other work is in progress: `npx vitest --run src/lib/router.test.ts`

**Who did what:**
- **You did:** asked for the empty-segment rule and for the no-idempotency note before implementation.
- **Kiro implemented:** everything listed above. Understanding not confirmed.
- **Check yourself:**
  1. Why is it safe to store a plain SHA-256 of the token without a salt?
  2. Why does the handler depend on a repository interface instead of calling DynamoDB directly?

---

## 2026-11-29 - Phase 2: Spec approved, test library and disk options added

**Covers:** phase-2-disk-persistence, task 1 (1.1)

**What was built:**
- The Phase 2 spec (requirements, design, tasks) was written and approved, with two design changes made before any code: an identity record for token checks, and a `draft` copy of disk metadata that Save publishes.
- `fast-check` was added to the backend dev dependencies.
- `backend/src/lib/diskOptions.ts` holds the allowed colors and label styles in one place. The values are placeholders that Phase 4 can replace.

**Concepts explained:**
- **Eventual consistency:** A GSI (the second lookup path on the table) copies data from the main table a moment after each write, so a query on it can briefly miss an item that was just saved. Reading an item by its main key can be forced to be up to date. That is why the token check reads a small `OWNER#<hash>` item instead of querying the GSI. It is like a CDN cache that lags the origin server. DynamoDB Local does not reproduce the lag, so only a real AWS deployment would have shown the problem.
- **Transactions (`TransactWriteItems`):** Writes several items so that all succeed or none do. The first create writes the identity item and the disk together, so a disk can never exist without a recognised token.
- **Draft vs published fields:** Edits go into a `draft` map on the disk item. Save copies them into the top-level fields in the same single conditional write that bumps the generation. Recipients will read only the top-level fields, so they never see unsaved edits. It works like a git working tree versus a commit.
- **Property-based testing:** Instead of a few hand-picked examples, `fast-check` generates many random inputs and checks that a rule always holds, for example that a token hash never contains the raw token.

**Decisions:**
- **Identity item over GSI-only auth** (your choice). The alternative was accepting the rare false 401. The cost is one tiny new item type.
- **Staged metadata over immediate updates** (your choice). Immediate updates would have shown unsaved renames to recipients later.
- **No idempotency on first create.** Repeating a token-less create makes a second identity and disk. This is documented as a limitation and not fixed.

**Challenges:**
- None hit yet. npm warned that `fsevents` has an install script not covered by `allowScripts`. It was left alone, and its effect is not confirmed.

**Takeaways:**
- When a design relies on a GSI, ask what happens in the first second after a write.
- Local DynamoDB can hide consistency problems that appear on AWS.

**Who did what:**
- **You did:** made the token timing, token transport and frontend scope decisions, and caught the GSI consistency gap, the draft-metadata gap, the empty path segment case, and the create-retry behavior before implementation.
- **Kiro implemented:** the spec documents, the `fast-check` dependency, and `diskOptions.ts`. Understanding not confirmed.
- **Check yourself:**
  1. Why can the token check not simply query the GSI, even though the GSI already contains the token hash?
  2. What does Save copy, and where do recipients read from?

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
