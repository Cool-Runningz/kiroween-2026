import {
  CopyObjectCommand,
  DeleteObjectCommand,
  DeleteObjectsCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
  type S3ClientConfig,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { DOWNLOAD_URL_TTL_SECONDS, UPLOAD_URL_TTL_SECONDS } from "./fileConstants";

export interface ObjectStore {
  /** Presigned PUT for uploads/pending/<diskId>/<fileId>. Signs Content-Length and Content-Type. */
  createUploadUrl(input: {
    diskId: string;
    fileId: string;
    sizeBytes: number;
    mimeType: string;
  }): Promise<{ url: string; expiresAt: string }>;

  /** Presigned GET for uploads/committed/<diskId>/<fileId> with attachment disposition. */
  createDownloadUrl(input: {
    diskId: string;
    fileId: string;
    mimeType: string;
    fileName: string;
    /** When set, disposition becomes `attachment; filename="<downloadName>"`. Caller passes a sanitized value. */
    downloadName?: string;
    /** Defaults to DOWNLOAD_URL_TTL_SECONDS. */
    ttlSeconds?: number;
  }): Promise<{ url: string; expiresAt: string }>;

  /** HeadObject. Returns null on 404. Throws on every other error, including 403. */
  headObject(key: string): Promise<{ sizeBytes: number; contentType: string } | null>;

  /** Ranged GET of the first byteCount bytes. Returns null when the object is missing. */
  readFirstBytes(key: string, byteCount: number): Promise<Buffer | null>;

  copyObject(fromKey: string, toKey: string): Promise<void>;

  /** Best-effort single delete. Resolves even if the key was already gone. */
  deleteObject(key: string): Promise<void>;

  /** Batched delete (chunks of at most 1000). Reports per-key failures instead of throwing. */
  deleteObjects(keys: string[]): Promise<{ failedKeys: string[] }>;

  /** Lists every key under a prefix, following pagination. */
  listByPrefix(prefix: string): Promise<string[]>;
}

const DELETE_BATCH_SIZE = 1000;

/** Log only the error name and a fixed context label. Never URLs, keys, credentials or bodies. */
function logError(err: unknown, context: string): void {
  const errorName = err instanceof Error ? err.name : "UnknownError";
  console.error(JSON.stringify({ errorName, context }));
}

function statusOf(err: unknown): number | undefined {
  return (err as { $metadata?: { httpStatusCode?: number } })?.$metadata?.httpStatusCode;
}

function isNotFound(err: unknown): boolean {
  const name = (err as { name?: string })?.name;
  return name === "NotFound" || name === "NoSuchKey" || statusOf(err) === 404;
}

function bucketName(): string {
  const name = process.env.BUCKET_NAME;
  if (!name) throw new Error("BUCKET_NAME is not set");
  return name;
}

/**
 * Local MinIO credentials come from env vars (set via template parameters) and are used
 * only when S3_ENDPOINT is set. When deployed, no credentials are passed, so the SDK
 * uses its default chain (the Lambda's IAM role).
 */
function clientConfig(endpoint: string | undefined): S3ClientConfig {
  const config: S3ClientConfig = {
    // WHEN_REQUIRED keeps presigned PUT URLs free of x-amz-checksum-* parameters.
    requestChecksumCalculation: "WHEN_REQUIRED",
    responseChecksumValidation: "WHEN_REQUIRED",
  };
  if (!endpoint) return config;

  config.endpoint = endpoint;
  config.forcePathStyle = true;
  config.region = process.env.AWS_REGION || "us-east-1";

  const accessKeyId = process.env.S3_ACCESS_KEY_ID;
  const secretAccessKey = process.env.S3_SECRET_ACCESS_KEY;
  if (process.env.S3_ENDPOINT && accessKeyId && secretAccessKey) {
    config.credentials = { accessKeyId, secretAccessKey };
  }
  return config;
}

const clientCache = new Map<string, S3Client>();

function cachedClient(endpoint: string | undefined): S3Client {
  // Key includes the credentials so a changed environment (e.g. in tests) gets a fresh client.
  const cacheKey = [
    endpoint ?? "",
    process.env.S3_ENDPOINT ?? "",
    process.env.S3_ACCESS_KEY_ID ?? "",
    process.env.S3_SECRET_ACCESS_KEY ?? "",
    process.env.AWS_REGION ?? "",
  ].join("|");
  let client = clientCache.get(cacheKey);
  if (!client) {
    client = new S3Client(clientConfig(endpoint));
    clientCache.set(cacheKey, client);
  }
  return client;
}

/** Client for the Lambda's own S3 calls. */
function s3Client(): S3Client {
  return cachedClient(process.env.S3_ENDPOINT || undefined);
}

/** Client used for signing URLs the browser will call. */
function presignClient(): S3Client {
  const publicEndpoint = process.env.S3_PUBLIC_ENDPOINT;
  return publicEndpoint ? cachedClient(publicEndpoint) : s3Client();
}

const pendingKey = (diskId: string, fileId: string) => `uploads/pending/${diskId}/${fileId}`;
const committedKey = (diskId: string, fileId: string) => `uploads/committed/${diskId}/${fileId}`;

class S3ObjectStore implements ObjectStore {
  async createUploadUrl(input: {
    diskId: string;
    fileId: string;
    sizeBytes: number;
    mimeType: string;
  }): Promise<{ url: string; expiresAt: string }> {
    const command = new PutObjectCommand({
      Bucket: bucketName(),
      Key: pendingKey(input.diskId, input.fileId),
      ContentLength: input.sizeBytes,
      ContentType: input.mimeType,
    });
    const expiresAt = new Date(Date.now() + UPLOAD_URL_TTL_SECONDS * 1000).toISOString();
    const url = await getSignedUrl(presignClient(), command, {
      expiresIn: UPLOAD_URL_TTL_SECONDS,
      // Without this only content-length and host are signed.
      signableHeaders: new Set(["content-type"]),
    });
    return { url, expiresAt };
  }

  async createDownloadUrl(input: {
    diskId: string;
    fileId: string;
    mimeType: string;
    fileName: string;
    downloadName?: string;
    ttlSeconds?: number;
  }): Promise<{ url: string; expiresAt: string }> {
    const ttl = input.ttlSeconds ?? DOWNLOAD_URL_TTL_SECONDS;
    const command = new GetObjectCommand({
      Bucket: bucketName(),
      Key: committedKey(input.diskId, input.fileId),
      ResponseContentDisposition: input.downloadName
        ? `attachment; filename="${input.downloadName}"`
        : "attachment",
      ResponseContentType: input.mimeType,
    });
    const expiresAt = new Date(Date.now() + ttl * 1000).toISOString();
    const url = await getSignedUrl(presignClient(), command, { expiresIn: ttl });
    return { url, expiresAt };
  }

  async headObject(key: string): Promise<{ sizeBytes: number; contentType: string } | null> {
    try {
      const res = await s3Client().send(new HeadObjectCommand({ Bucket: bucketName(), Key: key }));
      return { sizeBytes: res.ContentLength ?? 0, contentType: res.ContentType ?? "" };
    } catch (err) {
      if (isNotFound(err)) return null;
      logError(err, "objectStore.headObject");
      throw err;
    }
  }

  async readFirstBytes(key: string, byteCount: number): Promise<Buffer | null> {
    try {
      const res = await s3Client().send(
        new GetObjectCommand({
          Bucket: bucketName(),
          Key: key,
          Range: `bytes=0-${byteCount - 1}`,
        })
      );
      if (!res.Body) return Buffer.alloc(0);
      return Buffer.from(await res.Body.transformToByteArray());
    } catch (err) {
      // 416 means the range is unsatisfiable (empty object); treat like missing.
      if (isNotFound(err) || statusOf(err) === 416) return null;
      logError(err, "objectStore.readFirstBytes");
      throw err;
    }
  }

  async copyObject(fromKey: string, toKey: string): Promise<void> {
    try {
      const bucket = bucketName();
      await s3Client().send(
        new CopyObjectCommand({
          Bucket: bucket,
          Key: toKey,
          // Keys contain only UUIDs, slashes and fixed prefixes; encode defensively anyway.
          CopySource: encodeURIComponent(`${bucket}/${fromKey}`).replace(/%2F/g, "/"),
        })
      );
    } catch (err) {
      logError(err, "objectStore.copyObject");
      throw err;
    }
  }

  async deleteObject(key: string): Promise<void> {
    try {
      await s3Client().send(new DeleteObjectCommand({ Bucket: bucketName(), Key: key }));
    } catch (err) {
      if (isNotFound(err)) return;
      logError(err, "objectStore.deleteObject");
      throw err;
    }
  }

  async deleteObjects(keys: string[]): Promise<{ failedKeys: string[] }> {
    const failedKeys: string[] = [];
    for (let i = 0; i < keys.length; i += DELETE_BATCH_SIZE) {
      const batch = keys.slice(i, i + DELETE_BATCH_SIZE);
      try {
        const res = await s3Client().send(
          new DeleteObjectsCommand({
            Bucket: bucketName(),
            Delete: { Objects: batch.map((Key) => ({ Key })), Quiet: true },
          })
        );
        // A 200 response can still carry per-key failures.
        for (const e of res.Errors ?? []) {
          if (e.Key) failedKeys.push(e.Key);
        }
      } catch (err) {
        logError(err, "objectStore.deleteObjects");
        failedKeys.push(...batch);
      }
    }
    return { failedKeys };
  }

  async listByPrefix(prefix: string): Promise<string[]> {
    const keys: string[] = [];
    let continuationToken: string | undefined;
    try {
      do {
        const res = await s3Client().send(
          new ListObjectsV2Command({
            Bucket: bucketName(),
            Prefix: prefix,
            ContinuationToken: continuationToken,
          })
        );
        for (const obj of res.Contents ?? []) {
          if (obj.Key) keys.push(obj.Key);
        }
        continuationToken = res.IsTruncated ? res.NextContinuationToken : undefined;
      } while (continuationToken);
    } catch (err) {
      logError(err, "objectStore.listByPrefix");
      throw err;
    }
    return keys;
  }
}

let store: ObjectStore | null = null;

export function getObjectStore(): ObjectStore {
  if (!store) store = new S3ObjectStore();
  return store;
}
