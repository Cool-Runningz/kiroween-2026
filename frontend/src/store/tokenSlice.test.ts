// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { useStore } from "./index";

const KEY = "floppygram:management-token";

beforeEach(() => {
  useStore.getState().forget();
});

describe("tokenSlice", () => {
  it("setToken keeps the token tab-only by default", () => {
    useStore.getState().setToken("abc");
    expect(useStore.getState()).toMatchObject({ managementToken: "abc", remembered: false });
    expect(window.sessionStorage.getItem(KEY)).toBe("abc");
  });

  it("setToken with remember writes localStorage", () => {
    useStore.getState().setToken("abc", true);
    expect(useStore.getState().remembered).toBe(true);
    expect(window.localStorage.getItem(KEY)).toBe("abc");
  });

  it("forget clears state and both storages", () => {
    useStore.getState().setToken("abc", true);
    useStore.getState().forget();
    expect(useStore.getState().managementToken).toBeNull();
    expect(window.localStorage.getItem(KEY)).toBeNull();
    expect(window.sessionStorage.getItem(KEY)).toBeNull();
  });
});
