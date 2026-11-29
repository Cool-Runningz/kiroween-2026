/**
 * Disks repository: the only module that talks to DynamoDB for disks.
 * Handlers depend on the DisksRepository interface only.
 */

import { ConditionalCheckFailedException } from "@aws-sdk/client-dynamodb";
import {
  DeleteCommand,
  GetCommand,
  PutCommand,
  QueryCommand,
  TransactWriteCommand,
  UpdateCommand,
} from "@aws-sdk/lib-dynamodb";
import type { DynamoDBDocumentClient } from "@aws-sdk/lib-dynamodb";
import { getDocumentClient } from "./db";

/** The four editable metadata fields (same shape as the validated request body). */
export interface DiskDraft {
  name: string;
  creatorLabel: string;
  colors: string[];
  labelStyle: string;
}

/** Full Disk_Item shape as stored in DynamoDB, including keys and the draft map. */
export interface DiskRecord {
  PK: string; // DISK#<diskId>
  SK: "METADATA";
  GSI1PK: string; // MGMT#<tokenHash>
  GSI2PK?: string; // absent in Phase 2

  diskId: string;

  // Published values (last Save or creation).
  name: string;
  creatorLabel: string;
  colors: string[];
  labelStyle: string;

  // Working values the creator edits. Always present.
  draft: DiskDraft;

  publishedGeneration: number;
  pendingUploadCount: number;
  savedAt?: string;
  sharingEnabled: boolean;
  totalWorkingSize: number;
  totalPublishedSize: number;
  /** Creator-visible File_Items. Missing = 0 (pre-Phase 3 disks). */
  activeItemCount?: number;
  /** Deleting_Marker. Absent = not deleting. */
  deleting?: boolean;
  createdAt: string;
}

/** Input for creating a disk. The caller supplies the id and timestamp. */
export interface CreateDiskInput extends DiskDraft {
  diskId: string;
  tokenHash: string;
  createdAt: string; // ISO 8601
}

export type SaveDiskResult =
  | { outcome: "saved"; disk: DiskRecord }
  | { outcome: "stale" }
  | { outcome: "uploads-in-flight" }
  | { outcome: "not-found" };

export interface DisksRepository {
  /** Strongly consistent GetItem on OWNER#<hash>. Never touches GSI1. */
  identityExists(tokenHash: string): Promise<boolean>;
  /** First create: one transaction writing the Identity_Item and the Disk_Item. */
  createDiskWithNewIdentity(input: CreateDiskInput): Promise<DiskRecord>;
  /** Create with an existing token: writes only the Disk_Item. */
  createDisk(input: CreateDiskInput): Promise<DiskRecord>;
  /** GSI1 query, eventually consistent, so the count is approximate. */
  countDisksForTokenHash(tokenHash: string): Promise<number>;
  /** GSI1 query, eventually consistent, so a just-created disk may be briefly absent. */
  listDisksByTokenHash(tokenHash: string): Promise<DiskRecord[]>;
  /** Strongly consistent GetItem. */
  getDiskById(diskId: string): Promise<DiskRecord | null>;
  /** Writes only the draft map. Returns null when the ownership condition fails. */
  updateDiskDraft(
    diskId: string,
    tokenHash: string,
    draft: DiskDraft
  ): Promise<DiskRecord | null>;
  /** Copies draft into published fields and bumps the generation, if guards pass. */
  saveDisk(
    diskId: string,
    tokenHash: string,
    expectedGeneration: number
  ): Promise<SaveDiskResult>;
  /** Returns true if the disk existed and was owned by the token hash. */
  deleteDisk(diskId: string, tokenHash: string): Promise<boolean>;
}

/** Atomic guard: the Deleting_Marker must not be set. The values map needs :false. */
const NOT_DELETING = "(attribute_not_exists(deleting) OR deleting = :false)";

function tableName(): string {
  return process.env.TABLE_NAME ?? "FloppygramTable";
}

/** Logs only the error name and a short context label, never the error object or any values. */
function failGeneric(error: unknown, context: string): never {
  const errorName = error instanceof Error ? error.name : "UnknownError";
  console.error(JSON.stringify({ errorName, context }));
  throw new Error("Repository operation failed");
}

function buildDiskItem(input: CreateDiskInput): DiskRecord {
  return {
    PK: `DISK#${input.diskId}`,
    SK: "METADATA",
    GSI1PK: `MGMT#${input.tokenHash}`,
    diskId: input.diskId,
    name: input.name,
    creatorLabel: input.creatorLabel,
    colors: input.colors,
    labelStyle: input.labelStyle,
    draft: {
      name: input.name,
      creatorLabel: input.creatorLabel,
      colors: input.colors,
      labelStyle: input.labelStyle,
    },
    publishedGeneration: 0,
    pendingUploadCount: 0,
    sharingEnabled: false,
    totalWorkingSize: 0,
    totalPublishedSize: 0,
    createdAt: input.createdAt,
  };
}

export function createDynamoDisksRepository(
  doc: DynamoDBDocumentClient = getDocumentClient()
): DisksRepository {
  const key = (diskId: string) => ({ PK: `DISK#${diskId}`, SK: "METADATA" });

  async function queryByHash(
    tokenHash: string,
    countOnly: boolean
  ): Promise<{ items: DiskRecord[]; count: number }> {
    const items: DiskRecord[] = [];
    let count = 0;
    let startKey: Record<string, unknown> | undefined;
    do {
      const res = await doc.send(
        new QueryCommand({
          TableName: tableName(),
          IndexName: "GSI1",
          KeyConditionExpression: "GSI1PK = :hash",
          FilterExpression: NOT_DELETING,
          ExpressionAttributeValues: { ":hash": `MGMT#${tokenHash}`, ":false": false },
          ...(countOnly ? { Select: "COUNT" as const } : {}),
          ExclusiveStartKey: startKey,
        })
      );
      count += res.Count ?? 0;
      if (!countOnly) items.push(...((res.Items ?? []) as DiskRecord[]));
      startKey = res.LastEvaluatedKey;
    } while (startKey);
    return { items, count };
  }

  return {
    async identityExists(tokenHash) {
      try {
        const res = await doc.send(
          new GetCommand({
            TableName: tableName(),
            Key: { PK: `OWNER#${tokenHash}`, SK: "METADATA" },
            ConsistentRead: true,
          })
        );
        return res.Item !== undefined;
      } catch (error) {
        return failGeneric(error, "identityExists");
      }
    },

    async createDiskWithNewIdentity(input) {
      const item = buildDiskItem(input);
      try {
        await doc.send(
          new TransactWriteCommand({
            TransactItems: [
              {
                Put: {
                  TableName: tableName(),
                  Item: {
                    PK: `OWNER#${input.tokenHash}`,
                    SK: "METADATA",
                    createdAt: input.createdAt,
                  },
                  ConditionExpression: "attribute_not_exists(PK)",
                },
              },
              {
                Put: {
                  TableName: tableName(),
                  Item: item,
                  ConditionExpression: "attribute_not_exists(PK)",
                },
              },
            ],
          })
        );
      } catch (error) {
        return failGeneric(error, "createDiskWithNewIdentity");
      }
      return item;
    },

    async createDisk(input) {
      const item = buildDiskItem(input);
      try {
        await doc.send(
          new PutCommand({
            TableName: tableName(),
            Item: item,
            ConditionExpression: "attribute_not_exists(PK)",
          })
        );
      } catch (error) {
        return failGeneric(error, "createDisk");
      }
      return item;
    },

    async countDisksForTokenHash(tokenHash) {
      try {
        return (await queryByHash(tokenHash, true)).count;
      } catch (error) {
        return failGeneric(error, "countDisksForTokenHash");
      }
    },

    async listDisksByTokenHash(tokenHash) {
      try {
        return (await queryByHash(tokenHash, false)).items;
      } catch (error) {
        return failGeneric(error, "listDisksByTokenHash");
      }
    },

    async getDiskById(diskId) {
      try {
        const res = await doc.send(
          new GetCommand({
            TableName: tableName(),
            Key: key(diskId),
            ConsistentRead: true,
          })
        );
        return (res.Item as DiskRecord | undefined) ?? null;
      } catch (error) {
        return failGeneric(error, "getDiskById");
      }
    },

    async updateDiskDraft(diskId, tokenHash, draft) {
      try {
        const res = await doc.send(
          new UpdateCommand({
            TableName: tableName(),
            Key: key(diskId),
            UpdateExpression: "SET draft = :draft",
            ConditionExpression: `attribute_exists(PK) AND GSI1PK = :hash AND ${NOT_DELETING}`,
            ExpressionAttributeValues: {
              ":false": false,
              ":draft": {
                name: draft.name,
                creatorLabel: draft.creatorLabel,
                colors: draft.colors,
                labelStyle: draft.labelStyle,
              },
              ":hash": `MGMT#${tokenHash}`,
            },
            ReturnValues: "ALL_NEW",
          })
        );
        return (res.Attributes as DiskRecord | undefined) ?? null;
      } catch (error) {
        if (error instanceof ConditionalCheckFailedException) return null;
        return failGeneric(error, "updateDiskDraft");
      }
    },

    async saveDisk(diskId, tokenHash, expectedGeneration) {
      try {
        const res = await doc.send(
          new UpdateCommand({
            TableName: tableName(),
            Key: key(diskId),
            UpdateExpression:
              "SET #name = draft.#name, creatorLabel = draft.creatorLabel, " +
              "colors = draft.colors, labelStyle = draft.labelStyle, " +
              "publishedGeneration = publishedGeneration + :one, savedAt = :now, " +
              "totalPublishedSize = totalWorkingSize",
            ConditionExpression:
              "attribute_exists(PK) AND GSI1PK = :hash AND " +
              "publishedGeneration = :expected AND pendingUploadCount = :zero AND " +
              NOT_DELETING,
            ExpressionAttributeNames: { "#name": "name" },
            ExpressionAttributeValues: {
              ":one": 1,
              ":now": new Date().toISOString(),
              ":hash": `MGMT#${tokenHash}`,
              ":expected": expectedGeneration,
              ":zero": 0,
              ":false": false,
            },
            ReturnValues: "ALL_NEW",
          })
        );
        return { outcome: "saved", disk: res.Attributes as DiskRecord };
      } catch (error) {
        if (!(error instanceof ConditionalCheckFailedException)) {
          return failGeneric(error, "saveDisk");
        }
      }

      // Condition failed: one read to decide which 409 (or 404) applies.
      try {
        const res = await doc.send(
          new GetCommand({
            TableName: tableName(),
            Key: key(diskId),
            ConsistentRead: true,
          })
        );
        const current = res.Item as DiskRecord | undefined;
        if (!current || current.GSI1PK !== `MGMT#${tokenHash}` || current.deleting === true) {
          return { outcome: "not-found" };
        }
        if (current.publishedGeneration !== expectedGeneration) {
          return { outcome: "stale" };
        }
        if (current.pendingUploadCount !== 0) {
          return { outcome: "uploads-in-flight" };
        }
        // State changed between the write and the read; treat as stale so the client reloads.
        return { outcome: "stale" };
      } catch (error) {
        return failGeneric(error, "saveDisk.fallbackRead");
      }
    },

    async deleteDisk(diskId, tokenHash) {
      try {
        await doc.send(
          new DeleteCommand({
            TableName: tableName(),
            Key: key(diskId),
            ConditionExpression: "attribute_exists(PK) AND GSI1PK = :hash",
            ExpressionAttributeValues: { ":hash": `MGMT#${tokenHash}` },
          })
        );
        return true;
      } catch (error) {
        if (error instanceof ConditionalCheckFailedException) return false;
        return failGeneric(error, "deleteDisk");
      }
    },
  };
}

let repository: DisksRepository | null = null;

/** DynamoDB-backed singleton, cached like getDocumentClient(). */
export function getDisksRepository(): DisksRepository {
  if (repository) return repository;
  repository = createDynamoDisksRepository();
  return repository;
}
