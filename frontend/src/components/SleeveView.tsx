import { useEffect, useId } from "react";
import Screen, { ScreenHeading } from "./Screen";
import Sleeve from "./Sleeve";
import Wordmark from "./Wordmark";
import {
  COLOR_LABELS,
  PLASTIC_HEX,
  editionFromColors,
  labelStyleFromBackend,
  plasticFromColors,
} from "../lib/diskOptions";
import type { PublicDisk } from "../api/disks";

/** Which control was used. */

export interface SleeveViewProps {
  disk: Pick<PublicDisk, "name" | "creatorLabel" | "colors" | "labelStyle">;
  /** Screen name for the document title. Defaults to "Your floppy". Must not contain the disk or creator name. */
  title?: string;
  eyebrow: string;
  headline: string;
  /** Hand-lettered line under the headline. Omitted when empty. */
  tagline?: string;
  privacyLine: string;
  playSounds: boolean;
  onPlaySoundsChange: (playSounds: boolean) => void;
  /** "Open it", Enter, or a click on the sleeve. There is no way to skip the intro. */
  onOpen: () => void;
}

function describeDisk(disk: SleeveViewProps["disk"]): string {
  const plastic = plasticFromColors(disk.colors);
  const kiro = editionFromColors(disk.colors) === "kiro";
  const from = disk.creatorLabel.trim();
  return `Floppy disk named ${disk.name}${from ? `, message: ${from}` : ""}. ${COLOR_LABELS[plastic]} plastic${kiro ? ", Kiro Edition" : ""}.`;
}

const shell = "desk-felt relative flex min-h-screen w-full flex-col items-center justify-center overflow-hidden px-6 pb-12 pt-24 text-paper";

/**
 * The ready sleeve screen, as pure presentation: data and handlers only.
 * The sleeve artwork is decorative; "Open it" is the one control that opens the disk.
 */
export default function SleeveView({
  disk,
  title = "Your floppy",
  eyebrow,
  headline,
  tagline,
  privacyLine,
  playSounds,
  onPlaySoundsChange,
  onOpen,
}: SleeveViewProps) {
  const descId = useId();
  const from = disk.creatorLabel.trim();

  // Enter anywhere on the screen opens the disk, unless a control has focus (it handles Enter itself).
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Enter" || event.defaultPrevented) return;
      const target = event.target as HTMLElement | null;
      if (target && target !== document.body && target.tagName !== "MAIN") return;
      onOpen();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [onOpen]);

  return (
    // A new key remounts the screen so focus moves to the real heading once the disk has loaded.
    <Screen key="ready" title={title} customHeading className={shell}>
      <Wordmark className="absolute left-6 top-7 z-20 lg:left-12" />
      <p className="font-mono text-xs uppercase tracking-[0.3em] text-paper/90">{eyebrow}</p>
      <ScreenHeading className="mt-3 whitespace-nowrap text-center font-display text-[clamp(1.75rem,7.5vw,4.5rem)] font-extrabold leading-[0.95] tracking-[-0.03em]">
        {headline}
      </ScreenHeading>
      {tagline && (
        <p className="mt-4 font-hand text-4xl text-mustard" style={{ transform: "rotate(-2deg)" }}>
          {tagline}
        </p>
      )}
      <p id={descId} className="sr-only">
        {describeDisk(disk)}
      </p>

      {/* Decorative: clicking the sleeve opens the disk, but it is not a second control for keyboard or screen-reader users. */}
      <div
        onClick={onOpen}
        className="mt-32 w-full max-w-[460px] cursor-pointer motion-safe:transition-transform motion-safe:duration-500 motion-safe:hover:-translate-y-3"
      >
        <Sleeve
          disk={{
            color: PLASTIC_HEX[plasticFromColors(disk.colors)],
            title: disk.name,
            subtitle: from || undefined,
            labelStyle: labelStyleFromBackend(disk.labelStyle),
            edition: editionFromColors(disk.colors),
          }}
        />
      </div>

      <button
        type="button"
        aria-describedby={descId}
        onClick={onOpen}
        className="mt-12 bg-mustard px-9 py-4 font-display text-2xl font-extrabold text-ink shadow-[5px_5px_0_#2b2118] motion-safe:transition motion-safe:hover:translate-x-[2px] motion-safe:hover:translate-y-[2px] hover:shadow-[3px_3px_0_#2b2118]"
      >
        Open it
      </button>

      <div className="mt-6 flex flex-wrap items-center justify-center gap-x-6 gap-y-3 font-mono text-xs text-paper/85">
        <label className="flex min-h-6 items-center gap-2">
          <input
            type="checkbox"
            checked={playSounds}
            onChange={(event) => onPlaySoundsChange(event.target.checked)}
            className="h-4 w-4 accent-[#e6a92b]"
          />
          Play sounds
        </label>
        <span>{privacyLine}</span>
      </div>
    </Screen>
  );
}
