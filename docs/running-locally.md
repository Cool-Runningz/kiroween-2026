# Running Floppygram locally

This runs everything on your machine with no AWS account. You need Node.js, Docker, and the [AWS SAM CLI](https://docs.aws.amazon.com/serverless-application-model/latest/developerguide/install-sam-cli.html). Use one terminal per long-running command (steps 1, 2, 5 and 6). The per-phase notes are in [development-notes.md](development-notes.md).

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
