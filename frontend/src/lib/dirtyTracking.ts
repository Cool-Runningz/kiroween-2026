/**
 * Session-only unsaved-changes tracking (Correctness Property 6).
 * A disk is dirty iff a `write` for it happened after its most recent `save`.
 */

export type DirtyState = Readonly<Record<string, boolean>>;

export type DirtyEvent = { type: "write"; diskId: string } | { type: "save"; diskId: string };

export function dirtyReducer(state: DirtyState, event: DirtyEvent): DirtyState {
  const next = event.type === "write";
  if (state[event.diskId] === next) return state;
  return { ...state, [event.diskId]: next };
}
