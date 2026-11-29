import { APIGatewayProxyEvent, APIGatewayProxyResult } from "aws-lambda";
import { healthHandler } from "./modules/health";
import { notFound, serverError } from "./lib/response";

type RouteHandler = (
  event: APIGatewayProxyEvent
) => Promise<APIGatewayProxyResult>;

interface Route {
  method: string;
  path: string;
  handler: RouteHandler;
}

const routes: Route[] = [
  { method: "GET", path: "/health", handler: healthHandler },
  // Phase 2+: add routes here
];

export const handler = async (
  event: APIGatewayProxyEvent
): Promise<APIGatewayProxyResult> => {
  const { httpMethod, path } = event;

  const route = routes.find((r) => r.method === httpMethod && r.path === path);

  if (!route) {
    return notFound();
  }

  try {
    return await route.handler(event);
  } catch (err) {
    console.error("Unhandled error in handler:", err);
    return serverError();
  }
};
