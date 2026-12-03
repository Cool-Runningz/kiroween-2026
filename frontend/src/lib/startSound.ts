/** What the sound task receives with the click that opened the disk (the user gesture). */
export interface SleeveGesture {
  /** The "Play sounds" checkbox at that moment. */
  playSounds: boolean;
}
import { useStore } from "../store";
import { init, playOpen } from "./soundEngine";

/**
 * Runs synchronously inside the sleeve's click or key handler, so the browser allows the audio
 * context. The "Play sounds" choice becomes the stored preference; cleared means the engine stays muted.
 */
export function startSound({ playSounds }: SleeveGesture): void {
  useStore.getState().setMuted(!playSounds);
  init();
  playOpen();
}
