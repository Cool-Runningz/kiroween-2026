import type { CreatorToken } from "../lib/sharingToken";
import { request } from "./client";

// Creator-side sharing calls. The Management_Token is passed in by the caller,
// sent only in `Authorization: Bearer`, and never stored, logged or put in a URL.

export interface SharingState {
  sharingEnabled: boolean;
  /** A Sharing_Token exists for this disk (shared at least once). */
  hasLink: boolean;
  /** Present only while sharing is on and `needsNewLink` is false. */
  sharingToken?: string;
  /** The link is already reachable through the index (bounded server probe). */
  linkReady: boolean;
  /** The link can no longer be shown; the creator must make a new one. */
  needsNewLink: boolean;
  /** The disk has been saved at least once, so it can be shared. */
  saved: boolean;
}

export interface PublishedDisk {
  name: string;
  creatorLabel: string;
  colors: string[];
  labelStyle: string;
  savedAt: string;
}

export interface PublishedFile {
  fileId: string;
  type: "photo" | "note" | "link";
  // photo
  fileName?: string;
  sizeBytes?: number;
  mimeType?: string;
  previewUrl?: string;
  previewUrlExpiresAt?: string;
  // note
  text?: string;
  // link
  url?: string;
  label?: string;
}

export interface PublishedView {
  disk: PublishedDisk;
  files: PublishedFile[];
}

const sharingPath = (diskId: string) => `/disks/${encodeURIComponent(diskId)}/sharing`;

export function getSharing(diskId: string, token: CreatorToken): Promise<SharingState> {
  return request<SharingState>(sharingPath(diskId), { method: "GET", token });
}

export function setSharing(diskId: string, enabled: boolean, token: CreatorToken): Promise<SharingState> {
  return request<SharingState>(sharingPath(diskId), { method: "PUT", body: { enabled }, token });
}

export function regenerateLink(diskId: string, token: CreatorToken): Promise<SharingState> {
  return request<SharingState>(`${sharingPath(diskId)}/regenerate`, { method: "POST", token });
}

export function getPreview(diskId: string, token: CreatorToken): Promise<PublishedView> {
  return request<PublishedView>(`/disks/${encodeURIComponent(diskId)}/preview`, {
    method: "GET",
    token,
  });
}
