# Floppygram

![Floppygram landing page: a floppy disk, Polaroids, a sticky note and a small CRT on a green desk](frontend/public/og-image.png)

**Live site: https://floppygram.vercel.app** (no account needed)

Floppygram turns a floppy disk into a gift. You fill a virtual floppy with photos, a letter, and a few links, give it a color and a label, and send one private link. The person who gets it slides the disk into a small retro computer on a warm desk and opens each memory as a Polaroid, a sheet of lined paper, or a luggage tag. Built for Kiroween 2026 (Resurrection category), bringing a dead medium back to carry something personal.

**Try it in about a minute**
1. Open the site and choose **Make a floppy disk**. Pick a color, a title, and a short message.
2. Add a photo, write a letter, and paste a link. Choose **Publish**.
3. Choose **Share**, copy the link, and open it in a private window to see what the recipient sees.

**What it is built with:** React, TypeScript and Tailwind on Vercel. The backend is serverless AWS (API Gateway, one Lambda, DynamoDB, and a private S3 bucket) defined with AWS SAM. Uploaded files stay private and are served through short-lived signed links. The project brief is in [docs/project-brief.md](docs/project-brief.md).

## How we used Kiro

Everything Kiro uses lives in [`.kiro/`](.kiro/), which is committed with the code. Kiro proposed plans and implemented tasks; the developer reviewed each document and made the product and architecture decisions.

### Specs

Each phase gets its own focused spec instead of one large spec for the whole project.

- **Phase 1, Technical Foundation** ([`.kiro/specs/phase-1-technical-foundation/`](.kiro/specs/phase-1-technical-foundation/)) used the design-first workflow. Most architecture decisions were settled during planning, so the [design](.kiro/specs/phase-1-technical-foundation/design.md) came first, the [requirements](.kiro/specs/phase-1-technical-foundation/requirements.md) were derived from it, and the [task plan](.kiro/specs/phase-1-technical-foundation/tasks.md) followed. Each document went through review rounds before the next one started. The task plan maps every task to the requirements it satisfies.
- **Phase 2, Disk Persistence** ([`.kiro/specs/phase-2-disk-persistence/`](.kiro/specs/phase-2-disk-persistence/)) used the requirements-first workflow. Three open decisions were settled with the developer before the [requirements](.kiro/specs/phase-2-disk-persistence/requirements.md) were written: the management token is created on the first disk save, it travels in the `Authorization` header, and the frontend is limited to API client functions plus a dev-only test page.
- **Phase 3, File Uploads and Storage** ([`.kiro/specs/phase-3-file-uploads/`](.kiro/specs/phase-3-file-uploads/)) used the requirements-first workflow. The [requirements](.kiro/specs/phase-3-file-uploads/requirements.md) were written with four decisions deliberately left open for the developer: how S3 is tested without an AWS account, whether notes and links ship alongside photos, how much frontend the phase includes, and how edits and removals are exposed in the API. Each is recorded with options, tradeoffs and a recommendation, and the affected requirements stay conditional until it is answered.
- **Phase 4, Desk Experience** ([`.kiro/specs/phase-4-desk-experience/`](.kiro/specs/phase-4-desk-experience/)) used the requirements-first workflow. The [requirements](.kiro/specs/phase-4-desk-experience/requirements.md) left fourteen open decisions for the developer, each with options, tradeoffs and a recommendation, and the [design](.kiro/specs/phase-4-desk-experience/design.md) records the recommended default for each, which the developer accepted. The developer approved adding `fast-check` and kept a frontend translation table from the curated colors and label styles to the existing backend values, so the backend did not change. The Magic Patterns project was the single source of truth for the visuals, read live and read-only through MCP. The developer built the Creator Desk frame in Magic Patterns from a brief Kiro wrote, and Kiro then ported it to React components.
- **Phase 5, Sharing** ([`.kiro/specs/phase-5-sharing/`](.kiro/specs/phase-5-sharing/)) used the requirements-first workflow. The [requirements](.kiro/specs/phase-5-sharing/requirements.md) listed thirteen open decisions with options, tradeoffs and a recommendation, and the [design](.kiro/specs/phase-5-sharing/design.md) assumed the recommended option for each. Before the design, a review pass found three blockers in the requirements and fixed them: a hash-only sharing token cannot be shown again in the Share dialog, the eventually consistent `GSI2` index can lag behind a revoked or regenerated link, and a recipient's paged file read could straddle a Save. The developer then approved the backend decisions: a link derived from a server secret so it can be shown again and replaced with a confirmed "Make a new link", a short-lived download URL minted when "Keep this" is pressed, and one new `template.yaml` parameter for the secret. The developer also changed the design to leave the recipient token in the address-bar fragment so a refresh keeps access.
- **Phase 6, Polish and Launch** ([`.kiro/specs/phase-6-polish-and-launch/`](.kiro/specs/phase-6-polish-and-launch/)) used the requirements-first workflow. The [requirements](.kiro/specs/phase-6-polish-and-launch/requirements.md) cover polish, a security review, the first deployment and demo preparation, and add no product features. This phase is in progress and nothing is deployed yet.

### Steering

Five steering files in [`.kiro/steering/`](.kiro/steering/) are included in every Kiro conversation, so decisions carry over between sessions and phases:

- [`product-context.md`](.kiro/steering/product-context.md): what Floppygram is, MVP scope, and deferred features.
- [`tech-conventions.md`](.kiro/steering/tech-conventions.md): tech stack, the DynamoDB data model, save and upload consistency rules, and coding conventions.
- [`aws-security-cost.md`](.kiro/steering/aws-security-cost.md): AWS security patterns, free-tier notes, and cost safeguards.
- [`accessibility-standards.md`](.kiro/steering/accessibility-standards.md): keyboard, screen-reader, contrast, and reduced-motion requirements.
- [`design-language.md`](.kiro/steering/design-language.md): the approved visual direction (warm desk, small CRT, tactile objects), type and color rules, and MVP design scope. Full handoff for UI work is in [`docs/design/`](docs/design/README.md).

### Hooks

- [`build-journal.json`](.kiro/hooks/build-journal.json) runs after each spec task finishes. It decides whether the task was a milestone and, if so, adds an entry to [docs/build-journal.md](docs/build-journal.md) explaining what was built, the concepts behind it, the decisions, and the problems hit. Each entry separates what the developer did from what Kiro implemented, and adds "check yourself" questions, because this project is also a way to learn backend and AWS development.

### Spec task execution with sub-agents

Kiro ran the Phase 1 tasks through execution sub-agents and tracked their status in the task plan. Tasks that touched different files ran in parallel, following the dependency graph at the end of [`tasks.md`](.kiro/specs/phase-1-technical-foundation/tasks.md). Tasks that all edited `template.yaml` ran one at a time.

## Quick start: run the whole app locally
This runs everything on your machine with no AWS account. You need Node.js, Docker, and the [AWS SAM CLI](https://docs.aws.amazon.com/serverless-application-model/latest/developerguide/install-sam-cli.html). Use one terminal per long-running command (steps 1, 2, 5 and 6). The later phase sections below explain each piece in detail.

1. **DynamoDB Local** (the database):
   ```bash
   docker run -d --name floppygram-dynamodb -p 8000:8000 amazon/dynamodb-local \
     -jar DynamoDBLocal.jar -sharedDb -inMemory
   ```
2. **MinIO** (stands in for S3). Pick your own local-only user and password and keep them out of git:
   ```bash
   docker run -d --name floppygram-minio -p 9000:9000 -p 9001:9001 \
     -e MINIO_ROOT_USER=<your local user> \
     -e MINIO_ROOT_PASSWORD=<your local password> \
     -e MINIO_API_CORS_ALLOW_ORIGIN=http://localhost:5173 \
     ghcr.io/coollabsio/minio:RELEASE.2025-10-15T17-29-55Z \
     server /data --console-address ":9001"
   ```
3. **Create the table and bucket**, from `backend/` (export the same MinIO user and password first):
   ```bash
   export MINIO_ROOT_USER=<your local user> MINIO_ROOT_PASSWORD=<your local password>
   node scripts/create-local-table.mjs
   node scripts/create-local-bucket.mjs
   ```
4. **Local settings.** Copy `backend/env.json.example` to `backend/env.json` (it is gitignored) and fill in the MinIO user and password. For `SHARE_TOKEN_SECRET`, use any long random value, for example the output of `openssl rand -base64 32`. These values are for local use only. Never commit `env.json` or reuse the secret from a deployed stack.
5. **The API**, from `backend/`:
   ```bash
   sam build
   AWS_ACCESS_KEY_ID=local AWS_SECRET_ACCESS_KEY=local sam local start-api --port 3000 --env-vars env.json
   ```
   The two `AWS_...` values are placeholders. SAM Local looks for AWS credentials on every request. If you have run `aws login`, it finds that session instead, and once the session expires every request fails with a `502` and the app says it can't reach Floppygram. Setting these variables avoids that. Nothing here talks to real AWS.
6. **The app**, from `frontend/`:
   ```bash
   npm install
   npm run dev
   ```
   Open `http://localhost:5173`.

Notes:
- The local database is in memory. If the DynamoDB container restarts, the data is gone and you need to rerun the table script and create new disks.
- Run `sam build` again after you change anything in `backend/src`.
- To use the real deployed API, run `sam deploy` in a terminal where the two `AWS_...` variables are not set.

## Local development

### Create the local DynamoDB table

1. Start DynamoDB Local (requires Docker):

   ```bash
   docker run --rm -p 8000:8000 amazon/dynamodb-local \
     -jar DynamoDBLocal.jar -sharedDb -inMemory
   ```

2. In another terminal, create the table (no AWS CLI needed):

   ```bash
   cd backend
   node scripts/create-local-table.mjs
   ```

   The script creates `FloppygramTable` (PK/SK, GSI1, GSI2, on-demand billing) at `http://localhost:8000`. It sets dummy credentials and region `us-east-1` if none are configured. Override the defaults with `DYNAMODB_LOCAL_ENDPOINT` or `TABLE_NAME`.

   The database is in-memory, so rerun the script each time DynamoDB Local restarts. Running it again against the same instance is safe: it reports that the table already exists and exits 0.

## Phase 2: run and verify locally

Phase 2 (disk persistence) runs entirely on your machine. It needs no AWS account, AWS credentials, or AWS CLI, and nothing is deployed. Run each long-running command in its own terminal.

1. **DynamoDB Local** (requires Docker). Use the `docker run` command from the section above.
2. **Create the table**, from `backend/`:

   ```bash
   node scripts/create-local-table.mjs
   ```

3. **SAM Local**, from `backend/`. Copy `env.json.example` to `env.json` first if you have not already. It supplies `DYNAMODB_ENDPOINT`, `TABLE_NAME`, `BUCKET_NAME`, and `ALLOWED_ORIGIN`.

   ```bash
   sam build
   sam local start-api --port 3000 --env-vars env.json
   ```

4. **Vite dev server**, from `frontend/`:

   ```bash
   npm run dev
   ```

   Open `http://localhost:5173`. In development the page includes a dev-only test page for exercising the disk API.

5. **Run the checks**, from `backend/`, in another terminal:

   ```bash
   scripts/phase2-journey.sh
   scripts/check-cors.sh
   ```

   `phase2-journey.sh` walks the whole flow with `curl` (create, list, get, update, save, stale save, delete, wrong or missing token). It reads `API_URL` (default `http://127.0.0.1:3000`). To also check that the management token never appears in logs, capture SAM Local output to a file and pass that file as an argument. `check-cors.sh` sends preflight requests from `http://localhost:5173` and checks the CORS headers.

Unit tests need none of the above. Run `npx vitest --run` in `backend/` or `frontend/`.

**Data is lost on restart.** DynamoDB Local runs in memory. When it restarts, all data is wiped and every management token issued before then stops working. Rerun the table script and create new disks.

## Phase 2 known limitations

These gaps are deliberate. Later phases and the Phase 4 UI are expected to handle them.

- **Lost create response.** The first `POST /disks` returns the management token once. If that response is lost (network failure, closed tab), the disk exists but its creator cannot manage it. The Phase 4 UI is expected to mitigate this.
- **No idempotency on first create.** Repeating a `POST /disks` that has no token creates a separate identity, a new management token, and a separate disk. The earlier identity and disk stay unreachable by the new token. A client that still holds its original token should send it. Idempotency keys and deduplication are out of scope for the MVP. This is the retry variant of the lost create response above.
- **Identity items persist.** Deleting every disk in a management identity does not delete the identity. The token stays valid and `GET /disks` returns an empty list. The storage cost is tiny and accepted.
- **The token controls everything.** Anyone holding a management token can manage all disks in its identity. Losing the token means losing access.
- **The 50-disk limit is approximate.** It applies per management identity, does not limit how many identities a caller can create, and there is no rate limiting in Phase 2.
- **Eventually consistent list.** `GET /disks` and the 50-disk count read `GSI1`, which is eventually consistent on AWS, so a just-created disk can be briefly missing from a list. DynamoDB Local does not reproduce this. The journey script retries list checks to allow for it.
- **Draft versus published.** Edits (`PUT /disks/{diskId}`) change only the draft. Save copies the draft into the published fields (`name`, `creatorLabel`, `colors`, `labelStyle`) and increments `publishedGeneration`. Phase 2 responses show the draft values. Phase 5 recipient views are expected to read the published fields and treat a disk with no `savedAt` as not yet shared.
- **Not deployed.** The Phase 1 deployment tasks remain on hold, and Phase 2 has not been deployed to AWS.

## Phase 3: file uploads, run and verify locally

Phase 3 (photos, notes, links) also runs entirely on your machine. It needs no AWS account, AWS credentials, or AWS CLI, and nothing is deployed. MinIO stands in for S3. Run each long-running command in its own terminal.

1. **DynamoDB Local** and the **table**: same as Phase 2.
2. **MinIO** (requires Docker). The official MinIO images can no longer be pulled, so this uses a pinned community rebuild of the last release. Choose your own local-only root credentials and do not commit them. Do not publish the ports beyond your machine.

   ```bash
   docker run -d --name floppygram-minio -p 9000:9000 -p 9001:9001 \
     -e MINIO_ROOT_USER=<your local user> \
     -e MINIO_ROOT_PASSWORD=<your local password> \
     -e MINIO_API_CORS_ALLOW_ORIGIN=http://localhost:5173 \
     ghcr.io/coollabsio/minio:RELEASE.2025-10-15T17-29-55Z \
     server /data --console-address ":9001"
   ```

   MinIO needs a few seconds to start. Check it with `curl http://localhost:9000/minio/health/live`.

3. **Create the bucket**, from `backend/`. The script reads `MINIO_ROOT_USER` and `MINIO_ROOT_PASSWORD` from your environment, so export the same values you gave the container.

   ```bash
   node scripts/create-local-bucket.mjs
   ```

   It creates `floppygram-local-bucket` and a 7-day expiration rule on `uploads/pending/` only, then reads the rule back. It is safe to re-run. Override the defaults with `S3_LOCAL_ENDPOINT` or `BUCKET_NAME`. It does not set CORS (see the limitations below).

4. **Set `env.json`**, in `backend/`. Copy `env.json.example` if you have not already, and fill in the MinIO keys. `env.json` is gitignored; never commit real values.

   | Key | Value |
   | --- | --- |
   | `S3_ENDPOINT` | `http://host.docker.internal:9000`. How the Lambda container reaches MinIO. |
   | `S3_PUBLIC_ENDPOINT` | `http://localhost:9000`. The host that goes into signed URLs, so the browser can reach MinIO. |
   | `S3_ACCESS_KEY_ID` | `<your local MinIO access key>` (the root user above) |
   | `S3_SECRET_ACCESS_KEY` | `<your local MinIO secret key>` (the root password above) |

5. **SAM Local** and **Vite**: same commands as Phase 2.
6. **Run the checks**, from `backend/`, in another terminal:

   ```bash
   scripts/phase3-journey.sh
   scripts/check-cors.sh
   ```

   `phase3-journey.sh` walks photos, notes, links, limits, save and delete with `curl`. Like the Phase 2 script it reads `API_URL` and takes an optional SAM Local log file to scan for leaked tokens and signed-URL text. It also talks to DynamoDB Local for one step, so `DYNAMODB_LOCAL_ENDPOINT` and `TABLE_NAME` apply. `check-cors.sh` sends preflight requests from `http://localhost:5173` to the API.

### Phase 3 constants

| Limit | Value |
| --- | --- |
| Per file | 10 MB |
| Per disk | 25 MB |
| Items per disk | 100 |
| Upload URL lifetime | 15 minutes |
| Download URL lifetime | 5 minutes |

## Phase 3 known limitations

- **Upload-time size enforcement is unproven on real S3.** MinIO rejected a mismatched length and type in the local check. Real S3 has not been tested. Presigned `PUT` is kept provisionally; presigned POST with `content-length-range` is the documented fallback. `HeadObject` at confirmation is the authority either way.
- **The 25 MB cap is a reservation cap, not a physical bound.** An oversized object can be stored temporarily under `uploads/pending/`. It is never promoted, and is deleted on failed verification or expires after 7 days.
- **Signed URLs stay valid until they expire.** This includes download URLs after a share revoke or disk delete, and an upload URL issued before a disk delete. A late upload is removed by the 7-day lifecycle rule.
- **Orphans and leftovers.**
  - A copy made by a confirmation that crashed before finalizing stays until the creator retries, cancels, or deletes the disk.
  - Removed and replaced photos keep their S3 objects until the disk is deleted, so storage no longer counted toward capacity can accumulate.
  - Superseded and removed items stay as rows until the disk is deleted, so stored rows can exceed 100.
  - Abandoned pending objects expire after 7 days, but their photo items stay until cancelled.
- **Delete can ask you to retry.** After a crashed confirmation, `DELETE` can return a retryable `409` for a short lease period. A disk being deleted is hidden until the delete completes.
- **No rate limiting** on upload requests.
- **MinIO and S3 CORS differ.** MinIO Community has no per-bucket CORS. Local CORS is the server-wide `MINIO_API_CORS_ALLOW_ORIGIN` variable set on the container, while the deployed bucket uses per-bucket `CorsRules` in `template.yaml`. A passing local CORS check does not prove the deployed rules.
- **No real-bucket check yet.** Signing, CORS, the `HeadObject` 404 on a missing key, and signed-header enforcement have only been checked against MinIO. One real-bucket check is deferred until an AWS account exists.
- **Not deployed.** Phase 3 has not been deployed to AWS.

## Phase 4: the creator desk, run and verify locally

Phase 4 is the creator-facing interface in `frontend/`. It uses the same local stack as Phases 2 and 3: DynamoDB Local, the table script, MinIO, the bucket script, `env.json`, SAM Local and the Vite dev server. Use the commands from those sections. No AWS account is needed and nothing is deployed.

From `frontend/`:

```bash
npm run dev        # Vite dev server at http://localhost:5173
npm run typecheck
npm test           # vitest --run
```

The manual accessibility checklist is [docs/a11y-manual-checklist.md](docs/a11y-manual-checklist.md).

## Phase 4 known limitations

- **No item reordering.** The backend returns no creation order, so the desk orders items by type, then `addedInGeneration`, then `fileId`. There are no reorder controls (Open Decision 6, Option A). An edited note or link gets a new `fileId`, so it can move position.
- **No `labelLine`.** The second label line from the design is omitted. The label shows the disk name only (Open Decision 9, Option A).
- **Ghost Edition is only the ghost mark on the disk label.** It is stored as a marker in the `colors` array. The desk, the My Disks shelf and the sleeve do not treat it as a separate look.
- **Mute control wording is open.** The mute button uses `aria-pressed` and a name that states the current state, as Requirement 14.3 says. The Magic Patterns frame changes only the name. The developer has not decided between them.
- **Unsaved state is unknown after a reload.** Unsaved changes are tracked for the current browser session only. After a reload the app cannot tell whether the working state differs from the saved one.
- **Nothing is verified against real S3.** Uploads and previews were only run against MinIO.
- **The manual checklist has not been run.** [docs/a11y-manual-checklist.md](docs/a11y-manual-checklist.md) (contrast, 320 px, VoiceOver) is still unchecked. The jsdom axe tests cannot judge color contrast.
- **No mobile layouts.** Desktop and tablet only, with no horizontal scrolling at 320 px (Open Decision 10, Option A).
- **Not deployed.** Phase 4 has not been deployed.

## Teardown

**Do not run any of these steps until the demo period is over and you have decided to remove everything.** Nothing here has been run. The steps are written so you can follow them months from now without remembering the project.

Nothing in AWS deletes leftovers by itself. Anything you skip stays in your account and may keep costing money. When you finish, the Share links and the production site (`<app-name>.amplify.app`) stop working.

All commands use region `us-east-2` and the AWS CLI profile `kiro-agent` (a local label on your computer, not an AWS name). Sign in first with `aws login --profile kiro-agent`. Replace `<...>` placeholders yourself.

1. **Empty the app bucket first.** CloudFormation cannot delete a stack whose bucket still holds objects, and the stack delete fails. The template has no bucket output, so read the name from the stack's resources (never type a guessed name):

   ```bash
   aws cloudformation describe-stack-resource --stack-name floppygram --logical-resource-id FloppygramBucket \
     --query StackResourceDetail.PhysicalResourceId --output text --region us-east-2 --profile kiro-agent
   aws s3 rm s3://<bucket-name> --recursive --region us-east-2 --profile kiro-agent
   ```

2. **Delete the stack.** This removes the table, bucket, Lambda, API and the Lambda's role.

   ```bash
   sam delete --stack-name floppygram --region us-east-2 --profile kiro-agent
   ```

   If `sam delete` offers to delete the managed artifact stack, answer no here and do step 3 on purpose. (UNVERIFIED: the exact prompts.) Alternative: `aws cloudformation delete-stack --stack-name floppygram`, then wait for `DELETE_COMPLETE`.

3. **Managed SAM artifact stack `aws-sam-cli-managed-default`.** This is a separate stack with its own lifecycle. Deleting `floppygram` does not remove it.
   - Check first whether other SAM projects in this account and region use it (`aws cloudformation list-stacks --region us-east-2 --profile kiro-agent`). If so, leave it and write that down.
   - Otherwise empty its bucket, then delete the stack. The bucket is **versioned**, so `s3 rm` is not enough: delete every object version and every delete marker. Find the bucket name in the `SourceBucket` output of that stack, list with `aws s3api list-object-versions --bucket <managed-bucket>`, and remove each entry with `aws s3api delete-object --bucket <managed-bucket> --key <key> --version-id <id>`. Repeat the list until it shows no `Versions` and no `DeleteMarkers` (long lists are paged).
   - Then: `aws cloudformation delete-stack --stack-name aws-sam-cli-managed-default --region us-east-2 --profile kiro-agent`.

4. **Delete the Lambda log groups.** They can outlive the stack.

   ```bash
   aws logs describe-log-groups --log-group-name-prefix /aws/lambda/floppygram --query 'logGroups[].logGroupName' --region us-east-2 --profile kiro-agent
   aws logs delete-log-group --log-group-name <name> --region us-east-2 --profile kiro-agent
   ```

5. **Delete the Amplify app.** First `aws amplifygen3 integration list` to confirm the app has none (none are planned). Then:

   ```bash
   aws amplifygen3 app delete --app floppygram --yes
   ```

   Per the Amplify skill notes, this removes the app's environments and deployments, and each environment's IAM role if the CLI created it (a role it cannot delete is only a warning). It leaves the app's log groups. Then:
   - List `/aws/amplifygen3/floppygram` log groups with `aws logs describe-log-groups --log-group-name-prefix /aws/amplifygen3/floppygram --query 'logGroups[].logGroupName'` and delete each with `aws logs delete-log-group --log-group-name <name>`. (UNVERIFIED: what else the app delete leaves behind. Not observed.)
   - The CLI-created environment role (PowerUserAccess attached): look at `aws iam list-roles --query 'Roles[].RoleName'` for a role that Amplify created, and remove it only if it is still there. (UNVERIFIED: the role's name. Detach its policy before deleting the role.)
   - If you ever used the Vercel fallback, delete that Vercel project (Project settings, Delete) and revoke Vercel's access to GitHub.

6. **Billing alerts, if you want them gone.** Delete the AWS Budget named `Monthly Cost Budget` (console: Billing and Cost Management, Budgets). No CloudWatch billing alarm was created. If you made one later, delete it, and its SNS topic, in `us-east-1`.

7. **Stage B test leftovers.** There should be no stack named `fgtest-maskprobe-*` and no object versions under that prefix in the managed bucket (if you kept that bucket, check it). This is a placeholder check until the test is run or declined.

8. **The GitHub repository is not part of AWS teardown.** Delete or keep it separately.

### Confirm each is gone

Read-only. Each should show nothing for `floppygram`, or only `DELETE_COMPLETE`:

```bash
aws cloudformation list-stacks --region us-east-2 --profile kiro-agent --query 'StackSummaries[?contains(StackName, `floppygram`) || contains(StackName, `fgtest-maskprobe`) || contains(StackName, `aws-sam-cli-managed`)].[StackName,StackStatus]' --output text
aws dynamodb list-tables --region us-east-2 --profile kiro-agent
aws s3 ls --profile kiro-agent
aws logs describe-log-groups --log-group-name-prefix /aws/lambda/floppygram --region us-east-2 --profile kiro-agent
aws logs describe-log-groups --log-group-name-prefix /aws/amplifygen3 --region us-east-2 --profile kiro-agent
aws amplifygen3 app list
aws iam list-roles --query 'Roles[].RoleName' --profile kiro-agent
```

Also check the Budgets console and, if you ever used it, the Vercel dashboard. The `amplifygen3` commands may need `--region us-east-2` (an app lives in the region it was created in).
