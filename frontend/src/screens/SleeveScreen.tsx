import { useEffect, useId, useState } from "react";
import { getDisk, type PublicDisk } from "../api/disks";
import { ApiError } from "../api/client";
import Btn from "../components/Btn";
import { EditionChip } from "../components/editionArt";
import Screen, { ScreenHeading } from "../components/Screen";
import Sleeve from "../components/Sleeve";
import { NETWORK_ERROR, messageFor } from "../lib/errorMessages";
import {
  PLASTIC_HEX,
  editionFromColors,
  labelStyleFromBackend,
  plasticFromColors,
  truncateLabel,
} from "../lib/diskOptions";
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

const PLASTIC_NAMES: Record<string, string> = {
  tomato: "red",
  blue: "blue",
  mustard: "yellow",
  black: "black",
  green: "green",
  kiro: "Kiro purple",
};

function describeDisk(disk: PublicDisk): string {
  const plastic = plasticFromColors(disk.colors);
  const kiro = editionFromColors(disk.colors) === "kiro";
  const from = disk.creatorLabel.trim();
  return `Floppy disk named ${disk.name}${from ? `, from ${from}` : ""}. ${PLASTIC_NAMES[plastic]} plastic${kiro ? ", Kiro Edition" : ""}.`;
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
  const descId = useId();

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

  // Enter anywhere on the screen opens the disk, unless a control has focus (it handles Enter itself).
  useEffect(() => {
    if (!disk) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Enter" || event.defaultPrevented) return;
      const target = event.target as HTMLElement | null;
      if (target && target !== document.body && target.tagName !== "MAIN") return;
      choose("open");
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [disk, onOpen, onSkip, onGesture]);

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
    // A new key remounts the screen so focus moves to the real heading once the disk has loaded.
    <Screen key="ready" title="Your disk" customHeading className={shell}>
      <EditionChip edition={editionFromColors(disk.colors)} className="absolute right-6 top-6" />
      <p className="font-mono text-xs uppercase tracking-[0.3em] text-paper/80">Your disk</p>
      <ScreenHeading className="mt-3 max-w-4xl text-center font-display text-5xl font-extrabold leading-[0.95] tracking-[-0.03em] sm:text-7xl">
        {disk.name} is ready.
      </ScreenHeading>
      {from && (
        <p className="mt-4 font-hand text-4xl text-mustard" style={{ transform: "rotate(-2deg)" }}>
          from {from}
        </p>
      )}
      <p id={descId} className="sr-only">
        {describeDisk(disk)}
      </p>

      {/* Decorative: clicking the sleeve opens the disk, but it is not a second control for keyboard or screen-reader users. */}
      <div
        onClick={() => choose("open")}
        className="mt-32 w-full max-w-[460px] cursor-pointer motion-safe:transition-transform motion-safe:duration-500 motion-safe:hover:-translate-y-3"
      >
        <Sleeve
          disk={{
            color: PLASTIC_HEX[plasticFromColors(disk.colors)],
            title: truncateLabel(disk.name),
            subtitle: from ? truncateLabel(from, 16) : undefined,
            labelStyle: labelStyleFromBackend(disk.labelStyle),
            edition: editionFromColors(disk.colors),
          }}
        />
      </div>

      <button
        type="button"
        aria-describedby={descId}
        onClick={() => choose("open")}
        className="mt-12 bg-mustard px-9 py-4 font-display text-2xl font-extrabold text-ink shadow-[5px_5px_0_#2b2118] motion-safe:transition motion-safe:hover:translate-x-[2px] motion-safe:hover:translate-y-[2px] hover:shadow-[3px_3px_0_#2b2118]"
      >
        Open it
      </button>

      <div className="mt-6 flex flex-wrap items-center justify-center gap-x-6 gap-y-3 font-mono text-xs text-paper/85">
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={playSounds}
            onChange={(event) => setPlaySounds(event.target.checked)}
            className="h-4 w-4 accent-[#e6a92b]"
          />
          Play sounds
        </label>
        <button type="button" onClick={() => choose("skip")} className="underline underline-offset-4">
          Skip the intro
        </button>
        <span>This disk is private to you.</span>
      </div>
    </Screen>
  );
}
