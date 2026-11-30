// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  clearStoredToken,
  consumeTokenFromFragment,
  initialToken,
  loadStoredToken,
  persistToken,
} from "./tokenStorage";

const KEY = "floppygram:management-token";

beforeEach(() => {
  window.sessionStorage.clear();
  window.localStorage.clear();
  window.history.replaceState(null, "", "/disks");
});
afterEach(() => window.history.replaceState(null, "", "/"));

describe("tokenStorage", () => {
  it("reads the fragment and strips it from the address bar", () => {
    window.history.replaceState(null, "", "/disks?x=1#t=abc123");
    expect(consumeTokenFromFragment()).toBe("abc123");
    expect(window.location.hash).toBe("");
    expect(window.location.pathname + window.location.search).toBe("/disks?x=1");
  });

  it("ignores other fragments and leaves them alone", () => {
    window.history.replaceState(null, "", "/disks#other");
    expect(consumeTokenFromFragment()).toBeNull();
    expect(window.location.hash).toBe("#other");
  });

  it("persists to sessionStorage by default and localStorage when remembered", () => {
    persistToken("tok", false);
    expect(window.sessionStorage.getItem(KEY)).toBe("tok");
    expect(window.localStorage.getItem(KEY)).toBeNull();
    expect(loadStoredToken()).toEqual({ token: "tok", remembered: false });

    persistToken("tok2", true);
    expect(window.localStorage.getItem(KEY)).toBe("tok2");
    expect(window.sessionStorage.getItem(KEY)).toBeNull();
    expect(loadStoredToken()).toEqual({ token: "tok2", remembered: true });
  });

  it("clears both storages", () => {
    window.sessionStorage.setItem(KEY, "a");
    window.localStorage.setItem(KEY, "b");
    clearStoredToken();
    expect(loadStoredToken()).toBeNull();
  });

  it("initialToken prefers the fragment and persists it tab-only", () => {
    window.localStorage.setItem(KEY, "old");
    window.history.replaceState(null, "", "/#t=fresh");
    expect(initialToken()).toEqual({ token: "fresh", remembered: false });
    expect(window.location.hash).toBe("");
    expect(window.localStorage.getItem(KEY)).toBeNull(); // a fresh link replaces an older remembered token
  });
});
