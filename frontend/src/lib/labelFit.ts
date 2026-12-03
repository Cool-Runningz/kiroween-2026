/**
 * Fits label text to a pixel width. Measures with a canvas in the label's real font, so narrow fonts
 * (Caveat) show more characters and wide ones (the mono fonts) show fewer. Where canvas text
 * measurement is unavailable (jsdom), it falls back to an average character width per font.
 */
let ctx: CanvasRenderingContext2D | null | undefined;

function context(): CanvasRenderingContext2D | null {
  if (ctx === undefined) {
    try {
      ctx = typeof document === "undefined" ? null : document.createElement("canvas").getContext("2d");
    } catch {
      ctx = null;
    }
  }
  return ctx ?? null;
}

/** Average glyph width as a fraction of font size, for the fallback only. */
function averageEm(family: string): number {
  if (/mono|courier/i.test(family)) return 0.6;
  if (/caveat/i.test(family)) return 0.42;
  return 0.55;
}

export interface FitOptions {
  /** Available width in the same units as `fontSize` (SVG user units). */
  maxWidth: number;
  fontSize: number;
  family: string;
  bold?: boolean;
}

/** Trims the text and, if it does not fit `maxWidth`, shortens it and ends it with an ellipsis. */
export function fitLabel(text: string, { maxWidth, fontSize, family, bold = false }: FitOptions): string {
  const chars = Array.from(text.trim());
  const c = context();
  let width: (s: string) => number;
  if (c) {
    c.font = `${bold ? "700 " : ""}${fontSize}px ${family}`;
    width = (s) => c.measureText(s).width;
  } else {
    const em = averageEm(family) * fontSize;
    width = (s) => Array.from(s).length * em;
  }
  if (width(chars.join("")) <= maxWidth) return chars.join("");
  for (let n = chars.length - 1; n > 1; n--) {
    const candidate = chars.slice(0, n).join("").trimEnd() + "…";
    if (width(candidate) <= maxWidth) return candidate;
  }
  return chars[0] + "…";
}
