import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ApiError } from "../api/client";
import { getDisk, type PublicDisk } from "../api/disks";
import type { PublicFile } from "../api/files";
import Btn from "../components/Btn";
import Capacity from "../components/Capacity";
import Crt from "../components/Crt";
import DeskBar from "../components/DeskBar";
import Floppy from "../components/Floppy";
import LiveRegion from "../components/LiveRegion";
import Letter from "../components/Letter";
import { DeskPolaroid } from "../components/Polaroid";
import Screen, { ScreenHeading } from "../components/Screen";
import Sticky from "../components/Sticky";
import Tag from "../components/Tag";
import { bytesToMb, capacityState } from "../lib/capacity";
import { computeDeskLayout, orderDeskItems, ZONE_HEIGHT, ZONE_WIDTH, type DeskKind } from "../lib/deskLayout";
import { isGhostEdition, labelStyleFromBackend, PLASTIC_HEX, plasticFromColors } from "../lib/diskOptions";
import { messageFor, NETWORK_ERROR } from "../lib/errorMessages";
import { routePaths } from "../router/routes";
import { handleUnauthorized } from "../router/unauthorized";
import { useStore } from "../store";

export const ITEM_LIMIT = 100;
const NO_FILES: PublicFile[] = [];
/** Widths when the desk holds exactly one object ("centered and larger"). */
const SINGLE_WIDTH: Readonly<Record<DeskKind, number>> = { photo: 300, note: 420, link: 260 };
/** Refresh preview URLs on focus when one expires within this many milliseconds. */
const PREVIEW_REFRESH_MARGIN_MS = 60_000;
/** Used when the desk width cannot be measured (for example in tests). */
const FALLBACK_COLUMNS = 3;

export interface DeskProps {
  diskId: string;
  /** The handlers below are wired by the item modal, add and edit tasks (12.x, 13.x). */
  onOpenItem?: (fileId: string) => void;
  onEditItem?: (fileId: string) => void;
  onRemoveItem?: (fileId: string) => void;
  onAddPhotos?: () => void;
  onAddLetter?: () => void;
  onAddLink?: () => void;
  onSave?: () => void;
}

const noop = () => {};

function itemCountText(n: number): string {
  return `${n} ${n === 1 ? "ITEM" : "ITEMS"}`;
}

/** Number of zone columns that fit the given width; at least 1. */
export function columnsForWidth(width: number): number {
  if (!Number.isFinite(width) || width <= 0) return FALLBACK_COLUMNS;
  return Math.max(1, Math.floor(width / ZONE_WIDTH));
}

function useColumns(ref: React.RefObject<HTMLElement | null>): number {
  const [cols, setCols] = useState(FALLBACK_COLUMNS);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setCols(columnsForWidth(el.clientWidth));
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  });
  return cols;
}

/**
 * The creator's desk, read-only for now. Display only: Add, Edit, Remove, open and Save arrive
 * as props so later tasks (and the recipient desk in Phase 5) can supply their own handlers.
 */
export default function Desk({
  diskId,
  onOpenItem = noop,
  onEditItem = noop,
  onRemoveItem = noop,
  onAddPhotos = noop,
  onAddLetter = noop,
  onAddLink = noop,
  onSave = noop,
}: DeskProps) {
  const token = useStore((s) => s.managementToken);
  const loadFiles = useStore((s) => s.loadFiles);
  const filesStatus = useStore((s) => s.filesStatusByDisk[diskId] ?? "idle");
  const filesError = useStore((s) => s.filesErrorByDisk[diskId] ?? null);
  const cachedFiles = useStore((s) => s.filesByDisk[diskId]);
  const pendingUploads = useStore((s) => s.pendingUploadsByDisk[diskId]);
  const dirty = useStore((s) => s.dirtyByDisk[diskId] ?? false);
  const muted = useStore((s) => s.muted);
  const setMuted = useStore((s) => s.setMuted);

  const files = cachedFiles ?? NO_FILES;
  const [disk, setDisk] = useState<PublicDisk | null>(null);
  const [diskError, setDiskError] = useState<string | null>(null);
  const [unauthorizedShown, setUnauthorizedShown] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const actionsRef = useRef<HTMLDivElement>(null);
  const deskRef = useRef<HTMLElement>(null);
  const previewErrorRefreshed = useRef(false);
  const cols = useColumns(deskRef);

  useEffect(() => {
    previewErrorRefreshed.current = false;
  }, [diskId]);

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    setDiskError(null);
    setUnauthorizedShown(false);
    getDisk(diskId, token)
      .then((d) => {
        if (!cancelled) setDisk(d);
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        if (handleUnauthorized(error)) setUnauthorizedShown(true);
        setDiskError(error instanceof ApiError ? error.code : NETWORK_ERROR);
      });
    // Files already loaded by the reading screen are reused; a retry always refetches.
    if (attempt > 0 || useStore.getState().filesStatusByDisk[diskId] !== "ready") void loadFiles(diskId);
    return () => {
      cancelled = true;
    };
  }, [diskId, token, attempt, loadFiles]);

  // Preview URLs are short-lived and held in memory only. Refresh them when the tab regains
  // focus and one is close to expiring, and once when an image fails to load.
  useEffect(() => {
    const onFocus = () => {
      const soon = Date.now() + PREVIEW_REFRESH_MARGIN_MS;
      const current = useStore.getState().filesByDisk[diskId] ?? NO_FILES;
      const stale = current.some((f) => {
        if (f.type !== "photo" || !f.downloadUrlExpiresAt) return false;
        const at = Date.parse(f.downloadUrlExpiresAt);
        return Number.isFinite(at) && at <= soon;
      });
      if (stale) void loadFiles(diskId);
    };
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [diskId, loadFiles]);

  const onPreviewError = useCallback(() => {
    if (previewErrorRefreshed.current) return;
    previewErrorRefreshed.current = true;
    void loadFiles(diskId);
  }, [diskId, loadFiles]);

  const noToken = !token;
  const errorCode = noToken ? "UNAUTHORIZED" : diskError ?? (filesStatus === "error" ? filesError ?? NETWORK_ERROR : null);
  const notFound = errorCode === "NOT_FOUND";
  const unauthorized = errorCode === "UNAUTHORIZED";
  const retryable = errorCode !== null && !notFound && !unauthorized;
  const loading = errorCode === null && (disk === null || cachedFiles === undefined);

  useEffect(() => {
    if (retryable) actionsRef.current?.querySelector<HTMLElement>("button")?.focus();
  }, [retryable]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);

  const ordered = useMemo(() => orderDeskItems(files), [files]);
  const layout = useMemo(
    () => computeDeskLayout(ordered.map((f) => ({ fileId: f.fileId, kind: f.type })), cols),
    [ordered, cols],
  );

  if (errorCode !== null || loading || !disk) {
    return (
      <Screen
        key="pending"
        title="Desk"
        customHeading
        className="desk-felt flex min-h-screen w-full flex-col items-center justify-center p-6 text-paper"
      >
        <ScreenHeading className="mb-6 text-center font-hand text-4xl text-paper">
          {notFound ? "no disk here." : errorCode ? "that didn't work." : "setting up your desk…"}
        </ScreenHeading>
        {errorCode !== null && !(unauthorized && unauthorizedShown) ? (
          <p role="alert" className="max-w-md text-center font-mono text-sm leading-6">
            {messageFor(errorCode)}
          </p>
        ) : null}
        <div ref={actionsRef} className="mt-6">
          {retryable ? <Btn onClick={retry}>Try again</Btn> : errorCode !== null ? <Btn to={routePaths.disks()}>Back to My Disks</Btn> : null}
        </div>
        {errorCode === null ? <LiveRegion message="Loading your desk" /> : null}
      </Screen>
    );
  }

  const itemCount = disk.activeItemCount ?? files.length;
  const usedMb = bytesToMb(disk.totalWorkingSize);
  const capacity = capacityState(usedMb);
  const itemLimitReached = itemCount >= ITEM_LIMIT;
  const addPhotosDisabled = capacity.full || itemLimitReached;
  const plastic = PLASTIC_HEX[plasticFromColors(disk.colors)];
  const crtStatus: [string, boolean] = capacity.full ? ["DISK FULL", true] : dirty ? ["NOT SAVED", true] : ["DISK READY", false];
  const single = ordered.length === 1;
  const uploadsPending = (pendingUploads?.length ?? 0) > 0;

  return (
    <Screen
      key="ready"
      title="Desk"
      customHeading
      className="desk-felt flex min-h-screen w-full flex-col text-paper"
    >
      <ScreenHeading className="sr-only">{`Desk for ${disk.name}`}</ScreenHeading>
      <DeskBar
        diskName={disk.name}
        saveState={dirty ? "unsaved" : "clean"}
        uploadsPending={uploadsPending}
        muted={muted}
        onToggleMute={() => setMuted(!muted)}
        onSave={onSave}
      />
      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        <aside aria-label="Disk controls" className="w-full shrink-0 p-6 lg:w-[340px]">
          <div aria-hidden="true" className="mb-6 flex justify-center">
            <Floppy
              decorative
              size={140}
              color={plastic}
              title={disk.name}
              subtitle={disk.creatorLabel ? `for ${disk.creatorLabel}` : ""}
              labelStyle={labelStyleFromBackend(disk.labelStyle)}
              ghost={isGhostEdition(disk.colors)}
            />
          </div>
          <Crt width={300} style={{ maxWidth: "100%" }} diskName="DISK A:" diskColor={plastic} tone={crtStatus[1] ? "warn" : "ready"}>
            <div className="glow text-[22px] leading-[1.1]">
              <p className="break-words">{`A:\\${disk.name}`}</p>
              <p className="text-phos-dim">{itemCountText(itemCount)}</p>
              <p className={crtStatus[1] ? "glow-amber text-[#ffb52e]" : ""}>{crtStatus[0]}</p>
            </div>
          </Crt>

          <div className="mt-6 bg-paper p-4 text-ink shadow-[0_8px_16px_rgba(0,0,0,.35)]" style={{ transform: "rotate(-1deg)" }}>
            <p className="font-mono text-xs uppercase tracking-widest text-ink/70">Disk space</p>
            <Capacity usedMb={usedMb} className="mt-2" />
          </div>

          <div role="group" aria-label="Add to the disk" className="mt-6 flex flex-col gap-3">
            <Btn variant="paper" disabled={addPhotosDisabled} onClick={onAddPhotos} className="w-full !text-left">
              <span aria-hidden="true">+ </span>Add photos
            </Btn>
            <Btn variant="paper" disabled={itemLimitReached} onClick={onAddLetter} className="w-full !text-left">
              <span aria-hidden="true">+ </span>Add letter
            </Btn>
            <Btn variant="paper" disabled={itemLimitReached} onClick={onAddLink} className="w-full !text-left">
              <span aria-hidden="true">+ </span>Add link
            </Btn>
          </div>
          <p className="mt-3 font-mono text-xs leading-5 text-paper">JPEG, PNG or WebP. Up to 10 MB each. 50 MB and 100 items per disk.</p>
          <LiveRegion
            visible
            className="mt-2 font-mono text-xs leading-5 text-paper"
            message={itemLimitReached ? messageFor("ITEM_LIMIT_REACHED") : ""}
          />
          <p aria-hidden="true" className="mt-6 -rotate-2 font-hand text-3xl leading-7 text-paper">
            changes stay here until you save.
          </p>
        </aside>

        <section ref={deskRef} aria-label="Things on the disk" className="min-w-0 flex-1 px-4 pb-16 pt-2 sm:px-8">
          {files.length === 0 ? (
            <div className="mt-10 flex flex-wrap items-start gap-10">
              <p className="flex min-h-[240px] w-full max-w-[420px] items-center justify-center border-2 border-dashed border-paper/70 p-4 text-center font-hand text-4xl leading-9 text-paper">
                nothing on the desk yet
              </p>
              <Sticky rotate={3} width={230} className="mt-6 max-w-full">
                Add your first photo, letter or link with the add buttons.
              </Sticky>
            </div>
          ) : (
            <ul
              className={single ? "flex justify-center pt-6" : "grid items-start justify-start gap-x-4 gap-y-3"}
              style={single ? undefined : { gridTemplateColumns: `repeat(${cols}, minmax(0, ${ZONE_WIDTH}px))` }}
            >
              {layout.map((place) => {
                const f = ordered[place.zoneIndex]!;
                // The layout's x and y are zone corner plus jitter; the grid places the zone, so only
                // the jitter is applied here (a relative nudge that never moves DOM order).
                const jitterX = place.x - (place.zoneIndex % cols) * ZONE_WIDTH;
                const jitterY = place.y - Math.floor(place.zoneIndex / cols) * ZONE_HEIGHT;
                const common = {
                  rotate: place.rotateDeg,
                  className: "max-w-full",
                  style: single ? { maxWidth: "100%" } : { maxWidth: "100%", top: jitterY, left: Math.max(0, jitterX) },
                };
                if (f.type === "photo") {
                  return (
                    <DeskPolaroid
                      key={f.fileId}
                      fileName={f.fileName ?? "Photo"}
                      previewUrl={f.downloadUrl}
                      width={single ? SINGLE_WIDTH.photo : undefined}
                      {...common}
                      onOpen={() => onOpenItem(f.fileId)}
                      onRemove={() => onRemoveItem(f.fileId)}
                      onPreviewError={onPreviewError}
                    />
                  );
                }
                if (f.type === "note") {
                  return (
                    <Letter
                      key={f.fileId}
                      fileName="LETTER.TXT"
                      text={f.text ?? ""}
                      width={single ? SINGLE_WIDTH.note : undefined}
                      {...common}
                      onOpen={() => onOpenItem(f.fileId)}
                      onEdit={() => onEditItem(f.fileId)}
                      onRemove={() => onRemoveItem(f.fileId)}
                    />
                  );
                }
                return (
                  <Tag
                    key={f.fileId}
                    label={f.label ?? ""}
                    url={f.url ?? ""}
                    width={single ? SINGLE_WIDTH.link : undefined}
                    {...common}
                    onEdit={() => onEditItem(f.fileId)}
                    onRemove={() => onRemoveItem(f.fileId)}
                  />
                );
              })}
            </ul>
          )}
        </section>
      </div>
    </Screen>
  );
}
