import { useEffect, useId, useState } from "react";
import { type CuratedLabelStyle, type Edition } from "../lib/diskOptions";
import { fitLabelLines } from "../lib/labelFit";
import { SPARKLE, StickerArt, editionName, editionPlastic } from "./editionArt";

interface FloppyProps {
  color?: string;
  title: string;
  subtitle?: string;
  /** Picks the label font. Ignored when `font` is given. */
  labelStyle?: CuratedLabelStyle;
  /** CSS font-family for the label text. Overrides `labelStyle`. */
  font?: string;
  /** Kiro Edition: Kiro purple plastic, die-cut ghost sticker, sparkles and a label line. */
  edition?: Edition;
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
};

// Text starts at x=34 and the label ends at x=186, so about 140 units fit with a small right margin.
const TEXT_WIDTH = 140;
const TITLE_SIZE = 21;
const SUBTITLE_SIZE = 17;
/** A long title wraps to two lines, shrinking from this size to the minimum before it is cut. */
const TITLE_TWO_LINE_SIZE = 19;
const TITLE_MIN_SIZE = 15;
const SUBTITLE_MIN_SIZE = 14;
const SUBTITLE_MIN_SIZE_UNDER_TWO_LINES = 13;
const SUBTITLE_SIZE_UNDER_TWO_LINES = 15;

/** Bumps once the label font has loaded, so the first measurement is not made with a fallback font. */
function useFontLoaded(family: string): number {
  const [version, setVersion] = useState(0);
  useEffect(() => {
    let live = true;
    const fonts = typeof document === "undefined" ? undefined : document.fonts;
    if (!fonts?.load) return;
    void Promise.all([fonts.load(`700 ${TITLE_SIZE}px ${family}`), fonts.load(`${SUBTITLE_SIZE}px ${family}`)])
      .then(() => live && setVersion((v) => v + 1))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [family]);
  return version;
}

export default function Floppy({
  color = "#d8452a",
  title,
  subtitle = "",
  labelStyle = "handwritten",
  font,
  edition = "none",
  decorative = false,
  className = "",
  size = 240,
}: FloppyProps) {
  const id = useId().replace(/:/g, "");
  const family = font ?? LABEL_FONTS[labelStyle];
  useFontLoaded(family); // re-measure when the font arrives
  const oneLine = fitLabelLines(title, { maxWidth: TEXT_WIDTH, fontSize: TITLE_SIZE, minFontSize: TITLE_SIZE, maxLines: 1, family, bold: true });
  const fitsOneLine = oneLine.lines.length <= 1 && !oneLine.lines[0]?.endsWith("…");
  const titleFit = fitsOneLine
    ? oneLine
    : fitLabelLines(title, { maxWidth: TEXT_WIDTH, fontSize: TITLE_TWO_LINE_SIZE, minFontSize: TITLE_MIN_SIZE, maxLines: 2, family, bold: true });
  const twoLines = titleFit.lines.length > 1;
  const subtitleFit = fitLabelLines(subtitle, {
    maxWidth: TEXT_WIDTH,
    fontSize: twoLines ? SUBTITLE_SIZE_UNDER_TWO_LINES : SUBTITLE_SIZE,
    minFontSize: twoLines ? SUBTITLE_MIN_SIZE_UNDER_TWO_LINES : SUBTITLE_MIN_SIZE,
    maxLines: 1,
    family,
  });
  const titleY = twoLines ? 130 : 139;
  const subtitleY = twoLines ? 168 : 164;
  const ruleY = twoLines ? 177 : 175;
  const name = [title, subtitle].filter((s) => s.length > 0).join(", ");
  const a11y = decorative
    ? ({ "aria-hidden": true } as const)
    : ({ role: "img", "aria-label": `Floppy disk: ${name}${edition !== "none" ? `, ${editionName(edition)}` : ""}` } as const);
  return (
    <svg viewBox="0 0 206 204" width={size} height={size * (204 / 206)} className={className} {...a11y}>
      <defs>
        <linearGradient id={`m${id}`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#d9dde2" />
          <stop offset=".5" stopColor="#fafbfc" />
          <stop offset="1" stopColor="#aab0b8" />
        </linearGradient>
      </defs>
      <path d={BODY} fill={editionPlastic(edition, color)} stroke="rgba(0,0,0,.25)" strokeWidth="1.5" strokeLinejoin="round" />
      {edition !== "none" && (
        <g fill="#fff" aria-hidden="true">
          <path d={SPARKLE} transform="translate(30 30) scale(1.5)" />
          <path d={SPARKLE} transform="translate(41 76) scale(1)" />
          <path d={SPARKLE} transform="translate(187 44) scale(.9)" />
        </g>
      )}
      {/* write-protect notch */}
      <rect x="168" y="168" width="14" height="14" rx="2" fill="#111" fillOpacity=".55" />
      {/* shutter */}
      <rect x="54" y="4" width="96" height="62" fill={`url(#m${id})`} stroke="rgba(0,0,0,.3)" strokeWidth="1" />
      <rect x="116" y="14" width="20" height="42" fill="rgba(30,30,40,.8)" />
      {/* label */}
      <rect x="22" y="96" width="164" height="92" rx="3" fill={LABEL_PAPER} stroke="rgba(0,0,0,.12)" strokeWidth="1" />
      <rect x="22" y="96" width="164" height="18" fill={INK} fillOpacity=".9" />
      {edition !== "none" && (
        <text x="34" y="108" fontSize="9" letterSpacing="1.6" fill="#f6ecd9" fontFamily="'IBM Plex Mono', ui-monospace, monospace">
          {editionName(edition).toUpperCase()}
        </text>
      )}
      <text x="34" y={titleY} fontSize={titleFit.fontSize} fontWeight="700" fill={INK} fontFamily={family}>
        {titleFit.lines.map((line, i) => (
          <tspan key={i} x="34" dy={i === 0 ? 0 : titleFit.fontSize + 1}>
            {line}
          </tspan>
        ))}
      </text>
      <text x="34" y={subtitleY} fontSize={subtitleFit.fontSize} fill={INK} fillOpacity=".8" fontFamily={family}>
        {subtitleFit.lines[0] ?? ""}
      </text>
      <line x1="34" y1={ruleY} x2="150" y2={ruleY} stroke={INK} strokeOpacity=".35" />
      {edition !== "none" && (
        <g transform="rotate(8 157 79)">
          <StickerArt edition={edition} x={128} y={50} size={58} />
        </g>
      )}
    </svg>
  );
}
