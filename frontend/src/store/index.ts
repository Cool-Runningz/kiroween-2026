import { create } from "zustand";
import { createDisksSlice, type DisksSlice } from "./disksSlice";
import { createFilesSlice, type FilesSlice } from "./filesSlice";
import { createTokenSlice, type TokenSlice } from "./tokenSlice";
import { createUiSlice, type UiSlice } from "./uiSlice";

export type AppStore = TokenSlice & DisksSlice & FilesSlice & UiSlice;

export const useStore = create<AppStore>()((...args) => ({
  ...createTokenSlice(...args),
  ...createDisksSlice(...args),
  ...createFilesSlice(...args),
  ...createUiSlice(...args),
}));

/** Current token for api calls made outside React. */
export const getManagementToken = (): string | null => useStore.getState().managementToken;
