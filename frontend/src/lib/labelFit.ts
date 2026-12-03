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

function measurer({ fontSize, family, bold = false }: { fontSize: number; family: string; bold?: boolean }): (s: string) => number {
  const c = context();
  if (c) {
    c.font = `${bold ? "700 " : ""}${fontSize}px ${family}`;
    return (s) => c.measureText(s).width;
  }
  const em = averageEm(family) * fontSize;
  return (s) => Array.from(s).length * em;
}

/** Trims the text and, if it does not fit `maxWidth`, shortens it and ends it with
 *  an ellipsis. */
export function fitLabel(text: string, { maxWidth, fontSize, family, bold = false }: FitOptions): string {
  const chars = Array.from(text.trim());
  const width = measurer({ fontSize, family, bold });
  if (width(chars.join("")) <= maxWidth) return chars.join("");
  for (let n = chars.length - 1; n > 1; n--) {
    const candidate = chars.slice(0, n).join("").trimEnd() + "…";
    if (width(candidate) <= maxWidth) return candidate;
  }
  return chars[0] + "…";
}

export interface FitLinesOptions {
  maxWidth: number;
  family: string;
  bold?: boolean;
  /** Largest size to try, in SVG user units. */
  fontSize: number;
  /** Smallest size allowed before the text is cut with an ellipsis. */
  minFontSize: number;
  maxLines: number;
}

export interface FitLinesResult {
  lines: string[];
  fontSize: number;
}

/** Greedy word wrap. Words wider than the line are split by character. Returns null past `maxLines`. */
function wrap(text: string, maxWidth: number, maxLines: number, width: (s: string) => number): string[] | null {
  const lines: string[] = [];
  let line = "";
  const push = () => {
    lines.push(line);
    line = "";
  };
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const tryLine = line ? `${line} ${word}` : word;
    if (width(tryLine) <= maxWidth) {
      line = tryLine;
      continue;
    }
    if (line) push();
    let rest = Array.from(word);
    while (width(rest.join("")) > maxWidth) {
      let n = rest.length - 1;
      while (n > 1 && width(rest.slice(0, n).join("")) > maxWidth) n--;
      line = rest.slice(0, n).join("");
      push();
      rest = rest.slice(n);
    }
    line = rest.join("");
  }
  if (line) push();
  return lines.length <= maxLines ? lines : null;
}

/**
 * Fits label text in at most `maxLines` lines. Tries the largest size on one line first, then
 * wraps and shrinks step by step down to `minFontSize`. If it still does not fit, it keeps the
 * smallest size and ends the last line with an ellipsis.
 */
export function fitLabelLines(text: string, opts: FitLinesOptions): FitLinesResult {
  const clean = text.trim().replace(/\s+/g, " ");
  if (!clean) return { lines: [], fontSize: opts.fontSize };
  for (let size = opts.fontSize; size >= opts.minFontSize; size--) {
    const width = measurer({ fontSize: size, family: opts.family, bold: opts.bold });
    const lines = wrap(clean, opts.maxWidth, opts.maxLines, width);
    if (lines) return { lines, fontSize: size };
  }
  const size = opts.minFontSize;
  const width = measurer({ fontSize: size, family: opts.family, bold: opts.bold });
  const all = wrap(clean, opts.maxWidth, Number.MAX_SAFE_INTEGER, width) ?? [clean];
  const kept = all.slice(0, opts.maxLines);
  const last = fitLabel(`${kept[kept.length - 1]!} ${all.slice(opts.maxLines).join(" ")}`.trim() + "…", {
    maxWidth: opts.maxWidth,
    fontSize: size,
    family: opts.family,
    bold: opts.bold,
  });
  kept[kept.length - 1] = last;
  return { lines: kept, fontSize: size };
}
