export interface HealthResponse {
  status: "ok";
  timestamp: string; // ISO 8601
  version: string; // semver
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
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

export async function get<T>(path: string): Promise<T> {
  // Read at call time (not module load) so tests can override it.
  const baseUrl = (import.meta.env.VITE_API_BASE_URL ?? "").replace(/\/+$/, "");
  const url = `${baseUrl}${path.startsWith("/") ? path : `/${path}`}`;

  const response = await fetch(url);
  const body = await readJson(response);

  if (!response.ok) {
    const code =
      isRecord(body) && typeof body.code === "string" ? body.code : "UNKNOWN_ERROR";
    const message =
      isRecord(body) && typeof body.error === "string"
        ? body.error
        : `Request failed with status ${response.status}`;
    throw new ApiError(response.status, code, message);
  }

  return body as T;
}

export const apiClient: ApiClient = { get };

export function getHealth(): Promise<HealthResponse> {
  return get<HealthResponse>("/health");
}
