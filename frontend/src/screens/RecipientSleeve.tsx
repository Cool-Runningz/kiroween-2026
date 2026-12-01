import { useEffect } from "react";
import type { PublishedView } from "../api/shared";
import SleeveView, { type SleeveViewChoice } from "../components/SleeveView";
import { startSound } from "../lib/startSound";
import { screenTitles } from "../router/routes";
import { useStore } from "../store";

interface RecipientSleeveProps {
  disk: PublishedView["disk"];
  /** "Open it" goes to the CRT reading screen, "Skip the intro" straight to the desk. */
  onOpen: () => void;
  onSkip: () => void;
}

/**
 * The recipient's arrival screen (Requirement 6). Shows only the published color, label style,
 * name and creator label; no contents are visible before the disk is opened. Sound starts inside
 * the click or key handler, which is the user gesture the browser needs.
 */
export default function RecipientSleeve({ disk, onOpen, onSkip }: RecipientSleeveProps) {
  const playSounds = useStore((s) => s.playSounds);
  const setPlaySounds = useStore((s) => s.setPlaySounds);

  // "Play sounds" starts from the stored preference: checked unless sound was muted before.
  useEffect(() => {
    setPlaySounds(!useStore.getState().muted);
  }, [setPlaySounds]);

  const choose = (choice: SleeveViewChoice) => {
    startSound({ choice, playSounds: useStore.getState().playSounds });
    if (choice === "open") onOpen();
    else onSkip();
  };

  const from = disk.creatorLabel.trim();
  return (
    <SleeveView
      disk={disk}
      title={screenTitles.shared}
      eyebrow="A private delivery"
      headline={from ? `${from} sent you something.` : "Someone sent you something."}
      tagline="it's addressed to you"
      privacyLine="Only people with this link can open it"
      playSounds={playSounds}
      onPlaySoundsChange={setPlaySounds}
      onChoose={choose}
    />
  );
}
