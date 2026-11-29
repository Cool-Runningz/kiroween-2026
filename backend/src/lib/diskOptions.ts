/**
 * Curated disk colors and label styles. This is the single source of truth;
 * validation.ts imports from here and never hard-codes these values.
 * Names are placeholders until the Phase 4 visual design is chosen.
 */
export const ALLOWED_COLORS = [
  "classic-gray",
  "sunset-orange",
  "midnight-purple",
  "mint-green",
  "cherry-red",
  "ocean-blue",
  "ghost-white",
  "pumpkin",
] as const;

export const ALLOWED_LABEL_STYLES = [
  "handwritten",
  "typewriter",
  "label-maker",
  "neon",
] as const;

export type DiskColor = (typeof ALLOWED_COLORS)[number];
export type LabelStyle = (typeof ALLOWED_LABEL_STYLES)[number];
