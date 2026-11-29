import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import type { APIGatewayProxyEvent } from "aws-lambda";

// response.ts reads ALLOWED_ORIGIN at module load, so set it before imports are evaluated.
const TEST_ORIGIN = vi.hoisted(() => {
  process.env.ALLOWED_ORIGIN = "http://localhost:5173";
  return "http://localhost:5173";
});

vi.mock("./modules/health", async () => {
  const actual = await vi.importActual<typeof import("./modules/health")>(
    "./modules/health"
  );
  return { healthHandler: vi.fn(actual.healthHandler) };
});

import { handler } from "./app";
import { healthHandler } from "./modules/health";
import { notFound, serverError } from "./lib/response";

function makeEvent(httpMethod: string, path: string): APIGatewayProxyEvent {
  return {
    httpMethod,
    path,
    body: null,
    headers: {},
    multiValueHeaders: {},
    isBase64Encoded: false,
    pathParameters: null,
    queryStringParameters: null,
    multiValueQueryStringParameters: null,
    stageVariables: null,
    resource: path,
    requestContext: {} as APIGatewayProxyEvent["requestContext"],
  };
}

describe("handler routing", () => {
  it("dispatches GET /health and returns 200 with status/timestamp/version", async () => {
    const res = await handler(makeEvent("GET", "/health"));
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    expect(body.status).toBe("ok");
    expect(typeof body.timestamp).toBe("string");
    expect(Number.isNaN(Date.parse(body.timestamp))).toBe(false);
    expect(typeof body.version).toBe("string");
  });

  it("tolerates a single trailing slash: GET /health/ returns 200", async () => {
    const res = await handler(makeEvent("GET", "/health/"));
    expect(res.statusCode).toBe(200);
    expect(JSON.parse(res.body).status).toBe("ok");
  });

  it.each([
    ["GET", "/unknown"],
    ["POST", "/health"],
    ["GET", "/health//"],
    ["DELETE", "/"],
  ])("returns 404 NOT_FOUND for %s %s", async (method, path) => {
    const res = await handler(makeEvent(method, path));
    expect(res.statusCode).toBe(404);
    expect(JSON.parse(res.body)).toEqual({
      error: "Not found",
      code: "NOT_FOUND",
    });
  });

  describe("when a route handler throws", () => {
    beforeEach(() => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      vi.mocked(healthHandler).mockRejectedValueOnce(
        new Error("secret database failure")
      );
    });
    afterEach(() => {
      vi.restoreAllMocks();
    });

    it("returns 500 INTERNAL_ERROR without leaking the exception message", async () => {
      const res = await handler(makeEvent("GET", "/health"));
      expect(res.statusCode).toBe(500);
      const body = JSON.parse(res.body);
      expect(body.code).toBe("INTERNAL_ERROR");
      expect(res.body).not.toContain("secret database failure");
    });

    it("logs only the error name, never the event, headers, body, or message", async () => {
      const event = makeEvent("GET", "/health");
      event.headers = { Authorization: "Bearer super-secret-token" };
      event.body = '{"secret":"body-value"}';
      await handler(event);
      const logged = JSON.stringify(vi.mocked(console.error).mock.calls);
      expect(logged).toContain("Error");
      for (const leak of [
        "super-secret-token",
        "body-value",
        "secret database failure",
        "Authorization",
      ]) {
        expect(logged).not.toContain(leak);
      }
    });
  });
});

describe("response builders", () => {
  it.each([
    ["notFound", notFound(), 404, { error: "Not found", code: "NOT_FOUND" }],
    [
      "serverError",
      serverError(),
      500,
      { error: "Internal server error", code: "INTERNAL_ERROR" },
    ],
  ])("%s has default body, CORS and Content-Type headers", (_n, res, status, body) => {
    expect(res.statusCode).toBe(status);
    expect(JSON.parse(res.body)).toEqual(body);
    expect(res.headers).toMatchObject({
      "Content-Type": "application/json",
      "Access-Control-Allow-Origin": TEST_ORIGIN,
      "Access-Control-Allow-Headers": expect.any(String),
      "Access-Control-Allow-Methods": expect.any(String),
    });
  });
});
