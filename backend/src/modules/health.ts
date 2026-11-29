import { APIGatewayProxyEvent, APIGatewayProxyResult } from "aws-lambda";
import { ok } from "../lib/response";

export async function healthHandler(
  _event: APIGatewayProxyEvent
): Promise<APIGatewayProxyResult> {
  return ok({
    status: "ok",
    timestamp: new Date().toISOString(),
    version: process.env.APP_VERSION ?? "1.0.0",
  });
}
