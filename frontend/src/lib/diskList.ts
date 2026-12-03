import type { PublicDisk } from "../api/disks";

export type DiskSort = "name" | "date";

/** Case-insensitive match on the disk name only. A blank query keeps everything. */
export function filterDisks(disks: readonly PublicDisk[], query: string): PublicDisk[] {
  const q = query.trim().toLowerCase();
  if (q === "") return [...disks];
  return disks.filter((d) => d.name.toLowerCase().includes(q));
}

function time(value: string | undefined): number {
  const t = value ? Date.parse(value) : NaN;
  return Number.isNaN(t) ? 0 : t;
}

const byName = (a: PublicDisk, b: PublicDisk) =>
  a.name.localeCompare(b.name, undefined, { sensitivity: "base" }) || a.diskId.localeCompare(b.diskId);

/**
 * `name`: A to Z. `date`: newest first by last saved time, falling back to the
 * created time for disks that were never saved.
 */
export function sortDisks(disks: readonly PublicDisk[], sort: DiskSort): PublicDisk[] {
  const copy = [...disks];
  if (sort === "name") return copy.sort(byName);
  const key = (d: PublicDisk) => time(d.savedAt ?? d.createdAt);
  return copy.sort((a, b) => key(b) - key(a) || byName(a, b));
}

/** Byte count as returned by the Backend, shown in the unit that reads best. */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function formatItemCount(count: number): string {
  return `${count} ${count === 1 ? "item" : "items"}`;
}

/** "Dec 2, 2026, 3:42 PM" in the viewer's time zone, or null when the value is not a date. */
export function formatPublishedAt(iso: string): string | null {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return null;
  return new Date(t).toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });
}

/** "Not published yet", or "Published" with the date and time. */
export function savedStatus(savedAt: string | undefined): string {
  if (!savedAt) return "Not published yet";
  const when = formatPublishedAt(savedAt);
  return when ? `Published ${when}` : "Published";
}
