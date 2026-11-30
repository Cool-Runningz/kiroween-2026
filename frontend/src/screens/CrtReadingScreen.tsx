import { useCallback, useEffect, useRef, useState } from "react";
import { getDisk, type PublicDisk } from "../api/disks";
import { ApiError } from "../api/client";
import Btn from "../components/Btn";
import Crt from "../components/Crt";
import Floppy from "../components/Floppy";
import MuteToggle from "../components/MuteToggle";
import { playReading } from "../lib/soundEngine";
import Screen, { ScreenHeading } from "../components/Screen";
import { editionFromColors, labelStyleFromBackend, PLASTIC_HEX, plasticFromColors } from "../lib/diskOptions";
import { NETWORK_ERROR } from "../lib/errorMessages";
import { usePrefersReducedMotion } from "../lib/usePrefersReducedMotion";
import { routePaths } from "../router/routes";
import { handleUnauthorized } from "../router/unauthorized";
import { useStore } from "../store";
import type { PublicFile } from "../api/files";

interface CrtReadingScreenProps {
  diskId: string;
  /** "Open the disk": the router (task 10.5) moves on to the Desk. */
  onOpen: () => void;
}

const NO_FILES: PublicFile[] = [];

function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** System text only: counts and fixed phrases, never names, labels or note text. */
function countsLine(files: PublicFile[]): string {
  const count = (type: PublicFile["type"]) => files.filter((f) => f.type === type).length;
  const gap = "\u00a0\u00a0"; // kept visible in HTML
  return `FOUND ${plural(count("photo"), "PHOTO", "PHOTOS")}${gap}${plural(count("note"), "LETTER", "LETTERS")}${gap}${plural(count("link"), "LINK", "LINKS")}`;
}

/**
 * The machine reading the disk. Progress is real: half for the disk record, half
 * for the working files. Reduced motion shows the ready state as soon as the data is
 * here, with no slide, sweep or blinking cursor.
 */
export default function CrtReadingScreen({ diskId, onOpen }: CrtReadingScreenProps) {
  const token = useStore((s) => s.managementToken);
  const loadFiles = useStore((s) => s.loadFiles);
  const filesStatus = useStore((s) => s.filesStatusByDisk[diskId] ?? "idle");
  const filesError = useStore((s) => s.filesErrorByDisk[diskId] ?? null);
  const files = useStore((s) => s.filesByDisk[diskId] ?? NO_FILES);
  const reduced = usePrefersReducedMotion();

  const [disk, setDisk] = useState<PublicDisk | null>(null);
  const [diskError, setDiskError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const actionsRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    setDisk(null);
    setDiskError(null);
    getDisk(diskId, token)
      .then((d) => {
        if (!cancelled) setDisk(d);
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        handleUnauthorized(error);
        setDiskError(error instanceof ApiError ? error.code : NETWORK_ERROR);
      });
    void loadFiles(diskId);
    return () => {
      cancelled = true;
    };
  }, [diskId, token, attempt, loadFiles]);

  const errorCode = diskError ?? (filesStatus === "error" ? filesError ?? NETWORK_ERROR : null);
  const notFound = errorCode === "NOT_FOUND";
  const failed = errorCode !== null && !notFound;
  const ready = errorCode === null && disk !== null && filesStatus === "ready";
  const progress = errorCode === null ? (disk ? 50 : 0) + (filesStatus === "ready" ? 50 : 0) : 0;

  // A retryable error puts focus on "Try again".
  useEffect(() => {
    if (failed) actionsRef.current?.querySelector<HTMLElement>("button")?.focus();
  }, [failed]);

  // The drive whirr plays once when the reading screen appears (silent unless "Open it" started the engine).
  useEffect(() => {
    playReading();
  }, []);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);

  const lines = ["FLOPPYGRAM BIOS 1.44  ·  DRIVE A: OK", "READING DISK ................"];
  if (disk) lines.push("DISK LABEL OK");
  if (ready) lines.push(countsLine(files));

  const heading = notFound ? "no disk here." : failed ? "that didn't work." : ready ? "all there." : "one moment, reading it…";
  const plastic = disk ? PLASTIC_HEX[plasticFromColors(disk.colors)] : undefined;
  const motion = !reduced;

  return (
    <Screen
      title="Reading your disk"
      customHeading
      className="desk-felt relative flex min-h-screen w-full flex-col items-center justify-center overflow-hidden p-6 text-paper"
    >
      <ScreenHeading className="mb-6 font-hand text-4xl text-paper -rotate-2">{heading}</ScreenHeading>

      <div className="relative max-w-full">
        {disk && !errorCode && motion && !ready ? (
          <div
            className="rise absolute left-1/2 top-[-190px] z-10 -translate-x-1/2"
            style={{ filter: "drop-shadow(0 16px 18px rgba(0,0,0,.45))" }}
            aria-hidden="true"
          >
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
        ) : null}
        <Crt
          width={700}
          style={{ maxWidth: "100%" }}
          diskName="DISK A:"
          diskColor={plastic}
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
          <Btn to={routePaths.disks()}>Back to My Disks</Btn>
        ) : failed ? (
          <Btn onClick={retry}>Try again</Btn>
        ) : (
          <Btn onClick={onOpen} disabled={!ready} ariaLabel="Open the disk">
            Open the disk →
          </Btn>
        )}
      </div>
      <p className="mt-4 font-mono text-xs text-paper/80">Nothing is installed. This disk is private to you.</p>
      <MuteToggle className="mt-2 text-paper/90" />
    </Screen>
  );
}
