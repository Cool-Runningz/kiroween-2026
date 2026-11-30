import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ApiError } from "../api/client";
import { getDisk, type PublicDisk } from "../api/disks";
import { type PublicFile } from "../api/files";
import AddControls from "../components/AddControls";
import AddItemDialog from "../components/AddItemDialog";
import Btn from "../components/Btn";
import Capacity from "../components/Capacity";
import Crt from "../components/Crt";
import DeskBar, { type DeskSaveState } from "../components/DeskBar";
import Floppy from "../components/Floppy";
import ItemModal from "../components/ItemModal";
import LeaveDialog from "../components/LeaveDialog";
import LiveRegion from "../components/LiveRegion";
import Letter from "../components/Letter";
import { DeskPolaroid } from "../components/Polaroid";
import Screen, { ScreenHeading } from "../components/Screen";
import StaleBanner from "../components/StaleBanner";
import Notice from "../components/Notice";
import Sticky from "../components/Sticky";
import Tag from "../components/Tag";
import UploadAnnouncer from "../components/UploadAnnouncer";
import UploadRow from "../components/UploadRow";
import { addDisabledReasons, bytesToMb, capacityState, ITEM_LIMIT } from "../lib/capacity";
import { computeDeskLayout, orderDeskItems, ZONE_HEIGHT, ZONE_WIDTH, type DeskKind } from "../lib/deskLayout";
import { editionFromColors, labelStyleFromBackend, PLASTIC_HEX, plasticFromColors } from "../lib/diskOptions";
import { messageFor, NETWORK_ERROR } from "../lib/errorMessages";
import { reloadDisk } from "../lib/staleGuard";
import {
  cancelUploadRow,
  needsFileForRetry,
  retryUploadRow,
  startUploads,
  subscribeDiskRefreshed,
} from "../lib/uploadController";
import { pendingCount, uploadStatusNote } from "../lib/uploadMachine";
import { useRemoveItem } from "../lib/useRemoveItem";
import { useSaveDisk } from "../lib/useSaveDisk";
import { useUploadLifecycle } from "../lib/useUploadLifecycle";
import { routePaths } from "../router/routes";
import { useLeaveGuard } from "../router/useLeaveGuard";
import { handleUnauthorized } from "../router/unauthorized";
import { useStore } from "../store";

export { ITEM_LIMIT };
const NO_FILES: PublicFile[] = [];
/** Widths when the desk holds exactly one object ("centered and larger"). */
const SINGLE_WIDTH: Readonly<Record<DeskKind, number>> = { photo: 300, note: 420, link: 260 };
/** Refresh preview URLs on focus when one expires within this many milliseconds. */
const PREVIEW_REFRESH_MARGIN_MS = 60_000;
/** Used when the desk width cannot be measured (for example in tests). */
const FALLBACK_COLUMNS = 3;

export interface DeskProps {
  diskId: string;
  /** Called after the item modal opens for a file. The modal itself is owned by the Desk. */
  onOpenItem?: (fileId: string) => void;
  /** The handlers below are wired by the add and edit tasks (12.x, 13.x). */
  onEditItem?: (fileId: string) => void;
  onRemoveItem?: (fileId: string) => void;
  onAddPhotos?: () => void;
  onAddLetter?: () => void;
  onAddLink?: () => void;
  onSave?: () => void;
}

const noop = () => {};
/** Slight, fixed tilts for upload placeholders (kept small; they hold a file name). */
const UPLOAD_ROTATIONS = [-2, 1.5, -1, 2];
/** Desk objects only; upload rows come first in the same list and are not counted here. */
const OBJECT_ITEMS = "ul > li:not([data-upload-row])";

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
  const dirty = useStore((s) => s.dirtyByDisk[diskId] ?? false);
  const openItemFileId = useStore((s) => s.openItemFileId);
  const setOpenItem = useStore((s) => s.setOpenItem);
  const muted = useStore((s) => s.muted);
  const setMuted = useStore((s) => s.setMuted);
  const stale = useStore((s) => s.staleDisk[diskId] ?? false);
  const uploads = useStore((s) => s.uploads);

  const files = cachedFiles ?? NO_FILES;
  const [disk, setDisk] = useState<PublicDisk | null>(null);
  const [diskError, setDiskError] = useState<string | null>(null);
  const [unauthorizedShown, setUnauthorizedShown] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [adding, setAdding] = useState<"letter" | "link" | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const removedRef = useRef<number | null>(null);
  const [reloading, setReloading] = useState(false);
  const [reloadError, setReloadError] = useState<string | null>(null);
  const reloadBtnRef = useRef<HTMLButtonElement>(null);
  const focusAfterReloadRef = useRef(false);
  const [announcement, setAnnouncement] = useState({ text: "", n: 0 });
  const [clearTick, setClearTick] = useState(0);
  const focusNewRef = useRef<string | null>(null);
  const actionsRef = useRef<HTMLDivElement>(null);
  const deskRef = useRef<HTMLElement>(null);
  const previewErrorRefreshed = useRef(false);
  const cols = useColumns(deskRef);
  const seenUploadIdsRef = useRef(new Set<string>());
  const [dragging, setDragging] = useState(false);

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

  useUploadLifecycle(diskId, cachedFiles !== undefined);

  const onPreviewError = useCallback(() => {
    if (previewErrorRefreshed.current) return;
    previewErrorRefreshed.current = true;
    void loadFiles(diskId);
  }, [diskId, loadFiles]);

  const noToken = !token;
  const errorCode = noToken ? "UNAUTHORIZED" : diskError ?? (filesStatus === "error" && !(stale && cachedFiles) ? filesError ?? NETWORK_ERROR : null);
  const notFound = errorCode === "NOT_FOUND";
  const unauthorized = errorCode === "UNAUTHORIZED";
  const retryable = errorCode !== null && !notFound && !unauthorized;
  const loading = errorCode === null && (disk === null || cachedFiles === undefined);

  useEffect(() => {
    if (retryable) actionsRef.current?.querySelector<HTMLElement>("button")?.focus();
  }, [retryable]);

  const announce = useCallback((text: string) => setAnnouncement((a) => ({ text, n: a.n + 1 })), []);
  // The next action or a successful Save makes an earlier message ("Letter removed…") stale.
  const clearStale = useCallback(() => {
    announce("");
    setClearTick((n) => n + 1);
  }, [announce]);

  // Re-read the disk so counts and capacity reflect an add. Failures are ignored; the add succeeded.
  const refreshDisk = useCallback(() => {
    const t = useStore.getState().managementToken;
    if (!t) return;
    getDisk(diskId, t).then(setDisk, () => {});
  }, [diskId]);

  useEffect(
    () =>
      subscribeDiskRefreshed((id) => {
        if (id === diskId) refreshDisk();
      }),
    [diskId, refreshDisk],
  );

  // One request publishes the whole disk (Req 12.14). It is sent with the generation last seen.
  const onUploadsInFlight = useCallback(() => {
    void loadFiles(diskId);
    refreshDisk();
  }, [diskId, loadFiles, refreshDisk]);
  const { save, saving, justSaved, saveError, saveBtnRef } = useSaveDisk({
    diskId,
    disk,
    setDisk,
    onSaved: () => {
      clearStale();
      onSave();
    },
    onUploadsInFlight,
  });

  const retry = useCallback(() => setAttempt((n) => n + 1), []);

  // "Reload disk": refetch the disk and files; the stale flag clears only when both succeed.
  const reload = useCallback(async () => {
    if (reloading) return;
    setReloading(true);
    setReloadError(null);
    try {
      focusAfterReloadRef.current = true;
      setDisk(await reloadDisk(diskId));
      announce("Disk reloaded. You can keep editing.");
    } catch (error) {
      focusAfterReloadRef.current = false;
      if (!handleUnauthorized(error)) setReloadError(error instanceof ApiError ? error.code : NETWORK_ERROR);
    } finally {
      setReloading(false);
    }
  }, [diskId, reloading, announce]);

  // A blocked write explains itself through the banner: bring the creator to its action.
  const focusReload = useCallback(() => reloadBtnRef.current?.focus(), []);

  // After a successful reload the banner is gone: land on the first available add control.
  useEffect(() => {
    if (stale || !focusAfterReloadRef.current) return;
    focusAfterReloadRef.current = false;
    document.querySelector<HTMLElement>('[aria-label="Add to the disk"] button:not([disabled])')?.focus();
  }, [stale]);
  // A reload that failed keeps the banner: put focus back on its button.
  useEffect(() => {
    if (!reloading && reloadError) reloadBtnRef.current?.focus();
  }, [reloading, reloadError]);

  const ordered = useMemo(() => orderDeskItems(files), [files]);
  const { removeItem, itemError, setItemError } = useRemoveItem({
    diskId,
    ordered,
    announce,
    refreshDisk,
    onBlockedByStale: focusReload,
    onRemoved: (index, fileId) => {
      removedRef.current = index;
      onRemoveItem(fileId);
    },
  });
  const uploadRows = useMemo(() => Object.values(uploads).filter((u) => u.diskId === diskId), [uploads, diskId]);

  // A photo finished uploading and its row is gone: if focus was lost with the row (and has not
  // moved anywhere else), land on the new Polaroid.
  useEffect(() => {
    uploadRows.forEach((u) => seenUploadIdsRef.current.add(u.fileId));
  }, [uploadRows]);
  useEffect(() => {
    const done = ordered.find((f) => f.type === "photo" && seenUploadIdsRef.current.has(f.fileId));
    if (!done) return;
    seenUploadIdsRef.current.delete(done.fileId);
    const active = document.activeElement;
    if (active && active !== document.body && document.contains(active)) return;
    const index = ordered.indexOf(done);
    deskRef.current?.querySelectorAll<HTMLElement>(OBJECT_ITEMS)[index]?.querySelector<HTMLElement>('[aria-label^="Open "]')?.focus();
  }, [ordered]);
  // Leaving with unsaved changes or unfinished uploads asks first (Req 12.6 to 12.8). Only once the
  // desk is showing, so the dialog (rendered with the ready desk) can always be reached.
  const leave = useLeaveGuard({
    blocking: errorCode === null && !loading && disk !== null && (dirty || uploadRows.length > 0),
    warnOnUnload: dirty,
  });
  const saveAndLeave = async () => {
    if (await save()) leave.leave();
    else leave.stay(); // the Save alert or the stale banner explains why
  };
  const layout = useMemo(
    () => computeDeskLayout(ordered.map((f) => ({ fileId: f.fileId, kind: f.type })), cols),
    [ordered, cols],
  );

  const openFile = openItemFileId ? ordered.find((f) => f.fileId === openItemFileId) : undefined;
  const openIndexRef = useRef(0);
  useEffect(() => {
    if (openFile) openIndexRef.current = ordered.indexOf(openFile);
  }, [openFile, ordered]);

  // Req 7.11: the opened item was removed or replaced. Close the modal and move focus to the next
  // desk object, or to the add controls when none remains.
  const itemGone = openItemFileId !== null && cachedFiles !== undefined && !openFile;
  useEffect(() => {
    if (!itemGone) return;
    setOpenItem(null);
    const items = deskRef.current?.querySelectorAll<HTMLElement>(OBJECT_ITEMS) ?? [];
    const next = items.length > 0 ? items[Math.min(openIndexRef.current, items.length - 1)] : undefined;
    const target =
      next?.querySelector<HTMLElement>('[aria-label^="Open "]') ??
      document.querySelector<HTMLElement>('[aria-label="Add to the disk"] button:not([disabled])');
    target?.focus();
  }, [itemGone, setOpenItem]);

  // After an add: the dialog has closed and returned focus to the Add button; move it on to the new object.
  const newId = focusNewRef.current;
  useEffect(() => {
    if (adding !== null || editingId !== null || !newId) return;
    const index = ordered.findIndex((f) => f.fileId === newId);
    if (index < 0) return;
    focusNewRef.current = null;
    const li = deskRef.current?.querySelectorAll<HTMLElement>(OBJECT_ITEMS)[index];
    li?.querySelector<HTMLElement>('[aria-label^="Open "]')?.focus();
  });

  // After a desk-side remove: focus the next object, or the add controls when none remain (Req 7.11).
  useEffect(() => {
    const index = removedRef.current;
    if (index === null || cachedFiles === undefined) return;
    removedRef.current = null;
    const items = deskRef.current?.querySelectorAll<HTMLElement>(OBJECT_ITEMS) ?? [];
    const next = items.length > 0 ? items[Math.min(index, items.length - 1)] : undefined;
    (
      next?.querySelector<HTMLElement>('[aria-label^="Open "]') ??
      document.querySelector<HTMLElement>('[aria-label="Add to the disk"] button:not([disabled])')
    )?.focus();
  });
  // The modal belongs to this disk only.
  useEffect(() => () => setOpenItem(null), [diskId, setOpenItem]);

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
  const reasons = addDisabledReasons({ full: capacity.full, itemLimitReached, stale });
  const addPhotosDisabled = capacity.full || itemLimitReached || stale;
  const plastic = PLASTIC_HEX[plasticFromColors(disk.colors)];
  const openItem = (fileId: string) => {
    setOpenItem(fileId);
    onOpenItem(fileId);
  };
  const editItem = (fileId: string) => {
    if (useStore.getState().staleDisk[diskId]) {
      setOpenItem(null);
      focusReload();
      return;
    }
    setItemError(null);
    clearStale();
    setOpenItem(null);
    setEditingId(fileId);
    onEditItem(fileId);
  };
  const editingFile = editingId ? ordered.find((f) => f.fileId === editingId) : undefined;
  const saveState: DeskSaveState = saving
    ? "saving"
    : dirty
      ? "unsaved"
      : justSaved
        ? "saved"
        : disk.savedAt
          ? "clean"
          : "unknown";
  const crtStatus: [string, boolean] = capacity.full ? ["DISK FULL", true] : dirty ? ["NOT SAVED", true] : ["DISK READY", false];
  const single = ordered.length === 1 && uploadRows.length === 0;
  const uploadsPending = pendingCount(uploads, diskId) > 0;
  const uploadNote = uploadStatusNote(uploads, diskId);
  const chooseFiles = (list: FileList | readonly File[] | null | undefined) => {
    const chosen = Array.from(list ?? []);
    if (chosen.length > 0 && !addPhotosDisabled) {
      announce("");
      startUploads(diskId, chosen);
    }
  };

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
        saveState={saveState}
        savedAt={disk.savedAt}
        saveError={saveError}
        saveButtonRef={saveBtnRef}
        uploadsPending={uploadsPending}
        muted={muted}
        onToggleMute={() => setMuted(!muted)}
        onSave={() => void save()}
        saveBlocked={stale}
      />
      {stale ? <StaleBanner ref={reloadBtnRef} busy={reloading} reloadError={reloadError} onReload={() => void reload()} /> : null}
      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        <aside aria-label="Disk controls" className="w-full shrink-0 p-6 lg:w-[340px]">
          <div aria-hidden="true" className="mb-3 flex items-end justify-center gap-3">
            <Floppy
              decorative
              size={140}
              color={plastic}
              title={disk.name}
              subtitle={disk.creatorLabel ? `for ${disk.creatorLabel}` : ""}
              labelStyle={labelStyleFromBackend(disk.labelStyle)}
              edition={editionFromColors(disk.colors)}
            />
          </div>
          <div className="mb-6 flex flex-col items-center gap-2">
            {disk.creatorLabel.trim() && (
              <p className="font-mono text-xs uppercase tracking-widest text-paper/90">From {disk.creatorLabel.trim()}</p>
            )}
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

          <AddControls
            variant="stack"
            photosDisabled={addPhotosDisabled}
            othersDisabled={itemLimitReached || stale}
            photosReason={reasons.photos}
            othersReason={reasons.others}
            itemLimitMessage={itemLimitReached ? messageFor("ITEM_LIMIT_REACHED") : ""}
            uploadNote={uploadNote}
            clearNoticesKey={clearTick}
            onChooseFiles={(list) => chooseFiles(list)}
            onAddPhotos={onAddPhotos}
            onAddLetter={() => {
              clearStale();
              setAdding("letter");
              onAddLetter();
            }}
            onAddLink={() => {
              clearStale();
              setAdding("link");
              onAddLink();
            }}
          />
          <p aria-hidden="true" className="mt-6 -rotate-2 font-hand text-3xl leading-7 text-paper">
            changes stay here until you save.
          </p>
        </aside>

        <section
          ref={deskRef}
          aria-label="Things on the disk"
          className={`min-w-0 flex-1 px-4 pb-16 pt-2 sm:px-8 ${dragging ? "outline-dashed outline-2 outline-paper" : ""}`}
          onDragOver={(e) => {
            if (addPhotosDisabled || !e.dataTransfer.types.includes("Files")) return;
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            setDragging(false);
            if (addPhotosDisabled || !e.dataTransfer.types.includes("Files")) return;
            e.preventDefault();
            chooseFiles(e.dataTransfer.files);
          }}
        >
          {files.length === 0 && uploadRows.length === 0 ? (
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
              {uploadRows.map((row, i) => (
                <UploadRow
                  key={row.fileId}
                  row={row}
                  rotate={UPLOAD_ROTATIONS[i % UPLOAD_ROTATIONS.length]}
                  needsFile={needsFileForRetry(row.fileId)}
                  onCancel={(id) => void cancelUploadRow(id)}
                  onRetry={(id, file) => retryUploadRow(id, file)}
                  onRemove={(id) => void cancelUploadRow(id)}
                />
              ))}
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
                      onOpen={() => openItem(f.fileId)}
                      onRemove={() => void removeItem(f.fileId)}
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
                      onOpen={() => openItem(f.fileId)}
                      onEdit={() => editItem(f.fileId)}
                      onRemove={() => void removeItem(f.fileId)}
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
                    onEdit={() => editItem(f.fileId)}
                    onRemove={() => void removeItem(f.fileId)}
                  />
                );
              })}
            </ul>
          )}
        </section>
      </div>
      <UploadAnnouncer ignore={(n) => n.level === "status" && n.message.endsWith(" did not upload")} />
      <LiveRegion message={announcement.text ? announcement.text + (announcement.n % 2 ? "" : "\u00a0") : ""} />
      {itemError ? (
        <div className="fixed bottom-4 left-1/2 z-40 w-[min(28rem,92vw)] -translate-x-1/2">
          <Notice level="alert" onDismiss={() => setItemError(null)}>
            {itemError}
          </Notice>
        </div>
      ) : null}
      {editingFile && (editingFile.type === "note" || editingFile.type === "link") ? (
        <AddItemDialog
          diskId={diskId}
          kind={editingFile.type === "note" ? "letter" : "link"}
          editing={editingFile}
          onClose={() => setEditingId(null)}
          onAdded={(file) => {
            focusNewRef.current = file.fileId;
            setEditingId(null);
            announce(
              editingFile.type === "note"
                ? "Letter changed. Recipients still see the last saved version until you save."
                : "Link changed. Recipients still see the last saved version until you save.",
            );
          }}
          onConflict={(code) => {
            if (code !== "STALE_WRITE") void loadFiles(diskId);
          }}
        />
      ) : null}
      {adding ? (
        <AddItemDialog
          diskId={diskId}
          kind={adding}
          onClose={() => setAdding(null)}
          onAdded={(file) => {
            focusNewRef.current = file.fileId;
            setAdding(null);
            announce(adding === "letter" ? "Letter added" : "Link added");
            refreshDisk();
          }}
          onConflict={(code) => {
            if (code !== "STALE_WRITE") {
              refreshDisk();
              void loadFiles(diskId);
            }
          }}
        />
      ) : null}
      {leave.asking ? (
        <LeaveDialog
          unsaved={dirty}
          uploadNames={uploadRows.map((u) => u.fileName)}
          saving={saving}
          saveBlocked={stale}
          onStay={leave.stay}
          onSaveAndLeave={() => void saveAndLeave()}
          onLeave={leave.leave}
        />
      ) : null}
      {openFile ? <ItemModal file={openFile} onClose={() => setOpenItem(null)} onEdit={editItem} onRemove={(id) => void removeItem(id)} /> : null}
    </Screen>
  );
}
