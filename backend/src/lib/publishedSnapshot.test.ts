import { describe, expect, it } from "vitest";
import { createFakeDisksRepository } from "../test/fakeDisksRepository";
import { createFakeFileStore } from "../test/fakeFileStore";
import { FakeObjectStore } from "../test/fakeObjectStore";
import type { FileRecord } from "./fileStore";
import { previewAccess, readPublishedSnapshot, recipientAccess } from "./publishedView";
import type { DiskRecord } from "./disksRepository";

const HASH = "hash-a";
const DISK = "11111111-1111-4111-8111-111111111111";
const KEY = "SHARE#key-1";
const OTHER_KEY = "SHARE#key-2";

const diskInput = {
  diskId: DISK,
  tokenHash: HASH,
  name: "Published name",
  creatorLabel: "Published label",
  colors: ["#fff"],
  labelStyle: "plain",
  createdAt: "2026-01-01T00:00:00.000Z",
};
const note = (n: number) => ({ fileId: `n-${n}`, type: "note" as const, text: `t${n}` });

async function setup(options: Parameters<typeof createFakeFileStore>[1] = {}) {
  const repo = createFakeDisksRepository();
  await repo.createDisk(diskInput);
  const files = createFakeFileStore(repo, options);
  const objects = new FakeObjectStore();
  return { repo, files, objects, deps: { disks: repo, files, objects } };
}

/** Saved disk with sharing on and key KEY. Two notes are published (generation 1). */
async function savedAndShared() {
  const ctx = await setup();
  await ctx.files.createNoteOrLink(DISK, HASH, note(1), 0);
  await ctx.files.createNoteOrLink(DISK, HASH, note(2), 0);
  await ctx.repo.saveDisk(DISK, HASH, 0);
  await ctx.repo.setSharingEnabled(DISK, HASH, true, KEY);
  return ctx;
}

describe("recipientAccess (order 4.2 a to e)", () => {
  const access = recipientAccess(KEY);
  const base = {
    GSI2PK: KEY,
    GSI1PK: `MGMT#${HASH}`,
    savedAt: "2026-01-02T00:00:00.000Z",
    sharingEnabled: true,
  } as unknown as DiskRecord;

  it("(a) denies a missing disk, a missing GSI2PK and a mismatched GSI2PK, even when sharing is off", () => {
    expect(access(null)).toBe("deny");
    expect(access({ ...base, GSI2PK: undefined })).toBe("deny");
    expect(access({ ...base, GSI2PK: OTHER_KEY, sharingEnabled: false })).toBe("deny");
  });
  it("(b) denies a deleting disk before checking saved or off", () => {
    expect(access({ ...base, deleting: true, sharingEnabled: false })).toBe("deny");
    expect(access({ ...base, deleting: true, savedAt: undefined })).toBe("deny");
  });
  it("(c) answers not-saved for a never-saved disk, on or off", () => {
    expect(access({ ...base, savedAt: undefined })).toBe("not-saved");
    expect(access({ ...base, savedAt: undefined, sharingEnabled: false })).toBe("not-saved");
  });
  it("(d) answers off only for the current key on a saved, live disk", () => {
    expect(access({ ...base, sharingEnabled: false })).toBe("off");
  });
  it("(e) grants access otherwise", () => {
    expect(access(base)).toBe("ok");
  });
});

describe("previewAccess", () => {
  const access = previewAccess(HASH);
  const base = { GSI1PK: `MGMT#${HASH}`, savedAt: "x", sharingEnabled: false } as unknown as DiskRecord;
  it("denies missing, foreign and deleting disks, and reports never-saved", () => {
    expect(access(null)).toBe("deny");
    expect(access({ ...base, GSI1PK: "MGMT#other" })).toBe("deny");
    expect(access({ ...base, deleting: true })).toBe("deny");
    expect(access({ ...base, savedAt: undefined })).toBe("not-saved");
  });
  it("grants a saved owned disk with sharing off and never answers off", () => {
    expect(access(base)).toBe("ok");
  });
});

describe("readPublishedSnapshot", () => {
  it("returns the published fields and files, never the draft", async () => {
    const { repo, deps } = await savedAndShared();
    await repo.updateDiskDraft(DISK, HASH, {
      name: "Draft name",
      creatorLabel: "Draft label",
      colors: ["#000"],
      labelStyle: "other",
    });
    const result = await readPublishedSnapshot(DISK, recipientAccess(KEY), deps);
    expect(result.outcome).toBe("ok");
    if (result.outcome !== "ok") return;
    expect(result.view.disk).toMatchObject({ name: "Published name", creatorLabel: "Published label", colors: ["#fff"] });
    expect(Object.keys(result.view.disk).sort()).toEqual(
      ["colors", "creatorLabel", "labelStyle", "name", "savedAt"].sort()
    );
    expect(result.view.files.map((f) => f.fileId)).toEqual(["n-1", "n-2"]);
    expect(Object.keys(result.view.files[0]).sort()).toEqual(["fileId", "text", "type"]);
  });

  it("makes no write", async () => {
    const { repo, deps } = await savedAndShared();
    const before = repo.writeCount();
    await readPublishedSnapshot(DISK, recipientAccess(KEY), deps);
    expect(repo.writeCount()).toBe(before);
  });

  it("returns the generation-N snapshot when a Save and edits land between pages", async () => {
    let saved = false;
    const holder: { run?: () => Promise<void> } = {};
    const ctx = await setup({
      pageSize: 1,
      onPage: async (page) => {
        if (page === 1 && !saved) {
          saved = true;
          await holder.run?.();
        }
      },
    });
    const { repo, files, deps } = ctx;
    await files.createNoteOrLink(DISK, HASH, note(1), 0);
    await repo.saveDisk(DISK, HASH, 0);
    await repo.setSharingEnabled(DISK, HASH, true, KEY);
    saved = false;
    holder.run = async () => {
      await files.createNoteOrLink(DISK, HASH, note(9), 1);
      await files.removeFile(DISK, HASH, "n-1", 1);
      await repo.saveDisk(DISK, HASH, 1);
    };
    const result = await readPublishedSnapshot(DISK, recipientAccess(KEY), deps);
    expect(result.outcome).toBe("ok");
    if (result.outcome !== "ok") return;
    expect(result.view.files.map((f) => f.fileId)).toEqual(["n-1"]);
    expect(repo.getStoredDisk(DISK)?.publishedGeneration).toBe(2);
  });

  it("denies when the stored key changes or a deleting marker appears before the final read", async () => {
    const regen = await setup();
    const swap: { run?: () => Promise<void> } = {};
    const store = createFakeFileStore(regen.repo, { onPage: async () => swap.run?.() });
    await store.createNoteOrLink(DISK, HASH, note(1), 0);
    await regen.repo.saveDisk(DISK, HASH, 0);
    await regen.repo.setSharingEnabled(DISK, HASH, true, KEY);
    const deps = { disks: regen.repo, files: store, objects: regen.objects };

    swap.run = async () => {
      await regen.repo.regenerateShareLink(DISK, HASH, 1, OTHER_KEY);
    };
    expect((await readPublishedSnapshot(DISK, recipientAccess(KEY), deps)).outcome).toBe("deny");

    swap.run = async () => regen.repo.setDeleting(DISK, true);
    expect((await readPublishedSnapshot(DISK, recipientAccess(OTHER_KEY), deps)).outcome).toBe("deny");
  });

  it("returns off when sharing is turned off before the final read", async () => {
    const ctx = await setup();
    const swap: { run?: () => Promise<void> } = {};
    const store = createFakeFileStore(ctx.repo, { onPage: async () => swap.run?.() });
    await store.createNoteOrLink(DISK, HASH, note(1), 0);
    await ctx.repo.saveDisk(DISK, HASH, 0);
    await ctx.repo.setSharingEnabled(DISK, HASH, true, KEY);
    swap.run = async () => {
      await ctx.repo.setSharingEnabled(DISK, HASH, false, KEY);
    };
    const result = await readPublishedSnapshot(DISK, recipientAccess(KEY), {
      disks: ctx.repo,
      files: store,
      objects: ctx.objects,
    });
    expect(result.outcome).toBe("off");
  });

  it("answers off for the current key with sharing off, and never-saved as not-saved", async () => {
    const { repo, deps } = await savedAndShared();
    await repo.setSharingEnabled(DISK, HASH, false, KEY);
    expect((await readPublishedSnapshot(DISK, recipientAccess(KEY), deps)).outcome).toBe("off");
    expect((await readPublishedSnapshot(DISK, recipientAccess(OTHER_KEY), deps)).outcome).toBe("deny");
    expect((await readPublishedSnapshot(DISK, previewAccess(HASH), deps)).outcome).toBe("ok");

    const fresh = await setup();
    expect((await readPublishedSnapshot(DISK, previewAccess(HASH), fresh.deps)).outcome).toBe("not-saved");
  });

  it("signs a 5-minute preview URL per photo without downloadName", async () => {
    const { repo, objects } = await savedAndShared();
    const photo: FileRecord = {
      PK: `DISK#${DISK}`,
      SK: "FILE#p-1",
      fileId: "p-1",
      diskId: DISK,
      type: "photo",
      fileName: "a.png",
      mimeType: "image/png",
      sizeBytes: 5,
      addedInGeneration: 1,
      uploadStatus: "committed",
      s3Key: "uploads/committed/secret-key",
    } as FileRecord;
    const stubFiles = { listPublishedFiles: async () => [photo] };
    const result = await readPublishedSnapshot(DISK, recipientAccess(KEY), {
      disks: repo,
      files: stubFiles,
      objects,
    });
    expect(result.outcome).toBe("ok");
    if (result.outcome !== "ok") return;
    const [published] = result.view.files;
    expect(Object.keys(published).sort()).toEqual(
      ["fileId", "fileName", "mimeType", "previewUrl", "previewUrlExpiresAt", "sizeBytes", "type"].sort()
    );
    expect(objects.downloadCalls).toHaveLength(1);
    expect(objects.downloadCalls[0].downloadName).toBeUndefined();
    expect(objects.downloadCalls[0].ttlSeconds).toBeUndefined();
  });
});
