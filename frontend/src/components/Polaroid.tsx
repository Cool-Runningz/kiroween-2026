import type { CSSProperties, ReactNode } from "react";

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
