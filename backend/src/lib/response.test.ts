import { describe, expect, it } from "vitest";
import { badRequest, conflict, conflictWithRetry, created, unauthorized } from "./response";

describe("unauthorized", () => {
  it("returns 401 with UNAUTHORIZED code and default message", () => {
    const res = unauthorized();
    expect(res.statusCode).toBe(401);
    expect(JSON.parse(res.body)).toEqual({ error: "Unauthorized", code: "UNAUTHORIZED" });
  });

  it("uses a custom message when given", () => {
    const res = unauthorized("Nope");
    expect(JSON.parse(res.body)).toEqual({ error: "Nope", code: "UNAUTHORIZED" });
  });

  it("includes CORS and Content-Type headers", () => {
    const res = unauthorized();
    expect(res.headers?.["Content-Type"]).toBe("application/json");
    expect(res.headers?.["Access-Control-Allow-Origin"]).toBeDefined();
    expect(res.headers?.["Access-Control-Allow-Headers"]).toBeDefined();
    expect(res.headers?.["Access-Control-Allow-Methods"]).toBeDefined();
  });
});

describe("created", () => {
  it("returns 201 with the JSON body and CORS headers", () => {
    const res = created({ a: 1 });
    expect(res.statusCode).toBe(201);
    expect(JSON.parse(res.body)).toEqual({ a: 1 });
    expect(res.headers?.["Content-Type"]).toBe("application/json");
    expect(res.headers?.["Access-Control-Allow-Origin"]).toBeDefined();
  });

  it("omits Cache-Control by default and when noStore is false", () => {
    expect(created({}).headers?.["Cache-Control"]).toBeUndefined();
    expect(created({}, { noStore: false }).headers?.["Cache-Control"]).toBeUndefined();
  });

  it("sets Cache-Control: no-store only when requested, keeping other headers", () => {
    const res = created({}, { noStore: true });
    expect(res.headers?.["Cache-Control"]).toBe("no-store");
    expect(res.headers?.["Content-Type"]).toBe("application/json");
    expect(res.headers?.["Access-Control-Allow-Origin"]).toBeDefined();
  });
});

describe("badRequest / conflict with Phase 3 codes", () => {
  it.each(["UNSUPPORTED_FILE_TYPE", "FILE_TOO_LARGE", "UPLOAD_INVALID", "DISK_FULL", "ITEM_LIMIT_REACHED"])(
    "badRequest returns 400 with %s",
    (code) => {
      const res = badRequest("msg", code);
      expect(res.statusCode).toBe(400);
      expect(JSON.parse(res.body)).toEqual({ error: "msg", code });
    },
  );

  it.each(["UPLOAD_NOT_FOUND", "ALREADY_COMMITTED"])("conflict returns 409 with %s", (code) => {
    const res = conflict("msg", code);
    expect(res.statusCode).toBe(409);
    expect(JSON.parse(res.body)).toEqual({ error: "msg", code });
    expect(res.headers?.["Retry-After"]).toBeUndefined();
  });
});

describe("conflictWithRetry", () => {
  it.each(["CONFIRMATION_IN_PROGRESS", "OPERATION_IN_PROGRESS"])(
    "returns 409 with %s and a Retry-After header",
    (code) => {
      const res = conflictWithRetry("busy", code, 7);
      expect(res.statusCode).toBe(409);
      expect(JSON.parse(res.body)).toEqual({ error: "busy", code });
      expect(res.headers?.["Retry-After"]).toBe("7");
      expect(res.headers?.["Access-Control-Allow-Origin"]).toBeDefined();
      expect(res.headers?.["Content-Type"]).toBe("application/json");
    },
  );

  it("exposes Retry-After to the browser", () => {
    expect(conflictWithRetry("busy", "OPERATION_IN_PROGRESS", 2).headers?.["Access-Control-Expose-Headers"]).toContain(
      "Retry-After",
    );
  });
});
