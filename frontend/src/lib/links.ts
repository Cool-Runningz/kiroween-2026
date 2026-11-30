/** Link helpers. Only http and https are ever navigable. */

function parse(url: string): URL | null {
  try {
    return new URL(url.trim());
  } catch {
    return null;
  }
}

export function isNavigableUrl(url: string | undefined | null): boolean {
  if (typeof url !== "string") return false;
  const u = parse(url);
  return u !== null && (u.protocol === "http:" || u.protocol === "https:");
}

/** Host of a navigable URL (no scheme, path or query), or "" when the URL is not navigable. */
export function hostOf(url: string | undefined | null): string {
  if (typeof url !== "string") return "";
  const u = parse(url);
  if (!u || (u.protocol !== "http:" && u.protocol !== "https:")) return "";
  return u.host;
}
