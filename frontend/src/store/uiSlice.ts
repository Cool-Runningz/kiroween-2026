import type { StateCreator } from "zustand";
import { dirtyReducer } from "../lib/dirtyTracking";
import { readStoredMuted, setMuted as persistMuted } from "../lib/soundEngine";

export type ActiveDialog = "rename" | "delete" | "leave" | null;
export type EditorStep = "look" | "fill";
/** Where the creator is inside `/disks/:diskId`. Not part of the URL. */
export type DeskStage = "arrival" | "reading" | "desk";

/** UI-only state. Nothing here is persisted except `muted`, which mirrors the sound engine's stored preference. */
export interface UiSlice {
  openItemFileId: string | null;
  activeDialog: ActiveDialog;
  editorStep: EditorStep;
  /** Session-only unsaved flag per disk. */
  dirtyByDisk: Record<string, boolean>;
  /** True after STALE_WRITE; blocks further writes for that disk until it is reloaded. */
  staleDisk: Record<string, boolean>;
  muted: boolean;
  /** The "Play sounds" choice from the sleeve screen. */
  playSounds: boolean;
  /** Sleeve, reading or desk per disk, for this session. Absent means "not decided yet". */
  deskStageByDisk: Record<string, DeskStage>;
  /** One-shot: the Desk focuses its Preview button after returning from preview, then clears this. */
  focusPreviewButton: boolean;
  setFocusPreviewButton(value: boolean): void;
  setDeskStage(diskId: string, stage: DeskStage): void;
  setOpenItem(fileId: string | null): void;
  setActiveDialog(dialog: ActiveDialog): void;
  setEditorStep(step: EditorStep): void;
  /** A successful write happened for this disk. */
  markDirty(diskId: string): void;
  /** A successful save happened for this disk. */
  markSaved(diskId: string): void;
  markStale(diskId: string): void;
  clearStale(diskId: string): void;
  setMuted(muted: boolean): void;
  setPlaySounds(play: boolean): void;
}

export const createUiSlice: StateCreator<UiSlice, [], [], UiSlice> = (set) => ({
  openItemFileId: null,
  activeDialog: null,
  editorStep: "look",
  dirtyByDisk: {},
  staleDisk: {},
  muted: readStoredMuted(),
  playSounds: false,
  deskStageByDisk: {},
  focusPreviewButton: false,
  setFocusPreviewButton: (focusPreviewButton) => set({ focusPreviewButton }),
  setDeskStage: (diskId, stage) =>
    set((s) => ({ deskStageByDisk: { ...s.deskStageByDisk, [diskId]: stage } })),
  setOpenItem: (openItemFileId) => set({ openItemFileId }),
  setActiveDialog: (activeDialog) => set({ activeDialog }),
  setEditorStep: (editorStep) => set({ editorStep }),
  markDirty: (diskId) =>
    set((s) => ({ dirtyByDisk: dirtyReducer(s.dirtyByDisk, { type: "write", diskId }) })),
  markSaved: (diskId) =>
    set((s) => ({ dirtyByDisk: dirtyReducer(s.dirtyByDisk, { type: "save", diskId }) })),
  markStale: (diskId) => set((s) => ({ staleDisk: { ...s.staleDisk, [diskId]: true } })),
  clearStale: (diskId) => set((s) => ({ staleDisk: { ...s.staleDisk, [diskId]: false } })),
  setMuted: (muted) => {
    persistMuted(muted);
    set({ muted });
  },
  setPlaySounds: (playSounds) => set({ playSounds }),
});
