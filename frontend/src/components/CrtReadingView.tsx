import { useEffect, useRef, useState, type ReactNode } from "react";
import type { PublicDisk } from "../api/disks";
import Btn from "./Btn";
import Crt from "./Crt";
import Floppy from "./Floppy";
import Screen, { ScreenHeading } from "./Screen";
import { editionFromColors, labelStyleFromBackend, PLASTIC_HEX, plasticFromColors } from "../lib/diskOptions";
// import { playReading } from "../lib/soundEngine"; // disabled with the whirr effect below (task 5.6 listening test)
import { usePrefersReducedMotion } from "../lib/usePrefersReducedMotion";

export interface CrtCounts {
  photos: number;
  letters: number;
  links: number;
}

/** The drive stays empty until the disk-insert sound lands, then shows the disk. Tune to the clip. */
export const DRIVE_INSERT_MS = 1700;
export type CrtReadingState = "reading" | "ready" | "notFound" | "error";

export interface CrtReadingViewProps {
  /** The disk being read; its floppy slides into the drive slot first. Null until it is known. */
  disk: Pick<PublicDisk, "name" | "creatorLabel" | "colors" | "labelStyle"> | null;
  /** Item counts for the "FOUND ..." line. Null until known. */
  counts: CrtCounts | null;
  state: CrtReadingState;
  /** 0 to 100 while reading. */
  progress: number;
  /** Extra log lines, shown after the "READING DISK" line. */
  extraLines?: string[];
  /** Replaces the default "READING DISK ..." line (the recipient adds the disk name here). */
  readingLine?: string;
  /** When true, an empty disk logs "FOUND 0 ITEMS" instead of the three zero counts. */
  zeroAsItems?: boolean;
  /** The eject button under the drive letter: goes back to the "Open it" screen. Omit to hide the button. */
  onEject?: () => void;
  /** "View items": called when the person presses the button, which is enabled once the disk is in the drive and ready. */
  onOpen: () => void;
  onRetry: () => void;
  /** The action shown in the "not found" state (a link or button). */
  notFoundAction: ReactNode;
}

function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** System text only: counts and fixed phrases. */
function countsLine({ photos, letters, links }: CrtCounts, zeroAsItems: boolean): string {
  if (zeroAsItems && photos + letters + links === 0) return "FOUND 0 ITEMS";
  const gap = "\u00a0\u00a0"; // kept visible in HTML
  return `FOUND ${plural(photos, "PHOTO", "PHOTOS")}${gap}${plural(letters, "LETTER", "LETTERS")}${gap}${plural(links, "LINK", "LINKS")}`;
}

/**
 * The machine reading the disk, as a presentational view. The caller owns loading and
 * supplies the text; reduced motion shows the ready state with no slide, sweep or cursor.
 */
export default function CrtReadingView({
  disk,
  counts,
  state,
  progress,
  extraLines = [],
  readingLine = "READING DISK ................",
  zeroAsItems = false,
  onEject,
  onOpen,
  onRetry,
  notFoundAction,
}: CrtReadingViewProps) {
  const reduced = usePrefersReducedMotion();
  const actionsRef = useRef<HTMLDivElement>(null);
  const notFound = state === "notFound";
  const failed = state === "error";
  // "Ready" waits for the disk to be in the drive, so the screen never says DISK READY with an empty drive.
  const [inDrive, setInDrive] = useState(false);
  const ready = state === "ready" && inDrive;
  const errorCode = notFound || failed;

  // The drive starts empty and takes the disk when the insert sound reaches its clunk.
  useEffect(() => {
    const timer = window.setTimeout(() => setInDrive(true), DRIVE_INSERT_MS);
    return () => window.clearTimeout(timer);
  }, []);
  // A retryable error puts focus on "Try again".
  useEffect(() => {
    if (failed) actionsRef.current?.querySelector<HTMLElement>("button")?.focus();
  }, [failed]);

  // TEMPORARILY DISABLED for the user's listening test (task 5.6): the synthesized drive whirr overlapped
  // inserting-disc.mp3 after "Open it". reading-disk.mp3 (being trimmed by the user) will replace it.
  // To turn it back on: uncomment this effect and the `playReading` import above.
  // useEffect(() => {
  //   playReading();
  // }, []);

  const lines = ["FLOPPYGRAM BIOS 1.44  ·  DRIVE A: OK", readingLine, ...extraLines];
  if (ready && counts) lines.push(countsLine(counts, zeroAsItems));

  const heading = notFound ? "no floppy here." : failed ? "that didn't work." : ready ? "all there." : "one moment, reading it…";
  const plastic = disk ? PLASTIC_HEX[plasticFromColors(disk.colors)] : undefined;
  const motion = !reduced;

  return (
    <Screen
      title="Reading your floppy"
      customHeading
      className="desk-felt relative flex min-h-screen w-full flex-col items-center justify-center overflow-hidden p-6 text-paper"
    >
      <ScreenHeading className="mb-6 font-hand text-4xl text-paper -rotate-2">{heading}</ScreenHeading>

      <div className="relative max-w-full">
        <Crt
          width={700}
          style={{ maxWidth: "100%" }}
          diskName="DISK A:"
          labelInRow
          diskColor={plastic}
          inserted={inDrive && !errorCode}
          slotOverlay={
            disk && !errorCode && motion && !inDrive ? (
              <div className="insert-disk" style={{ filter: "drop-shadow(0 12px 14px rgba(0,0,0,.45))" }}>
                <Floppy
                  decorative
                  size={220}
                  color={plastic}
                  title={disk.name}
                  subtitle={disk.creatorLabel ? `for ${disk.creatorLabel}` : ""}
                  labelStyle={labelStyleFromBackend(disk.labelStyle)}
                  edition={editionFromColors(disk.colors)}
                />
              </div>
            ) : null
          }
          driveControl={
            onEject && !errorCode ? (
              <div className="on-paper">
                <button
                  type="button"
                  onClick={onEject}
                  aria-label="Eject floppy"
                  title="Eject floppy"
                  className="flex min-h-11 min-w-11 items-center justify-center border-2 border-[#7a6c4f] bg-[#d3c7a6] px-2 text-ink shadow-[3px_3px_0_#7a6c4f] motion-safe:transition-[box-shadow,transform] motion-safe:hover:translate-x-[1px] motion-safe:hover:translate-y-[1px] hover:bg-[#c9bc98] hover:shadow-[2px_2px_0_#7a6c4f]"
                >
                  <svg viewBox="0 0 16 16" width="16" height="16" fill="currentColor" aria-hidden="true">
                    <path d="M8 2 L14.5 9 H1.5 Z" />
                    <rect x="1.5" y="11" width="13" height="3" />
                  </svg>
                </button>
              </div>
            ) : null
          }
          tone={errorCode ? "warn" : "ready"}
          status={ready ? "Disk ready" : undefined}
          screenLabel="Disk reader screen"
        >
          <div className="p-2">
            {notFound ? (
              <>
                <p className="glow-amber text-4xl text-[#ffb52e]">NO DISK FOUND</p>
                <p className="mt-4 text-2xl">This disk isn't here anymore, or the link is wrong.</p>
              </>
            ) : failed ? (
              <>
                <p className="glow-amber text-4xl text-[#ffb52e]">READ ERROR</p>
                <p className="mt-4 text-2xl">The disk could not be read. Check your connection and try again.</p>
              </>
            ) : (
              <>
                <ul className="glow text-[27px] leading-[1.15]">
                  {lines.map((l) => (
                    <li key={l}>{l}</li>
                  ))}
                </ul>
                <div
                  role="progressbar"
                  aria-label="Reading disk"
                  aria-valuenow={ready ? 100 : progress}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  className="mt-4 h-4 border border-phos-dim p-[2px]"
                >
                  <div
                    className={`h-full bg-phos ${motion ? "transition-[width] duration-500" : ""}`}
                    style={{ width: `${ready ? 100 : progress}%` }}
                  />
                </div>
                <p className={`mt-4 text-4xl ${ready ? "glow-amber text-[#ffb52e]" : "glow text-phos"}`}>
                  {ready ? "DISK READY." : "READING"}
                  {motion ? <span className="blink" aria-hidden="true">█</span> : null}
                </p>
              </>
            )}
          </div>
        </Crt>
      </div>

      <div ref={actionsRef} className="mt-14">
        {notFound ? (
          notFoundAction
        ) : failed ? (
          <Btn onClick={onRetry}>Try again</Btn>
        ) : (
          <Btn onClick={onOpen} disabled={!ready} ariaLabel="View items">
            View items →
          </Btn>
        )}
      </div>
    </Screen>
  );
}
