import { beforeEach, describe, expect, it } from "vitest";
import { createFakeDisksRepository } from "./fakeDisksRepository";
import { createFakeFileStore } from "./fakeFileStore";
import { FakeObjectStore } from "./fakeObjectStore";

const HASH = "hash-a";
const OTHER = "hash-b";
const DISK = "11111111-1111-4111-8111-111111111111";
const KEY1 = "SHARE#key-1";
const KEY2 = "SHARE#key-2";

const diskInput = {
  diskId: DISK,
  tokenHash: HASH,
  name: "n",
  creatorLabel: "c",
  colors: ["#fff"],
  labelStyle: "plain",
  createdAt: "2026-01-01T00:00:00.000Z",
} as never;

describe("fake disks repository sharing", () => {
  const repo = createFakeDisksRepository();

  beforeEach(async () => {
    repo.reset();
    await repo.createDisk(diskInput);
  });

  it("refuses to enable a never-saved disk, and still allows turning off", async () => {
    expect((await repo.setSharingEnabled(DISK, HASH, true, KEY1)).outcome).toBe("not-saved");
    expect((await repo.setSharingEnabled(DISK, HASH, false, KEY1)).outcome).toBe("ok");
  });

  it("answers not-found for a missing, foreign or deleting disk", async () => {
    await repo.saveDisk(DISK, HASH, 0);
    expect((await repo.setSharingEnabled("nope", HASH, true, KEY1)).outcome).toBe("not-found");
    expect((await repo.setSharingEnabled(DISK, OTHER, true, KEY1)).outcome).toBe("not-found");
    repo.setDeleting(DISK, true);
    expect((await repo.setSharingEnabled(DISK, HASH, true, KEY1)).outcome).toBe("not-found");
    expect((await repo.regenerateShareLink(DISK, HASH, 1, KEY2)).outcome).toBe("not-found");
  });

  it("creates counter 1 and the key on first enable, and keeps both afterwards", async () => {
    await repo.saveDisk(DISK, HASH, 0);
    await repo.setSharingEnabled(DISK, HASH, true, KEY1);
    await repo.setSharingEnabled(DISK, HASH, false, "SHARE#ignored");
    const off = repo.getStoredDisk(DISK)!;
    expect(off).toMatchObject({ sharingEnabled: false, shareCounter: 1, GSI2PK: KEY1 });
    await repo.setSharingEnabled(DISK, HASH, true, "SHARE#ignored-too");
    expect(repo.getStoredDisk(DISK)).toMatchObject({ sharingEnabled: true, shareCounter: 1, GSI2PK: KEY1 });
  });

  it("regenerates only against the expected counter and leaves sharingEnabled alone", async () => {
    await repo.saveDisk(DISK, HASH, 0);
    expect((await repo.regenerateShareLink(DISK, HASH, 1, KEY2)).outcome).toBe("no-link");
    await repo.setSharingEnabled(DISK, HASH, true, KEY1);
    await repo.setSharingEnabled(DISK, HASH, false, KEY1);
    expect((await repo.regenerateShareLink(DISK, HASH, 5, KEY2)).outcome).toBe("stale");
    const ok = await repo.regenerateShareLink(DISK, HASH, 1, KEY2);
    expect(ok.outcome).toBe("ok");
    expect(repo.getStoredDisk(DISK)).toMatchObject({ sharingEnabled: false, shareCounter: 2, GSI2PK: KEY2 });
    expect((await repo.regenerateShareLink(DISK, HASH, 1, "SHARE#x")).outcome).toBe("stale");
  });

  it("finds a disk by its key through GSI2 when the index is current", async () => {
    await repo.saveDisk(DISK, HASH, 0);
    expect(await repo.findDiskIdsByShareKey(KEY1)).toEqual([]);
    await repo.setSharingEnabled(DISK, HASH, true, KEY1);
    expect(await repo.findDiskIdsByShareKey(KEY1)).toEqual([DISK]);
    await repo.regenerateShareLink(DISK, HASH, 1, KEY2);
    expect(await repo.findDiskIdsByShareKey(KEY1)).toEqual([]);
    expect(await repo.findDiskIdsByShareKey(KEY2)).toEqual([DISK]);
  });

  it("lagging index: a new key is not found yet and an old key is still found, until thawed", async () => {
    await repo.saveDisk(DISK, HASH, 0);
    repo.freezeIndex();
    await repo.setSharingEnabled(DISK, HASH, true, KEY1);
    expect(await repo.findDiskIdsByShareKey(KEY1)).toEqual([]); // new key, not found yet
    repo.thawIndex();
    expect(await repo.findDiskIdsByShareKey(KEY1)).toEqual([DISK]);

    repo.freezeIndex();
    await repo.regenerateShareLink(DISK, HASH, 1, KEY2);
    expect(await repo.findDiskIdsByShareKey(KEY1)).toEqual([DISK]); // old key, still found
    expect(await repo.findDiskIdsByShareKey(KEY2)).toEqual([]);
    repo.thawIndex();
    expect(await repo.findDiskIdsByShareKey(KEY1)).toEqual([]);
    expect(await repo.findDiskIdsByShareKey(KEY2)).toEqual([DISK]);
  });

  it("counts write calls but not reads or test helpers, and reset clears the count", async () => {
    repo.reset();
    expect(repo.writeCount()).toBe(0);
    await repo.createDisk(diskInput);
    expect(repo.writeCount()).toBe(1);
    await repo.getDiskById(DISK);
    await repo.listDisksByTokenHash(HASH);
    await repo.findDiskIdsByShareKey(KEY1);
    repo.setPendingUploadCount(DISK, 0);
    expect(repo.writeCount()).toBe(1);
    await repo.saveDisk(DISK, HASH, 0);
    await repo.setSharingEnabled(DISK, HASH, true, KEY1);
    await repo.regenerateShareLink(DISK, HASH, 9, KEY2); // failed condition still counts as an attempt
    expect(repo.writeCount()).toBe(4);
    repo.reset();
    expect(repo.writeCount()).toBe(0);
  });
});

describe("fake file store published reads", () => {
  const note = (n: number) => ({ fileId: `n-${n}`, type: "note" as const, text: `t${n}` });

  async function setup(options: Parameters<typeof createFakeFileStore>[1] = {}) {
    const repo = createFakeDisksRepository();
    await repo.createDisk(diskInput);
    const store = createFakeFileStore(repo, options);
    return { repo, store };
  }

  it("filters by the generation filter and drops pending photos", async () => {
    const { store } = await setup();
    await store.createNoteOrLink(DISK, HASH, note(1), 0); // added in 1
    await store.reservePhotoUpload(
      DISK,
      HASH,
      { fileId: "p-1", fileName: "a.png", mimeType: "image/png", sizeBytes: 10 },
      0
    ); // pending, added in 1
    const ids = async (n: number) => (await store.listPublishedFiles(DISK, n)).map((f) => f.fileId);
    expect(await ids(0)).toEqual([]);
    expect(await ids(1)).toEqual(["n-1"]);
    expect(await store.getPublishedFile(DISK, "n-1", 0)).toBeNull();
    expect((await store.getPublishedFile(DISK, "n-1", 1))?.fileId).toBe("n-1");
    expect(await store.getPublishedFile(DISK, "p-1", 1)).toBeNull();
    expect(await store.getPublishedFile(DISK, "missing", 1)).toBeNull();
  });

  it("calls onPage after each page, in order, with pageSize items per page", async () => {
    const calls: number[] = [];
    const { store } = await setup({
      pageSize: 2,
      onPage: async (page) => {
        calls.push(page);
      },
    });
    for (let i = 1; i <= 5; i += 1) await store.createNoteOrLink(DISK, HASH, note(i), 0);
    const files = await store.listPublishedFiles(DISK, 1);
    expect(files.map((f) => f.fileId)).toEqual(["n-1", "n-2", "n-3", "n-4", "n-5"]);
    expect(calls).toEqual([1, 2, 3]);
  });

  it("each page reads current state, so edits between pages show up but the generation stays fixed", async () => {
    const { store } = await setup({
      pageSize: 1,
      onPage: async (page) => {
        if (page === 1) {
          // Between page 1 and page 2: remove n-2 in a later generation, add a new note.
          await store.removeFile(DISK, HASH, "n-2", 0);
          await store.createNoteOrLink(DISK, HASH, note(3), 0);
        }
      },
    });
    await store.createNoteOrLink(DISK, HASH, note(1), 0);
    await store.createNoteOrLink(DISK, HASH, note(2), 0);
    // Generation 0 is still unpublished: nothing visible regardless of the edits.
    expect(await store.listPublishedFiles(DISK, 0)).toEqual([]);
    // Generation 1 sees n-2 removed (removedInGeneration 1 <= 1) and n-3 added in 1.
    const ids = (await store.listPublishedFiles(DISK, 1)).map((f) => f.fileId);
    expect(ids).toEqual(["n-1", "n-3"]);
  });

  it("makes no write on the disk repository and returns clones", async () => {
    const { repo, store } = await setup();
    await store.createNoteOrLink(DISK, HASH, note(1), 0);
    const before = repo.writeCount();
    const [first] = await store.listPublishedFiles(DISK, 1);
    first.text = "changed";
    expect((await store.getPublishedFile(DISK, "n-1", 1))?.text).toBe("t1");
    expect(repo.writeCount()).toBe(before);
  });
});

describe("fake object store download calls", () => {
  it("records inputs and honors ttlSeconds", async () => {
    const store = new FakeObjectStore();
    const input = { diskId: DISK, fileId: "f", mimeType: "image/png", fileName: "a.png" };
    const before = Date.now();
    const short = await store.createDownloadUrl({ ...input, downloadName: "x.png", ttlSeconds: 60 });
    const dflt = await store.createDownloadUrl(input);
    expect(store.downloadCalls).toHaveLength(2);
    expect(store.downloadCalls[0].ttlSeconds).toBe(60);
    expect(Date.parse(short.expiresAt) - before).toBeLessThan(61_000);
    expect(Date.parse(dflt.expiresAt)).toBeGreaterThan(Date.parse(short.expiresAt));
    store.reset();
    expect(store.downloadCalls).toHaveLength(0);
  });
});
