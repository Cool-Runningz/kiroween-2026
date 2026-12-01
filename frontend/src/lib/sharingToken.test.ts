// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getDisk } from "../api/disks";
import { consumeTokenFromFragment, initialToken } from "./tokenStorage";
import { forgetSharingToken, readSharingFragment, type SharingToken } from "./sharingToken";

const TOKEN = "A".repeat(20) + "b_-9".repeat(5) + "xyz"; // 43 chars
const setUrl = (url: string) => window.history.replaceState(null, "", url);

describe("sharingToken", () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    window.localStorage.clear();
    setUrl("/d");
  });
  afterEach(() => {
    vi.restoreAllMocks();
    forgetSharingToken();
    setUrl("/");
  });

  it("test token is 43 characters", () => {
    expect(TOKEN).toHaveLength(43);
  });

  it("reads a valid #s= fragment", () => {
    setUrl(`/d#s=${TOKEN}`);
    expect(readSharingFragment()).toEqual({ kind: "token", token: TOKEN });
  });

  it("returns none without a fragment or with #t=", () => {
    expect(readSharingFragment()).toEqual({ kind: "none" });
    setUrl("/d#t=abc");
    expect(readSharingFragment()).toEqual({ kind: "none" });
  });

  it.each(["short", `${TOKEN}A`, `${TOKEN.slice(1)}!`, ""])("flags malformed value %j", (v) => {
    setUrl(`/d#s=${v}`);
    expect(readSharingFragment()).toEqual({ kind: "malformed" });
  });

  it("never writes history or removes the fragment", () => {
    setUrl(`/d#s=${TOKEN}`);
    const replace = vi.spyOn(window.history, "replaceState");
    const push = vi.spyOn(window.history, "pushState");
    readSharingFragment();
    readSharingFragment();
    forgetSharingToken();
    expect(replace).not.toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
    expect(window.location.hash).toBe(`#s=${TOKEN}`);
  });

  it("the management reader ignores #s=", () => {
    setUrl(`/#s=${TOKEN}`);
    expect(consumeTokenFromFragment()).toBeNull();
    expect(window.location.hash).toBe(`#s=${TOKEN}`);
  });

  it("initialToken leaves a #t= fragment alone on /d", () => {
    setUrl("/d#t=mgmt");
    expect(initialToken()).toBeNull();
    expect(window.location.hash).toBe("#t=mgmt");
  });

  it("brands keep sharing tokens out of creator functions", () => {
    const s = TOKEN as SharingToken;
    // @ts-expect-error a SharingToken is not a CreatorToken
    void (() => getDisk("d", s));
    void (() => getDisk("d", "plain-string"));
  });
});
