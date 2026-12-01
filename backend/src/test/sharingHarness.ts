/**
 * Test harness for the Phase 5 sharing route tests: goes through the real app handler with the
 * in-memory fakes. Tokens live only in memory. Nothing here prints a token, hash or secret.
 */

import type { APIGatewayProxyEvent, APIGatewayProxyResult } from "aws-lambda";
import { expect, vi } from "vitest";
import { handler } from "../app";
import { setDisksRepository } from "../modules/disks";
import { setProbeDelayMs } from "../modules/sharing";
import { SHARE_SECRET_ENV } from "../lib/shareTokens";
import { setFileStore, setObjectStore } from "../lib/storeProviders";
import { hashToken } from "../lib/tokens";
import { createFakeDisksRepository } from "./fakeDisksRepository";
import { createFakeFileStore } from "./fakeFileStore";
import { FakeObjectStore } from "./fakeObjectStore";

export const SECRET_A = "a1".repeat(32);
export const SECRET_B = "b2".repeat(32);

export const META = { name: "Mixtape", creatorLabel: "Alex", colors: ["classic-gray"], labelStyle: "handwritten" };

export const repo = createFakeDisksRepository();
export const files = createFakeFileStore(repo);

/** The object store installed by setupHarness (reset on every setup). */
export const objects = new FakeObjectStore();

let savedSecret: string | undefined;

export function setupHarness(): void {
  savedSecret = process.env[SHARE_SECRET_ENV];
  process.env[SHARE_SECRET_ENV] = SECRET_A;
  repo.reset();
  files.reset();
  setDisksRepository(repo);
  setFileStore(files);
  objects.reset();
  setObjectStore(objects);
  setProbeDelayMs(1);
}

export function teardownHarness(): void {
  vi.restoreAllMocks();
  setDisksRepository(null);
  setFileStore(null);
  setObjectStore(null);
  setProbeDelayMs(null);
  if (savedSecret === undefined) delete process.env[SHARE_SECRET_ENV];
  else process.env[SHARE_SECRET_ENV] = savedSecret;
}

export function call(method: string, path: string, token?: string, body?: unknown): Promise<APIGatewayProxyResult> {
  const headers: Record<string, string> = {};
  if (token !== undefined) headers.Authorization = `Bearer ${token}`;
  return handler({
    httpMethod: method,
    path,
    headers,
    body: body === undefined ? null : JSON.stringify(body),
  } as unknown as APIGatewayProxyEvent);
}

export const json = (res: APIGatewayProxyResult) => JSON.parse(res.body) as Record<string, unknown>;

export interface Seeded {
  diskId: string;
  token: string;
}

/** A disk with one note. When `save` is true it is saved once (generation 1). */
export async function seedDisk(save: boolean): Promise<Seeded> {
  const created = await call("POST", "/disks", undefined, META);
  expect(created.statusCode).toBe(201);
  const body = json(created);
  const diskId = body.diskId as string;
  const token = body.managementToken as string;
  const note = await call("POST", `/disks/${diskId}/files`, token, { type: "note", text: "Hello there" });
  expect(note.statusCode).toBe(201);
  if (save) {
    const saved = await call("POST", `/disks/${diskId}/save`, token, { expectedGeneration: 0 });
    expect(saved.statusCode).toBe(200);
  }
  return { diskId, token };
}

/** Adds a committed photo to the working state of a disk (not saved). Returns its fileId. */
export async function addPhoto(
  s: Seeded,
  fileId: string,
  fileName = "holiday.jpg",
  mimeType = "image/jpeg",
  expectedGeneration = 0
): Promise<string> {
  const hash = hashToken(s.token);
  const reserved = await files.reservePhotoUpload(s.diskId, hash, { fileId, fileName, mimeType, sizeBytes: 1000 }, expectedGeneration);
  expect(reserved.outcome).toBe("created");
  const claim = await files.claimConfirmation(s.diskId, hash, fileId);
  if (claim.outcome !== "claimed") throw new Error("claim failed");
  const key = `uploads/committed/${s.diskId}/${fileId}`;
  const bytes = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
  objects.seedObject(key, bytes, mimeType, 1000);
  expect((await files.finalizeConfirmation(s.diskId, fileId, claim.leaseId, key)).outcome).toBe("finalized");
  return fileId;
}

export const sharingPath = (diskId: string) => `/disks/${diskId}/sharing`;

export const setSharing = (s: Seeded, enabled: boolean) => call("PUT", sharingPath(s.diskId), s.token, { enabled });

export const readSharing = (s: Seeded) => call("GET", sharingPath(s.diskId), s.token);

/** Recipient read through the real route with a sharing token. */
export const recipientRead = (sharingToken: string) => call("GET", "/shared/disk", sharingToken);

/** Records every console call so a test can assert a value never reached a log. */
export function captureConsole(): () => string {
  const spies = [
    vi.spyOn(console, "log").mockImplementation(() => {}),
    vi.spyOn(console, "error").mockImplementation(() => {}),
    vi.spyOn(console, "warn").mockImplementation(() => {}),
  ];
  return () => JSON.stringify(spies.flatMap((s) => s.mock.calls));
}
