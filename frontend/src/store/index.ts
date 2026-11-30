import { create } from "zustand";
import { createTokenSlice, type TokenSlice } from "./tokenSlice";

// Later slices (disks, files, ui) are added to this intersection.
export type AppStore = TokenSlice;

export const useStore = create<AppStore>()((...args) => ({
  ...createTokenSlice(...args),
}));

/** Current token for api calls made outside React. */
export const getManagementToken = (): string | null => useStore.getState().managementToken;
