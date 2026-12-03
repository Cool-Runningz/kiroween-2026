import type { CSSProperties, ReactNode } from "react";

interface CrtProps {
  width?: number;
  /** System text only (counts, status, fixed phrases). Never note text, link labels or file names. */
  children: ReactNode;
  diskColor?: string;
  /** Shown on the drive label under the screen. */
  diskName: string;
  /** "warn" switches the screen text to amber with glow-amber, for any state that is not ready. */
  tone?: "ready" | "warn";
  /**
   * Text equivalent for the live region. Render it only when the status changes (for example
   * "Disk ready"). The region is always mounted so the change is announced.
   */
  status?: string;
  /** Accessible name for the screen group. */
  screenLabel?: string;
  /** False shows an empty drive (no disk in the slot). Default true. */
  inserted?: boolean;
  /** Drawn at the slot and clipped there, so a disk passing through it looks like it goes in. Decoration only. */
  slotOverlay?: ReactNode;
  /** A real control placed under the drive letter and LED, at the right (for example an eject button). It stays in the accessibility tree. */
  driveControl?: ReactNode;
  /** Puts the disk name in the drive row, before the slot, instead of under it. Use with a short name such as "DISK A:". */
  labelInRow?: boolean;
  className?: string;
  style?: CSSProperties;
}

/**
 * The small beige CRT with a floppy drive. The drive slot, LED and scanlines (and the glow, which is a
 * CSS text-shadow) are decoration: the drive row is `aria-hidden` and the scanlines are a pseudo-element.
 * The screen text (`children`) stays exposed. Phosphor green, amber and VT323 are for the screen only.
 * A disk is always shown as inserted for now. All text is at least 12px; drive labels use ink/80.
 */
export default function Crt({
  width = 300,
  children,
  diskColor = "#d8452a",
  diskName,
  tone = "ready",
  status,
  screenLabel = "Disk reader screen",
  inserted = true,
  slotOverlay,
  driveControl,
  labelInRow = false,
  className = "",
  style,
}: CrtProps) {
  const label = "font-mono text-xs uppercase tracking-widest text-ink/80";
  const toneClass = tone === "warn" ? "glow-amber text-[#ffb52e]" : "text-phos";
  return (
    <div className={className} style={{ width, ...style }}>
      <div className="rounded-md bg-beige p-[6%] shadow-[0_20px_34px_rgba(0,0,0,.5)]">
        {/* min-height only, so the screen grows with its text at any zoom or text size */}
        <div
          role="group"
          aria-label={screenLabel}
          className={`scan overflow-hidden rounded-[10px] bg-crt-bg p-[6%] font-crt text-xl ${toneClass} shadow-[inset_0_0_26px_rgba(0,0,0,.9)]`}
          style={{ minHeight: width * 0.55 }}
        >
          {children}
        </div>
        <div role="status" className="sr-only">
          {status}
        </div>
        <div className="mt-3 flex items-center gap-3">
          {labelInRow ? <p className={`shrink-0 ${label}`}>{diskName}</p> : null}
          <div aria-hidden="true" className="relative h-3 flex-1 rounded-sm bg-black">
            {inserted ? (
              <span data-disk-in-drive="" className="absolute inset-y-[3px] left-1/2 w-3/4 -translate-x-1/2 rounded-[1px]" style={{ background: diskColor }} />
            ) : null}
            {slotOverlay ? (
              <div className="pointer-events-none absolute inset-x-0 top-1/2 z-10 h-[240px] overflow-hidden">
                <div className="absolute left-1/2 top-0 -translate-x-1/2">{slotOverlay}</div>
              </div>
            ) : null}
          </div>
          <span aria-hidden="true" className={label}>
            A:
          </span>
          <span aria-hidden="true" className="h-2 w-2 rounded-full bg-tomato shadow-[0_0_6px_#d8452a]" />
        </div>
        {!labelInRow || driveControl ? (
          <div className={`mt-1 flex items-center gap-3 ${labelInRow ? "justify-end" : "justify-between"}`}>
            {labelInRow ? null : <p className={label}>{diskName}</p>}
            {driveControl}
          </div>
        ) : null}
      </div>
      <div className="mx-auto h-3 w-3/4 rounded-b-md bg-[#cfc3a6] shadow-[0_8px_10px_rgba(0,0,0,.4)]" aria-hidden="true" />
    </div>
  );
}
