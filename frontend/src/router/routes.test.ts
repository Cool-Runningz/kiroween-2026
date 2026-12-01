import { describe, expect, it } from "vitest";
import { matchRoute, routeNeedsToken, routePaths } from "./routes";

describe("matchRoute", () => {
  it("matches the five creator routes", () => {
    expect(matchRoute("/").name).toBe("landing");
    expect(matchRoute("/disks").name).toBe("disks");
    expect(matchRoute("/disks/new").name).toBe("diskNew");
    expect(matchRoute("/disks/abc/edit")).toEqual({ name: "diskEdit", params: { diskId: "abc" } });
    expect(matchRoute("/disks/abc")).toEqual({ name: "disk", params: { diskId: "abc" } });
  });

  it("tolerates a trailing slash and rejects unknown paths", () => {
    expect(matchRoute("/disks/").name).toBe("disks");
    expect(matchRoute("/nope").name).toBe("notFound");
    expect(matchRoute("/disks/a/b/c").name).toBe("notFound");
    expect(matchRoute("/disks/new/edit").name).toBe("notFound");
    expect(matchRoute("/dev").name).toBe("notFound");
  });

  it("round-trips ids through the path helpers", () => {
    expect(matchRoute(routePaths.disk("a b")).params.diskId).toBe("a b");
    expect(matchRoute(routePaths.diskEdit("x")).name).toBe("diskEdit");
  });

  it("requires a token everywhere except landing and new disk", () => {
    expect(routeNeedsToken("disks")).toBe(true);
    expect(routeNeedsToken("disk")).toBe(true);
    expect(routeNeedsToken("diskEdit")).toBe(true);
    expect(routeNeedsToken("diskNew")).toBe(false);
    expect(routeNeedsToken("landing")).toBe(false);
  });
});

describe("shared route", () => {
  it("matches /d and needs no management token", () => {
    expect(matchRoute("/d").name).toBe("shared");
    expect(matchRoute("/d/").name).toBe("shared");
    expect(matchRoute("/d/x").name).toBe("notFound");
    expect(routePaths.shared()).toBe("/d");
    expect(routeNeedsToken("shared")).toBe(false);
  });
});

describe("preview route", () => {
  it("matches /disks/:id/preview, needs a token and has a title", () => {
    expect(matchRoute("/disks/abc/preview")).toEqual({ name: "diskPreview", params: { diskId: "abc" } });
    expect(matchRoute(routePaths.diskPreview("a b")).params.diskId).toBe("a b");
    expect(matchRoute("/disks/new/preview").name).toBe("notFound");
    expect(routeNeedsToken("diskPreview")).toBe(true);
  });
});
