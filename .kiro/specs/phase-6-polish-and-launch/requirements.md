# Requirements Document

## Introduction

Phase 6 is the last phase in `docs/project-brief.md` (section 15, "Polish and submission"). It takes the finished local build and turns it into something the Kiroween 2026 judges can open: an accessibility review, motion and sound polish, a security review, a first deployment, checks against real AWS, final smoke testing and demo preparation. It adds no product features.

Phases 1 to 5 are finished for local development only. Nothing is deployed and no AWS account is known to exist (the AWS CLI is not installed and `samconfig.toml` names region `us-east-1`, but the account and its creation date are unknown). Everything about AWS so far has been checked against DynamoDB Local and MinIO, which differ from the real services in the ways this document lists in Requirement 10.

Baseline checked while writing this document: `npm test` passes with 382 backend tests in 29 files and 562 frontend tests in 62 files. `npm run build` has never been run in Phase 5 and is not yet confirmed. All five local services were already running (DynamoDB Local on 8000, MinIO on 9000 and 9001, SAM Local on 3000, Vite on 5173).

This document changes no code, template or README. It stops for approval before design.md is written.

### Scope boundary

In scope:
- (a) the baseline check (tests, typecheck, production build);
- (b) the accessibility review: the manual VoiceOver checklist, the browser contrast pass, zoom and focus checks, and fixes for what they find;
- (c) motion and sound polish;
- (d) the security review;
- (e) production configuration and the first deployment (SAM backend, AWS Amplify Hosting frontend; Vercel is the documented fallback) *[Change approved by the user 2026-12-01]*;
- (f) checks against real AWS for things only checked locally;
- (g) teardown and cost guardrails;
- (h) final smoke testing and demo preparation.

Out of scope (boundary only, not designed here):
- time capsules, Cognito and accounts, and every other item on the deferred list in `product-context.md`;
- dedicated mobile layouts and the guided tour, unless the user brings them in through Open Decision 6;
- stretch goals (draggable objects, "spill", drag-to-insert disk, night mode);
- a separate production environment (the brief says one development deployment is enough);
- new infrastructure such as a custom domain, WAF, a secrets service or CI pipelines, unless the user approves it after the question is asked.

### How this phase depends on the user

Several parts need things only the user can do: create or confirm an AWS account, run long-running servers, run VoiceOver, and approve each backend or template change. Where that is not possible in time, Open Decision 1 describes a polished-local-demo fallback and Requirement 13 keeps that fallback working.

## Glossary

- **Floppygram_App**: The product as a whole: the React frontend in `frontend/` and the SAM backend in `backend/`.
- **Frontend**: The React, TypeScript and Vite application in `frontend/`.
- **Backend**: The API Gateway, one Lambda, DynamoDB and a private S3 bucket defined in `backend/template.yaml`.
- **Local_Stack**: DynamoDB Local (port 8000, started with `-sharedDb -inMemory`), MinIO (9000 and 9001), SAM Local (3000) and the Vite dev server (5173), as described in `README.md`.
- **Deployed_Stack**: The CloudFormation stack named `floppygram` created by `sam deploy`, plus the AWS Amplify Hosting deployment of the Frontend (Vercel only if the documented fallback is used). *[Change approved by the user 2026-12-01: the Frontend is hosted on AWS Amplify Hosting Gen 3; Vercel is kept as the documented fallback.]*
- **Baseline_Check**: `npm run typecheck`, `npm test` and `npm run build` in `backend/` and `frontend/`.
- **Manual_Checklist**: `docs/a11y-manual-checklist.md`, including the Phase 4 sections (0 to 4) and the Phase 5 sections (5.0 to 5.9).
- **VoiceOver_Pass**: A run of the Manual_Checklist by the user with VoiceOver in Safari and Chrome.
- **Contrast_Pass**: A check in a real browser (axe or DevTools) of color contrast on every screen, because jsdom axe tests cannot judge contrast.
- **Carried_Gap**: An item that Phase 5 recorded as not done, listed in "Known gaps and deferrals" in `.kiro/specs/phase-5-sharing/tasks.md` (Open Decision 5).
- **Production_Origin**: The one `https` address of the deployed Frontend that the Backend allows in CORS.
- **Preview_Origin**: A temporary Amplify address for the `preview` environment, a branch or a pull request deployment (a Vercel address if the fallback is used), which differs from the Production_Origin.
- **ShareTokenSecret**: The `NoEcho` template parameter whose value is the server secret from which Sharing_Tokens are derived (Phase 5).
- **Real_AWS_Check**: A check against the Deployed_Stack that exists because the Local_Stack cannot prove the behavior (Requirement 10).
- **Demo_Disk**: A prepared saved disk, with a photo, a letter and a link, used to demonstrate the product.
- **Demo_Script**: The written run-through of the demo, including what to say, what to click and the fallback for each step.
- **Teardown**: Removing every AWS resource the Deployed_Stack created so that no charges continue.
- **Management_Token**, **Sharing_Token**, **Share_Link**, **Signed_Download_URL**, **Reduced_Motion**, **Live_Region**: As defined in the Phase 4 and Phase 5 requirements.

## Requirements

### Requirement 1: Working agreement for every Phase 6 change

**User Story:** As the developer, I want every change in this phase to follow the rules we already settled, so that polish and deployment do not break security, accessibility or the repository.

#### Acceptance Criteria

1. THE Floppygram_App SHALL receive no new runtime or development dependency and no new AWS service in Phase 6 until the user has been told what it is, why it is needed and what it costs, and has approved it.
2. WHEN a task needs a change to code under `backend/` or to `backend/template.yaml`, THE assistant SHALL tell the user in plain words what will change and why, explain any unfamiliar AWS concept it uses, and wait for approval before making the change.
3. THE assistant SHALL write none of the following to any log, test output, script output, README, journal entry, commit or screenshot: a Management_Token, a Sharing_Token, a Share_Link, the ShareTokenSecret, a Signed_Download_URL, note text, a link's URL or label, file contents, an AWS access key or a session token.
4. WHEN a task needs a running local service, THE assistant SHALL first check ports 8000, 9000, 9001, 3000 and 5173 and reuse what is running, SHALL NOT start SAM Local or Vite itself, and SHALL give the user the exact command from `README.md` when a service is missing.
5. WHEN DynamoDB Local must be started, THE assistant SHALL tell the user to run it with `-sharedDb -inMemory` as `README.md` says.
6. WHEN a task is ready to commit, THE assistant SHALL run `git status` and `git diff --staged`, stage files by name only, confirm that nothing sensitive is staged (no `.env*`, `backend/env.json`, tokens, signed URLs, `.aws-sam`, `node_modules`, build output or AWS credentials), and commit at a meaningful milestone with a clear message.
7. THE assistant SHALL stop for the user's approval after each spec document (requirements, design, tasks) and between implementation steps.
8. WHEN implementation of Phase 6 begins, THE assistant SHALL add a Phase 6 bullet under "Specs" in the "How we used Kiro" section of `README.md`.
9. WHEN a change touches the interface, THE Frontend SHALL keep keyboard access, a Reduced_Motion version of every motion, Live_Region announcements for status and errors, visible focus and WCAG 2.2 AA contrast.
10. THE assistant SHALL treat the Magic Patterns project as read-only and SHALL NOT call any write tool of the `magic-patterns` MCP.
11. THE assistant SHALL treat the steering files in `.kiro/steering/` as settled, and SHALL ask the user before changing any of them.
12. THE assistant SHALL keep Phase 6 work MVP-sized and SHALL NOT implement a deferred feature without explicit approval.

### Requirement 2: Baseline check

**User Story:** As the developer, I want to know the project builds and tests cleanly before I change anything, so that later failures can be traced to Phase 6 work.

#### Acceptance Criteria

1. WHEN Phase 6 implementation begins, THE assistant SHALL run the Baseline_Check in `backend/` and `frontend/` and record the results (test counts and build success) in `docs/build-journal.md`.
2. IF `npm run build` fails in either package, THEN THE assistant SHALL report the failure and fix it before any deployment task starts.
3. WHEN the Frontend production build succeeds, THE assistant SHALL confirm that the build output contains no Management_Token, Sharing_Token, ShareTokenSecret or AWS credential.
4. THE assistant SHALL record the test counts as found, because the counts in earlier journal entries (386, 424, 542 and 562 for the frontend) were taken at different times and only the latest is current.
5. WHEN a Phase 6 change alters an existing test expectation, THE assistant SHALL list the change in `docs/build-journal.md` with the reason, as Phase 5 Requirement 16.3 did.

### Requirement 3: Accessibility review

**User Story:** As a recipient or creator who uses a keyboard, a screen reader or a motion setting, I want every screen checked by a person with real assistive technology, so that accessibility is verified and not only automated.

#### Acceptance Criteria

1. WHEN the VoiceOver_Pass is requested, THE assistant SHALL give the user the Manual_Checklist with the Local_Stack setup steps, the disks needed (one saved disk with a photo, a letter and a link, one never-saved disk) and a second browser window for the recipient side, and SHALL NOT mark any box the user has not run.
2. THE assistant SHALL list, before the VoiceOver_Pass, each Manual_Checklist item that already has a recorded automated result (Phase 4 sections 3.8 and 3.9 and the results in section 4; `docs/phase5-smoke-results.md`), so that the user's time goes to the items that need a person.
3. WHEN the user reports a VoiceOver_Pass result, THE assistant SHALL record each failure in the Manual_Checklist with the surface, the browser (Safari or Chrome), the step and what VoiceOver said.
4. WHEN a VoiceOver_Pass failure or a Contrast_Pass failure is recorded, THE assistant SHALL fix it, re-run the affected check and tick the box only after the re-run passes.
5. THE assistant SHALL update the stale status line at the top of the Manual_Checklist ("Every box below is unchecked") so that it matches the boxes that are ticked by automation and the boxes still waiting for a person.
6. THE Frontend SHALL pass a Contrast_Pass in a real browser on these surfaces: the Share dialog (on, off, never saved, needs a new link, Make a new link confirmation), the recipient Sleeve, CRT, Desk, item dialog and Link unavailable screens on felt, walnut and slate, the Preview banner and the small mono labels at reduced opacity (Manual_Checklist section 5.0 and section 1.1).
7. IF the Contrast_Pass finds a pairing below WCAG 2.2 AA (4.5:1 for normal text, 3:1 for large text and interface parts), THEN THE Frontend SHALL adjust that pairing and THE assistant SHALL record the change in `docs/build-journal.md`.
8. THE assistant SHALL run the checks Phase 5 did not cover: true 200% browser zoom on the creator and recipient screens, and the focus ring on paper panels (Share dialog, editor panel, item dialog), and SHALL record the results.
9. WHEN a fix changes markup, focus handling or announcements, THE assistant SHALL add or update an automated test in the same change, including an axe check with no serious or critical violations.
10. IF the user cannot run the VoiceOver_Pass before the demo, THEN THE assistant SHALL record that the pass was not run, SHALL keep the checklist unticked, and SHALL NOT claim screen-reader verification in the README, the journal or the submission text.

### Requirement 4: Animation and sound polish

**User Story:** As any visitor, I want the motion and sound to feel finished and to respect my settings, so that the experience is warm and never forced on me.

#### Acceptance Criteria

1. THE Frontend SHALL provide a Reduced_Motion version (no movement, shown in its end state) for every animation: sleeve rise, disk slide, boot log and progress sweep, cursor blink, modal transitions, save and eject movement.
2. WHEN the browser setting `prefers-reduced-motion: reduce` is on, THE assistant SHALL confirm in a real browser that no element has a running animation on the Sleeve, CRT reading, Desk, item dialog, Share dialog and Link unavailable screens (the same technique as the Phase 5 smoke check), and SHALL record the result.
3. THE Frontend SHALL start no audio before the user's click on "Open it" or "Skip the intro" (recipient) or the matching first action (creator).
4. WHEN the user mutes sound, THE Frontend SHALL keep that choice across reloads, and WHEN the page reloads THE Frontend SHALL apply the saved mute choice before any sound plays.
5. THE assistant SHALL confirm in a real browser, with audible output, that each sound plays at a comfortable volume, does not clip or repeat, and stops when muted, and SHALL report to the user any sound that needs a decision.
6. THE assistant SHALL list each animation and sound that exists, and SHALL ask the user before adding any new one, because the brief says not every interaction needs motion or sound.
7. IF a motion or sound change is made, THEN THE Frontend SHALL keep the mute control named "Mute sounds" with `aria-pressed`, and SHALL keep animation off when Reduced_Motion is set.
8. THE assistant SHALL confirm that sound behaves the same on the Deployed_Stack as locally, including after the Frontend is served from the Production_Origin.

### Requirement 5: Carried-over Phase 5 gaps

**User Story:** As the developer, I want each gap Phase 5 left open to be fixed, deferred or dropped on purpose, so that nothing is left by accident.

#### Acceptance Criteria

1. THE assistant SHALL present each Carried_Gap to the user with its options and a recommendation (Open Decision 5) and SHALL act only on the gaps the user chooses to fix.
2. WHERE the user chooses to fix the missing favicon, THE Frontend SHALL serve an icon so that `GET /favicon.ico` no longer returns 404, SHALL use original artwork or the existing Kiro ghost asset, and SHALL add no dependency.
3. WHERE the user chooses to fix the dropped letter signature in Caveat (Phase 5 Requirements 8.4 and 9.4), THE assistant SHALL first ask which of the two options from the Phase 5 notes the user wants (a trailing-line convention, or a separate signature field with editor and Backend changes), and WHERE a Backend change is needed Requirement 1.2 SHALL apply.
4. WHERE the user chooses to cover the browser photo upload to S3, THE assistant SHALL run it against the Deployed_Stack (Requirement 10) and not against MinIO.
5. WHEN a Carried_Gap is deferred or dropped, THE assistant SHALL record that decision and its reason in `docs/build-journal.md` and in the README's known limitations, so the submission does not claim it.

### Requirement 6: Security review

**User Story:** As a creator and a recipient, I want the whole system reviewed once with fresh eyes before it is public, so that the protections the steering describes are confirmed and not only intended.

#### Acceptance Criteria

1. THE assistant SHALL review and record findings for each of these areas: Management_Token and Sharing_Token handling in the Frontend (storage, URLs, referrer), token and hash handling in the Backend, log hygiene, Signed_Download_URL lifetimes, CORS, `ShareTokenSecret` handling, S3 bucket privacy, IAM permissions and input validation at the API boundary.
2. THE assistant SHALL search the Frontend source, the Backend source and the scripts for any place that logs, prints or stores a Management_Token, Sharing_Token, hash, Signed_Download_URL, note text, link URL or label, or file name, and SHALL fix each real finding.
3. THE assistant SHALL confirm that every Backend `console` call writes only an error name and a fixed context label.
4. WHEN the Deployed_Stack exists, THE assistant SHALL check the CloudWatch log groups of the Lambda for leaked tokens, signed-URL text (`X-Amz-Signature`) and secrets after the Real_AWS_Check journeys, using a search that does not print the matched text.
5. THE assistant SHALL confirm the Signed_Download_URL lifetimes are as designed (15 minutes for upload URLs, 5 minutes for previews, 60 seconds for Keep this) and SHALL repeat the known limit in the README that an already issued URL stays valid until it expires.
6. THE assistant SHALL review the IAM policies in `backend/template.yaml` (the table-scoped and bucket-scoped managed policies, and the CloudWatch Logs statement that covers every Lambda log group in the region) and SHALL report to the user whether any permission is wider than needed, without changing the template until the user approves (Requirement 1.2).
7. THE assistant SHALL confirm the S3 bucket has Block Public Access fully enabled and no public policy, on the Deployed_Stack.
8. IF the review finds an issue that needs a Backend or template change, THEN THE assistant SHALL explain it in plain words and ask before changing anything.
9. THE assistant SHALL write the review's results (what was checked, what was found, what was fixed and what is accepted) into `docs/build-journal.md` without any secret values.
10. THE Frontend SHALL be served with the referrer policy `no-referrer` on the Deployed_Stack through the existing `<meta name="referrer">` tag in `frontend/index.html`. *[Change approved by the user 2026-12-01: the HTTP `Referrer-Policy: no-referrer` response header is no longer required. AWS Amplify Hosting Gen 3 cannot set response headers on a plain static site. The meta tag stays, and the secret part of a Share_Link is in the URL fragment (`#s=`), which browsers never send in a `Referer` header. The assistant judged the remaining risk low and the user approved the change. The earlier wording was: "as a response header and as the existing meta tag".]*

### Requirement 7: Production configuration

**User Story:** As the developer, I want the deployed system configured for its real address and a real secret, so that it works for visitors and keeps its protections.

#### Acceptance Criteria

1. THE Deployed_Stack SHALL use a ShareTokenSecret of at least 32 bytes that the user generates with `openssl rand -hex 32` and enters as a deploy parameter in the user's own terminal.
2. THE assistant SHALL NOT ask for the ShareTokenSecret, read it, print it or echo it, and THE user SHALL NOT paste it into the chat.
3. THE deployment procedure SHALL prevent the ShareTokenSecret value from being saved to `backend/samconfig.toml` and from appearing in shell history, in command-line arguments visible in process lists or logs, in terminal output, in tracked files, in `README.md`, in `docs/build-journal.md`, in commits or in screenshots.
4. WHEN `sam deploy` has been run, THE assistant SHALL confirm, as a secondary verification and not as the main control, that the ShareTokenSecret value is not present in `backend/samconfig.toml` or any other file in the repository, using a check that does not print the value, and SHALL tell the user what to do if it is present.
5. BEFORE the first deploy, THE assistant SHALL explain to the user in plain words what each of these places can leak: `backend/samconfig.toml`, shell history, the CloudFormation parameters and console, and the Lambda environment variable.
6. BEFORE the first deploy, THE assistant SHALL tell the user that changing the ShareTokenSecret later makes existing Share_Links show "Make a new link" (Phase 5 `needsNewLink`).
7. IF the ShareTokenSecret is ever exposed, THEN THE assistant SHALL tell the user to generate a new value and redeploy, and SHALL tell the user that existing Share_Links then show "Make a new link".

> **To settle in design:** The exact technique for supplying the ShareTokenSecret without saving it to `samconfig.toml` or shell history is not established by these requirements. `design.md` SHALL propose it, explain it to the user in plain words, and wait for the user's approval before any deploy task uses it.
8. THE Deployed_Stack SHALL set `AllowedOrigin` to the Production_Origin, so that both the API Gateway CORS response and the Lambda response allow that one origin and no `*`.
9. THE Deployed_Stack SHALL allow the Production_Origin in the S3 bucket's `CorsRules`, replacing the placeholder `https://your-app.vercel.app` in `backend/template.yaml`, and SHALL keep `http://localhost:5173` there only if the user chooses to keep local development against the Deployed_Stack (Open Decision 3).
10. WHERE Preview_Origins must work against the Deployed_Stack, THE assistant SHALL explain the limit that the Backend allows exactly one origin in its API responses, and SHALL present the options in Open Decision 3 before any code or template change.
11. WHEN the Frontend is built for production, THE Frontend SHALL read `VITE_API_BASE_URL` from the deploy environment (the `ApiUrl` stack output), and no tracked file SHALL contain a secret.
12. WHERE the user chooses stage-level throttling (Open Decision 3), THE Backend SHALL apply the chosen request limits through the existing API stage and SHALL NOT change the responses of normal use.
13. IF API Gateway rejects a request before it reaches the Lambda (for example for throttling), THEN THE assistant SHALL check whether that response carries the CORS header the browser needs, and SHALL tell the user what the Frontend shows in that case.
14. THE Deployed_Stack SHALL keep DynamoDB in on-demand mode, point-in-time recovery off and the 7-day lifecycle rule on `uploads/pending/`, as the steering requires.
15. THE assistant SHALL confirm the Lambda runtime named in `backend/template.yaml` (`nodejs24.x`) is available in the chosen region before the first deploy, and report to the user if it is not.

### Requirement 8: Cost guardrails and AWS account readiness

**User Story:** As a developer new to AWS, I want billing protection in place before anything is created, so that a mistake cannot become a surprise bill.

#### Acceptance Criteria

1. WHEN deployment is about to start, THE assistant SHALL ask the user whether an AWS account exists, when it was created and which region to use, and SHALL NOT assume free-tier eligibility, because accounts created after July 15, 2025 use a credit-based plan and older accounts use the 12-month tier.
2. IF no AWS account exists, THEN THE assistant SHALL tell the user which steps need the account, which steps do not, and what the polished-local-demo fallback is (Open Decision 1), and SHALL NOT start any deployment task.
3. THE assistant SHALL guide the user through, and the user SHALL complete before the first deploy, enabling Free Tier Usage Alerts and creating a CloudWatch alarm on `EstimatedCharges` at $5 with an email notification (Phase 1 task 9.1), explaining each console step in plain words.
4. THE assistant SHALL recommend that deployment use a named, least-privilege way of signing in to AWS (for example an IAM Identity Center profile or a limited IAM user) and not the root account, and SHALL explain why, without asking the user to paste any credential into the chat.
5. WHEN the AWS CLI is needed and is not installed, THE assistant SHALL tell the user the install step and wait, because the CLI is not currently installed.
6. THE assistant SHALL record the free-tier facts it relied on, with the date it checked them, in `docs/build-journal.md`.
7. THE assistant SHALL keep the Deployed_Stack free of resources that charge by the hour (no NAT Gateway, no EC2, no public IPv4 address, no always-on database), as the steering requires.

### Requirement 9: Deployment

**User Story:** As the developer, I want the backend and frontend deployed once, with the commands written down, so that judges can open a real link.

#### Acceptance Criteria

1. WHEN the user is ready to deploy, THE assistant SHALL give the user the exact `sam build` and `sam deploy` commands for `backend/`, SHALL explain what each does, and SHALL leave the long-running or credential-using commands to the user (Open Decision 2).
2. WHEN the deploy completes, THE assistant SHALL read the `ApiUrl` stack output with the user and use it as `VITE_API_BASE_URL` for the production Frontend build.
3. THE Deployed_Stack SHALL host the Frontend on AWS Amplify Hosting (Gen 3) as a static Vite build (`frontend/amplify.jsonc`), and Vercel SHALL remain the documented fallback if the Amplify path does not work (Open Decision 2). *[Change approved by the user 2026-12-01. The earlier wording was: "host the Frontend on Vercel as a static Vite build, WHERE the user approves Vercel".]*
4. THE Frontend deployment SHALL serve `index.html` for every client route, so that a fresh visit or a reload on any of `/`, `/disks`, `/disks/new`, `/disks/<id>`, `/disks/<id>/edit`, `/disks/<id>/preview` and `/d` loads the app and not a 404 (the Amplify `spa_fallback` setting in `frontend/amplify.jsonc`; the Vercel rewrite if the fallback is used). *[Change approved by the user 2026-12-01.]*
5. ~~THE Frontend deployment SHALL send the `Referrer-Policy: no-referrer` header on every response.~~ *[Change approved by the user 2026-12-01: this criterion is dropped. Amplify Gen 3 cannot set response headers on a plain static site. The `<meta name="referrer" content="no-referrer">` tag in `frontend/index.html` stays (Requirement 6.10), and the Sharing_Token lives in the URL fragment, which browsers do not send in `Referer`. If the Vercel fallback is used, the header MAY be added back in `vercel.json` without a new approval.]*
6. WHEN a fresh visit to `/d#s=<token>` loads on the Deployed_Stack, THE Frontend SHALL keep the fragment in the address bar and SHALL send the Sharing_Token only in the `Authorization` header, as Phase 5 Requirement 5 says.
7. THE assistant SHALL document the production environment variable for the Frontend (`VITE_API_BASE_URL`) and the Amplify app settings (app name, `frontend/amplify.jsonc` with install `npm ci`, build `npm run build`, output directory `dist` and the `spa_fallback` setting; the Vercel project settings if the fallback is used) in `README.md`. *[Change approved by the user 2026-12-01.]*
8. THE assistant SHALL document in `README.md` the deploy commands, the parameters (names only, never values), the stack outputs and how to redeploy after a change.
9. IF the deploy fails, THEN THE assistant SHALL help read the CloudFormation event that failed, and SHALL NOT retry in a way that creates a second stack or leaves resources that charge.
10. WHEN the deploy succeeds, THE assistant SHALL write the Phase 1 tasks 9.1 to 11 results (Open Decision 9) and the Deployed_Stack facts into the journal without secret values.

### Requirement 10: Real AWS verification

**User Story:** As the developer, I want each thing that was only checked against local stand-ins checked once against real AWS, so that the README can state what is proven.

#### Acceptance Criteria

1. WHEN the Deployed_Stack exists, THE assistant SHALL run each Real_AWS_Check in this requirement and record the result (pass, fail or not run) in `docs/build-journal.md` and in the README's known limitations, and SHALL NOT claim a behavior is proven on AWS before its check passes.
2. THE Real_AWS_Check for signing and CORS SHALL confirm that a browser at the Production_Origin can upload a photo with a signed `PUT` to the real bucket, that the preflight succeeds with the per-bucket `CorsRules`, and that the bucket rejects an origin that is not allowed.
3. THE Real_AWS_Check for upload enforcement SHALL send a body whose length differs from the signed `Content-Length` and a body whose `Content-Type` differs from the signed value, and SHALL record whether real S3 rejects each, as Phase 3 Requirement 15 asks.
4. IF real S3 does not reject a mismatched upload, THEN THE assistant SHALL tell the user that `HeadObject` at confirmation remains the only enforcement, and SHALL ask whether to move to presigned POST with `content-length-range` (the documented fallback), and SHALL NOT change the Backend until the user approves.
5. THE Real_AWS_Check for `HeadObject` SHALL confirm what real S3 returns for a missing key (404 or 403, which depends on the Lambda's permission to list the bucket) and SHALL confirm the confirmation sequence in `tech-conventions.md` treats it as designed.
6. THE Real_AWS_Check for the confirmation sequence SHALL confirm that the S3 `CopyObject` from `uploads/pending/` to `uploads/committed/`, the DynamoDB update and the pending-object delete work with the Lambda's IAM role.
7. THE Real_AWS_Check for eventual consistency SHALL confirm, on the real `GSI1` and `GSI2`, that the first Share_Link a creator turns on opens for a recipient (the `linkReady` probe and the "Check again" path from Phase 5) and that a list of the creator's disks right after creating a disk behaves as the frontend expects.
8. THE Real_AWS_Check for regeneration SHALL confirm that after "Make a new link" the old Share_Link is refused with the generic 404 and the new Share_Link opens the disk, because this was not re-checked in the browser in Phase 5.
9. THE Real_AWS_Check for revocation SHALL confirm that turning sharing off gives a recipient the "taken back" screen on the next request.
10. THE Real_AWS_Check for the full journey SHALL run `backend/scripts/phase3-journey.sh` and `backend/scripts/phase5-journey.sh` against the `ApiUrl` and SHALL record whether they pass, noting any step that depends on local-only behavior (such as reading DynamoDB Local directly) and does not apply.
11. THE assistant SHALL run the real-AWS journeys with a small amount of data (a few kilobytes of photo and a few requests), so that cost stays inside the free tier.
12. IF a Real_AWS_Check fails, THEN THE assistant SHALL explain the cause in plain words and propose a fix, and SHALL ask before changing the Backend or the template.

### Requirement 11: Teardown

**User Story:** As the developer, I want a safe way to remove everything after the hackathon, so that nothing keeps costing money.

#### Acceptance Criteria

1. THE assistant SHALL write teardown instructions in `README.md` before the first deploy task starts, covering: emptying the S3 bucket, deleting the CloudFormation stack, confirming that the table, bucket, Lambda, API and log groups are gone, removing the CloudWatch alarm if the user wants to, and removing the Amplify app and the IAM role the Amplify CLI created for its environments (the Vercel project if the fallback was used). *[Change approved by the user 2026-12-01.]*
2. THE teardown instructions SHALL state that a CloudFormation stack with a non-empty S3 bucket fails to delete, and SHALL give the command to empty it first.
3. THE assistant SHALL explain that the Lambda's CloudWatch log groups can outlive the stack and SHALL include how to delete them.
4. WHEN the user runs Teardown, THE assistant SHALL help confirm each resource is gone and SHALL record the result.
5. THE assistant SHALL state the teardown steps in the README without asking the user to run them until the user decides the demo period is over.
6. THE assistant SHALL NOT start the first deployment task until the user has reviewed the written teardown instructions in `README.md` and approved them.
7. WHEN the first deployment has finished, THE assistant SHALL re-check the teardown instructions against the resources that were actually created and SHALL correct any difference in `README.md`.

### Requirement 12: Mobile (conditional)

**User Story:** As a recipient who opens a link on a phone, I want the disk to be usable, so that the first impression does not break.

#### Acceptance Criteria

1. THE assistant SHALL ask the user whether any mobile work belongs in Phase 6 (Open Decision 6) and SHALL do none of it without an answer.
2. WHILE no mobile work is chosen, THE Frontend SHALL keep the Phase 4 and Phase 5 baseline: no horizontal scrolling at 320 CSS pixels on every screen.
3. WHERE the user chooses a minimal recipient check on a phone, THE assistant SHALL open the recipient flow (Sleeve, reading, Desk, item dialog, Keep this, Link unavailable) at a phone width on the Deployed_Stack, and SHALL list what is awkward or broken before proposing any fix.
4. WHERE a mobile fix is approved, THE Frontend SHALL keep controls at least 24 by 24 CSS pixels, keep every text readable, and keep keyboard and screen-reader behavior unchanged.
5. THE assistant SHALL state in the README that dedicated mobile layouts and the guided tour are not part of the MVP.

### Requirement 13: Final smoke test and demo preparation

**User Story:** As the developer presenting to judges, I want a rehearsed demo with a fallback, so that a live failure does not end it.

#### Acceptance Criteria

1. WHEN the Deployed_Stack passes Requirement 10, THE assistant SHALL run a browser smoke check of the whole journey on it with the chrome-devtools MCP: create, personalize, add a photo, a letter and a link, save, share, open the Share_Link in a separate browser context, walk the recipient flow, Keep this, turn the link off, make a new link, preview and delete, and SHALL record each result in a new file such as `docs/phase6-smoke-results.md`.
2. THE smoke check SHALL include Reduced_Motion emulation, a 320 px viewport, a clean console, no token in any URL sent to S3 and no `Referer` header carrying a Share_Link.
3. THE assistant SHALL prepare a Demo_Disk on the Deployed_Stack, with a photo, a letter and a link, and SHALL keep its Share_Link and Management_Token out of any tracked file (the user keeps them).
4. THE assistant SHALL write a Demo_Script that fits the time the hackathon allows (the user tells the assistant the limit), that lists each step, what to say, and which Kiroween and Resurrection points it shows (a dead medium brought back as a keepsake).
5. THE Demo_Script SHALL give a fallback for each step that can fail live: a second prepared Share_Link, screenshots or a short screen recording made from a passing run, and the local stack as a last resort (Open Decision 7).
6. WHERE the Deployed_Stack is not available, THE assistant SHALL prepare the Demo_Script and the smoke check for the Local_Stack, and SHALL state in the submission text that the demo runs locally.
7. THE assistant SHALL write the submission-facing facts (what the product does, the AWS services used, how Kiro was used, what is verified and what is not) in the README without claiming anything that was not checked.
8. THE assistant SHALL clean the Demo_Disk and any test disks created on the Deployed_Stack that the demo does not need, after the smoke check.

### Requirement 14: Delivery steps and testing

**User Story:** As the developer, I want Phase 6 delivered in small, checkable steps that I approve one at a time, so that nothing important is rushed in at the end.

#### Acceptance Criteria

1. THE assistant SHALL deliver Phase 6 in the steps that Open Decision 8 records, including the written and approved teardown instructions before the first deployment step, and SHALL stop for the user's approval between steps.
2. WHEN a step changes code, THE assistant SHALL run `npm run typecheck`, `npm test` and `npm run build` in each touched package and report the result before the step is marked done.
3. THE assistant SHALL integrate testing into each step and SHALL NOT build a large new test suite, as the brief asks.
4. WHEN a fix changes a screen, THE assistant SHALL include an axe check for that screen and a keyboard check for any changed flow.
5. THE assistant SHALL commit at the end of each step, following Requirement 1.6.
6. THE assistant SHALL write a Phase 6 entry in `docs/build-journal.md` as steps finish, covering decisions, findings, what was and was not verified, and takeaways.

### Requirement 15: Documentation accuracy

**User Story:** As a judge or a future reader, I want the README and notes to say exactly what is true, so that nothing is overstated.

#### Acceptance Criteria

1. WHEN deployment happens, THE assistant SHALL update the "Not deployed" lines in `README.md` (Phases 2 to 4 known limitations) and `docs/build-journal.md` so they state what is true.
2. THE assistant SHALL update `README.md` known limitations so that each limit marked "unproven on real S3" or "not checked on AWS" reflects the Real_AWS_Check result, or still says it is unproven.
3. THE assistant SHALL update the Phase 1 tasks 9.1, 9.2, 10.1, 10.2 and 11 in `.kiro/specs/phase-1-technical-foundation/tasks.md` only if the user chooses to absorb them into Phase 6 (Open Decision 9), and SHALL tick a task only when its check has passed.
4. THE assistant SHALL fix the stale statements it finds while doing Phase 6 work (the checklist status line, and the "react-rnd" line in the brief addendum compared with the steering) by recording them as notes and asking before editing any steering file.
5. THE assistant SHALL include in `README.md` the production environment, the teardown steps and the list of what is verified on real AWS, with no real tokens, secrets or signed URLs.

## Open Decisions

None of these is decided. Each lists options, tradeoffs and a recommendation, and waits for the user. A few terms first, in plain words:

- **SAM deploy.** `sam build` compiles the Lambda. `sam deploy` uploads it and asks CloudFormation to create or update everything in `template.yaml` as one "stack". Deleting the stack removes what it created.
- **IAM Identity Center profile.** A way to sign in to AWS from the terminal with a short-lived login, instead of storing a permanent access key on your computer.
- **Rewrite.** A hosting rule that answers a request for `/d` or `/disks/123` with `index.html`, so the React app can draw that screen. Without it, a reload on those addresses returns a 404.
- **CORS origin.** The website address a browser is allowed to call the API from. API Gateway and the Lambda each send one allowed address.
- **Throttling.** A cap on requests per second, set on the API stage.

### Open Decision 1: AWS account status, and what to do if deployment cannot happen in time

Status: Open. Recommended: A, with C prepared in parallel.

Facts: no AWS account is confirmed, the AWS CLI is not installed, the account creation date (which decides the free-tier plan) is unknown, and `samconfig.toml` names `us-east-1`. A `~/.aws/sso` folder exists on this computer, which may mean something was started before, but nothing says an account is ready.

| Option | Description | Tradeoffs |
|---|---|---|
| A. Deploy to AWS | Create or confirm the account, set billing alerts, deploy. | The real submission, and it unlocks Requirement 10. New accounts can take time to activate. Needs the user at the keyboard for sign-in and billing steps. |
| B. Polished local demo only | Skip deployment, demo from the Local_Stack. | No cost and no new risk. Judges cannot open a link themselves. Real-AWS claims stay unproven. |
| C. A, with B as the prepared fallback | Run the Demo_Script and smoke check locally first, deploy as time allows. | Costs a little extra preparation. A live failure or a late account never ends the demo. |

Recommendation: A with C prepared. The brief says to recommend a simpler path if AWS becomes a significant obstacle, so decide a cut-off date: if the account and first deploy are not working by then, switch to B and say so plainly in the submission.

### Open Decision 2: Deployment path

Status: Open. Recommended: A for the backend; AWS Amplify Hosting for the frontend (changed from Vercel, approved by the user 2026-12-01; Vercel is the documented fallback). *[Change approved by the user 2026-12-01: the assistant may run read-only AWS calls freely and, after saying what each creates, changes or deletes, mutating AWS calls and `aws amplifygen3` commands. `sam build` and `sam deploy` still run in the user's own terminal (Requirement 9.1 stands), and the secret-supply technique and Requirement 7.3 are unchanged.]*

Backend:

| Option | Description | Tradeoffs |
|---|---|---|
| A. `sam deploy --guided`, run by the user | The user runs the commands in their own terminal with their own sign-in. The assistant gives the commands and reads the output the user pastes (with no secrets). | The user sees every prompt and learns the flow. Nothing needs shared credentials. Slower than automation. |
| B. The assistant runs `sam deploy` | The assistant runs the command in the workspace with the user's profile. | Faster. The assistant would then act with AWS credentials and could create or change billable resources, so it needs explicit approval for each command. |
| C. CI deploy | GitHub Actions deploys on push. | New infrastructure and secrets to manage. Not justified for one deployment. |

Frontend:

| Option | Description | Tradeoffs |
|---|---|---|
| AWS Amplify Hosting Gen 3 (chosen 2026-12-01) | `frontend/amplify.jsonc` holds the build settings and `spa_fallback`. No response headers can be set. Default address `<app-name>.amplify.app`. | Keeps everything on AWS. The CLI creates a new IAM role. Free-plan cost behaviour is UNVERIFIED. Preview-environment addresses differ from the production address (see Decision 3). |
| Vercel (documented fallback) | The steering and brief originally named it. A `vercel.json` holds the rewrite and the header. | Matches the plan. Needs a Vercel account and project settings (root `frontend`). Preview deployments get different addresses (see Decision 3). |
| S3 plus CloudFront | Host the app in AWS. | One provider, but new services and cost, and not in the steering. |
| No frontend hosting | Demo locally (Decision 1, B). | Nothing to deploy. |

Recommendation (updated 2026-12-01): A for the backend and AWS Amplify Hosting for the frontend, with Vercel as the fallback. Originally: A for the backend and Vercel for the frontend. A `vercel.json` (fallback) or `frontend/amplify.jsonc` is a new file in the repository and needs the user's approval under Requirement 1.1 only if it adds a dependency (it does not).

### Open Decision 3: Production configuration

Status: Open. Each row has its own recommendation.

| Setting | Options | Recommendation |
|---|---|---|
| ShareTokenSecret | (a) a `NoEcho` template parameter, which is the Phase 5 design, held by the Lambda as an environment variable, supplied in a way that keeps the value out of `samconfig.toml`, shell history and the repository (the technique is settled in `design.md`); (b) store it in SSM Parameter Store or Secrets Manager and read it at runtime (new infrastructure, a small cost for Secrets Manager, and code changes). | (a). It is already built and approved. Prevent the value from being saved to `samconfig.toml` (Requirement 7.3), and accept that anyone with read access to the Lambda's configuration in the account can see it. |
| API CORS origin | (a) one Production_Origin in `AllowedOrigin`; (b) change the Backend to answer from a list of allowed origins (code and template change; the API Gateway CORS setting only takes one value). | (a). Preview deployments will not work against the API, which is fine for a demo. Choose (b) only if Preview_Origins must work. |
| S3 CORS origins | The S3 `CorsRules` hardcode `https://your-app.vercel.app` and `http://localhost:5173`. Options: (a) replace the placeholder with the Production_Origin and keep localhost; (b) Production_Origin only; (c) add a wildcard such as `https://*.vercel.app` for previews (S3 accepts one `*` per origin, to be confirmed in the real check). | (a) during the build, then (b) before the submission, because a wildcard origin lets any Vercel app use the bucket's signed URLs. |
| Referrer-Policy and rewrite | `frontend/amplify.jsonc` with `"spa_fallback": "/index.html"`. The header cannot be set on Amplify and is dropped (change approved 2026-12-01). With the Vercel fallback: `vercel.json` with the rewrite and the header. | Do it. The existing meta tag is the only referrer layer on Amplify, and the secret is in the URL fragment, which is never sent in `Referer`. |
| Throttling | (a) none (Phase 5 Decision 7, option A); (b) a stage-wide limit through `MethodSettings`; (c) per-visitor limiting or WAF. | (b) with generous numbers, only after checking what the browser shows when API Gateway answers 429 (it may lack the CORS header). Otherwise (a). Not (c). |
| Cost guardrails | $5 EstimatedCharges alarm and Free Tier alerts (Requirement 8), on-demand DynamoDB, the 7-day lifecycle rule, no hourly resources. | Do all of them before the first deploy. |

### Open Decision 4: How to verify against real AWS safely, cheaply and with clean teardown

Status: Open. Recommended: A.

| Option | Description | Tradeoffs |
|---|---|---|
| A. Verify on the one Deployed_Stack, then keep it for the demo | The same stack serves the checks and the demo. Use a few kilobytes of data, then delete test disks. | One stack, nothing duplicated, and what you verified is what judges see. A test mistake lives on the demo stack. |
| B. A throwaway second stack for verification | Deploy under another stack name, test, then delete it. | Keeps the demo stack clean. Doubles the deploy work and the parameters. Teardown has to be repeated. |
| C. A single real bucket only | Create just a bucket and run the S3 checks against it. | Cheapest for the S3 items. Does not test the Lambda's IAM role, GSI behavior or the full journey. |

Recommendation: A, with the Teardown steps written first (Requirement 11) and the billing alarm in place first (Requirement 8). All data stays small. Use the journey scripts for repeatable checks and the browser for the photo upload.

### Open Decision 5: Which Carried_Gaps to fix, defer or drop

Status: Open. The user chooses per row.

| Gap | Options | Recommendation |
|---|---|---|
| VoiceOver pass | Run it (Requirement 3), or leave unrun and say so. | Run it. Accessibility is non-negotiable and this is the only screen-reader check. Run the most important parts first: sharing, arrival, opening an item, the unavailable screen. |
| Letter signature in Caveat | Fix (a trailing-line convention, or a signature field with Backend and editor changes), defer, or drop. | Drop or defer. It is a visual nicety, and the field option touches the Backend. |
| `npm run build` never run in Phase 5 | Run it now (Requirement 2). | Do it first. It is quick and a deployment cannot succeed without it. |
| Browser photo upload to S3 | Check on the Deployed_Stack. | Do it (Requirement 10.2). MinIO cannot prove it. |
| True 200% zoom | Check in a real browser. | Do it with the Contrast_Pass. |
| Focus ring on paper panels | Check in a real browser. | Do it with the Contrast_Pass. |
| No favicon (404 on `/favicon.ico`) | Add an icon, or leave. | Add one. It removes a console error judges may see. Use the Kiro ghost asset or original artwork. |
| Throttling | See Decision 3. | See Decision 3. |

### Open Decision 6: Mobile work before the demo

Status: Open. Recommended: B.

Recipients are likely to open links on phones. The MVP has no dedicated mobile layout, only no horizontal scroll at 320 px.

| Option | Description | Tradeoffs |
|---|---|---|
| A. None | Keep the baseline. | No risk or time. A phone visitor may see a cramped desk. |
| B. A check, then small fixes | Open the recipient flow at phone widths on the Deployed_Stack and fix only what is broken or unreadable. | Finds the real problems, bounded effort. Fixes may need design judgment, and the Magic Patterns project has no phone frames. |
| C. A dedicated recipient mobile layout and the guided tour | Design and build both. | The best phone experience. Too large for Phase 6, and both are deferred in the specs. |

Recommendation: B. Do not start C unless the user decides to.

### Open Decision 7: What the demo needs

Status: Open. Recommended: A with a recording.

| Option | Description | Tradeoffs |
|---|---|---|
| A. Live demo on the Deployed_Stack, with a recording and a second prepared link | Rehearsed Demo_Script, a passing-run screen recording and a spare Share_Link. | Most convincing, and each step has a fallback. Needs rehearsal time. |
| B. Recorded demo only | Submit a video. | Safe. Less interactive for judges. |
| C. Live demo on the Local_Stack | Run everything on a laptop. | Needs no AWS. A judge cannot open the link, and a laptop failure ends the demo. |

The user should also say how long the demo can be, whether the judges get a link to try, and whether a Kiro Edition disk and a sleeve arrival should be the opening. Recommendation: A, with the recording made from a passing smoke run and the Local_Stack as the last resort.

### Open Decision 8: Delivery steps and testing

Status: Open. Recommended order below; each step ends with approval.

1. Baseline check (Requirement 2), and the Carried_Gap choices (Decision 5).
2. Accessibility: Contrast_Pass, zoom and focus checks, fixes, then the user's VoiceOver_Pass and fixes.
3. Motion and sound polish, and the favicon if chosen.
4. Security review of the code and the repository (no AWS needed).
5. Billing alerts and AWS account readiness (needs the user), then the teardown instructions in `README.md` (Requirement 11.1), which the user reviews and approves before Step 6 starts, then production configuration changes with approval.
6. First deployment, Frontend on AWS Amplify Hosting (`frontend/amplify.jsonc`; Vercel and `vercel.json` are the fallback) *[Change approved by the user 2026-12-01]*.
7. Real AWS verification and the log check on the Deployed_Stack.
8. Mobile check if chosen.
9. Final smoke test, Demo_Script and the Demo_Disk.
10. Finalize `README.md` (production environment, the list of what is verified on real AWS, a re-check of the teardown text against what was deployed), the journal, then submission.

Steps 2 to 4 need no AWS account, so they can run while the account is being set up. How to test: reuse the existing tools (Vitest, axe, the journey scripts, the chrome-devtools MCP), add only the tests a fix needs, and rely on the real browser for contrast, zoom, reduced motion and sound.

### Open Decision 9: Whether Phase 6 absorbs the open Phase 1 deployment tasks

Status: Open. Recommended: A.

Phase 1 tasks 9.1, 9.2, 10.1, 10.2 and 11 are unchecked: billing alerts, first deployment, verifying the deployed resources, a deployed smoke test and the full validation checklist.

| Option | Description | Tradeoffs |
|---|---|---|
| A. Absorb them | Phase 6 does these tasks, and the Phase 1 task file gets ticked when each passes. | One owner for deployment, no duplicated work. Phase 1's file changes after it was closed. |
| B. Leave them open | Phase 6 adds its own tasks and Phase 1 stays as written. | Nothing edited retroactively, but two documents describe the same work and Phase 1 looks permanently unfinished. |

Recommendation: A, with Requirements 8, 9 and 10 covering the same checks.

## Conflicts and Findings Recorded

1. **react-rnd.** The brief's addendum lists `react-rnd` for window drag and resize, but the steering defers it and `docs/design/README.md` says the MVP does not use it. The steering wins. A search of `frontend/package.json` found no `react-rnd`, so nothing needs removing. The brief addendum is not edited (Requirement 15.4).
2. **Checklist status text is stale.** The top of the Manual_Checklist says "Every box below is unchecked" and "not run yet", but sections 3.8 and 3.9 and the results in section 4 record automated passes (tick marks, with notes that they are not VoiceOver). Requirement 3.5 asks for the status line to say which boxes are done by automation and which need a person.
3. **Test counts differ.** The user reports 382 backend and 562 frontend tests. Running the suites for this document gave 382 backend (29 files) and 562 frontend (62 files), which also matches the latest journal entry. Older journal entries show 386, 424 and 542 because they were taken earlier. There is no current conflict.
4. **`npm run build` is not confirmed.** The Phase 5 journal says it was not run. Only `dist` from an earlier build exists. Requirement 2 runs it first.
5. **Referrer-Policy meta tag exists.** `frontend/index.html` already has `<meta name="referrer" content="no-referrer">`. Phase 6 does not remove the tag. The header as a second layer was dropped on 2026-12-01 because Amplify cannot set response headers (Requirements 6.10 and 9.5, change approved by the user).
6. **S3 CORS is hardcoded and covers one site.** `template.yaml` lists `https://your-app.vercel.app` (a placeholder) and `http://localhost:5173` directly, not through the `AllowedOrigin` parameter. One origin will not cover Amplify or Vercel Preview_Origins. The API CORS (API Gateway and Lambda) is also a single value, so a list of origins needs a Backend change (Open Decision 3).
7. **MinIO and S3 differ.** MinIO has no per-bucket CORS and a different permission model, so local CORS, `HeadObject` 404 versus 403, signed-header enforcement and index timing are all unproven on AWS (Requirement 10).
8. **DynamoDB Local hides index lag.** Real `GSI1` and `GSI2` are eventually consistent. The Phase 5 code was written for this (the `linkReady` probe, strong reads on the main table), but only a lagging fake was tested (Requirement 10.7).
9. **Throttling and CORS.** When API Gateway rejects a request itself (for example throttling), the Lambda does not run, so the Lambda's CORS headers are absent. The browser may then report a network error and not a clear message. This is to be checked before throttling is turned on (Requirement 7.13). This is hedged because it depends on how the stage is configured.
10. **Secret in samconfig.** A guided deploy can save parameter values to `samconfig.toml`, which is tracked by git, and `NoEcho` does not stop that. The deployment procedure must prevent the ShareTokenSecret from being saved there or from reaching shell history, process lists, output or the repository (Requirement 7.3). A check afterwards is only a secondary verification (Requirement 7.4). The exact technique is a detail for `design.md` and needs the user's approval there (see "To settle in design" under Requirement 7).
11. **The secret is visible to account readers.** `NoEcho` hides a parameter in the console and in `describe-stacks`, but the Lambda holds the value as an environment variable that anyone with permission to read its configuration can see. This is accepted for a hackathon, or the user can choose SSM or Secrets Manager (Open Decision 3).
12. **Broad log permission.** The Lambda's logs statement covers every Lambda log group in the region. This is narrower than `*` but wider than this one function, and is reviewed in Requirement 6.6.
13. **Runtime availability.** The template uses `nodejs24.x`, which must be supported in the chosen region at deploy time (Requirement 7.15).
14. **Tooling gaps.** The AWS CLI was not installed when this was written (the user has since installed it); the Vercel CLI is needed only for the fallback; SAM CLI 1.174.1 and Docker are installed. Deployment steps that need the CLI wait for the user (Requirements 8.5 and 9.1).
15. **Mobile and tour.** Both stay out of scope (Phase 4 Open Decision 10 and the deferred guided tour). Phase 5 recorded phones as a known gap, and Open Decision 6 asks whether to look at it.
16. **Frontend env file for production.** Only `frontend/.env.development` exists, with a localhost address. The production API address comes from the stack output at build time (Requirement 7.11). `.env.production` is not git-ignored, so it must hold only the public API address and never a secret.
17. **Phase 5 tasks marked complete with gaps.** Phase 5's task file ticks every task but lists known gaps and deferrals. Those gaps are the Carried_Gaps here (Open Decision 5).
18. **Demo-time failure modes.** DynamoDB Local runs in memory, so a restart wipes disks and tokens. This matters only for the local fallback, and the Demo_Script must say so (Requirement 13.5).
