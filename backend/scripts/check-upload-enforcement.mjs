// Checks whether local MinIO enforces the signed Content-Length and Content-Type on a
// presigned PUT, and whether HeadObject on a missing key answers 404 or 403.
// The enforcement result is data, not a failure: exit is non-zero only when the control
// upload or the checksum-parameter check fails (or MinIO is unreachable).
//
// Usage (from backend/): node scripts/check-upload-enforcement.mjs
// Optional env overrides: S3_LOCAL_ENDPOINT, BUCKET_NAME, MINIO_ROOT_USER, MINIO_ROOT_PASSWORD
//
// Signed URLs and credentials are never printed.

import { randomUUID } from "node:crypto";
import {
  S3Client,
  PutObjectCommand,
  HeadObjectCommand,
  DeleteObjectCommand,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

const endpoint = process.env.S3_LOCAL_ENDPOINT ?? "http://localhost:9000";
const bucket = process.env.BUCKET_NAME ?? "floppygram-local-bucket";
const SIGNED_LENGTH = 1000;
const SIGNED_TYPE = "image/png";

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

const runId = randomUUID();
const keyFor = (name) => `uploads/pending/enforcement-check-${runId}/${name}`;
const createdKeys = [];
let hardFailure = false;

function report(status, label, detail) {
  console.log(`${status}  ${label}${detail ? ` - ${detail}` : ""}`);
}

async function signedUrlFor(key) {
  return getSignedUrl(
    client,
    new PutObjectCommand({
      Bucket: bucket,
      Key: key,
      ContentLength: SIGNED_LENGTH,
      ContentType: SIGNED_TYPE,
    }),
    { expiresIn: 900, signableHeaders: new Set(["content-type"]) },
  );
}

async function put(url, body, contentType) {
  try {
    const res = await fetch(url, { method: "PUT", body, headers: { "Content-Type": contentType } });
    const text = await res.text();
    const code = /<Code>([^<]+)<\/Code>/.exec(text)?.[1];
    return { status: res.status, code };
  } catch (err) {
    return { status: 0, code: err?.cause?.code ?? err?.name ?? "network-error" };
  }
}

async function exists(key) {
  try {
    await client.send(new HeadObjectCommand({ Bucket: bucket, Key: key }));
    return true;
  } catch (err) {
    if (err?.$metadata?.httpStatusCode === 404) return false;
    throw err;
  }
}

try {
  const bytes = (n) => Buffer.alloc(n, 0x61);

  // (a) Length mismatch: signed 1000, send 2000 (longer) and 500 (shorter).
  for (const [label, size] of [["longer", 2000], ["shorter", 500]]) {
    const key = keyFor(`length-${label}`);
    const url = await signedUrlFor(key);
    const r = await put(url, bytes(size), SIGNED_TYPE);
    const stored = r.status >= 200 && r.status < 300 && (await exists(key));
    if (stored) createdKeys.push(key);
    if (r.status >= 400 || r.status === 0) {
      report("PASS", `(a) length mismatch (${label}: ${size} vs signed ${SIGNED_LENGTH}) rejected`, `HTTP ${r.status} ${r.code ?? ""}`.trim());
    } else {
      report("INFO", `(a) length mismatch (${label}: ${size} vs signed ${SIGNED_LENGTH}) NOT rejected`, `HTTP ${r.status}, object stored: ${stored}`);
    }
  }

  // (b) Type mismatch: correct length, different Content-Type.
  {
    const key = keyFor("type-mismatch");
    const url = await signedUrlFor(key);
    const r = await put(url, bytes(SIGNED_LENGTH), "text/html");
    const stored = r.status >= 200 && r.status < 300 && (await exists(key));
    if (stored) createdKeys.push(key);
    if (r.status >= 400 || r.status === 0) {
      report("PASS", `(b) type mismatch (text/html vs signed ${SIGNED_TYPE}) rejected`, `HTTP ${r.status} ${r.code ?? ""}`.trim());
    } else {
      report("INFO", `(b) type mismatch (text/html vs signed ${SIGNED_TYPE}) NOT rejected`, `HTTP ${r.status}, object stored: ${stored}`);
    }
  }

  // (c) Control: correct length and type must succeed.
  {
    const key = keyFor("control");
    const url = await signedUrlFor(key);
    const r = await put(url, bytes(SIGNED_LENGTH), SIGNED_TYPE);
    if (r.status >= 200 && r.status < 300 && (await exists(key))) {
      createdKeys.push(key);
      report("PASS", "(c) control upload with matching length and type accepted", `HTTP ${r.status}`);
    } else {
      hardFailure = true;
      report("FAIL", "(c) control upload with matching length and type", `HTTP ${r.status} ${r.code ?? ""}`.trim());
    }
  }

  // (d) No checksum parameters; confirm the signed headers.
  {
    const url = new URL(await signedUrlFor(keyFor("checksum-check")));
    const names = [...url.searchParams.keys()].map((k) => k.toLowerCase());
    const bad = names.filter((n) => n.startsWith("x-amz-checksum-") || n === "x-amz-sdk-checksum-algorithm");
    const signedHeaders = url.searchParams.get("X-Amz-SignedHeaders");
    if (bad.length === 0) {
      report("PASS", "(d) signed URL has no x-amz-checksum-* or x-amz-sdk-checksum-algorithm parameter");
    } else {
      hardFailure = true;
      report("FAIL", "(d) signed URL carries checksum parameters", bad.join(", "));
    }
    const expectedHeaders = "content-length;content-type;host";
    report(signedHeaders === expectedHeaders ? "PASS" : "INFO", "(d) X-Amz-SignedHeaders", signedHeaders);
  }

  // (e) HeadObject on a missing key with application credentials: 404 or 403?
  {
    try {
      await client.send(new HeadObjectCommand({ Bucket: bucket, Key: keyFor("does-not-exist") }));
      report("INFO", "(e) HeadObject on a missing key unexpectedly succeeded");
    } catch (err) {
      const status = err?.$metadata?.httpStatusCode;
      report("INFO", "(e) HeadObject on a missing key", `HTTP ${status} (${err?.name})`);
      console.log(
        status === 404
          ? "     MinIO answers 404 for a missing key with these credentials."
          : "     MinIO did not answer 404; headObject would rethrow this.",
      );
    }
  }
} catch (err) {
  hardFailure = true;
  const refused = err?.code === "ECONNREFUSED" || err?.cause?.code === "ECONNREFUSED";
  console.error(`Check could not complete: ${refused ? `connection refused at ${endpoint}` : err?.name || err?.message || String(err)}`);
} finally {
  for (const key of createdKeys) {
    try {
      await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
    } catch {
      // best effort cleanup; the 7-day lifecycle rule covers leftovers
    }
  }
  client.destroy();
}

process.exitCode = hardFailure ? 1 : 0;
