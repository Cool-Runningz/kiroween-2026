import { create } from "zustand";
import { createDisksSlice, type DisksSlice } from "./disksSlice";
import { createTokenSlice, type TokenSlice } from "./tokenSlice";

// Later slices (files, ui) are added to this intersection.
export type AppStore = TokenSlice & DisksSlice;

export const useStore = create<AppStore>()((...args) => ({
  ...createTokenSlice(...args),
  ...createDisksSlice(...args),
}));

/** Current token for api calls made outside React. */
export const getManagementToken = (): string | null => useStore.getState().managementToken;
