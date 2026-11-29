// Creates the local MinIO bucket and its lifecycle rule. Safe to re-run.
// Mirrors the bucket in backend/template.yaml for local development.
//
// Usage (from backend/): node scripts/create-local-bucket.mjs
// Optional env overrides: S3_LOCAL_ENDPOINT, BUCKET_NAME, MINIO_ROOT_USER, MINIO_ROOT_PASSWORD
//
// CORS NOTE: MinIO Community does not support per-bucket PutBucketCors (it answers
// NotImplemented). Local CORS is the server-wide MINIO_API_CORS_ALLOW_ORIGIN variable
// set when the floppygram-minio container was started (task 1.2), e.g.
// http://localhost:5173. The deployed bucket uses per-bucket CorsRules in template.yaml.
// This script therefore does not touch CORS.
//
// LIFECYCLE: 7-day expiration on the uploads/pending/ prefix only. No rule on
// uploads/committed/.

import {
  S3Client,
  CreateBucketCommand,
  HeadBucketCommand,
  PutBucketLifecycleConfigurationCommand,
  GetBucketLifecycleConfigurationCommand,
} from "@aws-sdk/client-s3";

const endpoint = process.env.S3_LOCAL_ENDPOINT ?? "http://localhost:9000";
const bucket = process.env.BUCKET_NAME ?? "floppygram-local-bucket";
const RULE_ID = "expire-pending-uploads";
const PENDING_PREFIX = "uploads/pending/";

// MinIO's local-only default credentials; override via env if the container uses others.
const client = new S3Client({
  endpoint,
  region: process.env.AWS_REGION ?? "us-east-1",
  forcePathStyle: true,
  requestChecksumCalculation: "WHEN_REQUIRED",
  responseChecksumValidation: "WHEN_REQUIRED",
  credentials: {
    accessKeyId: process.env.MINIO_ROOT_USER ?? "minioadmin",
    secretAccessKey: process.env.MINIO_ROOT_PASSWORD ?? "minioadmin",
  },
});

function isRefused(err) {
  return (
    err?.code === "ECONNREFUSED" ||
    err?.cause?.code === "ECONNREFUSED" ||
    err?.cause?.errors?.some?.((e) => e?.code === "ECONNREFUSED")
  );
}

try {
  console.log(`Ensuring bucket '${bucket}' at ${endpoint} ...`);
  let exists = false;
  try {
    await client.send(new HeadBucketCommand({ Bucket: bucket }));
    exists = true;
  } catch (err) {
    if (err?.$metadata?.httpStatusCode !== 404 && err?.name !== "NotFound") throw err;
  }
  if (exists) {
    console.log(`Bucket '${bucket}' already exists.`);
  } else {
    await client.send(new CreateBucketCommand({ Bucket: bucket }));
    console.log(`Bucket '${bucket}' created.`);
  }

  // PutBucketLifecycleConfiguration replaces the whole configuration, so re-running is idempotent.
  await client.send(
    new PutBucketLifecycleConfigurationCommand({
      Bucket: bucket,
      LifecycleConfiguration: {
        Rules: [
          {
            ID: RULE_ID,
            Status: "Enabled",
            Filter: { Prefix: PENDING_PREFIX },
            Expiration: { Days: 7 },
          },
        ],
      },
    }),
  );

  const readBack = await client.send(new GetBucketLifecycleConfigurationCommand({ Bucket: bucket }));
  const rules = readBack.Rules ?? [];
  console.log("Lifecycle rules:");
  for (const r of rules) {
    const prefix = r.Filter?.Prefix ?? r.Prefix ?? "(none)";
    console.log(`  ${r.ID}: ${r.Status}, prefix '${prefix}', expire after ${r.Expiration?.Days} days`);
  }
  const ok =
    rules.length === 1 &&
    rules[0].Status === "Enabled" &&
    (rules[0].Filter?.Prefix ?? rules[0].Prefix) === PENDING_PREFIX &&
    rules[0].Expiration?.Days === 7;
  if (!ok) {
    console.error("Lifecycle read-back does not match the expected single 7-day rule on uploads/pending/.");
    process.exitCode = 1;
  } else {
    console.log("Lifecycle rule verified (no rule on uploads/committed/).");
  }
} catch (err) {
  console.error(
    `Failed to set up bucket '${bucket}': ${isRefused(err) ? "connection refused" : err?.message || err?.name || String(err)}`,
  );
  if (isRefused(err)) {
    console.error(`Could not connect to ${endpoint}. Is the floppygram-minio container running?`);
  }
  process.exitCode = 1;
} finally {
  client.destroy();
}
