import type { SharingToken } from "../lib/sharingToken";
import { sharedRequest } from "./client";
// Types only, from the creator sharing module. Nothing is imported from api/disks.ts or
// api/files.ts (Requirement 5.9).
import type { PublishedView } from "./sharing";

// Recipient calls. The Sharing_Token is sent only in `Authorization: Bearer`; it is never
// put in a path or query string, stored, or logged.

export type { PublishedView };

export interface KeepUrl {
  url: string;
  expiresAt: string;
}

export function getPublishedView(token: SharingToken): Promise<PublishedView> {
  return sharedRequest<PublishedView>("/shared/disk", token, "GET");
}

export function requestKeepUrl(token: SharingToken, fileId: string): Promise<KeepUrl> {
  return sharedRequest<KeepUrl>(
    `/shared/files/${encodeURIComponent(fileId)}/download`,
    token,
    "POST",
  );
}
