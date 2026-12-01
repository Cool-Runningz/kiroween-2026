import type { APIGatewayProxyEvent } from "aws-lambda";
import type { DisksRepository } from "./disksRepository";
import { hashToken, isValidTokenFormat } from "./tokens";

export type AuthResult = { ok: true; tokenHash: string } | { ok: false };

const BEARER_PREFIX = "Bearer ";

/** Finds the Authorization header value, matching the header name case-insensitively. */
export function findAuthorizationHeader(event: APIGatewayProxyEvent): string | undefined {
  const headers = event.headers;
  if (!headers) return undefined;
  for (const key of Object.keys(headers)) {
    if (key.toLowerCase() === "authorization") {
      const value = headers[key];
      return typeof value === "string" ? value : undefined;
    }
  }
  return undefined;
}

/**
 * Authenticates a request from its `Authorization: Bearer <token>` header only
 * (never the path, query string, or body). Every failure mode returns the same
 * `{ ok: false }`. Success means an Identity_Item exists for the token hash,
 * independent of how many disks the identity owns.
 */
export async function authenticate(
  event: APIGatewayProxyEvent,
  repo: DisksRepository,
): Promise<AuthResult> {
  const header = findAuthorizationHeader(event);
  if (header === undefined || !header.startsWith(BEARER_PREFIX)) {
    return { ok: false };
  }

  const token = header.slice(BEARER_PREFIX.length);
  if (!isValidTokenFormat(token)) {
    return { ok: false };
  }

  const tokenHash = hashToken(token);
  const exists = await repo.identityExists(tokenHash);
  return exists ? { ok: true, tokenHash } : { ok: false };
}
