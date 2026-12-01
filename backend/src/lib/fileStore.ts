/**
 * FileStore (Phase 3). The only module that issues DynamoDB calls for File_Items and
 * the Disk_Item counters. Item adding (7.2) and the working-view reads are implemented;
 * the remaining methods still reject until their tasks land.
 * Never log file contents, text, URLs or tokens.
 */

import { ConditionalCheckFailedException, TransactionCanceledException } from "@aws-sdk/client-dynamodb";
import { randomUUID } from "node:crypto";
import {
  BatchWriteCommand,
  DeleteCommand,
  GetCommand,
  QueryCommand,
  TransactWriteCommand,
  UpdateCommand,
} from "@aws-sdk/lib-dynamodb";
import type { DynamoDBDocumentClient } from "@aws-sdk/lib-dynamodb";
import { getDocumentClient } from "./db";
import { CAPACITY_LIMIT_BYTES, ITEM_LIMIT, LEASE_MS, LEASE_SAFETY_MS } from "./fileConstants";
import type { DiskRecord } from "./disksRepository";
import { isInPublishedView } from "./publishedView";

export type FileType = "photo" | "note" | "link";

export interface FileRecord {
  PK: string; // DISK#<diskId>
  SK: string; // FILE#<fileId>
  fileId: string;
  diskId: string;
  type: FileType;
  addedInGeneration: number;
  removedInGeneration?: number;
  // photo only
  uploadStatus?: "pending" | "committed";
  s3Key?: string;
  sizeBytes?: number;
  mimeType?: string;
  fileName?: string;
  confirmLeaseId?: string;
  confirmLeaseUntil?: number; // epoch ms
  // note only
  text?: string;
  // link only
  url?: string;
  label?: string;
}

export type ItemAddOutcome =
  | { outcome: "created"; file: FileRecord }
  | { outcome: "stale" }
  | { outcome: "disk-full" }
  | { outcome: "item-limit" }
  | { outcome: "not-found" };

export type EditOutcome = ItemAddOutcome;

export type ClaimOutcome =
  | { outcome: "claimed"; file: FileRecord; leaseId: string }
  | { outcome: "already-committed"; file: FileRecord }
  | { outcome: "lease-live" }
  | { outcome: "not-found" };

export type FinalizeOutcome =
  | { outcome: "finalized" }
  | { outcome: "already-done" }
  | { outcome: "failed" };

export type ReleaseOutcome = { outcome: "released"; file: FileRecord } | { outcome: "failed" };

export type CancelOutcome =
  | { outcome: "cancelled" }
  | { outcome: "already-gone" }
  | { outcome: "already-committed" }
  | { outcome: "lease-live" };

export type RemoveOutcome = { outcome: "removed" } | { outcome: "not-found" } | { outcome: "stale" };

export interface FileStore {
  reservePhotoUpload(
    diskId: string,
    tokenHash: string,
    input: { fileId: string; fileName: string; mimeType: string; sizeBytes: number },
    expectedGeneration: number
  ): Promise<ItemAddOutcome>;

  createNoteOrLink(
    diskId: string,
    tokenHash: string,
    input: { fileId: string; type: "note" | "link"; text?: string; url?: string; label?: string },
    expectedGeneration: number
  ): Promise<ItemAddOutcome>;

  editNoteOrLink(
    diskId: string,
    tokenHash: string,
    oldFileId: string,
    input: { newFileId: string; type: "note" | "link"; text?: string; url?: string; label?: string },
    expectedGeneration: number
  ): Promise<EditOutcome>;

  claimConfirmation(diskId: string, tokenHash: string, fileId: string): Promise<ClaimOutcome>;
  finalizeConfirmation(
    diskId: string,
    fileId: string,
    leaseId: string,
    committedKey: string
  ): Promise<FinalizeOutcome>;
  releaseLeaseBestEffort(diskId: string, fileId: string, leaseId: string): Promise<void>;

  releaseReservation(
    diskId: string,
    tokenHash: string,
    fileId: string,
    options: { requireLeaseId?: string } // set only on the failed-verification path
  ): Promise<ReleaseOutcome>;

  cancelPendingUpload(diskId: string, tokenHash: string, fileId: string): Promise<CancelOutcome>;

  removeFile(
    diskId: string,
    tokenHash: string,
    fileId: string,
    expectedGeneration: number
  ): Promise<RemoveOutcome>;

  /** null = disk not found, not owned, or deleting. */
  listWorkingFiles(
    diskId: string,
    tokenHash: string
  ): Promise<{ files: FileRecord[]; pendingUploads: FileRecord[] } | null>;
  getFile(diskId: string, tokenHash: string, fileId: string): Promise<FileRecord | null>;

  /**
   * Every File_Item of the disk, consistent reads, all pages, each filtered with
   * isInPublishedView(file, generation). No ownership check: callers check access first.
   */
  listPublishedFiles(diskId: string, generation: number): Promise<FileRecord[]>;
  /** One consistent GetItem; returns the record only if isInPublishedView(file, generation). */
  getPublishedFile(diskId: string, fileId: string, generation: number): Promise<FileRecord | null>;

  /** Sets the Deleting_Marker; idempotent. False when the disk is missing or not owned. */
  startDiskDeletion(diskId: string, tokenHash: string): Promise<boolean>;
  /** Consistent-read query of every File_Item under the disk, paginated internally. */
  listAllFileItemsForDelete(diskId: string): Promise<FileRecord[]>;
  /** Deletes File_Items in BatchWriteItem chunks of 25, retrying UnprocessedItems. */
  deleteFileItems(diskId: string, fileIds: string[]): Promise<void>;
  /** Final step: deletes the Disk_Item only. */
  finishDiskDeletion(diskId: string, tokenHash: string): Promise<void>;
}

function notImplemented(method: string): never {
  throw new Error(`FileStore.${method} is not implemented yet`);
}

function tableName(): string {
  return process.env.TABLE_NAME ?? "FloppygramTable";
}

/** Logs only the error name and a short context label, never the error object or any values. */
function failGeneric(error: unknown, context: string): never {
  const errorName = error instanceof Error ? error.name : "UnknownError";
  console.error(JSON.stringify({ errorName, context }));
  throw new Error("FileStore operation failed");
}

const BATCH_WRITE_MAX = 25;
const BATCH_WRITE_MAX_ATTEMPTS = 8;
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

const diskKey = (diskId: string) => ({ PK: `DISK#${diskId}`, SK: "METADATA" });

/** Atomic guard: the Deleting_Marker must not be set. The values map needs :false. */
const NOT_DELETING = "(attribute_not_exists(deleting) OR deleting = :false)";

type NewItemInput = {
  fileId: string;
  type: FileType;
  fileName?: string;
  mimeType?: string;
  sizeBytes?: number;
  text?: string;
  url?: string;
  label?: string;
};

export function createDynamoFileStore(
  doc: DynamoDBDocumentClient = getDocumentClient(),
  now: () => number = Date.now
): FileStore {
  /**
   * One TransactWriteItems: counter Update on the Disk_Item plus a Put of the File_Item.
   * Limits are checked in the same conditional write that applies their effect.
   * DynamoDB conditions cannot do arithmetic or if_not_exists, so the capacity check is
   * rewritten as totalWorkingSize <= capacity - size and a missing activeItemCount is
   * handled with attribute_not_exists(...) OR ... < limit.
   */
  async function addItem(
    diskId: string,
    tokenHash: string,
    input: NewItemInput,
    expectedGeneration: number
  ): Promise<ItemAddOutcome> {
    const isPhoto = input.type === "photo";
    const sizeBytes = input.sizeBytes ?? 0;

    const file: FileRecord = {
      PK: `DISK#${diskId}`,
      SK: `FILE#${input.fileId}`,
      fileId: input.fileId,
      diskId,
      type: input.type,
      addedInGeneration: expectedGeneration + 1,
      ...(isPhoto
        ? {
            uploadStatus: "pending" as const,
            s3Key: `uploads/pending/${diskId}/${input.fileId}`,
            sizeBytes,
            mimeType: input.mimeType,
            fileName: input.fileName,
          }
        : {}),
      ...(input.type === "note" ? { text: input.text } : {}),
      ...(input.type === "link" ? { url: input.url, label: input.label } : {}),
    };

    const values: Record<string, unknown> = {
      ":zero": 0,
      ":one": 1,
      ":false": false,
      ":mgmt": `MGMT#${tokenHash}`,
      ":expectedGen": expectedGeneration,
      ":limit": ITEM_LIMIT,
    };
    if (isPhoto) {
      values[":size"] = sizeBytes;
      values[":maxBefore"] = CAPACITY_LIMIT_BYTES - sizeBytes;
    }

    try {
      await doc.send(
        new TransactWriteCommand({
          TransactItems: [
            {
              Update: {
                TableName: tableName(),
                Key: diskKey(diskId),
                UpdateExpression:
                  "SET activeItemCount = if_not_exists(activeItemCount, :zero) + :one" +
                  (isPhoto
                    ? ", totalWorkingSize = totalWorkingSize + :size, pendingUploadCount = pendingUploadCount + :one"
                    : ""),
                ConditionExpression:
                  `attribute_exists(PK) AND GSI1PK = :mgmt AND ${NOT_DELETING} ` +
                  "AND publishedGeneration = :expectedGen " +
                  "AND (attribute_not_exists(activeItemCount) OR activeItemCount < :limit)" +
                  (isPhoto ? " AND totalWorkingSize <= :maxBefore" : ""),
                ExpressionAttributeValues: values,
              },
            },
            {
              Put: {
                TableName: tableName(),
                Item: file,
                ConditionExpression: "attribute_not_exists(PK)",
              },
            },
          ],
        })
      );
      return { outcome: "created", file };
    } catch (error) {
      if (!(error instanceof TransactionCanceledException)) {
        return failGeneric(error, "addItem");
      }
      // A cancellation with no failed condition (e.g. TransactionConflict) is transient,
      // not a limit decision, so surface it as a generic failure.
      const reasons = error.CancellationReasons;
      if (reasons && !reasons.some((r) => r.Code === "ConditionalCheckFailed")) {
        return failGeneric(error, "addItem.cancelled");
      }
    }

    // One extra read on the failure path to decide which outcome applies.
    try {
      const res = await doc.send(
        new GetCommand({ TableName: tableName(), Key: diskKey(diskId), ConsistentRead: true })
      );
      const disk = res.Item as DiskRecord | undefined;
      if (!disk || disk.GSI1PK !== `MGMT#${tokenHash}` || disk.deleting === true) {
        return { outcome: "not-found" };
      }
      if (disk.publishedGeneration !== expectedGeneration) return { outcome: "stale" };
      if ((disk.activeItemCount ?? 0) >= ITEM_LIMIT) return { outcome: "item-limit" };
      if (isPhoto && disk.totalWorkingSize + sizeBytes > CAPACITY_LIMIT_BYTES) {
        return { outcome: "disk-full" };
      }
      // State changed between the write and the read (or a fileId collision): ask the
      // client to reload, as Phase 2's Save does.
      return { outcome: "stale" };
    } catch (error) {
      return failGeneric(error, "addItem.classify");
    }
  }

  /** Strongly consistent disk read that returns the disk only for its live owner. */
  async function readOwnedDisk(diskId: string, tokenHash: string): Promise<DiskRecord | null> {
    const res = await doc.send(
      new GetCommand({ TableName: tableName(), Key: diskKey(diskId), ConsistentRead: true })
    );
    const disk = res.Item as DiskRecord | undefined;
    if (!disk || disk.GSI1PK !== `MGMT#${tokenHash}` || disk.deleting === true) return null;
    return disk;
  }

  async function getFileItem(diskId: string, fileId: string): Promise<FileRecord | null> {
    const res = await doc.send(
      new GetCommand({
        TableName: tableName(),
        Key: { PK: `DISK#${diskId}`, SK: `FILE#${fileId}` },
        ConsistentRead: true,
      })
    );
    return (res.Item as FileRecord | undefined) ?? null;
  }

  /** True when a transaction was cancelled because a condition was false (not a conflict). */
  function isConditionCancel(error: unknown): boolean {
    if (!(error instanceof TransactionCanceledException)) return false;
    const reasons = error.CancellationReasons;
    return !reasons || reasons.some((r) => r.Code === "ConditionalCheckFailed");
  }

  /**
   * Release_Procedure step 1: one DynamoDB-only transaction that deletes the pending item
   * and gives back the Reservation. Lease_Live is confirmLeaseUntil + LEASE_SAFETY_MS > now,
   * i.e. NOT live is confirmLeaseUntil <= now - LEASE_SAFETY_MS. DynamoDB conditions cannot
   * do arithmetic, so the cutoff is computed here and passed as a value.
   * Returns true when applied, false when a condition failed (nothing changed).
   */
  async function releaseTransaction(
    file: FileRecord,
    tokenHash: string,
    requireLeaseId: string | undefined
  ): Promise<boolean> {
    const sizeBytes = file.sizeBytes ?? 0;
    const fileValues: Record<string, unknown> = {
      ":pending": "pending",
      ":cutoff": now() - LEASE_SAFETY_MS,
    };
    let leaseCondition = "attribute_not_exists(confirmLeaseUntil) OR confirmLeaseUntil <= :cutoff";
    if (requireLeaseId !== undefined) {
      fileValues[":lid"] = requireLeaseId;
      leaseCondition += " OR confirmLeaseId = :lid";
    }
    try {
      await doc.send(
        new TransactWriteCommand({
          TransactItems: [
            {
              Delete: {
                TableName: tableName(),
                Key: { PK: file.PK, SK: file.SK },
                ConditionExpression: `uploadStatus = :pending AND (${leaseCondition})`,
                ExpressionAttributeValues: fileValues,
              },
            },
            {
              Update: {
                TableName: tableName(),
                Key: diskKey(file.diskId),
                UpdateExpression:
                  "SET pendingUploadCount = pendingUploadCount - :one, " +
                  "activeItemCount = activeItemCount - :one, " +
                  "totalWorkingSize = totalWorkingSize - :size",
                ConditionExpression:
                  `attribute_exists(PK) AND GSI1PK = :mgmt AND ${NOT_DELETING} ` +
                  "AND pendingUploadCount >= :one AND activeItemCount >= :one " +
                  "AND totalWorkingSize >= :size",
                ExpressionAttributeValues: {
                  ":one": 1,
                  ":false": false,
                  ":mgmt": `MGMT#${tokenHash}`,
                  ":size": sizeBytes,
                },
              },
            },
          ],
        })
      );
      return true;
    } catch (error) {
      if (isConditionCancel(error)) return false;
      return failGeneric(error, "releaseTransaction");
    }
  }

  const isLeaseLive = (file: FileRecord): boolean =>
    file.confirmLeaseUntil !== undefined && file.confirmLeaseUntil + LEASE_SAFETY_MS > now();

  return {
    ...createStubFileStore(),

    async claimConfirmation(diskId, tokenHash, fileId) {
      const claimTime = now();
      const leaseId = randomUUID();
      try {
        await doc.send(
          new TransactWriteCommand({
            TransactItems: [
              {
                Update: {
                  TableName: tableName(),
                  Key: { PK: `DISK#${diskId}`, SK: `FILE#${fileId}` },
                  UpdateExpression: "SET confirmLeaseId = :lid, confirmLeaseUntil = :until",
                  ConditionExpression:
                    "uploadStatus = :pending AND " +
                    "(attribute_not_exists(confirmLeaseUntil) OR confirmLeaseUntil < :now)",
                  ExpressionAttributeValues: {
                    ":pending": "pending",
                    ":lid": leaseId,
                    ":until": claimTime + LEASE_MS,
                    ":now": claimTime,
                  },
                },
              },
              {
                // Ownership and the Deleting_Marker are checked in the same transaction.
                ConditionCheck: {
                  TableName: tableName(),
                  Key: diskKey(diskId),
                  ConditionExpression: `attribute_exists(PK) AND GSI1PK = :mgmt AND ${NOT_DELETING}`,
                  ExpressionAttributeValues: { ":mgmt": `MGMT#${tokenHash}`, ":false": false },
                },
              },
            ],
          })
        );
      } catch (error) {
        if (!isConditionCancel(error)) return failGeneric(error, "claimConfirmation");
        try {
          if (!(await readOwnedDisk(diskId, tokenHash))) return { outcome: "not-found" };
          const file = await getFileItem(diskId, fileId);
          if (!file || file.type !== "photo" || file.removedInGeneration !== undefined) {
            return { outcome: "not-found" };
          }
          if (file.uploadStatus === "committed") return { outcome: "already-committed", file };
          // Still pending: a lease is held, or it was released between the write and this
          // read. Either way the caller should retry shortly.
          return { outcome: "lease-live" };
        } catch (classifyError) {
          return failGeneric(classifyError, "claimConfirmation.classify");
        }
      }
      try {
        const file = await getFileItem(diskId, fileId);
        if (!file) return failGeneric(new Error("ClaimedItemMissing"), "claimConfirmation.read");
        return { outcome: "claimed", file, leaseId };
      } catch (error) {
        return failGeneric(error, "claimConfirmation.read");
      }
    },

    /**
     * No Deleting_Marker condition: finalize is the one exempt write (Requirement 4.9).
     * Requires the caller's lease token AND an unexpired lease (confirmLeaseUntil > now,
     * with now computed here and passed as a value). An expired lease fails finalize even if
     * nobody re-claimed it; the caller retries and the copied object waits for that retry
     * or the delete sweep.
     */
    async finalizeConfirmation(diskId, fileId, leaseId, committedKey) {
      try {
        await doc.send(
          new TransactWriteCommand({
            TransactItems: [
              {
                Update: {
                  TableName: tableName(),
                  Key: { PK: `DISK#${diskId}`, SK: `FILE#${fileId}` },
                  UpdateExpression:
                    "SET uploadStatus = :committed, s3Key = :key REMOVE confirmLeaseId, confirmLeaseUntil",
                  ConditionExpression:
                    "uploadStatus = :pending AND confirmLeaseId = :lid AND confirmLeaseUntil > :now",
                  ExpressionAttributeValues: {
                    ":pending": "pending",
                    ":committed": "committed",
                    ":key": committedKey,
                    ":lid": leaseId,
                    ":now": now(),
                  },
                },
              },
              {
                Update: {
                  TableName: tableName(),
                  Key: diskKey(diskId),
                  UpdateExpression: "SET pendingUploadCount = pendingUploadCount - :one",
                  ConditionExpression: "attribute_exists(PK) AND pendingUploadCount >= :one",
                  ExpressionAttributeValues: { ":one": 1 },
                },
              },
            ],
          })
        );
        return { outcome: "finalized" };
      } catch (error) {
        if (!isConditionCancel(error)) return failGeneric(error, "finalizeConfirmation");
      }
      try {
        const file = await getFileItem(diskId, fileId);
        // Already committed: the first finalize decremented the counter; do not repeat it.
        if (file?.uploadStatus === "committed") return { outcome: "already-done" };
        return { outcome: "failed" };
      } catch (error) {
        return failGeneric(error, "finalizeConfirmation.classify");
      }
    },

    /** Best effort: never throws, never changes anything unless the token still matches. */
    async releaseLeaseBestEffort(diskId, fileId, leaseId) {
      try {
        await doc.send(
          new UpdateCommand({
            TableName: tableName(),
            Key: { PK: `DISK#${diskId}`, SK: `FILE#${fileId}` },
            UpdateExpression: "REMOVE confirmLeaseId, confirmLeaseUntil",
            ConditionExpression: "uploadStatus = :pending AND confirmLeaseId = :lid",
            ExpressionAttributeValues: { ":pending": "pending", ":lid": leaseId },
          })
        );
      } catch (error) {
        const errorName = error instanceof Error ? error.name : "UnknownError";
        console.error(JSON.stringify({ errorName, context: "releaseLeaseBestEffort" }));
      }
    },

    async releaseReservation(diskId, tokenHash, fileId, options) {
      try {
        const file = await getFileItem(diskId, fileId);
        if (!file || file.type !== "photo" || file.uploadStatus !== "pending") {
          return { outcome: "failed" };
        }
        const released = await releaseTransaction(file, tokenHash, options.requireLeaseId);
        return released ? { outcome: "released", file } : { outcome: "failed" };
      } catch (error) {
        return failGeneric(error, "releaseReservation");
      }
    },

    async cancelPendingUpload(diskId, tokenHash, fileId) {
      try {
        // A disk that is missing, not owned or deleting reports "already-gone"; the handler
        // checks ownership first so it can answer 404.
        if (!(await readOwnedDisk(diskId, tokenHash))) return { outcome: "already-gone" };
        const file = await getFileItem(diskId, fileId);
        if (!file || file.type !== "photo" || file.removedInGeneration !== undefined) {
          return { outcome: "already-gone" };
        }
        if (file.uploadStatus === "committed") return { outcome: "already-committed" };
        if (isLeaseLive(file)) return { outcome: "lease-live" };
        if (await releaseTransaction(file, tokenHash, undefined)) return { outcome: "cancelled" };

        // Condition failed: something changed since the read. Re-read to classify.
        const again = await getFileItem(diskId, fileId);
        if (!again) return { outcome: "already-gone" };
        if (again.uploadStatus === "committed") return { outcome: "already-committed" };
        if (isLeaseLive(again)) return { outcome: "lease-live" };
        return failGeneric(new Error("ReleaseConditionFailed"), "cancelPendingUpload");
      } catch (error) {
        return failGeneric(error, "cancelPendingUpload");
      }
    },

    /**
     * Non-destructive edit: the old item leaves in generation + 1 and a new item (new fileId)
     * arrives in the same generation. One transaction: Update old, Put new, ConditionCheck disk.
     * activeItemCount is unchanged and the item limit is not checked. Only notes and links
     * can be edited; the old item's type must match the input type.
     */
    async editNoteOrLink(diskId, tokenHash, oldFileId, input, expectedGeneration) {
      const newFile: FileRecord = {
        PK: `DISK#${diskId}`,
        SK: `FILE#${input.newFileId}`,
        fileId: input.newFileId,
        diskId,
        type: input.type,
        addedInGeneration: expectedGeneration + 1,
        ...(input.type === "note" ? { text: input.text } : { url: input.url, label: input.label }),
      };
      try {
        await doc.send(
          new TransactWriteCommand({
            TransactItems: [
              {
                Update: {
                  TableName: tableName(),
                  Key: { PK: `DISK#${diskId}`, SK: `FILE#${oldFileId}` },
                  UpdateExpression: "SET removedInGeneration = :nextGen",
                  ConditionExpression:
                    "attribute_exists(PK) AND attribute_not_exists(removedInGeneration) AND #t = :type",
                  ExpressionAttributeNames: { "#t": "type" },
                  ExpressionAttributeValues: { ":nextGen": expectedGeneration + 1, ":type": input.type },
                },
              },
              {
                Put: {
                  TableName: tableName(),
                  Item: newFile,
                  ConditionExpression: "attribute_not_exists(PK)",
                },
              },
              {
                ConditionCheck: {
                  TableName: tableName(),
                  Key: diskKey(diskId),
                  ConditionExpression:
                    `attribute_exists(PK) AND GSI1PK = :mgmt AND ${NOT_DELETING} ` +
                    "AND publishedGeneration = :expectedGen",
                  ExpressionAttributeValues: {
                    ":mgmt": `MGMT#${tokenHash}`,
                    ":false": false,
                    ":expectedGen": expectedGeneration,
                  },
                },
              },
            ],
          })
        );
        return { outcome: "created", file: newFile };
      } catch (error) {
        if (!isConditionCancel(error)) return failGeneric(error, "editNoteOrLink");
      }
      try {
        const disk = await readOwnedDisk(diskId, tokenHash);
        if (!disk) return { outcome: "not-found" };
        if (disk.publishedGeneration !== expectedGeneration) return { outcome: "stale" };
        const old = await getFileItem(diskId, oldFileId);
        if (!old || old.removedInGeneration !== undefined || old.type !== input.type) {
          return { outcome: "not-found" };
        }
        // Remaining cause: newFileId collision or a concurrent change; ask for a reload.
        return { outcome: "stale" };
      } catch (error) {
        return failGeneric(error, "editNoteOrLink.classify");
      }
    },

    /**
     * Removal marks the item removed in generation + 1 and gives back the working counters.
     * Nothing is deleted. A pending photo is not removable here (it goes through cancel).
     * The photo's sizeBytes is immutable, so reading it before the transaction is safe; the
     * transaction's own conditions guard every state that can change.
     */
    async removeFile(diskId, tokenHash, fileId, expectedGeneration) {
      try {
        const file = await getFileItem(diskId, fileId);
        const disk = await readOwnedDisk(diskId, tokenHash);
        if (!disk) return { outcome: "not-found" };
        if (disk.publishedGeneration !== expectedGeneration) return { outcome: "stale" };
        if (!file || file.removedInGeneration !== undefined || file.uploadStatus === "pending") {
          return { outcome: "not-found" };
        }
        const sizeBytes = file.type === "photo" ? (file.sizeBytes ?? 0) : 0;
        try {
          await doc.send(
            new TransactWriteCommand({
              TransactItems: [
                {
                  Update: {
                    TableName: tableName(),
                    Key: { PK: `DISK#${diskId}`, SK: `FILE#${fileId}` },
                    UpdateExpression: "SET removedInGeneration = :nextGen",
                    ConditionExpression:
                      "attribute_exists(PK) AND attribute_not_exists(removedInGeneration) " +
                      "AND (attribute_not_exists(uploadStatus) OR uploadStatus <> :pending)",
                    ExpressionAttributeValues: {
                      ":nextGen": expectedGeneration + 1,
                      ":pending": "pending",
                    },
                  },
                },
                {
                  Update: {
                    TableName: tableName(),
                    Key: diskKey(diskId),
                    UpdateExpression:
                      "SET activeItemCount = activeItemCount - :one, " +
                      "totalWorkingSize = totalWorkingSize - :size",
                    ConditionExpression:
                      `attribute_exists(PK) AND GSI1PK = :mgmt AND ${NOT_DELETING} ` +
                      "AND publishedGeneration = :expectedGen " +
                      "AND activeItemCount >= :one AND totalWorkingSize >= :size",
                    ExpressionAttributeValues: {
                      ":one": 1,
                      ":size": sizeBytes,
                      ":false": false,
                      ":mgmt": `MGMT#${tokenHash}`,
                      ":expectedGen": expectedGeneration,
                    },
                  },
                },
              ],
            })
          );
          return { outcome: "removed" };
        } catch (error) {
          if (!isConditionCancel(error)) return failGeneric(error, "removeFile");
        }
        // A condition failed after the pre-read: classify again from fresh state.
        const diskNow = await readOwnedDisk(diskId, tokenHash);
        if (!diskNow) return { outcome: "not-found" };
        if (diskNow.publishedGeneration !== expectedGeneration) return { outcome: "stale" };
        const fileNow = await getFileItem(diskId, fileId);
        if (!fileNow || fileNow.removedInGeneration !== undefined || fileNow.uploadStatus === "pending") {
          return { outcome: "not-found" };
        }
        return failGeneric(new Error("RemoveConditionFailed"), "removeFile.classify");
      } catch (error) {
        return failGeneric(error, "removeFile");
      }
    },

    reservePhotoUpload: (diskId, tokenHash, input, expectedGeneration) =>
      addItem(diskId, tokenHash, { ...input, type: "photo" }, expectedGeneration),

    createNoteOrLink: (diskId, tokenHash, input, expectedGeneration) =>
      addItem(diskId, tokenHash, input, expectedGeneration),

    async listWorkingFiles(diskId, tokenHash) {
      try {
        if (!(await readOwnedDisk(diskId, tokenHash))) return null;
        const items: FileRecord[] = [];
        let startKey: Record<string, unknown> | undefined;
        do {
          const res = await doc.send(
            new QueryCommand({
              TableName: tableName(),
              KeyConditionExpression: "PK = :pk AND begins_with(SK, :prefix)",
              ExpressionAttributeValues: { ":pk": `DISK#${diskId}`, ":prefix": "FILE#" },
              ConsistentRead: true,
              ExclusiveStartKey: startKey,
            })
          );
          items.push(...((res.Items ?? []) as FileRecord[]));
          startKey = res.LastEvaluatedKey;
        } while (startKey);

        const active = items.filter((f) => f.removedInGeneration === undefined);
        return {
          files: active.filter((f) => f.uploadStatus !== "pending"),
          pendingUploads: active.filter((f) => f.uploadStatus === "pending"),
        };
      } catch (error) {
        return failGeneric(error, "listWorkingFiles");
      }
    },

    /**
     * Sets the Deleting_Marker. The condition checks existence and ownership only, so a
     * repeat call on an already-deleting disk succeeds. False = missing or not owned.
     */
    async startDiskDeletion(diskId, tokenHash) {
      try {
        await doc.send(
          new UpdateCommand({
            TableName: tableName(),
            Key: diskKey(diskId),
            UpdateExpression: "SET deleting = :true",
            ConditionExpression: "attribute_exists(PK) AND GSI1PK = :mgmt",
            ExpressionAttributeValues: { ":true": true, ":mgmt": `MGMT#${tokenHash}` },
          })
        );
        return true;
      } catch (error) {
        if (error instanceof ConditionalCheckFailedException) return false;
        return failGeneric(error, "startDiskDeletion");
      }
    },

    /** Consistent-read, paginated listing of every File_Item (removed and pending included). */
    async listAllFileItemsForDelete(diskId) {
      try {
        const items: FileRecord[] = [];
        let startKey: Record<string, unknown> | undefined;
        do {
          const res = await doc.send(
            new QueryCommand({
              TableName: tableName(),
              KeyConditionExpression: "PK = :pk AND begins_with(SK, :prefix)",
              ExpressionAttributeValues: { ":pk": `DISK#${diskId}`, ":prefix": "FILE#" },
              ConsistentRead: true,
              ExclusiveStartKey: startKey,
            })
          );
          items.push(...((res.Items ?? []) as FileRecord[]));
          startKey = res.LastEvaluatedKey;
        } while (startKey);
        return items;
      } catch (error) {
        return failGeneric(error, "listAllFileItemsForDelete");
      }
    },

    /** BatchWriteItem deletes, 25 per request, retrying UnprocessedItems with short backoff. */
    async deleteFileItems(diskId, fileIds) {
      try {
        for (let i = 0; i < fileIds.length; i += BATCH_WRITE_MAX) {
          let pending: Record<string, unknown>[] = fileIds
            .slice(i, i + BATCH_WRITE_MAX)
            .map((fileId) => ({
              DeleteRequest: { Key: { PK: `DISK#${diskId}`, SK: `FILE#${fileId}` } },
            }));
          for (let attempt = 0; pending.length > 0; attempt++) {
            if (attempt >= BATCH_WRITE_MAX_ATTEMPTS) {
              throw new Error("UnprocessedItemsRemain");
            }
            if (attempt > 0) await sleep(Math.min(25 * 2 ** (attempt - 1), 400));
            const res = await doc.send(
              new BatchWriteCommand({
                RequestItems: { [tableName()]: pending as never },
              })
            );
            pending = (res.UnprocessedItems?.[tableName()] ?? []) as Record<string, unknown>[];
          }
        }
      } catch (error) {
        return failGeneric(error, "deleteFileItems");
      }
    },

    /**
     * Deletes the Disk_Item only, never the Identity_Item. Idempotent: an already-missing
     * item succeeds; an item owned by someone else is refused.
     */
    async finishDiskDeletion(diskId, tokenHash) {
      try {
        await doc.send(
          new DeleteCommand({
            TableName: tableName(),
            Key: diskKey(diskId),
            ConditionExpression: "attribute_not_exists(PK) OR GSI1PK = :mgmt",
            ExpressionAttributeValues: { ":mgmt": `MGMT#${tokenHash}` },
          })
        );
      } catch (error) {
        return failGeneric(error, "finishDiskDeletion");
      }
    },

    async listPublishedFiles(diskId, generation) {
      try {
        const out: FileRecord[] = [];
        let startKey: Record<string, unknown> | undefined;
        do {
          const res = await doc.send(
            new QueryCommand({
              TableName: tableName(),
              KeyConditionExpression: "PK = :pk AND begins_with(SK, :prefix)",
              ExpressionAttributeValues: { ":pk": `DISK#${diskId}`, ":prefix": "FILE#" },
              ConsistentRead: true,
              ExclusiveStartKey: startKey,
            })
          );
          for (const f of (res.Items ?? []) as FileRecord[]) {
            if (isInPublishedView(f, generation)) out.push(f);
          }
          startKey = res.LastEvaluatedKey;
        } while (startKey);
        return out;
      } catch (error) {
        return failGeneric(error, "listPublishedFiles");
      }
    },

    async getPublishedFile(diskId, fileId, generation) {
      try {
        const f = await getFileItem(diskId, fileId);
        return f && isInPublishedView(f, generation) ? f : null;
      } catch (error) {
        return failGeneric(error, "getPublishedFile");
      }
    },

    /** Returns the item as stored (including a removed one); callers decide what that means. */
    async getFile(diskId, tokenHash, fileId) {
      try {
        if (!(await readOwnedDisk(diskId, tokenHash))) return null;
        const res = await doc.send(
          new GetCommand({
            TableName: tableName(),
            Key: { PK: `DISK#${diskId}`, SK: `FILE#${fileId}` },
            ConsistentRead: true,
          })
        );
        return (res.Item as FileRecord | undefined) ?? null;
      } catch (error) {
        return failGeneric(error, "getFile");
      }
    },
  };
}

/** Placeholder for the methods later tasks implement. */
function createStubFileStore(): FileStore {
  return {
    reservePhotoUpload: async () => notImplemented("reservePhotoUpload"),
    createNoteOrLink: async () => notImplemented("createNoteOrLink"),
    editNoteOrLink: async () => notImplemented("editNoteOrLink"),
    claimConfirmation: async () => notImplemented("claimConfirmation"),
    finalizeConfirmation: async () => notImplemented("finalizeConfirmation"),
    releaseLeaseBestEffort: async () => notImplemented("releaseLeaseBestEffort"),
    releaseReservation: async () => notImplemented("releaseReservation"),
    cancelPendingUpload: async () => notImplemented("cancelPendingUpload"),
    removeFile: async () => notImplemented("removeFile"),
    listWorkingFiles: async () => notImplemented("listWorkingFiles"),
    getFile: async () => notImplemented("getFile"),
    listPublishedFiles: async () => notImplemented("listPublishedFiles"),
    getPublishedFile: async () => notImplemented("getPublishedFile"),
    startDiskDeletion: async () => notImplemented("startDiskDeletion"),
    listAllFileItemsForDelete: async () => notImplemented("listAllFileItemsForDelete"),
    deleteFileItems: async () => notImplemented("deleteFileItems"),
    finishDiskDeletion: async () => notImplemented("finishDiskDeletion"),
  };
}

let fileStore: FileStore | null = null;

/** Cached singleton, like getDisksRepository(). */
export function getFileStore(): FileStore {
  if (fileStore) return fileStore;
  fileStore = createDynamoFileStore();
  return fileStore;
}
