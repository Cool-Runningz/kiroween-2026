// Curated disk options and their translation to the words the Backend accepts (OD 7, Option A).
// The Backend values are duplicated from backend/src/lib/diskOptions.ts on purpose:
// frontend and backend are separate packages. Keep both lists in step by hand.

export const CURATED_COLORS = ["tomato", "blue", "mustard", "black", "green", "kiro"] as const;
export const CURATED_LABEL_STYLES = ["plain", "handwritten", "typed", "stickers"] as const;

export type CuratedColor = (typeof CURATED_COLORS)[number];
export type CuratedLabelStyle = (typeof CURATED_LABEL_STYLES)[number];

export const BACKEND_COLORS = [
  "classic-gray",
  "sunset-orange",
  "midnight-purple",
  "mint-green",
  "cherry-red",
  "ocean-blue",
  "ghost-white",
  "pumpkin",
] as const;
export const BACKEND_LABEL_STYLES = ["handwritten", "typewriter", "label-maker", "neon"] as const;

export type BackendColor = (typeof BACKEND_COLORS)[number];
export type BackendLabelStyle = (typeof BACKEND_LABEL_STYLES)[number];

export type Edition = "none" | "kiro";

/** Older disks stored this word to mark Kiro Edition. It still reads as the kiro plastic; it is never written. */
export const LEGACY_KIRO_MARKER: BackendColor = "ghost-white";

export const COLOR_TO_BACKEND: Record<CuratedColor, BackendColor> = {
  tomato: "cherry-red",
  blue: "ocean-blue",
  mustard: "sunset-orange",
  black: "midnight-purple",
  green: "mint-green",
  kiro: "pumpkin",
};

export const LABEL_STYLE_TO_BACKEND: Record<CuratedLabelStyle, BackendLabelStyle> = {
  plain: "label-maker",
  handwritten: "handwritten",
  typed: "typewriter",
  stickers: "neon",
};

/** Plastic hex values from the design's PLASTIC list (shared/hybrid.tsx), for drawing `Floppy`. */
export const PLASTIC_HEX: Record<CuratedColor, string> = {
  tomato: "#d8452a",
  blue: "#2f6fdb",
  mustard: "#e6a92b",
  black: "#2b2118",
  green: "#3d9a5c",
  kiro: "#8F46FF",
};

/** Swatch names, used for the editor swatches and any spoken or written plastic name. */
export const COLOR_LABELS: Record<CuratedColor, string> = {
  tomato: "Tomato",
  blue: "Blue",
  mustard: "Mustard",
  black: "Black",
  green: "Green",
  kiro: "Kiro purple",
};

const BACKEND_TO_COLOR = Object.fromEntries(
  CURATED_COLORS.map((c) => [COLOR_TO_BACKEND[c], c]),
) as Partial<Record<string, CuratedColor>>;

const BACKEND_TO_LABEL_STYLE = Object.fromEntries(
  CURATED_LABEL_STYLES.map((s) => [LABEL_STYLE_TO_BACKEND[s], s]),
) as Partial<Record<string, CuratedLabelStyle>>;

/** Used when a stored value has no curated equivalent (for example `classic-gray`). */
export const DEFAULT_COLOR: CuratedColor = "tomato";
export const DEFAULT_LABEL_STYLE: CuratedLabelStyle = "handwritten";

export function toBackendColor(color: CuratedColor): BackendColor {
  return COLOR_TO_BACKEND[color];
}

export function toBackendLabelStyle(style: CuratedLabelStyle): BackendLabelStyle {
  return LABEL_STYLE_TO_BACKEND[style];
}

/** Backend `colors` array: only the plastic. The Kiro Edition follows from the kiro plastic. */
export function buildColors(plastic: CuratedColor): BackendColor[] {
  return [toBackendColor(plastic)];
}

/** Any stored `colors` array containing the legacy `ghost-white` marker reads as kiro. */
export function plasticFromColors(colors: readonly string[]): CuratedColor {
  if (colors.includes(LEGACY_KIRO_MARKER)) return "kiro";
  const first = colors[0];
  return (first !== undefined && BACKEND_TO_COLOR[first]) || DEFAULT_COLOR;
}

export function editionOf(plastic: CuratedColor): Edition {
  return plastic === "kiro" ? "kiro" : "none";
}

export function editionFromColors(colors: readonly string[]): Edition {
  return editionOf(plasticFromColors(colors));
}

export function labelStyleFromBackend(style: string): CuratedLabelStyle {
  return BACKEND_TO_LABEL_STYLE[style] ?? DEFAULT_LABEL_STYLE;
}

/** Shortens a disk name to fit the label (about 12 characters visible), ending in an ellipsis. */
export function truncateLabel(name: string, max = 12): string {
  const chars = Array.from(name.trim());
  if (chars.length <= max) return chars.join("");
  return chars.slice(0, Math.max(1, max - 1)).join("").trimEnd() + "…";
}
