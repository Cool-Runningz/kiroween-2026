import type { SleeveGesture } from "../screens/SleeveScreen";
import { useStore } from "../store";
import { init, playOpen } from "./soundEngine";

/**
 * Runs synchronously inside the sleeve's click or key handler, so the browser allows the audio
 * context. The "Play sounds" choice becomes the stored preference; cleared means the engine stays muted.
 */
export function startSound({ choice, playSounds }: SleeveGesture): void {
  useStore.getState().setMuted(!playSounds);
  init();
  if (choice === "open") playOpen();
}
