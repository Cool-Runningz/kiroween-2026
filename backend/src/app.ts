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
import { notFound, serverError } from "./lib/response";
import { Route, findRoute } from "./lib/router";

const routes: Route[] = [
  { method: "GET", template: "/health", handler: healthHandler },
  { method: "POST", template: "/disks", handler: createDiskHandler },
  { method: "GET", template: "/disks", handler: listDisksHandler },
  { method: "GET", template: "/disks/{diskId}", handler: getDiskHandler },
  { method: "PUT", template: "/disks/{diskId}", handler: updateDiskHandler },
  { method: "POST", template: "/disks/{diskId}/save", handler: saveDiskHandler },
  { method: "DELETE", template: "/disks/{diskId}", handler: deleteDiskHandler },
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
