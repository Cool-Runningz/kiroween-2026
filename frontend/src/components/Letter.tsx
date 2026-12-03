import type { CSSProperties } from "react";
import { noteTitle, openLetterName } from "../lib/accessibleNames";
import DeskActions, { clampRotation } from "./DeskActions";

export interface LetterProps {
  fileName: string;
  /** Full note text. The title is its first line. */
  text: string;
  /** Degrees, clamped to -6..6. Supplied by lib/deskLayout. */
  rotate?: number;
  width?: number;
  className?: string;
  style?: CSSProperties;
  onOpen: () => void;
  /** Optional. With neither onEdit nor onRemove, no action buttons are rendered. */
  onEdit?: () => void;
  onRemove?: () => void;
}

/** The note's text is up to 10,000 characters. The card only ever shows two lines, so hand the browser a short slice. */
const PREVIEW_CHARS = 240;
export function previewText(text: string): string {
  return text.length > PREVIEW_CHARS ? text.slice(0, PREVIEW_CHARS) : text;
}

/** A note on lined paper. Render inside a `ul`. Open, Edit and Remove are separate sibling buttons. */
export default function Letter({ fileName, text, rotate = 0, width = 300, className = "", style, onOpen, onEdit, onRemove }: LetterProps) {
  const title = noteTitle(text);
  return (
    <li className={`group relative pt-10 ${className}`} style={{ width, ...style }}>
      {onEdit || onRemove ? <DeskActions kind="note" title={title} onEdit={onEdit} onRemove={onRemove} /> : null}
      <div style={{ transform: `rotate(${clampRotation(rotate)}deg)` }}>
        <button
          type="button"
          aria-label={openLetterName(text)}
          onClick={onOpen}
          className="paper-lines relative block w-full bg-paper-2 px-6 py-5 text-left text-ink shadow-[0_8px_18px_rgba(0,0,0,.35)] motion-safe:transition motion-safe:hover:-translate-y-1"
        >
          <span aria-hidden className="block truncate font-mono text-xs uppercase tracking-widest text-ink/70">{fileName}</span>
          <span aria-hidden className="mt-1 block truncate font-hand text-3xl leading-8">{title}</span>
          {/* No `block` here: line-clamp sets its own display, and `block` would turn the clamp off. */}
          <span aria-hidden className="mt-1 line-clamp-2 font-type text-[15px] leading-8 text-ink/80">
            {previewText(text)}
          </span>
        </button>
      </div>
    </li>
  );
}
