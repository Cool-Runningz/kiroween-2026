/**
 * Published view rules (Phase 5). Pure functions only: no I/O, no logging.
 * Never log note text, link URLs or labels, file names or signed URLs.
 */

import type { DiskRecord, DisksRepository } from "./disksRepository";
import type { FileRecord, FileStore } from "./fileStore";
import type { ObjectStore } from "./objectStore";
import { shareKeysEqual } from "./shareTokens";

/** What a recipient (or the creator preview) is allowed to see about one file. */
export interface PublishedFile {
  fileId: string;
  type: "photo" | "note" | "link";
  fileName?: string;
  sizeBytes?: number;
  mimeType?: string;
  previewUrl?: string; // added by the snapshot reader for photos
  previewUrlExpiresAt?: string;
  text?: string;
  url?: string;
  label?: string;
}

/** Generation_Filter (tech-conventions.md) plus "photos must be committed". */
export function isInPublishedView(f: FileRecord, n: number): boolean {
  if (f.addedInGeneration > n) return false;
  if (f.removedInGeneration !== undefined && f.removedInGeneration <= n) return false;
  return f.type !== "photo" || f.uploadStatus === "committed";
}

const KIND_ORDER: Readonly<Record<FileRecord["type"], number>> = { photo: 0, note: 1, link: 2 };

/**
 * Same rule as the frontend `orderDeskItems` (frontend/src/lib/deskLayout.ts):
 * photo, note, link; then addedInGeneration; then fileId (plain code-unit comparison).
 * Returns a new array.
 */
export function orderPublishedFiles(files: readonly FileRecord[]): FileRecord[] {
  return [...files].sort((a, b) => {
    if (a.type !== b.type) return KIND_ORDER[a.type] - KIND_ORDER[b.type];
    if (a.addedInGeneration !== b.addedInGeneration) return a.addedInGeneration - b.addedInGeneration;
    return a.fileId < b.fileId ? -1 : a.fileId > b.fileId ? 1 : 0;
  });
}

/**
 * Explicit allow-list projection per type. Never spreads the record, so keys, leases,
 * generations, PK/SK and diskId can never leak. Photo preview URLs are added by the caller.
 */
export function toPublishedFile(file: FileRecord): PublishedFile {
  const base: PublishedFile = { fileId: file.fileId, type: file.type };
  if (file.type === "photo") {
    base.fileName = file.fileName;
    base.sizeBytes = file.sizeBytes;
    base.mimeType = file.mimeType;
  } else if (file.type === "note") {
    base.text = file.text;
  } else {
    base.url = file.url;
    base.label = file.label;
  }
  return base;
}

// ---- Access functions (Requirements 4.2, 12.7) ----

export type AccessDecision = "ok" | "off" | "deny" | "not-saved";

/** Decides access from one strongly consistent Disk_Item read (null = no such disk). */
export type Access = (disk: DiskRecord | null) => AccessDecision;

/**
 * Recipient access, in the fixed order of Requirement 4.2:
 * (a) missing disk, or stored GSI2PK absent or different from the presented key: deny;
 * (b) Deleting_Marker: deny; (c) never saved: not-saved; (d) sharing off: off; (e) ok.
 * `off` is reachable only by a holder of the disk's current token.
 */
export function recipientAccess(presentedKey: string): Access {
  return (disk) => {
    if (!disk || !shareKeysEqual(disk.GSI2PK, presentedKey)) return "deny";
    if (disk.deleting === true) return "deny";
    if (!disk.savedAt) return "not-saved";
    if (!disk.sharingEnabled) return "off";
    return "ok";
  };
}

/**
 * Creator preview access: owned and not deleting, then saved. Independent of sharing,
 * so it never returns `off`.
 */
export function previewAccess(tokenHash: string): Access {
  return (disk) => {
    if (!disk || disk.GSI1PK !== `MGMT#${tokenHash}` || disk.deleting === true) return "deny";
    if (!disk.savedAt) return "not-saved";
    return "ok";
  };
}

// ---- Snapshot reader (Requirement 4.6) ----

export interface PublishedDisk {
  name: string;
  creatorLabel: string;
  colors: string[];
  labelStyle: string;
  savedAt: string;
}

export interface PublishedView {
  disk: PublishedDisk;
  files: PublishedFile[];
}

export type SnapshotResult =
  | { outcome: "ok"; view: PublishedView }
  | { outcome: "off" }
  | { outcome: "deny" }
  | { outcome: "not-saved" };

/** The stores the reader needs. Passed in so this module never imports the store providers. */
export interface SnapshotDeps {
  disks: Pick<DisksRepository, "getDiskById">;
  files: Pick<FileStore, "listPublishedFiles">;
  objects: Pick<ObjectStore, "createDownloadUrl">;
}

/**
 * One consistent snapshot of a single published generation.
 * 1. Strong read of the Disk_Item; `access` must say ok. N and the published fields come from this read only.
 * 2. All file pages, consistent reads, filtered with the same N. No re-read of N, no retry.
 * 3. One final strong read; `access` again, same order. Anything but ok is returned as is.
 * 4. Order, project through the allow-list, sign a preview URL per photo (no downloadName).
 * A Save during step 2 does not fail step 3: the generation-N snapshot is returned.
 * The `draft` map is never read. Nothing is written or logged.
 */
export async function readPublishedSnapshot(
  diskId: string,
  access: Access,
  deps: SnapshotDeps
): Promise<SnapshotResult> {
  const first = await deps.disks.getDiskById(diskId);
  const firstDecision = access(first);
  if (firstDecision !== "ok" || !first || !first.savedAt) {
    return { outcome: firstDecision === "ok" ? "not-saved" : firstDecision };
  }

  const generation = first.publishedGeneration;
  const disk: PublishedDisk = {
    name: first.name,
    creatorLabel: first.creatorLabel,
    colors: [...first.colors],
    labelStyle: first.labelStyle,
    savedAt: first.savedAt,
  };

  const records = await deps.files.listPublishedFiles(diskId, generation);

  const final = await deps.disks.getDiskById(diskId);
  const finalDecision = access(final);
  if (finalDecision !== "ok") return { outcome: finalDecision };

  const files = await Promise.all(
    orderPublishedFiles(records).map(async (record) => {
      const published = toPublishedFile(record);
      if (record.type === "photo") {
        const signed = await deps.objects.createDownloadUrl({
          diskId,
          fileId: record.fileId,
          mimeType: record.mimeType as string,
          fileName: record.fileName as string,
        });
        published.previewUrl = signed.url;
        published.previewUrlExpiresAt = signed.expiresAt;
      }
      return published;
    })
  );

  return { outcome: "ok", view: { disk, files } };
}
