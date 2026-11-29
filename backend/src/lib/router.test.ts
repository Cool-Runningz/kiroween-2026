import { describe, it, expect } from "vitest";
import fc from "fast-check";
import { matchRoute, findRoute, Route } from "./router";

describe("matchRoute examples", () => {
  it("does not match an internal empty segment", () => {
    expect(matchRoute("/disks/{diskId}", "/disks//123")).toBeNull();
    expect(matchRoute("/disks/{diskId}/save", "/disks/123//save")).toBeNull();
  });

  it("tolerates a single trailing slash", () => {
    expect(matchRoute("/disks/{diskId}", "/disks/123/")).toEqual({
      diskId: "123",
    });
  });

  it("does not tolerate a doubled trailing slash", () => {
    expect(matchRoute("/disks/{diskId}", "/disks/123//")).toBeNull();
  });

  it("still matches the root path", () => {
    expect(matchRoute("/", "/")).toEqual({});
  });

  it("does not match extra or missing segments", () => {
    expect(matchRoute("/disks/{diskId}", "/disks/123/save")).toBeNull();
    expect(matchRoute("/disks/{diskId}/save", "/disks/123")).toBeNull();
    expect(matchRoute("/health", "/")).toBeNull();
  });

  it("does not match a different literal segment", () => {
    expect(matchRoute("/disks/{diskId}/save", "/disks/123/publish")).toBeNull();
  });

  it("captures multiple params", () => {
    expect(matchRoute("/disks/{diskId}/files/{fileId}", "/disks/a/files/b")).toEqual(
      { diskId: "a", fileId: "b" }
    );
  });
});

describe("findRoute", () => {
  const handler: Route["handler"] = async () => ({ statusCode: 200, body: "" });
  const routes: Route[] = [
    { method: "GET", template: "/disks/{diskId}", handler },
    { method: "POST", template: "/disks/{diskId}/save", handler },
  ];

  it("returns the route and params for a matching method and path", () => {
    const m = findRoute(routes, "POST", "/disks/x/save");
    expect(m?.route).toBe(routes[1]);
    expect(m?.params).toEqual({ diskId: "x" });
  });

  it("returns null on method mismatch or no path match", () => {
    expect(findRoute(routes, "DELETE", "/disks/x")).toBeNull();
    expect(findRoute(routes, "GET", "/disks//x")).toBeNull();
  });
});

// Feature: phase-2-disk-persistence, Property 1: Route matcher agrees with segment-by-segment comparison
describe("Property 1: Route matcher agrees with segment-by-segment comparison", () => {
  // Segments from a tiny alphabet so literals collide with path segments often; "" yields empty segments.
  const seg = fc.constantFrom("", "a", "b", "disks", "123");
  // "{}" is a placeholder replaced below with a unique name per position.
  const tmplSeg = fc.constantFrom("a", "b", "disks", "{}");
  const strip = (p: string) => {
    let s = p;
    if (s.startsWith("/")) s = s.slice(1);
    if (s.endsWith("/")) s = s.slice(0, -1);
    return s === "" ? [] : s.split("/");
  };

  /**
   * **Validates: Requirements 1.1, 1.2, 1.4, 1.8, 1.9**
   */
  it("matches iff no empty segment, equal counts, and literals identical; captures params", () => {
    fc.assert(
      fc.property(
        fc.array(tmplSeg, { maxLength: 4 }),
        fc.array(seg, { maxLength: 5 }),
        fc.boolean(),
        fc.boolean(),
        (rawSegs, pSegs, lead, trail) => {
          const tSegs = rawSegs.map((t, i) => (t === "{}" ? `{p${i}}` : t));
          const template = "/" + tSegs.join("/");
          const path = (lead ? "/" : "") + pSegs.join("/") + (trail ? "/" : "");
          const segs = strip(path);

          const expected =
            segs.every((s) => s !== "") &&
            segs.length === tSegs.length &&
            tSegs.every((t, i) => (t.startsWith("{") ? true : t === segs[i]));

          const result = matchRoute(template, path);
          expect(result !== null).toBe(expected);

          if (result) {
            tSegs.forEach((t, i) => {
              if (t.startsWith("{")) {
                expect(result[t.slice(1, -1)]).toBe(segs[i]);
                expect(segs[i]).not.toBe("");
              }
            });
          }
        }
      ),
      { numRuns: 500 }
    );
  });

  it("never matches a path with an internal empty segment", () => {
    fc.assert(
      fc.property(
        fc.array(fc.constantFrom("a", "b", "123"), { minLength: 1, maxLength: 3 }),
        fc.array(fc.constantFrom("a", "b", "123"), { minLength: 1, maxLength: 3 }),
        (before, after) => {
          const path = "/" + before.join("/") + "//" + after.join("/");
          const template = "/" + [...before, "{x}", ...after].join("/");
          expect(matchRoute(template, path)).toBeNull();
          const short = "/" + [...before, ...after].join("/");
          expect(matchRoute(short, path)).toBeNull();
        }
      ),
      { numRuns: 200 }
    );
  });
});
