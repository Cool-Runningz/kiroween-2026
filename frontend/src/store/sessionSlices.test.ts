// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { dirtyReducer } from "../lib/dirtyTracking";
import { useStore } from "./index";
import type { PublicFile } from "../api/files";

const fetchMock = vi.fn();

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

const photo = (fileId: string, gen = 0): PublicFile => ({ fileId, type: "photo", addedInGeneration: gen });
const note = (fileId: string, gen = 0): PublicFile => ({ fileId, type: "note", addedInGeneration: gen });

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  useStore.getState().forget();
  useStore.getState().clearFiles("d1");
  useStore.setState({ dirtyByDisk: {}, staleDisk: {}, uploads: {} });
});

describe("dirtyReducer", () => {
  it("write sets, save clears, per disk", () => {
    let s = dirtyReducer({}, { type: "write", diskId: "a" });
    s = dirtyReducer(s, { type: "write", diskId: "b" });
    s = dirtyReducer(s, { type: "save", diskId: "a" });
    expect(s).toEqual({ a: false, b: true });
    s = dirtyReducer(s, { type: "write", diskId: "a" });
    expect(s.a).toBe(true);
  });

  it("returns the same state when nothing changes", () => {
    const s = { a: true };
    expect(dirtyReducer(s, { type: "write", diskId: "a" })).toBe(s);
  });
});

describe("filesSlice", () => {
  it("setFiles stores files in desk order", () => {
    useStore.getState().setFiles("d1", [note("n1"), photo("p2", 1), photo("p1", 0)], []);
    expect(useStore.getState().filesByDisk.d1.map((f) => f.fileId)).toEqual(["p1", "p2", "n1"]);
  });

  it("loadFiles fetches with the token and stores files and pending uploads", async () => {
    useStore.getState().setToken("tok");
    const pending = { fileId: "q1", fileName: "a.png", sizeBytes: 5, mimeType: "image/png", addedInGeneration: 0 };
    fetchMock.mockResolvedValue(json(200, { files: [photo("p1")], pendingUploads: [pending] }));
    await useStore.getState().loadFiles("d1");
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toContain("/disks/d1/files");
    expect(String(url)).not.toContain("tok");
    expect((init as RequestInit).headers).toMatchObject({ Authorization: "Bearer tok" });
    expect(useStore.getState().filesByDisk.d1).toHaveLength(1);
    expect(useStore.getState().pendingUploadsByDisk.d1).toEqual([pending]);
    expect(useStore.getState().filesStatusByDisk.d1).toBe("ready");
  });

  it("loadFiles records the error code on failure", async () => {
    useStore.getState().setToken("tok");
    fetchMock.mockResolvedValue(json(404, { code: "DISK_NOT_FOUND", error: "no" }));
    await useStore.getState().loadFiles("d1");
    expect(useStore.getState().filesStatusByDisk.d1).toBe("error");
    expect(useStore.getState().filesErrorByDisk.d1).toBe("DISK_NOT_FOUND");
  });

  it("loadFiles without a token does not call the network", async () => {
    await useStore.getState().loadFiles("d1");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("removeLocalFile drops one file", () => {
    useStore.getState().setFiles("d1", [photo("p1"), photo("p2")], []);
    useStore.getState().removeLocalFile("d1", "p1");
    expect(useStore.getState().filesByDisk.d1.map((f) => f.fileId)).toEqual(["p2"]);
  });

  it("patchUpload creates, merges and clears rows", () => {
    const { patchUpload, clearUpload } = useStore.getState();
    patchUpload("f1", { progress: 0.5 }); // no row and no diskId: ignored
    expect(useStore.getState().uploads.f1).toBeUndefined();
    patchUpload("f1", { diskId: "d1", fileName: "a.png", sizeBytes: 3 });
    patchUpload("f1", { progress: 0.5, status: "confirming" });
    expect(useStore.getState().uploads.f1).toMatchObject({ diskId: "d1", progress: 0.5, status: "confirming" });
    clearUpload("f1");
    expect(useStore.getState().uploads.f1).toBeUndefined();
  });

  it("clearFiles removes a disk's files and uploads only", () => {
    useStore.getState().setFiles("d1", [photo("p1")], []);
    useStore.getState().patchUpload("f1", { diskId: "d1" });
    useStore.getState().patchUpload("f2", { diskId: "d2" });
    useStore.getState().clearFiles("d1");
    expect(useStore.getState().filesByDisk.d1).toBeUndefined();
    expect(Object.keys(useStore.getState().uploads)).toEqual(["f2"]);
  });
});

describe("uiSlice", () => {
  it("has the expected defaults", () => {
    expect(useStore.getState()).toMatchObject({
      openItemFileId: null,
      activeDialog: null,
      editorStep: "look",
      muted: false,
      playSounds: false,
    });
  });

  it("markDirty and markSaved track per disk", () => {
    const s = useStore.getState();
    s.markDirty("d1");
    s.markDirty("d2");
    s.markSaved("d1");
    expect(useStore.getState().dirtyByDisk).toEqual({ d1: false, d2: true });
  });

  it("stale flag is set and cleared per disk", () => {
    useStore.getState().markStale("d1");
    expect(useStore.getState().staleDisk.d1).toBe(true);
    useStore.getState().clearStale("d1");
    expect(useStore.getState().staleDisk.d1).toBe(false);
  });

  it("setters update dialog, item, step, mute and sounds", () => {
    const s = useStore.getState();
    s.setOpenItem("f1");
    s.setActiveDialog("leave");
    s.setEditorStep("fill");
    s.setMuted(true);
    s.setPlaySounds(true);
    expect(useStore.getState()).toMatchObject({
      openItemFileId: "f1",
      activeDialog: "leave",
      editorStep: "fill",
      muted: true,
      playSounds: true,
    });
  });
});
