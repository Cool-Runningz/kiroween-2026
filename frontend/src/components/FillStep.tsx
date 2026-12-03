import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { PublicDisk } from "../api/disks";
import type { PublicFile } from "../api/files";
import { editName, noteTitle, removeName } from "../lib/accessibleNames";
import { addDisabledReasons, bytesToMb, capacityState, ITEM_LIMIT } from "../lib/capacity";
import { orderDeskItems } from "../lib/deskLayout";
import { messageFor, NETWORK_ERROR } from "../lib/errorMessages";
import { cancelUploadRow, needsFileForRetry, retryUploadRow, startUploads } from "../lib/uploadController";
import { uploadStatusNote } from "../lib/uploadMachine";
import { useRemoveItem } from "../lib/useRemoveItem";
import { useStore } from "../store";
import AddControls from "./AddControls";
import AddItemDialog from "./AddItemDialog";
import Notice from "./Notice";
import UploadAnnouncer from "./UploadAnnouncer";
import UploadRow from "./UploadRow";

export interface FillStepProps {
  diskId: string;
  disk: PublicDisk;
  /** True after STALE_WRITE: every write is blocked until the disk is reloaded. */
  stale: boolean;
  /** Re-read the disk so counts and capacity follow a change. */
  refreshDisk: () => void;
  announce: (text: string) => void;
  /** Move focus to "Reload floppy" in the stale banner. */
  focusReload: () => void;
  /** Id the Save button points `aria-describedby` at while uploads are pending. */
  uploadNoteId: string;
  /** Changes after each successful Save, which clears earlier messages and notices. */
  savedTick?: number;
}

const NO_FILES: PublicFile[] = [];
const KIND_LABEL = { photo: "Photo", note: "Letter", link: "Link" } as const;
const ROW_BUTTON = "inline-flex min-h-11 min-w-11 items-center justify-center px-3 font-mono text-xs uppercase tracking-widest underline underline-offset-4";

function titleOf(file: PublicFile): string {
  if (file.type === "photo") return file.fileName ?? "Photo";
  if (file.type === "note") return noteTitle(file.text);
  return file.label ?? "Link";
}

/**
 * The Disk Editor's Fill step (frame "Fill it up."): the add controls, upload rows and the plain
 * list "On the floppy". The list is in creator order from `orderDeskItems`; it has no reorder controls.
 * It sits in the page flow, so a long list scrolls with the page and is never clipped.
 */
export default function FillStep({ diskId, disk, stale, refreshDisk, announce, focusReload, uploadNoteId, savedTick = 0 }: FillStepProps) {
  const loadFiles = useStore((s) => s.loadFiles);
  const filesStatus = useStore((s) => s.filesStatusByDisk[diskId] ?? "idle");
  const filesError = useStore((s) => s.filesErrorByDisk[diskId] ?? null);
  const cachedFiles = useStore((s) => s.filesByDisk[diskId]);
  const uploads = useStore((s) => s.uploads);
  const files = cachedFiles ?? NO_FILES;

  const [adding, setAdding] = useState<"letter" | "link" | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const listRef = useRef<HTMLOListElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const [clearTick, setClearTick] = useState(0);
  const focusNewRef = useRef<string | null>(null);
  const removedRef = useRef<number | null>(null);

  useEffect(() => {
    if (useStore.getState().filesStatusByDisk[diskId] !== "ready") void loadFiles(diskId);
  }, [diskId, loadFiles]);

  // The next action or a successful Save makes an earlier message ("Letter removed…") stale.
  const clearStale = useCallback(() => {
    announce("");
    setClearTick((n) => n + 1);
  }, [announce]);
  const firstSave = useRef(savedTick);
  useEffect(() => {
    if (savedTick !== firstSave.current) clearStale();
  }, [savedTick, clearStale]);

  const ordered = useMemo(() => orderDeskItems(files), [files]);
  const uploadRows = useMemo(() => Object.values(uploads).filter((u) => u.diskId === diskId), [uploads, diskId]);

  const { removeItem, itemError, setItemError } = useRemoveItem({
    diskId,
    ordered,
    announce,
    refreshDisk,
    onBlockedByStale: focusReload,
    onRemoved: (index) => {
      removedRef.current = index;
    },
  });

  const addGroupButton = () =>
    rootRef.current?.querySelector<HTMLElement>('[aria-label="Add to the floppy"] button:not([disabled])') ?? null;
  const rowTarget = (index: number): HTMLElement | null => {
    const rows = listRef.current?.querySelectorAll<HTMLElement>(":scope > li") ?? [];
    return rows[index]?.querySelector<HTMLElement>("button") ?? null;
  };

  // After a remove: focus the next row's first button, or the add controls when the list is empty.
  useEffect(() => {
    const index = removedRef.current;
    if (index === null || cachedFiles === undefined) return;
    removedRef.current = null;
    const count = listRef.current?.children.length ?? 0;
    (count > 0 ? rowTarget(Math.min(index, count - 1)) : addGroupButton())?.focus();
  });
  // After an add or an edit: the dialog has closed; move focus on to the new row.
  const newId = focusNewRef.current;
  useEffect(() => {
    if (adding !== null || editingId !== null || !newId) return;
    const index = ordered.findIndex((f) => f.fileId === newId);
    if (index < 0) return;
    focusNewRef.current = null;
    rowTarget(index)?.focus();
  });

  const itemCount = disk.activeItemCount ?? files.length;
  const capacity = capacityState(bytesToMb(disk.totalWorkingSize));
  const itemLimitReached = itemCount >= ITEM_LIMIT;
  const reasons = addDisabledReasons({ full: capacity.full, itemLimitReached, stale });
  const photosDisabled = capacity.full || itemLimitReached || stale;

  const chooseFiles = useCallback(
    (list: readonly File[]) => {
      if (list.length > 0 && !photosDisabled) {
        announce(""); // notices from this batch arrive right away, so only the message is cleared
        startUploads(diskId, [...list]);
      }
    },
    [diskId, photosDisabled, announce],
  );

  const editItem = (fileId: string) => {
    if (useStore.getState().staleDisk[diskId]) {
      focusReload();
      return;
    }
    setItemError(null);
    clearStale();
    setEditingId(fileId);
  };
  const editingFile = editingId ? ordered.find((f) => f.fileId === editingId) : undefined;
  const loadFailed = filesStatus === "error" && cachedFiles === undefined;

  return (
    <div
      ref={rootRef}
      className={`space-y-5 ${dragging ? "outline-dashed outline-2 outline-offset-4 outline-ink" : ""}`}
      onDragOver={(e) => {
        if (photosDisabled || !e.dataTransfer.types.includes("Files")) return;
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => {
        setDragging(false);
        if (photosDisabled || !e.dataTransfer.types.includes("Files")) return;
        e.preventDefault();
        chooseFiles(Array.from(e.dataTransfer.files));
      }}
    >
      <h2 className="font-display text-4xl font-extrabold leading-none tracking-tight lg:text-5xl">Fill it up.</h2>

      <div>
        <AddControls
          variant="tiles"
          photosDisabled={photosDisabled}
          othersDisabled={itemLimitReached || stale}
          photosReason={reasons.photos}
          othersReason={reasons.others}
          itemLimitMessage={itemLimitReached ? messageFor("ITEM_LIMIT_REACHED") : ""}
          uploadNote={uploadStatusNote(uploads, diskId)}
          uploadNoteId={uploadNoteId}
          clearNoticesKey={clearTick}
          hint="Choose files, or drop them anywhere on this panel."
          textClassName="text-ink"
          onChooseFiles={chooseFiles}
          onAddLetter={() => {
            clearStale();
            setAdding("letter");
          }}
          onAddLink={() => {
            clearStale();
            setAdding("link");
          }}
        />
      </div>

      {uploadRows.length > 0 ? (
        <ul aria-label="Uploading" className="space-y-2">
          {uploadRows.map((row) => (
            <UploadRow
              key={row.fileId}
              layout="row"
              row={row}
              needsFile={needsFileForRetry(row.fileId)}
              onCancel={(id) => void cancelUploadRow(id)}
              onRetry={(id, file) => retryUploadRow(id, file)}
              onRemove={(id) => void cancelUploadRow(id)}
            />
          ))}
        </ul>
      ) : null}

      {itemError ? (
        <Notice level="alert" onDismiss={() => setItemError(null)}>
          {itemError}
        </Notice>
      ) : null}

      {loadFailed ? (
        <div role="alert" className="border-l-4 border-tomato bg-tomato/10 px-3 py-2 text-sm">
          <p>{messageFor(filesError ?? NETWORK_ERROR)}</p>
          <button type="button" onClick={() => void loadFiles(diskId)} className={`${ROW_BUTTON} -ml-3`}>
            Try again
          </button>
        </div>
      ) : cachedFiles === undefined ? (
        <p className="font-mono text-xs uppercase tracking-widest">Loading what is on the floppy…</p>
      ) : files.length === 0 ? (
        <p className="border-y-2 border-ink py-4 text-sm">Nothing on the floppy yet. Add a photo, a letter or a link.</p>
      ) : (
        <ol aria-label="On the floppy" ref={listRef} className="divide-y-2 divide-ink border-y-2 border-ink">
          {ordered.map((f, i) => {
            const title = titleOf(f);
            return (
              <li key={f.fileId} data-file-id={f.fileId} className="flex flex-wrap items-center gap-x-3 gap-y-0 py-1 sm:flex-nowrap">
                <span aria-hidden="true" className="w-6 shrink-0 font-mono text-xs text-ink/70">
                  {String(i + 1).padStart(2, "0")}
                </span>
                <span title={title} className="min-w-0 flex-1 truncate font-display text-base font-semibold lg:text-lg">
                  {title}
                </span>
                <span className="shrink-0 font-mono text-xs uppercase">{KIND_LABEL[f.type]}</span>
                {f.type === "photo" ? null : (
                  <button type="button" aria-label={editName(f.type, title)} onClick={() => editItem(f.fileId)} className={ROW_BUTTON}>
                    Edit
                  </button>
                )}
                <button
                  type="button"
                  aria-label={removeName(f.type, title)}
                  onClick={() => void removeItem(f.fileId)}
                  className={`${ROW_BUTTON} text-[#a8321c]`}
                >
                  Remove
                </button>
              </li>
            );
          })}
        </ol>
      )}

      <UploadAnnouncer ignore={(n) => n.level === "status" && n.message.endsWith(" did not upload")} />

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
                ? "Letter changed. Recipients still see the last published version until you publish."
                : "Link changed. Recipients still see the last published version until you publish.",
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
    </div>
  );
}
