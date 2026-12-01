/**
 * Announces a short fixed message through a polite live region that lives outside React, so it is
 * read even when the screen that triggered it unmounts in the same moment (for example when a
 * revoked link replaces the Desk). The region removes itself after a few seconds. Never pass
 * secrets or file contents.
 */
export function announceOutside(message: string): void {
  const region = document.createElement("div");
  region.setAttribute("role", "status");
  region.setAttribute("aria-live", "polite");
  region.setAttribute("aria-atomic", "true");
  region.className = "sr-only";
  document.body.appendChild(region);
  // The text is set after the region is in the tree so screen readers notice the change.
  window.setTimeout(() => {
    region.textContent = message;
  }, 50);
  window.setTimeout(() => region.remove(), 5000);
}
