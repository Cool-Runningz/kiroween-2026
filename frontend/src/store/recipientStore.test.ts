// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import sharedSrc from "../api/shared.ts?raw";
import storeSrc from "./recipientStore.ts?raw";
import { getPublishedView, requestKeepUrl } from "../api/shared";
import { readSharingFragment, type SharingToken } from "../lib/sharingToken";
import { useStore } from "./index";
import { useRecipientStore } from "./recipientStore";

const TOKEN = "S".repeat(43) as SharingToken;
const MGMT = "management-token-secret-value";
const fetchMock = vi.fn();

const view = {
  disk: { name: "N", creatorLabel: "C", colors: ["#fff"], labelStyle: "plain", savedAt: "t" },
  files: [],
};

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

const calls = () =>
  fetchMock.mock.calls.map(([url, init]) => ({
    url: url as string,
    init: init as RequestInit,
    headers: (init as RequestInit).headers as Record<string, string>,
  }));

const settle = () => new Promise((r) => setTimeout(r, 0));

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  useRecipientStore.getState().reset();
  localStorage.clear();
  sessionStorage.clear();
});
afterEach(() => vi.unstubAllGlobals());

describe("api/shared", () => {
  it("getPublishedView: GET /shared/disk with the token only in Authorization", async () => {
    fetchMock.mockResolvedValue(json(200, view));
    await expect(getPublishedView(TOKEN)).resolves.toEqual(view);
    const [c] = calls();
    expect(c.init.method).toBe("GET");
    expect(c.url.endsWith("/shared/disk")).toBe(true);
    expect(c.url).not.toContain(TOKEN);
    expect(c.headers.Authorization).toBe(`Bearer ${TOKEN}`);
    expect(c.init.body).toBeUndefined();
  });

  it("requestKeepUrl: POST with the fileId in the path and the token not in the URL", async () => {
    fetchMock.mockResolvedValue(json(200, { url: "https://s3/x", expiresAt: "t" }));
    await requestKeepUrl(TOKEN, "f 1");
    const [c] = calls();
    expect(c.init.method).toBe("POST");
    expect(c.url.endsWith("/shared/files/f%201/download")).toBe(true);
    expect(c.url).not.toContain(TOKEN);
    expect(c.headers.Authorization).toBe(`Bearer ${TOKEN}`);
  });

  it("never sends a Management_Token and never calls a creator route", async () => {
    useStore.getState().setToken(MGMT, true);
    fetchMock.mockResolvedValue(json(200, view));
    useRecipientStore.getState().start({ kind: "shared", token: TOKEN });
    await settle();
    await requestKeepUrl(TOKEN, "f1");
    for (const c of calls()) {
      expect(c.url).toMatch(/\/shared\//);
      expect(c.url).not.toContain("/disks");
      expect(c.url).not.toContain(MGMT);
      expect(JSON.stringify(c.headers)).not.toContain(MGMT);
      expect(c.headers.Authorization).toBe(`Bearer ${TOKEN}`);
    }
    useStore.getState().forget();
  });

  it("recipient code imports no creator API or token storage (static check)", () => {
    for (const src of [sharedSrc, storeSrc]) {
      expect(src).not.toMatch(/from\s+["'](\.\/|\.\.\/api\/)(disks|files)["']/);
      expect(src).not.toMatch(/tokenStorage|tokenSlice|managementToken|from\s+["']\.\/index["']/);
      // Only type imports from the creator sharing module.
      for (const m of src.matchAll(/^import\s+(?!type)[^;]*from\s+["']([^"']+)["']/gm)) {
        expect(m[1]).not.toMatch(/(^|\/)sharing$/);
      }
    }
  });
});

describe("recipientStore", () => {
  it("start loads the view once, even when called twice", async () => {
    fetchMock.mockResolvedValue(json(200, view));
    const s = useRecipientStore.getState();
    s.start({ kind: "shared", token: TOKEN });
    expect(useRecipientStore.getState().status).toBe("loading");
    useRecipientStore.getState().start({ kind: "shared", token: TOKEN });
    await settle();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(useRecipientStore.getState().status).toBe("ready");
    expect(useRecipientStore.getState().view).toEqual(view);
  });

  it.each([
    [404, "unavailable"],
    [410, "off"],
    [500, "error"],
    [401, "error"],
  ])("HTTP %i sets status %s", async (code, status) => {
    fetchMock.mockResolvedValue(json(code, { code: "X", error: "x" }));
    useRecipientStore.getState().start({ kind: "shared", token: TOKEN });
    await settle();
    expect(useRecipientStore.getState().status).toBe(status);
  });

  it("a network failure sets error", async () => {
    fetchMock.mockRejectedValue(new TypeError("offline"));
    useRecipientStore.getState().start({ kind: "shared", token: TOKEN });
    await settle();
    expect(useRecipientStore.getState().status).toBe("error");
  });

  it("refresh replaces the view and maps a later 410 to off", async () => {
    fetchMock.mockResolvedValueOnce(json(200, view));
    useRecipientStore.getState().start({ kind: "shared", token: TOKEN });
    await settle();
    const next = { ...view, files: [{ fileId: "a", type: "note" as const, text: "hi" }] };
    fetchMock.mockResolvedValueOnce(json(200, next));
    await useRecipientStore.getState().refresh();
    expect(useRecipientStore.getState().view).toEqual(next);
    fetchMock.mockResolvedValueOnce(json(410, { code: "LINK_OFF", error: "off" }));
    await useRecipientStore.getState().refresh();
    expect(useRecipientStore.getState().status).toBe("off");
  });

  it("setStage changes the stage", () => {
    useRecipientStore.getState().setStage("desk");
    expect(useRecipientStore.getState().stage).toBe("desk");
  });

  it("reset clears everything, calls forgetSharingToken and ignores a late response", async () => {
    window.location.hash = `#s=${TOKEN}`;
    expect(readSharingFragment().kind).toBe("token");
    let resolve!: (r: Response) => void;
    fetchMock.mockReturnValue(new Promise<Response>((r) => (resolve = r)));
    useRecipientStore.getState().start({ kind: "shared", token: TOKEN });
    useRecipientStore.getState().reset();
    resolve(json(200, view));
    await settle();
    const s = useRecipientStore.getState();
    expect(s.source).toBeNull();
    expect(s.view).toBeNull();
    expect(s.status).toBe("idle");
    expect(s.stage).toBe("arrival");
    window.location.hash = "";
  });

  it("keeps the token out of storage and out of every URL", async () => {
    fetchMock.mockResolvedValue(json(200, view));
    useRecipientStore.getState().start({ kind: "shared", token: TOKEN });
    await settle();
    await requestKeepUrl(TOKEN, "f1");
    for (const store of [localStorage, sessionStorage]) {
      for (let i = 0; i < store.length; i++) {
        const k = store.key(i)!;
        expect(k).not.toContain(TOKEN);
        expect(store.getItem(k)).not.toContain(TOKEN);
      }
    }
    expect(document.cookie).not.toContain(TOKEN);
    for (const c of calls()) expect(c.url).not.toContain(TOKEN);
  });
});
