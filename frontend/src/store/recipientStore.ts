import { create } from "zustand";
import { ApiError } from "../api/client";
import { getPublishedView, type PublishedView } from "../api/shared";
import { forgetSharingToken, type SharingToken } from "../lib/sharingToken";

// Recipient state. A separate store (not a slice of useStore), memory only: nothing here is
// ever written to localStorage, sessionStorage, IndexedDB or a cookie.
//
// Preview source (task 11.2): the creator's own preview. The source carries a `load` function
// supplied by the creator route, which reads the Management_Token from the creator store at call
// time. This file never imports or holds that token, and there is no Sharing_Token.

export type RecipientSource =
  | { kind: "shared"; token: SharingToken }
  | { kind: "preview"; diskId: string; load: () => Promise<PublishedView> };
export type RecipientStatus =
  | "idle"
  | "loading"
  | "ready"
  | "unavailable"
  | "off"
  | "notSaved"
  | "error";
export type RecipientStage = "arrival" | "reading" | "desk";

export interface RecipientState {
  source: RecipientSource | null;
  status: RecipientStatus;
  view: PublishedView | null;
  stage: RecipientStage;
  /** One refresh after an image error only (Requirement 8.13). */
  refreshedAfterImageError: boolean;
  openItemFileId: string | null;
  /** Loads the view. A repeat call for the same source while loading or loaded does nothing. */
  start(source: RecipientSource): void;
  /** Replaces the view. 404 -> unavailable, 410 -> off, anything else -> error. */
  refresh(): Promise<void>;
  setStage(stage: RecipientStage): void;
  setOpenItem(fileId: string | null): void;
  /** Marks the one allowed refresh after an image error as used. */
  markImageRefresh(): void;
  /** Back to the initial state and drops the in-memory Sharing_Token. */
  reset(): void;
}

const initial = {
  source: null,
  status: "idle" as RecipientStatus,
  view: null,
  stage: "arrival" as RecipientStage,
  refreshedAfterImageError: false,
  openItemFileId: null,
};

function sameSource(a: RecipientSource | null, b: RecipientSource): boolean {
  if (!a || a.kind !== b.kind) return false;
  return a.kind === "shared" ? a.token === (b as typeof a).token : a.diskId === (b as typeof a).diskId;
}

// Bumped by reset() so a response that arrives after a reset is ignored.
let epoch = 0;

export const useRecipientStore = create<RecipientState>()((set, get) => ({
  ...initial,

  start(source) {
    const current = get();
    if (
      sameSource(current.source, source) &&
      (current.status === "loading" || current.status === "ready")
    ) {
      return;
    }
    set({ ...initial, source, status: "loading" });
    void get().refresh();
  },

  async refresh() {
    const source = get().source;
    if (!source) return;
    const mine = epoch;
    try {
      const view = await (source.kind === "shared" ? getPublishedView(source.token) : source.load());
      if (mine !== epoch) return;
      set({ view, status: "ready" });
    } catch (err) {
      if (mine !== epoch) return;
      const status = err instanceof ApiError ? err.status : 0;
      // Preview of a never-saved disk (409 NOT_SAVED_YET). Task 11.3 renders the message for it.
      if (source.kind === "preview" && status === 409 && err instanceof ApiError && err.code === "NOT_SAVED_YET") {
        set({ view: null, status: "notSaved" });
        return;
      }
      // A transient failure while a view is already showing keeps the desk (the placeholder stays).
      if (status !== 404 && status !== 410 && get().view) return;
      set({ status: status === 404 ? "unavailable" : status === 410 ? "off" : "error" });
    }
  },

  setStage(stage) {
    set({ stage });
  },

  setOpenItem(openItemFileId) {
    set({ openItemFileId });
  },

  markImageRefresh() {
    set({ refreshedAfterImageError: true });
  },

  reset() {
    epoch += 1;
    forgetSharingToken();
    set({ ...initial });
  },
}));
