# Local demo runbook

How to run Floppygram on this machine and rebuild a Demo disk. This is the last rung of the fallback ladder (see below). It needs no AWS account. The commands come from the "Local development" and Phase 2 to 4 sections of `README.md`. This file holds no tokens, links or secrets, and neither should anything you add to it.

## Who starts what

- The user starts SAM Local and Vite in their own terminals, because both keep running and need their own window.
- Docker containers (DynamoDB Local, MinIO) and the two one-off scripts can be started by the user or by Kiro. Kiro does not start SAM Local or Vite.
- The user's MinIO credentials stay in the user's shell and in `backend/env.json`. Kiro never prints them.

## The five services

| Service | Port | Started with |
| --- | --- | --- |
| DynamoDB Local | 8000 | Docker |
| MinIO (S3 stand-in), API | 9000 | Docker |
| MinIO console | 9001 | Same container as MinIO |
| SAM Local (the API) | 3000 | `sam local start-api` |
| Vite dev server (the app) | 5173 | `npm run dev` |

The MinIO API and console are the same container, so the table lists five rows but four processes to start.

## Pre-flight

Do these before starting anything.

1. **Check the ports.** Run this from any directory:

   ```bash
   lsof -nP -iTCP:8000 -iTCP:9000 -iTCP:9001 -iTCP:3000 -iTCP:5173 -sTCP:LISTEN
   ```

   A port that is already listening usually means that service is already running. Reuse it instead of starting a second copy. If something unrelated holds a port, stop and sort that out first.

2. **Check `SHARE_TOKEN_SECRET` without printing it.** From the repo root, this prints only whether the key exists and a length category, never the value:

   ```bash
   node -e 'const e=require("./backend/env.json").FloppygramFunction||{};const v=e.SHARE_TOKEN_SECRET;console.log(typeof v!=="string"||!v?"SHARE_TOKEN_SECRET: missing":v.startsWith("<")?"SHARE_TOKEN_SECRET: still the placeholder":"SHARE_TOKEN_SECRET: present, "+(v.length>=64?"length ok (64 or more)":"length short (under 64)"))'
   ```

   `backend/env.json.example` suggests `openssl rand -hex 32`, which gives 64 characters. If the key is missing or still the placeholder, the user fills it in themselves. Do not paste the value into chat or into any file that is tracked.

3. **Check the rest of `backend/env.json`.** It should hold the MinIO access key and secret key you chose, and the other keys listed in `backend/env.json.example`. `env.json` is gitignored.

4. **Check the table and bucket exist.** Both are in memory or freshly started, so they are the first thing to be missing after a restart. If DynamoDB Local was just started, run the table script. If MinIO was just started, run the bucket script. Both are safe to run again.

## Start commands

Copied from `README.md`. Run each long-running command in its own terminal.

1. **DynamoDB Local** (needs Docker):

   ```bash
   docker run --rm -p 8000:8000 amazon/dynamodb-local \
     -jar DynamoDBLocal.jar -sharedDb -inMemory
   ```

2. **Create the table**, from `backend/`:

   ```bash
   node scripts/create-local-table.mjs
   ```

3. **MinIO** (needs Docker). Use your own local-only credentials in place of the two placeholders, and do not commit them:

   ```bash
   docker run -d --name floppygram-minio -p 9000:9000 -p 9001:9001 \
     -e MINIO_ROOT_USER=<your local user> \
     -e MINIO_ROOT_PASSWORD=<your local password> \
     -e MINIO_API_CORS_ALLOW_ORIGIN=http://localhost:5173 \
     ghcr.io/coollabsio/minio:RELEASE.2025-10-15T17-29-55Z \
     server /data --console-address ":9001"
   ```

   Wait a few seconds, then check it: `curl http://localhost:9000/minio/health/live`

4. **Create the bucket**, from `backend/`. The script reads `MINIO_ROOT_USER` and `MINIO_ROOT_PASSWORD` from your environment, so export the same values you gave the container first:

   ```bash
   node scripts/create-local-bucket.mjs
   ```

5. **SAM Local**, from `backend/` (the user runs this):

   ```bash
   sam build
   sam local start-api --port 3000 --env-vars env.json
   ```

6. **Vite dev server**, from `frontend/` (the user runs this):

   ```bash
   npm run dev
   ```

   Open `http://localhost:5173` in the browser.

If a container named `floppygram-minio` already exists from an earlier run, `docker run` for MinIO will refuse. Start the existing one with `docker start floppygram-minio` instead.

## Warning: a DynamoDB Local restart erases everything

DynamoDB Local runs with `-inMemory`. If it stops or restarts, every disk, every Share_Link and every management identity is gone, and any management token issued before then stops working. The table script has to be run again. Do not restart it during or just before a demo. After any restart, rebuild the Demo disk with the clicks below.

The photos in MinIO may still be there, but nothing points to them any more.

## Manual clicks to rebuild a Demo disk

Use these after a restart, or on a fresh setup. Allow a few minutes.

1. Open the app and start a new disk (create).
2. Choose how it looks: plastic colour and label style. The Kiro purple plastic gives the Kiro Edition treatment, if you want it for the demo.
3. Give it a name and a creator label.
4. Add a photo with the file picker (JPEG, PNG or WebP, under 10 MB).
5. Add a letter (a note) and type a few warm lines.
6. Add a link, with a short label.
7. Save the disk. Wait for the save status to confirm it. Save is blocked while an upload is still running.
8. Open Share and turn sharing on.
9. Copy the link with the copy button, and open it in a private window to check the recipient view.

Keep the copied link and the management link in your own notes or password manager, not in this repo. If you need a spare, repeat the steps for a second disk.

## Fallback ladder

This local stack is the last rung that still runs the real app. Screenshots only show it. In order of preference:

1. The live deployed link.
2. The spare link.
3. The recording from a passing run.
4. This local stack.
5. Screenshots.

Whichever rung is used, the submission says so.

### Cutoff rule (task 9.1, Decision 1C)
Proposed by the assistant under the user's delegation, changeable at any time. All times Eastern (ET), assuming the user is on Eastern time. The Kiroween 2026 submission period ends Friday 2026-12-04 at 2:00 pm Pacific (5:00 pm ET).
- D1, first successful deploy by Wed 2026-12-02 11:00 pm ET. If missed, AWS deployment stops. This local stack plus a recording is the submission path.
- D2, real-AWS verification finished by Thu 2026-12-03 3:00 pm ET. If missed, submit what is verified and say so honestly.
- D3, demo recording frozen by Thu 2026-12-03 9:00 pm ET. Hard freeze. Nothing changes after it except a blocker.
- Submission target: Fri 2026-12-04 by 12:00 pm ET, five hours before the deadline.
This local demo is prepared in parallel, so the fallback is ready if a date is missed.
