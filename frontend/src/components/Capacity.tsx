import { capacityState, formatUsed, TOTAL_MB } from "../lib/capacity";
import LiveRegion from "./LiveRegion";

export interface CapacityProps {
  usedMb: number;
  totalMb?: number;
  /** `light` for paper surfaces, `dark` for felt, walnut and slate. */
  tone?: "light" | "dark";
  className?: string;
}

const BLOCKS = 25;

/**
 * 25-block disk space meter (ported from the Creator desk frame's Meter).
 * Mustard from 70%, tomato from 90%. State is also written as text ("Almost full",
 * "Full") and the used/total figures, so color is never the only signal.
 * The role="status" region is always mounted and only its text changes, which is
 * what makes screen readers announce "only about N MB left" and "the disk is full".
 */
export default function Capacity({ usedMb, totalMb = TOTAL_MB, tone = "light", className = "" }: CapacityProps) {
  const state = capacityState(usedMb, totalMb);
  const total = Number.isFinite(totalMb) && totalMb > 0 ? totalMb : TOTAL_MB;
  const used = Math.min(total, Math.max(0, Number.isFinite(usedMb) ? usedMb : 0));
  const filled = Math.round((state.percent / 100) * BLOCKS);
  const dark = tone === "dark";
  const fill =
    state.tone === "danger" ? "bg-tomato" : state.tone === "warn" ? "bg-mustard" : dark ? "bg-paper" : "bg-ink";
  const off = dark ? "bg-paper/20" : "bg-ink/15";
  const text = dark ? "text-paper/80" : "text-ink/70";
  return (
    <div className={className}>
      <div
        role="progressbar"
        aria-label="Disk space used"
        aria-valuenow={state.percent}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuetext={state.valueText}
        className="flex h-3 gap-[2px]"
      >
        {Array.from({ length: BLOCKS }).map((_, i) => (
          <span key={i} aria-hidden="true" className={`flex-1 ${i < filled ? fill : off}`} />
        ))}
      </div>
      <p className={`mt-1.5 flex justify-between font-mono text-xs uppercase tracking-widest ${text}`}>
        <span>
          {used >= 0.1 ? used.toFixed(1) : formatUsed(used)} / {total} MB
        </span>
        {state.label ? <span>{state.label}</span> : null}
      </p>
      <LiveRegion message={state.message} visible className={`mt-2 font-mono text-xs leading-5 ${text}`} />
    </div>
  );
}
