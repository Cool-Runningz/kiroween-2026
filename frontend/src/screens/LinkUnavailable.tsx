import { useEffect } from "react";
import Crt from "../components/Crt";
import Screen, { ScreenHeading } from "../components/Screen";
import Sticky from "../components/Sticky";
import { usePrefersReducedMotion } from "../lib/usePrefersReducedMotion";

export type UnavailableReason = "missing" | "off";

interface LinkUnavailableProps {
  /** "off" is the 410 LINK_OFF answer. Every other unavailable result (404, bad link) is "missing". */
  reason: UnavailableReason;
}

const COPY: Record<UnavailableReason, { crt: string; heading: string; explanation: string }> = {
  missing: {
    crt: "NOTHING LIVES AT THIS ADDRESS.",
    heading: "We can't find that floppy.",
    explanation: "Check that the whole link was copied, including the end.",
  },
  off: {
    crt: "THE OWNER TURNED THIS LINK OFF.",
    heading: "This floppy was taken back.",
    explanation: "The person who sent it turned the link off. Ask them for a new one.",
  },
};

const felt = "desk-felt relative flex min-h-screen w-full flex-wrap items-center justify-center gap-x-20 gap-y-10 overflow-hidden px-6 py-12 text-paper";

/**
 * The recipient's dead end (Requirement 11). Shows nothing about any disk: no name, creator or files,
 * and only one generic reason for every 404. There is no retry control; "Make your own floppy" is a
 * full page load of `/`, which also drops the Sharing_Token from memory.
 */
export default function LinkUnavailable({ reason }: LinkUnavailableProps) {
  const reduced = usePrefersReducedMotion();
  const copy = COPY[reason];

  useEffect(() => {
    document.querySelector<HTMLElement>("main h1")?.focus();
  }, []);

  return (
    <Screen title="Link unavailable" customHeading className={felt}>
      <Crt width={440} diskName="NO DISK" inserted={false} screenLabel="Disk reader screen" style={{ width: "min(440px, 100%)" }}>
        <div className="p-2" role="alert">
          <p className="glow text-[30px] leading-[1.15]">A:\ NO DISK FOUND</p>
          <p className="mt-3 text-[22px] text-phos-dim">{copy.crt}</p>
          <p className="glow-amber mt-5 text-[26px] text-[#ffb52e]">
            INSERT DISK_
            {reduced ? null : (
              <span className="blink" aria-hidden="true">
                █
              </span>
            )}
          </p>
        </div>
      </Crt>
      <div className="max-w-md">
        <ScreenHeading className="font-display text-5xl font-extrabold leading-[0.95] tracking-[-0.02em] sm:text-6xl">
          {copy.heading}
        </ScreenHeading>
        <p className="mt-4 text-xl leading-snug text-paper/90">{copy.explanation}</p>
        <div className="mt-8">
          <a
            href="/"
            className="inline-block bg-paper px-6 py-3 font-mono text-xs font-medium uppercase tracking-widest text-ink shadow-[4px_4px_0_#e6a92b]"
          >
            Make your own floppy
          </a>
        </div>
        <div className="mt-10">
          <Sticky rotate={-3} width={230}>
            nothing's wrong with your computer
          </Sticky>
        </div>
      </div>
    </Screen>
  );
}
