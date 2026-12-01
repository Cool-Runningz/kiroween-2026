import { noteTitle } from "./accessibleNames";

const MAX_BASE = 60;

/** A file name safe for a download attribute: ASCII letters, digits, space, dot, dash, underscore, brackets. */
export function letterFileName(text: string | undefined | null): string {
  const base = noteTitle(text)
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .replace(/[^A-Za-z0-9 ._()-]/g, "_")
    .replace(/_+/g, "_")
    .replace(/ +/g, " ")
    .slice(0, MAX_BASE)
    .replace(/^[ ._]+|[ ._]+$/g, "");
  return `${base || "Letter"}.txt`;
}

/** Builds what "Keep this" saves for a letter: a text/plain Blob and a safe .txt name. */
export function keepLetter(text: string): { blob: Blob; fileName: string } {
  return {
    blob: new Blob([text], { type: "text/plain;charset=utf-8" }),
    fileName: letterFileName(text),
  };
}
