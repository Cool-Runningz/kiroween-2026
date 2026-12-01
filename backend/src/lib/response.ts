import type { APIGatewayProxyResult } from "aws-lambda";

const CORS_HEADERS = {
  // ALLOWED_ORIGIN must be set explicitly in all deployed environments (see template.yaml Globals).
  // "*" is a development-only fallback for local convenience and must never reach a deployed stack.
  "Access-Control-Allow-Origin": process.env.ALLOWED_ORIGIN ?? "*",
  "Access-Control-Allow-Headers": "Content-Type,Authorization",
  "Access-Control-Allow-Methods": "GET,POST,PUT,DELETE,OPTIONS",
  // Lets browser code read Retry-After on 409 responses (Phase 3).
  "Access-Control-Expose-Headers": "Retry-After",
};

function json(statusCode: number, body: unknown): APIGatewayProxyResult {
  return {
    statusCode,
    headers: { "Content-Type": "application/json", ...CORS_HEADERS },
    body: JSON.stringify(body),
  };
}

/** Adds `Cache-Control: no-store` to any response, keeping its other headers. */
export function noStore(result: APIGatewayProxyResult): APIGatewayProxyResult {
  return { ...result, headers: { ...result.headers, "Cache-Control": "no-store" } };
}

export function ok(body: unknown): APIGatewayProxyResult {
  return json(200, body);
}

export function created(
  body: unknown,
  options: { noStore?: boolean } = {},
): APIGatewayProxyResult {
  const result = json(201, body);
  if (options.noStore) {
    result.headers = { ...result.headers, "Cache-Control": "no-store" };
  }
  return result;
}

export function unauthorized(message = "Unauthorized"): APIGatewayProxyResult {
  return json(401, { error: message, code: "UNAUTHORIZED" });
}

export function notFound(message = "Not found"): APIGatewayProxyResult {
  return json(404, { error: message, code: "NOT_FOUND" });
}

/** 410 for a recipient who holds the disk's current link while sharing is off. */
export function linkOff(): APIGatewayProxyResult {
  return json(410, { error: "This link is off", code: "LINK_OFF" });
}

export function badRequest(message: string, code: string): APIGatewayProxyResult {
  return json(400, { error: message, code });
}

export function conflict(message: string, code: string): APIGatewayProxyResult {
  return json(409, { error: message, code });
}

/** 409 with a `Retry-After` header (whole seconds), for CONFIRMATION_IN_PROGRESS and OPERATION_IN_PROGRESS. */
export function conflictWithRetry(
  message: string,
  code: string,
  retryAfterSeconds: number,
): APIGatewayProxyResult {
  const result = conflict(message, code);
  result.headers = { ...result.headers, "Retry-After": String(retryAfterSeconds) };
  return result;
}

export function serverError(message = "Internal server error"): APIGatewayProxyResult {
  return json(500, { error: message, code: "INTERNAL_ERROR" });
}
