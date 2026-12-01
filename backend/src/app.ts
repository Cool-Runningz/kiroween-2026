import { APIGatewayProxyEvent, APIGatewayProxyResult } from "aws-lambda";
import { healthHandler } from "./modules/health";
import {
  createDiskHandler,
  listDisksHandler,
  getDiskHandler,
  updateDiskHandler,
  saveDiskHandler,
  deleteDiskHandler,
} from "./modules/disks";
import {
  requestUploadHandler,
  retryUploadHandler,
  listFilesHandler,
  confirmUploadHandler,
  cancelUploadHandler,
  createFileHandler,
  editFileHandler,
  removeFileHandler,
} from "./modules/files";
import {
  getSharingHandler,
  setSharingHandler,
  regenerateSharingHandler,
  previewHandler,
} from "./modules/sharing";
import { downloadSharedFileHandler, getSharedDiskHandler } from "./modules/shared";
import { notFound, serverError } from "./lib/response";
import { Route, findRoute } from "./lib/router";

/** Exported so the deleting-matrix test can check every registered route has an entry. */
export const routes: Route[] = [
  { method: "GET", template: "/health", handler: healthHandler },
  { method: "POST", template: "/disks", handler: createDiskHandler },
  { method: "GET", template: "/disks", handler: listDisksHandler },
  { method: "GET", template: "/disks/{diskId}", handler: getDiskHandler },
  { method: "PUT", template: "/disks/{diskId}", handler: updateDiskHandler },
  { method: "POST", template: "/disks/{diskId}/save", handler: saveDiskHandler },
  { method: "DELETE", template: "/disks/{diskId}", handler: deleteDiskHandler },
  { method: "POST", template: "/disks/{diskId}/files/uploads", handler: requestUploadHandler },
  { method: "POST", template: "/disks/{diskId}/files/uploads/{fileId}/retry", handler: retryUploadHandler },
  { method: "POST", template: "/disks/{diskId}/files/uploads/{fileId}/confirm", handler: confirmUploadHandler },
  { method: "POST", template: "/disks/{diskId}/files/uploads/{fileId}/cancel", handler: cancelUploadHandler },
  { method: "GET", template: "/disks/{diskId}/files", handler: listFilesHandler },
  { method: "POST", template: "/disks/{diskId}/files", handler: createFileHandler },
  { method: "PUT", template: "/disks/{diskId}/files/{fileId}", handler: editFileHandler },
  { method: "DELETE", template: "/disks/{diskId}/files/{fileId}", handler: removeFileHandler },
  { method: "GET", template: "/disks/{diskId}/sharing", handler: getSharingHandler },
  { method: "PUT", template: "/disks/{diskId}/sharing", handler: setSharingHandler },
  { method: "POST", template: "/disks/{diskId}/sharing/regenerate", handler: regenerateSharingHandler },
  { method: "GET", template: "/disks/{diskId}/preview", handler: previewHandler },
  { method: "GET", template: "/shared/disk", handler: getSharedDiskHandler },
  { method: "POST", template: "/shared/files/{fileId}/download", handler: downloadSharedFileHandler },
];

export const handler = async (
  event: APIGatewayProxyEvent
): Promise<APIGatewayProxyResult> => {
  const match = findRoute(routes, event.httpMethod, event.path);

  if (!match) {
    return notFound();
  }

  try {
    return await match.route.handler(event, match.params);
  } catch (err) {
    console.error(
      "Unhandled error in handler:",
      (err as Error)?.name ?? "UnknownError"
    );
    return serverError();
  }
};
