/**
 * Pure desk layout. Items go into a row-major grid of zones. Offset and rotation inside a
 * zone come from a PRNG seeded by the fileId, so the same fileId always lands the same way.
 * The output array is already in visual order (zone row, then zone column); render it with
 * .map() and no second sort so DOM order equals visual order.
 */

export type DeskKind = "photo" | "note" | "link";

export interface DeskLayoutInput {
  fileId: string;
  kind: DeskKind;
}

export interface DeskLayoutResult {
  fileId: string;
  /** Pixel offset of the zone's top-left corner plus jitter. */
  x: number;
  y: number;
  rotateDeg: number;
  /** Row-major zone index, equal to the item's index in the input. */
  zoneIndex: number;
}

/** Object widths from the Creator desk frame. */
export const OBJECT_WIDTH: Readonly<Record<DeskKind, number>> = { photo: 215, note: 300, link: 190 };

/** Each zone fits the widest object (300) with room for the jitter. */
export const ZONE_WIDTH = 330;
export const ZONE_HEIGHT = 300;
/** Jitter stays well inside a zone so objects never swap rows or columns. */
export const MAX_JITTER_X = 14;
export const MAX_JITTER_Y = 12;
export const MAX_ROTATION_DEG = 6;

const KIND_ORDER: Readonly<Record<DeskKind, number>> = { photo: 0, note: 1, link: 2 };

export interface OrderableDeskItem {
  fileId: string;
  type: DeskKind;
  addedInGeneration: number;
}

/** Open Decision 6, Option A: type, then addedInGeneration, then fileId. Returns a new array. */
export function orderDeskItems<T extends OrderableDeskItem>(items: readonly T[]): T[] {
  return [...items].sort((a, b) => {
    if (a.type !== b.type) return KIND_ORDER[a.type] - KIND_ORDER[b.type];
    if (a.addedInGeneration !== b.addedInGeneration) return a.addedInGeneration - b.addedInGeneration;
    return a.fileId < b.fileId ? -1 : a.fileId > b.fileId ? 1 : 0;
  });
}

/** FNV-1a 32-bit hash of a string. */
function hashString(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** mulberry32: small seeded PRNG returning floats in [0, 1). */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const round1 = (n: number) => Math.round(n * 10) / 10;
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

/**
 * @param items already ordered (see orderDeskItems); the result keeps this order.
 * @param viewportCols number of zone columns; non-finite or below 1 is treated as 1.
 */
export function computeDeskLayout(items: readonly DeskLayoutInput[], viewportCols: number): DeskLayoutResult[] {
  const cols = Number.isFinite(viewportCols) ? Math.max(1, Math.floor(viewportCols)) : 1;
  const single = items.length === 1;
  return items.map((item, zoneIndex) => {
    const rand = mulberry32(hashString(item.fileId));
    const jx = (rand() * 2 - 1) * MAX_JITTER_X;
    const jy = (rand() * 2 - 1) * MAX_JITTER_Y;
    const rot = (rand() * 2 - 1) * MAX_ROTATION_DEG;
    const col = zoneIndex % cols;
    const row = Math.floor(zoneIndex / cols);
    return {
      fileId: item.fileId,
      // A lone object is centered by the Desk, so it gets no offset jitter.
      x: round1(col * ZONE_WIDTH + (single ? 0 : jx)),
      y: round1(row * ZONE_HEIGHT + (single ? 0 : jy)),
      rotateDeg: clamp(round1(rot), -MAX_ROTATION_DEG, MAX_ROTATION_DEG),
      zoneIndex,
    };
  });
}
