// @vitest-environment jsdom
// Task 11.5 gaps: parity with the real recipient flow (12.11), the whole creator round trip by
// keyboard (12.10), and no Management_Token / Sharing_Token / Share_Link on preview screens
// (12.8, 12.9). Uses sharing off (12.7).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { PublicDisk } from "../api/disks";
import type { PublishedView } from "../api/shared";
import Router from "../router/Router";
import { openToDesk } from "./openToDesk";
import { resetNavigationState } from "../router/navigation";
import { clearUnauthorized } from "../router/unauthorized";
import { useRecipientStore } from "../store/recipientStore";
import { useStore } from "../store";

vi.mock("../api/shared", () => ({ getPublishedView: vi.fn(), requestKeepUrl: vi.fn() }));
vi.mock("../api/sharing", () => ({ getPreview: vi.fn(), getSharing: vi.fn(), setSharing: vi.fn(), regenerateLink: vi.fn() }));
vi.mock("../api/disks", () => ({ getDisk: vi.fn() }));
vi.mock("../api/files", () => ({ listFiles: vi.fn() }));
vi.mock("../lib/startSound", () => ({ startSound: vi.fn() }));
import { getDisk } from "../api/disks";
import { listFiles } from "../api/files";
import { getPublishedView } from "../api/shared";
import { getPreview, getSharing } from "../api/sharing";

const MGMT = "MGMT-SECRET-TOKEN-VALUE";
const TOKEN = "T".repeat(43);

const view: PublishedView = {
  disk: { name: "Summer 24", creatorLabel: "Maya", colors: ["tomato"], labelStyle: "handwritten", savedAt: "2026-01-01T00:00:00Z" },
  files: [
    { fileId: "p1", type: "photo", fileName: "pic.jpg", sizeBytes: 2048, previewUrl: "https://s3.example/p1" },
    { fileId: "n1", type: "note", text: "Dear you\nbody text" },
    { fileId: "l1", type: "link", url: "https://example.com/", label: "Our trip" },
    { fileId: "p2", type: "photo", fileName: "two.png", sizeBytes: 1024, previewUrl: "https://s3.example/p2" },
  ],
};

const disk: PublicDisk = {
  diskId: "d1",
  name: "Summer 24",
  creatorLabel: "Maya",
  colors: ["tomato"],
  labelStyle: "handwritten",
  publishedGeneration: 1,
  pendingUploadCount: 0,
  sharingEnabled: false,
  totalWorkingSize: 1024,
  totalPublishedSize: 0,
  createdAt: "2026-01-01T00:00:00Z",
  savedAt: "2026-01-02T00:00:00Z",
};

let consoleSpies: ReturnType<typeof vi.spyOn>[];

async function tabTo(user: ReturnType<typeof userEvent.setup>, name: string) {
  for (let i = 0; i < 60; i++) {
    await user.tab();
    const el = document.activeElement as HTMLElement | null;
    const label = el?.getAttribute("aria-label") ?? el?.textContent ?? "";
    if (label.trim() === name) return el!;
  }
  throw new Error(`could not tab to "${name}"`);
}

function deskNames(): string[] {
  const region = screen.getByRole("region", { name: "Things on the floppy" });
  return within(region)
    .getAllByRole("button")
    .concat(within(region).queryAllByRole("link"))
    .sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1))
    .map((el) => el.getAttribute("aria-label") ?? el.textContent ?? "");
}

const printed = () => JSON.stringify(consoleSpies.flatMap((s) => s.mock.calls));
function expectNoSecrets() {
  expect(window.location.href).not.toContain(MGMT);
  expect(document.body.innerHTML).not.toContain(MGMT);
  expect(printed()).not.toContain(MGMT);
}

beforeEach(() => {
  window.history.replaceState(null, "", "/");
  resetNavigationState();
  clearUnauthorized();
  localStorage.clear();
  sessionStorage.clear();
  useRecipientStore.getState().reset();
  useStore.setState({
    managementToken: MGMT,
    muted: true,
    playSounds: false,
    dirtyByDisk: {},
    uploads: {},
    focusPreviewButton: false,
  });
  useStore.getState().clearFiles("d1");
  vi.mocked(getDisk).mockResolvedValue(disk);
  vi.mocked(listFiles).mockResolvedValue({ files: [], pendingUploads: [] });
  vi.mocked(getPreview).mockResolvedValue(view);
  vi.mocked(getPublishedView).mockResolvedValue(view);
  vi.stubGlobal("matchMedia", (q: string) => ({ matches: false, media: q, addEventListener: () => {}, removeEventListener: () => {} }));
  consoleSpies = (["log", "info", "warn", "error", "debug"] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => {}));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

describe("preview parity with the recipient flow (12.11)", () => {
  it("shows the same headline, disk name and desk items in the same order for the same view", async () => {
    const user = userEvent.setup({ delay: null });

    window.history.replaceState(null, "", `/d#s=${TOKEN}`);
    const real = render(<Router />);
    const realHeadline = (await screen.findByRole("heading", { level: 1 })).textContent;
    await openToDesk(user);
    await screen.findByRole("heading", { level: 1, name: "Desk for Summer 24" });
    const realNames = deskNames();
    real.unmount();
    useRecipientStore.getState().reset();

    window.history.replaceState(null, "", "/disks/d1/preview");
    resetNavigationState();
    render(<Router />);
    const previewHeadline = (await screen.findByRole("heading", { level: 1 })).textContent;
    await openToDesk(user);
    await screen.findByRole("heading", { level: 1, name: "Desk for Summer 24" });
    const previewNames = deskNames();

    expect(realNames).toHaveLength(5);
    expect(previewNames).toEqual(realNames);
    expect(previewHeadline).toBe(realHeadline);
    expect(getPreview).toHaveBeenCalledTimes(1);
    // Real flow: arrival plus the access re-check on leaving the sleeve (B-1). Preview does not re-check.
    expect(getPublishedView).toHaveBeenCalledTimes(2);
  }, 30_000); // two full journeys, each with the reading screen's hold
});

describe("creator round trip by keyboard", () => {
  it("Desk, Preview, sleeve, reading, desk, Back to editing, focus on Preview; no secrets, sharing off", async () => {
    const user = userEvent.setup({ delay: null });
    window.history.replaceState(null, "", "/disks/d1");
    render(<Router />);

    await screen.findByRole("button", { name: "Preview" });
    const previewBtn = await tabTo(user, "Preview");
    expect((previewBtn as HTMLButtonElement).disabled).toBe(false);
    await user.keyboard("{Enter}");
    expect(window.location.pathname).toBe("/disks/d1/preview");
    expectNoSecrets();

    expect(await screen.findByRole("heading", { level: 1, name: /Maya sent you something/i })).toBeTruthy();
    // The sleeve shows no Sharing_Token or Share_Link.
    expect(document.body.innerHTML).not.toContain(TOKEN);
    expect(document.body.textContent).not.toMatch(/share link|#s=/i);
    expect(screen.queryByRole("link", { name: /share/i })).toBeNull();

    await tabTo(user, "Open it");
    await user.keyboard("{Enter}");
    const reading = await screen.findByRole("heading", { level: 1, name: /reading it/ });
    await waitFor(() => expect(document.activeElement).toBe(reading));
    await waitFor(() => expect((screen.getByRole("button", { name: "View items" }) as HTMLButtonElement).disabled).toBe(false), { timeout: 6000 });
    await tabTo(user, "View items");
    await user.keyboard("{Enter}");
    await screen.findByRole("heading", { level: 1, name: "Desk for Summer 24" }, { timeout: 8000 });
    expect(document.body.textContent).not.toMatch(/share link|#s=/i);
    expectNoSecrets();

    await tabTo(user, "Back to editing");
    await user.keyboard("{Enter}");
    expect(window.location.pathname).toBe("/disks/d1");
    const back = await screen.findByRole("button", { name: "Preview" });
    await waitFor(() => expect(document.activeElement).toBe(back));

    expect(getPreview).toHaveBeenCalledWith("d1", MGMT);
    expect(getSharing).not.toHaveBeenCalled();
    expect(getPublishedView).not.toHaveBeenCalled();
    expectNoSecrets();
  });
});
