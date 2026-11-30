import { useId } from "react";
import { truncateLabel, type CuratedLabelStyle } from "../lib/diskOptions";

interface FloppyProps {
  color?: string;
  title: string;
  subtitle?: string;
  /** Picks the label font. Ignored when `font` is given. */
  labelStyle?: CuratedLabelStyle;
  /** CSS font-family for the label text. Overrides `labelStyle`. */
  font?: string;
  /** Draws the Ghost Edition mark on the label. */
  ghost?: boolean;
  /** Hides this copy from assistive tech (use when text beside it already names the disk). */
  decorative?: boolean;
  className?: string;
  size?: number;
}

// Solid style only. Outline, pixel and glossy variants from the reference are not part of the MVP.
const BODY = "M10 4 H178 L196 22 V196 H10 Z";
const LABEL_PAPER = "#f6ecd9";
const INK = "#2b2118";

/** Label fonts per curated label style (the tokens in index.css, as literal families for SVG text). */
export const LABEL_FONTS: Record<CuratedLabelStyle, string> = {
  plain: "'IBM Plex Mono', ui-monospace, monospace",
  handwritten: "Caveat, cursive",
  typed: "'Courier Prime', 'Courier New', monospace",
  stickers: "Fraunces, Georgia, serif",
};

const TITLE_MAX = 12;
const SUBTITLE_MAX = 16;

export default function Floppy({
  color = "#d8452a",
  title,
  subtitle = "",
  labelStyle = "handwritten",
  font,
  ghost = false,
  decorative = false,
  className = "",
  size = 240,
}: FloppyProps) {
  const id = useId().replace(/:/g, "");
  const family = font ?? LABEL_FONTS[labelStyle];
  const name = [title, subtitle].filter((s) => s.length > 0).join(", ");
  const a11y = decorative
    ? ({ "aria-hidden": true } as const)
    : ({ role: "img", "aria-label": `Floppy disk: ${name}${ghost ? ", Ghost Edition" : ""}` } as const);
  return (
    <svg viewBox="0 0 206 204" width={size} height={size * (204 / 206)} className={className} {...a11y}>
      <defs>
        <linearGradient id={`m${id}`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#d9dde2" />
          <stop offset=".5" stopColor="#fafbfc" />
          <stop offset="1" stopColor="#aab0b8" />
        </linearGradient>
      </defs>
      <path d={BODY} fill={color} stroke="rgba(0,0,0,.25)" strokeWidth="1.5" strokeLinejoin="round" />
      {/* write-protect notch */}
      <rect x="168" y="168" width="14" height="14" rx="2" fill="#111" fillOpacity=".55" />
      {/* shutter */}
      <rect x="54" y="4" width="96" height="62" fill={`url(#m${id})`} stroke="rgba(0,0,0,.3)" strokeWidth="1" />
      <rect x="116" y="14" width="20" height="42" fill="rgba(30,30,40,.8)" />
      {/* label */}
      <rect x="26" y="96" width="152" height="92" rx="3" fill={LABEL_PAPER} stroke="rgba(0,0,0,.12)" strokeWidth="1" />
      <rect x="26" y="96" width="152" height="18" fill={INK} fillOpacity=".9" />
      <text x="34" y="139" fontSize="21" fontWeight="700" fill={INK} fontFamily={family}>
        {truncateLabel(title, TITLE_MAX)}
      </text>
      <text x="34" y="164" fontSize="17" fill={INK} fillOpacity=".8" fontFamily={family}>
        {truncateLabel(subtitle, SUBTITLE_MAX)}
      </text>
      <line x1="34" y1="175" x2="150" y2="175" stroke={INK} strokeOpacity=".35" />
      {ghost && (
        <path
          d="M150 168 v-14 a8 8 0 0 1 16 0 v14 l-3 -3 l-2.5 3 l-2.5 -3 l-2.5 3 l-2.5 -3 z"
          fill="#fff"
          stroke={INK}
          strokeWidth="1.2"
        />
      )}
    </svg>
  );
}
