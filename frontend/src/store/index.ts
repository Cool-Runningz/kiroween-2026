import { create } from "zustand";

// Phase 1 placeholder: no state or actions yet.
// eslint-disable-next-line @typescript-eslint/no-empty-object-type
export interface AppStore {}

export const useStore = create<AppStore>()(() => ({}));
