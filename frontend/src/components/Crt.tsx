import type { CSSProperties, ReactNode } from "react";

interface CrtProps {
  width?: number;
  children: ReactNode;
  diskColor?: string;
  diskName: string;
  className?: string;
  style?: CSSProperties;
}

/**
 * The small beige CRT with a floppy drive. The drive slot, LED and scanlines are decoration
 * and are hidden from assistive tech; the screen text (`children`) stays exposed.
 * Phosphor green is for the screen only. A disk is always shown as inserted for now.
 */
export default function Crt({ width = 300, children, diskColor = "#d8452a", diskName, className = "", style }: CrtProps) {
  return (
    <div className={className} style={{ width, ...style }}>
      <div className="rounded-md bg-beige p-[6%] shadow-[0_20px_34px_rgba(0,0,0,.5)]">
        <div
          className="scan overflow-hidden rounded-[10px] bg-crt-bg p-[6%] font-crt text-phos shadow-[inset_0_0_26px_rgba(0,0,0,.9)]"
          style={{ minHeight: width * 0.55 }}
        >
          {children}
        </div>
        <div className="mt-3 flex items-center gap-3" aria-hidden="true">
          <div className="relative h-3 flex-1 rounded-sm bg-black">
            <span className="absolute -top-1 left-1/2 h-2 w-3/4 -translate-x-1/2 rounded-t-sm" style={{ background: diskColor }} />
          </div>
          <span className="font-mono text-xs uppercase tracking-widest text-ink/70">A:</span>
          <span className="h-2 w-2 rounded-full bg-tomato shadow-[0_0_6px_#d8452a]" />
        </div>
        <p className="mt-1 font-mono text-xs uppercase tracking-widest text-ink/70">{diskName}</p>
      </div>
      <div className="mx-auto h-3 w-3/4 rounded-b-md bg-[#cfc3a6] shadow-[0_8px_10px_rgba(0,0,0,.4)]" aria-hidden="true" />
    </div>
  );
}
