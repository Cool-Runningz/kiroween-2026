# End-to-end testing guide

How to test Floppygram end to end, locally and on the deployed stack, what the rules are, and where things stand. Written for any agent or for the user. It holds no tokens, share links, signed URLs, secrets, account IDs or email addresses, and nothing added to it may either.

## 1. Purpose and where things stand (snapshot, 2026-12-02)

Unit tests prove that one piece of code behaves. End-to-end tests prove that the pieces work together on the real thing: browser, API, database, bucket and host. Some failures (CORS, IAM, index lag, host rewrites) only show up there.

| Item | State |
|---|---|
| Frontend | https://floppygram.vercel.app on Vercel. Config in `frontend/vercel.json` and `frontend/.env.production`. |
| Backend | SAM stack `floppygram` in `us-east-2`, `CREATE_COMPLETE` (9 resources). |
| API | https://c2zg7yushj.execute-api.us-east-2.amazonaws.com/prod/ |
| AWS CLI profile | `kiro-agent` (a local label, set with `aws login --profile kiro-agent`) |
| Amplify | Not used. Amplify Gen 3 service quotas are 0 on this new account and requests are open with AWS Support. Vercel is the host. |
| Existing AWS pieces | The app S3 bucket, the managed SAM stack `aws-sam-cli-managed-default` (with its versioned bucket), and the Budget `Monthly Cost Budget` (25 USD). |
| Local stack | DynamoDB Local, MinIO, SAM Local and Vite, started per `README.md`. |
| Deployed checks done | Read-only stack inspection and public `curl` smoke (section B and C of "11.3" in `docs/phase6-smoke-results.md`): all pass. |
| Deployed checks NOT done | Everything in sections 5 (Vercel part), 6 and 7 below that says "not run yet". The Vercel site itself has not been checked. The matrix V-1 to V-16 is unrecorded on AWS except the parts listed in section 5. |

Where the plan lives: `.kiro/specs/phase-6-polish-and-launch/` (`tasks.md` tasks 11.8 and 13 to 18, `design.md` "Real-AWS verification", matrix V-1 to V-16, and "Who runs what").

## 2. Hard rules for every agent

1. **Never log, print, persist or put in a URL:** a Management_Token, a Sharing_Token, a Share_Link, the ShareTokenSecret, a signed URL, note text, a link's URL or label, file bytes, an AWS account ID, or credentials.
2. **The browser tool echoes URLs.** Avoid navigating with a full share link where you can (use an in-app route, or a context the user already opened). If one appears in tool output, do not copy it into any file, journal entry or message. Delete the disk it belonged to.
3. **Never read the Lambda environment or stack parameters** except through filters that return only names, counts or booleans (for example "is the length 64", "key names"). Never run `get-function-configuration` or `describe-stacks` without `--query`. Never print `sts get-caller-identity` account fields.
4. **Stage files by name only.** Never `git add -A` or `git add .`. Never commit `backend/env.json`, `.env.local`, `tasks.meta.json`, `docs/bugs-and-polish.md`, `dist`, `.aws-sam` or `node_modules`. Run `git status` and `git diff --staged` first. Do not commit unless asked.
5. **Ask before any change under `backend/` or to `backend/template.yaml`.** Explain the change and any AWS concept in plain words. The user is new to backend and AWS.
6. **No new dependency, tool or AWS service without asking.**
7. **Kiro's permission layer blocks agents** from creating or deleting cloud resources and from `git push`. The user runs those. Do not work around a block. Say what was blocked and give the user the command.
8. **The user runs** `sam build`, `sam deploy` (and anything that supplies the ShareTokenSecret) and pushes to GitHub. Agents never ask for or see the secret.
9. **Accessibility is non-negotiable** (`.kiro/steering/accessibility-standards.md`). A fix that changes markup, focus or announcements gets a test, including an axe check.
10. **Test data is throwaway.** Use tiny files and dummy text. Delete every test disk afterwards (section 8).
11. **Record honestly.** Pass, fail or not run. A scan for secret-shaped strings is a pattern check, not proof.

## 3. Check what is running before any test

```bash
lsof -nP -iTCP:8000 -iTCP:9000 -iTCP:9001 -iTCP:3000 -iTCP:5173 -sTCP:LISTEN
```

| Port | Service | Note |
|---|---|---|
| 8000 | DynamoDB Local | Must run with `-sharedDb -inMemory` (see `README.md`). A restart wipes all data and every earlier management token. Rerun `node scripts/create-local-table.mjs` in `backend/`. |
| 9000, 9001 | MinIO (S3 stand-in, console) | One container, `floppygram-minio`. After a restart run `node scripts/create-local-bucket.mjs`. |
| 3000 | SAM Local (the API) | Started by the user. |
| 5173 | Vite dev server | Started by the user. |

Reuse what is listening. **Never start SAM Local or Vite yourself.** If one is missing, give the user the exact command from `README.md` ("Phase 2: run and verify locally" and "Phase 3: file uploads") and wait. Docker containers and the two one-off scripts may be started by an agent. Do not print the MinIO credentials or `backend/env.json` values. `docs/demo-runbook.md` has a pre-flight that checks `SHARE_TOKEN_SECRET` without printing it.

Deployed-only tests need none of these.

## 4. Local test suite

Run in each package. The backend has no build script (it is built by `sam build`, which the user runs).

| Package | Commands | Expected as of 2026-12-02 (update when they change) |
|---|---|---|
| `backend/` | `npm run typecheck`, `npm test` | 382 tests in 29 files |
| `frontend/` | `npm run typecheck`, `npm test`, `npm run build` | 574 tests in 63 files |

Journey scripts need the local stack running (section 3). Run them from `backend/`:

```bash
scripts/phase2-journey.sh   # create, list, get, update, save, stale save, delete, wrong or missing token
scripts/phase3-journey.sh   # photos, notes, links, limits, save, delete
scripts/phase5-journey.sh   # sharing, published view, Keep this, revoke, new link, delete
scripts/check-cors.sh       # preflight checks from http://localhost:5173
```

- Each reads `API_URL` (default `http://127.0.0.1:3000`). Each takes an optional SAM Local log file as its first argument and fails if a token or `X-Amz-Signature` appears in it. Capture SAM Local output to a file to use that.
- `phase3-journey.sh` also talks to DynamoDB Local in the delete-race step (`DYNAMODB_LOCAL_ENDPOINT`, `TABLE_NAME`). That step does not apply on AWS (task 13.7).
- The scripts keep tokens and signed URLs in shell variables and print only PASS, FAIL or SKIP.
- The first request after SAM Local starts can take many seconds.

**What the local stack cannot prove:** DynamoDB Local does not lag its indexes (`GSI1`, `GSI2`) the way AWS does. MinIO is not S3: CORS is one server-wide setting, signed-header enforcement may differ, a missing key may return 404 or 403, and there is no IAM. The `phase3-journey.sh` HEAD 403 case is reported SKIP everywhere because the API cannot produce it.

Accessibility by hand: `docs/a11y-manual-checklist.md`. Automated contrast, zoom and focus results are in `docs/phase6-smoke-results.md` (3.3 to 3.6). The VoiceOver pass is **not run** (the user's choice).

## 5. Deployed-stack smoke checks (curl, no tokens)

Set `API=https://c2zg7yushj.execute-api.us-east-2.amazonaws.com/prod` and `SITE=https://floppygram.vercel.app`.

| Check | Command (status only) | Expect | Status |
|---|---|---|---|
| Health | `curl -s -o /dev/null -w '%{http_code}\n' $API/health` | 200 | Pass (2026-12-02, 11.3) |
| Unknown path | `curl -s -o /dev/null -w '%{http_code}\n' $API/nope` | 404 | Pass (11.3) |
| Disks without token | `curl -s -o /dev/null -w '%{http_code}\n' $API/disks` | 401 | Pass (11.3) |
| Shared disk without token | `curl -s -o /dev/null -w '%{http_code}\n' $API/shared/disk` | 404, generic body, `no-store` | Pass (11.3) |
| CORS, production origin | `curl -s -D - -o /dev/null -X OPTIONS -H 'Origin: https://floppygram.vercel.app' -H 'Access-Control-Request-Method: GET' $API/health` | `access-control-allow-origin` is exactly the production origin | Pass (11.3) |
| CORS, other origins | Same with `Origin: https://evil.example`, `http://localhost:5173`, `null`, and the production origin with a trailing slash | Header absent or only the production value. Never `*`, never the sent origin. | Pass (11.3, and `null`, trailing slash, evil and localhost again on 2026-12-02, section 13 of the smoke results) |
| Vercel home | `curl -s -o /dev/null -w '%{http_code}\n' $SITE/` | 200 | Pass (2026-12-02) |
| Deep links | Same for `$SITE/d` and `$SITE/disks/abc` | 200 and the app's `index.html` after the `vercel.json` rewrite | Pass (2026-12-02): both return 200 with the same body as `/` |
| Static files first | `$SITE/favicon.svg` returns an SVG, not `index.html` | Vercel serves existing files before rewrites | Pass (2026-12-02): 200 `image/svg+xml` |
| Referrer-Policy header | `curl -s -I $SITE/ \| grep -i '^referrer-policy'` | `no-referrer` | Pass (2026-12-02) |
| Meta referrer tag | `curl -s $SITE/ \| grep -c 'name="referrer"'` | 1 | Pass (2026-12-02) |
| Built JS holds no secrets | Done locally on `dist` | 0 matches for 64-hex, `ShareTokenSecret`, `X-Amz-Signature`, `AKIA`/`ASIA` | Pass locally (11.5). Not rechecked on the served files. |

Do not run the journey scripts casually against the deployed API: they create and delete real data. They are task 13.7 (`API_URL=$API`, a few kilobytes of data, expect the lease step to be "not applicable"). Not run yet.

## 6. Browser end to end on the deployed site

Use the chrome-devtools MCP in an isolated context, a throwaway disk, a 1x1 image or other tiny file, and dummy text. Open the creator and recipient views in two separate isolated contexts. Check the console and the network panel for token-bearing S3 URLs (there must be none).

| Check (matrix row) | How | Pass criterion | Status |
|---|---|---|---|
| Site loads, create a disk (D1) | Open the site, create a disk, save | App loads, disk is created, no console errors | Pass (2026-12-02) |
| Browser photo upload to the real bucket (V-5, 13.5) | Add a tiny photo in the editor | Progress shows, confirm succeeds, Polaroid appears, signed `PUT` to S3 succeeds, no token in any S3 URL | Pass (2026-12-02): OPTIONS 200, PUT 200, confirm 200, Polaroid shown |
| Keep this download (Phase 5) | As recipient, open a photo and a letter, press Keep this | "Download started", file downloads with `Content-Disposition: attachment` | Pass (2026-12-02): "Download started" in the browser, and `phase5-journey.sh` confirmed the attachment header on real S3. |
| Share link on and off (V-12, 13.9) | Turn the link on, open it in the recipient context, turn it off, reload | Off shows "This disk was taken back." (410 path) | Pass (2026-12-02) |
| Make a new link (V-11, 13.9) | Make a new link, try the old one, then the new one | Old link: generic "We can't find that disk." New link opens the disk | Pass (2026-12-02). Check against the deleted disk: not run. |
| Index lag (V-10, 13.8) | Create a disk and list at once. Turn sharing on and open the link at once. | Opens within the bounded retries. "Check again" only if lag exceeds them. Record retries. | No lag seen in one browser sample or the three script runs. Not conclusive. |
| Creator preview | From My Disks, open preview of a saved disk and a never-saved disk | Saved: banner and desk. Never saved: "Nothing to preview yet" | Not run yet on AWS (passed locally, 7.6) |
| Delete sweeps S3 (V-8, V-9) | Delete a disk that has a photo and a share link, then use the read-only S3 count (section 7) | Link answers the generic 404. Zero objects left under the disk's prefixes. | Pass (2026-12-02): 0 objects, only identity items left, both links 404 after delete (journey script). |
| Reduced motion | Emulate `prefers-reduced-motion: reduce`, check `document.getAnimations().length` on sleeve, CRT, desk, dialogs | 0 | Pass locally (5.1). Deployed: 0 animations on three public screens (2026-12-02). Sleeve, desk and dialogs not run. |
| Sleeve and sound gating | Load the recipient sleeve with an `AudioContext` wrapper. Click "Open it". Mute, reload. | No `AudioContext` before the click. Mute persists and plays nothing. | Pass locally (5.2, 5.6). Not run yet on the deployed site. Audible check is the user's. |
| Keyboard and focus | Tab through sleeve, desk, item dialog, Share dialog. Esc closes the dialog and focus returns to the opener. | Visible focus, dialog traps focus | Pass locally (3.5). Not run yet on the deployed site. |
| 320 px, 200% zoom | Resize, check no horizontal scroll | None | Pass locally (3.4, 3.6). Deployed: no horizontal scroll at 320 px on three public screens (2026-12-02). 200% zoom not run. |
| Phone widths (15.2) | 360, 390, 430 px with touch emulation | No overlap, controls at least 24 by 24 px | Not run yet (gated by 15.1) |
| No `Referer` carries a share link | Inspect the network request headers on outbound requests from the recipient page | None | Not run yet |

Real-AWS rows V-6 (signed-header enforcement), V-7 (missing-key HEAD), V-13 (journeys) and V-14 (latency) passed on 2026-12-02 (smoke results, "13 second pass"). V-16 (lock-down repeat) passed after the lock-down redeploy on 2026-12-02 (smoke results, "13 lock-down redeploy").

## 7. Real-AWS checks with the AWS MCP (read-only)

Region `us-east-2`, profile `kiro-agent`. Every call returns names, counts or booleans only. Find the bucket name from the stack, never guess it:
`cloudformation describe-stack-resource --stack-name floppygram --logical-resource-id FloppygramBucket --query StackResourceDetail.PhysicalResourceId --output text`. Do not paste the name into tracked files.

| Check (row) | Call and query | Safe output looks like | Status |
|---|---|---|---|
| Stack shape (V-1) | `cloudformation describe-stack-resources --stack-name floppygram --query 'StackResources[].[ResourceType,ResourceStatus]'` | 9 rows, all `CREATE_COMPLETE`, types only RestApi, Deployment, Stage, S3 Bucket, Lambda Function, Lambda Permission x2, IAM Role, DynamoDB Table. No NAT, EC2, EIP. | Pass (11.3). Recheck after any redeploy. |
| Bucket privacy (V-2) | `s3api get-public-access-block --bucket <b> --query 'PublicAccessBlockConfiguration'` | all four values `true` | Pass (11.3) |
| No bucket policy (V-2) | `s3api get-bucket-policy --bucket <b>` | `NoSuchBucketPolicy` error | Pass (2026-12-02) |
| Anonymous GET (V-2) | Unsigned `curl -s -o /dev/null -w '%{http_code}'` on a committed key | 403 | Not run yet (needs an object) |
| Lifecycle | `s3api get-bucket-lifecycle-configuration --bucket <b> --query 'Rules[].[ID,Status,Filter.Prefix,Expiration.Days]'` | `ExpirePendingUploads`, `Enabled`, `uploads/pending/`, 7 | Pass (11.3) |
| CORS list | `s3api get-bucket-cors --bucket <b> --query 'CORSRules[].AllowedOrigins'` | production origin plus `http://localhost:5173` until the lock-down edit (13.13), then the production origin only | Pass: production origin only after the lock-down redeploy (2026-12-02) |
| Table mode (V-2) | `dynamodb describe-table --table-name <t> --query 'Table.BillingModeSummary.BillingMode'`, and `describe-continuous-backups` for PITR | `PAY_PER_REQUEST`, PITR `DISABLED` | Pass (11.3) |
| Lambda settings | `lambda get-function-configuration --function-name <f> --query '[Runtime,Architectures[0],MemorySize,Timeout]'` | `nodejs24.x`, `arm64`, 256, 10 | Pass (11.3) |
| Lambda env names only | `--query 'keys(Environment.Variables)'` | key names, never values | Pass (11.3) |
| Env booleans | JMESPath comparisons that return `true` or `false` (for example the origin equals the production origin, `length(Environment.Variables.SHARE_TOKEN_SECRET)==\`64\``) | `true`, `true` | Pass (11.3) |
| Parameter masking | `describe-stacks --query "Stacks[0].Parameters[?ParameterKey=='ShareTokenSecret'].ParameterValue \| [0] == '****'"` | `true` | Pass (11.3) |
| Log hygiene (V-15, 13.10) | `logs filter-log-events --log-group-name <g> --filter-pattern '"X-Amz-Signature"' --query 'length(events)'`, and a token-shaped pattern | `0` for each. Counts only, never the matching lines. If not 0, stop and treat it as an incident. | Pass (2026-12-02): 0 for signature, credential, bearer, share fragment, note text. Four hex-shaped matches are the runtime's own `INIT_START` ARN hash. |
| Bucket object count | `s3api list-objects-v2 --bucket <b> --prefix uploads/ --query 'length(Contents \|\| \`[]\`)'` | integer | Pass (2026-12-02): 0 after cleanup |
| Residue | `cloudformation list-stacks --query 'StackSummaries[?StackStatus!=\`DELETE_COMPLETE\`].StackName'` | `floppygram` and `aws-sam-cli-managed-default` only | Matched after Stage B cleanup (9.12). Recheck. |

`us-east-1` cannot be inspected (`ListStacks` is denied there by a service control policy), so nothing was checked in that region.

## 8. Cleanup after testing

1. Delete every throwaway disk through the app (Delete on My Disks) or `DELETE /disks/{diskId}` with the management token in a shell variable, never printed.
2. Confirm My Disks shows "Your shelf is empty." for the test identity.
3. Read-only checks: the object count under `uploads/` (section 7) is 0 for the test disks, and the table has no leftover items. Pending uploads that were abandoned expire after 7 days under the lifecycle rule.
4. Clear browser storage in the test context, close the page, clear the clipboard if a link or token was copied.
5. Keep only the Demo disk and its spare if the demo needs them (task 17.8).
6. **Teardown** (`README.md`, "Teardown") is **not to be run** until the user says the demo period is over. It deletes the stack, the bucket contents, the log groups and, after a shared-use check, the managed SAM stack.

## 9. Known gaps, open items and where to record results

Known gaps (see also `README.md` known limitations and `docs/phase6-smoke-results.md`):

- The Vercel rewrite, the `Referrer-Policy` header and the favicon on the served site are UNVERIFIED until the user pushes and Vercel deploys.
- Task 11.5 (production deploy and in-browser checks) and 11.6 to 11.8 are open or in progress. Tasks 13 to 18 are not run.
- Signed-header enforcement on real S3 (V-6), HEAD behaviour on a missing key (V-7) and index lag (V-10) are unproven on AWS.
- VoiceOver pass not run. Real Cmd-plus zoom on four screens still worth doing. Audible sound check belongs to the user.
- Budget email subscription confirmation is UNVERIFIED. The optional CloudWatch `EstimatedCharges` alarm was not created.
- Accepted: a signed URL stays valid until it expires even after the link is revoked (5-minute preview, 60-second Keep this, 15-minute upload). No throttling. Whoever holds a management token controls that identity.
- The S3 CORS rule still lists localhost until the lock-down edit (13.13).

Recording results:

- `docs/phase6-smoke-results.md`: one section per task, each check as pass, fail or not run, with the date and the method. No tokens, share links, signed URLs, note text, account IDs or emails.
- `docs/build-journal.md`: a new entry directly under the file header, separated by a line containing only `---`, in the hook's format (heading `## YYYY-MM-DD - Phase N: title`, then Covers, What was built, Concepts explained, Decisions, Challenges, Takeaways, Who did what with "Understanding not confirmed" and a "Check yourself" question).
- `docs/bugs-and-polish.md`: local only, excluded through `.git/info/exclude`. Never commit it.
- Do not change task status in `tasks.md`. The orchestrator or the user does that.

## 10. Quick start for a new agent

1. Read `.kiro/specs/phase-6-polish-and-launch/tasks.md`: the "Rules that apply to every task", then the open tasks (11.5 to 11.8, then 13 to 18).
2. Read the newest two or three entries in `docs/build-journal.md`.
3. Read `docs/phase6-smoke-results.md` for what has actually passed. Trust it over memory.
4. Read this file.
5. Read `README.md` for start commands and Teardown, `docs/demo-runbook.md` for the local fallback, and `design.md` "Who runs what".
6. Check the ports (section 3) and `git status` before touching anything.
7. Run the local suites (section 4), then the deployed smoke (section 5), then the browser (section 6) and read-only AWS checks (section 7).
8. Record results (section 9), clean up (section 8), and stop for approval at each checkpoint.
