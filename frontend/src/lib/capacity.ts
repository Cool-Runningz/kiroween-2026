/** Pure capacity helpers. Thresholds match the Creator desk frame: 70% mustard, 90% tomato. */

export const TOTAL_MB = 50;
export const WARN_PERCENT = 70;
export const DANGER_PERCENT = 90;
/** "Only about N MB left" is announced when less than this share of the disk remains. */
export const NEAR_FULL_REMAINING_FRACTION = 0.1;

export type CapacityTone = "ok" | "warn" | "danger";

export interface CapacityState {
  /** Whole percent, 0 to 100, for aria-valuenow. */
  percent: number;
  tone: CapacityTone;
  /** "Almost full" from 90%, "Full" at 100%, otherwise null. */
  label: "Almost full" | "Full" | null;
  full: boolean;
  /** True when under about 10% remains and the disk is not full. */
  nearFull: boolean;
  remainingMb: number;
  /** For aria-valuetext. */
  valueText: string;
  /** Live-region sentence, or "" when there is nothing to announce. */
  message: string;
}

export function capacityState(usedMb: number, totalMb: number = TOTAL_MB): CapacityState {
  const total = Number.isFinite(totalMb) && totalMb > 0 ? totalMb : TOTAL_MB;
  const used = Number.isFinite(usedMb) ? Math.min(total, Math.max(0, usedMb)) : 0;
  const ratio = used / total;
  const exact = ratio * 100;
  const percent = Math.round(exact);
  const full = used >= total;
  const tone: CapacityTone = exact >= DANGER_PERCENT ? "danger" : exact >= WARN_PERCENT ? "warn" : "ok";
  const label = full ? "Full" : exact >= DANGER_PERCENT ? "Almost full" : null;
  const remainingMb = total - used;
  // Compare in MB, not as 1 - ratio, to avoid float error at exactly 10% remaining.
  const nearFull = !full && remainingMb < total * NEAR_FULL_REMAINING_FRACTION;
  const base = `${used.toFixed(1)} of ${total} megabytes used`;
  const message = full
    ? "the disk is full. Remove something to add more."
    : nearFull
      ? `only about ${remainingMb.toFixed(1)} MB left.`
      : "";
  return {
    percent,
    tone,
    label,
    full,
    nearFull,
    remainingMb,
    valueText: label ? `${base}, ${label.toLowerCase()}` : base,
    message,
  };
}

export const bytesToMb = (bytes: number): number => bytes / (1024 * 1024);
