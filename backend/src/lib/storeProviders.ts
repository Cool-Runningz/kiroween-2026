import { getFileStore } from "./fileStore";
import type { FileStore } from "./fileStore";
import { getObjectStore } from "./objectStore";
import type { ObjectStore } from "./objectStore";

// Shared injection point for the file and object stores, used by both the files and
// disks modules so a test injects each fake once.

let fileStoreOverride: FileStore | null = null;
let objectStoreOverride: ObjectStore | null = null;

/** Tests inject a fake here; pass null to restore the DynamoDB-backed default. */
export function setFileStore(store: FileStore | null): void {
  fileStoreOverride = store;
}

/** Tests inject a fake here; pass null to restore the S3-backed default. */
export function setObjectStore(store: ObjectStore | null): void {
  objectStoreOverride = store;
}

export function currentFileStore(): FileStore {
  return fileStoreOverride ?? getFileStore();
}

export function currentObjectStore(): ObjectStore {
  return objectStoreOverride ?? getObjectStore();
}
