import { useId } from "react";
import kiroGhostUrl from "../assets/kiro-ghost.svg";
import type { Edition } from "../lib/diskOptions";

// Ported from docs/design/reference/ghostArt.tsx. The ghost is the official Kiro SVG, imported as an asset.
// Nothing in the edition is green. Green belongs to the CRT only.

export const EDITIONS = {
  kiro: {
    name: "Kiro Edition",
    plastic: "#8F46FF",
    chipBg: "#8F46FF",
    chipText: "#ffffff",
    sleeve: "#efe3ff",
    stampBg: "#8F46FF",
  },
} as const;

export const editionName = (e: Edition) => (e === "none" ? "" : EDITIONS[e].name);
export const editionPlastic = (e: Edition, fallback: string) => (e === "none" ? fallback : EDITIONS[e].plastic);

interface StickerProps {
  edition: "kiro";
  size?: number;
  x?: number;
  y?: number;
  className?: string;
}

/** A die-cut Kiro ghost sticker. Standalone it is a normal <svg>; inside another <svg> it is positioned with x and y. */
export function StickerArt({ size = 64, x, y, className }: StickerProps) {
  const id = useId().replace(/:/g, "");
  return (
    <svg
      x={x}
      y={y}
      width={size}
      height={size}
      viewBox="0 0 64 64"
      aria-hidden="true"
      className={className}
      overflow="visible"
    >
      <defs>
        <filter id={`s${id}`} x="-30%" y="-30%" width="160%" height="160%">
          {/* white die-cut border, then a soft drop shadow */}
          <feMorphology in="SourceAlpha" operator="dilate" radius="1.6" result="grow" />
          <feFlood floodColor="#fff" result="white" />
          <feComposite in="white" in2="grow" operator="in" result="border" />
          <feMerge result="cut">
            <feMergeNode in="border" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
          <feDropShadow in="cut" dx="0" dy="1.5" stdDeviation="1.4" floodColor="#000" floodOpacity=".35" />
        </filter>
      </defs>
      <image href={kiroGhostUrl} x="10.5" y="6.2" width="43" height="51.6" filter={`url(#s${id})`} />
    </svg>
  );
}

/** A four-point sparkle, centred on 0,0. */
export const SPARKLE = "M0 -5 Q0 0 5 0 Q0 0 0 5 Q0 0 -5 0 Q0 0 0 -5 Z";

export function EditionChip({ edition, className = "" }: { edition: Edition; className?: string }) {
  if (edition === "none") return null;
  const e = EDITIONS[edition];
  return (
    <span
      className={`inline-flex items-center gap-2 py-1 pl-2 pr-3 font-mono text-xs uppercase tracking-widest ${className}`}
      style={{ background: e.chipBg, color: e.chipText }}
    >
      <StickerArt edition={edition} size={24} />
      {e.name}
    </span>
  );
}
