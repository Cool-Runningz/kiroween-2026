import { describe, expect, it } from "vitest";
import { composite, contrastOn, contrastRatio, hexToRgb } from "./contrast";

// Hex values mirror index.css (@theme tokens and .desk-* surfaces). Tailwind's Vite plugin
// rewrites the stylesheet on import, so the file cannot be read as raw text here.
const TOKENS: Record<string, string> = {
  paper: "#f6ecd9", "paper-2": "#efe1c6", ink: "#2b2118", tomato: "#d8452a", mustard: "#e6a92b",
  beige: "#e4d9bf", phos: "#7dffa0", "phos-dim": "#3d9a5c", "crt-bg": "#07120b",
};
const DESKS: Record<string, string> = { "desk-felt": "#35574a", "desk-walnut": "#5a3b27", "desk-slate": "#2f3a4a" };
const tok = (name: string): string => TOKENS[name];
const desk = (cls: string): string => DESKS[cls];

const sources = import.meta.glob("../**/*.tsx", { query: "?raw", import: "default", eager: true }) as Record<string, string>;
function srcFiles(): { path: string; text: string }[] {
  return Object.entries(sources)
    .filter(([path]) => !path.endsWith(".test.tsx"))
    .map(([path, text]) => ({ path, text }));
}

const ink = tok("ink");
const paper = tok("paper");
const surfaces = {
  felt: desk("desk-felt"),
  walnut: desk("desk-walnut"),
  slate: desk("desk-slate"),
};
const AA = 4.5;
const UI = 3;

type Row = { name: string; fg: string; alpha: number; bg: string; min: number };
const rows: Row[] = [];
for (const [s, bg] of Object.entries(surfaces)) {
  rows.push({ name: `paper/80 on ${s}`, fg: paper, alpha: 0.8, bg, min: AA });
  rows.push({ name: `paper/85 on ${s}`, fg: paper, alpha: 0.85, bg, min: AA });
  rows.push({ name: `paper/90 on ${s}`, fg: paper, alpha: 0.9, bg, min: AA });
  // Mustard text is only used large (Caveat 30px+, bold 20px): 3:1 applies.
  rows.push({ name: `mustard large text on ${s}`, fg: tok("mustard"), alpha: 1, bg, min: UI });
}
for (const [s, bg] of Object.entries({ paper, "paper-2": tok("paper-2"), beige: tok("beige") })) {
  rows.push({ name: `ink/70 on ${s}`, fg: ink, alpha: 0.7, bg, min: AA });
  rows.push({ name: `ink/80 on ${s}`, fg: ink, alpha: 0.8, bg, min: AA });
  rows.push({ name: `#a8321c on ${s}`, fg: "#a8321c", alpha: 1, bg, min: AA });
}
rows.push(
  { name: "white on #a8321c (primary Btn / DialogBtn)", fg: "#ffffff", alpha: 1, bg: "#a8321c", min: AA },
  { name: "paper on ink (DeskBar Save disk)", fg: paper, alpha: 1, bg: ink, min: AA },
  { name: "#a8321c on white", fg: "#a8321c", alpha: 1, bg: "#ffffff", min: AA },
  { name: "tomato-dark #a8321c on paper (Delete / Copy edit link)", fg: "#a8321c", alpha: 1, bg: paper, min: AA },
  { name: "phos-dim on CRT bg", fg: tok("phos-dim"), alpha: 1, bg: tok("crt-bg"), min: AA },
  { name: "phos on CRT bg", fg: tok("phos"), alpha: 1, bg: tok("crt-bg"), min: AA },
  { name: "amber #ffb52e on CRT bg", fg: "#ffb52e", alpha: 1, bg: tok("crt-bg"), min: AA },
  { name: "ink on mustard (button text)", fg: ink, alpha: 1, bg: tok("mustard"), min: AA },
  { name: "ink on lavender sleeve #efe3ff (sleeve label)", fg: ink, alpha: 0.8, bg: "#efe3ff", min: AA },
  { name: "paper/90 on felt (Desk From line)", fg: paper, alpha: 0.9, bg: surfaces.felt, min: AA },
  { name: "paper on felt (button text)", fg: paper, alpha: 1, bg: surfaces.felt, min: AA },
  // Focus ring: mustard outline (non-text, 3:1) on dark surfaces, ink halo on light ones.
  ...Object.entries(surfaces).map(([s, bg]) => ({ name: `focus ring mustard on ${s}`, fg: tok("mustard"), alpha: 1, bg, min: UI })),
  { name: "focus ring ink halo on paper", fg: ink, alpha: 1, bg: paper, min: UI },
  { name: "focus ring ink halo on beige", fg: ink, alpha: 1, bg: tok("beige"), min: UI },
  { name: "focus ring ink outline on mustard", fg: ink, alpha: 1, bg: tok("mustard"), min: UI },
);

// Recipient screens (Phase 5 task 9.11, Req 15.10). Backgrounds that are translucent are composited first.
const barBg = ((): string => {
  const [r, g, b] = composite(hexToRgb(paper), 0.95, hexToRgb(surfaces.felt)).map(Math.round);
  return `#${[r, g, b].map((c) => c.toString(16).padStart(2, "0")).join("")}`;
})();
const recipientRows: Row[] = [
  { name: "ink/80 on RecipientBar (paper/95 over felt)", fg: ink, alpha: 0.8, bg: barBg, min: AA },
  { name: "ink on RecipientBar", fg: ink, alpha: 1, bg: barBg, min: AA },
  { name: "paper text on ink (Put it back)", fg: paper, alpha: 1, bg: ink, min: AA },
  { name: "ink/80 on photo placeholder #cfc7b5", fg: ink, alpha: 0.8, bg: "#cfc7b5", min: AA },
  { name: "ink/70 on link tag #e9d2a2 (host label)", fg: ink, alpha: 0.7, bg: "#e9d2a2", min: AA },
  { name: "ink on sticky #f7e27a", fg: ink, alpha: 1, bg: "#f7e27a", min: AA },
  { name: "ink on white (photo caption)", fg: ink, alpha: 1, bg: "#ffffff", min: AA },
  { name: "ink/70 on white (photo file name)", fg: ink, alpha: 0.7, bg: "#ffffff", min: AA },
  { name: "white on Kiro purple #8F46FF (Req 15.9)", fg: "#ffffff", alpha: 1, bg: "#8f46ff", min: AA },
  // Cream on Kiro purple is 4.0:1: large text only. No text sits on the purple today (the stamp is the ghost art).
  { name: "paper on Kiro purple #8F46FF, large text only (Req 15.9)", fg: paper, alpha: 1, bg: "#8f46ff", min: UI },
  { name: "empty-desk dashed outline paper/70 on felt (non-text)", fg: paper, alpha: 0.7, bg: surfaces.felt, min: UI },
  { name: "phos-dim on CRT bg (CRT detail lines)", fg: tok("phos-dim"), alpha: 1, bg: tok("crt-bg"), min: AA },
  ...Object.entries(surfaces).flatMap(([s, bg]) => [
    { name: `paper on ${s} (Eject, Copy link, headings)`, fg: paper, alpha: 1, bg, min: AA },
    { name: `paper/95 on ${s}`, fg: paper, alpha: 0.95, bg, min: AA },
  ]),
];

describe("recipient screen pairings (Req 15.10)", () => {
  it.each(recipientRows)("$name >= $min:1", ({ fg, alpha, bg, min }) => {
    expect(contrastOn(fg, alpha, bg)).toBeGreaterThanOrEqual(min);
  });

  it("ink/70 on the #cfc7b5 photo placeholder is 4.49:1 and fails AA, which is why it uses ink/80", () => {
    expect(contrastOn(ink, 0.7, "#cfc7b5")).toBeLessThan(AA);
  });

  it("ink on Kiro purple would fail, so it is never used", () => {
    expect(contrastRatio(hexToRgb(ink), hexToRgb("#8f46ff"))).toBeLessThan(AA);
  });
});

describe("small-label size rule (Req 15.11)", () => {
  it("no source sets text below 12px", () => {
    const bad = srcFiles().filter((f) => /text-\[(?:[0-9]|1[01])(?:\.\d+)?px\]/.test(f.text));
    expect(bad.map((f) => f.path)).toEqual([]);
  });
});

describe("WCAG 2.2 AA contrast (Req 15.2)", () => {
  it.each(rows)("$name >= $min:1", ({ fg, alpha, bg, min }) => {
    expect(contrastOn(fg, alpha, bg)).toBeGreaterThanOrEqual(min);
  });

  it("documents the known failure: mustard focus ring alone on paper", () => {
    expect(contrastOn(tok("mustard"), 1, paper)).toBeLessThan(UI);
  });

  it("tomato text on paper is not used (3.7:1 fails AA)", () => {
    expect(contrastOn(tok("tomato"), 1, paper)).toBeLessThan(AA);
    expect(srcFiles().filter((f) => /text-tomato\b/.test(f.text))).toEqual([]);
  });

  it("white on tomato fails AA, and no source puts white or paper text on bg-tomato", () => {
    expect(contrastOn("#ffffff", 1, tok("tomato"))).toBeLessThan(AA);
    const bad = srcFiles().filter((f) => /bg-tomato(?!\/)[^"'`]*\btext-(white|paper)\b|\btext-(white|paper)\b[^"'`]*bg-tomato(?!\/)/.test(f.text));
    expect(bad.map((f) => f.path)).toEqual([]);
  });

  it("no text uses an opacity below ink/70 or paper/80", () => {
    expect(srcFiles().filter((f) => /text-ink\/[1-6]0\b|text-paper\/[1-7]0\b/.test(f.text)).map((f) => f.path)).toEqual([]);
  });

  it("ink/60 on felt/walnut/slate is not used (ink on dark would fail)", () => {
    for (const bg of Object.values(surfaces)) expect(contrastOn(ink, 0.6, bg)).toBeLessThan(AA);
  });
});
