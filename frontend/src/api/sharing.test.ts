// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "./client";
import { getPreview, getSharing, regenerateLink, setSharing } from "./sharing";
import { useStore } from "../store";
import type { PublicDisk } from "./disks";

const fetchMock = vi.fn();

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

const call = (i = 0) => {
  const [url, init] = fetchMock.mock.calls[i] as [string, RequestInit];
  return { url, init, headers: init.headers as Record<string, string> };
};

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

describe("sharing api", () => {
  it("getSharing: GET with Bearer token and the token not in the URL", async () => {
    fetchMock.mockResolvedValue(json(200, { sharingEnabled: false, hasLink: false }));
    await getSharing("d 1", "mgmt-secret");
    const { url, init, headers } = call();
    expect(init.method).toBe("GET");
    expect(url.endsWith("/disks/d%201/sharing")).toBe(true);
    expect(url).not.toContain("mgmt-secret");
    expect(headers.Authorization).toBe("Bearer mgmt-secret");
  });

  it("setSharing: PUT with { enabled }", async () => {
    fetchMock.mockResolvedValue(json(200, { sharingEnabled: true }));
    await setSharing("d1", true, "t");
    const { url, init } = call();
    expect(init.method).toBe("PUT");
    expect(url.endsWith("/disks/d1/sharing")).toBe(true);
    expect(JSON.parse(init.body as string)).toEqual({ enabled: true });
  });

  it("regenerateLink: POST with no body", async () => {
    fetchMock.mockResolvedValue(json(200, { sharingEnabled: true }));
    await regenerateLink("d1", "t");
    const { url, init } = call();
    expect(init.method).toBe("POST");
    expect(url.endsWith("/disks/d1/sharing/regenerate")).toBe(true);
    expect(init.body).toBeUndefined();
  });

  it("getPreview: GET /preview and returns the view", async () => {
    const view = { disk: { name: "n" }, files: [] };
    fetchMock.mockResolvedValue(json(200, view));
    await expect(getPreview("d1", "t")).resolves.toEqual(view);
    expect(call().url.endsWith("/disks/d1/preview")).toBe(true);
    expect(call().init.method).toBe("GET");
  });

  it("surfaces the backend error code", async () => {
    fetchMock.mockResolvedValue(json(409, { code: "NOT_SAVED_YET", error: "x" }));
    const err = await setSharing("d1", true, "t").catch((e) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err.code).toBe("NOT_SAVED_YET");
  });
});

describe("disksSlice.patchDisk", () => {
  const disk = (diskId: string, sharingEnabled: boolean) =>
    ({ diskId, name: diskId, sharingEnabled }) as PublicDisk;

  it("updates sharingEnabled on one disk only", () => {
    useStore.setState({ disks: [disk("a", false), disk("b", false)] });
    useStore.getState().patchDisk("a", { sharingEnabled: true });
    const { disks } = useStore.getState();
    expect(disks.map((d) => d.sharingEnabled)).toEqual([true, false]);
    expect(disks[0].name).toBe("a");
    useStore.getState().patchDisk("zzz", { sharingEnabled: true });
    expect(useStore.getState().disks.map((d) => d.sharingEnabled)).toEqual([true, false]);
  });
});
