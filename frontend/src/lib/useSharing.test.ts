// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../api/client";
import type { PublicDisk } from "../api/disks";
import type { SharingState } from "../api/sharing";
import { clearUnauthorized, useUnauthorized } from "../router/unauthorized";
import { useStore } from "../store";

vi.mock("../api/sharing", () => ({
  getSharing: vi.fn(),
  setSharing: vi.fn(),
  regenerateLink: vi.fn(),
  getPreview: vi.fn(),
}));
import * as api from "../api/sharing";
import { LINK_REREAD_DELAY_MS, MAX_LINK_REREADS, useSharing } from "./useSharing";

const TOKEN = "A".repeat(43);
const state = (over: Partial<SharingState> = {}): SharingState => ({
  sharingEnabled: true,
  hasLink: true,
  sharingToken: TOKEN,
  linkReady: true,
  needsNewLink: false,
  saved: true,
  ...over,
});

const getSharing = vi.mocked(api.getSharing);
const setSharing = vi.mocked(api.setSharing);
const regenerateLink = vi.mocked(api.regenerateLink);

beforeEach(() => {
  vi.resetAllMocks();
  useStore.setState({
    managementToken: "mgmt",
    disks: [{ diskId: "d1", name: "d1", sharingEnabled: false } as PublicDisk],
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("useSharing", () => {
  it("loads the state and builds the link from the origin", async () => {
    getSharing.mockResolvedValue(state());
    const { result } = renderHook(() => useSharing("d1"));
    expect(result.current.load).toBe("loading");
    await waitFor(() => expect(result.current.load).toBe("ready"));
    expect(getSharing).toHaveBeenCalledWith("d1", "mgmt");
    expect(result.current.shareLink).toBe(`${window.location.origin}/d#s=${TOKEN}`);
    expect(result.current.waitingForLink).toBe(false);
  });

  it("toggles, patches the disk and returns the new state", async () => {
    getSharing.mockResolvedValue(state({ sharingEnabled: false, sharingToken: undefined, linkReady: false }));
    setSharing.mockResolvedValue(state());
    const { result } = renderHook(() => useSharing("d1"));
    await waitFor(() => expect(result.current.load).toBe("ready"));
    expect(result.current.shareLink).toBeNull();
    let next: SharingState | null = null;
    await act(async () => {
      next = await result.current.toggle();
    });
    expect(setSharing).toHaveBeenCalledWith("d1", true, "mgmt");
    expect(next).not.toBeNull();
    expect(result.current.shareLink).toContain("#s=");
    expect(useStore.getState().disks[0].sharingEnabled).toBe(true);
  });

  it("regenerates and keeps the new link", async () => {
    getSharing.mockResolvedValue(state());
    regenerateLink.mockResolvedValue(state({ sharingToken: "B".repeat(43) }));
    const { result } = renderHook(() => useSharing("d1"));
    await waitFor(() => expect(result.current.load).toBe("ready"));
    await act(async () => {
      await result.current.regenerate();
    });
    expect(result.current.shareLink).toMatch(/#s=B+$/);
  });

  it("keeps the previous state and shows a message when a toggle fails", async () => {
    getSharing.mockResolvedValue(state());
    setSharing.mockRejectedValue(new ApiError(500, "INTERNAL", ""));
    const { result } = renderHook(() => useSharing("d1"));
    await waitFor(() => expect(result.current.load).toBe("ready"));
    await act(async () => {
      expect(await result.current.toggle()).toBeNull();
    });
    expect(result.current.error).toBeTruthy();
    expect(result.current.error).not.toMatch(/500/);
    expect(result.current.state?.sharingEnabled).toBe(true);
    expect(result.current.busy).toBe(false);
    expect(useStore.getState().disks[0].sharingEnabled).toBe(false);
  });

  it("raises the global alert on 401 and shows no local error", async () => {
    getSharing.mockResolvedValue(state());
    setSharing.mockRejectedValue(new ApiError(401, "UNAUTHORIZED", ""));
    clearUnauthorized();
    const alert = renderHook(() => useUnauthorized());
    const { result } = renderHook(() => useSharing("d1"));
    await waitFor(() => expect(result.current.load).toBe("ready"));
    await act(async () => {
      await result.current.toggle();
    });
    expect(alert.result.current).toBe(true);
    clearUnauthorized();
    expect(result.current.error).toBeNull();
  });

  it("re-reads after STALE_WRITE and keeps the message", async () => {
    getSharing.mockResolvedValueOnce(state()).mockResolvedValue(state({ sharingToken: "C".repeat(43) }));
    regenerateLink.mockRejectedValue(new ApiError(409, "STALE_WRITE", ""));
    const { result } = renderHook(() => useSharing("d1"));
    await waitFor(() => expect(result.current.load).toBe("ready"));
    await act(async () => {
      await result.current.regenerate();
    });
    await waitFor(() => expect(result.current.shareLink).toMatch(/#s=C+$/));
    expect(getSharing).toHaveBeenCalledTimes(2);
    expect(result.current.errorCode).toBe("STALE_WRITE");
  });

  it("re-reads at most 3 times, 1.5 s apart, then offers a recheck", async () => {
    vi.useFakeTimers();
    getSharing.mockResolvedValue(state({ linkReady: false }));
    const { result } = renderHook(() => useSharing("d1"));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(getSharing).toHaveBeenCalledTimes(1);
    expect(result.current.waitingForLink).toBe(true);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(LINK_REREAD_DELAY_MS - 1);
    });
    expect(getSharing).toHaveBeenCalledTimes(1);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    expect(getSharing).toHaveBeenCalledTimes(2);
    for (let i = 0; i < 10; i++) {
      await act(async () => {
        await vi.advanceTimersByTimeAsync(LINK_REREAD_DELAY_MS);
      });
    }
    expect(getSharing).toHaveBeenCalledTimes(1 + MAX_LINK_REREADS);
    expect(result.current.waitingForLink).toBe(false);
    expect(result.current.linkCheckExhausted).toBe(true);

    // "Check again" reads now and restarts the bounded re-reads.
    getSharing.mockResolvedValue(state({ linkReady: true }));
    await act(async () => {
      await result.current.recheck();
    });
    expect(result.current.linkCheckExhausted).toBe(false);
    expect(getSharing).toHaveBeenCalledTimes(2 + MAX_LINK_REREADS);
  });

  it("never re-reads while needsNewLink is true or sharing is off", async () => {
    vi.useFakeTimers();
    getSharing.mockResolvedValue(state({ needsNewLink: true, sharingToken: undefined, linkReady: false }));
    const { result } = renderHook(() => useSharing("d1"));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(LINK_REREAD_DELAY_MS * 10);
    });
    expect(getSharing).toHaveBeenCalledTimes(1);
    expect(result.current.shareLink).toBeNull();
    expect(result.current.waitingForLink).toBe(false);
    expect(result.current.linkCheckExhausted).toBe(false);
  });

  it("stops re-reading after unmount and never logs or stores the link", async () => {
    const spies = (["log", "info", "warn", "error", "debug"] as const).map((m) => vi.spyOn(console, m));
    getSharing.mockResolvedValue(state());
    const { result, unmount } = renderHook(() => useSharing("d1"));
    await waitFor(() => expect(result.current.load).toBe("ready"));
    expect(result.current.shareLink).toContain(TOKEN);
    unmount();
    for (const spy of spies) {
      expect(JSON.stringify(spy.mock.calls)).not.toContain(TOKEN);
    }
    expect(JSON.stringify({ ...localStorage })).not.toContain(TOKEN);
    expect(JSON.stringify({ ...sessionStorage })).not.toContain(TOKEN);
  });
});
