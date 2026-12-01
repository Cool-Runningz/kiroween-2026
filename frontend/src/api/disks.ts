import type { CreatorToken } from "../lib/sharingToken";
import { request } from "./client";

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
  activeItemCount?: number;
  createdAt: string;
}

export interface DiskMetadataInput {
  name: string;
  creatorLabel: string;
  colors: string[];
  labelStyle: string;
}

export interface CreateDiskResponse extends PublicDisk {
  /** Present only when the backend created a new management identity. */
  managementToken?: string;
}

// Tokens are passed in by the caller and forwarded straight to `request`.
// They are never stored here or placed in a URL.

export function createDisk(
  input: DiskMetadataInput,
  token?: CreatorToken,
): Promise<CreateDiskResponse> {
  return request<CreateDiskResponse>("/disks", { method: "POST", body: input, token });
}

export function listDisks(token: CreatorToken): Promise<{ disks: PublicDisk[] }> {
  return request<{ disks: PublicDisk[] }>("/disks", { method: "GET", token });
}

export function getDisk(diskId: string, token: CreatorToken): Promise<PublicDisk> {
  return request<PublicDisk>(`/disks/${encodeURIComponent(diskId)}`, { method: "GET", token });
}

export function updateDisk(
  diskId: string,
  input: DiskMetadataInput,
  token: CreatorToken,
): Promise<PublicDisk> {
  return request<PublicDisk>(`/disks/${encodeURIComponent(diskId)}`, {
    method: "PUT",
    body: input,
    token,
  });
}

export function saveDisk(
  diskId: string,
  expectedGeneration: number,
  token: CreatorToken,
): Promise<PublicDisk> {
  return request<PublicDisk>(`/disks/${encodeURIComponent(diskId)}/save`, {
    method: "POST",
    body: { expectedGeneration },
    token,
  });
}

export function deleteDisk(diskId: string, token: CreatorToken): Promise<{ diskId: string }> {
  return request<{ diskId: string }>(`/disks/${encodeURIComponent(diskId)}`, {
    method: "DELETE",
    token,
  });
}
