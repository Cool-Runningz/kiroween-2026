/**
 * Creator sharing routes (Phase 5): sharing state, turn on/off, regenerate, and the
 * creator-authenticated preview. Never logs a token, hash, key, secret or signed URL.
 */

import type { APIGatewayProxyEvent, APIGatewayProxyResult } from "aws-lambda";
import type { DiskRecord, SharingWriteResult } from "../lib/disksRepository";
import { badRequest, conflict, noStore, notFound, ok, serverError, unauthorized } from "../lib/response";
import {
  ShareSecretUnavailable,
  checkDisplayableLink,
  deriveSharingToken,
  getShareSecret,
  shareKeyFor,
} from "../lib/shareTokens";
import { previewAccess, readPublishedSnapshot } from "../lib/publishedView";
import { currentFileStore, currentObjectStore } from "../lib/storeProviders";
import { parseRequestBody } from "../lib/validation";
import { authenticateRequest, getRepository, isValidDiskId } from "./disks";

export interface SharingState {
  sharingEnabled: boolean;
  hasLink: boolean;
  /** Only while sharing is on and needsNewLink is false. */
  sharingToken?: string;
  linkReady: boolean;
  /** Computed on every read, never stored. */
  needsNewLink: boolean;
  saved: boolean;
}

const PROBE_ATTEMPTS = 3;
let probeDelayMs = 150;

/** Tests set a short delay; pass null to restore the default. */
export function setProbeDelayMs(ms: number | null): void {
  probeDelayMs = ms ?? 150;
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** Logs only the error name and a fixed label. */
function logSecretUnavailable(err: ShareSecretUnavailable): void {
  console.error(JSON.stringify({ errorName: err.name, context: "shareTokens" }));
}

function secretUnavailable(err: ShareSecretUnavailable): APIGatewayProxyResult {
  logSecretUnavailable(err);
  return noStore(serverError());
}

/** Bounded GSI2 probe: at most 3 attempts, about 150 ms apart. */
async function probeLinkReady(diskId: string, token: string): Promise<boolean> {
  const key = shareKeyFor(token);
  const repo = getRepository();
  for (let attempt = 0; attempt < PROBE_ATTEMPTS; attempt += 1) {
    if (attempt > 0) await sleep(probeDelayMs);
    const ids = await repo.findDiskIdsByShareKey(key);
    if (ids.includes(diskId)) return true;
  }
  return false;
}

async function buildState(disk: DiskRecord, secret: Buffer): Promise<SharingState> {
  const hasLink = typeof disk.shareCounter === "number";
  const link = checkDisplayableLink(secret, disk);
  const state: SharingState = {
    sharingEnabled: disk.sharingEnabled === true,
    hasLink,
    linkReady: false,
    needsNewLink: link.needsNewLink,
    saved: typeof disk.savedAt === "string" && disk.savedAt.length > 0,
  };
  if (state.sharingEnabled && hasLink && !link.needsNewLink && link.token) {
    state.sharingToken = link.token;
    state.linkReady = await probeLinkReady(disk.diskId, link.token);
  }
  return state;
}

type Prepared = { ok: true; tokenHash: string; diskId: string } | { ok: false; response: APIGatewayProxyResult };

async function prepare(event: APIGatewayProxyEvent, params: Record<string, string>): Promise<Prepared> {
  const auth = await authenticateRequest(event);
  if (!auth.ok) return { ok: false, response: noStore(unauthorized()) };
  const diskId = params.diskId ?? "";
  if (!isValidDiskId(diskId)) return { ok: false, response: noStore(notFound()) };
  return { ok: true, tokenHash: auth.tokenHash, diskId };
}

function ownedLive(disk: DiskRecord | null, tokenHash: string): disk is DiskRecord {
  return !!disk && disk.GSI1PK === `MGMT#${tokenHash}` && disk.deleting !== true;
}

async function respondWithWrite(result: SharingWriteResult, secret: Buffer): Promise<APIGatewayProxyResult> {
  switch (result.outcome) {
    case "ok":
      return noStore(ok(await buildState(result.disk, secret)));
    case "not-saved":
      return noStore(conflict("Save the disk once before sharing it", "NOT_SAVED_YET"));
    case "no-link":
      return noStore(conflict("There is no link to replace yet", "NO_LINK_YET"));
    case "stale":
      return noStore(conflict("Disk was changed elsewhere; reload and try again", "STALE_WRITE"));
    case "not-found":
      return noStore(notFound());
  }
}

export async function getSharingHandler(
  event: APIGatewayProxyEvent,
  params: Record<string, string> = {},
): Promise<APIGatewayProxyResult> {
  const prep = await prepare(event, params);
  if (!prep.ok) return prep.response;
  try {
    const secret = getShareSecret();
    const disk = await getRepository().getDiskById(prep.diskId);
    if (!ownedLive(disk, prep.tokenHash)) return noStore(notFound());
    return noStore(ok(await buildState(disk, secret)));
  } catch (err) {
    if (err instanceof ShareSecretUnavailable) return secretUnavailable(err);
    throw err;
  }
}

export async function setSharingHandler(
  event: APIGatewayProxyEvent,
  params: Record<string, string> = {},
): Promise<APIGatewayProxyResult> {
  const prep = await prepare(event, params);
  if (!prep.ok) return prep.response;

  const parsed = parseRequestBody(event.body);
  if (!parsed.ok) return noStore(badRequest(`${parsed.field}: ${parsed.message}`, "VALIDATION_ERROR"));
  const enabled = parsed.value.enabled;
  if (typeof enabled !== "boolean") {
    return noStore(badRequest("enabled: must be true or false", "VALIDATION_ERROR"));
  }

  try {
    const secret = getShareSecret();
    const firstKey = shareKeyFor(deriveSharingToken(secret, prep.diskId, 1));
    const result = await getRepository().setSharingEnabled(prep.diskId, prep.tokenHash, enabled, firstKey);
    return await respondWithWrite(result, secret);
  } catch (err) {
    if (err instanceof ShareSecretUnavailable) return secretUnavailable(err);
    throw err;
  }
}

export async function regenerateSharingHandler(
  event: APIGatewayProxyEvent,
  params: Record<string, string> = {},
): Promise<APIGatewayProxyResult> {
  const prep = await prepare(event, params);
  if (!prep.ok) return prep.response;
  try {
    const secret = getShareSecret();
    const repo = getRepository();
    const disk = await repo.getDiskById(prep.diskId);
    if (!ownedLive(disk, prep.tokenHash)) return noStore(notFound());
    if (typeof disk.shareCounter !== "number") {
      return noStore(conflict("There is no link to replace yet", "NO_LINK_YET"));
    }
    const expected = disk.shareCounter;
    const newKey = shareKeyFor(deriveSharingToken(secret, prep.diskId, expected + 1));
    const result = await repo.regenerateShareLink(prep.diskId, prep.tokenHash, expected, newKey);
    return await respondWithWrite(result, secret);
  } catch (err) {
    if (err instanceof ShareSecretUnavailable) return secretUnavailable(err);
    throw err;
  }
}

/** Creator preview: the same published view a recipient gets, authorised by ownership. Works with sharing off. */
export async function previewHandler(
  event: APIGatewayProxyEvent,
  params: Record<string, string> = {},
): Promise<APIGatewayProxyResult> {
  const prep = await prepare(event, params);
  if (!prep.ok) return prep.response;

  const result = await readPublishedSnapshot(prep.diskId, previewAccess(prep.tokenHash), {
    disks: getRepository(),
    files: currentFileStore(),
    objects: currentObjectStore(),
  });
  switch (result.outcome) {
    case "ok":
      return noStore(ok(result.view));
    case "not-saved":
      return noStore(conflict("Save the disk once before previewing it", "NOT_SAVED_YET"));
    default:
      return noStore(notFound());
  }
}
