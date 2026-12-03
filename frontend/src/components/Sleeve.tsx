import Floppy from "./Floppy";
import { usePrefersReducedMotion } from "../lib/usePrefersReducedMotion";
import { EDITIONS, StickerArt } from "./editionArt";
import type { CuratedLabelStyle, Edition } from "../lib/diskOptions";

export interface SleeveDisk {
  color: string;
  title: string;
  subtitle?: string;
  labelStyle?: CuratedLabelStyle;
  edition?: Edition;
}

interface SleeveProps {
  /** Disk rising out of the sleeve. Omit for the empty sleeve. */
  disk?: SleeveDisk;
}

/**
 * Kraft sleeve ported from docs/design/reference/hybrid.tsx (`Sleeve`).
 * Decorative: the surrounding heading and text carry the meaning, so the whole
 * thing is aria-hidden and is not a second "Open" control. Sizes scale with the
 * container (up to 460px wide, same proportions as the reference). The disk
 * rises on arrival and lifts a little on hover, and is already risen when reduced motion is set.
 */
export default function Sleeve({ disk }: SleeveProps) {
  const reduced = usePrefersReducedMotion();
  const ed: Edition = disk?.edition ?? "none";
  return (
    <div aria-hidden="true" className="group relative aspect-[460/250] w-full max-w-[460px]">
      {disk && (
        <div
          className="absolute left-[20.5%] top-[-38%] w-[59%] motion-safe:transition-transform motion-safe:duration-500 motion-safe:group-hover:-translate-y-5"
          style={{ filter: "drop-shadow(0 18px 20px rgba(0,0,0,.45))" }}
        >
          <div className={reduced ? "" : "rise"}>
            <Floppy
              decorative
              size={270}
              className="h-auto w-full"
              color={disk.color}
              title={disk.title}
              subtitle={disk.subtitle}
              labelStyle={disk.labelStyle}
              edition={disk.edition}
            />
          </div>
        </div>
      )}
      <div
        className={`absolute inset-x-0 bottom-0 flex ${disk ? "h-[40%]" : "h-[68%]"} items-end pb-[4%] shadow-[0_24px_36px_rgba(0,0,0,.45)] ${ed === "none" ? "justify-center bg-kraft" : "justify-start pl-[7%]"}`}
        style={{
          ...(ed === "none" ? {} : { background: EDITIONS[ed].sleeve }),
          clipPath: "polygon(0 22%, 18% 22%, 24% 0, 76% 0, 82% 22%, 100% 22%, 100% 100%, 0 100%)",
        }}
      >
        <p className="font-mono text-xs uppercase tracking-[0.25em] text-ink/80">
          {!disk ? "Nothing in here" : ed === "none" ? "Handle with care · 3½\"" : `${EDITIONS[ed].name} · Handle with care`}
        </p>
        {ed !== "none" && (
          <div
            className="absolute bottom-[8%] right-[7%] flex aspect-[56/68] w-[12%] items-center justify-center border-[3px] border-dashed border-white"
            style={{ background: EDITIONS[ed].stampBg, transform: "rotate(5deg)" }}
          >
            <StickerArt edition={ed} size={50} className="h-auto w-4/5" />
          </div>
        )}
      </div>
    </div>
  );
}
