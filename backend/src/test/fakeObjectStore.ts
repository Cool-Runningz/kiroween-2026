import { DOWNLOAD_URL_TTL_SECONDS, UPLOAD_URL_TTL_SECONDS } from "../lib/fileConstants";
import type { ObjectStore } from "../lib/objectStore";

interface StoredObject {
  sizeBytes: number;
  contentType: string;
  firstBytes: Buffer;
}

const pendingKey = (diskId: string, fileId: string) => `uploads/pending/${diskId}/${fileId}`;

/** Maximum bytes kept as "first bytes" per object; ample for magic-number checks. */
const FIRST_BYTES_LIMIT = 64;

/**
 * In-memory ObjectStore for unit and property tests. Mirrors the observable rules of the
 * real store: missing objects read as null, copy of a missing source throws, deletes of
 * missing keys succeed, and listing filters by prefix.
 */
export class FakeObjectStore implements ObjectStore {
  private readonly objects = new Map<string, StoredObject>();
  private readonly headErrors = new Map<string, number>();
  private readonly deleteFailures = new Set<string>();
  private pageSize = Infinity;

  /** Number of list pages fetched by listByPrefix calls since construction or reset. */
  listPageCount = 0;

  /** Inputs of every createDownloadUrl call, in order. */
  readonly downloadCalls: Array<{
    diskId: string;
    fileId: string;
    mimeType: string;
    fileName: string;
    downloadName?: string;
    ttlSeconds?: number;
  }> = [];

  // ---- ObjectStore ----

  async createUploadUrl(input: {
    diskId: string;
    fileId: string;
    sizeBytes: number;
    mimeType: string;
  }): Promise<{ url: string; expiresAt: string }> {
    return {
      url: `fake://upload/${input.diskId}/${input.fileId}`,
      expiresAt: new Date(Date.now() + UPLOAD_URL_TTL_SECONDS * 1000).toISOString(),
    };
  }

  async createDownloadUrl(input: {
    diskId: string;
    fileId: string;
    mimeType: string;
    fileName: string;
    downloadName?: string;
    ttlSeconds?: number;
  }): Promise<{ url: string; expiresAt: string }> {
    this.downloadCalls.push({ ...input });
    return {
      url: `fake://download/${input.diskId}/${input.fileId}`,
      expiresAt: new Date(
        Date.now() + (input.ttlSeconds ?? DOWNLOAD_URL_TTL_SECONDS) * 1000
      ).toISOString(),
    };
  }

  async headObject(key: string): Promise<{ sizeBytes: number; contentType: string } | null> {
    const status = this.headErrors.get(key);
    if (status !== undefined) {
      throw Object.assign(new Error(`Forced HeadObject error ${status}`), {
        name: status === 403 ? "Forbidden" : "FakeHeadError",
        $metadata: { httpStatusCode: status },
      });
    }
    const obj = this.objects.get(key);
    return obj ? { sizeBytes: obj.sizeBytes, contentType: obj.contentType } : null;
  }

  async readFirstBytes(key: string, byteCount: number): Promise<Buffer | null> {
    const obj = this.objects.get(key);
    if (!obj) return null;
    return Buffer.from(obj.firstBytes.subarray(0, byteCount));
  }

  async copyObject(fromKey: string, toKey: string): Promise<void> {
    const source = this.objects.get(fromKey);
    if (!source) {
      throw Object.assign(new Error("NoSuchKey"), {
        name: "NoSuchKey",
        $metadata: { httpStatusCode: 404 },
      });
    }
    this.objects.set(toKey, { ...source, firstBytes: Buffer.from(source.firstBytes) });
  }

  async deleteObject(key: string): Promise<void> {
    if (this.deleteFailures.has(key)) {
      throw Object.assign(new Error("Forced delete failure"), { name: "InternalError" });
    }
    this.objects.delete(key);
  }

  async deleteObjects(keys: string[]): Promise<{ failedKeys: string[] }> {
    const failedKeys: string[] = [];
    for (const key of keys) {
      if (this.deleteFailures.has(key)) failedKeys.push(key);
      else this.objects.delete(key);
    }
    return { failedKeys };
  }

  async listByPrefix(prefix: string): Promise<string[]> {
    const matching = [...this.objects.keys()].filter((k) => k.startsWith(prefix)).sort();
    const keys: string[] = [];
    // Walk in pages, as the real store follows continuation tokens.
    let offset = 0;
    do {
      const page = matching.slice(offset, offset + this.pageSize);
      this.listPageCount += 1;
      keys.push(...page);
      offset += this.pageSize;
    } while (offset < matching.length);
    return keys;
  }

  // ---- Test helpers ----

  /** Simulates the browser having PUT an object to uploads/pending/<diskId>/<fileId>. */
  seedPendingUpload(diskId: string, fileId: string, bytes: Buffer, contentType: string): void {
    this.seedObject(pendingKey(diskId, fileId), bytes, contentType);
  }

  /** Stores an object at any key. `sizeBytes` defaults to bytes.length; override to simulate mismatches. */
  seedObject(key: string, bytes: Buffer, contentType: string, sizeBytes?: number): void {
    this.objects.set(key, {
      sizeBytes: sizeBytes ?? bytes.length,
      contentType,
      firstBytes: Buffer.from(bytes.subarray(0, FIRST_BYTES_LIMIT)),
    });
  }

  /** Makes headObject(key) throw an error carrying the given HTTP status (e.g. 403). */
  forceHeadError(key: string, status: number): void {
    this.headErrors.set(key, status);
  }

  /** Makes deleteObject throw and deleteObjects report these keys as failed. They stay stored. */
  forceDeleteFailure(keys: string[]): void {
    for (const key of keys) this.deleteFailures.add(key);
  }

  /** Caps keys per list page so tests can force pagination. */
  setPageSize(size: number): void {
    if (!Number.isInteger(size) || size < 1) throw new Error("Page size must be a positive integer");
    this.pageSize = size;
  }

  /** All stored keys, sorted. */
  allKeys(): string[] {
    return [...this.objects.keys()].sort();
  }

  has(key: string): boolean {
    return this.objects.has(key);
  }

  /** Clears objects and all forced behaviours. */
  reset(): void {
    this.objects.clear();
    this.headErrors.clear();
    this.deleteFailures.clear();
    this.pageSize = Infinity;
    this.listPageCount = 0;
    this.downloadCalls.length = 0;
  }
}
