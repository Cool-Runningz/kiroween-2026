/**
 * Plain text for the CRT screen: control characters removed, spaces collapsed,
 * uppercase, and cut to `max` characters with a trailing "…" when it is longer.
 * Used for text the creator typed (disk name, creator label). Always rendered as a React text node.
 */
export function crtText(value: string | undefined | null, max: number): string {
  const clean = Array.from(String(value ?? ""))
    .map((ch) => {
      const code = ch.codePointAt(0) ?? 0;
      return code < 0x20 || (code >= 0x7f && code <= 0x9f) ? " " : ch;
    })
    .join("")
    .replace(/\s+/g, " ")
    .trim()
    .toUpperCase();
  const chars = Array.from(clean);
  if (chars.length <= max) return clean;
  return `${chars.slice(0, Math.max(0, max - 1)).join("").trimEnd()}…`;
}
