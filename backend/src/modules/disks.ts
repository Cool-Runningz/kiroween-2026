import type { APIGatewayProxyEvent, APIGatewayProxyResult } from "aws-lambda";
import { randomUUID } from "node:crypto";
import { authenticate } from "../lib/auth";
import type { AuthResult } from "../lib/auth";
import { getDisksRepository } from "../lib/disksRepository";
import type { DisksRepository, DiskRecord } from "../lib/disksRepository";
import { badRequest, conflict, created, notFound, ok, unauthorized } from "../lib/response";
import { generateManagementToken, hashToken } from "../lib/tokens";
import { parseRequestBody, validateDiskMetadata, validateExpectedGeneration } from "../lib/validation";
import type { ValidationResult } from "../lib/validation";

export const MAX_DISKS_PER_IDENTITY = 50;

/** Key-free shape returned to creators. Metadata is the Working_Values (from `draft`). */
export interface PublicDisk {
  diskId: string;
  name: string;
  creatorLabel: string;
  colors: string[];
  labelStyle: string;
  publishedGeneration: number;
  pendingUploadCount: number;
  savedAt?: string;
  sharingEnabled: boolean;
  totalWorkingSize: number;
  totalPublishedSize: number;
  activeItemCount: number;
  createdAt: string;
}

export interface CreateDiskResponse extends PublicDisk {
  managementToken?: string;
}

// --- Injectable repository -------------------------------------------------

let repositoryOverride: DisksRepository | null = null;

/** Tests inject a fake here; pass null to restore the DynamoDB-backed default. */
export function setDisksRepository(repo: DisksRepository | null): void {
  repositoryOverride = repo;
}

export function getRepository(): DisksRepository {
  return repositoryOverride ?? getDisksRepository();
}

// --- Shared helpers --------------------------------------------------------

/** Maps a stored record to the public shape. Never emits keys or the draft map. */
export function toPublicDisk(record: DiskRecord): PublicDisk {
  const { draft } = record;
  const disk: PublicDisk = {
    diskId: record.diskId,
    name: draft.name,
    creatorLabel: draft.creatorLabel,
    colors: draft.colors,
    labelStyle: draft.labelStyle,
    publishedGeneration: record.publishedGeneration,
    pendingUploadCount: record.pendingUploadCount,
    sharingEnabled: record.sharingEnabled,
    totalWorkingSize: record.totalWorkingSize,
    totalPublishedSize: record.totalPublishedSize,
    activeItemCount: record.activeItemCount ?? 0,
    createdAt: record.createdAt,
  };
  if (record.savedAt !== undefined) {
    disk.savedAt = record.savedAt;
  }
  return disk;
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isValidDiskId(value: string): boolean {
  return UUID_PATTERN.test(value);
}

/** True when any Authorization header is present (name matched case-insensitively). */
export function hasAuthorizationHeader(event: APIGatewayProxyEvent): boolean {
  const headers = event.headers;
  if (!headers) return false;
  return Object.keys(headers).some(
    (key) => key.toLowerCase() === "authorization" && headers[key] !== undefined,
  );
}

/** Authenticates with the current repository; every failure is the same generic 401. */
export function authenticateRequest(event: APIGatewayProxyEvent): Promise<AuthResult> {
  return authenticate(event, getRepository());
}

export function validationError(field: string, message: string): APIGatewayProxyResult {
  return badRequest(`${field}: ${message}`, "VALIDATION_ERROR");
}

/** Parses the body and validates the four metadata fields. */
export function readDiskMetadata(
  event: APIGatewayProxyEvent,
): ReturnType<typeof validateDiskMetadata> {
  const parsed: ValidationResult<Record<string, unknown>> = parseRequestBody(event.body);
  if (!parsed.ok) return parsed;
  return validateDiskMetadata(parsed.value);
}

// --- Handlers --------------------------------------------------------------

export async function createDiskHandler(
  event: APIGatewayProxyEvent,
  _params: Record<string, string> = {},
): Promise<APIGatewayProxyResult> {
  const repo = getRepository();
  const hasHeader = hasAuthorizationHeader(event);

  let tokenHash: string | undefined;
  if (hasHeader) {
    const auth = await authenticate(event, repo);
    if (!auth.ok) return unauthorized();
    tokenHash = auth.tokenHash;
  }

  const metadata = readDiskMetadata(event);
  if (!metadata.ok) return validationError(metadata.field, metadata.message);

  const diskId = randomUUID();
  const createdAt = new Date().toISOString();

  if (tokenHash !== undefined) {
    const count = await repo.countDisksForTokenHash(tokenHash);
    if (count >= MAX_DISKS_PER_IDENTITY) {
      return conflict("Disk limit reached", "DISK_LIMIT_REACHED");
    }
    const record = await repo.createDisk({ ...metadata.value, diskId, tokenHash, createdAt });
    const body: CreateDiskResponse = toPublicDisk(record);
    return created(body);
  }

  const managementToken = generateManagementToken();
  const record = await repo.createDiskWithNewIdentity({
    ...metadata.value,
    diskId,
    tokenHash: hashToken(managementToken),
    createdAt,
  });
  const body: CreateDiskResponse = { ...toPublicDisk(record), managementToken };
  return created(body, { noStore: true });
}

export async function listDisksHandler(
  event: APIGatewayProxyEvent,
  _params: Record<string, string> = {},
): Promise<APIGatewayProxyResult> {
  const repo = getRepository();
  const auth = await authenticate(event, repo);
  if (!auth.ok) return unauthorized();

  const records = await repo.listDisksByTokenHash(auth.tokenHash);
  return ok({ disks: records.map(toPublicDisk) });
}

export async function getDiskHandler(
  event: APIGatewayProxyEvent,
  params: Record<string, string> = {},
): Promise<APIGatewayProxyResult> {
  const repo = getRepository();
  const auth = await authenticate(event, repo);
  if (!auth.ok) return unauthorized();

  const diskId = params.diskId ?? "";
  if (!isValidDiskId(diskId)) return notFound();

  const record = await repo.getDiskById(diskId);
  if (!record || record.GSI1PK !== `MGMT#${auth.tokenHash}`) return notFound();

  return ok(toPublicDisk(record));
}

export async function updateDiskHandler(
  event: APIGatewayProxyEvent,
  params: Record<string, string> = {},
): Promise<APIGatewayProxyResult> {
  const repo = getRepository();
  const auth = await authenticate(event, repo);
  if (!auth.ok) return unauthorized();

  const diskId = params.diskId ?? "";
  if (!isValidDiskId(diskId)) return notFound();

  const metadata = readDiskMetadata(event);
  if (!metadata.ok) return validationError(metadata.field, metadata.message);

  const record = await repo.updateDiskDraft(diskId, auth.tokenHash, metadata.value);
  if (!record) return notFound();

  return ok(toPublicDisk(record));
}

export async function saveDiskHandler(
  event: APIGatewayProxyEvent,
  params: Record<string, string> = {},
): Promise<APIGatewayProxyResult> {
  const repo = getRepository();
  const auth = await authenticate(event, repo);
  if (!auth.ok) return unauthorized();

  const diskId = params.diskId ?? "";
  if (!isValidDiskId(diskId)) return notFound();

  const parsed = parseRequestBody(event.body);
  if (!parsed.ok) return validationError(parsed.field, parsed.message);
  const generation = validateExpectedGeneration(parsed.value);
  if (!generation.ok) return validationError(generation.field, generation.message);

  const result = await repo.saveDisk(diskId, auth.tokenHash, generation.value);
  switch (result.outcome) {
    case "saved":
      return ok(toPublicDisk(result.disk));
    case "stale":
      return conflict("Disk was changed elsewhere; reload and try again", "STALE_WRITE");
    case "uploads-in-flight":
      return conflict("Uploads are still in progress", "UPLOADS_IN_FLIGHT");
    case "not-found":
      return notFound();
  }
}

export async function deleteDiskHandler(
  event: APIGatewayProxyEvent,
  params: Record<string, string> = {},
): Promise<APIGatewayProxyResult> {
  const repo = getRepository();
  const auth = await authenticate(event, repo);
  if (!auth.ok) return unauthorized();

  const diskId = params.diskId ?? "";
  if (!isValidDiskId(diskId)) return notFound();

  const deleted = await repo.deleteDisk(diskId, auth.tokenHash);
  if (!deleted) return notFound();

  return ok({ diskId });
}
