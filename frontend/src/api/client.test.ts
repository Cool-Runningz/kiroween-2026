import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, getHealth, request } from "./client";
import { createDisk, listDisks } from "./disks";

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("api client", () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function lastInit(): RequestInit {
    return fetchMock.mock.calls[0][1] as RequestInit;
  }

  it("sends Authorization: Bearer <token> when a token is passed", async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, { disks: [] }));
    await listDisks("tok123");
    const headers = lastInit().headers as Record<string, string>;
    expect(headers.Authorization).toBe("Bearer tok123");
  });

  it("omits Authorization when no token is passed", async () => {
    fetchMock.mockResolvedValue(jsonResponse(201, { diskId: "d1" }));
    await createDisk({ name: "n", creatorLabel: "", colors: ["red"], labelStyle: "plain" });
    const headers = lastInit().headers as Record<string, string>;
    expect("Authorization" in headers).toBe(false);
    expect(lastInit().method).toBe("POST");
    expect(JSON.parse(lastInit().body as string).name).toBe("n");
  });

  it("never places the token in the URL", async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, { disks: [] }));
    await listDisks("secret-token");
    expect(String(fetchMock.mock.calls[0][0])).not.toContain("secret-token");
  });

  it("throws ApiError with status and code on non-2xx", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(409, { code: "STALE_WRITE", error: "Reload and try again" }),
    );
    const error = await request("/disks/x/save", { method: "POST", token: "t" }).catch(
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).status).toBe(409);
    expect((error as ApiError).code).toBe("STALE_WRITE");
    expect((error as ApiError).message).toBe("Reload and try again");
  });

  it("falls back to UNKNOWN_ERROR when the error body is not JSON", async () => {
    fetchMock.mockResolvedValue(new Response("oops", { status: 502 }));
    await expect(request("/disks")).rejects.toMatchObject({
      status: 502,
      code: "UNKNOWN_ERROR",
    });
  });

  it("getHealth still returns the parsed body", async () => {
    const body = { status: "ok", timestamp: "2026-01-01T00:00:00Z", version: "1.0.0" };
    fetchMock.mockResolvedValue(jsonResponse(200, body));
    await expect(getHealth()).resolves.toEqual(body);
    expect(String(fetchMock.mock.calls[0][0])).toMatch(/\/health$/);
  });
});
