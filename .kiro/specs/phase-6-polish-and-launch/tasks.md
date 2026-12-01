# Implementation Plan: Phase 6 Polish and Launch

> **Region update 2026-12-01 (user-approved).** The account's home region is **us-east-2 (Ohio)** (new AWS experience; services outside the home region are denied; see docs.aws.amazon.com/accounts/latest/reference/project-regions.html). The plan moved from `us-east-1` to `us-east-2`: stack, bucket, Stage B test stack `fgtest-maskprobe-<YYYYMMDD>`, managed SAM stack, helper scripts, log checks and teardown all use `us-east-2`. Sign-in is `aws login` (browser flow, account owner, profile `kiro-agent`). The **billing alarm is UNVERIFIED**: CloudWatch billing metrics exist only in `us-east-1` and it is not known whether this account can use that region, so task 9.6 first checks that and falls back to AWS Budgets. This gates G3. `backend/samconfig.toml` still says `us-east-1` until the user approves a one-line change (tell-first step in task 11.2). Changes for this update are marked "Region update".

> **Hosting update 2026-12-01 (user-approved).** The frontend moves from Vercel to **AWS Amplify Hosting Gen 3** (`aws amplifygen3`), "try and do all of it on AWS". **Vercel stays the documented fallback**: its plan text is kept in design.md under "Fallback: Vercel" and the switch criterion is in design.md Finding 15 (if the Amplify preview build or the SPA fallback is not working by about 2026-12-02 12:00 pm ET, or the production address cannot be obtained without extra approvals, go back to Vercel). Also approved: the HTTP `Referrer-Policy` header requirement is dropped (Amplify cannot set response headers on a plain static site; the meta tag stays; the secret is in the URL fragment, which browsers never send in `Referer`); one line of `tech-conventions.md` changes the frontend host; the assistant now has MCP access to this sandbox account (rules below, "The assistant and AWS"); and cost limits use AWS Budgets (task 9.6). The user's expected bonus credits are **not relied on** for any decision. Changes for this update are marked "Hosting update".

## Overview

This plan follows the Delivery Steps (1 to 10) in design.md, which the user approved as a document. Approving the design did not answer its Open Questions 1 to 15 or confirm its "Proposed, to be confirmed" decisions (1C, 3, 4A, 5, 6B, 7A, 9A; 2A was amended and approved on 2026-12-01). Each of them is a **confirmation gate** task below. A gate task asks the user, states the design's options and recommendation, and waits. No task that a gate guards starts until the gate is answered, and no task assumes an answer.

Phase 6 adds no product features. It reviews and polishes on the local stack (Steps 1 to 4), prepares and approves the deployment (Step 5), deploys (Step 6), verifies on real AWS (Step 7), checks mobile (Step 8), runs the final smoke test and demo preparation (Step 9) and finalizes the documents (Step 10). The actual Teardown is a separate gated task at the end and is not run by default.

**Requirement 7.3 stays intact.** No waiver is assumed. No technique counts as compliant until every required exposure check has passed and the result is recorded. **Step 6 and every task that needs the deployed stack (Steps 6 to 9 deployed parts, and Step 10 deployed claims) stay blocked** unless (a) a technique is verified and the user approves it (Q1), or (b) the user explicitly approves a requirements change under Q14. While blocked, local-demo preparation continues (Decision 1C).

This tasks.md changes nothing by itself. Implementation happens only when the user starts each task.

## Rules that apply to every task

- **Ask before backend or template changes.** Before any change to code under `backend/` or to `backend/template.yaml`, tell the user in plain words what changes and why, explain any AWS concept it uses (the user is new to backend and AWS work), and wait for approval. Requirements 1.2.
- **No new dependency, tool or AWS service without asking.** Tell the user what it is, why it is needed and what it costs, and wait. Requirement 1.1. Local tools (such as the AWS CLI) are asked about separately (Q8).
- **No secrets anywhere.** Never log, print, persist, screenshot, commit or place in a URL: a Management_Token, a Sharing_Token, a Share_Link, the ShareTokenSecret, a Signed_Download_URL, note text, a link's URL or label, file contents, an AWS access key or a session token. The real ShareTokenSecret is never used in any test, never typed in chat, never read or seen by the assistant. Tests use a disposable dummy that has nothing to do with the real secret. Requirements 1.3, 7.2.
- **Commits.** At each checkpoint run `git status` and `git diff --staged`, stage files by name only (never `git add -A` or `git add .`), and check that nothing sensitive is staged (no `.env*` with secrets, `backend/env.json`, tokens, `samconfig.toml` secrets, signed URLs, `node_modules`, `.aws-sam`, build output, AWS credentials). Commit at meaningful milestones with a clear message. Requirement 1.6.
- **Ports.** Before running anything that needs the local stack, check ports 8000 (DynamoDB Local, must run with `-sharedDb -inMemory` as `README.md` says), 9000 and 9001 (MinIO), 3000 (SAM Local) and 5173 (Vite), for example `lsof -nP -iTCP:8000 -sTCP:LISTEN`, and reuse what is running. Requirement 1.4, 1.5.
- **The user starts long-running servers.** The assistant never starts SAM Local or Vite. If one is missing, give the user the exact command from `README.md` and wait. Short-lived commands (`npm run typecheck`, `npm test`, `npm run build`, journey scripts against a running stack) are fine to run.
- **The assistant and AWS (Decision 2A, amended and approved 2026-12-01).** The `aws-mcp` MCP server is connected (profile `kiro-agent`) and the user gave the assistant full AWS access in this personal sandbox account (it closes in six months). (a) **Read-only AWS calls:** the assistant runs them freely, with calls and filters that return only names, counts and booleans. (b) **Mutating AWS calls and `aws amplifygen3` commands:** the assistant may run them itself, but must say first what a step creates, changes or deletes. (c) **Wait for the user's yes:** `aws amplifygen3 deploy -e production`, any delete, IAM role creation (including the Amplify environment role) and anything that costs money. A request is not a yes. (d) **Stays in the user's own terminal:** `sam build` and `sam deploy` (the SAM CLI is not available through the MCP), supplying the ShareTokenSecret, and **Stage A**. The secret-supply technique, the Stage A and Stage B gates (G1 to G6), Q14 and Requirement 7.3 are **unchanged**. (e) **Never read, print or log:** the ShareTokenSecret, stack parameter values for it, Lambda environment values, account numbers, credentials or signed URLs. Never run `get-function-configuration` or `describe-stacks` without a `--query` that returns only a name, a count or a boolean. Where later tasks say "the user runs" or "have the user report" for a read-only AWS check, the assistant may run it itself under (a), except `sam` commands, Stage A and anything under (c) and (d).
- **Magic Patterns is read-only.** Never call a write tool of the `magic-patterns` MCP. Requirement 1.10.
- **Steering is settled.** Ask before editing anything in `.kiro/steering/`. Requirement 1.11.
- **Accessibility is non-negotiable.** Any interface change keeps keyboard access, a reduced-motion version of every motion, live-region announcements for status and errors, visible focus and WCAG 2.2 AA contrast. A fix that changes markup, focus or announcements gets an updated or new test, including an axe check with no serious or critical violations, in the same task. Requirements 1.9, 3.9.
- **Every code-changing task ends with** `npm run typecheck`, `npm test` and `npm run build` in each touched package (`backend/` and `frontend/`), with the result reported before the task is marked done. Requirement 14.2.
- **Stop for approval** after each checkpoint and between steps. Requirement 1.7.
- **MVP-sized.** No large new test suites, no deferred features, no stretch goals. Requirements 1.12, 14.3.
- **Phase 1 tasks 9.1, 9.2, 10.1, 10.2 and 11** are ticked in `.kiro/specs/phase-1-technical-foundation/tasks.md` only if the user confirms absorbing them (design Decision 9A, still proposed, gated in task 11.7) and only when each check has actually passed. Requirement 15.3.
- **Record honestly.** Every check is recorded as pass, fail or not run in `docs/phase6-smoke-results.md` (new file) and decisions and findings in `docs/build-journal.md`, with no secret values and no account numbers. Nothing is claimed as verified until its check passes. Property 10.
- **Scans are pattern checks, not proof.** A scan for secret-shaped strings catches likely mistakes. It does not prove no secret exists anywhere (see Property 1).
- **Gates.** A gate task states its question, the design's options and the recommendation, then waits. The answer is recorded in `docs/build-journal.md`. If the user answers differently from the recommendation, adjust the guarded tasks before starting them.

## Tasks

- [x] 1. Step 1: Baseline check and carried gaps
  - [x] 1.1 Run the Baseline_Check and record the counts
    - In `backend/` and `frontend/` run `npm run typecheck`, `npm test` and `npm run build`. Record the test counts as found (the design reports 382 backend in 29 files and 562 frontend in 62 files at the last run; record what is actually found) and whether each build succeeded.
    - If a build fails, report it and fix it before any later step starts. Requirement 2.2.
    - Do not start any server for this task.
    - _Requirements: 2.1, 2.2, 2.4_
  - [x] 1.2 Pattern-scan the frontend build output
    - After a successful `frontend` build, scan `frontend/dist` for secret shapes: a 64-character hexadecimal string, `X-Amz-Signature`, `#s=` or `#t=` followed by 43 base64url characters, `AKIA` or `ASIA` followed by 16 characters, and the text `ShareTokenSecret`. Print file names only, never matched text. A hit is inspected by name. This is a pattern check, not proof (Property 1, S-11).
    - _Requirements: 2.3, 6.2_
  - [x] 1.3 Confirmation gate: carried gaps (Open Decision 5, proposed)
    - Ask the user to confirm each carried gap, with the design's recommendation. VoiceOver pass: already answered in task 3.1 (not run in Phase 6, by the user's choice). Letter signature in Caveat: **proposed dropped** (recommended; a trailing-line convention or a signature field would need a backend change). `npm run build`: run now (done in 1.1). Browser photo upload to S3: check on the deployed stack (Step 7, V-5). True 200% zoom and focus ring on paper panels: check in a real browser (Step 2). Favicon: add (gated again at Q10 in task 5.3). Throttling: **proposed skipped** (recommended; a stage-level limit could be added later only after checking what the browser shows on a gateway 429).
    - Wait for the answers. Record them in `docs/build-journal.md` and, for any gap deferred or dropped, in the README's known limitations when the README is finalized (task 19.2). Do not act on a gap the user did not choose to fix.
    - _Requirements: 5.1, 5.5, Open Decision 5_
  - [x] 1.4 Journal the baseline
    - Start the Phase 6 entry in `docs/build-journal.md`: test counts as found, build results, any existing test expectation changed (none expected) and the carried-gap answers. No tokens or secrets.
    - _Requirements: 2.1, 2.4, 2.5, 14.6_
  - [x] 1.5 Add the Phase 6 bullet to the README "How we used Kiro" section
    - Add one Phase 6 bullet under "Specs" in the "How we used Kiro" section of `README.md`. This is the only README edit in Step 1. Other README edits wait for their steps (teardown in Step 5, finalization in Step 10).
    - _Requirements: 1.8_

- [x] 2. Checkpoint - Step 1
  - Verify `npm run typecheck`, `npm test` and `npm run build` pass in both packages. Confirm the baseline entry and the gap answers are in `docs/build-journal.md`.
  - Run `git status` and `git diff --staged`, stage files by name only, check nothing sensitive is staged, and commit with a message such as "Phase 6: baseline check and README bullet".
  - Ensure all tests pass, ask the user if questions arise. Stop for the user's approval before Step 2.
  - _Requirements: 1.6, 1.7, 14.2, 14.5_

- [x] 3. Step 2: Accessibility review
  - [x] 3.1 Record the answered gate: VoiceOver timing (Q11) - ANSWERED, no question to ask
    - The user answered: "Let's not worry about testing with VO, but the other a11y checks can happen." The VoiceOver pass will **not** be run in Phase 6. Do not ask again. All other accessibility checks stay in scope: real-browser contrast pass, 200% zoom, focus rings on paper panels, axe, keyboard checks and reduced motion.
    - Record the answer in `docs/build-journal.md`, including that this departs from the requirements' VoiceOver_Pass (Requirement 3) by the user's choice. Do not edit `requirements.md`.
    - _Requirements: 3.1, 3.10, Open Question 11_
  - [x] 3.2 List what already has automated results
    - Read `docs/a11y-manual-checklist.md` (Phase 4 sections 0 to 4 and Phase 5 sections 5.0 to 5.9) and `docs/phase5-smoke-results.md`. List, for the user, each checklist item that already has a recorded automated result, so the user's time goes only to items that need a person. Do not re-run what Phase 5 already proved except the final production subset in Step 9.
    - _Requirements: 3.2_
  - [x] 3.3 Contrast pass in a real browser
    - Check ports first, reuse the running services, and ask the user to start any that are missing with the `README.md` commands. With the chrome-devtools MCP (axe color-contrast via `evaluate_script`, or the DevTools checker) check: the Share dialog (on, off, never saved, needs a new link, Make a new link confirmation), the recipient Sleeve, CRT, Desk, item dialog and Link unavailable screens on felt, walnut and slate, the Preview banner, and the small mono labels at reduced opacity. Record each result in `docs/phase6-smoke-results.md`.
    - jsdom axe cannot judge contrast, which is why this is a real-browser pass.
    - _Requirements: 3.6_
  - [x] 3.4 True 200% zoom check
    - Use the emulation the design describes (a 640 by 400 CSS pixel viewport at device scale factor 2, and a root font size of 200%) on the creator and recipient screens. Check no horizontal scroll, no clipped controls, scrollable dialogs and visible focus. If the emulation is unconvincing, ask the user to do a real Cmd-plus run on four screens. Record the result.
    - _Requirements: 3.8_
  - [x] 3.5 Focus ring on paper panels
    - Tab through the Share dialog, the item dialog, the editor panel and the shelf cards. Read the computed outline and ring with `evaluate_script`. Expect a visible ring at least 3:1 on cream (the ink ring on `.on-paper` panels). Record the result.
    - _Requirements: 3.8_
  - [x] 3.6 Fix what the passes found
    - For each failing pairing, zoom problem or focus problem: adjust the pairing (tokens in `frontend/src/index.css` or the component), add or update a test with an axe check in the same change, and record the change and its reason in `docs/build-journal.md`. If a fix needs a backend change, tell the user first (Requirement 1.2). Re-run the affected check and mark it passed only after the re-run passes.
    - End with `npm run typecheck`, `npm test` and `npm run build` in `frontend/`.
    - _Requirements: 3.4, 3.7, 3.9_
  - [x] 3.7 Update the checklist status line
    - Rewrite the stale status line at the top of `docs/a11y-manual-checklist.md` ("Every box below is unchecked") so it says honestly: which boxes were ticked by automation (axe, accessibility tree, live-region and keyboard checks), that the VoiceOver pass was **not run in Phase 6** by the user's choice, and that the VoiceOver boxes remain unchecked. Tick no box a person has not run. Do not state or imply that screen-reader testing happened.
    - _Requirements: 3.5, 3.10_
  - [x] 3.8 Record that the VoiceOver pass was not run (replaces the VoiceOver run task)
    - No VoiceOver session happens in Phase 6. Add a plain entry to `docs/build-journal.md` and a "not run" row in `docs/phase6-smoke-results.md`: VoiceOver not run, by the user's choice; screen-reader behavior is covered only by automated axe, accessibility-tree and live-region checks. No pass is claimed.
    - _Requirements: 3.10, 14.6_
  - [x] 3.9 Carry the VoiceOver statement into the README and claim review (replaces the VoiceOver fix task)
    - Make sure the README known limits (task 19.2) and the claim review (task 19.6) say the VoiceOver pass was not run and make no screen-reader testing claim. Nothing to fix in this task unless automation finds a problem, which is handled in 3.6.
    - _Requirements: 3.10, 15.2_

- [x] 4. Checkpoint - Step 2
  - Verify typecheck, tests and build in `frontend/` if code changed. Confirm `docs/phase6-smoke-results.md` and the checklist reflect only what was run. Journal the findings and fixes.
  - Run `git status` and `git diff --staged`, stage files by name only, check nothing sensitive is staged, and commit with a message such as "Phase 6: accessibility review".
  - Ensure all tests pass, ask the user if questions arise. Stop for approval before Step 3.
  - _Requirements: 1.6, 1.7, 14.2, 14.4, 14.5_

- [x] 5. Step 3: Motion, sound and favicon
  - [x] 5.1 Motion inventory and reduced-motion check in a real browser
    - List every animation (sleeve rise, disk slide, boot log and progress sweep, cursor blink, modal fades, hover and press movement, desk action fade) with its reduced-motion path from `index.css`, `CrtReadingView.tsx`, `ModalShell.tsx` and `DeskActions.tsx`. Emulate `prefers-reduced-motion: reduce` and run `document.getAnimations().length` on the Sleeve, CRT reading, Desk, item dialog, Share dialog and Link unavailable screens (expected 0). Record in `docs/phase6-smoke-results.md`. Property 6.
    - _Requirements: 4.1, 4.2, 4.6_
  - [x] 5.2 Sound inventory, audio gating and mute persistence
    - List the four sounds in `soundEngine.ts` and where each fires. In the browser confirm no audio context runs before the click on "Open it" or "Skip the intro", that the mute choice (`floppygram:muted`) survives a reload and applies before any sound, and that the control stays named "Mute sounds" with `aria-pressed`. Record. Property 7.
    - The audit and any fixes proceed with the existing sounds. Do not add any new animation or sound on your own. Replacement sounds only come through task 5.6.
    - _Requirements: 4.3, 4.4, 4.6, 4.7_
  - [x] 5.3 Confirmation gate: favicon artwork (Q10)
    - Ask the user to choose the favicon: (a) a small original floppy-disk icon as SVG in ink and mustard (recommended); (b) the Kiro ghost from `frontend/src/assets/kiro-ghost.svg` (on brand, but every tab would look like the Kiro Edition). Also confirm the favicon gap is being fixed at all (task 1.3). Wait.
    - _Requirements: 5.2, Open Question 10_
  - [x] 5.4 Add the favicon
    - Only after 5.3. Add `frontend/public/favicon.svg` and one `<link rel="icon" type="image/svg+xml" href="/favicon.svg" />` line in `frontend/index.html`. No dependency. Check that the console and network panel no longer show a `/favicon.ico` 404 on a page load. End with `npm run typecheck`, `npm test` and `npm run build` in `frontend/`.
    - _Requirements: 5.2_
  - [x] 5.5 User listens to the sounds
    - The assistant cannot hear. Give the user the list from 5.2 and ask them to step through it on the local stack: comfortable volume, no clipping, no repeats, silence when muted. Record each result as the user reports it, and report any sound that needs a decision. The same check is repeated on production in Step 9.
    - _Requirements: 4.5_
  - [x] 5.6 Confirmation gate: user-provided sound files (AWAITING USER FILES, not assumed)
    - The user said they may provide different sound effects later ("I can provide those when the time comes"). **No files exist yet and none are assumed.** Do nothing in this task until the user supplies files. If the user never does, leave it open and record "existing sounds kept" in the journal.
    - When files arrive, first tell the user in plain words what will change (which of the four sounds in `soundEngine.ts` are replaced, which files are added under the frontend assets, and that no dependency is added). Then check each file and report: format the browser plays, file size, duration, that it plays only after "Open it" or "Skip the intro" (no autoplay before the click), that it respects the persistent mute toggle (`floppygram:muted`) and the reduced-motion and mute rules, and any licence note the user supplies (record it in the journal, not guessed).
    - Ask for approval before adding any file to the repository. Only then add the files and wire them in, with the soundEngine tests updated. End with `npm run typecheck`, `npm test` and `npm run build` in `frontend/`, and ask the user to listen again.
    - _Requirements: 1.1, 4.3, 4.4, 4.5, 4.6, 4.7_

- [x] 6. Checkpoint - Step 3
  - Verify typecheck, tests and build in `frontend/`. Confirm Properties 6 and 7 results are recorded and the console is clean. Journal the findings.
  - Run `git status` and `git diff --staged`, stage files by name only, check nothing sensitive is staged, and commit with a message such as "Phase 6: motion and sound audit, favicon".
  - Ensure all tests pass, ask the user if questions arise. Stop for approval before Step 4.
  - _Requirements: 1.6, 1.7, 14.2, 14.5_

- [x] 7. Step 4: Security review (repository) and first local rehearsal
  - [x] 7.1 Token and log review in the code (S-1, S-2, S-3)
    - Search `frontend/src` for `localStorage`, `sessionStorage`, `document.cookie`, `console.` and URL building near tokens. Confirm the Sharing_Token is memory-only and `#s=` is left in the address bar by design, and state plainly where the Management_Token is stored. Search `backend/src` for every `console` call and confirm each writes only an error name and a fixed context label. Search `backend/scripts`, `docs`, `README.md` and `.kiro/specs` for token, signed-URL and secret shapes. Print file names and counts only. Record findings without secret values.
    - _Requirements: 6.1, 6.2, 6.3_
  - [x] 7.2 Lifetimes, IAM and input-validation review (S-4, S-8, S-9)
    - Read `fileConstants.ts` and confirm 15 minutes (upload), 5 minutes (preview) and 60 seconds (Keep this). Read the policies in `backend/template.yaml` and report whether anything is wider than needed, in particular the logs statement that covers every Lambda log group in the region. Change nothing. Confirm each route validates its input with the shared validators. Record the report.
    - _Requirements: 6.1, 6.5, 6.6, 6.9_
  - [x] 7.3 Repository pattern checks (Property 1)
    - Run, from the repository root, `git grep -l -E '[0-9A-Fa-f]{64}' -- . ':!*package-lock.json'` and the same shapes as in task 1.2 over tracked files, and check `git diff --staged` for them. Print file names only. State in the record that these are pattern checks, not proof.
    - _Requirements: 6.2, 7.4_
  - [x] 7.4 Fix real findings (tell first)
    - For each real finding in 7.1 to 7.3: if the fix is in `frontend/`, make it with a test and run typecheck, tests and build. If it needs a change under `backend/` or to `backend/template.yaml`, explain it in plain words, ask, and wait for approval before changing anything. Record each finding, fix and accepted risk in `docs/build-journal.md` (S-12 lists the accepted ones: the secret's exposure to account readers, no throttling, token control of a management identity).
    - _Requirements: 6.8, 6.9, 1.2_
  - [x] 7.5 Write the local demo runbook
    - Create `docs/demo-runbook.md`: the five services and their ports, the exact start commands from `README.md`, a pre-flight list (ports free or reused, `SHARE_TOKEN_SECRET` present in `backend/env.json` without printing it, table and bucket created), the warning that DynamoDB Local runs `-inMemory` so a restart erases every disk and link, and the manual clicks to rebuild a Demo disk. No tokens or links.
    - _Requirements: 13.6, Decision 1C_
  - [x] 7.6 First full rehearsal on the local stack
    - With the user's local stack running (check ports, ask the user to start anything missing), walk the whole local demo path once: create, add a photo, a letter and a link, save, share, open the link as a recipient, Keep this, link off. Record pass or fail. This is the last rung of the fallback ladder.
    - _Requirements: 13.6, Decision 1C_
  - [ ]* 7.7 Optional: `seed-demo-disk.sh` (gated by Q9, with a confirm first)
    - Ask the user about Q9 (helper scripts) for this script only: it recreates the local Demo disk after a DynamoDB Local restart, using HTTP calls only and no new dependency. Optional. If approved, add `backend/scripts/seed-demo-disk.sh` following the style of `phase5-journey.sh` (tokens in shell variables, never echoed). Tell the user first that it is a new file under `backend/`.
    - _Requirements: 13.6, Open Question 9_

- [x] 8. Checkpoint - Step 4
  - Verify typecheck, tests and build in every touched package. Confirm the security findings are in `docs/build-journal.md` and the rehearsal result is in `docs/phase6-smoke-results.md`.
  - Run `git status` and `git diff --staged`, stage files by name only, check nothing sensitive is staged, and commit with a message such as "Phase 6: security review, local runbook".
  - Ensure all tests pass, ask the user if questions arise. Stop for approval. Step 5 cannot begin until task 9.1 (cutoff dates) is answered.
  - _Requirements: 1.6, 1.7, 14.2, 14.5_

- [ ] 9. Step 5: AWS readiness, approvals, masking test and prepared files
  - [x] 9.1 Confirmation gate: cutoff dates D1, D2, D3 (Q2) and Decision 1C
    - Step 5 does not begin, and no cutoff clock runs, until the user answers. Ask the user to set three dates: D1 "first successful deploy by", D2 "real-AWS verification finished by", D3 "demo recording frozen by", or to say explicitly how and when they will be set. Also ask them to confirm Decision 1C (prepare the local demo in parallel while pursuing AWS, with a cutoff). Recommendation: leave a day or more between D1 and D2 and between D2 and D3. Do not invent dates. Record the answer.
    - _Requirements: Open Question 2, Decision 1C_
  - [x] 9.2 Confirmation gate: AWS account, region and sign-in (Q5) and Decision 2A
    - Ask: does an AWS account exist, when was it created (before or after July 15, 2025 decides the free-tier plan; do not assume eligibility), which region (**Region update 2026-12-01: answered, the home region is `us-east-2`**; the earlier `us-east-1` recommendation is withdrawn), and which sign-in will deploy (answered: `aws login` browser flow as the account owner, profile `kiro-agent` (renamed from floppygram on 2026-12-01), accepted for a short-lived personal sandbox; the IAM Identity Center user was offered and not chosen). Ask how broad the deploy permission is: (a) broad administrator on a personal sandbox (recommended for the sandbox) or (b) a custom narrow policy (tighter, but slow and a common cause of failed deploys). Explain that any identity that can read stack parameters or Lambda configuration may be able to obtain the ShareTokenSecret.
    - **Answers recorded 2026-12-01:** account created 2026-12-01 (new Free plan: $100 in credits at sign-up and up to $100 more for exploring; the plan ends after 6 months or when credits are used, whichever is first; it is not confirmed which of our services the Free plan restricts); home region `us-east-2`, approved by the user; sign-in via `aws login`, profile `kiro-agent`; Decision 2A confirmed (the user runs `sam` and AWS commands and never pastes credentials); `aws sts get-caller-identity --profile kiro-agent` succeeded (success only, no account number); AWS CLI 2.43.1 installed by the user.
    - Also confirm Decision 2A (**amended 2026-12-01**: the assistant may run read-only AWS calls freely and mutating AWS calls and `aws amplifygen3` commands after saying what they change; `sam` commands, Stage A and the secret stay in the user's terminal; see the rule above): If no account exists, tell the user which later tasks need it and which do not, and that the local demo is the fallback (Requirement 8.2). Do not start any deployment task without an account. Do not ask the user to paste any credential.
    - Record the free-tier facts relied on, with the date checked, in `docs/build-journal.md` (no account numbers).
    - _Requirements: 8.1, 8.2, 8.4, 8.6, Open Question 5_
  - [x] 9.3 Confirmation gate: install the AWS CLI (Q8)
    - The AWS CLI is not installed. Ask the user to approve installing it as a local tool (for example `brew install awscli`). It is needed for sign-in, billing checks, bucket emptying, log checks and the verification matrix. If declined, the same checks become manual console steps. The user installs it. Wait. Confirm with `aws --version` and, after sign-in, `aws sts get-caller-identity` (the user runs it and reports success only; do not paste the account number into any file).
    - _Requirements: 8.5, Open Question 8_
  - [x] 9.4 Confirmation gate: Amplify Hosting app name, GitHub repository and Amplify role (Q6, Hosting update 2026-12-01)
    - Ask, and record: (a) the **Amplify app name** (default `floppygram`; lowercase letters, digits, hyphens, at most 40 characters; it cannot be renamed and becomes `<app-name>.amplify.app`; the user chooses). (b) The user's **yes to creating the Amplify environment role** (new IAM with `PowerUserAccess`; the CLI creates it; it goes into teardown). (c) The **public GitHub repository** named `kiroween-2026` (hackathon requirement, no remote exists yet). A GitHub connection is optional and not needed for deploys because `aws amplifygen3 deploy` uploads the local source. The push itself is gated again in task 9.19. (d) Offer to turn off the anonymous CLI telemetry notice with `aws amplifygen3 telemetry disable` (the first run printed it; it sends command name, duration, region and a random install ID, no files or credentials). Optional.
    - Explain the address problem and the plan: the backend needs the frontend's production address for CORS, the frontend needs the API address, so the app name is chosen first and the production address (`https://<app-name>.amplify.app`) is read from `aws amplifygen3 app get` or the CLI output, never assumed. **UNVERIFIED:** whether it is shown before a production deploy exists. If not, one placeholder production deploy is needed, with the user's yes. Explain that the Amplify `preview` address cannot call the API (CORS allows only the production origin), which is intended. Remind the user that Vercel is the documented fallback and the switch criterion (design Finding 15).
    - _Requirements: 9.3, 7.8, Open Question 6, Decision 2A_
  - [x] 9.5 Confirmation gate: helper scripts (Q9)
    - Ask the user to approve two new scripts under `backend/scripts/`: `check-aws.sh` (CORS, bucket and stack-shape checks, V-1 to V-4, V-6) and `check-logs-aws.sh` (log hygiene that prints counts only). They call HTTP endpoints and read-only AWS commands and add no dependency. Recommended: approve both. (`seed-demo-disk.sh` was handled in 7.7.) Wait. If declined, the same checks are typed by hand from the design's matrix.
    - _Requirements: 1.1, Open Question 9_
  - [x] 9.6 Confirmation gate: AWS Budgets cost limit and alert email (Q15, Hosting update 2026-12-01)
    - Needs 9.2. This gates G3. Ask the user for the **monthly limit** and the **alert email address**. Recommendation (the numbers are a recommendation, not a decision): a monthly **cost budget of 10 USD** with email alerts at **50% and 80% of actual spend** and at **100% of forecasted spend**. State plainly that the user's expected bonus credits are **not relied on** for any decision. The Budgets API and CloudWatch `us-east-1` reads were verified to work (budget count 0, alarms 0), so Budgets is the primary route and the CloudWatch `EstimatedCharges` alarm (`floppygram-estimated-charges-5usd`, 5 USD, SNS topic with the user's email) is an **optional second net**: creating it is untested and it adds an SNS topic, so only create it if the user wants it.
    - After the user answers, the assistant may create the budget itself (a mutating call: say first that it creates a budget and email notifications and no billable resource; the first two budgets being free is UNVERIFIED for this account). Also ask the user to turn on Free Tier alerts and "Receive CloudWatch billing alerts" in Billing preferences (a console step the assistant explains). Confirm the email subscription (the user confirms receipt of the confirmation or first alert email; whether Budgets emails need a confirmation step is UNVERIFIED). **G3 is satisfied once one cost alert exists with a confirmed email subscription.** Record which alert exists and that the email is confirmed (yes or no only, no email address in tracked files). Phase 1 task 9.1 is ticked only after task 11.7, where the user decides whether a Budget satisfies it.
    - _Requirements: 8.3, 8.7_
  - [x] 9.7 Write the teardown instructions in the README
    - Before any deploy, write a Teardown section in `README.md` following the design's "Teardown": empty the app bucket first (a stack with a non-empty bucket fails to delete) with the command, delete the stack, delete the managed artifact stack `aws-sam-cli-managed-default` as a **separate stack with its own lifecycle** (check whether other SAM projects in the same account and region use it first; its bucket is versioned, so delete every object version and delete marker before deleting the stack), delete the Lambda log groups (they can outlive the stack), delete the Budget and (if it was created) the alarm and SNS topic, delete the **Amplify app** (`aws amplifygen3 app delete --app <name> --yes`, after the user's yes), check for and delete any IAM role the Amplify CLI created that is left over, delete the `/aws/amplifygen3/<app>/...` log groups that `app delete` leaves (UNVERIFIED which of these remain, so list first), mention the Vercel project removal only as the fallback, then confirm each resource is gone including `aws amplifygen3 app list` in `us-east-2`. Add a line that the share link and production site stop working at teardown. Include a placeholder check for the Stage B residue (no `fgtest-maskprobe-*` stack and no object versions under that prefix). Write steps only. Do not run anything.
    - _Requirements: 11.1, 11.2, 11.3, 11.5, 15.5_
  - [x] 9.8 Confirmation gate: approve the teardown instructions
    - Ask the user to read the README Teardown section and approve it. **Task 11.1 and every deploy task cannot start until this is approved.** If the user wants changes, edit and ask again.
    - _Requirements: 11.6_
  - [ ] 9.9 Confirmation gate: Stage A approval (Q13, first half)
    - Ask the user to approve **Stage A only** of the Prompt masking test: an offline rehearsal of the guided prompts with a disposable dummy value, in a throwaway directory outside the repository (made with `mktemp -d`), using the stand-in template (`DummySecret` as a `NoEcho` parameter, `DummyPlain` as a visible control, one `WaitConditionHandle` resource, no `Transform`) and fake credentials. It makes no AWS contact when stopped with Ctrl-C at the prompt before the managed-stack step. Explain in plain words: `NoEcho` only masks display; the guided prompt may or may not hide what is typed or pasted, and the SAM source suggesting it does is not a test. The new stand-in template file outside the repository needs approval as a new file. Approving Stage A does **not** approve Stage B. Record the answer.
    - _Requirements: 7.3, 1.1, Open Question 13_
  - [ ] 9.10 Run Stage A (A1 to A7) with a dummy value only
    - Only after 9.9. Give the user the commands and have them run them in the same terminal application and shell they will use for the real deploy. The dummy is generated fresh for the test (for example `DUMMY-NOT-A-SECRET-` plus random digits), has nothing to do with the real secret, and never leaves the throwaway directory and clipboard. The assistant never sees the dummy or the terminal output. The user reports only pass, fail or inconclusive for A1 (visible control echoes), A2 (typed input not echoed), A3 (pasted input not echoed), A4 (scrollback), A5 (process list), A6 (shell history) and A7 (cleanup of directory, clipboard and scrollback). Record the words only in `docs/phase6-smoke-results.md`.
    - State the offline limit: Stage A cannot show whether the dummy is saved to `samconfig.toml` or printed in the summary, so a pass leaves the primary technique **not verified**. If A2 or A3 fails, record "Primary technique rejected", skip Stage B and go to task 9.13.
    - _Requirements: 7.3, Property 12_
  - [ ] 9.11 Confirmation gate: Stage B approval and preconditions G1 to G6 (Q13, second half)
    - **Stage B is a hard stop** unless every precondition is verified and recorded before the first Stage B command. It is asked **separately** from Stage A. Ask the user and record each of: G1 approval of the test template's exact resource list (a single `AWS::CloudFormation::WaitConditionHandle`, never created); G2 the fixed stack name `fgtest-maskprobe-<YYYYMMDD>` and region `us-east-2`; G3 a cost alert exists with its subscription confirmed (task 9.6: the AWS Budgets email alert is the primary route and the CloudWatch alarm an optional second net; satisfied once one alert exists with a confirmed email), or the user explicitly accepts running without it (the user's own decision, never assumed, not recommended); G4 the user has reviewed the cleanup commands C1 to C5 (give them first; they include deleting the test stack, deleting every object version and delete marker under the test prefix, leaving the managed stack as a recorded intended leftover, and local cleanup); G5 the user's explicit separate approval to run an AWS-touching test that may create the persistent `aws-sam-cli-managed-default` stack and its versioned bucket with no prompt; G6 the AWS CLI is installed and approved (task 9.3), sign-in works, and Stage A passed.
    - Explain in plain words that a changeset is a preview of changes, that the test stack should stay in `REVIEW_IN_PROGRESS` with no resources, and that the 60-minute limit is an operational time box the user and assistant observe, not an AWS expiry. Nothing in AWS deletes leftovers by itself, and they may keep costing money until cleaned up.
    - If any of G1 to G6 is not verified, or the user declines, Stage B is not run, the verdict is "Primary technique NOT verified" and task 9.13 applies. Never proceed on an assumption.
    - _Requirements: 7.3, 8.3, 11.1, Open Question 13, Property 13_
  - [ ] 9.12 Run Stage B (only if 9.11 verified G1 to G6)
    - Skip this task if 9.11 did not verify and record G1 to G6. Otherwise give the user the commands and have them run them. Hard rules: answer `y` to "Confirm changes before deploy"; answer `N` or Enter at "Deploy this changeset?" and never execute the changeset; add `--no-execute-changeset` as a mechanical second guard if SAM accepts it with `--guided` (unconfirmed); region `us-east-2` only; no `--debug`; stop and begin cleanup no later than 60 minutes after the first AWS-touching command; on anything outside the expected list (the managed stack with its two resources, the test stack in `REVIEW_IN_PROGRESS` with no resources, one template object version under the test prefix) stop, report resource names only, and go to cleanup.
    - The user reports pass, fail or inconclusive for B0 (inventory before), B1 (dummy not saved to the throwaway `samconfig.toml`), B2 (summary masks it, scrollback clean), B3 (prompt shows nothing in the real flow), B4 (inventory after against the expected list) and B5 (cleanup C1 to C5, verified with the listing commands). Record names, statuses and dates only in `docs/phase6-smoke-results.md` under "AWS test residue", including the managed stack as an **intended leftover with its own lifecycle, to be removed at Teardown** (after the shared-use check). If cleanup fails, follow the design's failure table, retry once, never widen permissions without asking, and record the residue.
    - _Requirements: 7.3, 11.1, 11.7, Property 13_
  - [ ] 9.13 Record the verdict and the Q14 decision if no technique verified
    - Record the verdict as words only: "Primary technique verified" only if Stage A and Stage B both passed with G1 to G6 recorded; otherwise "NOT verified" (a partial pass, such as Stage A passed and Stage B not run, is not verified) or "rejected".
    - If the primary is not verified, ask the Q14 question with the design's options and recommendation: (A) stay blocked and keep working to verify, running Stage B or the F2 checks F2-1 to F2-6 offline and F2-7 on AWS only with their own approvals (recommended, with the local demo prepared in parallel; if nothing verifies before D1 the local demo becomes primary and the submission says no deployed demo was verified); (B) establish a different compliant approach and verify it (for example SSM or Secrets Manager, which needs a backend and template change, a new AWS service and a small cost, and may itself need a requirements change); (C) the user explicitly approves a requirements change after reviewing the exposure (not recommended, never the default; it must name the clause, the exposure accepted and the mitigations: 7.3 "terminal output" for F1, 7.1 for F3a, or the 7.3 scope for F2). This design assumes none of them. Do not edit `requirements.md` unless the user explicitly instructs it.
    - **While no technique is verified and no option C change is approved, tasks 11 onward that need the deployed stack stay blocked.** Say so to the user and continue local-demo work.
    - _Requirements: 7.3, Open Question 14, Property 12_
  - [ ] 9.14 Confirmation gate: approve the ShareTokenSecret technique (Q1)
    - Only meaningful after 9.13. Ask the user to approve, with the design's options: (a) the guided prompt (`sam deploy --guided`, paste from the clipboard) **if and only if** the verdict is "Primary technique verified" (recommended); F2 (protected config file with `--config-file`) is only a candidate fallback, UNVERIFIED, not recommended until all its checks pass, and F1 (visible entry) fails 7.3 and is rejected; `--parameter-overrides` fails 7.3 and is rejected; F3 (empty first, set afterwards) and F4 (SSM or Secrets Manager) are not recommended. Approve nothing as a fallback that has not passed its own checks. If nothing is verified, record that nothing is approved and that Step 6 stays blocked.
    - Before the first deploy, also explain in plain words what each place can leak (`backend/samconfig.toml`, shell history, the CloudFormation parameters and console, the Lambda environment variable), that changing the secret later makes existing Share_Links show "Make a new link", and that anyone who can read stack parameters or Lambda configuration may be able to obtain the secret. Record the decision.
    - _Requirements: 7.1, 7.2, 7.3, 7.5, 7.6, 7.7, Open Question 1_
  - [ ] 9.15 Confirmation gate: S3 CORS template edit (Q7), then make it
    - Tell the user in plain words: today the bucket's CORS rule hardcodes a placeholder `https://your-app.vercel.app` and `http://localhost:5173`, so photo uploads from the production site would be refused. The proposed edit replaces the placeholder with `!Ref AllowedOrigin` and keeps the localhost line only for the development window (removed again in task 13.13). No other template change (no throttling, no new resource, no IAM change). The S3 rule and the API allow only the production Amplify address (`https://<app-name>.amplify.app`) and no preview-environment address (Hosting update 2026-12-01). Ask whether to approve the edit or whether the user prefers to edit it themselves (Q7, recommended approve). Wait.
    - Only after approval, edit `backend/template.yaml` and then run `sam validate --lint` in `backend/` (a read-only check, no AWS change) and report the result.
    - _Requirements: 1.2, 7.9, 7.10, Open Question 7_
  - [ ] 9.16 Add `frontend/amplify.jsonc` (Hosting update 2026-12-01; replaces `frontend/vercel.json`)
    - Only after 9.4 (the app name). Tell the user first that this is a **new frontend config file** in `frontend/` (not backend). Create `frontend/amplify.jsonc` with the `name` (from 9.4, default `floppygram`), `deploy` set to install `npm ci`, build `npm run build`, output directory `dist`, and `"spa_fallback": "/index.html"` (covers `/`, `/disks`, `/disks/new`, `/disks/<id>`, `/disks/<id>/edit`, `/disks/<id>/preview` and `/d` reloads; routes with a dot in the last segment would need a rewrite and none exist). No `routes` entries, no `"/*"` rewrite, no env vars in the file. No dependency. The HTTP `Referrer-Policy` header is not added (requirement dropped 2026-12-01); the `<meta name="referrer">` tag in `frontend/index.html` stays. Do not create `frontend/.env.production` yet (it needs the API address, task 11.5). **Fallback only:** if the switch criterion is met, create `frontend/vercel.json` with one rewrite of every path to `/index.html` and optionally the `Referrer-Policy: no-referrer` header, as in the design's "Fallback: Vercel".
    - End with `npm run typecheck`, `npm test` and `npm run build` in `frontend/`.
    - _Requirements: 9.3, 9.4, 6.10, Property 5_
  - [ ] 9.17 `sam build` and the runtime check
    - Ask the user to run `sam build` in `backend/` and report success. Explain what it does (esbuild bundles the Lambda into the git-ignored `.aws-sam/`). Confirm `nodejs24.x` is available in the chosen region (supported since November 2025; the real check is changeset creation), and if not, report it and propose `nodejs22.x` as a template change that needs approval. Make no other changes.
    - _Requirements: 7.15, 9.1_
  - [ ] 9.18 Confirmation gate: unused S3 key prompt (Q12)
    - Ask how to answer the guided prompt for `S3SecretAccessKey` (a local-only parameter the Lambda ignores when `S3_ENDPOINT` is empty): (a) type a meaningless word (recommended now); (b) tidy the template later so local-only parameters are not deployed, a template change with its own approval. Record the answer. It is used in task 11.3.
    - _Requirements: 7.11, Open Question 12_

  - [-] 9.19 Git history scan, `.gitignore` check and public GitHub push gate (Hosting update 2026-12-01)
    - Read-only checks first (the assistant runs them; print commit ids, file names and counts only, never matches): scan the **full git history** (`git log -p --all`) for the Property 1 shapes (64-character hexadecimal, `X-Amz-Signature`, `#s=` or `#t=` followed by 43 base64url characters, `AKIA` or `ASIA` followed by 16 characters, `ShareTokenSecret` followed by a value); check `git ls-files` lists no `backend/env.json`, no `.aws-sam`, no `node_modules` and no `.env.local`; confirm `.gitignore` covers `backend/env.json`, `.env.local`, `.aws-sam`, `node_modules` and `dist` (it does not cover other `.env*` names, and `frontend/.env.development` and the planned `frontend/.env.production` are tracked on purpose with public addresses only); confirm the tracked `backend/samconfig.toml` holds no secret (`grep -c ShareTokenSecret backend/samconfig.toml` is `0`, and no secret-shaped value). A `.gitignore` change is a separate approval. State that this is a pattern check, not proof.
    - **Then ask for the user's explicit yes** before the first push to a **public** GitHub repository named `kiroween-2026` (a public push cannot be taken back). Creating the repository and adding the remote are the user's GitHub steps (or the assistant's with a yes, if a tool is available; none is assumed). Do not push without the yes. Record the result (counts only).
    - _Requirements: 6.2, 7.3, 7.4, Property 1, Open Question 6_
  - [ ] 9.20 Create the Amplify app and run the preview build check (Hosting update 2026-12-01)
    - Needs 9.4 (app name, role yes), 9.6 (a cost alert exists), 9.8 (teardown instructions approved, so the new Amplify app and role are covered by an approved teardown) and 9.16. It does not need the secret technique, because it touches no backend resource. The assistant runs these from `frontend/` (the local AWS CLI with `AWS_PROFILE=kiro-agent`, or the MCP where it works, UNVERIFIED which), saying first what each creates: `aws amplifygen3 app list` (credentials; done once, no apps); `npm run build` locally (recommended by the skill); `aws amplifygen3 app get --app <name>` before the first deploy (expected: not found; if it shows an app this project did not create, stop and ask, because a deploy would replace its site); `aws amplifygen3 create --name <name>` (creates the app and the environment role, with the user's yes from 9.4; **UNVERIFIED** which of `create` or the first `deploy` makes the role and what it is called); then `git status` (an upload sends uncommitted files and any `.env*` that is not ignored) and `aws amplifygen3 deploy` (the `preview` environment) as the **build check**. The command's own output is the check: `Visit:` and `Monitor:` URLs, the build and deploy lines and the address check. If it prints `did not answer`, read the build log (`aws amplifygen3 logs get --log-type build -d <id>`) before saying the site works.
    - Check on the **preview address**: `/` loads, a reload on `/disks/abc` and on `/d` returns the app (the `spa_fallback` check), `/assets/...` and `/favicon.svg` load as files, the console shows no error other than expected CORS/network errors from API calls (the API allows only the production origin, which is intended). **UNVERIFIED:** how `deploy` run from `frontend/` treats the parent git repository; if it fails on the root directory, report it before trying `--filter` or `app edit --root-dir`.
    - Then read the **production address** from `aws amplifygen3 app get --app <name>` or the CLI output (never assumed). If it is not shown before a production deploy exists, stop and ask for the user's yes to **one placeholder production deploy** (`deploy -e production`, built without an API address) and record the address it prints. If the address cannot be obtained without further approvals, or the preview build or SPA fallback is not working by about 2026-12-02 12:00 pm ET, apply the switch criterion (design Finding 15) and ask the user whether to fall back to Vercel (tasks 9.16 fallback text, design "Fallback: Vercel"). Record the production address (a public URL, not a secret) for the `AllowedOrigin` prompt in task 11.2.
    - _Requirements: 9.2, 9.3, 9.4, 7.8, Property 5_

- [ ] 10. Checkpoint A - readiness (end of Step 5)
  - Confirm and record: account active and sign-in works (or the fallback chosen), cost alert confirmed (9.6), teardown README approved, Stage A and Stage B results and verdict recorded, the Q14 outcome recorded if the primary was not verified, `sam validate --lint` and `sam build` pass, typecheck, tests and build pass in `frontend/`.
  - **If no technique is verified and the user has not approved a requirements change, state clearly that Step 6 and later deployed work are blocked, and continue local-demo preparation only.** Check progress against D1 to D3 as the user set them.
  - Run `git status` and `git diff --staged`, stage files by name only (README teardown, `backend/template.yaml` CORS edit, `frontend/amplify.jsonc`, docs), check no secrets and no `samconfig.toml` parameter values are staged, and commit with a message such as "Phase 6: teardown instructions, S3 CORS, amplify.jsonc".
  - Ensure all tests pass, ask the user if questions arise. Stop for approval.
  - _Requirements: 1.6, 1.7, 7.3, 8.3, 11.6, Property 12_

- [ ] 11. Step 6: First deployment (BLOCKED unless a technique is verified and approved, or the user explicitly approved a requirements change under Q14)
  - [ ] 11.1 Precondition check 0
    - Read `docs/phase6-smoke-results.md` and the journal. Proceed only if (a) the verdict is "Primary technique verified" and the user approved it in 9.14, or another technique passed all its own checks and the user approved it, or (b) the user explicitly approved a requirements change under Q14 option C and it is recorded as theirs. Also confirm the teardown README is approved (9.8) and a cost alert exists (9.6: the Budget email alert, or the optional CloudWatch alarm). If any is missing, stop, say Step 6 is blocked, and do not give any deploy command.
    - _Requirements: 7.3, 11.6, Property 12_
  - [ ] 11.2 Give the user the deploy commands and explain each
    - **Tell-first step (Region update 2026-12-01), before any other command:** `backend/samconfig.toml` line 5 says `region = "us-east-1"`. Changing it to `region = "us-east-2"` is a backend change, so first show the user the exact one-line diff, explain that SAM uses this saved region as the default for `sam deploy`, and wait for approval before editing. Until it is changed, give `--region us-east-2` explicitly on every `sam` command and confirm the guided prompt shows `us-east-2`. Do not edit `backend/template.yaml` here.
    - Explain each command in plain words, then give them: `aws login --profile kiro-agent` (Region update 2026-12-01: browser sign-in as chosen in 9.2, not `aws sso login`) and `export AWS_PROFILE=kiro-agent` (use `AWS_PROFILE`, not `--profile`, so the profile name is not written to the tracked `samconfig.toml`); in `backend/` `sam validate --lint`, `sam build`, then `sam deploy --guided` (or the verified, approved technique). Give the prompt answers from the design: stack `floppygram`; region `us-east-2` (Region update 2026-12-01); `AllowedOrigin` the exact production origin (`https://<app-name>.amplify.app`, read from Amplify in task 9.20) with no trailing slash or path; `DynamoDbEndpoint`, `S3Endpoint`, `S3PublicEndpoint` and `S3AccessKeyId` empty; `S3SecretAccessKey` per 9.18; the ShareTokenSecret only by the approved technique; confirm changes `y`; allow IAM role creation `y`; disable rollback `N`; "no authentication" is accepted `y` (by design, the Lambda checks tokens itself); save arguments `y`. Remind the user to clear the clipboard right after the deploy starts and to stop at once if any character of the secret appears on screen. The user runs everything. The assistant never asks for or sees the secret.
    - _Requirements: 7.1, 7.2, 7.3, 9.1, 9.8_
  - [ ] 11.3 Post-deploy secret checks that never print the value
    - After the user's deploy, run the design's checks and have the user report counts and names only: check 1 `grep -c ShareTokenSecret backend/samconfig.toml` is `0`; check 2 `git grep -l -E '[0-9A-Fa-f]{64}' -- . ':!*package-lock.json'` lists no files; check 3 the staged diff holds none; check 4 describe-stacks shows `****` (masking only, not proof the value is absent from CloudFormation); check 5 the Lambda environment value has length 64 (a length only; warn the user never to run `get-function-configuration` without `--query`); check 6 Share on a saved disk turns on and shows a link; check 8 who can read stack parameters and Lambda configuration; check 9 the screen shows nothing from the paste and the summary shows `*****`. These are secondary checks, not the main control. If check 1 is not `0`, tell the user to remove the line, not commit, and rotate. Review `git diff backend/samconfig.toml` for non-secret settings only before committing it.
    - _Requirements: 7.3, 7.4, 6.4, Property 2_
  - [ ] 11.4 Read the stack outputs
    - Read `ApiUrl` with `aws cloudformation describe-stacks --stack-name floppygram --query 'Stacks[0].Outputs'` (read-only; the assistant may run it, the outputs are public addresses, and no parameter or environment value is read). Record the stack's facts (resource names, no secrets) in the journal.
    - _Requirements: 9.2, 9.10_
  - [ ] 11.5 Frontend production environment and Amplify production deploy (Hosting update 2026-12-01)
    - Create `frontend/.env.production` with one line `VITE_API_BASE_URL=<ApiUrl>` (a public address, no secret; it is uploaded with the source because it is not git-ignored, which is intended; the alternative is `aws amplifygen3 var set VITE_API_BASE_URL <url> -e production`, a non-secret plaintext variable, never `--secret`). Document the Amplify settings in the README: the app name, `frontend/amplify.jsonc` (install `npm ci`, build `npm run build`, output directory `dist`, `spa_fallback`), the variable, and that the Vercel project settings (root `frontend`, `npm run build`, `dist`) are the fallback. Run `npm run typecheck`, `npm test` and `npm run build` in `frontend/`, then `git status` (the upload sends uncommitted files).
    - **Ask for the user's explicit yes**, saying it replaces the production site, then run `aws amplifygen3 deploy -e production` from `frontend/` and read its output. Confirm in a private window that the production address opens the app, a creator can create a disk, a reload on `/disks/<id>` and `/d` loads the app, `GET /health` on the API returns 200 and an unknown API path returns 404. Check the served `index.html` still has the `no-referrer` meta tag. No `Referrer-Policy` response header is expected (dropped 2026-12-01).
    - _Requirements: 7.11, 9.3, 9.7, Property 5_
  - [ ] 11.6 Re-check the Teardown text against what was created
    - List the resources the stack actually created (names and types only) and compare them with the README Teardown section and the Stage B residue register. Correct any difference in `README.md`.
    - _Requirements: 11.7_
  - [ ] 11.7 Confirmation gate: absorb Phase 1 tasks (Decision 9A) and tick 9.1 and 9.2
    - Ask whether Phase 6 absorbs Phase 1 tasks 9.1, 9.2, 10.1, 10.2 and 11 (recommended yes; the alternative is leaving them open). If yes, annotate task 9.2 in `.kiro/specs/phase-1-technical-foundation/tasks.md` to say Phase 6 used the production origin and the approved secret technique, and tick 9.1 and 9.2 only because their checks passed. If no, leave that file untouched.
    - _Requirements: 15.3, Decision 9A_
  - [ ] 11.8 Journal the deployment
    - Record the deployed facts, the checks and their results, and takeaways in `docs/build-journal.md` and `docs/phase6-smoke-results.md`, with no secret values and no account numbers. If the deploy failed, read the failing CloudFormation event with the user, explain it in plain words and never retry in a way that creates a second stack or leaves resources that charge.
    - _Requirements: 9.9, 9.10, 14.6_

- [ ] 12. Checkpoint D1 - first deployment
  - Confirm the stack is `CREATE_COMPLETE`, the Amplify production site opens the app, and a creator can create a disk from production. Compare with D1 as the user set it. If D1 is missed or Step 6 stayed blocked, invoke the cutoff rule: the local demo becomes primary and the submission says exactly what was and was not verified.
  - Verify typecheck, tests and build in `frontend/`. Run `git status` and `git diff --staged`, stage files by name only (`frontend/.env.production`, `backend/samconfig.toml` after the review in 11.3, README, docs), check nothing sensitive is staged, and commit with a message such as "Phase 6: first deployment".
  - Ensure all tests pass, ask the user if questions arise. Stop for approval.
  - _Requirements: 1.6, 1.7, 9.2, 14.5_

- [ ] 13. Step 7: Real-AWS verification and lock-down (BLOCKED until Step 6 is complete)
  - [ ] 13.1 Write `check-aws.sh` (only if approved in 9.5)
    - Add `backend/scripts/check-aws.sh`, in the style of `check-cors.sh`: stack resource types, bucket Block Public Access, bucket policy, anonymous GET, lifecycle rule, table billing mode and point-in-time recovery (V-1, V-2), API and Lambda preflight with the hostile origin list (V-3), S3 preflight (V-4), and the signed-header mismatch tests (V-6) with the upload URL held in a shell variable and never printed. It prints pass or fail only. Tell the user it is a new file under `backend/` first. If not approved, give the user the same checks as typed commands.
    - _Requirements: 6.7, 7.14, 10.2, 10.3, Open Question 9_
  - [ ] 13.2 Write `check-logs-aws.sh` (only if approved in 9.5)
    - Add `backend/scripts/check-logs-aws.sh`: search the Lambda's CloudWatch log group for `X-Amz-Signature`, any 64-character hexadecimal string, and the exact tokens created in the run (read from environment variables, compared in a small `node` step that prints only a count). It never prints a matching line. It can run the same search on the earlier local SAM log file for comparison. Expected 0 for every search (Property 3).
    - _Requirements: 6.4, 6.3, Open Question 9_
  - [ ] 13.3 V-1 and V-2: stack shape and bucket privacy
    - The user runs the checks (or the script) and reports pass or fail. Expect only DynamoDB, S3, Lambda, REST API Gateway, IAM role and permission types, no NAT, EC2 or public IPv4; Block Public Access fully on; no public policy; anonymous GET of a stored object returns 403; lifecycle `ExpirePendingUploads` (7 days, `uploads/pending/`); table on-demand with point-in-time recovery off. Record. Properties 8.
    - _Requirements: 6.7, 7.14, 8.7, 10.1_
  - [ ] 13.4 V-3 and V-4: CORS on the API, the Lambda and the bucket
    - Preflight with the production origin, localhost, another `*.amplify.app` address (including the `preview-<id>--<app-name>.amplify.app` preview address), `null` and an origin with a trailing slash. Expect the allow-origin header equal to exactly the production origin or absent, never `*` and never the sent origin. S3 preflight allows the production origin; a different origin is refused (localhost is still allowed until task 13.13). Record. Property 4.
    - _Requirements: 7.8, 7.9, 7.13, 10.2_
  - [ ] 13.5 V-5: browser photo upload to S3
    - With the chrome-devtools MCP on the production site, add a small photo in the editor, watch progress, confirm, and see the Polaroid. Check the network panel shows the signed PUT to S3 succeeding and no token in any S3 URL. This is the carried gap MinIO could not prove. Record.
    - _Requirements: 5.4, 10.2_
  - [ ] 13.6 V-6: signed-header enforcement
    - Request an upload URL through the API, then send a body of a different length, a different `Content-Type`, and the correct request as a control, with the URL in a shell variable and never printed. Record whether real S3 rejects each. If S3 does not reject a mismatch, tell the user that `HeadObject` at confirmation is then the only size enforcement, record it as a README limitation, and **ask** whether to move to presigned POST with `content-length-range`. Change no backend code without approval.
    - _Requirements: 10.3, 10.4, 10.12_
  - [ ] 13.7 V-7, V-8, V-9, V-13: HeadObject, confirmation sequence, delete sweep and journeys
    - Run `phase2-journey.sh`, `phase3-journey.sh` and `phase5-journey.sh` with `API_URL` set to the `ApiUrl`, using a few kilobytes of data. Note which steps depend on local-only behavior (the lease-seeding step in `phase3-journey.sh` talks to DynamoDB Local directly) and report them "not applicable", or propose a small skip option as a script edit (ask first). Record what real S3 returns for a missing key (404 or 403) and that the copy, update and delete steps work under the Lambda's role. Properties 9.
    - _Requirements: 10.5, 10.6, 10.10, 10.11_
  - [ ] 13.8 V-10 and V-14: index lag, cold start and warm latency
    - On the real `GSI1` and `GSI2`, create a disk and list at once, turn sharing on and open the link as a recipient at once, and record the retries needed (the `linkReady` probe and "Check again" path). Time `/health` and `GET /shared/disk` three times each, cold and warm, and note whether to warm the Lambda before the demo.
    - _Requirements: 10.7, 10.1_
  - [ ] 13.9 V-11 and V-12: new link and sharing off
    - Make a new link and confirm the old link is refused with the generic 404 and the new one opens the disk (not re-checked in a browser in Phase 5). Turn sharing off and confirm the next recipient request shows "This disk was taken back" (410). Use shell variables for tokens, never echo them. Record. Property 9.
    - _Requirements: 10.8, 10.9_
  - [ ] 13.10 V-15: log hygiene on CloudWatch
    - After the journeys and browser run, run `check-logs-aws.sh` (or the typed equivalent) and have the user report counts only. Expected 0 matches. If not 0, stop, treat it as an incident, and ask before any fix. Property 3.
    - _Requirements: 6.3, 6.4_
  - [ ] 13.11 Deployed security checks (S-5, S-6, S-7, S-10)
    - Record the CORS, secret handling and access-review results (who can read stack parameters and Lambda configuration), the bucket privacy result and the presence of the `no-referrer` meta tag in the served production `index.html` (no response header is expected on Amplify; requirement dropped 2026-12-01, accepted low risk because the secret is in the URL fragment). Report whether any IAM permission is wider than needed (the region-wide logs statement); change nothing without approval. Write the findings into `docs/build-journal.md`.
    - _Requirements: 6.1, 6.5, 6.6, 6.7, 6.9, 6.10_
  - [ ] 13.12 Handle failures
    - For each failed row, explain the cause in plain words, record it as fail, and propose a fix. Any backend or template change waits for the user's approval. Update the README's "unproven on real S3" and "not checked on AWS" lines to match the results (pass, fail or still unproven).
    - _Requirements: 10.1, 10.12, 15.2_
  - [ ] 13.13 Lock-down edit: remove localhost from the S3 CORS rule (tell first)
    - Tell the user in plain words that the localhost origin was only for the development window and the API allows a single origin anyway. Ask for approval, then remove the localhost line in `backend/template.yaml`. Ask the user to run `sam build` and `sam deploy` (plain, no `--guided`; the secret should keep its previous value, which is confirmed by check 6 and the V-13 journeys). Run `sam validate --lint` first.
    - _Requirements: 1.2, 7.9, 10.1_
  - [ ] 13.14 V-16: repeat after lock-down
    - Repeat V-3, V-4, V-5 and V-8 after the redeploy and confirm a different origin (including localhost) is now refused by S3. Record. If sharing broke after the redeploy, the secret did not survive: explain, and go back to the approved technique.
    - _Requirements: 7.9, 10.2_
  - [ ] 13.15 Record the matrix and update the README limits
    - Make sure every row V-1 to V-16 is recorded as pass, fail or not run in `docs/phase6-smoke-results.md` and the journal, and that the README's known limits match. Claim nothing as proven on AWS before its check passes.
    - _Requirements: 10.1, 15.2, Property 10_
  - [ ] 13.16 Tick Phase 1 tasks 10.1 and 10.2 (only if absorbed in 11.7)
    - If the user confirmed absorbing them, tick 10.1 (V-1, V-2) and 10.2 (health 200, unknown path 404, no CORS errors in the browser) in the Phase 1 tasks file only because their checks passed. Otherwise do nothing.
    - _Requirements: 15.3_

- [ ] 14. Checkpoint D2 - real-AWS verification
  - Confirm the matrix is complete (every row pass, fail or not run), Properties 3, 4, 8 and 9 are recorded, the README limitation lines are updated and the lock-down redeploy passed. Compare with D2 as the user set it.
  - Verify typecheck, tests and build in every touched package. Run `git status` and `git diff --staged`, stage files by name only, check nothing sensitive is staged, and commit with a message such as "Phase 6: real-AWS verification and lock-down".
  - Ensure all tests pass, ask the user if questions arise. Stop for approval.
  - _Requirements: 1.6, 1.7, 10.1, 14.5_

- [ ] 15. Step 8: Mobile check
  - [ ] 15.1 Confirmation gate: mobile work (Open Decision 6, proposed 6B)
    - Ask which option: A none; B a check on the deployed recipient flow, then small fixes only (recommended); C a dedicated mobile layout and the guided tour (too large, deferred). Without an answer, do no mobile work and keep the baseline of no horizontal scroll at 320 CSS pixels. Record the answer. If A, mark 15.2 to 15.4 not run.
    - _Requirements: 12.1, 12.2, Open Decision 6_
  - [ ] 15.2 Check the recipient flow at phone widths
    - On production, open the recipient flow (Sleeve, "Open it", reading, Desk, item dialog, Keep this, Link unavailable) at 360, 390 and 430 pixel widths with touch emulation, and confirm the creator Share dialog still works. Look for overlap, unreadable text, controls under 24 by 24 CSS pixels and hover-only controls.
    - _Requirements: 12.3_
  - [ ] 15.3 List what is awkward or broken
    - Write the list with a suggested small fix for each, before changing anything, and ask the user to approve each fix individually.
    - _Requirements: 12.3, 12.4_
  - [ ]* 15.4 Optional: apply approved small mobile fixes
    - Only the fixes the user approved. Controls stay at least 24 by 24 CSS pixels, text stays readable, keyboard and screen-reader behavior unchanged. Add an axe check for each changed screen. End with typecheck, tests and build in `frontend/`, then ask the user to redeploy the frontend. State in the README that dedicated mobile layouts and the guided tour are not part of the MVP.
    - _Requirements: 12.4, 12.5, 14.4_

- [ ] 16. Checkpoint - Step 8
  - Verify typecheck, tests and build in `frontend/` if code changed. Journal the findings. Run `git status` and `git diff --staged`, stage files by name only, check nothing sensitive is staged, and commit if anything changed.
  - Ensure all tests pass, ask the user if questions arise. Stop for approval.
  - _Requirements: 1.6, 1.7, 14.5_

- [ ] 17. Step 9: Final smoke test, Demo_Disk, Demo_Script and recording
  - [ ] 17.1 Confirmation gate: demo length (Q3)
    - Ask how long the demo slot is. The script is built from beats ranked must, should and could, so it fits any length: 90 seconds keeps only the musts, 3 minutes adds the creator side, 5 minutes adds Kiro Edition, preview and revocation. Recommended: plan 3 minutes with a 90-second cut if no limit is given. Record.
    - _Requirements: 13.4, Open Question 3_
  - [ ] 17.2 Confirmation gate: judge access and demo choice (Q4 and Decision 7A)
    - Ask whether judges get a link to try: (a) the production site plus the Demo disk's Share_Link, read-only (recommended); (b) video only; (c) the production site open for judges to make their own disks (needs the disk-count and capacity limits to carry the load; no throttling is planned). Ask when Teardown should happen after judging, because the link stops working then. Confirm Decision 7A (live deployed demo, a recording and a spare link; the local stack as last resort). Record.
    - _Requirements: 13.5, Open Question 4, Decision 7A_
  - [ ] 17.3 Full smoke check on the deployed stack
    - Skip the deployed parts if Step 6 stayed blocked and run the same journey on the local stack, then say so in the submission text. With the chrome-devtools MCP walk: create, personalize, add a photo, a letter and a link, save, share, open the Share_Link in a separate browser context, walk the recipient flow, Keep this, turn the link off, make a new link, preview and delete. Include reduced-motion emulation, a 320 px viewport, a clean console, no token in any URL sent to S3 and no `Referer` header carrying a Share_Link. Rerun the sound check on the production origin and ask the user to listen (Requirement 4.8). Record each result in `docs/phase6-smoke-results.md`; paste no tokens or signed URLs.
    - _Requirements: 4.8, 13.1, 13.2, 13.6_
  - [ ] 17.4 Prepare the Demo_Disk and a spare
    - With the user, make a saved disk with a photo, a letter and a link (ideally Kiro Edition plastic), and a second spare disk and Share_Link. Their Share_Links and Management_Tokens stay with the user and in no tracked file. Warm the Lambda a minute before the demo.
    - _Requirements: 13.3_
  - [ ] 17.5 Write the Demo_Script
    - Create the script (a section in `docs/demo-runbook.md` or a new `docs/demo-script.md`) for the length from 17.1: each beat with what to say, what to click, which Kiroween and Resurrection point it shows (a dead medium brought back as a keepsake), and a fallback. Include the fallback ladder: live deployed link, the spare link, the recording from a passing run, the local stack, screenshots. State that whichever rung is used, the submission says so. Include no links or tokens.
    - _Requirements: 13.4, 13.5, 13.6_
  - [ ] 17.6 Record a passing run
    - Ask the user to record a short screen recording from a passing run (frozen by D3). The assistant does not record. Note where the user keeps it.
    - _Requirements: 13.5_
  - [ ] 17.7 Rehearse the local fallback
    - Rehearse rung 4 from `docs/demo-runbook.md` on the local stack (check ports first, the user starts anything missing). Record pass or fail.
    - _Requirements: 13.5, 13.6, Decision 1C_
  - [ ] 17.8 Clean up test disks
    - Delete the test disks created on the deployed stack that the demo does not need, through the app, after the smoke check. Keep the Demo disk and the spare.
    - _Requirements: 13.8_

- [ ] 18. Checkpoint D3 - smoke test and demo
  - Confirm `docs/phase6-smoke-results.md` is complete, the recording exists, the spare link works and the local fallback was rehearsed. Compare with D3 as the user set it. After D3, change code only for a demo-blocking bug.
  - Run `git status` and `git diff --staged`, stage files by name only, check nothing sensitive is staged, and commit with a message such as "Phase 6: smoke results and demo script".
  - Ensure all tests pass, ask the user if questions arise. Stop for approval.
  - _Requirements: 1.6, 1.7, 13.1, 14.5_

- [ ] 19. Step 10: Finalize documentation and submission
  - [ ] 19.1 Finalize the README production sections
    - Add to `README.md`: the production environment (`VITE_API_BASE_URL` and the Amplify settings, with the Vercel settings as the documented fallback), the deploy and redeploy commands with parameter **names only** (never values), the stack outputs, and the list of what is verified on real AWS. Update the "Not deployed" lines in the Phase 2 to 4 known limitations to state what is true. No tokens, secrets, signed URLs or account numbers.
    - _Requirements: 9.7, 9.8, 15.1, 15.5_
  - [ ] 19.2 Known limits in the README
    - List the limits honestly: no per-visitor throttling (the billing alarm is the backstop), the letter signature in Caveat dropped (if the user confirmed it), the secret stored in the CloudFormation stack parameter (masked in output) and the Lambda environment so readable by principals with the right permissions, a signed URL stays valid until it expires (60 seconds for Keep this, 5 minutes for previews, 15 minutes for uploads), rotating the secret does not revoke old links until "Make a new link", dedicated mobile layouts and the guided tour are not in the MVP, the VoiceOver pass was not run in Phase 6 (screen-reader behavior covered only by automated axe, accessibility-tree and live-region checks), and every row recorded "not run" or "fail" as unverified.
    - _Requirements: 5.5, 6.5, 12.5, 15.2, S-12_
  - [ ] 19.3 Final journal entry
    - Complete the Phase 6 entry in `docs/build-journal.md`: decisions with the user's final answers to each gate, findings, what was and was not verified, changed test expectations, residue register and takeaways. No secret values.
    - _Requirements: 14.6, 15.1_
  - [ ] 19.4 Tick Phase 1 task 11 (only if absorbed in 11.7)
    - If absorbed and the Baseline_Check plus the recorded matrix pass, tick Phase 1 task 11. Otherwise leave it.
    - _Requirements: 15.3_
  - [ ] 19.5 Stale-statement notes
    - Record, without editing steering or the brief, the stale statements found (the `react-rnd` line in the brief addendum compared with the steering, Phase 1 task 9.2's localhost assumption) and ask before editing any steering file.
    - _Requirements: 15.4, 1.11_
  - [ ] 19.6 Claim review (Property 10)
    - List every "verified", "screen-reader tested" or "checked" statement in `README.md` and the submission text with its source row in `docs/phase6-smoke-results.md`. Remove or reword any claim without a recorded pass (the VoiceOver pass was not run, so no screen-reader testing claim is allowed anywhere).
    - _Requirements: 3.10, 13.7, 15.2, Property 10_
  - [ ] 19.7 Re-check the Teardown text and write the submission facts
    - Confirm the README Teardown still matches the created resources, still lists the managed artifact stack `aws-sam-cli-managed-default` (all versions and delete markers first, after the shared-use check) as a separate step from deleting `floppygram`, and still carries the Stage B residue check. Write the submission-facing facts (what it does, AWS services used, how Kiro was used, what is verified and what is not, and whether the demo runs on AWS or locally) without claiming anything unchecked.
    - _Requirements: 11.7, 13.6, 13.7, Property 11_

- [ ] 20. Final checkpoint - full verification and submission
  - Run `npm run typecheck`, `npm test` and `npm run build` in `backend/` and `frontend/`. Repeat the repository pattern checks (Property 1). Confirm that no requirement was edited, no steering file changed without approval, and no secret is in any tracked or staged file.
  - Run `git status` and `git diff --staged`, stage files by name only, and commit with a message such as "Phase 6: final documentation and submission". Ensure all tests pass, ask the user if questions arise. Stop for approval before submission.
  - _Requirements: 1.6, 14.2, 15.1_

- [ ] 21. Teardown (gated, not run by default)
  - [ ] 21.1 Confirmation gate: has the demo period ended?
    - Do nothing in this task group until the user says the demo period is over. Ask only when the user raises it. Remind them that the production site and every Share_Link stop working at teardown, and that the Amplify app, its IAM role, the Budget and any alarm are separate removals (the Vercel project only if the fallback was used).
    - _Requirements: 11.5_
  - [ ] 21.2 Guide the user through Teardown
    - Walk the user through the README Teardown steps one at a time, explaining each in plain words: empty the app bucket, delete the stack, remove the managed artifact stack after the shared-use check (empty all object versions and delete markers first), delete the Lambda log groups, remove the Budget and any alarm and topic, delete the Amplify app with `aws amplifygen3 app delete --app <name> --yes` (only after the user's yes at that moment), check and remove leftover Amplify roles and `/aws/amplifygen3/<app>/...` log groups, delete the Vercel project only if the fallback was used, and confirm everything is gone. Each delete waits for the user's yes (the assistant may run it afterwards).
    - _Requirements: 11.1, 11.2, 11.3_
  - [ ] 21.3 Confirm and record
    - Have the user report the listing results (names and statuses only) and confirm nothing for `floppygram`, `fgtest-maskprobe-*` or the managed stack remains, except anything deliberately kept and recorded. Record the result in `docs/build-journal.md`.
    - _Requirements: 11.4, Property 11_

## Notes

- Tasks marked with `*` are optional: `seed-demo-disk.sh` (7.7) and the mobile fixes (15.4).
- Confirmation gates in order: 1.3 carried gaps (Decision 5), 3.1 VoiceOver timing (Q11, ANSWERED: not run), 5.3 favicon artwork (Q10), 5.6 user-provided sound files (awaiting files), 7.7 seed script (Q9, optional), 9.1 cutoff dates D1/D2/D3 and Decision 1C (Q2), 9.2 AWS account, region and sign-in, Decision 2A (Q5), 9.3 AWS CLI (Q8), 9.4 Amplify app name, GitHub repository and role (Q6), 9.19 public GitHub push yes, 9.5 helper scripts (Q9), 9.6 Budget limit and email (Q15), 9.8 teardown README approval, 9.9 Stage A approval (Q13), 9.11 Stage B approval with G1 to G6 (Q13), 9.13 verdict and the Q14 decision, 9.14 ShareTokenSecret technique (Q1), 9.15 S3 CORS template edit (Q7), 9.18 S3SecretAccessKey prompt (Q12), 11.7 absorb Phase 1 tasks (Decision 9A), 15.1 mobile work (Decision 6), 17.1 demo length (Q3), 17.2 judge access and Decision 7A (Q4), 21.1 teardown timing.
- Decisions 3 (production configuration), 4A (verify on the one stack) and 8 (step order, approved) have no separate gate: Decision 3's pieces are confirmed in 9.14, 9.15 and 9.16, and 4A is confirmed by 9.2 when the user confirms the deploy path.
- Step 6 (tasks 11 to 14) and every deployed part of Steps 8 to 10 stay blocked unless a technique is verified and approved, or the user explicitly approves a requirements change under Q14. The JSON graph below cannot express a conditional block, so task 11.1 is the enforcement point.
- Property tests are not added: the design lists verification invariants checked by scripts or people, not generated-input tests.
- Scans are pattern checks, not proof.

## Known gaps and deferrals

- **Letter signature in Caveat:** proposed dropped (design, carried gaps). Final only after the user confirms in 1.3.
- **Hosting update 2026-12-01 (UNVERIFIED items):** Amplify cost behaviour on the free plan; whether the production address is shown before a production deploy; which of `create` or `deploy` creates the environment role and its name; the exact teardown result of `app delete` (leftover roles and `/aws/amplifygen3/<app>/...` log groups must be checked); how `deploy` from `frontend/` treats the parent git repository; which AWS calls the MCP runs directly. **Switch criterion:** if the Amplify preview build or SPA fallback is not working by about 2026-12-02 12:00 pm ET, or the production address cannot be obtained without extra approvals, fall back to Vercel (design Finding 15). The HTTP `Referrer-Policy` header requirement is dropped. The user's expected bonus credits are not relied on.
- **Region update 2026-12-01:** the deploy region is `us-east-2` (the account's home region). The cost alert is now an AWS Budgets email alert chosen in task 9.6 (Hosting update 2026-12-01; CloudWatch billing is `us-east-1` only, so the alarm is an optional second net), and it gates G3. `backend/samconfig.toml` and `requirements.md` still say `us-east-1` until the user approves edits.
- **Throttling:** proposed skipped. The billing alarm and per-identity limits are the only brakes. Recorded as a known limit.
- **VoiceOver pass: not run in Phase 6, by the user's choice (Q11 answered).** This departs from the requirements' VoiceOver_Pass (Requirement 3); `requirements.md` is not edited and the departure is recorded here. The VoiceOver boxes in `docs/a11y-manual-checklist.md` remain unchecked. Screen-reader behavior is covered only by automated axe, accessibility-tree and live-region checks. Nothing claims screen-reader testing.
- **Replacement sound effects:** the user may supply their own files later. Until they do, the existing sounds stay (task 5.6 awaits the files).
- **Secret technique:** no technique is verified to meet Requirement 7.3 today. The primary (guided prompt) is verified only if Stage A and Stage B both pass with G1 to G6 recorded. A partial pass is not verified. F2 stays a candidate until all its checks pass, and F1, F3a and F4 conflict with 7.3 or 7.1 as written.
- **CloudFormation and the Lambda store the secret:** `NoEcho` masks display only. Principals with stack-parameter or Lambda-configuration read permission may obtain it. Access is limited, not eliminated.
- **Rotation:** does not revoke old links until each creator chooses "Make a new link". An all-links invalidation would need a backend change and is out of scope.
- **Unconfirmed AWS behavior:** the guided-flow ordering, a `REVIEW_IN_PROGRESS` stack holding no resources, deleting that stack, `--no-execute-changeset` with `--guided`, and Spotlight and backup exposure of a F2 file are read from source or documentation and not observed.
- **Stage B residue:** the managed `aws-sam-cli-managed-default` stack and its versioned bucket have their own lifecycle and are removed only at Teardown, after a shared-use check.
- **Mobile layouts and the guided tour:** not part of the MVP.
- **Browser photo upload, real-S3 header enforcement, index lag, `HeadObject` 404 versus 403:** unproven until Step 7 passes. Listed as unverified in the README if Step 6 stays blocked.
- **If Step 6 stays blocked:** the demo is the local stack and the submission says no deployed demo was verified.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1"] },
    { "id": 1, "tasks": ["1.2", "1.3"] },
    { "id": 2, "tasks": ["1.4", "1.5"] },
    { "id": 3, "tasks": ["2"] },
    { "id": 4, "tasks": ["3.1", "3.2"] },
    { "id": 5, "tasks": ["3.3", "3.4", "3.5"] },
    { "id": 6, "tasks": ["3.6"] },
    { "id": 7, "tasks": ["3.7"] },
    { "id": 8, "tasks": ["3.8"] },
    { "id": 9, "tasks": ["3.9"] },
    { "id": 10, "tasks": ["4"] },
    { "id": 11, "tasks": ["5.1", "5.2"] },
    { "id": 12, "tasks": ["5.3"] },
    { "id": 13, "tasks": ["5.4", "5.5", "5.6"] },
    { "id": 14, "tasks": ["6"] },
    { "id": 15, "tasks": ["7.1", "7.2", "7.3"] },
    { "id": 16, "tasks": ["7.4", "7.5"] },
    { "id": 17, "tasks": ["7.6", "7.7"] },
    { "id": 18, "tasks": ["8"] },
    { "id": 19, "tasks": ["9.1"] },
    { "id": 20, "tasks": ["9.2"] },
    { "id": 21, "tasks": ["9.3", "9.4", "9.5"] },
    { "id": 22, "tasks": ["9.6"] },
    { "id": 23, "tasks": ["9.7"] },
    { "id": 24, "tasks": ["9.8"] },
    { "id": 25, "tasks": ["9.9"] },
    { "id": 26, "tasks": ["9.10"] },
    { "id": 27, "tasks": ["9.11"] },
    { "id": 28, "tasks": ["9.12"] },
    { "id": 29, "tasks": ["9.13"] },
    { "id": 30, "tasks": ["9.14"] },
    { "id": 31, "tasks": ["9.15", "9.16", "9.18", "9.19"] },
    { "id": 32, "tasks": ["9.17", "9.20"] },
    { "id": 33, "tasks": ["10"] },
    { "id": 34, "tasks": ["11.1"] },
    { "id": 35, "tasks": ["11.2"] },
    { "id": 36, "tasks": ["11.3"] },
    { "id": 37, "tasks": ["11.4"] },
    { "id": 38, "tasks": ["11.5"] },
    { "id": 39, "tasks": ["11.6", "11.7"] },
    { "id": 40, "tasks": ["11.8"] },
    { "id": 41, "tasks": ["12"] },
    { "id": 42, "tasks": ["13.1", "13.2"] },
    { "id": 43, "tasks": ["13.3"] },
    { "id": 44, "tasks": ["13.4"] },
    { "id": 45, "tasks": ["13.5"] },
    { "id": 46, "tasks": ["13.6"] },
    { "id": 47, "tasks": ["13.7"] },
    { "id": 48, "tasks": ["13.8"] },
    { "id": 49, "tasks": ["13.9"] },
    { "id": 50, "tasks": ["13.10"] },
    { "id": 51, "tasks": ["13.11"] },
    { "id": 52, "tasks": ["13.12"] },
    { "id": 53, "tasks": ["13.13"] },
    { "id": 54, "tasks": ["13.14"] },
    { "id": 55, "tasks": ["13.15"] },
    { "id": 56, "tasks": ["13.16"] },
    { "id": 57, "tasks": ["14"] },
    { "id": 58, "tasks": ["15.1"] },
    { "id": 59, "tasks": ["15.2"] },
    { "id": 60, "tasks": ["15.3"] },
    { "id": 61, "tasks": ["15.4"] },
    { "id": 62, "tasks": ["16"] },
    { "id": 63, "tasks": ["17.1", "17.2"] },
    { "id": 64, "tasks": ["17.3"] },
    { "id": 65, "tasks": ["17.4"] },
    { "id": 66, "tasks": ["17.5"] },
    { "id": 67, "tasks": ["17.6", "17.7"] },
    { "id": 68, "tasks": ["17.8"] },
    { "id": 69, "tasks": ["18"] },
    { "id": 70, "tasks": ["19.1"] },
    { "id": 71, "tasks": ["19.2"] },
    { "id": 72, "tasks": ["19.3", "19.4", "19.5"] },
    { "id": 73, "tasks": ["19.6"] },
    { "id": 74, "tasks": ["19.7"] },
    { "id": 75, "tasks": ["20"] },
    { "id": 76, "tasks": ["21.1"] },
    { "id": 77, "tasks": ["21.2"] },
    { "id": 78, "tasks": ["21.3"] }
  ]
}
```
