import type { CreatorToken, SharingToken } from "../lib/sharingToken";
export interface HealthResponse {
  status: "ok";
  timestamp: string; // ISO 8601
  version: string; // semver
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;

  /** Whole seconds from the `Retry-After` response header, when present and valid. */
  readonly retryAfterSeconds?: number;

  constructor(status: number, code: string, message: string, retryAfterSeconds?: number) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    if (retryAfterSeconds !== undefined) {
      this.retryAfterSeconds = retryAfterSeconds;
    }
  }
}

export interface ApiClient {
  get<T>(path: string): Promise<T>;
}

async function readJson(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return undefined;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function parseRetryAfter(value: string | null): number | undefined {
  if (value === null || !/^\d+$/.test(value.trim())) return undefined;
  return Number.parseInt(value.trim(), 10);
}

export interface RequestOptions {
  method?: "GET" | "POST" | "PUT" | "DELETE";
  body?: unknown; // JSON-serialized if present
  token?: CreatorToken; // sent as Authorization: Bearer <token>; never put in the URL
}

export async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = "GET", body, token } = options;
  return send<T>(path, method, body, token);
}

/**
 * Recipient request. The Sharing_Token goes only in `Authorization: Bearer`, never in the
 * URL. A separate function (and type) from `request()` so neither token kind can be passed
 * to the other path.
 */
export function sharedRequest<T>(
  path: string,
  token: SharingToken,
  method: "GET" | "POST" = "GET",
): Promise<T> {
  return send<T>(path, method, undefined, token);
}

async function send<T>(
  path: string,
  method: string,
  body: unknown,
  token: string | undefined,
): Promise<T> {
  // Read at call time (not module load) so tests can override it.
  const baseUrl = (import.meta.env.VITE_API_BASE_URL ?? "").replace(/\/+$/, "");
  const url = `${baseUrl}${path.startsWith("/") ? path : `/${path}`}`;

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };

  const init: RequestInit = { method, headers };
  if (body !== undefined) {
    init.body = JSON.stringify(body);
  }

  const response = await fetch(url, init);
  const responseBody = await readJson(response);

  if (!response.ok) {
    const code =
      isRecord(responseBody) && typeof responseBody.code === "string"
        ? responseBody.code
        : "UNKNOWN_ERROR";
    const message =
      isRecord(responseBody) && typeof responseBody.error === "string"
        ? responseBody.error
        : `Request failed with status ${response.status}`;
    throw new ApiError(
      response.status,
      code,
      message,
      parseRetryAfter(response.headers.get("Retry-After")),
    );
  }

  return responseBody as T;
}

export function get<T>(path: string, token?: CreatorToken): Promise<T> {
  return request<T>(path, { method: "GET", token });
}

export const apiClient: ApiClient = { get };

export function getHealth(): Promise<HealthResponse> {
  return get<HealthResponse>("/health");
}
