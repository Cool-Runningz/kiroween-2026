import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { KEEP_URL_TTL_SECONDS } from "./fileConstants";
import { getObjectStore } from "./objectStore";

// Offline: presigning is computed locally from dummy credentials. No network, no MinIO.
// Assertions only look at parsed, non-secret parts so a failure never prints a signed URL.

const ENV_KEYS = [
  "BUCKET_NAME",
  "S3_ENDPOINT",
  "S3_PUBLIC_ENDPOINT",
  "S3_ACCESS_KEY_ID",
  "S3_SECRET_ACCESS_KEY",
  "AWS_REGION",
] as const;

const DISK_ID = "11111111-1111-4111-8111-111111111111";
const FILE_ID = "22222222-2222-4222-8222-222222222222";

let saved: Record<string, string | undefined>;

beforeEach(() => {
  saved = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));
  process.env.BUCKET_NAME = "test-bucket";
  process.env.S3_ENDPOINT = "http://internal-s3.test:9000";
  process.env.S3_ACCESS_KEY_ID = "dummy-access-key";
  process.env.S3_SECRET_ACCESS_KEY = "dummy-secret-key";
  process.env.AWS_REGION = "us-east-1";
  delete process.env.S3_PUBLIC_ENDPOINT;
});

afterEach(() => {
  for (const k of ENV_KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
});

async function uploadUrl(): Promise<URL> {
  const { url } = await getObjectStore().createUploadUrl({
    diskId: DISK_ID,
    fileId: FILE_ID,
    sizeBytes: 1234,
    mimeType: "image/png",
  });
  return new URL(url);
}

async function downloadUrl(): Promise<URL> {
  const { url } = await getObjectStore().createDownloadUrl({
    diskId: DISK_ID,
    fileId: FILE_ID,
    mimeType: "image/png",
    fileName: "photo.png",
  });
  return new URL(url);
}

describe("ObjectStore upload URL", () => {
  it("signs exactly content-length, content-type and host", async () => {
    const u = await uploadUrl();
    expect(u.searchParams.get("X-Amz-SignedHeaders")).toBe("content-length;content-type;host");
  });

  it("carries no checksum parameters", async () => {
    const u = await uploadUrl();
    const names = [...u.searchParams.keys()].map((k) => k.toLowerCase());
    expect(names.filter((n) => n.startsWith("x-amz-checksum-"))).toEqual([]);
    expect(names).not.toContain("x-amz-sdk-checksum-algorithm");
  });

  it("targets the pending prefix for the disk and file", async () => {
    const u = await uploadUrl();
    expect(decodeURIComponent(u.pathname)).toBe(`/test-bucket/uploads/pending/${DISK_ID}/${FILE_ID}`);
  });

  it("expires in 900 seconds", async () => {
    const u = await uploadUrl();
    expect(u.searchParams.get("X-Amz-Expires")).toBe("900");
  });

  it("reports an expiresAt about 900 seconds ahead", async () => {
    const before = Date.now();
    const { expiresAt } = await getObjectStore().createUploadUrl({
      diskId: DISK_ID,
      fileId: FILE_ID,
      sizeBytes: 1,
      mimeType: "image/png",
    });
    const delta = Date.parse(expiresAt) - before;
    expect(delta).toBeGreaterThanOrEqual(899_000);
    expect(delta).toBeLessThanOrEqual(901_000);
  });
});

describe("ObjectStore download URL", () => {
  it("forces attachment disposition and the response content type", async () => {
    const u = await downloadUrl();
    expect(u.searchParams.get("response-content-disposition")).toBe("attachment");
    expect(u.searchParams.get("response-content-type")).toBe("image/png");
  });

  it("targets the committed prefix for the disk and file", async () => {
    const u = await downloadUrl();
    expect(decodeURIComponent(u.pathname)).toBe(`/test-bucket/uploads/committed/${DISK_ID}/${FILE_ID}`);
  });

  it("expires in 300 seconds", async () => {
    const u = await downloadUrl();
    expect(u.searchParams.get("X-Amz-Expires")).toBe("300");
  });
});

describe("ObjectStore download URL options", () => {
  const base = { diskId: DISK_ID, fileId: FILE_ID, mimeType: "image/png", fileName: "x.png" };

  it("adds the file name to the disposition and keeps the stored content type", async () => {
    const { url } = await getObjectStore().createDownloadUrl({ ...base, downloadName: "Beach day.png" });
    const u = new URL(url);
    expect(u.searchParams.get("response-content-disposition")).toBe('attachment; filename="Beach day.png"');
    expect(u.searchParams.get("response-content-type")).toBe("image/png");
    expect(u.searchParams.get("X-Amz-Expires")).toBe("300");
  });

  it("honors ttlSeconds in the signature and in expiresAt", async () => {
    const before = Date.now();
    const { url, expiresAt } = await getObjectStore().createDownloadUrl({ ...base, ttlSeconds: KEEP_URL_TTL_SECONDS });
    expect(new URL(url).searchParams.get("X-Amz-Expires")).toBe("60");
    const delta = Date.parse(expiresAt) - before;
    expect(delta).toBeGreaterThanOrEqual(59_000);
    expect(delta).toBeLessThanOrEqual(61_000);
  });
});

describe("ObjectStore public endpoint", () => {
  it("signs against the public host when S3_PUBLIC_ENDPOINT is set", async () => {
    process.env.S3_PUBLIC_ENDPOINT = "http://public-s3.test:9100";
    const up = await uploadUrl();
    const down = await downloadUrl();
    expect(up.host).toBe("public-s3.test:9100");
    expect(down.host).toBe("public-s3.test:9100");
  });

  it("uses the internal endpoint host when S3_PUBLIC_ENDPOINT is unset", async () => {
    const up = await uploadUrl();
    expect(up.host).toBe("internal-s3.test:9000");
  });
});
