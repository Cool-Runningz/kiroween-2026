import { useEffect, useState } from "react";
import { getDisk, type PublicDisk } from "../api/disks";
import { ApiError } from "../api/client";
import Btn from "../components/Btn";
import Screen from "../components/Screen";
import SleeveView from "../components/SleeveView";
import { NETWORK_ERROR, messageFor } from "../lib/errorMessages";
import { routePaths } from "../router/routes";
import { handleUnauthorized } from "../router/unauthorized";
import { useStore } from "../store";

/** Which control the creator used. */
export type SleeveChoice = "open" | "skip";

/** What the sound task receives with the click that opened the disk (the user gesture). */
export interface SleeveGesture {
  choice: SleeveChoice;
  /** The "Play sounds" checkbox at that moment. */
  playSounds: boolean;
}

interface SleeveScreenProps {
  diskId: string;
  /** "Open it", Enter, or a click on the sleeve: go to the CRT reading screen. */
  onOpen: () => void;
  /** "Skip the intro": go straight to the Desk. */
  onSkip: () => void;
  /**
   * Called synchronously inside the click or key handler, before `onOpen` or `onSkip`.
   * Task 18 attaches the sound engine's `init()` here. It is never called with a token or URL.
   */
  onGesture?: (gesture: SleeveGesture) => void;
}

/**
 * Arrival screen for a disk (Requirement 3), ported from the Sleeve Arrival frame.
 * Display only: it takes the disk id and handlers, so Phase 5 can reuse it (Requirement 19.4).
 * The sleeve artwork is decorative; "Open it" is the one control that opens the disk.
 */
export default function SleeveScreen({ diskId, onOpen, onSkip, onGesture }: SleeveScreenProps) {
  const token = useStore((s) => s.managementToken);
  const cached = useStore((s) => s.disks.find((d) => d.diskId === diskId));
  const playSounds = useStore((s) => s.playSounds);
  const setPlaySounds = useStore((s) => s.setPlaySounds);
  const [fetched, setFetched] = useState<PublicDisk | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);

  // "Play sounds" starts from the stored preference: checked unless sound was muted before (Req 14.2, 14.4).
  useEffect(() => {
    setPlaySounds(!useStore.getState().muted);
  }, [setPlaySounds]);
  const disk = cached ?? (fetched?.diskId === diskId ? fetched : null);

  useEffect(() => {
    if (cached || !token) return;
    let live = true;
    setErrorCode(null);
    getDisk(diskId, token).then(
      (result) => live && setFetched(result),
      (error: unknown) => {
        if (!live) return;
        handleUnauthorized(error);
        setErrorCode(error instanceof ApiError ? error.code : NETWORK_ERROR);
      },
    );
    return () => {
      live = false;
    };
  }, [diskId, token, cached]);

  const choose = (choice: SleeveChoice) => {
    onGesture?.({ choice, playSounds: useStore.getState().playSounds });
    if (choice === "open") onOpen();
    else onSkip();
  };

  const shell = "desk-felt relative flex min-h-screen w-full flex-col items-center justify-center overflow-hidden px-6 py-12 text-paper";

  if (!disk) {
    return (
      <Screen key="pending" title="Your disk" heading={errorCode ? "We could not open this disk" : "Getting your disk"} className={shell}>
        {errorCode ? (
          <>
            <p role="alert" className="mt-4">
              {messageFor(errorCode)}
            </p>
            <div className="mt-6">
              <Btn to={routePaths.disks()}>My disks</Btn>
            </div>
          </>
        ) : (
          <p role="status" className="mt-4 font-mono text-xs uppercase tracking-widest">
            Loading
          </p>
        )}
      </Screen>
    );
  }

  const from = disk.creatorLabel.trim();
  return (
    <SleeveView
      disk={disk}
      eyebrow="Your disk"
      headline={`${disk.name} is ready.`}
      tagline={from ? `from ${from}` : undefined}
      privacyLine="This disk is private to you."
      playSounds={playSounds}
      onPlaySoundsChange={setPlaySounds}
      onChoose={choose}
    />
  );
}
