import type { StateCreator } from "zustand";
import { clearStoredToken, initialToken, persistToken } from "../lib/tokenStorage";

export interface TokenSlice {
  managementToken: string | null;
  /** true => persisted to localStorage; false => tab-only (sessionStorage). */
  remembered: boolean;
  setToken(token: string, remember?: boolean): void;
  /** Clears both storages and resets the token to null. */
  forget(): void;
}

export const createTokenSlice: StateCreator<TokenSlice, [], [], TokenSlice> = (set) => {
  const stored = initialToken();
  return {
    managementToken: stored?.token ?? null,
    remembered: stored?.remembered ?? false,
    setToken(token, remember = false) {
      persistToken(token, remember);
      set({ managementToken: token, remembered: remember });
    },
    forget() {
      clearStoredToken();
      set({ managementToken: null, remembered: false });
    },
  };
};
