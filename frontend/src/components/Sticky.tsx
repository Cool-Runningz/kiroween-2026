import type { CSSProperties, ReactNode } from "react";

interface StickyProps {
  children: ReactNode;
  width?: number;
  rotate?: number;
  className?: string;
  style?: CSSProperties;
}

/** A sticky note. Short Caveat text only. */
export default function Sticky({ children, width = 210, rotate = 0, className = "", style }: StickyProps) {
  return (
    <div
      className={`bg-[#f7e27a] p-4 font-hand text-2xl leading-6 text-ink shadow-[0_8px_16px_rgba(0,0,0,.35)] ${className}`}
      style={{ width, transform: `rotate(${rotate}deg)`, ...style }}
    >
      {children}
    </div>
  );
}
