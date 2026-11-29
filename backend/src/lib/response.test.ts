import { describe, expect, it } from "vitest";
import { created, unauthorized } from "./response";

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
