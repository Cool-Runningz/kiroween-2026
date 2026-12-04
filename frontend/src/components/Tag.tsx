import type { CSSProperties, ReactNode } from "react";
import { openLinkName } from "../lib/accessibleNames";
import { hostOf, isNavigableUrl } from "../lib/links";
import LinkStatusIcon from "./LinkStatusIcon";
import DeskActions, { clampRotation } from "./DeskActions";

export interface TagProps {
  label: string;
  url: string;
  /** Degrees, clamped to -6..6. Supplied by lib/deskLayout. */
  rotate?: number;
  width?: number;
  className?: string;
  style?: CSSProperties;
  /** Optional. With neither onEdit nor onRemove, no action buttons are rendered. */
  onEdit?: () => void;
  onRemove?: () => void;
  /** Optional extra control (for example "Copy link"), rendered inside the item after the tag. */
  extra?: ReactNode;
}

const FACE = "relative block w-full px-5 pb-5 pt-10 text-left text-ink";
/** Grows with the label: at least 230px, at most 300px, and never wider than its desk zone. */
const FLEX_WIDTH: CSSProperties = { width: "fit-content", minWidth: "min(100%, 230px)", maxWidth: "min(100%, 300px)" };
const SHADOW = { filter: "drop-shadow(0 8px 8px rgba(0,0,0,.4))" };

/**
 * A luggage tag. The Open control is a real anchor, rendered only for http(s) URLs, so a
 * bad URL shows the tag without a link. Edit and Remove are sibling buttons.
 */
export default function Tag({ label, url, rotate = 0, width, className = "", style, onEdit, onRemove, extra }: TagProps) {
  const navigable = isNavigableUrl(url);
  const host = hostOf(url);
  const face = (
    <>
      <span aria-hidden className="absolute inset-0 bg-[#e9d2a2]" style={{ clipPath: "polygon(18% 0,82% 0,100% 18%,100% 100%,0 100%,0 18%)" }} />
      <span aria-hidden className="absolute left-1/2 top-3 h-3 w-3 -translate-x-1/2 rounded-full bg-felt-dark" />
      <span aria-hidden={navigable ? true : undefined} className="relative block break-words font-hand text-3xl leading-7">{label}</span>
      <span aria-hidden={navigable ? true : undefined} className="relative mt-2 block truncate font-mono text-xs uppercase tracking-widest text-ink/70">
        <span className="flex items-center gap-1.5">
          <LinkStatusIcon on className="text-ink/70" />
          <span className="truncate">{host}</span>
        </span>
      </span>
      {navigable ? (
        <span aria-hidden className="relative mt-3 flex items-center justify-between border-t border-dashed border-ink/40 pt-2 font-mono text-xs uppercase tracking-widest text-ink/70 motion-safe:transition-colors group-hover:text-ink group-focus-within:text-ink">
          <span>Open link</span>
          <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="square" className="motion-safe:transition-transform motion-safe:group-hover:-translate-y-0.5 motion-safe:group-hover:translate-x-0.5">
            <path d="M6 3H3v10h10v-3M9 2h5v5M14 2L7.5 8.5" />
          </svg>
        </span>
      ) : null}
    </>
  );
  return (
    <li className={`group relative pt-10 ${className}`} style={width ? { width, ...style } : { ...FLEX_WIDTH, ...style }}>
      {onEdit || onRemove ? <DeskActions kind="link" title={label} onEdit={onEdit} onRemove={onRemove} /> : null}
      <div style={{ transform: `rotate(${clampRotation(rotate)}deg)` }}>
        {navigable ? (
          <a
            href={url.trim()}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={openLinkName(label, host)}
            className={`${FACE} motion-safe:transition motion-safe:hover:-translate-y-1`}
            style={SHADOW}
          >
            {face}
          </a>
        ) : (
          <div className={FACE} style={SHADOW}>{face}</div>
        )}
      </div>
      {extra ?? null}
    </li>
  );
}
