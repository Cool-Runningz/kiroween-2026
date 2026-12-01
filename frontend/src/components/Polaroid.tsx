import { useState, type CSSProperties, type ReactNode } from "react";
import { openPhotoName } from "../lib/accessibleNames";
import DeskActions, { clampRotation } from "./DeskActions";

interface PolaroidProps {
  /** Static picture area (an SVG scene). Real photos arrive with the desk objects. */
  art: ReactNode;
  caption: string;
  width?: number;
  rotate?: number;
  className?: string;
  style?: CSSProperties;
}

/**
 * Decorative Polaroid. It is not interactive and carries no accessible name of its own,
 * so use it inside an `aria-hidden` container.
 */
export default function Polaroid({ art, caption, width = 200, rotate = 0, className = "", style }: PolaroidProps) {
  return (
    <figure
      className={`relative block bg-white p-2.5 pb-10 text-left text-ink shadow-[0_10px_22px_rgba(0,0,0,.4)] ${className}`}
      style={{ width, transform: `rotate(${rotate}deg)`, ...style }}
    >
      <div className="w-full overflow-hidden bg-[#cfc7b5]" style={{ height: Math.round(width * 0.75) }}>
        {art}
      </div>
      <figcaption className="absolute inset-x-0 bottom-2 text-center font-hand text-xl leading-none">{caption}</figcaption>
    </figure>
  );
}

export interface DeskPolaroidProps {
  fileName: string;
  /** Short-lived preview URL from the API. A placeholder shows while it is missing. */
  previewUrl?: string | null;
  /** Degrees, clamped to -6..6. Supplied by lib/deskLayout. */
  rotate?: number;
  width?: number;
  className?: string;
  style?: CSSProperties;
  onOpen: () => void;
  /** Optional. With no onRemove the Remove button is not rendered. */
  onRemove?: () => void;
  /** Called when the preview image fails to load (for example an expired Preview_URL). */
  onPreviewError?: () => void;
}

/** A photo on the desk. Render inside a `ul`. Open and Remove are separate sibling buttons; photos have no Edit. */
export function DeskPolaroid({ fileName, previewUrl, rotate = 0, width = 215, className = "", style, onOpen, onRemove, onPreviewError }: DeskPolaroidProps) {
  // A URL that failed to load shows the placeholder; a fresh URL gets another try.
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const showImage = Boolean(previewUrl) && previewUrl !== failedUrl;
  return (
    <li className={`group relative pt-10 ${className}`} style={{ width, ...style }}>
      {onRemove ? <DeskActions kind="photo" title={fileName} onRemove={onRemove} /> : null}
      <div style={{ transform: `rotate(${clampRotation(rotate)}deg)` }}>
        <button
          type="button"
          aria-label={openPhotoName(fileName)}
          onClick={onOpen}
          className="relative block w-full bg-white p-2.5 pb-10 text-left text-ink shadow-[0_10px_22px_rgba(0,0,0,.4)] motion-safe:transition motion-safe:hover:-translate-y-1"
        >
          {showImage ? (
            <img
              src={previewUrl ?? undefined}
              alt=""
              onError={() => {
                setFailedUrl(previewUrl ?? null);
                onPreviewError?.();
              }}
              className="h-[161px] w-full bg-[#cfc7b5] object-cover" />
          ) : (
            <span aria-hidden data-testid="polaroid-placeholder" className="flex h-[161px] w-full items-center justify-center bg-[#cfc7b5] font-mono text-xs uppercase tracking-widest text-ink/80">
              [ photo ]
            </span>
          )}
          <span aria-hidden className="absolute inset-x-2 bottom-2 block truncate text-center font-hand text-xl leading-none">{fileName}</span>
        </button>
      </div>
    </li>
  );
}
