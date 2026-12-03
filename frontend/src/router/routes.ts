export type RouteName = "landing" | "disks" | "diskNew" | "diskEdit" | "disk" | "diskPreview" | "shared" | "notFound";

export interface RouteMatch {
  name: RouteName;
  params: { diskId?: string };
}

/** Screens that need a Management_Token. `/disks/new` does not: the first createDisk issues one. */
const NEEDS_TOKEN: ReadonlySet<RouteName> = new Set(["disks", "diskEdit", "disk", "diskPreview"]);

export const routePaths = {
  landing: () => "/",
  disks: () => "/disks",
  diskNew: () => "/disks/new",
  diskEdit: (diskId: string) => `/disks/${encodeURIComponent(diskId)}/edit`,
  disk: (diskId: string) => `/disks/${encodeURIComponent(diskId)}`,
  diskPreview: (diskId: string) => `/disks/${encodeURIComponent(diskId)}/preview`,
  shared: () => "/d",
} as const;

function decode(segment: string): string | null {
  try {
    return decodeURIComponent(segment);
  } catch {
    return null;
  }
}

export function matchRoute(pathname: string): RouteMatch {
  const parts = pathname.split("/").filter(Boolean);
  if (parts.length === 0) return { name: "landing", params: {} };
  if (parts[0] === "d" && parts.length === 1) return { name: "shared", params: {} };
  if (parts[0] !== "disks") return { name: "notFound", params: {} };
  if (parts.length === 1) return { name: "disks", params: {} };
  if (parts.length === 2) {
    if (parts[1] === "new") return { name: "diskNew", params: {} };
    const diskId = decode(parts[1]);
    return diskId ? { name: "disk", params: { diskId } } : { name: "notFound", params: {} };
  }
  if (parts.length === 3 && (parts[2] === "edit" || parts[2] === "preview")) {
    const diskId = decode(parts[1]);
    if (diskId && parts[1] !== "new") {
      return { name: parts[2] === "edit" ? "diskEdit" : "diskPreview", params: { diskId } };
    }
  }
  return { name: "notFound", params: {} };
}

export function routeNeedsToken(name: RouteName): boolean {
  return NEEDS_TOKEN.has(name);
}

/** Screen name used for the h1 fallback, the document title and the navigation announcement. */
export const screenTitles: Record<RouteName, string> = {
  landing: "Floppygram",
  disks: "My floppies",
  diskNew: "Customize",
  diskEdit: "Edit",
  disk: "Your floppy",
  diskPreview: "Preview",
  shared: "A floppy for you",
  notFound: "Page not found",
};
