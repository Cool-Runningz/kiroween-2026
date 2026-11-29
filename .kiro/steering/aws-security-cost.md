---
inclusion: always
---

# Floppygram — AWS Security and Cost Guardrails

## AWS Services in Use

| Service | Role | Free Tier Status |
|---------|------|------------------|
| Lambda | Backend logic — single function with internal routing | **Always free:** 1M requests + 400K GB-sec/month |
| DynamoDB | Disk records, file metadata, access info, token hashes | **Always free:** 25 GB + 25 RCU/25 WCU |
| API Gateway (REST) | Public API entry point | **12-month free** (legacy accounts) or credits (new accounts): 1M calls/month |
| S3 | Uploaded photos — private bucket only | **12-month free** (legacy accounts) or credits (new accounts): 5 GB + 20K GET + 2K PUT/month |

**Important:** AWS changed the Free Tier on July 15, 2025. Accounts created before that date keep the legacy 12-month tier. Accounts created after get a 6-month credit-based plan ($100-200 credits). Lambda and DynamoDB are always-free regardless of account type. Do not assume free-tier eligibility — verify your account creation date and current terms at https://aws.amazon.com/free before deploying.

## Why Serverless Keeps Costs Near Zero

The serverless stack (Lambda + API Gateway + DynamoDB + S3) avoids the main AWS surprise costs:
- **No EC2 instances** — no always-on compute charges
- **No public IPv4 addresses** — $0.005/hour (~$3.60/month each) since Feb 2024, but serverless does not allocate them
- **No NAT Gateway** — $32/month, not needed since Lambda accesses S3/DynamoDB directly
- **DynamoDB always-free** covers 25 GB storage, plenty for disk metadata
- **Lambda always-free** covers 1M invocations/month

The only services that could incur charges after the free tier expires are API Gateway ($3.50/million REST calls) and S3 (~$0.023/GB/month storage). For hackathon-scale traffic, these are negligible.

## Security Patterns

- S3 bucket is private — objects never permanently public
- Backend generates short-lived signed S3 URLs for upload and download
- Access tokens are cryptographically secure random values; store hashes, never raw tokens
- Management tokens never exposed in recipient URLs or application logs
- Backend validates file extensions, MIME types, and enforces size limits
- S3 downloads use Content-Disposition: attachment to prevent serving HTML/scripts as executable content
- Verify uploads (HEAD object check) before marking as saved
- Delete S3 files when a disk is permanently deleted
- Enforce ownership and sharing revocation server-side

## Known Limitation

Revoking a share link prevents future access through that link, but an already-issued signed download URL remains valid until it expires. Keep signed URL TTL short.

## Cost Safeguards

- Set up billing alerts BEFORE deploying anything:
  1. AWS Console -> Billing -> Billing preferences -> Enable Free Tier Usage Alerts
  2. CloudWatch -> Alarms -> Create alarm on EstimatedCharges metric at $5 threshold
- Use DynamoDB on-demand mode (no over-provisioning risk)
- Add S3 lifecycle rule to delete orphaned/pending uploads after N days
- Keep Lambda function lightweight
- Document teardown instructions for post-hackathon cleanup
- Data transfer OUT is the biggest hidden cost ($0.09/GB after 100 GB/month) — unlikely at hackathon scale but worth monitoring
- If AWS becomes an obstacle to completing the project, recommend a simpler alternative
