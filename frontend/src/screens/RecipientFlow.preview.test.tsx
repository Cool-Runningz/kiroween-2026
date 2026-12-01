// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ApiError } from "../api/client";
import type { PublishedView } from "../api/shared";
import Router from "../router/Router";
import { resetNavigationState } from "../router/navigation";
import { useRecipientStore } from "../store/recipientStore";
import { useStore } from "../store";
vi.mock("../api/shared", () => ({ getPublishedView: vi.fn(), requestKeepUrl: vi.fn() }));
vi.mock("../api/sharing", () => ({ getPreview: vi.fn() }));
vi.mock("../lib/startSound", () => ({ startSound: vi.fn() }));
import { getPublishedView } from "../api/shared";
import { getPreview } from "../api/sharing";

const MGMT = "management-token-secret-value";
const view: PublishedView = {
  disk: { name: "Summer 24", creatorLabel: "Maya", colors: ["tomato"], labelStyle: "handwritten", savedAt: "2026-01-01T00:00:00Z" },
  files: [{ fileId: "f1", type: "note", text: "SECRET LETTER BODY" }],
};

beforeEach(() => {
  window.history.replaceState(null, "", "/disks/d1/preview");
  resetNavigationState();
  localStorage.clear();
  sessionStorage.clear();
  useRecipientStore.getState().reset();
  useStore.setState({ managementToken: MGMT, muted: true, playSounds: false });
  vi.mocked(getPreview).mockResolvedValue(view);
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("creator preview route", () => {
  it("shows the recipient sleeve with the recipient headline and no Sharing_Token call", async () => {
    render(<Router />);
    expect(await screen.findByRole("heading", { level: 1, name: /Maya sent you something/i })).toBeTruthy();
    expect(getPreview).toHaveBeenCalledWith("d1", MGMT);
    expect(getPublishedView).not.toHaveBeenCalled();
    expect(window.location.href).not.toContain(MGMT);
    expect(window.location.hash).toBe("");
  });

  it("reaches the desk through the same stages", async () => {
    render(<Router />);
    await userEvent.click(await screen.findByRole("button", { name: /skip the intro/i }));
    expect(await screen.findByRole("button", { name: /letter|note/i })).toBeTruthy();
  });

  it("never copies the Management_Token into the recipient store", async () => {
    render(<Router />);
    await screen.findByRole("heading", { level: 1 });
    const { source } = useRecipientStore.getState();
    expect(source?.kind).toBe("preview");
    expect(JSON.stringify({ ...useRecipientStore.getState(), source: { ...source, load: undefined } })).not.toContain(MGMT);
  });

  it("409 NOT_SAVED_YET leaves the notSaved status and no desk", async () => {
    vi.mocked(getPreview).mockRejectedValue(new ApiError(409, "NOT_SAVED_YET", "x"));
    render(<Router />);
    await waitFor(() => expect(useRecipientStore.getState().status).toBe("notSaved"));
    expect(screen.queryByRole("button", { name: /skip the intro/i })).toBeNull();
  });

  it("without a Management_Token the route falls back to the landing notice", () => {
    useStore.setState({ managementToken: null });
    render(<Router />);
    expect(getPreview).not.toHaveBeenCalled();
  });
});
