import Floppy from "./Floppy";
import { usePrefersReducedMotion } from "../lib/usePrefersReducedMotion";
import type { CuratedLabelStyle } from "../lib/diskOptions";

export interface SleeveDisk {
  color: string;
  title: string;
  subtitle?: string;
  labelStyle?: CuratedLabelStyle;
  ghost?: boolean;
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
 * rises on arrival, and is already risen when reduced motion is set.
 */
export default function Sleeve({ disk }: SleeveProps) {
  const reduced = usePrefersReducedMotion();
  return (
    <div aria-hidden="true" className="relative aspect-[460/250] w-full max-w-[460px]">
      {disk && (
        <div
          className="absolute left-[20.5%] top-[-52%] w-[59%]"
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
              ghost={disk.ghost}
            />
          </div>
        </div>
      )}
      <div
        className="absolute inset-x-0 bottom-0 flex h-[68%] items-end justify-center bg-kraft pb-[4%] shadow-[0_24px_36px_rgba(0,0,0,.45)]"
        style={{ clipPath: "polygon(0 22%, 18% 22%, 24% 0, 76% 0, 82% 22%, 100% 22%, 100% 100%, 0 100%)" }}
      >
        <p className="font-mono text-xs uppercase tracking-[0.25em] text-ink/70">
          {disk ? "Handle with care · 3½\"" : "Nothing in here"}
        </p>
      </div>
    </div>
  );
}
