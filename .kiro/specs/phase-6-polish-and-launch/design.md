# Design Document

> **Region update 2026-12-01 (user-approved).** The AWS account was made through the "new AWS experience" and its home region is **us-east-2 (Ohio)**. The AWS CLI said regional services outside the home region are denied, and the user accepted switching the profile region to `us-east-2`. AWS documents that a project's region is assigned from the contact country and that regional resources are hosted there (docs.aws.amazon.com/accounts/latest/reference/project-regions.html). The earlier plan said `us-east-1` because billing alarms exist only there and because a bucket in another region can cause redirects. That reasoning is replaced: **everything (stack, bucket, Stage B test stack, managed SAM stack, scripts, log checks, teardown) now lives in `us-east-2`**, which also keeps the bucket in the same region as the Lambda, so there is no cross-region redirect risk. The billing alarm is the exception and is **UNVERIFIED**: CloudWatch billing metrics are published only in `us-east-1`, and it is not known whether this account can use `us-east-1`. See "Cost guardrails and AWS account readiness", step 5, and Finding 14. Sign-in is `aws login` (browser flow, account owner, profile `kiro-agent`), not IAM Identity Center. `backend/samconfig.toml` still says `us-east-1` until the user approves the one-line change (tell-first step in task 11.2). Changes made for this update are marked "Region update" in the text.

> **Frontend hosting update 2026-12-01 (user-approved).** The frontend now goes on **AWS Amplify Hosting (Gen 3, the `aws amplifygen3` CLI)** instead of Vercel ("try and do all of it on AWS"). **Vercel stays the documented fallback**: its plan text is kept below under "Fallback: Vercel" and is not deleted. Four related approvals are recorded here and marked "Hosting update" in the text: (1) the HTTP `Referrer-Policy: no-referrer` response header requirement is dropped (Amplify Gen 3 cannot set response headers on a plain static site; the `<meta name="referrer">` tag stays; the secret part of a share link is in the URL fragment, which browsers never send in `Referer`; the assistant judged the risk low and the user approved the requirements change, recorded in `requirements.md` 6.10 and 9.5); (2) one line of `tech-conventions.md` changes the frontend host; (3) Decision 2A is amended (see "Who runs what"): the assistant now has MCP access to this personal sandbox account and may run read-only AWS calls freely and mutating AWS calls and `aws amplifygen3` commands after saying what each creates, changes or deletes, while production deploys, deletes, IAM role creation and anything that costs money wait for the user's yes, `sam build` and `sam deploy` stay in the user's terminal, and the secret technique, Stage A and Requirement 7.3 gates are **unchanged**; (4) the cost alert becomes an AWS Budgets email alert chosen by the user (Open Question 15). The user's expected bonus credits are **not relied on** for any decision. Amplify facts below come from the `aws-amplify` skill references (`getting-started.md`, `core-app.md`, `core-routes.md`, `core-env.md`, `core-var.md`, `deployment-deploy.md`, `domains.md`); anything not confirmed by a real run is marked UNVERIFIED and listed in Finding 15.

## Overview

Phase 6 turns the finished local build into something the Kiroween 2026 judges can open, and checks it honestly. It adds no product features. The work falls into four groups: review and polish on the local stack (baseline, accessibility, motion and sound, security, favicon), preparing and approving the deployment (billing alerts, teardown instructions, the secret technique with its prompt masking test and the candidate fallbacks that are not yet verified against Requirement 7.3, the template edit), deploying and verifying on real AWS, and finishing with a smoke test, a demo and an honest README.

This document designs the change. It changes no code, template, README or requirements. It follows the shape of the Phase 5 design: the choices the user proposed or approved (each labelled by its real status), the items that still need the user, the architecture, the procedures and checks in detail, data (the files and settings that carry configuration, and where secrets may and may not live), verification invariants in place of property tests, error handling, testing, delivery steps with checkpoints, and traceability.

What was checked while writing this document:

- The installed SAM CLI is 1.174.1. Its deploy code was read in `/opt/homebrew/Cellar/aws-sam-cli/1.174.1/libexec/lib/python3.15/site-packages/samcli/` (the guided prompts, the saving of settings and the merging of stack parameters). `sam deploy --help` was run. Nothing was deployed and no AWS command was run. Reading source shows what the authors intended. It is **not** a test of what SAM 1.174.1 does in your terminal, so every claim that rests only on it is labelled UNVERIFIED in this document.
- `backend/template.yaml`, `backend/samconfig.toml`, `backend/scripts/*`, `frontend/index.html`, `frontend/package.json`, `frontend/.env.development`, `frontend/src/router/routes.ts`, `frontend/src/index.css`, `frontend/src/lib/soundEngine.ts`, the Phase 1 tasks, the Phase 5 design, tasks and smoke results, and `docs/a11y-manual-checklist.md`.
- The AWS CLI is not installed. `~/.aws` holds only `sso` and `cache` folders, so an IAM Identity Center sign-in may have been started, but no account is confirmed. The git repository has no remote.
- Node.js 24 (`nodejs24.x`) has been a supported Lambda runtime since November 2025 ([AWS announcement](https://aws.amazon.com/about-aws/whats-new/2025/11/aws-lambda-nodejs-24/)). It is checked again at changeset creation (Step 5).

### Plain-language concepts used in this document

- **Stack.** CloudFormation's name for "everything the template created". `sam deploy` creates or updates one stack called `floppygram`. Deleting the stack removes what it created (with one exception: a bucket that still holds files).
- **Changeset.** A preview CloudFormation builds before it changes anything: "these resources will be added, changed or removed". `confirm_changeset = true` makes SAM show it and ask first.
- **Parameter.** A value you hand to the template at deploy time (for example the allowed website address). `NoEcho` on a parameter tells CloudFormation to **mask** its value (shown as `****`) in consoles and in describe-style command output. Masking is display only. CloudFormation still **stores** the value as part of the stack, the program that supplies it still holds it, the Lambda that receives it still sees it, and a principal with enough IAM permission may still be able to obtain it. `NoEcho` is not encryption and is not an access control.
- **Guided deploy.** `sam deploy --guided` asks questions one at a time and can save the answers in `samconfig.toml`. Its prompt for a `NoEcho` parameter MAY or MAY NOT hide what you type or paste. That is **UNVERIFIED** (the SAM source suggests it does; the AWS documentation does not say so), which is why this design requires a Prompt masking test before the real secret goes near it. The test has an offline Stage A and an AWS-touching Stage B. Stage B is a hard stop unless its preconditions are all verified and recorded.
- **`UsePreviousValue`.** A CloudFormation instruction meaning "keep whatever this parameter was on the last deploy". SAM sends it automatically for every parameter you do not supply. It is how a secret survives later deploys without being supplied again. It is invalid on the very first deploy, because there is no previous value.
- **Prompt masking test.** A rehearsal of the guided deploy prompts with a disposable dummy value (never the real secret) in a throwaway directory, to find out whether your terminal shows what you type or paste, and whether SAM writes the dummy into `samconfig.toml`. Pass or fail only is reported. Stage B of it touches AWS and can create the SAM-managed bootstrap stack, so it runs only after its preconditions are verified.
- **Process list (`ps`).** A list of every running program and the words typed after it. Other programs on the computer can read it while the program runs. A secret typed after a command name appears there. A secret typed at a prompt after the program has started does not.
- **Shell history.** The file where the terminal remembers the commands you typed (`~/.zsh_history`). It records command lines, not what you type into a prompt after a program starts.
- **Rewrite.** A hosting rule that answers a request for `/d` or `/disks/123` with `index.html`, so the React app can draw that screen. Without it, a reload on those addresses returns a 404.
- **CORS (origin).** The website address that a browser is allowed to call another server from. API Gateway, the Lambda and the S3 bucket each carry their own list.
- **IAM Identity Center profile.** A way to sign in from the terminal with a short-lived login (`aws sso login`) instead of keeping a permanent access key on the computer.
- **AWS Amplify Hosting (Gen 3).** AWS's host for websites, similar in role to Vercel or Netlify. `aws amplifygen3` is a command in the AWS CLI. You give it your source, it runs `npm ci` and `npm run build` on AWS, and serves the `dist` folder. For this project it hosts only the static React build. The API and database stay in the SAM stack.
- **Amplify app, environment, deployment.** An *app* is one website with a unique name. It starts with two *environments*: `preview` (where every deploy goes by default) and `production`. Each deploy creates a *deployment*, an immutable snapshot with its own address. The app's production address is `<app-name>.amplify.app` and the preview environment's is `preview-<id>--<app-name>.amplify.app`.
- **SPA fallback.** A React single-page app draws screens like `/disks/123` in the browser. A server that has no such file would answer 404 on a reload. `"spa_fallback": "/index.html"` in `frontend/amplify.jsonc` tells Amplify to answer those paths with `index.html`. It works only for paths with no dot in the last segment, which is true for every route here.
- **Environment role.** The IAM role Amplify's build uses. The CLI creates one for each environment with `PowerUserAccess` (broad rights, no IAM administration). Creating it is new IAM, so it needs your yes, and it goes into teardown.
- **MCP (Model Context Protocol) AWS server.** A connection that lets the assistant make AWS calls with your `kiro-agent` profile. In this design it is how the assistant reads (and, after saying so, changes) AWS. It does not include the SAM CLI.
- **AWS Budgets.** A global AWS service that emails you when spending (actual or forecast) passes a limit you set. Unlike the CloudWatch billing alarm, it is not tied to `us-east-1`.
- **Eventually consistent index (GSI).** A second lookup on a DynamoDB table that can be a moment behind the main table. DynamoDB Local does not reproduce this lag. Real DynamoDB does.

## Decisions and their status

Before the 2026-12-01 hosting update, only two things had been explicitly approved by the user in the conversation: the **Phase 6 requirements document**, and the **step order** (Decision 8, including the teardown README approved before the first deploy and approval checkpoints between steps). The user also gave **recommended choices** for the nine open decisions, and said the secret-handling technique is left to this design, which must establish a concrete method that meets Requirement 7.3 before any deploy task uses it. Those recommended choices are the working basis of this design but are **not final until confirmed**. Nothing else (the secret technique, the template CORS edit, the AWS CLI install, helper scripts, favicon artwork, AWS account details, the Vercel path, cutoff dates, demo length, judge access) has been confirmed.

**Hosting update 2026-12-01.** Also explicitly approved by the user: Amplify Hosting Gen 3 for the frontend with Vercel kept as the documented fallback; the one-line `tech-conventions.md` change; dropping the HTTP `Referrer-Policy` header requirement (requirements change); the amended AWS-access rule (Decision 2A, see "Who runs what"); and an AWS Budgets cost limit (the amount and email are Open Question 15).

Status labels used below:

- **Approved**: the user explicitly approved it.
- **Proposed, to be confirmed**: the user's recommended choice; the design follows it, and it can still change.
- **Open**: needs the user; see Open Questions.

Other sections refer to "Decision N". Those references mean the row below with its status, not a final decision.

| # | Choice | Status | What it means for this design |
|---|---|---|---|
| 1 | **1C.** Prepare the local demo in parallel while pursuing AWS deployment, with a clear cutoff date. | Proposed, to be confirmed. The dates themselves are **Open** (Open Question 2). | "Cutoff rule and local fallback" defines checkpoints and what the local preparation consists of. The dates are the user's to set. |
| 2 | **2A (amended 2026-12-01, approved)** for the backend: `sam build` and `sam deploy` run in the user's own terminal. **AWS Amplify Hosting Gen 3 for the frontend** (was Vercel; Vercel is the documented fallback). | Amplify path and the access rule: **Approved** by the user 2026-12-01. The Amplify app name is **Open** (Open Question 6). | Read-only AWS calls: the assistant runs them freely. Mutating AWS calls and `aws amplifygen3` commands: the assistant may run them after saying what each creates, changes or deletes. Production deploys, deletes, IAM role creation and anything that costs money wait for the user's yes. The assistant never reads, prints or logs the ShareTokenSecret, stack parameter values for it, Lambda environment values, account numbers, credentials or signed URLs. See "Who runs what". |
| 3 | Keep the `ShareTokenSecret` `NoEcho` parameter (which masks it, see "Supplying the ShareTokenSecret"). One production API origin (`AllowedOrigin`). S3 CORS is the production origin plus localhost during development, then the production origin only. Add the Amplify `spa_fallback` setting (no `Referrer-Policy` header: dropped 2026-12-01, keep the meta tag). No throttling for the demo. Do the cost guardrails (billing alert, teardown). | Proposed, to be confirmed. The secret technique is **Open** (Question 1) and the template edit is **Open** (Question 7). | "Template change", "Amplify Hosting", "Cost guardrails" and "Teardown" below. |
| 4 | **4A.** Verify on the one deployed stack, then use that stack for the demo. | Proposed, to be confirmed. | One stack. Test disks are deleted afterwards. |
| 5 | Run VoiceOver if time permits and report honestly if not. Defer or drop the letter signature in Caveat. Run `npm run build`. Verify the browser photo upload to S3 on AWS. Check true 200% zoom and the focus ring on paper panels. Add the favicon. Skip throttling. | Proposed, to be confirmed. Favicon artwork is **Open** (Question 10). | Accessibility, favicon and Real-AWS sections. The letter signature is proposed as dropped (see "Carried gaps"). |
| 6 | **6B.** Check recipient screens at phone widths and make only small, user-approved fixes. | Proposed, to be confirmed. | "Mobile check". |
| 7 | **7A.** Live deployed demo with a recording and a spare link. | Proposed, to be confirmed. Duration and judge access are **Open** (Questions 3 and 4). | "Demo". |
| 8 | The step order of Open Decision 8, with the teardown README written and approved in Step 5 before the first deploy in Step 6, and approval checkpoints between steps. | **Approved** by the user. | "Delivery Steps". |
| 9 | **9A.** Absorb Phase 1 tasks 9.1, 9.2, 10.1, 10.2 and 11 into Phase 6. Mark them complete only when their checks pass. | Proposed, to be confirmed. | "Phase 1 tasks absorbed". |

Approval gates that stay in force regardless of the table: tell first and wait for approval before any Backend or `template.yaml` change; approval before any new dependency, AWS service or paid resource; approval of the ShareTokenSecret technique before any deploy task uses it, **where the technique is itself conditional on every required exposure check passing, and where no technique is verified to meet Requirement 7.3 yet, so deployment stays blocked unless Open Question 14 is resolved by verification or by your own explicit requirements change (none is approved)**; a recorded Prompt masking test verdict before the first real `sam deploy`; **a separate approval for Stage A (offline) and a separate, explicit approval for Stage B (AWS-touching), where one never implies the other and Stage B is given only after its preconditions G1 to G6 are verified and recorded**; approval of the teardown README before the first deploy.

## Open Questions (need your input before the step that uses them)

None of these is decided. Each has options, tradeoffs and a recommendation. "Blocks" says which step cannot start without the answer.

| # | Question | Options and tradeoffs | Recommendation | Blocks |
|---|---|---|---|---|
| 1 | **Approve the ShareTokenSecret technique, conditional on the Prompt masking test.** Primary: the guided prompt (`sam deploy --guided`), used **only if** the masking test (see "Supplying the ShareTokenSecret") yields "Primary technique verified". **No technique, primary or fallback, is verified to meet Requirement 7.3 today.** The primary stays UNVERIFIED until every required exposure check passes (Stage A and Stage B both run and passed). F2 (a protected config file read with `--config-file`) is only a **candidate fallback, UNVERIFIED**, with four named uncertainties (parts (a) to (d)) plus the file-creation, storage and backup exposure checks, and is not recommended until all of them pass. What happens if nothing is verified is Open Question 14. Requirement 7.3 stays as written and no change to it has been approved. | (a) Guided prompt, secret pasted from the clipboard: no file and no command line, **if** the prompt hides input and SAM skips the value when saving (both UNVERIFIED until the test). (b) `--parameter-overrides` with the value: appears in the process list and possibly history. Rejected by Requirement 7.3. (c) F2 candidate: a protected owner-only file outside the repository, deleted after the deploy. Plain text on disk for a few minutes. Not shown to meet 7.3, and needs its own dummy test first. (d) F3, create the stack with an empty secret and set it afterwards through CloudFormation: console masking and `update-stack` arguments unverified, and F3a conflicts with 7.1 as written. (e) Visible entry at the prompt (F1): fails Requirement 7.3 ("terminal output"). It is rejected and is not a normal path. Accepting it would need an explicit change to `requirements.md` that you approve yourself after reviewing the risks (Open Question 14, option C). No such change is approved. (f) Secrets Manager or SSM (F4): new AWS service, code change, a small monthly cost. | (a) if and only if every required exposure check passes and the result is recorded (a partial pass, such as Stage A passed and Stage B not run, is NOT verified). Approve nothing else as a fallback until it has passed its own checks. If nothing verifies, Open Question 14 applies and Step 6 stays blocked. | Step 6 (the test itself runs in Step 5). |
| 2 | **Cutoff dates.** Please set three dates: D1 "first successful deploy by", D2 "real-AWS verification finished by", D3 "demo recording frozen by". Or say explicitly how and when you will set them. | Any dates. Tight dates leave less slack for AWS account delays. | Leave a day or more between D1 and D2 and between D2 and D3. | **Step 5 does not begin, and no cutoff clock runs, until D1, D2 and D3 are set** (or you have chosen how they will be set). |
| 3 | **Demo length.** How long is the demo slot? | The script is built from beats ranked must, should, could (see "Demo"), so it fits any length. 90 seconds keeps only the musts. 3 minutes adds the creator side. 5 minutes adds Kiro Edition, preview and revocation. | Tell me the limit. Without one, plan for 3 minutes with a 90-second cut. | Step 9. |
| 4 | **Do judges get a link to try?** | (a) Production site plus the Demo disk's share link, read-only. Judges can explore, they cannot change the demo disk. (b) Video only. (c) Production site open for judges to make their own disks. | (a). (c) needs the disk-count and capacity limits to carry the load, and no throttling is planned. Also say when you want Teardown to happen after judging, because the link stops working then. | Step 9. |
| 5 | **AWS account and sign-in.** Does an account exist, when was it created, which region (the repo said `us-east-1`; **Region update 2026-12-01: answered, the home region is `us-east-2`**), and which sign-in will deploy (answered 2026-12-01: `aws login` browser flow as the account owner, profile `kiro-agent`, accepted for a short-lived personal sandbox; the IAM Identity Center user was offered and not chosen)? And how broad is the deploy identity's permission? | (a) A broad "administrator" permission set on a personal sandbox account: simplest, one login. (b) A custom narrow policy for CloudFormation, IAM roles, Lambda, API Gateway, DynamoDB, S3 and CloudWatch: tighter but slow to get right and a common source of failed deploys. Breadth matters for the secret too: any identity that can read stack parameters or Lambda configuration in this account may be able to obtain `ShareTokenSecret` (see "Who can read the secret"). | **Region update 2026-12-01:** `us-east-2`, the account's home region (the earlier `us-east-1` reasoning no longer applies). (a) for the sandbox, used only for this project. | Step 5. |
| 6 | **Hosting update 2026-12-01: Amplify app name, GitHub push and the Amplify role.** (a) The Amplify app name (default `floppygram`; lowercase letters, digits, hyphens, at most 40 characters; it cannot be renamed, and it becomes the address `<app-name>.amplify.app`). (b) Your yes to creating the Amplify environment role (new IAM, `PowerUserAccess`, part of teardown). (c) Pushing the repository to a **public** GitHub repository named `kiroween-2026` (the hackathon requires a public repo; no remote exists yet). Deploys do not need GitHub, because `aws amplifygen3 deploy` uploads the local source. A GitHub connection is optional and not planned. The git history is scanned for secret-shaped strings before the first push. (d) Whether to turn off the anonymous CLI telemetry notice with `aws amplifygen3 telemetry disable` (offered, optional). | (a) `floppygram`, unless taken (checked with `app get`). (b) Yes. It is needed for any build and the alternative (Vercel) is the fallback. (c) Push, after the history scan. Skip any GitHub connection. (d) Your choice. | Step 5 (the name, the file, the preview build check), Step 6 (the production address and production deploy). |
| 7 | **Approve the template edit** (the S3 CORS rule, "Template change"). | Edit as described, or edit it yourself. The tell-first rule applies. | Approve. | Step 5. |
| 8 | **Approve installing the AWS CLI** (a local tool, not a repository dependency, for example `brew install awscli`). | Needed for sign-in, billing checks, bucket emptying, log checks and the verification matrix. The console can do some of it by hand. | Approve. | Step 5. |
| 9 | **Approve new helper scripts under `backend/scripts/`** (no new dependency): `check-aws.sh` (CORS, bucket and stack-shape checks), `check-logs-aws.sh` (log hygiene without printing matches) and optionally `seed-demo-disk.sh`. They only call HTTP endpoints and read-only AWS commands. | Without them the same checks are typed by hand and are easier to get wrong. | Approve `check-aws.sh` and `check-logs-aws.sh`. `seed-demo-disk.sh` only if you want a repeatable local demo disk after each DynamoDB Local restart. | Step 7 and Step 9. |
| 10 | **Favicon artwork.** | (a) A small original floppy-disk icon as SVG in ink and mustard. (b) The Kiro ghost (`frontend/src/assets/kiro-ghost.svg`): on brand for Kiro, but the tab would then look like the Kiro Edition on every page. | (a). Original artwork, no dependency. | Step 3. |
| 11 | **When can you run the VoiceOver pass?** The checklist is ready (sections 1, 3 and 5). Only you can run it. | Run it before deployment (Step 2) so fixes land before the demo. Or run it on the deployed site (Step 7 or 9) so it also covers production. Or not at all, and the README says so. | Run the Share dialog, arrival, opening an item and the unavailable screen first (about 30 minutes) in Step 2, and the rest if time allows. | Step 2. |
| 12 | **The unused S3 key prompt.** Guided deploy forces a typed value for the `S3SecretAccessKey` parameter (also `NoEcho`, so also subject to the masking uncertainty, which is harmless for a throwaway word), which only the local MinIO setup uses. | (a) Type a meaningless word. The Lambda ignores it when `S3_ENDPOINT` is empty (checked in `backend/src/lib/objectStore.ts`). (b) Later, tidy the template so local-only parameters are not deployed. A template change with its own approval. | (a) now. (b) only if you want to. | Step 6. |
| 13 | **Two separate approvals for the Prompt masking test: Stage A (offline) and Stage B (AWS-touching).** Approving Stage A does not approve Stage B, and approving Stage B does not approve Stage A. Each is asked for and recorded on its own. Stage A needs a stand-in template and a throwaway directory outside the repository and makes no AWS contact. **Stage B is a hard stop.** It runs only if all of G1 to G6 are verified and recorded first: (G1) you approved the test template's resource list (one `AWS::CloudFormation::WaitConditionHandle`, never created); (G2) the stack name `fgtest-maskprobe-<YYYYMMDD>` and region `us-east-2` are written down; (G3) a cost alert exists with its email subscription confirmed (the CloudWatch `EstimatedCharges` alarm, or the AWS Budgets email alert if that alarm cannot be created from this account; **UNVERIFIED which one is possible**), **or you explicitly accept the risk of running without it (that acceptance is yours to give, is not assumed and is not recommended)**; (G4) you reviewed the cleanup commands before the run; (G5) you gave explicit, separate approval to run an AWS-touching test that may create the persistent SAM-managed `aws-sam-cli-managed-default` stack and its versioned bucket; (G6) the AWS CLI is installed and approved (Question 8), sign-in works and Stage A passed. If any is not verified, Stage B is not run and the verdict is "not verified". Stage B is also an operational time box (see "Hard rules during the run", rule 4): AWS does not clean up after it. | (a) Approve Stage A now. Decide on Stage B later, as its own question, after the billing alarm exists. (b) Give both approvals now, as two separate recorded answers, with Stage B still blocked until G1 to G6 are recorded. (c) Decline Stage B: the verdict is "not verified" and Open Question 14 applies. (d) Run Stage B without the billing alarm: only if you explicitly accept that risk in writing in your reply, which is your own decision and is not recommended. | (a). Do not run without the alarm. | Step 5. |
| 14 | **What happens if no technique is verified to satisfy Requirement 7.3 (decision rule).** Requirement 7.3 stays as written. **No change to any requirement has been approved, and this design assumes none.** Today no technique is verified. A technique counts as verified only when every required exposure check passes and the pass is recorded as pass or fail only. For the primary guided prompt those checks are: prompt echo of typed input, prompt echo of pasted input, scrollback, process list, shell history, `samconfig.toml` content, SAM summary masking and other terminal output (Stage A and Stage B both run). For F2 they are parts (a) to (d) plus the same exposure checks for creating, storing and reading the config file, including backups and indexing. A partial pass (for example Stage A passed and Stage B not run) is NOT verified. **Rule:** (1) If a technique is verified, you may approve it for the deployment procedure (Open Question 1). (2) If no technique is verified, **AWS deployment (Step 6) and every step that needs the deployed stack (Steps 7 to 9, and the deployed parts of Step 10) remain blocked** until either (i) a compliant approach is established and verified, or (ii) you explicitly approve a change to the requirements after reviewing its risks. While blocked, local-demo preparation continues (Decision 1C) and the cutoff rule applies as already designed (D1, D2 and D3 are the dates you set under Open Question 2; this design invents none). | (A) **Stay blocked and keep working to verify.** Keep 7.3 as written. Run Stage A, Stage B (only with its own approval and G1 to G6) and the F2 checks (F2-1 to F2-6 offline, F2-7 on AWS only with its own approval). Consequence: if nothing verifies before D1, the local demo becomes the primary demo and the submission says no deployed demo was verified. (B) **Establish a different compliant approach and verify it.** For example move the secret to SSM or Secrets Manager (F4). It needs approval under Requirement 1.1, a Backend change and a template change under Requirement 1.2, a new AWS service and a small cost, and it changes what 7.1 means, so it may itself need a requirements change you approve. Strongest control, largest change. (C) **You explicitly approve a requirements change after reviewing risks.** This design does not recommend it and does not assume it. If you choose it, it must name the clause, the exposure accepted and the mitigations that remain. Candidates: *7.3 "terminal output"* (accept F1, visible entry at the prompt): exposure is that the secret is shown on screen and can be captured by scrollback, screen sharing, recordings, terminal logging and shoulder surfing. Mitigations: clear scrollback and clipboard, private room, no recording, rotate after the deploy. *7.1 "enters it as a deploy parameter in the user's own terminal"* (accept F3a, entry in the CloudFormation console): exposure is a browser field whose masking is unverified, plus a stack that exists with an empty secret between the two steps. Mitigations: sharing routes fail closed with 500 while the secret is empty, close other tabs, rotate if in doubt. *7.3 "tracked files"/"saved to samconfig.toml" scope* (accept F2, a short-lived owner-only file outside the repository): exposure is plain text on disk for minutes, readable by processes you run and by backup or indexing tools. Mitigations: owner-only mode, folder outside the repository, delete after deploy, exclude from backup if possible. Any such change is made in `requirements.md` by you, or by the assistant only on your explicit instruction. | (A) now, with the local demo prepared in parallel (Decision 1C). Move to (B) only if you want a verified compliant deployment and accept the extra scope. Choose (C) only as your own decision after reading the exposure above, and only if (A) and (B) cannot finish before your cutoff. It is never the default. | Step 6 (and Step 5 for the order of tests). |

| 15 | **Hosting update 2026-12-01: AWS Budgets limit and alert email.** What monthly limit and which email address? | A monthly **cost budget** with email alerts. Recommendation (numbers are a recommendation, not a decision): **10 USD per month**, alerts at **50% and 80% of actual spend** and at **100% of forecasted spend**. Budgets is global and not tied to `us-east-1`. The Budgets API and CloudWatch `us-east-1` reads were verified to work (budget count 0, alarms 0). Creating a CloudWatch `EstimatedCharges` alarm in `us-east-1` is untested and stays an **optional second net**. The user's expected bonus credits are **not relied on** for any decision here. | The recommended numbers, with a confirmed email. | Step 5 (task 9.6), Stage B (G3). |

## Carried gaps (Open Decision 5, proposed choices, to be confirmed)

| Gap | Result |
|---|---|
| VoiceOver pass | Run if time permits (Step 2, or on production). If not run, the checklist stays unticked and nothing claims screen-reader verification (Requirement 3.10). |
| Letter signature in Caveat | **Proposed: dropped.** Recorded in `docs/build-journal.md` and the README's known limitations (Requirement 5.5). No code. |
| `npm run build` not run in Phase 5 | Step 1. |
| Browser photo upload to S3 | Step 7, on the deployed stack and not MinIO. |
| True 200% zoom, focus ring on paper | Step 2. |
| Favicon | Step 3 (Question 10). |
| Throttling | Skipped. Recorded as a known limit in the README (an abuser could run up usage; the billing alarm is the backstop). |

## Architecture

### Deployed topology

```mermaid
graph LR
  subgraph Visitor
    B[Browser]
  end
  subgraph Amplify Hosting us-east-2 - app floppygram
    V[Static Vite build, dist folder<br/>amplify.jsonc: spa_fallback]
  end
  subgraph AWS us-east-2 - stack floppygram
    AG[API Gateway REST, stage prod<br/>CORS: AllowedOrigin]
    L[Lambda nodejs24.x arm64<br/>env: ALLOWED_ORIGIN, SHARE_TOKEN_SECRET, TABLE_NAME, BUCKET_NAME]
    D[(DynamoDB on-demand<br/>GSI1, GSI2)]
    S[(S3 private bucket<br/>CORS rule, 7-day pending expiry)]
  end
  M[(sam-cli-managed-default stack<br/>artifact bucket)]
  B -->|HTML, JS, assets| V
  B -->|fetch with Authorization| AG --> L --> D
  L --> S
  B -->|signed PUT / GET| S
  M -. holds uploaded Lambda zip .-> L
```

Notes:

- `resolve_s3 = true` in `samconfig.toml` makes SAM create a **second** stack named `aws-sam-cli-managed-default` with an artifact bucket. It is not part of `floppygram`, so deleting `floppygram` does not remove it. Teardown must cover it (Requirement 11.7).
- API Gateway, the Lambda and the S3 bucket each take the production origin from the same `AllowedOrigin` value, except the S3 rule, which the template hardcodes today (see "Template change").
- No resource in the stack charges by the hour. The checks in "Real-AWS verification" confirm this by listing the stack's resource types.

### Order of work: the address problem

The backend needs the frontend's production address (for CORS). The frontend build needs the backend's API address. Each is needed before the other exists. Breaking the loop (**Hosting update 2026-12-01**):

```mermaid
sequenceDiagram
  participant U as You
  participant F as Amplify app floppygram
  participant A as AWS stack
  U->>F: 1. Choose the app name, write amplify.jsonc, app get, create (your yes for the role)
  F-->>U: 2. Preview deploy as the build check (preview address, not the production one)
  U->>F: 3. Read the production address from app get or CLI output; if it is not shown, one placeholder production deploy after your yes
  F-->>U: https://<app-name>.amplify.app
  U->>A: 4. sam deploy --guided in your terminal with AllowedOrigin = that address
  A-->>U: 5. ApiUrl output
  U->>F: 6. Build with VITE_API_BASE_URL = ApiUrl, production deploy after your yes
  U->>A: 7. Verify (CORS and journeys)
```

The skill says every app gets its `<app-name>.amplify.app` address the moment it is created, and also says to take URLs from CLI output and never from a template. So the address is read from `aws amplifygen3 app get --app <name>` or from the output of `create` or `deploy`, not assumed. **UNVERIFIED:** whether the production address is shown before any production deploy exists. If it is not, step 3 is one placeholder production deploy (built without an API address, so the app loads but its API calls fail), which needs your yes, and step 6 is the second production deploy. If the address cannot be obtained without extra approvals, that is a switch criterion for the Vercel fallback (Finding 15).

**Preview address and the API.** The `preview` environment has its own address (`preview-<id>--<app-name>.amplify.app`). The Backend allows exactly one origin (`AllowedOrigin`, the production address), and the S3 rule gets the same production address. So pages served from the preview address cannot call the API or upload to S3: the browser refuses them (CORS). That is **accepted and intended**: the preview deploy is used only as a build check (the build passes, `index.html` is served, a reload on `/disks/abc` and `/d` returns the app because of `spa_fallback`, assets load). No CORS entry for the preview address is added to the S3 rule or the API, because the preview address contains an id (stability UNVERIFIED) and a wildcard would let any app under that name pattern use the bucket's signed URLs. Journeys and the browser photo upload (V-5) run on the production address.

### Cutoff rule and local fallback (Decision 1C)

**Precondition.** D1, D2 and D3 are a required user decision (Open Question 2). Step 5 (billing alerts and account readiness) does not begin, and no cutoff clock runs, until you have set the three dates or explicitly chosen how they will be set. This design proposes no specific dates.

Checkpoints (the dates are yours):

| Checkpoint | Condition | If missed |
|---|---|---|
| **A** (end of Step 5, readiness; D1 to D3 already set) | Account active, you can sign in from the terminal, billing alarm created, teardown README approved, **a technique verified to satisfy Requirement 7.3 and approved by you (the primary after Stage A and Stage B both pass, or a candidate after all its own checks pass), or your explicit, recorded requirements change under Open Question 14 option C (none is approved today)**, `sam validate --lint` and `sam build` pass | The deploy cannot start and Step 6 stays blocked. Local-demo preparation is already running, so nothing is lost, and the D1 to D3 dates you set apply unchanged. |
| **D1** (end of Step 6) | `floppygram` stack is `CREATE_COMPLETE`, the Amplify production site opens the app, and a creator can create a disk from production | **Cutoff.** Switch to the local demo as the primary. The deployed site stays up if it works, and the submission says exactly what was and was not verified. |
| **D2** (end of Step 7) | The real-AWS matrix is recorded (pass, fail or not run for every row) | Submit what is recorded. Rows marked "not run" appear in the README as unverified. |
| **D3** (Step 9) | The recording is made from a passing run and the Demo disk and spare link exist | Use the best earlier recording. Do not change code after D3 except for a demo-blocking bug. |

Local-demo preparation (starts in Step 4, finishes in Step 9, in parallel with the AWS work):

1. **Runbook** (`docs/demo-runbook.md`, a new document): the five services and their ports, the exact start commands from `README.md`, a pre-flight list (ports free or reused, `backend/env.json` has `SHARE_TOKEN_SECRET`, bucket and table created), and the warning that DynamoDB Local runs `-inMemory`, so a restart erases every disk and link.
2. **Demo disk (local)**: one saved disk with a photo, a letter and a link, made through the real UI. With Question 9 approved, `seed-demo-disk.sh` recreates it after a restart. Otherwise the runbook lists the manual clicks.
3. **A rehearsal** on the local stack in Step 4 (the first full pass), and a recording of a passing local run, which is also the last rung of the fallback ladder.
4. **A decision test**: at D1, if the deployed journey does not work, or Step 6 is still blocked because no technique is verified (Open Question 14), the local runbook is the demo. The Demo script (below) is written so each beat works on either stack.

## Components and Interfaces

### Supplying the ShareTokenSecret (proposal, needs your approval, Open Question 1; gated by the Prompt masking test)

This is the one technique detail Requirement 7 deferred to design. It must keep the secret out of `backend/samconfig.toml`, shell history, process-list and log command-line arguments, terminal output, tracked files, the README, the journal, commits and screenshots (Requirement 7.3), before any deploy task uses it.

**Status: a proposal with an unverified assumption.** The earlier draft of this design said the `sam deploy --guided` prompt hides what you type. That was inferred from reading SAM CLI source code, which shows what the authors intended. It is not a test of what the installed version (1.174.1) does in your terminal with a pasted value for this exact parameter. The AWS documentation for guided deploy describes the prompts and does not state that parameter input is masked. So this design treats masking as **UNVERIFIED** until the **Prompt masking test** below passes, and it lists **candidate fallbacks that are not verified to meet Requirement 7.3** for the case where the test fails or is inconclusive. If the primary is not verified, no option is verified, and the decision rule in Open Question 14 applies: deployment stays blocked until a compliant approach is verified or you explicitly approve a requirements change (none is approved). No deploy task may use the real secret until a technique has passed every required exposure check, the result is recorded as pass or fail only, and you have approved that technique.

**What this technique does and does not do.** At best it keeps the secret out of the places where it is easy to leak by accident: the saved SAM settings, the shell history, the process arguments, the screen, the repository and every document. It does **not** keep the secret out of CloudFormation or out of the Lambda. The value must reach the function, so it is necessarily stored by CloudFormation as a stack parameter and held in the Lambda's environment. `NoEcho` only **masks** the parameter in CloudFormation output. Limiting who can read those two places is a mitigation by restricting access. It does not eliminate the exposure.

#### Evidence status of each claim about the guided prompt

| Claim | Evidence | Status |
|---|---|---|
| The prompt for a `NoEcho` parameter does not show typed or pasted characters | The 1.174.1 source calls the prompt with `hide_input=True` for parameters whose `NoEcho` is true (`commands/deploy/guided_context.py`, `prompt_parameters`). This is source reading. AWS documentation does not state it. | **UNVERIFIED.** The prompt MAY or MAY NOT hide input in your terminal with a pasted value. The masking test decides. |
| A `NoEcho` value is not written to `samconfig.toml` | The 1.174.1 source marks such values `Hidden` and skips them when it writes `parameter_overrides` (`guided_config.py`, `_save_parameter_overrides`). Source reading only. | **UNVERIFIED** for the real flow. The writing step runs only after SAM has made AWS calls (see "What the guided flow does before and after the AWS calls"), so it cannot be exercised end to end offline. |
| `--config-file` replaces `backend/samconfig.toml` and does not merge with it | `cli/cli_config_file.py`, `configuration_callback`: the one file named is read. `sam deploy --help` describes it as a configuration file of default parameter values. | **UNVERIFIED** at runtime (candidate F2, part (a)). |
| `parameter_overrides` read from a `--config-file` file reach a `NoEcho` parameter and are masked in the summary | `handle_parse_options` and `merge_parameters`; `hide_noecho_parameter_overrides` in `deploy_context.py` `run` | **UNVERIFIED** (candidate F2, part (b)). |
| Command-line values are saved to a config file only with `--save-params` | `cli/cli_config_file.py`, `save_command_line_args_to_config` returns early without the flag | **UNVERIFIED** at runtime (candidate F2, part (d)). |
| The SAM deploy summary prints `*****` in place of a `NoEcho` value | Source (`commands/deploy/utils.py`, `hide_noecho_parameter_overrides`; used in `deploy_context.py`). | **UNVERIFIED** at runtime. Shown only after the save step. |
| A later plain `sam deploy` keeps the stored secret | Source (`merge_parameters` sends `UsePreviousValue` for parameters not supplied). Consistent with the CloudFormation meaning of `UsePreviousValue`. | Likely, **UNVERIFIED** for this stack. Confirmed by the V-13 journeys and check 5 after the second deploy. |
| Environment variables can supply a template parameter to `sam deploy` | A search of the 1.174.1 source finds environment variables only for the template path, the Docker settings and debug, none for parameter overrides. | Not available (source reading; not confirmed in documentation). |

#### What the guided flow does before and after the AWS calls (read from the 1.174.1 source, ordering UNVERIFIED at runtime)

| Order | What happens | AWS contact |
|---|---|---|
| 1 | Prompts for stack name and region, then one prompt per template parameter (a `NoEcho` parameter gets the masked-input prompt if the source is accurate), then "Confirm changes before deploy", capabilities, rollback and the save choice. | None. |
| 2 | "Looking for resources needed for deployment": `manage_stack` calls CloudFormation and **creates, executes and waits for, or reuses,** the `aws-sam-cli-managed-default` stack and its artifact bucket, with no confirmation (`lib/utils/managed_cloudformation_stack.py`, `_create_stack` executes its own changeset). | **Yes, creates a real stack and bucket the first time.** |
| 3 | `samconfig.toml` is written (including the hidden-parameter skip), then "Saved arguments to config file" is printed. | None, but only reached after step 2. |
| 4 | The deploy begins: the summary (with `*****` for `NoEcho` values), then the template text is uploaded to the managed bucket **before** the changeset is created (`deployer.py`, `_process_kwargs`), then a CREATE changeset. | Yes. An S3 object, then a stack in `REVIEW_IN_PROGRESS` with a changeset and, per AWS documentation (UNCONFIRMED here), no resources. |
| 5 | "Deploy this changeset?" is asked **after** the changeset exists, and **only if** "Confirm changes before deploy" was answered yes (`deploy_context.py`, `deploy`). `--no-execute-changeset` returns before this prompt. | Already done. |

Consequence for the test design: answering "N" at "Deploy this changeset?" is **not** a way to avoid AWS resources, because the managed stack, the artifact upload and the changeset all exist by then. Stage A therefore stops with Ctrl-C before step 2. Stage B is specified precisely, with its resource list, bounds, preconditions and cleanup, under "Stage B" below. The ordering is read from source, not confirmed by running it, and is marked unverified.

#### Where the secret goes and who can reach it

| Place | Holds the value? | Who or what can reach it | Mitigation |
|---|---|---|---|
| Your clipboard (from `pbcopy`) | Yes, until cleared | Anything that reads your clipboard, including a clipboard manager or Universal Clipboard | Clear it right after the deploy starts (`pbcopy < /dev/null`) |
| The terminal prompt (primary technique) | Yes, while you paste | Your terminal session. **Whether the typed or pasted text is shown on screen or kept in scrollback is UNVERIFIED** until the Prompt masking test. It is not in history or in process arguments because it is entered after the program starts (this part is independent of masking) | Prompt masking test; clear scrollback afterwards |
| A protected local file (candidate fallback F2 only, UNVERIFIED) | Yes, while the file exists | Anything running as you, any backup tool that copies the folder, and anyone with disk access to the machine | Folder outside the repository, owner-only permissions, deleted right after the deploy |
| The `sam` process (memory) | Yes, while it runs | The same user on your computer | Short-lived; the value is not passed on the command line |
| `samconfig.toml`, shell history, process arguments, the repository, README, journal, commits, screenshots | **No**, by design | Not applicable | Pattern checks (below), review by a person, and the procedure itself. These checks catch likely mistakes. They do not prove nothing was missed. Whether `samconfig.toml` stays clean under the primary technique is UNVERIFIED until the masking test (Stage B) |
| The CloudFormation stack parameter | **Yes, stored by CloudFormation.** Shown masked (`****`) in the console and in describe-style output | Principals whose IAM permissions allow reading the stack or its template and parameters in this account may be able to obtain the value. Masking does not stop a sufficiently privileged principal. | Limit who can read stack parameters in this account (see below) |
| The Lambda environment variable `SHARE_TOKEN_SECRET` | **Yes, readable.** Visible to the function's code at runtime, and returned in clear text by the Lambda configuration read | Principals with Lambda configuration read permission (for example `lambda:GetFunctionConfiguration`); anyone who can change the function's code; the function itself | Limit who can read Lambda configuration or change the function (see below) |
| CloudWatch logs | **No**, if the Backend logs only fixed labels (Requirement 6.3) | Anyone who can read the log group | Log hygiene check (pattern check, below) |

#### Who can read the secret (least privilege)

The deploy identity's breadth matters. In this account, an identity with broad administrator permission can read the stack parameters and the Lambda configuration, so it can obtain the secret. This is accepted for a personal sandbox account only if that account is used by one person and for this project (Open Question 5). The aim is to limit access, and the exposure remains:

- Only the deploy identity (you) should be able to read CloudFormation stack parameters and Lambda configuration for `floppygram`. Do not grant read access to those two places to other people, other tools, CI jobs or shared roles.
- Do not run `aws lambda get-function-configuration` without `--query`, and do not paste `describe-stacks` output into a document without checking it. The stack output shows the masked value, but the Lambda output shows the real one.
- Treat anyone who gains those permissions, or can change the function's code, as able to derive every disk's share link (together with a disk id). Rotation (below) is the response if that is suspected.
- A narrower deploy policy would reduce who and what can read the secret, at the cost of a slow set-up (Open Question 5). Moving the secret to a service built for it (Secrets Manager or SSM) would add control over reads and audit, at the cost of a new service. Neither is proposed here without your approval.

#### Prompt masking test (REQUIRED PRE-DEPLOYMENT CHECK)

**Gate.** This test (or the equivalent full set of exposure checks for a candidate such as F2) must have a recorded result before any deploy task and before the first real `sam deploy`. It is listed as a gate in Delivery Steps (Step 5, Checkpoint A, and the Step 6 precondition), in "Items needing approval" and in Property 12. The assistant does not start Step 6 without a recorded verdict of "verified" or your explicit requirements decision under Open Question 14.

**Two separate approvals.** Stage A and Stage B are approved separately and recorded separately. Approval of Stage A is not approval of Stage B. Approval of Stage B is not approval of Stage A, and it is valid only once G1 to G6 are verified. **A pass on Stage A alone, or any run where Stage B is not run, is NOT "verified".** The primary is verified only when Stage A and Stage B both pass (every required exposure check: typed and pasted prompt echo, scrollback, process list, shell history, `samconfig.toml` content, SAM summary masking and terminal output).

**Who runs it.** You, in the same terminal application and shell you will use for the real deploy (a different terminal, such as an editor's built-in terminal, can behave differently). The assistant supplies the commands and never sees the dummy value or the terminal output. You report only **pass**, **fail** or **inconclusive** for each numbered check. The assistant records those words in `docs/phase6-smoke-results.md`, never the value.

**What it uses.** A DISPOSABLE DUMMY that is obviously fake and has nothing to do with the real secret, for example `DUMMY-NOT-A-SECRET-` followed by random digits made fresh for the test. **Never the real secret, not even a part of it, and never a value derived from it.** The dummy exists only in a throwaway directory and on your clipboard for the test, and both are destroyed afterwards.

**What it must not touch.** The real `backend/` folder, the real `backend/samconfig.toml` and the real `backend/template.yaml`. The test runs in a throwaway directory outside the repository (for example from `mktemp -d`) with a **stand-in template** of a few lines (Stage A uses the same one as Stage B, defined under Stage B, with `DummySecret` and `DummyPlain`): one `NoEcho` parameter named like the real one but with a dummy name (for example `DummySecret`), one ordinary parameter as a visible control (`DummyPlain`), and one trivial resource that is never deployed (the exact template is under Stage B). Creating that template file is a new file outside the repository, with no dependency, and needs your approval (Open Question 13).

##### Stage A: offline (no AWS contact, run first)

Run `sam deploy --guided --template-file template.yaml` from the throwaway directory. To avoid reaching your real account by accident, start the command with an empty credential set: no `AWS_PROFILE`, `AWS_CONFIG_FILE` and `AWS_SHARED_CREDENTIALS_FILE` pointing at `/dev/null`, fake `AWS_ACCESS_KEY_ID` and `AWS_SECRET_ACCESS_KEY` values, and `AWS_EC2_METADATA_DISABLED=true`. Whether SAM honors every one of these is **UNVERIFIED**, so this is a belt on top of the real protection, which is to stop before the flow reaches the AWS call (order 2 in the table above): after the dummy prompts, press **Ctrl-C** at the next prompt. Do not answer further prompts.

| # | Check | How | Pass criterion | Reported as |
|---|---|---|---|---|
| A1 | Positive control: the test can see echo | At the `DummyPlain` prompt, type a short visible word | The word is visible as you type (so a blank display at the next prompt means masking, not a broken terminal) | pass or fail |
| A2 | **Typed input is not echoed** | At the `DummySecret` prompt, type the dummy by hand | No character appears on screen as you type, and the prompt does not show it after Enter | pass or fail |
| A3 | **Pasted input is not echoed** | Put a fresh dummy on the clipboard (`printf 'DUMMY-NOT-A-SECRET-%s' "$RANDOM$RANDOM" \| pbcopy`), run again from the start, paste at the `DummySecret` prompt | Nothing appears on screen after the paste | pass or fail |
| A4 | Not in the scrollback | Use the terminal's Find and search the constant text `DUMMY-NOT-A-SECRET` after the run | Zero matches, other than the `pbcopy` command line you typed (which carries the constant text, not the digits) | pass, fail or inconclusive |
| A5 | Not in the process list while the prompt waits | In a second terminal window, while the first sits at the `DummySecret` prompt after the paste, run `ps -axww -o args \| grep -c '[D]UMMY-NOT-A-SECRET'` | `0` (the bracket stops the search matching itself) | pass or fail |
| A6 | Not in shell history | After the run, `fc -W` then `grep -c 'DUMMY-NOT-A-SECRET-[0-9]' ~/.zsh_history` | `0` (history may hold the `pbcopy` line with `%s`, but not the digits) | pass or fail |
| A7 | Cleanup | `pbcopy < /dev/null`; clear the scrollback with the terminal's "Clear Buffer" (the exact command depends on the terminal and is **unverified** here, so confirm by searching again); delete the throwaway directory after checking the path is the one you created | The clipboard is empty, the scrollback search finds nothing, the directory is gone | pass or fail |

**Offline limit, stated honestly.** Stage A cannot show whether the dummy is **saved to samconfig.toml** or **printed in the SAM summary**, because in the source those steps come after the AWS call. A pass on Stage A proves only what the prompt shows and what the process list and history hold. **It leaves the primary technique NOT verified**, because `samconfig.toml` content and SAM summary masking are unchecked until Stage B runs and passes.

##### Stage B: end to end with AWS contact (HARD STOP unless every precondition is verified and recorded)

**Purpose.** Stage B is the only way to check, on the real flow, that (b) the dummy is not saved to `samconfig.toml` and the summary masks it. It touches AWS, so it is separate from Stage A, it is optional, and it is **not run** unless every precondition below is verified and recorded. Declining or not running Stage B is a normal outcome. Its consequence is the verdict "not verified" (see "Verdict"), never an assumption that it would have passed.

**Everything below is read from the SAM CLI 1.174.1 source in `/opt/homebrew/Cellar/aws-sam-cli/1.174.1/libexec/lib/python3.15/site-packages/samcli/`. Reading source shows intent. It is not a run. Anything marked UNCONFIRMED has not been observed against real AWS.**

###### What the Stage B run can create, in order, before the "Deploy this changeset?" prompt

| Order | What happens | Source (file, function) | Real AWS object created | Notes |
|---|---|---|---|---|
| 1 | Prompts: stack name, region, one prompt per template parameter (masked-input prompt for a `NoEcho` parameter), "Confirm changes before deploy", capabilities, rollback, save choice, config file and environment. | `commands/deploy/guided_context.py`, `guided_prompts`, `prompt_parameters` | None | `prompt_parameters` uses `hide_input=True` for `NoEcho` and marks the value `Hidden`. |
| 2 | "Looking for resources needed for deployment". `manage_stack` looks for the stack `aws-sam-cli-managed-default` in the chosen region. If it is absent it is **created and executed, with no confirmation prompt**. If it is present it is reused. | `guided_context.py` (the `manage_stack(profile=..., region=...)` call, near line 187); `lib/bootstrap/bootstrap.py`, `manage_stack` and `_get_stack_template`; `lib/utils/managed_cloudformation_stack.py`, `_create_or_get_stack` and `_create_stack` | **Only if absent:** CloudFormation stack `aws-sam-cli-managed-default` with exactly two resources: `SamCliSourceBucket` (an S3 bucket with all four Block Public Access flags on, default encryption `aws:kms`, **versioning enabled**, tag `ManagedStackSource=AwsSamCli`) and `SamCliSourceBucketBucketPolicy` (a bucket policy). Output `SourceBucket`. | `_create_stack` runs `create_change_set` (type CREATE, name `InitialCreation`, capability `CAPABILITY_IAM`), waits, then **`execute_change_set`** and waits for `stack_create_complete`. The template defines no IAM role even though `CAPABILITY_IAM` is passed (source reading). Whether an existing managed stack is changed by this path is UNCONFIRMED (a `_update_stack` function exists in the same file). This stack is **shared and persistent**: the real deploy reuses it. Guided deploy always uses it. The source comment says the artifact bucket is ALWAYS the managed bucket and there is no guided flow to set another (`guided_context.py`, near line 190). So a distinct artifact bucket is **not possible under `--guided`**. |
| 3 | `samconfig.toml` is written into the throwaway directory, then "Saved arguments to config file" is printed. | `guided_config.py`, `save_config` and `_save_parameter_overrides` (skips values marked `Hidden`) | None | Only reached after step 2. The skip is source reading, UNCONFIRMED at runtime (this is check B1). |
| 4 | The summary is printed, then `create_and_wait_for_changeset`. Because the S3 uploader is set (the managed bucket), the template text is **uploaded to the managed bucket before `CreateChangeSet` is called**, under the prefix equal to the stack name, then the changeset is created from that `TemplateURL`. | `commands/deploy/deploy_context.py`, `run` (builds `S3Uploader` with prefix = stack name; `guided_s3_prefix = stack_name` in `guided_context.py`) and `deploy`; `lib/deploy/deployer.py`, `create_changeset` and `_process_kwargs` | One S3 object (the template, key `<stack-name>/<hash>.template`, exact key form UNCONFIRMED) in the managed bucket. With versioning on, one object version. One CloudFormation changeset and one stack in `REVIEW_IN_PROGRESS`. | The stand-in template has no function, layer or code reference, so nothing else is packaged or uploaded. `create_changeset` uses type CREATE when `has_stack` is false (`deployer.py`, `has_stack` and its comment about `REVIEW_IN_PROGRESS`). |
| 5 | The changeset is described and shown. If `confirm_changeset` is true, `click.confirm("Deploy this changeset?", default=False)` is asked. A "no" or a bare Enter returns without executing. Only "yes" reaches `execute_changeset`. | `deploy_context.py`, `deploy` (the `if no_execute_changeset: return`, then `if confirm_changeset:` block, then `execute_changeset`) | None before the answer | **If `confirm_changeset` is false the prompt is never shown and the changeset executes straight away.** So the answer to "Confirm changes before deploy" must be `y`. See the hard rules. |

**The changeset and the stack.** A changeset of type CREATE leaves the new stack in status `REVIEW_IN_PROGRESS`, and CloudFormation creates **no stack resources until the changeset is executed**. This is AWS documented behaviour and the source corroborates it (the `has_stack` comment in `deployer.py` names `REVIEW_IN_PROGRESS` and the CREATE changeset type). It has **not been observed here**, so it is UNCONFIRMED until Stage B itself (check B0 and B4) shows the stack in that status with no resources. Nothing in the test stack's template is created unless the changeset is executed, and the hard rules below make execution mechanically impossible.

**The one unavoidable real creation.** If `aws-sam-cli-managed-default` does not exist yet, Stage B creates it for real (step 2). That is why Stage B needs its own explicit approval. The real deploy in Step 6 would create the same stack anyway, and Teardown step 3 already covers it. The test cannot avoid it while it exercises the guided prompt. **The managed stack has its own lifecycle.** It outlives the Stage B test stack and the `floppygram` stack: deleting either of those does not remove it, and AWS never removes it by itself. Its bucket is versioned and its stack may be shared with other SAM projects in the same account and region, so check for other users before deleting it at Teardown. A non-guided run with its own bucket would add a different bucket, which is more residue and does not test the guided prompt, so it is not offered.

###### The minimal Stage B test template (needs your approval of this exact resource list)

Only this stand-in is used. It is created in the throwaway directory, never in the repository. **The real `backend/template.yaml` is not used, and no Lambda, API Gateway, DynamoDB table or S3 bucket from the real app is part of the test.**

```yaml
AWSTemplateFormatVersion: "2010-09-09"
Description: Floppygram prompt masking test. The changeset is never executed.
Parameters:
  DummyPlain:
    Type: String
    Default: visible-control
  DummySecret:
    Type: String
    NoEcho: true
Resources:
  NeverCreatedHandle:
    Type: AWS::CloudFormation::WaitConditionHandle
```

- **Why one resource.** CloudFormation rejects a template whose `Resources` section is empty or missing ("At least one Resources member must be defined" is the documented error; not re-run here, UNCONFIRMED). One resource is therefore required.
- **Why `AWS::CloudFormation::WaitConditionHandle`.** It has no properties, no IAM, no cost and no storage. It is a CloudFormation-native type, so no other service is involved. Even if it were created it would leave nothing billable. It is never created because the changeset is never executed. An `AWS::SSM::Parameter`, an S3 bucket or any IAM resource is **not acceptable** (they would leave residue or cost if the changeset were executed by mistake). That the changeset validates with this single resource is UNCONFIRMED until the run, and if CloudFormation rejects it the test stops and nothing is substituted without your approval.
- **No `Transform` line.** The SAM transform is not applied, so no function, role or API is expanded.
- **A parameter-only template with an empty `Resources` section is rejected** (see above). The resolution is the one-resource template, not an empty one.

###### Fixed names, region and location

| Item | Value | Why |
|---|---|---|
| Test stack name | `fgtest-maskprobe-<YYYYMMDD>` | Cannot collide with `floppygram`. It does not start with `floppygram`, so the Teardown listing for `floppygram` never matches it and a separate check for `fgtest-` finds it. |
| Region | `us-east-2` only, written down before the run | One-region rule. If the guided prompt shows or accepts any other region, that is a hard stop. |
| Artifact location | The managed bucket, under the prefix `fgtest-maskprobe-<YYYYMMDD>/` (the prefix is the stack name, set by the guided flow) | A distinct bucket is not possible under `--guided` (see step 2). A distinct **prefix** is automatic, which makes the cleanup listing exact. |
| Directory | A new `mktemp -d` directory outside the repository, with `pwd` checked before the run and `git rev-parse` failing there | The test cannot read or change `backend/samconfig.toml`. |
| Credentials | Your normal sign-in (`AWS_PROFILE` set), with `--region us-east-2` | The test needs real credentials to create the changeset. The assistant never sees them. |
| Tracing and logs | No `--debug` | Debug output prints more than the normal flow, UNCONFIRMED whether it would show a `NoEcho` value, so it is not used. |

###### Hard rules during the run

1. Answer **`y`** to "Confirm changes before deploy" (so `confirm_changeset` is true). Never pass `--no-confirm-changeset`.
2. Answer **`N`** (or press Enter, the default is "no") at "Deploy this changeset?". **Never execute the changeset.**
3. **Mechanical second guard (recommended):** add `--no-execute-changeset` to the command. In the source that flag returns before the confirmation block (`deploy_context.py`, `deploy`), so the changeset cannot be executed by a mistyped `y`. The side effect is that the "Deploy this changeset?" prompt is not shown at all, which does not affect the masking checks (the secret prompt comes earlier). Whether `--no-execute-changeset` is accepted together with `--guided` is UNCONFIRMED. If SAM rejects the combination, run without it and rely on rules 1 and 2. Any approved variant is written down before the run.
4. **Time box (an operational limit you and the assistant observe, not an AWS feature):** plan to finish the run, the inventory checks and the cleanup in one sitting, and stop the test and start cleanup no later than 60 minutes after the first AWS-touching command. If cleanup is not complete by then, cleanup is the only task until it is. **AWS does not delete the test stack, the changeset, the uploaded template object or the managed stack after 60 minutes or at any other time.** Anything left behind stays, and may keep costing money, until the cleanup plan removes it (the managed stack until the final Teardown).
5. **One region:** `us-east-2` only.
6. **Hard stop during the run.** If anything unexpected appears, stop, do not answer further prompts, do not continue, report **resource names only** (never values), and go to the cleanup plan. "Unexpected" means anything not in the expected list below.

**Expected list (the only things that may exist after the run):**

1. The stack `aws-sam-cli-managed-default` with exactly two resources (`SamCliSourceBucket`, `SamCliSourceBucketBucketPolicy`), whether it was pre-existing or created by this run.
2. The stack `fgtest-maskprobe-<YYYYMMDD>` in `REVIEW_IN_PROGRESS` with one changeset and **no resources**.
3. One template object (one version) in the managed bucket under `fgtest-maskprobe-<YYYYMMDD>/`.

Anything else (another stack, a second region's stack, another bucket, a resource inside the test stack, a stack in `CREATE_COMPLETE`) is a hard stop.

###### Cost and resource bounds

| Possible resource | Expected cost | Basis and what is unconfirmed |
|---|---|---|
| `aws-sam-cli-managed-default` stack (CloudFormation) | None for the stack | CloudFormation stack operations on native AWS resource types are not charged (AWS documentation, not re-fetched, UNCONFIRMED here). |
| Managed S3 bucket, empty or holding one template of about one kilobyte, versioned | Effectively zero (a kilobyte at the S3 storage price is far below one cent per month, and the free tier may cover it) | S3 pricing arithmetic. Whether your account's free tier applies is not assumed (see "Cost guardrails"). |
| Bucket default encryption `aws:kms` | Effectively zero | The source does not name a key, so the AWS managed key for S3 is presumed (no monthly key fee). UNCONFIRMED. |
| A stack in `REVIEW_IN_PROGRESS` with a changeset | None | No resources exist until execution (UNCONFIRMED until B4). |
| `WaitConditionHandle` | None, and not created | Not created because the changeset is not executed. |
| API calls (CloudFormation, S3) | Effectively zero | A few dozen requests. |
| Anything from the real app (Lambda, API Gateway, DynamoDB table, app bucket) | Not created | The real template is not used. |

Total expected cost: effectively zero, well under one cent, **UNCONFIRMED** until you read your own bill. This estimate holds only while the test is cleaned up on time. Nothing in AWS expires these resources automatically (the 60-minute time box is a limit you observe, not a timer in AWS), so anything left behind stays and may keep costing money until it is deleted. The billing alarm is the backstop, which is why it is a precondition.

###### Preconditions: Stage B does not run unless all of these are verified and recorded first

Each is recorded in `docs/phase6-smoke-results.md` (names and yes or no only, never values) before the first Stage B command. The assistant checks each against the record and does not give you the Stage B commands until all are present.

| # | Precondition | How it is verified |
|---|---|---|
| G1 | You have **reviewed and approved the test template's resource list** (the single `WaitConditionHandle` above, or a variant you approve in writing). | Your written approval, quoted by name in the record. |
| G2 | The **stack name and region are fixed and written down** (`fgtest-maskprobe-<YYYYMMDD>`, `us-east-2`). | The record holds both before the run. |
| G3 | A **cost alert exists with its email subscription confirmed**: an AWS Budgets email alert (the budget chosen in Open Question 15; Hosting update 2026-12-01: this is now the primary route), or the `floppygram-estimated-charges-5usd` CloudWatch alarm if the user also creates it. G3 is satisfied once one alert exists with a confirmed email subscription. **Stage B is blocked until one of them exists**, **or you have explicitly accepted the risk** (Open Question 13). Acceptance is never assumed and is not written in this document. | Alarm state read in the console and recorded, or your explicit acceptance recorded. If neither, Stage B does not run. |
| G4 | The **cleanup commands below have been reviewed by you before the run**. | Your written approval of the cleanup plan, recorded before the run. |
| G5 | You gave **explicit approval to run the AWS-touching test**, knowing it may create the persistent managed stack and bucket. | A separate approval, distinct from approving Stage A, the technique or the template. |
| G6 | The AWS CLI is installed and approved (Open Question 8), `aws sts get-caller-identity` succeeds, and Stage A (A1 to A7) has already passed. | Recorded. If Stage A failed, the primary technique is already rejected and Stage B is pointless. |

**If any of G1 to G6 is not verified, Stage B is not run, the verdict is "Primary technique NOT verified", and Step 6 stays blocked under the Open Question 14 decision rule. The design never proceeds to Stage B on an assumption.**

###### Stage B checks

| # | Check | How | Pass criterion |
|---|---|---|---|
| B0 | Inventory before | Read-only, names only: `aws cloudformation list-stacks --region us-east-2 --query 'StackSummaries[?StackStatus!=\`DELETE_COMPLETE\`].[StackName,StackStatus]' --output text` and `aws s3api list-buckets --query 'Buckets[].Name' --output text` | Saved as the "before" list. Records whether `aws-sam-cli-managed-default` already exists. |
| B1 | Dummy not saved | `grep -c 'DUMMY-NOT-A-SECRET' samconfig.toml` and `grep -c DummySecret samconfig.toml` in the throwaway directory | `0` and `0` |
| B2 | Summary masks it | Look at the "Parameter overrides" lines SAM printed, and search the scrollback for the constant text | `*****` for the secret parameter, and the search finds nothing |
| B3 | Prompt shows nothing in the real flow too | Repeat A2 or A3 once during this run | Nothing appears |
| B4 | Inventory after, against the expected list | Repeat the B0 commands, plus `aws cloudformation describe-stack-resources --stack-name fgtest-maskprobe-<YYYYMMDD> --region us-east-2` and `aws s3api list-object-versions --bucket <managed bucket> --prefix fgtest-maskprobe-<YYYYMMDD>/ --query 'length([Versions][0])'` | Only the expected list. The test stack is `REVIEW_IN_PROGRESS` and has no resources. One object version. Otherwise hard stop. |
| B5 | Cleanup | The cleanup plan below | Every row in the cleanup verification table passes |

###### Cleanup plan (the commands you review at G4; you run them, the assistant does not)

Let `STACK=fgtest-maskprobe-<YYYYMMDD>` and region `us-east-2`. All commands are listed here so you review them before the run. None prints a secret.

| # | Step | Command shape | How to verify it is gone (no secret printed) |
|---|---|---|---|
| C1 | Delete the test stack and its changeset (deleting a `REVIEW_IN_PROGRESS` stack is expected to work, **UNCONFIRMED**) | `aws cloudformation delete-stack --stack-name "$STACK" --region us-east-2` | `aws cloudformation list-stacks --region us-east-2 --query "StackSummaries[?starts_with(StackName,'fgtest-maskprobe')].[StackName,StackStatus]" --output text` shows only `DELETE_COMPLETE`. `describe-stacks --stack-name "$STACK"` reports that the stack does not exist. |
| C2 | Delete the uploaded template object. **The managed bucket is versioned**, so a plain delete leaves a version and a delete marker. Remove every version and marker under the test prefix. | `aws s3api list-object-versions --bucket <managed bucket> --prefix "$STACK/"` (read the keys and version ids), then `aws s3api delete-object --bucket <managed bucket> --key <key> --version-id <id>` for each version and marker | `list-object-versions` with the same prefix returns no `Versions` and no `DeleteMarkers`. The managed bucket name is read from the `SourceBucket` output of `aws-sam-cli-managed-default` (a name, not a secret). |
| C3 | The managed stack `aws-sam-cli-managed-default` | **Not deleted by this cleanup.** It is shared with the real deploy. If B0 showed it did not exist before the test, it is recorded as an **intended leftover created by Stage B**. It has a separate lifecycle: deleting the test stack or `floppygram` does not remove it. It is removed at the final Teardown (Requirement 11, README Teardown step 3), after checking that no other SAM project in the same account and region uses it: empty **all object versions and delete markers** of its bucket, then delete the stack. If the project falls back to the local demo and the real deploy never happens, it is still removed then. If B0 showed it already existed, it is not Stage B residue and is still left alone here. | Recorded in the residue register as "intended leftover, to remove at Teardown" with its name, region and date. At Teardown, `list-stacks` shows it `DELETE_COMPLETE` and its bucket no longer exists. |
| C4 | Local residue | Delete the throwaway directory (check the path is the one `mktemp -d` printed), `pbcopy < /dev/null`, clear the terminal scrollback, unset any environment variable you set | The directory is gone, a scrollback search for `DUMMY-NOT-A-SECRET` finds nothing, `fc -W` then the A6 history check returns `0`. |
| C5 | Record | Names, statuses and dates only, in the "AWS test residue" section of `docs/phase6-smoke-results.md` and a line in `docs/build-journal.md` | The record exists and holds no values. It is read again at Teardown and by the final README check (Property 13). |

###### If cleanup fails

| Failure | What to do | Who and how it is recorded |
|---|---|---|
| The test stack is stuck (`DELETE_FAILED`, or `REVIEW_IN_PROGRESS` that does not delete) | Read the failing event (`describe-stack-events` filtered to failed statuses) and retry the delete **once**. Do not loop. It holds no resources, so no charge accrues while it waits. | Give the assistant the stack name and status only. Record "residue, delete failed" in the residue register. If a second attempt fails, delete it from the CloudFormation console and, if that also fails, open an AWS Support case (what the Basic support plan covers for a technical fault is UNCONFIRMED). |
| The bucket still shows objects or versions | List versions again (including the truncation marker if any) and delete each version and marker. Check that no other prefix is yours. | Record the keys by name only. |
| Permission denied on delete | Do not widen permissions without your approval (Open Question 5). Use the console with a sufficient identity. | Report the denied action name only. |
| The session ended before cleanup | Cleanup is the first task of the next session, before any other AWS work. The billing alarm is the backstop in between. | The residue register already lists the stack name and prefix from B4. |
| An unexpected resource appeared | Hard stop. Do not continue the test. Delete only what the expected list names. For anything else, report names and ask. | Names and status only. |

**Carried into Teardown.** Every residue entry is copied into the README Teardown section as a check ("no `fgtest-maskprobe` stack, no objects or versions under that prefix, and `aws-sam-cli-managed-default` removed, with its versioned bucket emptied first, unless you deliberately keep it because other SAM projects use it"), and Step 6's re-check of Teardown against the real resources (Requirement 11.7) reads the residue register.

##### Verdict

| Result | Verdict | What happens next |
|---|---|---|
| A1 to A7 pass, **all of G1 to G6 verified and recorded**, B0 to B4 pass | **Primary technique verified to meet 7.3 on the prompt, `samconfig.toml` and summary** (this still says nothing about the CloudFormation and Lambda storage, which Requirement 7.3 does not ask to remove) | Needs your approval of the technique (Open Question 1). The checks under "How to verify" still run after the real deploy. |
| A2 or A3 fails (anything is echoed) | **Primary technique rejected** | Stage B is not run. No technique is verified. Step 6 stays blocked under the Open Question 14 decision rule. |
| A1 to A7 pass but any of G1 to G6 is not verified, or you decline Stage B, so Stage B is not run | **Primary technique NOT verified. Stage B not run.** A partial pass is not a pass. | No deploy with the real secret through the guided prompt. Step 6 stays blocked under the Open Question 14 decision rule. |
| Any check is inconclusive, B1 or B2 fails, or a hard stop occurs (an unexpected resource) | **Primary technique NOT verified** (and a hard stop is recorded as an incident with its cleanup) | Same as above. |

The verdict and the date are recorded as the words only. The test is re-run if the SAM CLI is upgraded or you change terminal application before Step 6.

#### Options compared

Options A to F were weighed in the earlier draft. They are restated with their status. "Meets 7.3" means it keeps the secret out of the places Requirement 7.3 lists, and only for the parts that are verified. The clause-by-clause view is in the conformance table below.

| Option | Secret reaches the Lambda | Leaks into | Verdict |
|---|---|---|---|
| **A. Masked guided prompt** (primary, conditional on the masking test) | Typed or pasted at the `NoEcho` prompt, passed to CloudFormation by SAM | If the prompt masks and the save step skips it: none of the accidental-leak places. Both parts are **UNVERIFIED** until the test. Residuals: the clipboard if pasted, and the stack parameter and Lambda environment. | **NOT verified.** It would meet 7.3 only if every required exposure check passes (Stage A and Stage B both run and passed). Otherwise it could show the real secret in terminal output or save it, which 7.3 forbids. |
| B. `--parameter-overrides "ShareTokenSecret=..."` | On the command line | The process list while `sam` runs, shell history unless suppressed, and shell expansion of `$VAR` still leaves the expanded text in the arguments | Fails 7.3. |
| C. Protected local file read with `--config-file` (this is candidate F2 below, **UNVERIFIED**) | From a file SAM reads | Plain text on disk for a short time | **Not shown to meet 7.3.** Four named uncertainties must be verified first. See "Candidate fallbacks". |
| D. Environment variable | No SAM deploy option reads a parameter from the environment in 1.174.1 (source search, unconfirmed in documentation) | n/a | Not available. Using one inside `--parameter-overrides` is Option B. |
| E. Pipe into the guided prompt | Standard input | The command line enters shell history and the process list. Also, a masked prompt may read from the terminal and not from standard input, **unverified** | Fails 7.3. |
| F. SSM Parameter Store or Secrets Manager | Looked up at deploy or run time | Keeps the value out of the stack parameter, but needs a new AWS service, code or template changes and (Secrets Manager) a monthly fee | Not chosen, and conflicts with Decision 3 as proposed. Open to revisit if you want it. |

#### Requirement 7.3 conformance, and the candidate fallbacks (no option is yet verified to meet 7.3)

**The clauses, quoted from `requirements.md` Requirements 7.1 to 7.4.** 7.3 says the deployment procedure shall prevent the ShareTokenSecret value from being (i) saved to `backend/samconfig.toml`, and from appearing in (ii) shell history, (iii) command-line arguments visible in process lists or logs, (iv) terminal output, (v) tracked files, (vi) `README.md`, (vii) `docs/build-journal.md`, (viii) commits, (ix) screenshots. 7.1 says the user generates it with `openssl rand -hex 32` and **enters it as a deploy parameter in the user's own terminal**. 7.2 says the assistant does not ask for, read, print or echo it. 7.4 is a secondary check after `sam deploy`.

Columns are: **(i)** `samconfig.toml`, **(ii)** shell history, **(iii)** process-list and log command-line arguments, **(iv)** terminal output, **(v to viii)** tracked files, README, journal and commits, **(ix)** screenshots, **7.1/7.2** entry as a deploy parameter in your terminal and never seen by the assistant.

| Option | (i) | (ii) | (iii) | (iv) | (v to viii) | (ix) | 7.1 and 7.2 |
|---|---|---|---|---|---|---|---|
| **Primary: masked guided prompt** | Unverified (source skips `Hidden` values, B1) | Unverified, expected to meet (value is typed after launch, A6) | Unverified, expected to meet (A5) | Unverified (A2, A3, B2) | Unverified, expected to meet (checks 1 to 3) | Unverified (follows from (iv)) | Entry is in your terminal as 7.1 asks. Compliance with 7.3 UNVERIFIED |
| **F1. Visible entry at the prompt** | Unverified | Unverified | Unverified | **Does not meet** (the value is shown) | Unverified | **Does not meet** (visible on screen) | Entry is in your terminal as 7.1 asks. Fails 7.3 (iv) and (ix) |
| **F2. Config file with `--config-file`** (candidate, UNVERIFIED) | Unverified (a different file is read, the value is in that file) | Unverified (depends on how the file is made) | Unverified (depends on how the file is made) | Unverified (the summary is expected to mask a `NoEcho` value) | Unverified. The file is outside the repository, but 7.3 does not say whether a plain-text file outside the repository is acceptable | Unverified | **UNVERIFIED, and may conflict with 7.1.** The value is supplied through a file, not "entered as a deploy parameter in the terminal". Accepting that would be a requirements change you must approve (Open Question 14, option C) |
| **F3a. Empty secret, then set it in the CloudFormation console** | Expected by construction (SAM never sees it), UNVERIFIED | Expected by construction, UNVERIFIED | Expected by construction, UNVERIFIED | Not applicable to the terminal. Whether the console field masks typing is unverified | Meets | Unverified | **Does not meet 7.1** as written (entered in a browser). Only a requirements change you approve could allow it (Open Question 14, option C) |
| **F3b. Empty secret, then `aws cloudformation update-stack` with a parameters file** | Meets (not saved by SAM) | Unverified, same as F2 | Unverified, same as F2 | Unverified | Unverified | Unverified | **UNVERIFIED, may conflict with 7.1**, same as F2. Also needs the AWS CLI and a first deploy with an empty secret |
| **F4. SSM or Secrets Manager** | Not applicable (not a template parameter) | Not evaluated | Not evaluated | Not evaluated | Not evaluated | Not evaluated | **Would change what 7.1 means** (Open Question 14, option B) and needs a Backend and template change and a new AWS service (Requirement 1.1 and 1.2) |
| Option B (`--parameter-overrides`) | Meets | **Does not meet** | **Does not meet** | Unverified | Unverified | Unverified | Entry is in your terminal as 7.1 asks. Fails 7.3 (iii) |

**Result.** At this moment **no option is verified to meet 7.3**, and "Meets" in this table never means verified. The primary technique can become verified only when Stage A and Stage B both pass, and Stage B cannot run until its preconditions are met. If the primary technique is rejected or not verified, no verified option is left, and the Open Question 14 decision rule applies: deployment stays blocked. Requirement 7.3 stays as written. No waiver or requirements change is assumed, written or recommended by this design.

#### Candidate fallbacks (all UNVERIFIED, none recommended until verified)

| Candidate | How the value gets in | Exposure | Verified so far | Needs approval for |
|---|---|---|---|---|
| **F1. Visible entry at the prompt, screen cleared afterwards** | Type or paste at the prompt that echoes | The terminal shows it. Scrollback, screen sharing, screen recording, shoulder surfing, terminal logging and clipboard managers can all capture it | The exposure follows from the test result itself | Not approvable under Requirement 7.3 ("terminal output") as written. **Rejected, and not a normal path.** Only a change to `requirements.md` that you explicitly approve after reviewing the exposure could allow it (Open Question 14, option C). No such change is approved. Listed so it is rejected on the record |
| **F2. Config file through `--config-file`: candidate fallback, UNVERIFIED** | A file **outside the repository**, owner-only permissions, holding the same keys SAM writes in `samconfig.toml` including `parameter_overrides`, read by `sam deploy --config-file <that file>` (non-guided), deleted right after | Plain text on disk for the minutes it exists, readable by anything running as you and by backup or indexing tools. How the file is created decides shell history and process-list exposure | See the four-part verification table below. **Nothing in it has been run** | A new file and folder outside the repository (no dependency). A hand-written deploy settings file for a first non-guided deploy, which also needs `stack_name`, `region`, `capabilities`, `resolve_s3` and `confirm_changeset`. **Must pass its own dummy test first.** Needs your approval as a candidate to test, and may still be insufficient for 7.3 (see Open Question 14) |
| **F3. Create the stack with the empty default, then set the secret afterwards** | First deploy with no secret (template default `""`; the Lambda fails closed with 500 on sharing routes). Then update the one parameter outside SAM: **F3a** the CloudFormation console, or **F3b** `aws cloudformation update-stack --stack-name floppygram --use-previous-template --parameters file://<protected file>` with `UsePreviousValue=true` for every other parameter | F3a: a browser input field, your screen and clipboard. Whether the console masks a `NoEcho` field as you type is **unverified**. F3b: a protected file on disk, as in F2 | The AWS CLI `file://` form for parameters is documented AWS CLI behaviour. **Unverified:** that `update-stack` on a SAM-transformed stack accepts these arguments (it probably also needs `--capabilities CAPABILITY_IAM CAPABILITY_AUTO_EXPAND`); that a later `sam deploy` keeps the new value; the console behaviour. It also leaves a stack with an empty secret between the two steps | The AWS CLI install (Open Question 8). F3b needs a protected file. F3a conflicts with 7.1 as written |
| F4. Secrets Manager or SSM | See Option F | See Option F | See Option F | A new AWS service, a Backend change and a template change. Not proposed |

##### F2 verification: what must be shown before F2 can be called a fallback

F2 stays **a candidate fallback, UNVERIFIED** until all four parts (a) to (d) below **and** the exposure checks for creating, storing and reading the config file (F2-1 to F2-6, including backup and indexing exposure) are verified against Requirement 7.3 and recorded as pass or fail. The offline tests alone leave F2 NOT verified, because F2-7 (AWS) is also required. Each part says what the source and `sam deploy --help` already tell us, and what is not known.

| Part | Question | What the source and help say (1.174.1) | Status |
|---|---|---|---|
| (a) `--config-file` behaviour | Does it replace or merge with `backend/samconfig.toml`? Does a missing or other file work with `--guided` or a non-guided deploy? | `sam deploy --help` says "Configuration file containing default parameter values. [default: samconfig.toml]". In `cli/cli_config_file.py`, `configuration_callback`, the given path is the **one** file read (an absolute path is used as is, a relative one starts from the config directory). Nothing merges `samconfig.toml` into it, so it **replaces** it (source reading). A non-default name that does not exist as a file **or a named pipe** raises "Config file ... does not exist or could not be read!" (`is_file()` or `is_fifo()` check). With `--guided`, `guided_config.py` `get_config_ctx` saves into the file given. Settings are read as defaults, so a command-line option overrides them. | **UNVERIFIED** at runtime. Replace-not-merge is source reading only. |
| (b) Delivery to the `NoEcho` parameter | Are `parameter_overrides` in that file delivered to the `NoEcho` template parameter? | The file's `parameter_overrides` become the option default like any other source (`cli_config_file.py`, `handle_parse_options`), then `DeployContext.merge_parameters` builds the CloudFormation parameters. The summary masks values for parameters that the template marks `NoEcho` (`hide_noecho_parameter_overrides`, `deploy_context.py` `run`). Whether the file's quoting and the `=` form parse as intended is not confirmed. | **UNVERIFIED.** Offline dummy test F2-3 (below) shows delivery by the masked summary line. |
| (c) Exposure when creating and reading the file | What do shell history, the process list, editors, backups and indexing see? | Not a SAM question. Candidate method: `umask 077`, then the zsh built-in `printf` writing to the file with the value generated inside the same line by `$(openssl rand -hex 32)`. A zsh built-in starts no process, so nothing carries the value in a process argument (`openssl rand -hex 32` carries only its own fixed words). zsh history stores the typed text, not the expansion. A here-document body typed into the terminal **is** stored in history and the body would be the secret. `read -s` hides typing but needs the value to be pasted. Editors can leave swap or backup files. Spotlight indexing, Time Machine and APFS local snapshots can capture a file for as long as it exists (whether a folder name ending `.noindex` avoids Spotlight is UNCONFIRMED). File mode `600` protects from other users, not from other processes you run. Whether `sam` reads the file once or several times matters if a named pipe were tried (a pipe delivers data once). The pipe idea is untested and is not proposed. | **UNVERIFIED.** The dummy test F2-1, F2-2 and F2-6 check what they can. Backup and indexing exposure cannot be fully checked and is a stated residual. |
| (d) Written to `samconfig.toml` or output | Is the value ever written to `backend/samconfig.toml` or output? | In `cli/cli_config_file.py`, `save_command_line_args_to_config`, command-line values are saved only when `--save-params` is passed, so a plain `sam deploy --config-file ...` does not save. `backend/samconfig.toml` is not read or written by that command (see (a)). The summary hides `NoEcho` values (see (b)). `--debug` output is not assessed and is not used. | **UNVERIFIED** at runtime. |

**Dummy test for F2 (required before F2 is used, with a disposable dummy and no real secret).** The same rules as the masking test: a throwaway directory outside the repository, your terminal, pass or fail only reported, cleanup afterwards. It has an **offline part** and an **AWS part**.

| # | Check | Part | Pass criterion |
|---|---|---|---|
| F2-1 | Build the dummy config file with `umask 077` and the built-in `printf`, with the dummy generated inside the command. `ls -l` shows owner-only. The typed command line, read back from `fc -l`, holds no digits of the dummy | Offline | Permissions as stated and no dummy digits in the history line |
| F2-2 | While SAM runs (stopped before it can reach AWS, see below), run `ps -axww -o args \| grep -c '[D]UMMY-NOT-A-SECRET'` in a second terminal | Offline | `0` |
| F2-3 | SAM used the file's values: the stack name and `AllowedOrigin` line in the summary come from the file, the real `backend/samconfig.toml` was not used (`git status` clean for it), and the summary shows `*****` for the `NoEcho` dummy | Offline | All true. Answers (a) replace-not-merge and (b) delivery |
| F2-4 | The scrollback search finds no dummy text, and the throwaway `samconfig.toml` and the file are not rewritten with the value | Offline | Both true. Answers (d) |
| F2-5 | Cleanup: the file and directory are deleted, the clipboard and scrollback cleared | Offline | All true |
| F2-6 | Backup and indexing: note where the file was (a path the indexer and backup skip, or not), and whether a snapshot could hold it. No pass or fail, a recorded residual | Offline | Recorded in words |
| F2-7 | The end-to-end AWS run of F2 (the same minimal stand-in template, the same fixed stack name pattern and hard rules as Stage B, and the same preconditions G1 to G6 and cleanup plan) | AWS | Only if you approve it as its own AWS-touching test. Otherwise F2 stays UNVERIFIED |

**How the offline part avoids AWS.** The offline part uses fake credentials, `AWS_EC2_METADATA_DISABLED=true`, an explicit dummy `--s3-bucket` and no `--resolve-s3`, so SAM does not call `manage_stack` (`commands/deploy/command.py` calls it only when `resolve_s3` is set). It prints the summary (`DeployContext.run`) before its first AWS call and then fails on the invalid credentials, creating nothing. Whether boto3 in this SAM honours an unreachable endpoint variable (`AWS_ENDPOINT_URL`) as an extra guard is UNCONFIRMED, so it is not relied on. A request with fake keys reaches AWS and is rejected, which creates nothing. You are told this before running it.

**Approval needed before any fallback is used.** Any fallback that needs a new file, a new tool, a dependency, a template change or a Backend change needs your approval first. F2 and F3b need new files outside the repository, and F2 also needs a deploy settings file. F3b needs the AWS CLI. F3a and F4 conflict with 7.1 as written. F1 fails 7.3 as written. None of them can be used without a requirements change you explicitly approve (Open Question 14). No fallback needs a template or Backend change as proposed, except F4.

#### The procedure for the primary technique (only after the verdict is "Primary technique verified", meaning Stage A and Stage B both passed, and you have approved it)

You run these in your own terminal. The assistant never sees the value. You never paste it into the chat.

1. **Make the secret and put it on the clipboard without showing it.**
   `openssl rand -hex 32 | pbcopy`
   This writes 64 hexadecimal characters (32 bytes) to the clipboard. Nothing is printed. The command line contains no secret, so history is harmless.
2. **Run the guided deploy** from `backend/`: `sam deploy --guided`. When it asks for `Parameter ShareTokenSecret`, paste. If **any** character appears on screen, stop with Ctrl-C at once, clear the scrollback and clipboard, treat the secret as exposed, and treat the primary as not verified (Open Question 14 applies). This should not happen if the test passed, but the stop rule stays.
3. **Type any short throwaway word** (for example `unused`) at the `S3SecretAccessKey` prompt. It is used only for local MinIO and ignored when `S3_ENDPOINT` is empty (Open Question 12). This prompt is the same kind (a `NoEcho` parameter) and is subject to the same masking uncertainty, which is harmless for a throwaway word.
4. **Empty the clipboard** right after the deploy starts: `pbcopy < /dev/null`, and clear the terminal scrollback.
5. **Do not keep the secret anywhere.** A saved copy is not needed. If you lose it, you do not need it back: rotating makes existing links show "Make a new link" (Phase 5). If you want a backup, use your password manager, never a file in the repository.
6. **Later deploys** use plain `sam deploy` (no `--guided`, nothing to paste). SAM is expected to send `UsePreviousValue` for the secret, so it is kept (unverified for this stack until the second deploy, see the evidence table).

A candidate fallback (F2 or F3) would replace steps 1 to 4 with its own steps, but only if it has passed all its own exposure checks and you have approved it. Neither is verified to meet 7.3 today, so neither can be used today. Steps 5 and 6 are unchanged.

Things that would break this, and what to do:

- Running a plain `sam deploy` as the **first** deploy leaves the secret empty. The Share dialog then fails with "Something went wrong". Fix: supply the secret by the approved technique (guided deploy again, or F2, or F3).
- Recreating the stack (after Teardown) needs the same procedure again.
- A clipboard manager or "Universal Clipboard" may keep a copy or send it to a phone. If you use one, clear its history or paste with it paused.
- Do not run `aws lambda get-function-configuration` without `--query`. It prints the secret in clear text. The CloudFormation `****` is masking only, so do not read it as protection from a privileged reader.

#### How to verify without ever printing the value

Run these after the first deploy. Each prints a count, a name or a masked value. None prints the secret. Read them for what they are: checks 1 to 3 and 7 are **pattern checks** that catch likely mistakes (they cannot find a secret in a different format or in a place they do not scan). Check 4 confirms **masking** only. Check 5 confirms the Lambda received a value of the right length, and shows that anyone allowed to run it can read the configuration. None of them proves the secret is absent from CloudFormation or the Lambda, because it is stored in both. **Check 0 is a precondition, not an after-the-fact check, and checks 1 and 2 are the only evidence about `samconfig.toml` for the real flow; under the primary technique they are the last line of defence, not proof.**

| # | Check | Command (from the repository root) | Expected |
|---|---|---|---|
| 0 | **Precondition** (human): the Prompt masking test verdict is recorded, with Stage B's preconditions G1 to G6 if Stage B ran, before the real secret is used | Read `docs/phase6-smoke-results.md` | Verdict "Primary technique verified" (Stage A and Stage B both passed), **or** a candidate that passed every one of its own exposure checks and that you approved, **or** your own explicit, recorded requirements change under Open Question 14 option C (none is approved today). Otherwise stop |
| 1 | Pattern check (script): the parameter name is not saved in `samconfig.toml`. Also tests the unverified "NoEcho is not saved" claim on the real file. If it is not `0`, the secret may be on disk: remove the line, do not commit, and rotate | `grep -c ShareTokenSecret backend/samconfig.toml` | `0` |
| 2 | Pattern check (script): no tracked file holds a 64-character hex string. Covers tracked files and that shape only | `git grep -l -E '[0-9A-Fa-f]{64}' -- . ':!*package-lock.json'` | No file names (any hit is a file to inspect by name, not by printing) |
| 3 | Pattern check (script): the staged change holds no such string | `git diff --staged -U0 \| grep -c -E '[0-9A-Fa-f]{64}'` | `0` |
| 4 | **Masking check** (script): CloudFormation shows the parameter masked in describe output. This does not show the value is absent from CloudFormation, which stores it | `aws cloudformation describe-stacks --stack-name floppygram --query 'Stacks[0].Parameters[?ParameterKey==\`ShareTokenSecret\`].ParameterValue' --output text` | `****` |
| 5 | The Lambda received a 64-character value (script; prints a length only) | `aws lambda get-function-configuration --function-name <FunctionName> --query 'length(Environment.Variables.SHARE_TOKEN_SECRET)'` | `64` |
| 6 | The function works (human) | In the app, open Share on a saved disk and turn sharing on | A link appears (not a 500, not "needs a new link") |
| 7 | Pattern check (script): CloudWatch logs hold none of the searched shapes | `check-logs-aws.sh` (see "Log hygiene check") | `0` matches |
| 8 | Access review (human): list who and what in the account can read stack parameters and Lambda configuration for `floppygram` | IAM console, or `aws iam` listing commands you run yourself | Only the deploy identity, or the broader result recorded honestly |
| 9 | Screen check (human): after the real deploy, confirm nothing from the paste is visible in the scrollback (you cannot search for the real value, so look at the prompt area and the SAM summary) and that the summary line shows `*****` | Look | Nothing visible, `*****` shown |

`<FunctionName>` comes from `aws cloudformation describe-stack-resource --stack-name floppygram --logical-resource-id FloppygramFunction --query StackResourceDetail.PhysicalResourceId --output text`.

#### If the secret is ever exposed (Requirement 7.7)

1. Make a new secret and deploy it by the technique your masking test verdict allows (the guided prompt) or another technique that has been verified and approved (Open Question 14). The Lambda now derives links from the new secret.
2. **Understand what rotation does and does not do.** A recipient who already holds an old link still opens the disk, because the stored hash still matches the token they hold. The creator sees "Make a new link" because the Backend can no longer rebuild the old one. Whoever holds the **old secret** and knows a disk's id can still derive that disk's old link. Because CloudFormation and the Lambda both store the value, "exposed" includes the case where a principal with read access to either was not meant to have it.
3. To cut that off, each affected creator chooses "Make a new link" for each disk. That stores a hash derived from the new secret and refuses the old link. For the demo disks, you do this yourself.
4. A way to invalidate every old link at once would need a Backend change (for example a global counter mixed into the derivation). That is out of scope for Phase 6. If you want it, say so and Requirement 1.2 applies.
5. Record the incident in `docs/build-journal.md` without the value.

### Who runs what (Decision 2A, amended 2026-12-01)

The user connected the `aws-mcp` MCP server (profile `kiro-agent`) and gave the assistant full AWS access in this personal sandbox account, which closes in six months. This replaces the earlier rule that the user runs every AWS command. It does **not** change the gates around the ShareTokenSecret.

| Kind of action | Who | Rule |
|---|---|---|
| Read-only AWS calls (list, get, describe) through the MCP or the CLI | Assistant, freely | Use calls and filters that return only names, counts and booleans |
| Mutating AWS calls and `aws amplifygen3` commands (`create`, a `preview` deploy, `var set` for a non-secret value, creating a budget) | Assistant, after saying first what the step creates, changes or deletes | Say it in plain words before running it |
| `deploy -e production`, any delete (app, environment, stack, bucket objects, budget), IAM role creation (the Amplify environment role), anything that costs money, a production rollback | Assistant, **only after the user's yes** | A request is not a yes. The user's own "yes" or "don't ask" is |
| `sam build`, `sam deploy` (including `--guided`) | **User, in their own terminal** | The SAM CLI is not available through the MCP. Requirement 9.1 stands |
| Supplying the ShareTokenSecret, Stage A (offline terminal behaviour), Requirement 7.3 gates | **User**, unchanged | The assistant never sees the value or the terminal output of those runs |
| Stage B (AWS-touching masking test) | **User** runs `sam deploy --guided`. The assistant may do the read-only inventory (B0, B4) | Approvals and G1 to G6 unchanged. Cleanup deletes wait for the user's yes |

Never read, print or log: the ShareTokenSecret, the stack parameter value for it, Lambda environment values, account numbers, credentials, or signed URLs. In practice: never call `get-function-configuration` or `describe-stacks` without a `--query` that returns only a name, a count or a boolean (for example "is the length 64", not the value), and never print an `aws sts get-caller-identity` account field. A signed URL obtained with `aws___get_presigned_url` is used in a call and never printed or recorded. Which of these the MCP can run directly and which need the local CLI (for example `aws amplifygen3` runs locally in `frontend/`, per the skill) is UNVERIFIED until the first call.

### Deploy flow (Requirements 9.1, 9.2, 9.8)

All of this runs in your terminal. Sign in with the environment variable `AWS_PROFILE` and not `--profile`, so the profile name is not written to the tracked `samconfig.toml`.

```
# once per session
aws login --profile kiro-agent     # browser sign-in (Region update 2026-12-01: was aws sso login)
export AWS_PROFILE=kiro-agent

# from backend/
sam validate --lint        # checks the template, no AWS call that changes anything
sam build                  # bundles the Lambda with esbuild into .aws-sam/ (git-ignored)
sam deploy --guided        # first deploy only
sam deploy                 # every later deploy
```

What each does:

- `sam validate --lint` reads `template.yaml` and reports mistakes. It makes no changes.
- `sam build` compiles `src/app.ts` into a single file with esbuild and prepares the upload.
- `sam deploy --guided` asks the questions below, uploads the build to the managed artifact bucket, creates a changeset, shows it, waits for your "y", then creates the stack (two to three minutes).
- `sam deploy` (plain) reads `samconfig.toml` and does the same without questions. Parameters not in `samconfig.toml` keep their previous values.

Answers for the guided prompts:

| Prompt | Answer | Why |
|---|---|---|
| Stack Name | `floppygram` | Matches `samconfig.toml` and the teardown steps |
| AWS Region | `us-east-2` (**Region update 2026-12-01**, was `us-east-1`) | The account's home region. Services outside it are denied for this account, and keeping the bucket and Lambda in one region avoids cross-region redirects |
| Parameter AllowedOrigin | `https://<app-name>.amplify.app` (the production address read from Amplify, no trailing slash, no path) | Becomes the API Gateway and Lambda CORS origin |
| Parameters DynamoDbEndpoint, S3Endpoint, S3PublicEndpoint, S3AccessKeyId | Press Enter (empty) | Local-only; empty means "use real AWS" |
| Parameter S3SecretAccessKey | A throwaway word | Unused (Open Question 12). May or may not be masked as you type, which does not matter for a throwaway word |
| Parameter ShareTokenSecret | Paste, **only** if the Prompt masking test verdict is "Primary technique verified". Otherwise do not run the guided prompt with the real secret; deployment stays blocked under the Open Question 14 decision rule | The technique above, with the stop rule |
| Confirm changes before deploy | `y` | Keeps `confirm_changeset = true` |
| Allow SAM CLI IAM role creation | `y` | The template makes the Lambda's execution role |
| Disable rollback | `N` | A failed create rolls back cleanly |
| "FloppygramFunction has no authentication. Is this okay?" | `y` | By design: the Lambda checks tokens itself |
| Save arguments to configuration file | `y` | Needed for plain `sam deploy` later. Whether SAM leaves the `NoEcho` value out of the saved file is UNVERIFIED until the masking test, and check 1 is run before anything is committed. |
| SAM configuration file / environment | Keep `samconfig.toml` and `default` | Matches the repository |

After the guided run:

1. Run `git diff backend/samconfig.toml`. Expect new keys such as `parameter_overrides` (with `AllowedOrigin` and the empty local parameters), `disable_rollback` and `confirm_changeset`. Run check 1 above. Commit this file (it holds only non-secret settings) and nothing else from `backend/`.
2. Read the outputs: `aws cloudformation describe-stacks --stack-name floppygram --query 'Stacks[0].Outputs'`. Take `ApiUrl`.

Redeploy after a change: `sam build` then `sam deploy` (and to change only the origin, `sam deploy --parameter-overrides AllowedOrigin=<origin>`, which leaves the secret on its previous value).

### Template change (needs approval before editing `backend/template.yaml`, Open Question 7)

**What changes and why, in plain words.** Today the S3 bucket's CORS rule lists two websites by hand: a placeholder `https://your-app.vercel.app` and `http://localhost:5173`. A bucket's CORS rule is what lets a browser on your website upload a photo straight to S3 using a signed address. The placeholder is not your site, so uploads from production would be refused. The API's CORS and the Lambda already read the one `AllowedOrigin` parameter, so they need no edit.

Proposed edit (one place):

```yaml
CorsRules:
  - AllowedOrigins:
      - !Ref AllowedOrigin
      - "http://localhost:5173"   # development window only; removed at the end of Step 7
```

- During the build window the rule allows the production origin and localhost, as proposed in Decision 3 (to be confirmed). The localhost line helps only for a locally run Vite app that uploads to the deployed bucket. The API allows a single origin, so a locally run Vite app cannot call the deployed API at the same time. The localhost line is therefore of limited use, which is why it is removed early.
- At the end of Step 7 a second small edit removes the localhost line. Then plain `sam build` and `sam deploy` apply it, and the S3 CORS rows of the verification matrix are run again.
- If the deploy parameter is the local default `http://localhost:5173`, the list would hold localhost twice. The deploy always passes the production origin, so this does not arise.
- **Preview addresses (Hosting update):** neither this rule nor the API gets the Amplify `preview` address during testing (see "Order of work"). The localhost line is the only extra origin, for the development window.
- No other template change is proposed. In particular, no throttling, no new resource, no IAM change. If the review in "Security review" finds a reason to narrow the log permission, it is reported first (Requirement 6.6).

### Amplify Hosting frontend configuration (Requirements 7.11, 9.3 to 9.7; Hosting update 2026-12-01)

Facts below are from the `aws-amplify` skill references. Anything a real run has not confirmed is marked UNVERIFIED.

| Setting | Value |
|---|---|
| App name | `floppygram` by default (Open Question 6). Lowercase letters, digits, hyphens, at most 40 characters. No command renames an app, so a new name is a new app. The name is the `<app-name>` in `<app-name>.amplify.app` |
| Config file | A new file `frontend/amplify.jsonc` (a frontend config file, not backend). Tell the user it is new before writing it |
| Where commands run | From `frontend/` (the app is in a subdirectory of the repository). The skill documents `--filter` and `root_directory` for monorepos. How `deploy` treats the parent git repository when run from `frontend/` is **UNVERIFIED**; the first preview deploy is the check |
| Install and build | `npm ci` and `npm run build` (which runs `tsc --noEmit && vite build`), run by the build service on AWS. The skill recommends a local `npm run build` first |
| Output directory | `dist` |
| Routes | `"spa_fallback": "/index.html"` (no `routes` entries, no `"/*"` rewrite, which would also answer scripts and styles) |
| Response headers | Cannot be set on a plain static site. The CDN adds `Strict-Transport-Security` and `X-Content-Type-Options: nosniff` to responses that have none. No `Referrer-Policy` header (requirement dropped, approved 2026-12-01). `<meta name="referrer" content="no-referrer">` stays in `frontend/index.html` |
| Production environment variable | `VITE_API_BASE_URL` = the `ApiUrl` output (public address, not a secret). The client trims a trailing slash (`frontend/src/api/client.ts`) |

**`frontend/amplify.jsonc`** (proposed content; `aws amplifygen3 create` would write the same `deploy` block for Vite, and an existing file is kept):

```jsonc
{
  "name": "floppygram",
  "deploy": { "install": "npm ci", "build": "npm run build", "output_directory": "dist" },
  "spa_fallback": "/index.html"
}
```

- A path whose last segment has no `.` and matches no built file is answered with `/index.html` and status 200, so `/`, `/disks`, `/disks/new`, `/disks/<id>`, `/disks/<id>/edit`, `/disks/<id>/preview` and `/d` all load the app. Built files such as `/assets/...` and `/favicon.svg` are served as files first. A client route with a dot in its last segment would get a 404 and need a `routes` rewrite: none exists in `frontend/src/router/routes.ts`, so none is added. Takes effect on the next deploy.
- `amplify.jsonc` holds no environment variables and `deploy.exclude_files` is not read. Excluding files uses `.gitignore` or `.amplifyignore`. The upload leaves out `node_modules`, `.git` and ignored paths, and sends uncommitted files and any `.env*` that is not ignored, so check `git status` before every deploy.

**Where the API address lives.** Recommended: a tracked `frontend/.env.production` containing the single line `VITE_API_BASE_URL=<ApiUrl>`, as Phase 1 task 9.2 describes. It is public by nature, it is uploaded with the source (it is not git-ignored, which is intended here), and it makes a local `npm run build` match the hosted one. Vite reads it only for production builds. The alternative is `aws amplifygen3 var set VITE_API_BASE_URL <url> -e production` (a non-secret plaintext variable that takes effect on the next deploy and is inlined at build time). Never use `--secret` or a secret in any `VITE_*` variable.

**Steps (each mutating step is announced first; production steps wait for the user's yes):**

1. `aws amplifygen3 app list` checks the credentials. It already answered "No apps found in this account and region", so Amplify is available in `us-east-2`. The first run printed an anonymous telemetry notice (command name, duration, exit status, region, a random install ID; no project files or credentials). The user may opt out with `aws amplifygen3 telemetry disable` (offered).
2. Write `frontend/amplify.jsonc` (tell the user it is a new frontend file first). Run `npm run build` in `frontend/` as the recommended local check.
3. `aws amplifygen3 app get --app floppygram` before the first deploy. Expected: not found. If it shows an app this project did not create, stop and ask, because a deploy would replace its site.
4. After the user's yes for the environment role (new IAM, `PowerUserAccess`), `aws amplifygen3 create --name floppygram` from `frontend/` creates the app and its environment roles. **UNVERIFIED:** exactly which roles it creates and whether `create` or the first `deploy` creates them.
5. `aws amplifygen3 deploy` from `frontend/` (the `preview` environment) uploads the source, builds on AWS, prints `Visit:` and `Monitor:` and checks that the address answers. Its own output is the check. This is the build check.
6. Read the production address (see "Order of work"). `aws amplifygen3 deploy -e production` only after the user's explicit yes.
7. Judges' first view should not depend on any sign-in: open the production address in a private window. Access control is off by default, and the assistant never enables or edits it without a yes.

**Git and GitHub.** A GitHub connection is optional and not needed for deploys. The repository must still be pushed to a **public** GitHub repository named `kiroween-2026` for the hackathon. No remote exists today. Before the first push, and only then with the user's yes (a public push cannot be taken back):

- Scan the full git history for secret-shaped strings with the same patterns as Property 1 (64-character hexadecimal, `X-Amz-Signature`, `#s=` or `#t=` followed by 43 base64url characters, `AKIA` or `ASIA` followed by 16 characters, the text `ShareTokenSecret` with a value), over `git log -p --all`. Print commit ids and counts only, never matches. This is a pattern check, not proof (Property 1).
- Check what is tracked: `git ls-files` must list no `backend/env.json`, no `.aws-sam`, no `node_modules`, no `.env.local`. Today `.gitignore` covers `node_modules`, `.aws-sam`, `dist`, `backend/env.json`, `.env.local`, `**/.env.local`, `.DS_Store`, `*.tsbuildinfo` and two generated Vite files. It does **not** cover other `.env*` names, and `frontend/.env.development` and (planned) `frontend/.env.production` are tracked on purpose (public addresses only). A change to `.gitignore` is a separate approval.
- `backend/samconfig.toml` is tracked and holds deploy settings (stack name, region, capabilities, non-secret parameter overrides). It must hold no secret: check 1 (`grep -c ShareTokenSecret backend/samconfig.toml` is `0`) is run before any commit of that file and before the first push.

**Production origin and CORS.** The backend's `AllowedOrigin` and the S3 `CorsRules` use the production address (`https://<app-name>.amplify.app`). The Amplify `preview` address is not allowed (see "Order of work").

**Cost and IAM facts that are UNVERIFIED.** Whether Amplify Hosting has any cost on this account's free plan, how the free plan treats build minutes and hosting, and whether the environment role triggers any charge are not confirmed. The skill says not to estimate app cost from Cost Explorer and to quote the pricing page, so the plan makes no cost claim and relies on the Budget (Open Question 15). The bonus credits are not relied on.

#### Fallback: Vercel (kept, not deleted)

If the Amplify path fails the switch criterion (Finding 15), host the frontend on Vercel exactly as the earlier plan said:

| Setting | Value |
|---|---|
| Root directory | `frontend` |
| Framework preset | Vite |
| Install and build commands | `npm install` and `npm run build` (which runs `tsc --noEmit && vite build`) |
| Output directory | `dist` |
| Production environment | `VITE_API_BASE_URL` = the `ApiUrl` output (public address, not a secret) |

**`frontend/vercel.json`** (a new file, no dependency; fallback only):

```json
{
  "rewrites": [{ "source": "/(.*)", "destination": "/index.html" }],
  "headers": [
    { "source": "/(.*)", "headers": [{ "key": "Referrer-Policy", "value": "no-referrer" }] }
  ]
}
```

- Vercel serves a file that exists (`/assets/...`, the favicon) before it applies a rewrite, so the rewrite catches only client routes. The catch-all covers every route in `frontend/src/router/routes.ts`.
- On Vercel the header is a second layer next to the meta tag, and may be used without a new approval.
- Judges' first view should not depend on Vercel sign-in. Check Deployment Protection and open the production address in a private window.
- The address ordering is the same: create the Vercel project first (its address may get a suffix if the name is taken, so read it from the project's Domains page). The `AllowedOrigin` is then `https://<project>.vercel.app`. The S3 rule and the API allow that one origin. Preview deployments use different addresses and will not work against the API. Vercel needs the repository on GitHub (Git integration) or the Vercel CLI (`npx vercel`) from the user's terminal.
- Teardown for the fallback: delete the Vercel project (Project settings, Delete) and revoke the Vercel and GitHub access.

### Cost guardrails and AWS account readiness (Requirement 8)

Do these before the first deploy, in this order. They are console steps, so the assistant explains and you click.

1. **Account facts.** Confirm the account exists, its creation date (before or after July 15, 2025 decides the 12-month or credit-based free tier) and the region (answered 2026-12-01: home region `us-east-2`). Record the free-tier facts and the date checked in the journal. Do not assume eligibility.
2. **Sign in.** **Region update 2026-12-01:** answered in Open Question 5: `aws login` browser flow as the account owner through profile `kiro-agent` (temporary sessions, no access key stored). This is broad access, accepted for a short-lived personal sandbox. The IAM Identity Center user (no root account) was offered and not chosen.
3. **Install the AWS CLI** if approved (Open Question 8), then `aws login --profile kiro-agent` (profile region `us-east-2`). Check with `aws sts get-caller-identity` (it shows an account number and a role, nothing secret, but do not paste the account number into public files).
4. **Free Tier alerts.** Billing and Cost Management, Billing preferences: turn on Free Tier alerts by email, and turn on "Receive CloudWatch billing alerts".
5. **The cost alert (Hosting update 2026-12-01: AWS Budgets is now the primary route). It gates Stage B (G3).** Ask the user for the monthly limit and the alert email (Open Question 15). Recommendation (numbers are a recommendation, not a decision): a monthly **cost budget of 10 USD** with email alerts at **50% and 80% of actual spend** and at **100% of forecasted spend**. Budgets is a global service. The Budgets API was verified to work (budget count 0). The assistant may create the budget after saying what it creates (it changes billing configuration, no resources that cost money; the first two budgets are free per the earlier plan text, UNVERIFIED for this account). **G3 is satisfied once one cost alert exists with a confirmed email subscription.** The user's expected bonus credits are **not relied on** for any decision.
6. **Optional second net.** A CloudWatch `EstimatedCharges` alarm in `us-east-1` (named `floppygram-estimated-charges-5usd`, threshold 5 USD, SNS topic with the user's email, subscription confirmed). Reads in `us-east-1` were verified to work (alarms 0), but creating an alarm there is **untested**. It is optional, and it is created only if the user wants it (an SNS topic is a new resource, and the assistant says so first). Phase 1 task 9.1 asked for this alarm. The user decides in task 11.7 whether a Budget satisfies 9.1.
7. **Allowed resource shapes.** The stack must contain no NAT Gateway, EC2, public IPv4 address or always-on database. This is checked after deploy by listing resource types ("Real-AWS verification").

The Lambda runtime `nodejs24.x` is confirmed supported in `us-east-2` at Step 5 (Region update 2026-12-01). If changeset creation rejects it, report it and propose `nodejs22.x` (a template change with approval).

### Teardown (Requirement 11)

The assistant writes this into `README.md` in Step 5. You review and approve it before Step 6. It is written so it can be followed months later by someone who has forgotten the project. Nothing in it is run until you decide the demo period is over.

1. **Empty the app bucket first.** CloudFormation cannot delete a bucket that still holds objects. Find its name: `aws cloudformation describe-stack-resource --stack-name floppygram --logical-resource-id FloppygramBucket --query StackResourceDetail.PhysicalResourceId --output text`. Then `aws s3 rm s3://<bucket-name> --recursive`. The template has no versioning, so this empties it.
2. **Delete the stack.** `sam delete --stack-name floppygram --region us-east-2` (or `aws cloudformation delete-stack --stack-name floppygram`, then wait for `DELETE_COMPLETE`). This removes the table, bucket, Lambda, API and the Lambda's role.
3. **Delete the managed artifact stack, which has its own lifecycle.** `resolve_s3 = true` created `aws-sam-cli-managed-default`. It is a separate stack from `floppygram` and from any Stage B test stack, so deleting those does not remove it, and AWS never removes it by itself. It may also be shared with other SAM projects in the same account and region, so check first (look at what else deploys from its bucket and at the other stacks in the region). `sam delete` offers to remove the packaged artifacts and, when nothing else uses it, that companion stack. If other SAM projects use it, leave it and record that decision. Otherwise empty its bucket and delete the stack. That bucket is **versioned** (`SamCliSourceBucket`, `lib/bootstrap/bootstrap.py`), so emptying it means deleting every object version and every delete marker (not only the keys) **before** deleting the stack, because CloudFormation cannot delete a bucket that still holds anything. If Stage B ran, also check the residue register: no stack named `fgtest-maskprobe-*` and no object versions under that prefix remain, and the managed stack is removed here as the recorded intended leftover (subject to the shared-use check above).
4. **Delete the Lambda log group.** It can outlive the stack. `aws logs describe-log-groups --log-group-name-prefix /aws/lambda/floppygram --query 'logGroups[].logGroupName'`, then `aws logs delete-log-group --log-group-name <name>`.
5. **Delete the billing alert and its notification**, if you want them gone: the CloudWatch alarm and its SNS topic and subscription (these live in `us-east-1` if that route was used, which is the one place a billing resource may sit outside `us-east-2`), and/or the AWS Budget (global).
6. **Delete the Amplify app and its IAM role (Hosting update 2026-12-01).** After the user's yes: `aws amplifygen3 app delete --app floppygram --yes` removes the app's environments, its deployments and, per the skill, each environment's IAM role if the CLI created it (a role it cannot delete is a warning and the app is still deleted). Then check what is left, because this is **UNVERIFIED**: list the account's IAM roles by name (names only) and look for the roles the CLI created, and delete any leftover only after the user's yes. The delete leaves the app's CloudWatch log groups (`/aws/amplifygen3/floppygram/...`): list them (`aws logs describe-log-groups --log-group-name-prefix /aws/amplifygen3/floppygram --query 'logGroups[].logGroupName'`) and delete each with `aws logs delete-log-group --log-group-name <name>` after the user's yes. Run `aws amplifygen3 integration list` first to confirm the app has no integrations (none are planned). If the Vercel fallback was used instead, delete the Vercel project (Project settings, Delete) and revoke the Vercel and GitHub access.
7. **Confirm it is gone.** `aws cloudformation list-stacks --stack-status-filter DELETE_COMPLETE CREATE_COMPLETE UPDATE_COMPLETE --query 'StackSummaries[?contains(StackName, \`floppygram\`)]'` shows only deleted entries. `aws dynamodb list-tables`, `aws s3 ls` and the log group query each show nothing for `floppygram`, `aws amplifygen3 app list` shows no `floppygram` app (run it in `us-east-2`, since an app lives in the region it was created in), and the IAM role listing shows no Amplify role left over. Record the result.
8. After the first deploy (Step 6), the assistant compares this text with the resources that were actually created and corrects any difference (Requirement 11.7).

Reminder to state in the README: a Share link and the production site (`<app-name>.amplify.app`) stop working at teardown.

### Real-AWS verification (Requirement 10)

Run on the one deployed stack (Decision 4) with small data: a few kilobytes of image, a few requests. The "tool" column says what runs it. **Script** means a command or script prints a pass or fail. **Browser** means the chrome-devtools MCP drives the real site. **You** means only you can do it.

#### What MinIO and DynamoDB Local could not prove

| Difference | Local result | What AWS might do | Row |
|---|---|---|---|
| CORS on the bucket | Server-wide setting on MinIO, no per-bucket rule | Per-bucket `CorsRules` in the template decide; a wrong origin is rejected | V-3, V-4, V-5 |
| Signed `PUT` header enforcement | MinIO rejected a wrong length or type with 403 `SignatureDoesNotMatch` | S3 may or may not reject; if not, only `HeadObject` at confirmation enforces size | V-6 |
| `HeadObject` on a missing key | 404 | 404 if the role can list the bucket (`S3CrudPolicy` includes `ListBucket`), otherwise 403 | V-7 |
| Index lag | None | `GSI1` and `GSI2` can lag, which the `linkReady` probe and "Check again" were written for | V-10 |
| IAM | MinIO root key | The Lambda's role needs `CopyObject`, `HeadObject`, `DeleteObject` and DynamoDB writes | V-8, V-9 |
| Cold start | Docker start | First request after idle takes longer | V-14 |

#### Matrix

| ID | Check (what, then expected) | Tool | Requirement |
|---|---|---|---|
| V-1 | Stack `CREATE_COMPLETE`. Resource types are only DynamoDB table, S3 bucket, Lambda function, API Gateway (REST), IAM role, Lambda permission and their companions. No NAT, EC2, EIP. | Script (`check-aws.sh`) | 8.7, 10.1 |
| V-2 | Bucket has all four Block Public Access flags true and no bucket policy. Anonymous `GET` of a committed object returns 403. Lifecycle rule `ExpirePendingUploads` (7 days, `uploads/pending/`) exists. Table is on-demand with point-in-time recovery off. | Script | 6.7, 7.14 |
| V-3 | API preflight: `OPTIONS` with `Origin` = production returns `Access-Control-Allow-Origin` = exactly that origin. With another origin (localhost, a different `*.amplify.app` address including the `preview-<id>--floppygram.amplify.app` preview address, `null`) it returns no allow-origin header or only the production one, never `*` and never the sent origin. The Lambda's own responses (`GET /health` with each origin) follow the same rule. | Script | 7.8, 7.13 |
| V-4 | S3 preflight: `OPTIONS` to the bucket with `Origin` = production and `Access-Control-Request-Method: PUT` allows it. A different origin returns 403. | Script | 7.9, 10.2 |
| V-5 | **Browser photo upload** from the production site: choose a small photo in the editor, watch it upload with progress, confirm, see the Polaroid. Network panel shows the signed `PUT` to S3 succeeding and no token in any S3 URL. | Browser | 5.4, 10.2 |
| V-6 | Signed-header enforcement: request an upload URL through the API, then send (a) a body of different length, (b) a different `Content-Type`, (c) the correct request as control. Record whether real S3 rejects (a) and (b). If it does not, say so in the README: `HeadObject` at confirmation is then the only size enforcement, and ask whether to move to presigned POST (no change without approval). | Script (`curl`, upload URL held in a shell variable, never printed) | 10.3, 10.4 |
| V-7 | `HeadObject` missing-key behaviour: confirm a file whose upload never happened. Record whether the app's result is the designed one (404 branch). The 403 branch cannot be produced through the API and stays unit-test-only. | Script (via `phase3-journey.sh`) | 10.5 |
| V-8 | Confirmation sequence under the Lambda's role: upload, confirm (copy to `committed/`, update DynamoDB, delete from `pending/`), see the photo, delete the disk, confirm the objects are gone (download URLs answer 404). | Script (`phase3-journey.sh`) | 10.6 |
| V-9 | Delete sweep and revocation under the real role: delete a disk with files and a share link. The link then answers the generic 404. | Script (`phase5-journey.sh`) | 10.6 |
| V-10 | **Index lag**: create a disk then list at once (retry count recorded). Turn sharing on and open the link as a recipient at once (retries recorded). Expected: it opens within the existing bounded retries, and "Check again" appears only if the lag exceeds them. | Script and Browser | 10.7 |
| V-11 | **Make a new link**: the old link answers the generic 404 and the new link opens the disk. This was not independently re-checked in Phase 5. | Script (`curl` with both tokens in shell variables) and Browser | 10.8 |
| V-12 | **Sharing off**: the next recipient request shows "This disk was taken back" (410). | Browser and Script | 10.9 |
| V-13 | Journeys: `phase2-journey.sh`, `phase3-journey.sh` and `phase5-journey.sh` with `API_URL=<ApiUrl>`. The lease-seeding step in `phase3-journey.sh` talks to DynamoDB Local directly and does not apply on AWS. It is reported "not applicable", or the script gets a small skip option (a script edit, Question 9). | Script | 10.10 |
| V-14 | Cold start and warm latency for `/health` and `GET /shared/disk`, three samples each. Used to decide whether to warm the Lambda before the demo. | Script | 10.1 |
| V-15 | Log hygiene (below). | Script | 6.4 |
| V-16 | Lock-down: after removing the localhost line (end of Step 7), repeat V-3 to V-5 and V-8. | Script and Browser | 7.9 |

Each result is recorded as pass, fail or not run in `docs/build-journal.md` and in `docs/phase6-smoke-results.md`, and the README's "known limitations" lines are updated to match (Requirement 10.1, 15.2). Failures are explained in plain words and any Backend or template change waits for approval (Requirement 10.12).

#### Log hygiene check (Requirements 6.4, 6.3)

After the journeys and the browser run, `check-logs-aws.sh` searches the Lambda's CloudWatch log group for:

- `X-Amz-Signature` (a signed URL leaked),
- any string of 64 hexadecimal characters (the secret),
- the exact management and sharing tokens created in that run.

It never prints a matching line. The shape searches use CloudWatch's filter pattern and print only a count (`--query 'length(events)'`). The exact-token search cannot put tokens on a command line, so the script reads them from environment variables, fetches the log events as JSON into a local pipe, and does the comparison in a small `node` step that prints only `0` or a count. Expected: `0` for every search. The same script runs the identical search on the earlier local SAM log file for comparison.

### Accessibility review plan (Requirement 3)

**Do not repeat what Phase 5 already proved.** Phase 5's smoke results (21 rows against the local stack) cover: Share dialog behaviour and announcements, the recipient flow, Keep this, the unavailable screen, preview, reduced motion on sleeve and desk (0 running animations), 320 px no horizontal scroll, the focus ring on felt, a clean console, no token in S3 URLs and no-referrer. Those are rerun only as a **subset on production** inside the final smoke test (Step 9), because the deployed stack is what judges see.

What is new in Phase 6:

| Item | Method | Who | Notes |
|---|---|---|---|
| Contrast pass in a real browser | Run axe (color-contrast) on each surface in the checklist (section 1.1 and 5.0). axe-core is already a dev dependency. The chrome-devtools MCP can inject it with `evaluate_script`. If that is awkward, the DevTools contrast checker is the manual route. | Assistant, with the user for anything ambiguous | Covers Share dialog (five states), recipient Sleeve, CRT, Desk, item dialog and Link unavailable on felt, walnut and slate, the Preview banner and the small mono labels at reduced opacity. `frontend/src/lib/contrast.ts` already tests token pairs, so this pass finds only composites (opacity over felt). |
| True 200% zoom | The browser tool cannot change page zoom, so use the equivalent: a 640 by 400 CSS pixel viewport at device scale factor 2 (a 1280 wide window at 200%), and separately set the root font size to 200%. Check no horizontal scroll, no clipped controls, dialogs still scrollable, focus still visible. | Assistant | The Phase 5 note says a 160 px emulation reported a 215 px layout viewport, so true zoom was never tested. If the emulation is unconvincing, the user does a real Cmd-plus run on four screens. |
| Focus ring on paper panels | Tab through the Share dialog, the item dialog, the editor panel and the shelf cards. Read the computed outline and the box-shadow ring with `evaluate_script`. `index.css` already draws a two-tone ring (3 px mustard outline plus a 2 px ink halo) and `.on-paper` panels use the ink ring. Expected: a ring is visible on cream, at least 3:1. | Assistant | Phase 5 measured only felt. |
| VoiceOver pass | The checklist sections 3 and 5.1 to 5.8, in Safari and Chrome, run by the user. Order if time is short: Share dialog, arrival (sleeve to desk), opening an item, Keep this, unavailable screen. | **You only** | The assistant lists beforehand which boxes already have automated results (Requirement 3.2), records failures with surface, browser, step and what VoiceOver said, fixes, re-checks, and ticks only after a re-run passes. If not run: status stays "not run", no claim anywhere (Requirement 3.10). |
| Checklist status line | The line "Every box below is unchecked" is stale (3.8, 3.9 and section 4 record automated passes). Rewrite it to say which boxes are done by automation and which await a person. | Assistant | A documentation edit. |

Fixes follow Requirement 3.9: markup or announcement changes get an updated test, including the axe check, in the same change. A pairing below AA is adjusted and the change is recorded in the journal.

### Motion and sound audit (Requirement 4)

**Approach.** Inventory first, then verify each item. Nothing new is added without asking (Requirement 4.6).

Inventory found in the code:

| Motion | Where | Reduced-motion path |
|---|---|---|
| Cursor blink (`.blink`) and sleeve rise (`.rise`) | `index.css` | `@media (prefers-reduced-motion: reduce)` sets `animation: none`, plus a global rule that zeroes every transition and animation duration |
| Hover lifts and press shifts | `motion-safe:` Tailwind classes on buttons, Polaroids, letters, tags, My Disks cards, the sleeve | Not applied under reduce, and the global rule backs it up |
| Progress sweep on the CRT reading screen | `CrtReadingView.tsx` (`motion ? transition : none`) | Ready state shown at once |
| Modal fade | `ModalShell.tsx` (`reduced` flag) | No fade |
| Desk action buttons fading in | `DeskActions.tsx` (`motion-safe:transition-opacity`) | Instant |
| Boot log line timing | `RecipientReading.tsx`, `CrtReadingScreen.tsx` | Lines shown at once under reduce (tests exist) |

Sound inventory (`soundEngine.ts`): four sounds (`playOpen`, `playReading`, `playUploadComplete`, `playSaveSuccess`). Mute is stored under `floppygram:muted` in `localStorage` and read when the module loads, so a saved mute applies before any sound can play. `startSound` runs only inside the "Open it" or "Skip the intro" handler.

Verification:

1. **Reduced motion in a real browser** (Browser): emulate `prefers-reduced-motion: reduce`, then on the sleeve, CRT reading, desk, item dialog, Share dialog and Link unavailable screens run `document.getAnimations().length` (expected `0`) and confirm nothing moves on hover or on opening dialogs. Existing unit tests (`reducedMotion.test.tsx`) are unchanged. This is the Phase 5 technique, extended to the Share dialog and Link unavailable.
2. **Audio gating and mute persistence** (existing tests `soundEngine.test.ts` and `soundWiring.test.tsx` cover the logic): in the browser, load the production site, confirm no `AudioContext` is running before the click, mute, reload, confirm still muted, then play each flow.
3. **Audible check** (**You**): the assistant cannot hear. You listen on production for comfortable volume, no clipping, no repeats and silence when muted. The assistant lists each sound and where it fires so you can step through them (Requirement 4.5).
4. Sound and motion on the deployed origin behave the same as locally (Requirement 4.8). A browser autoplay policy difference would show here.

### Security review (Requirement 6)

A checklist run in Step 4 (code and repository, no AWS needed) and finished in Step 7 (deployed checks). Findings go in the journal without secret values. Any issue needing a Backend or template change is explained and waits for approval.

| # | Area | Method | Phase |
|---|---|---|---|
| S-1 | Management and sharing tokens in the Frontend: storage, URLs, referrer | Search `frontend/src` for `localStorage`, `sessionStorage`, `document.cookie`, `console.` and URL building near tokens. Confirm the sharing token is memory-only and `#s=` is left in the address bar by design. The management token's storage (`tokenStorage.ts`) is reviewed and its exposure stated plainly. | Step 4 |
| S-2 | Tokens and hashes in the Backend | Search `backend/src` for `console.` calls and confirm each logs only an error name and a fixed context label (Requirement 6.3). Confirm hashes (`MGMT#`, `SHARE#`, `GSI2PK`) are never returned. The existing test `files.notesLinks.test.ts` and the sharing tests already spy on `console`. | Step 4 |
| S-3 | Scripts and docs | Search `backend/scripts`, `docs`, `README.md` and `.kiro/specs` for tokens, signed URLs and secrets using the same shape searches as the repository check (P1). | Step 4 |
| S-4 | Signed URL lifetimes | Read `fileConstants.ts` and confirm 15 minutes (upload), 5 minutes (preview) and 60 seconds (Keep this). Repeat in the README the known limit that an issued URL stays valid until it expires. | Step 4 |
| S-5 | CORS | V-3 and V-4. | Step 7 |
| S-6 | `ShareTokenSecret` handling and exposure | The technique above, checks 1 to 8. Includes the access review: who can read stack parameters and Lambda configuration (the secret is stored in both). Report the result honestly; narrowing access is a mitigation and needs your approval to change. | Step 6, 7 |
| S-7 | S3 bucket privacy | V-2. | Step 7 |
| S-8 | IAM | Read the template policies. `S3CrudPolicy` and `DynamoDBCrudPolicy` are scoped to the one bucket and table. The logs statement covers every Lambda log group in the region (`/aws/lambda/*`). It is wider than this function. Report it, with the option of narrowing it, and change nothing without approval (Requirement 6.6). | Step 4 report, change optional |
| S-9 | Input validation | The API boundary already validates (Phase 2 and 3 design). Review only: confirm each route parses with the shared validators and has a size bound. | Step 4 |
| S-10 | Referrer policy | Meta tag present in the served production `index.html` (P5). No response header is expected on Amplify (requirement dropped 2026-12-01, recorded as an accepted low risk: the secret is in the fragment). | Step 7 |
| S-11 | Frontend build output | After `npm run build`, pattern-scan `frontend/dist` for token shapes, `ShareTokenSecret` and AWS key patterns (P1). A pattern check, not proof. | Step 1, 7 |
| S-12 | Known and accepted | The secret is stored in the CloudFormation stack parameter (masked in output) and the Lambda environment, so it is obtainable by anyone with stack read or Lambda configuration read permission, or who can change the function. Access is limited, not eliminated. No throttling. Token control of everything under a management identity. All listed in the README. | Step 10 |

### Favicon (Requirement 5.2)

Add `frontend/public/favicon.svg` (a small original floppy icon, Open Question 10) and one line in `frontend/index.html`: `<link rel="icon" type="image/svg+xml" href="/favicon.svg" />`. No dependency. It removes the `GET /favicon.ico` 404 that Phase 5 logged on every recipient page load. Check: reload any page, console clean. The Amplify `spa_fallback` (and the Vercel rewrite, if the fallback is used) does not capture `/favicon.svg` because the file exists. A browser may still request `/favicon.ico` first on some pages. If it does, it receives `index.html` through the rewrite, which is harmless but noisy, so the check reads the real console and network panel on production.

### Mobile check (Decision 6B, Requirement 12)

1. On the deployed site, open the recipient flow at 360, 390 and 430 pixel widths with touch emulation: Sleeve, "Open it", reading, Desk, item dialog, Keep this, Link unavailable. The creator side only to confirm nothing is broken (Share dialog).
2. List what is awkward or broken before proposing any fix: overlap, unreadable text, controls under 24 by 24 pixels, hover-only controls (`DeskActions` already uses `[@media(hover:none)]:opacity-100`), a desk too tall to reach.
3. Present the list with a suggested small fix for each. You approve each fix individually. A fix keeps controls at least 24 by 24 pixels, text readable and keyboard behaviour unchanged, and gets an axe check.
4. Nothing dedicated (no new layout, no guided tour). The README states that dedicated mobile layouts and the tour are not part of the MVP (Requirement 12.5).

### Demo (Decision 7A, Requirement 13)

**Demo disk.** One saved disk on the deployed stack: a photo, a letter and a link, ideally a Kiro Edition plastic so the sleeve shows the stamp. Its share link and management token stay with you and out of every tracked file. A **second** saved disk and a second share link are the spare. Warm the Lambda a minute before the demo (one request to `/health`), because the first request after idle is slower (V-14).

**Script beats.** Ranked so it can be cut to any length (Open Question 3). Each beat has a one-line fallback.

| Rank | Beat | What to say | Fallback if it fails live |
|---|---|---|---|
| Must | Open the share link on a clean browser profile: sleeve arrival | The dead medium, brought back as a keepsake. A floppy disk in the post. | Spare link, then the recording |
| Must | "Open it": the CRT reads the disk and the desk appears | The CRT is the machine's voice. The memories are tactile objects. | Recording |
| Must | Open a Polaroid and the letter, Keep this on the photo | Nothing is installed. You choose what to keep. | Spare link |
| Should | Creator side: My Disks, Share dialog, link on and off | The creator controls the link. Off means taken back, instantly. | Recording of the creator side |
| Should | Link off, then the recipient refresh shows "taken back" | Revocation is enforced on the server. | Skip the beat, say it, show the recording |
| Could | Create a disk from scratch with a photo and a letter | The whole journey in under a minute. | Skip |
| Could | Kiro Edition and how Kiro built it (specs, steering, hooks) | The Resurrection category and the Kiro story. | Slides |
| Could | Accessibility: keyboard-only, mute, reduced motion | Not a mouse-only retro toy. | Skip, state it |

**Fallback ladder** (each rung is tried only when the one above fails):

1. Live, deployed site, the Demo disk link.
2. The spare share link on the deployed site (second disk, second browser profile).
3. The recording made from a passing deployed run (frozen at D3).
4. The local stack from the runbook, with the seeded local Demo disk (the Phase 5 smoke check shows it works).
5. Screenshots from the passing run, with the script read as a walk-through.

Honesty rule: whatever rung is used, the submission text and spoken script say which one it is (Requirement 13.6). Claims in the README match `docs/phase6-smoke-results.md`.

**After the demo** the test disks and the Demo disk the demo does not need are deleted through the app (Requirement 13.8). Teardown is separate and is your call.

### Phase 1 tasks absorbed (Decision 9A, Requirement 15.3)

| Phase 1 task | Done in | Note |
|---|---|---|
| 9.1 Billing alerts | Step 5 | "Cost guardrails". The README text for it is written. |
| 9.2 First deployment | Step 6 | The task text says to enter localhost as `AllowedOrigin` and to pass `--parameter-overrides`. Phase 6 uses the production origin, the approved secret technique (the guided prompt only if Stage A and Stage B both passed, otherwise a technique verified and approved under Open Question 14), and `frontend/.env.production`. The task is annotated to say so before it is ticked. |
| 10.1 Verify deployed resources | Step 7 | V-1 and V-2. |
| 10.2 Deployed smoke test | Step 7 and Step 9 | `GET /health` is 200 with the right shape, `/unknown-path` is 404, and the browser shows no CORS errors. |
| 11 Final checkpoint | Step 10 | The Baseline_Check plus the recorded matrix. |

A box is ticked only when its check has passed.

## Data Models

Phase 6 changes no stored data. This section lists the configuration files and settings it touches, who owns each, and what may be in each. The rule is the one that matters: **the secret has one way in, the technique you approved after the Prompt masking test (the guided prompt if Stage A and Stage B both passed, otherwise another verified and approved technique under Open Question 14), and it is stored in exactly two places in AWS, the CloudFormation stack parameter (masked in output) and the Lambda environment (readable by principals with configuration read access). It is in no file, command line, document or commit.** `NoEcho` masks; it does not remove the value from CloudFormation. Access to those two AWS places is limited by IAM, which is a mitigation and not an elimination.

| File or setting | Tracked in git | Holds | Must never hold | Changed by |
|---|---|---|---|---|
| `backend/samconfig.toml` | Yes | Stack name, region, capabilities, `resolve_s3`, `confirm_changeset`, `parameter_overrides` for non-secret parameters (`AllowedOrigin`, empty local ones) | `ShareTokenSecret`, `S3SecretAccessKey`, a profile name (the source suggests SAM skips `NoEcho` parameters when saving, which is UNVERIFIED until the masking test; check 1 is run before any commit) | `sam deploy --guided` (reviewed with `git diff`) |
| `backend/template.yaml` | Yes | Resources and parameter declarations (`NoEcho` on the secrets) | Any value | You approve, assistant edits (S3 CORS, Step 5 and Step 7) |
| `backend/env.json` | No (git-ignored) | Local development values, including a local `SHARE_TOKEN_SECRET` | n/a | You |
| `backend/env.json.example` | Yes | Placeholders only | Real values | Unchanged |
| `frontend/.env.production` | Yes | `VITE_API_BASE_URL=<ApiUrl>` (public) | Any secret or token | Assistant (Step 6) |
| `frontend/.env.development` | Yes | `VITE_API_BASE_URL` for localhost | Any secret | Unchanged |
| `frontend/amplify.jsonc` | Yes | App name, install, build and output settings, `spa_fallback` | Any value, env vars, secrets | Assistant (Step 5) |
| `frontend/vercel.json` (fallback only) | Yes, only if the fallback is used | One rewrite, one header | Any value | Assistant |
| `frontend/public/favicon.svg`, `frontend/index.html` | Yes | The icon and its link tag | n/a | Assistant (Step 3) |
| Amplify app settings and environment variables (`var set`) | Held by AWS | App name, build commands, output directory, non-secret `VITE_*` values | A secret (none is needed by the frontend). Never `--secret` or a secret in a `VITE_*` name | Assistant, after saying so, or you |
| Vercel project settings (fallback only) | No | Root directory, build command, output directory (and the API address if not in the file) | A secret | You |
| CloudFormation stack parameter `ShareTokenSecret` (deployed) | Held by AWS | The secret value, **stored** by CloudFormation and **masked** (`****`) in console and describe output | n/a. Readable by principals whose IAM permissions allow it, so deploy-identity breadth matters. Restrict who has stack read access | CloudFormation, from the guided deploy |
| Lambda environment (deployed) | Held by AWS | `SHARE_TOKEN_SECRET` (**readable** with Lambda configuration read permission, and visible to the function's code), `ALLOWED_ORIGIN`, table and bucket names | n/a. Restrict who can read Lambda configuration or change the function | CloudFormation, from the deploy |
| `docs/build-journal.md`, `docs/phase6-smoke-results.md`, `docs/demo-runbook.md`, `README.md` | Yes | Results, procedures, counts, resource **names** | Tokens, share links, signed URLs, the secret, account numbers, access keys | Assistant |
| `~/.aws/*`, shell history | No (your machine) | Sign-in cache; commands you typed | The secret (history never holds it by design, because the value is typed at a prompt, not a command line) | You |
| Clipboard (your machine) | No | The secret briefly, from `pbcopy` | Anything after the deploy starts (clear it with `pbcopy < /dev/null`; check clipboard-history tools) | You |

New documents: `docs/phase6-smoke-results.md` (accessibility, motion, AWS matrix and smoke results, each row pass, fail or not run), `docs/demo-runbook.md` (the local fallback). The README gains a Phase 6 bullet under "Specs" in "How we used Kiro", the production environment, the deploy commands (parameter names only), the teardown steps and a "verified on real AWS" list (Requirements 1.8, 9.7, 9.8, 15.5).

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system, essentially a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

Phase 6 is deployment, configuration, review and polish. Almost none of it is a pure function with a large input space, so property-based testing (generated inputs) does not apply and no `fast-check` tests are added. The existing property tests from Phases 2 to 5 stay as they are. What does apply is a set of **verification invariants**: statements that must hold for every file, log line, origin, route, screen or resource of a given kind, checked by a script over a real set (every tracked file, every listed route, a fixed list of hostile origins) or by a person. Each says honestly who checks it. "Script" means a command prints pass or fail. "Human" means a person must look or listen. "Both" means a script gates it and a person confirms what a script cannot see.

### Property 1: No known secret, token or signed-URL pattern in the tracked files, staged changes or build output

For any tracked file, any staged change and any file in `frontend/dist`, the content matches none of these patterns: a 64-character hexadecimal string (the secret's shape), `X-Amz-Signature`, `#s=` or `#t=` followed by 43 base64url characters, and an AWS access key pattern (`AKIA` or `ASIA` followed by 16 characters).

This is a **pattern check**. It catches likely mistakes. It is not proof that no secret exists anywhere. It does not cover: a secret in a format the patterns do not match, files that are not tracked or staged (for example ignored files, `~/.aws`, shell history, the clipboard), screenshots and recordings, text pasted in the conversation, or the AWS side (CloudFormation and the Lambda store the secret by design).

**Checked by:** Script for the pattern scans (`git grep -l`, `git diff --staged`, a scan of `dist`; file names only are printed, a hit is inspected by name and never printed). Human for screenshots, recordings, the clipboard and the journal and README review before each commit.

**Validates: Requirements 1.3, 2.3, 6.2, 7.3, 7.4**

### Property 2: The deploy procedure keeps the secret out of the accidental-leak places

This property has two parts. Part 2a does not depend on the Prompt masking test. Part 2b depends on it and is claimed only after it passes.

**2a (independent of prompt masking).** For any run of the deploy procedure, whichever approved technique is used, the process arguments of `sam` and `aws` contain no value, the shell history contains no line carrying the value, no tracked file, staged change or document holds it (Property 1), and CloudFormation describe output shows the parameter masked as `****`.

**2b (depends on the masking test verdict).** For the primary technique, the terminal shows no typed or pasted character and `backend/samconfig.toml` contains no `ShareTokenSecret` entry. This is **UNVERIFIED** until Stage A and Stage B both pass (with Stage B's preconditions G1 to G6 met). A partial pass is NOT verified, and if the verdict is not "Primary technique verified", 2b is **not claimed**. A candidate fallback such as F2 earns a claim only when all four F2 parts (a) to (d) and the creation, storage, reading and backup exposure checks, including F2-7 on AWS, pass. A claim for any technique that fails 7.3 as written (F1, F3a, F4) needs a requirements change you explicitly approve (Open Question 14, option C), and none is approved. The checks for F2 are: the file has owner-only permissions, is outside the repository, is deleted after the deploy, `backend/samconfig.toml` is unchanged, and the scrollback holds no value.

This property says where the secret is not and that masking in CloudFormation output works. It does **not** say the secret is absent from CloudFormation or the Lambda. CloudFormation stores the parameter, the Lambda holds it in its environment, and a principal with sufficient IAM permission (stack read, or Lambda configuration read) may obtain it. Limiting those permissions mitigates that exposure and does not remove it.

**Checked by:** Script for `samconfig.toml` and the masking check (checks 1 and 4). By construction for history and process arguments (the value is never on a command line; the dummy test checks this with `ps`). Human for clearing the clipboard and scrollback, for the access review of who can read stack parameters and Lambda configuration (check 8), and for the screen check (check 9).

**Validates: Requirements 7.1, 7.2, 7.3, 7.4**

### Property 3: No searched token, secret or signed-URL pattern in the Lambda logs

For any log event in the Lambda's CloudWatch log group after the verification journeys, the event contains no `X-Amz-Signature`, no 64-character hexadecimal string, and none of the exact management or sharing tokens created during that run.

This is a pattern check over the logs of one run. It does not cover tokens from other runs, a secret in another format, or log output that is not in that log group.

**Checked by:** Script (`check-logs-aws.sh`, which prints counts only).

**Validates: Requirements 1.3, 6.3, 6.4**

### Property 4: CORS allows exactly the production origin

For any origin `O` in a fixed list (the production origin, `http://localhost:5173`, another `*.amplify.app` address including the Amplify preview address, `null`, and an origin with a trailing slash), the API preflight and the Lambda responses answer `Access-Control-Allow-Origin` equal to the production origin when `O` is the production origin, and no allow-origin header or the production origin otherwise, never `*` and never `O`. The S3 preflight allows the production origin and refuses every other origin once the localhost line is removed.

**Checked by:** Script (`check-aws.sh`, V-3 and V-4, repeated at V-16).

**Validates: Requirements 7.8, 7.9, 7.13**

### Property 5: Every client route loads the app

For any client route in the router (`/`, `/disks`, `/disks/new`, `/disks/<id>`, `/disks/<id>/edit`, `/disks/<id>/preview`, `/d`), a fresh `GET` of the production site returns 200 with `index.html` and the root element, and the served `index.html` carries `<meta name="referrer" content="no-referrer">`. (Hosting update 2026-12-01: the `Referrer-Policy` response header requirement was dropped, because Amplify Gen 3 cannot set headers on a plain static site. The secret part of a share link is in the `#s=` fragment, which browsers do not send in `Referer`. If the Vercel fallback is used, the header may be added back and then also checked.)

**Checked by:** Script (`curl` over the route list plus one asset path), then Browser confirms a reload on `/d#s=<token>` keeps the fragment.

**Validates: Requirements 6.10, 9.4, 9.6** (9.5 was dropped by the user 2026-12-01)

### Property 6: Every motion has a reduced-motion path

For any screen with motion (sleeve, CRT reading, desk, item dialog, Share dialog, Link unavailable), with `prefers-reduced-motion: reduce` on, the page has no running animation, and for any transition it is instant.

**Checked by:** Both. Existing unit tests cover the code paths. A script in the browser reads `document.getAnimations().length` per screen. A person confirms nothing visibly moves.

**Validates: Requirements 3.8, 4.1, 4.2, 4.7**

### Property 7: Sound is gated and mute is honoured

For any page load, no audio starts before the user's first gesture on "Open it", "Skip the intro" or the creator's first action, and for any saved mute choice, no sound plays after a reload until it is unmuted.

**Checked by:** Both. Existing unit tests (`soundEngine`, `soundWiring`) check the logic. A person listens on production for volume, clipping and silence when muted.

**Validates: Requirements 4.3, 4.4, 4.5, 4.8**

### Property 8: The bucket is private and the stack has no hourly resources

For any resource in the deployed stack, its type is one of the expected serverless types (DynamoDB table, S3 bucket, Lambda, REST API Gateway, IAM role, Lambda permission and their companions), the bucket has all four Block Public Access flags on, no public bucket policy, an anonymous `GET` of a stored object returns 403, and the table is on-demand with point-in-time recovery off.

**Checked by:** Script (`check-aws.sh`, V-1 and V-2).

**Validates: Requirements 6.7, 7.14, 8.7**

### Property 9: A superseded or revoked link never opens a disk on AWS

For any disk, after "Make a new link" the previous link answers the generic 404 and the new link opens the disk, and after sharing is turned off the current link answers 410.

**Checked by:** Script (`phase5-journey.sh` and the `curl` check in V-11) and Browser.

**Validates: Requirements 10.8, 10.9, 10.10**

### Property 10: Every claim of verification has a recorded result

For any statement in `README.md` or the submission text that something is "verified on AWS", "screen-reader tested" or "checked", a recorded pass exists in `docs/phase6-smoke-results.md` or the journal, and for any row recorded "not run", the README says it is unverified.

**Checked by:** Human (a final read of the README against the results file, with the assistant listing every claim and its source).

**Validates: Requirements 3.10, 10.1, 13.7, 15.1, 15.2, 15.5**

### Property 11: Teardown leaves nothing behind

For any resource the deploy or the masking test created (the `floppygram` stack, the app bucket, any `fgtest-maskprobe-*` stack, the managed artifact stack `aws-sam-cli-managed-default` and its versioned bucket with all versions and delete markers, the Lambda log group, the Amplify app, the IAM role the Amplify CLI created and the `/aws/amplifygen3/floppygram/...` log groups, the Budget, the alarm and topic if created, the Vercel project if the fallback was used), after the teardown steps it is absent from the AWS listing commands (including `aws amplifygen3 app list` and the IAM role listing) and, if the Vercel fallback was used, the Vercel dashboard, except a managed stack you deliberately keep because other SAM projects in the same account and region use it, which is recorded as kept. Deleting `floppygram` or a test stack does not count as removing the managed stack.

**Checked by:** Script for the AWS parts (listing commands), Human for Vercel (fallback only) and for IAM role leftovers the script cannot name in advance. Run only when you decide the demo period is over.

**Validates: Requirements 11.1, 11.2, 11.3, 11.4, 11.7**

### Property 12: The real secret is entered only after a recorded masking verdict

For any deploy that supplies the real `ShareTokenSecret`, a Prompt masking test verdict exists in `docs/phase6-smoke-results.md` before that deploy. If the verdict is "Primary technique verified", the test used a disposable dummy unrelated to the real secret and, if Stage B ran, preconditions G1 to G6 were recorded **before** its first command. If the verdict is anything else, the real secret is not supplied, deployment stays blocked, and the only way forward is another technique with a recorded all-checks-passed verdict or your own explicit requirements decision under Open Question 14, recorded as yours. No recorded result contains the dummy or the real value, and no requirements change is recorded unless you made and approved it.

**Checked by:** Human (check 0, read before Step 6). The test itself is run by you and reported as pass, fail or inconclusive only.

**Validates: Requirements 7.3, 7.4**

### Property 13: The AWS-touching masking test creates only what it lists and leaves a recorded residue

For any Stage B run, the post-run inventory (stacks and managed-bucket object versions) is a subset of the expected list (the `aws-sam-cli-managed-default` stack with its two resources, the test stack `fgtest-maskprobe-<YYYYMMDD>` in `REVIEW_IN_PROGRESS` with no resources, one template object version under its prefix). The changeset is never executed. After cleanup, no test stack and no object version remain under the test prefix, and every remaining item (at most the managed stack, which has a separate lifecycle and is recorded as an intended leftover, with its versioned bucket) is in the residue register by name, region and date and is a line in the README Teardown check, where its removal (all versions and delete markers first, after checking other SAM projects do not use it) is part of the final Teardown (Requirement 11). Nothing in AWS expires any of it automatically, and the 60-minute time box is an operational limit, not an automatic expiry. A run that finds anything outside the expected list stops and is recorded as an incident.

This is an inventory check over names, not proof that nothing else was created in the account, and it depends on UNCONFIRMED AWS behaviour (changeset in `REVIEW_IN_PROGRESS` creates no resources, deleting that stack works).

**Checked by:** Script and Human (the user runs the read-only inventory commands in B0, B4 and the cleanup verification, and reports names only).

**Validates: Requirements 1.1, 1.3, 8.3, 8.7, 11.1, 11.7**

## Error Handling

Deployment failures are mostly CloudFormation events. The rule (Requirement 9.9): read the failing event, explain it in plain words, never retry in a way that makes a second stack or leaves resources that charge, and ask before changing the Backend or the template.

| Symptom | Likely cause | What to do |
|---|---|---|
| Stack in `ROLLBACK_COMPLETE` after a failed first deploy | The create failed and rolled back; CloudFormation will not update a stack in this state | Read the failing event (`aws cloudformation describe-stack-events --stack-name floppygram --query 'StackEvents[?contains(ResourceStatus,\`FAILED\`)].[LogicalResourceId,ResourceStatusReason]'`), fix the cause, delete the stack, then run `sam deploy --guided` again (the secret is pasted again) |
| Changeset rejects the runtime | `nodejs24.x` not available in the account or region | Report. Propose `nodejs22.x` with approval |
| "Access denied" or "not authorized" creating IAM roles or buckets | The sign-in's permission set is too narrow | Widen the permission set (Open Question 5) and sign in again |
| Share dialog says "Something went wrong" on production while everything else works | The Lambda has an empty or short secret (first deploy done without the secret being supplied); the sharing routes fail closed with 500 | Supply a secret by the approved technique (the guided prompt if the masking test verified it, otherwise another technique verified and approved under Open Question 14), verify check 5 |
| Browser shows a CORS error from the API | `AllowedOrigin` has a trailing slash, a path or the wrong address; or the site is on a preview address | Compare the browser's origin with the stack parameter. Fix with `sam deploy --parameter-overrides AllowedOrigin=<origin>` |
| Photo upload fails in the browser with a CORS error on the S3 request | The S3 rule still has the placeholder or a different origin; or a bucket in another region answering with a temporary redirect | Check the rule against V-4. Keep the bucket in `us-east-2`, the same region as the stack (Region update 2026-12-01) |
| Reload on a client route shows a plain-text `Not Found` on Amplify | `spa_fallback` missing from `frontend/amplify.jsonc`, the file is not at the app root, or the last segment of the route has a dot | Fix `amplify.jsonc` and redeploy (takes effect on the next deploy). Check Property 5 |
| Amplify `deploy` fails or prints `did not answer within 60s` | Build error, wrong root directory, or the address is still reaching edge locations (up to a minute) | Read the build log (`aws amplifygen3 logs get --log-type build -d <id>`), do not tell the user the site works until it is read. Apply the switch criterion in Finding 15 if it persists |
| Pages on the Amplify `preview` address show CORS errors | The API and S3 allow only the production origin (intended) | Not an error. Test journeys on the production address |
| Reload on a client route shows a Vercel 404 (fallback only) | `vercel.json` is not in the project root (`frontend`) | Move or fix it. Check Property 5 |
| `sam delete` or `delete-stack` fails on the bucket | The bucket still holds objects | Empty it first (Teardown step 1) |
| API Gateway rejects a request before the Lambda runs (no throttling is configured, so this is unexpected) | A limit or a gateway-level error carries no CORS header, so the browser reports a plain network error | Look at the response in `curl`, not the browser. Throttling was not enabled (Decision 3), so this is a different problem |
| A real-AWS check fails | S3 or IAM behaves differently from MinIO | Explain in plain words, record the failure, propose a fix and wait for approval (Requirement 10.12). For V-6 specifically, see the presigned POST fallback question |
| `sam deploy` shows "no changes" | The template and code did not change | Not an error; use `--no-fail-on-empty-changeset` in scripts if needed |

Frontend behaviour for failures is unchanged from Phases 4 and 5. Phase 6 adds no new user-visible error code.

## Testing Strategy

No large new test suite (Requirement 14.3). Phase 6 reuses the existing tools, adds a handful of scripts, and relies on the real browser and the real stack for what jsdom and MinIO cannot show.

### Dual approach

- **Unit and component tests (existing, 382 backend and 562 frontend at the last run).** Run `npm run typecheck`, `npm test` and `npm run build` in each touched package at the end of every step that changes code (Requirement 14.2). Add a test only when a fix needs one: a markup, focus or announcement change gets an updated or new test with an axe check for that screen and a keyboard check for any changed flow (Requirements 3.9, 14.4). The favicon needs no unit test.
- **Property-based tests.** None added. The correctness section above explains why. The existing `fast-check` properties from Phases 2 to 5 keep running unchanged.
- **Scripts.** Existing: `phase2-journey.sh`, `phase3-journey.sh`, `phase5-journey.sh`, `check-cors.sh`. New, pending approval (Open Question 9): `check-aws.sh` (V-1 to V-4, V-6, P5, P8), `check-logs-aws.sh` (P3), and optionally `seed-demo-disk.sh`. The existing journey scripts already keep tokens and signed URLs in shell variables and hand them to `curl` through stdin, and the new scripts follow the same pattern. `check-cors.sh` and `check-upload-enforcement.mjs` are tied to MinIO, so the AWS equivalents are new checks and the old ones stay for the local stack.
- **Browser.** The chrome-devtools MCP drives the deployed site: reduced motion, 320 px and phone widths, zoom emulation, console, network (no token in any S3 URL, no `Referer` carrying a share link), the photo upload (V-5), and the full smoke journey (Requirement 13.1, 13.2).
- **Human only.** The Prompt masking test (Stage A, and Stage B only after its preconditions G1 to G6 are recorded) and the full exposure checks of any candidate fallback you choose, reported as pass, fail or inconclusive only. The read-only inventory and cleanup commands of Stage B are run by you and report names only. VoiceOver, listening to sound, a real Cmd-plus zoom if the emulation is unconvincing, the AWS console steps, and signing in.

### Where results go

`docs/phase6-smoke-results.md` records every check as pass, fail or not run with a one-line observation and no tokens, share links, signed URLs, account numbers or secrets. The journal records decisions, findings, what was and was not verified, and takeaways. Counts of tests are recorded as found at the start of Step 1 (Requirement 2.4). Any existing test expectation changed by a fix is listed with its reason (Requirement 2.5).

### Environment rules

Local checks reuse the services already running on 8000, 9000, 9001, 3000 and 5173 and never start SAM Local or Vite from the assistant. DynamoDB Local must run with `-sharedDb -inMemory`. `sam build`, `sam deploy` and Stage A run in your terminal, and you paste back only sanitized output (Requirement 1.4). Hosting update 2026-12-01: the assistant runs other AWS calls itself under the rules in "Who runs what" (read-only freely, mutating after saying what changes, production deploys, deletes, IAM and anything that costs money only after your yes).

## Delivery Steps

Each step ends with the checks listed, a `git status` and `git diff --staged` review, a commit with files staged by name, and a stop for your approval. The AWS steps (5 to 7) include your terminal work. Commits never include `.env*` secrets, `backend/env.json`, tokens or signed URLs.

| Step | Work | Checks that end the step | Checkpoint |
|---|---|---|---|
| **1. Baseline and gaps** | Run the Baseline_Check in both packages. Record counts as found. Confirm `frontend/dist` holds no token or key shape. Record carried-gap decisions (signature dropped, throttling skipped). | `npm run typecheck`, `npm test`, `npm run build` pass. Property 1 over `dist`. | Approve, then Step 2. |
| **2. Accessibility** | Contrast pass in a real browser, 200% zoom emulation, focus ring on paper. Fix findings. Update the checklist status line. You run the VoiceOver pass (Question 11) in parallel or later. | Updated tests and axe on any changed screen. Results in `docs/phase6-smoke-results.md`. VoiceOver boxes ticked only after a person runs them. | Approve. |
| **3. Motion, sound, favicon** | Reduced-motion check on the screens in the inventory, audio gating, mute persistence. You listen. Add the favicon. | Property 6 and 7 checks. Console clean. Tests and build. | Approve. |
| **4. Security review (repo) and first local rehearsal** | Run S-1 to S-4, S-8, S-9, S-11 and the repository scans (Property 1). Write the local runbook and run a first full rehearsal on the local stack. | Findings recorded. Any fix tested. Runbook rehearsed once. | Approve. **Before Step 5 can start, you set D1, D2 and D3** (or choose how they will be set). |
| **5. AWS readiness and prepared files** | **Does not begin until D1, D2 and D3 are set (Question 2).** Run **Prompt masking test Stage A** (offline, Question 13) early in this step. Account facts, sign-in, AWS CLI install (Question 8), the Budget cost alert (Open Question 15), the Amplify app name chosen, `frontend/amplify.jsonc` written, `app get` run, the Amplify environment role approved and the app created, a preview deploy as the build check, and the git history scan. Once the account is ready **and the billing alarm exists (or you explicitly accept the risk, which is your own decision and is not recommended)**, record preconditions G1 to G6, then run **Stage B** only if all are verified and you gave explicit approval to run the AWS-touching test, clean up per the plan, and record the verdict. If any precondition is not verified, Stage B is not run and the verdict is "not verified". Stage A and Stage B are approved separately, and approving one does not approve the other. If the verdict is not "Primary technique verified", Step 6 stays blocked and the Open Question 14 decision rule applies (verify another approach, or your own explicit requirements change; none is approved). Run the full exposure checks of any candidate you choose. **Write the teardown instructions into `README.md` and wait for your approval.** After approval: edit `template.yaml` (S3 CORS), `frontend/amplify.jsonc` (no `vercel.json` unless the fallback is used), `frontend/.env.production` is prepared in Step 6 when the API address exists. `sam validate --lint` and `sam build`. | Cost alert confirmed (Budget email subscription accepted), Amplify preview build and SPA fallback checked. Teardown README approved. **Masking test verdict recorded (gate for Step 6), with Stage B preconditions and cleanup recorded if it ran, and, if the verdict is not "Primary technique verified", the Open Question 14 outcome recorded (Step 6 blocked, or a verified alternative, or your own explicit requirements change).** Runtime check. `sam validate --lint` and `sam build` pass. | **Checkpoint A.** Approve. Switch criterion checked (Finding 15). The D1 clock runs against the dates you set before this step. |
| **6. First deploy** | **Precondition (check 0): a technique verified to satisfy Requirement 7.3 (all required exposure checks passed, recorded as pass or fail) and approved by you under Question 1, or your own explicit, recorded requirements change under Question 14 option C (none is approved today). If neither holds, Step 6 and every later step that needs the deployed stack stay blocked and the local demo (Decision 1C) continues as the plan.** `sam deploy --guided` (primary) or the verified technique you approved, verify checks 1 to 5 and 9, read `ApiUrl`, create `frontend/.env.production`, read the production Amplify address, deploy the frontend to Amplify production only after your yes, confirm the site opens the app and a creator can create a disk. Re-check the teardown text against the real resources. Write the Phase 1 9.1 and 9.2 results. | Checks 1 to 6. `GET /health` is 200 with the right shape, `/unknown-path` is 404. Property 5 passes. | **D1.** Approve, or invoke the cutoff rule. |
| **7. Real-AWS verification and lock-down** | The matrix V-1 to V-15, including the browser photo upload and the log hygiene check. Fix or record each failure. Then remove the localhost line from the S3 rule, redeploy and repeat V-16. Record Phase 1 10.1 and 10.2. | Every row pass, fail or not run. Properties 3, 4, 8 and 9. Journal and README limitation lines updated. | **D2.** Approve. |
| **8. Mobile check** | Recipient flow at 360, 390 and 430 pixels on production. List problems. You approve each small fix. | Axe on changed screens, tests, build, redeploy of the frontend if fixed. | Approve. |
| **9. Final smoke, Demo disk, recording** | Full browser journey on production (create, personalize, add photo, letter and link, save, share, open the link in a separate context, walk the recipient flow, Keep this, link off, new link, preview, delete). Reduced motion, 320 px, console clean, no token in S3 URLs, no share link in `Referer`. Prepare the Demo disk and spare link, write the Demo script for the length you give, record a passing run, rehearse the local fallback. Delete test disks. | `docs/phase6-smoke-results.md` complete. Recording made. Fallback rung 4 rehearsed. | **D3.** Approve. |
| **10. Finalize** | README: production environment, deploy commands, parameter names, teardown, verified-on-AWS list, known limits (no throttling, signature dropped, secret visible to account readers, URL lifetimes). Journal entry. Re-read the residue register and the Teardown text, and confirm the Teardown still lists removing `aws-sam-cli-managed-default` (all versions and delete markers first, after the shared-use check) as a separate step from deleting `floppygram`. Tick Phase 1 task 11 if its checks passed. Final read of every claim against its result (Property 10). | `npm run typecheck`, `npm test`, `npm run build` pass. README claims match recorded results. | Approve, then submit. |

## Requirements Traceability

| Requirement | Covered by |
|---|---|
| 1 Working agreement | "Decisions", Delivery Steps header, Environment rules, "Data Models" (what each file may hold), Stage B approval gates G1 to G6 |
| 2 Baseline check | Step 1, Testing Strategy, Property 1 over `dist` |
| 3 Accessibility review | "Accessibility review plan", Step 2, Property 6, Open Question 11 |
| 4 Animation and sound polish | "Motion and sound audit", Step 3, Properties 6 and 7 |
| 5 Carried gaps | "Carried gaps", "Favicon", Open Question 10 |
| 6 Security review | "Security review", "Log hygiene check", Properties 1, 3, 4, 5, 8 |
| 7 Production configuration | "Supplying the ShareTokenSecret" (including the Prompt masking test, Stage B bounds and cleanup, the 7.3 conformance table and the unverified candidate fallbacks), "Deploy flow", "Template change", "Amplify Hosting frontend configuration", Properties 2, 4, 8, 12 and 13, Open Questions 1, 7, 12, 13 and 14 (the 7.3 decision rule: deployment blocked unless a technique is verified or you explicitly approve a requirements change, none approved) |
| 8 Cost guardrails and readiness | "Cost guardrails and AWS account readiness", Step 5, Stage B billing-alarm precondition G3, Open Questions 5, 8 and 13, Properties 8 and 13 |
| 9 Deployment | "Deploy flow", "Order of work", "Amplify Hosting frontend configuration", "Who runs what", Step 6, Property 5 |
| 10 Real AWS verification | "Real-AWS verification" matrix, Step 7, Properties 4, 8 and 9 |
| 11 Teardown | "Teardown" (including the separate lifecycle and versioned bucket of `aws-sam-cli-managed-default`, and the shared-use check), Stage B cleanup plan and residue register, Step 5 and Step 6 re-check, Step 10, Properties 11 and 13 |
| 12 Mobile | "Mobile check", Step 8 |
| 13 Smoke test and demo | "Demo", "Cutoff rule and local fallback", Step 9, Open Questions 3, 4 and 9 |
| 14 Delivery steps and testing | "Delivery Steps", "Testing Strategy" |
| 15 Documentation accuracy | "Phase 1 tasks absorbed", "Data Models" (new documents), Step 10, Property 10 |

## Findings, Risks and Items Needing Approval

### Findings from reading the code and tools

1. **Whether the guided prompt hides what you type or paste is UNVERIFIED.** The 1.174.1 source suggests the prompt for a `NoEcho` parameter is masked and that such values are skipped when `samconfig.toml` is written and replaced by `*****` in the summary. That is source reading, which shows intent and does not replace a test. AWS documentation describes the prompts and does not state it. The exact flow (guided first deploy, a `NoEcho` parameter, your terminal, a pasted value) has not been run. The Prompt masking test decides, and the fallback applies if it fails or is inconclusive. Separately, and regardless of the test, `NoEcho` masks the parameter in CloudFormation output only. CloudFormation stores it and the Lambda holds it, so a principal with enough permission may read it. The mitigation is limiting access.
2. **The first deploy must supply the secret.** A plain `sam deploy` as the first deploy leaves the secret empty, because `UsePreviousValue` is dropped on create. The Lambda fails closed (500), which is safe but confusing.
3. **Later plain deploys should keep the secret.** The source shows SAM sending `UsePreviousValue` for every parameter not in the overrides, which would make the technique usable for redeploys. UNVERIFIED for this stack until the second deploy and check 5.
4a. **The guided flow calls AWS before it writes `samconfig.toml` and before it asks to confirm the changeset.** `manage_stack` creates the managed stack, and the changeset exists before "Deploy this changeset?" is asked (source ordering, unconfirmed by running it). Answering "N" therefore does not avoid AWS resources, so the offline part of the masking test stops with Ctrl-C at the prompt and cannot check the `samconfig.toml` write. That check needs Stage B, which touches AWS.
4b. **Stage B can create a real, persistent stack with no prompt.** Under `--guided`, `manage_stack` creates and executes the `aws-sam-cli-managed-default` stack (an S3 bucket with `aws:kms` encryption and versioning, plus a bucket policy) if it is absent (`lib/utils/managed_cloudformation_stack.py`, `_create_stack`). The guided flow cannot use any other artifact bucket. The test template is therefore a single `WaitConditionHandle` that is never created, and the managed stack is recorded as an intended leftover to remove at Teardown. Source reading only, UNCONFIRMED at runtime.
4c. **The confirmation prompt can be skipped by one answer.** If "Confirm changes before deploy" is answered no, the changeset executes with no further prompt (`deploy_context.py`, `deploy`). The Stage B hard rules require `y` there, `N` at "Deploy this changeset?", and recommend `--no-execute-changeset` (UNCONFIRMED with `--guided`) as a mechanical guard. An earlier version of this design dismissed that flag, which was wrong.
4d. **No option is verified to meet Requirement 7.3.** The primary technique is unverified until Stage A and Stage B run. F2 has four open parts (`--config-file` replace-or-merge, delivery to the `NoEcho` parameter, creation and backup exposure, and any write to `samconfig.toml` or output). F1 fails the terminal-output clause. F3a conflicts with 7.1 as written. F4 changes 7.1 and needs a Backend and template change. If the primary is not verified, deployment stays blocked under the Open Question 14 decision rule. This design assumes no waiver and no requirements change, and none is approved.
4e. **F2 would also need a hand-written deploy settings file** (`stack_name`, `region`, `capabilities`, `resolve_s3`, `confirm_changeset`), because `--config-file` replaces `backend/samconfig.toml` for that run (source reading). Editing `backend/samconfig.toml` itself is a `backend/` change and needs approval.
4f. **Stage B cleanup has a persistent part.** A bucket that is versioned keeps old versions and delete markers, so removing the test object means deleting versions, not just the key. The managed stack has its own lifecycle, may be shared with other SAM projects in the same account and region, and is not deleted by the test cleanup. The 60-minute limit on the test is a time box you and the assistant observe. AWS does not delete the test stack, changeset, template object or managed stack after any time, so anything left behind stays and may keep costing money until cleanup removes it.
4. **Guided deploy forces a typed value for the `S3SecretAccessKey` parameter.** It is a local-only parameter. Typing a throwaway word is harmless because the Lambda ignores it when `S3_ENDPOINT` is empty (Question 12).
5. **Rotation does not revoke old links.** The stored hash still matches tokens that were issued under the old secret. Anyone who has the old secret and a disk id can rebuild that disk's old link until the creator chooses "Make a new link". Out of scope to change in Phase 6.
6. **`resolve_s3` creates a second stack, `aws-sam-cli-managed-default`.** It holds the artifact bucket and is not removed by deleting `floppygram`. The teardown covers it.
7. **S3 CORS is hardcoded and holds a placeholder.** Uploads from production would be refused until it is fixed. API and Lambda CORS already follow `AllowedOrigin`.
8. **The two origins create an ordering loop** (backend needs the site address, site needs the API address). Solved by choosing the Amplify app name first and reading the production address from `app get` or the CLI output (Hosting update 2026-12-01; the Vercel fallback solves it by creating the project first).
9. **`check-cors.sh`, `check-upload-enforcement.mjs` and part of `phase3-journey.sh` are MinIO or DynamoDB-Local specific.** The AWS checks need their own commands or small script options.
10. **CloudWatch billing alarms exist only in `us-east-1`** and only after "Receive CloudWatch billing alerts" is on. **Region update 2026-12-01:** this account's home region is `us-east-2`, so whether it can create that alarm is **UNVERIFIED** (Finding 14). An unconfirmed SNS email sends nothing.
11. **The repository has no git remote.** The hackathon needs a public GitHub repository named `kiroween-2026`. Amplify deploys do not need it (the CLI uploads the local source), and the Vercel fallback's Git integration would. The history is scanned for secret-shaped strings before the first push (Question 6, Finding 16).
12. **The throttling decision means no per-visitor limit.** The billing alarm and the per-identity limits (50 disks, 50 MB) are the only brakes. Recorded as a known limit.
13. **Stale text found and left alone.** The Phase 1 tasks 9.2 text assumes localhost as the origin and `--parameter-overrides` for it. The brief addendum still mentions `react-rnd`. Per Requirement 15.4 and 1.11, steering and the brief are not edited without asking. The Phase 1 task annotation is part of Decision 9A.
14. **Region update 2026-12-01: the deploy region is `us-east-2`, and the billing alert is unverified.** The assistant first recommended `us-east-1` before knowing the account's home region. The CLI prompt caught it: the account (new AWS experience) is limited to its home region, `us-east-2`, and regional services elsewhere are denied. The user approved the move. Consequences: (a) every deploy, bucket, test-stack, script, log-check and teardown mention now says `us-east-2`; (b) `backend/samconfig.toml` still says `us-east-1` until the user approves the one-line change (tell-first, task 11.2); (c) **it is not verified that this account can create the CloudWatch `EstimatedCharges` alarm in `us-east-1`**, so the AWS Budgets email alert (global) is the primary route if it cannot; this gates Stage B (G3) and the first deploy; (d) `requirements.md` still contains `us-east-1` wording, left for the user to approve.
15. **Hosting update 2026-12-01: frontend hosting moves to AWS Amplify Hosting Gen 3, with Vercel as the documented fallback.** Facts come from the `aws-amplify` skill references and no Amplify deploy has been run here, except `aws amplifygen3 app list` (credentials work, no apps, Amplify is available in `us-east-2`). **UNVERIFIED items:** (a) Amplify cost behaviour on this account's free plan (the skill gives no price and says to quote the pricing page; no claim is made, and the Budget is the safety net); (b) whether a stable production address is available before any production deploy exists (if not, one placeholder production deploy is needed, with the user's yes); (c) the exact teardown result: `app delete` is documented to remove the app, its environments, deployments and each environment role the CLI created, but leftover roles and the `/aws/amplifygen3/<app>/...` log groups must be checked and removed (the skill says `app delete` leaves log groups, and for a custom-role case it also says the CLI's `PowerUserAccess` roles may stay); (d) how `deploy` run from `frontend/` treats the parent git repository (root directory handling); (e) which of `create` or `deploy` creates the environment roles and what they are named; (f) which AWS calls the MCP can run directly and which need the local CLI. **Switch criterion to the Vercel fallback:** if the Amplify preview build or the SPA fallback is not working by about **2026-12-02 12:00 pm ET**, or the production address cannot be obtained without extra approvals, go back to Vercel (the plan text is kept under "Fallback: Vercel"). Switching back would restore the header only as a bonus (it is not required any more) and would need the GitHub push or the Vercel CLI. The Amplify CLI also sends anonymous telemetry on first use (command name, duration, region, a random install ID; no files or credentials); the user may opt out with `aws amplifygen3 telemetry disable`.
16. **Hosting update 2026-12-01: the git history needs a secret scan before the first public push.** `.gitignore` covers `backend/env.json`, `.env.local`, `.aws-sam`, `node_modules` and `dist` but not other `.env*` names, and `samconfig.toml` and two `frontend/.env.*` files are tracked on purpose. The scan is a pattern check over the whole history (counts and commit ids only) and not proof. A public push cannot be taken back, so it waits for the user's yes.

### Changes that need the tell-first-then-approve step before they are made

| Change | Why it needs approval |
|---|---|
| `backend/template.yaml`: S3 CORS (Step 5), then removing the localhost line (end of Step 7) | Template change (Requirement 1.2) |
| Any Backend change a real-AWS check might call for (for example presigned POST, narrowing the log permission, an all-links invalidation) | Backend change (Requirement 1.2) |
| New files `frontend/amplify.jsonc` (frontend config), `frontend/.env.production`, `frontend/public/favicon.svg`, `docs/demo-runbook.md`, `docs/phase6-smoke-results.md` | New files, no dependency |
| New scripts `check-aws.sh`, `check-logs-aws.sh`, optional `seed-demo-disk.sh` | Open Question 9 |
| The AWS CLI | A new local tool (Question 8) |
| Editing the Phase 1 tasks file | Decision 9A, and only as each check passes |
| The ShareTokenSecret technique (Open Question 1), as a proposal conditional on the Prompt masking test. **No fallback is approved or recommended.** F2 is a candidate, UNVERIFIED | Must be approved before any deploy task uses it (Requirement 7.3) |
| The unresolved Requirement 7.3 decision (Open Question 14) | Yours alone. Requirement 7.3 stays as written and no change is approved. If no technique is verified, deployment stays blocked. Any change to `requirements.md` is yours to approve explicitly after reviewing its exposure, and this design writes none |
| Running the Prompt masking test, Stage A (Open Question 13) | Needs a stand-in template and a throwaway directory outside the repository. No AWS contact. **A recorded verdict is a gate before the first real `sam deploy`** |
| Stage B, the AWS-touching test (Open Question 13), **a separate explicit approval** | Hard stop unless G1 to G6 are verified and recorded: template resource list approved, stack name and region fixed, billing alarm exists or the risk accepted by you, cleanup commands reviewed, explicit approval, AWS CLI approved and sign-in working. May create the persistent `aws-sam-cli-managed-default` stack. Needs the AWS CLI (Question 8) |
| Using a candidate fallback (F2 or F3) if the test does not verify the primary (config file outside the repository, a deploy settings file, AWS CLI for F3b) | New file outside the repository, no dependency, and an edit or new file under `backend/` for F2's settings. Must pass all its exposure checks first (dummy test offline and F2-7 on AWS), and a pass does not by itself settle Open Question 14 if it still conflicts with 7.1 |
| The teardown README text | Approved before the first deploy (Decision 8, approved) |
| Creating the Amplify environment role (new IAM, `PowerUserAccess`) and the Amplify app (`create`) | New IAM, needs the user's yes (Open Question 6) |
| Any `aws amplifygen3 deploy -e production`, any delete, and the first public push to GitHub | The user's explicit yes (Decision 2A amended) |
| The AWS Budget (limit and email) | Open Question 15 |
| Cutoff dates D1, D2, D3 (Open Question 2) | Set before Step 5 begins |
| Any dependency, AWS service or paid resource | Requirement 1.1. None is planned. |

No new runtime or development dependency and no new AWS service is introduced by this design. The masking test and any candidate fallback add only throwaway or owner-only files outside the repository, which need the approvals above. Stage B may create the SAM-managed bootstrap stack and bucket, which the real deploy would create anyway and which Teardown already removes.
