/**
 * Recipient routes (Phase 5). The Sharing_Token arrives only in `Authorization: Bearer`.
 * Read-only: no DynamoDB or S3 write. Never logs a token, key, hash, signed URL or file content.
 * Every refusal except LINK_OFF is the same generic 404; recipients never get a 401.
 */

import type { APIGatewayProxyEvent, APIGatewayProxyResult } from "aws-lambda";
import { findAuthorizationHeader } from "../lib/auth";
import { sanitizeDownloadName } from "../lib/downloadName";
import { KEEP_URL_TTL_SECONDS } from "../lib/fileConstants";
import { recipientAccess, readPublishedSnapshot } from "../lib/publishedView";
import { linkOff, noStore, notFound, ok } from "../lib/response";
import { shareKeyFor } from "../lib/shareTokens";
import { currentFileStore, currentObjectStore } from "../lib/storeProviders";
import { isValidTokenFormat } from "../lib/tokens";
import { getRepository, isValidDiskId } from "./disks";

const BEARER_PREFIX = "Bearer ";

/** The token from the Authorization header, or null when absent or not 43 base64url characters. */
function readSharingToken(event: APIGatewayProxyEvent): string | null {
  const header = findAuthorizationHeader(event);
  if (header === undefined || !header.startsWith(BEARER_PREFIX)) return null;
  const token = header.slice(BEARER_PREFIX.length);
  return isValidTokenFormat(token) ? token : null;
}

export async function getSharedDiskHandler(event: APIGatewayProxyEvent): Promise<APIGatewayProxyResult> {
  const token = readSharingToken(event);
  if (token === null) return noStore(notFound());

  const presentedKey = shareKeyFor(token);
  const repo = getRepository();
  const diskIds = await repo.findDiskIdsByShareKey(presentedKey);
  const access = recipientAccess(presentedKey);
  const deps = { disks: repo, files: currentFileStore(), objects: currentObjectStore() };

  // At most one id in practice; if several, the first that is not refused wins.
  let refusal: "off" | null = null;
  for (const diskId of diskIds) {
    const result = await readPublishedSnapshot(diskId, access, deps);
    if (result.outcome === "ok") return noStore(ok(result.view));
    if (result.outcome === "off") refusal = "off";
  }
  return noStore(refusal === "off" ? linkOff() : notFound());
}

export async function downloadSharedFileHandler(
  event: APIGatewayProxyEvent,
  params: Record<string, string> = {}
): Promise<APIGatewayProxyResult> {
  const token = readSharingToken(event);
  const fileId = params.fileId ?? "";
  if (token === null || !isValidDiskId(fileId)) return noStore(notFound());

  const presentedKey = shareKeyFor(token);
  const repo = getRepository();
  const diskIds = await repo.findDiskIdsByShareKey(presentedKey);
  const access = recipientAccess(presentedKey);
  const files = currentFileStore();
  const objects = currentObjectStore();

  let refusal: "off" | null = null;
  for (const diskId of diskIds) {
    const disk = await repo.getDiskById(diskId);
    const decision = access(disk);
    if (decision === "off") refusal = "off";
    if (decision !== "ok" || !disk) continue;

    const file = await files.getPublishedFile(diskId, fileId, disk.publishedGeneration);
    if (!file || file.type !== "photo") continue;

    const signed = await objects.createDownloadUrl({
      diskId,
      fileId,
      mimeType: file.mimeType as string,
      fileName: file.fileName as string,
      downloadName: sanitizeDownloadName(file.fileName as string, file.mimeType as string),
      ttlSeconds: KEEP_URL_TTL_SECONDS,
    });
    return noStore(ok({ url: signed.url, expiresAt: signed.expiresAt }));
  }
  return noStore(refusal === "off" ? linkOff() : notFound());
}
