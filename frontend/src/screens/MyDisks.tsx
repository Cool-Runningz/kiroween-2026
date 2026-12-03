import { useEffect, useMemo, useState } from "react";
import DeleteDialog from "../components/DeleteDialog";
import RenameDialog from "../components/RenameDialog";
import ShareDialog from "../components/ShareDialog";
import Btn from "../components/Btn";
import Floppy from "../components/Floppy";
import LiveRegion from "../components/LiveRegion";
import Wordmark from "../components/Wordmark";
import Screen, { ScreenHeading } from "../components/Screen";
import Sleeve from "../components/Sleeve";
import type { PublicDisk } from "../api/disks";
import {
  filterDisks,
  formatBytes,
  formatItemCount,
  savedStatus,
  sortDisks,
  type DiskSort,
} from "../lib/diskList";
import { editionFromColors, labelStyleFromBackend, PLASTIC_HEX, plasticFromColors } from "../lib/diskOptions";
import { messageFor } from "../lib/errorMessages";
import Link from "../router/Link";
import { navigate } from "../router/navigation";
import { routePaths } from "../router/routes";
import { useStore } from "../store";

// My Disks frame (bn5yPNEEqeyuB6NrjFPRxD). Share opens ShareDialog; the status line is text, never color alone.

const ROTATIONS = [-2, 1.5, -1, 2];
const mono = "font-mono text-xs uppercase tracking-widest";
const linkButton = "underline underline-offset-4";

function DiskCard({
  disk,
  index,
  onRename,
  onShare,
  onDelete,
}: {
  disk: PublicDisk;
  index: number;
  onRename: (disk: PublicDisk) => void;
  onShare: (disk: PublicDisk) => void;
  onDelete: (disk: PublicDisk) => void;
}) {
  const counts = [
    disk.activeItemCount === undefined ? null : formatItemCount(disk.activeItemCount),
    formatBytes(disk.totalWorkingSize),
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <li>
      <h2 className="sr-only">{disk.name}</h2>
      <div
        className="motion-safe:transition motion-safe:hover:-translate-y-2"
        style={{
          transform: `rotate(${ROTATIONS[index % ROTATIONS.length]}deg)`,
          filter: "drop-shadow(0 14px 14px rgba(0,0,0,.45))",
        }}
      >
        <Floppy
          decorative
          size={250}
          color={PLASTIC_HEX[plasticFromColors(disk.colors)]}
          labelStyle={labelStyleFromBackend(disk.labelStyle)}
          title={disk.name}
          subtitle={disk.creatorLabel}
          edition={editionFromColors(disk.colors)}
        />
      </div>
      <div className="on-paper -mt-3 bg-paper px-4 py-3 text-ink shadow-lg">
        {editionFromColors(disk.colors) === "kiro" && <p className="sr-only">Kiro Edition</p>}
        <p className="font-mono text-xs uppercase tracking-widest text-ink/70">{counts}</p>
        <p className="mt-0.5 flex items-center gap-2 font-mono text-xs uppercase tracking-widest">
          <span
            aria-hidden="true"
            className={`inline-block h-2 w-2 rounded-full ${disk.savedAt ? "bg-felt" : "bg-tomato"}`}
          />
          {savedStatus(disk.savedAt)}
        </p>
        {disk.savedAt && (
          <p className="mt-0.5 font-mono text-xs uppercase tracking-widest" data-disk-sharing={disk.diskId}>
            {disk.sharingEnabled ? "Shared" : "Link off"}
          </p>
        )}
        <div className="mt-3 flex flex-wrap gap-x-3 gap-y-2 font-mono text-xs uppercase tracking-widest">
          <Link
            to={routePaths.disk(disk.diskId)}
            aria-label={`Edit ${disk.name}`}
            data-disk-edit={disk.diskId}
            className={linkButton}
          >
            Edit
          </Link>
          <button type="button" aria-label={`Rename ${disk.name}`} onClick={() => onRename(disk)} className={linkButton}>
            Rename
          </button>
          <button
            type="button"
            aria-label={`Share ${disk.name}`}
            data-disk-share={disk.diskId}
            onClick={() => onShare(disk)}
            className={linkButton}
          >
            Share
          </button>
          <button
            type="button"
            aria-label={`Delete ${disk.name}`}
            onClick={() => onDelete(disk)}
            className={`ml-auto text-[#a8321c] ${linkButton}`}
          >
            Delete
          </button>
        </div>
      </div>
    </li>
  );
}

export default function MyDisks() {
  const disks = useStore((s) => s.disks);
  const status = useStore((s) => s.disksStatus);
  const errorCode = useStore((s) => s.disksError);
  const loadDisks = useStore((s) => s.loadDisks);
  const clearDisks = useStore((s) => s.clearDisks);
  const forget = useStore((s) => s.forget);

  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<DiskSort>("date");
  const [renaming, setRenaming] = useState<PublicDisk | null>(null);
  const [deleting, setDeleting] = useState<PublicDisk | null>(null);
  const [sharing, setSharing] = useState<{ diskId: string; name: string } | null>(null);
  const replaceDisk = useStore((s) => s.replaceDisk);
  const removeDisk = useStore((s) => s.removeDisk);
  // Set when a dialog finishes. The effect below runs after the dialog (and its inert backdrop) is gone.
  const [after, setAfter] = useState<{ notice: string; focusDiskId?: string | null } | null>(null);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    void loadDisks();
  }, [loadDisks]);

  const shelf = useMemo(() => sortDisks(filterDisks(disks, query), sort), [disks, query, sort]);
  const loading = status === "idle" || status === "loading";
  const shelfEmpty = status === "ready" && disks.length === 0;
  const noMatch = status === "ready" && disks.length > 0 && shelf.length === 0;

  useEffect(() => {
    if (!after) return;
    setNotice(after.notice);
    if (after.focusDiskId !== undefined) {
      const newDisk = document.querySelector<HTMLElement>('header a[href$="/disks/new"]');
      const card = after.focusDiskId
        ? document.querySelector<HTMLElement>(`[data-disk-edit="${CSS.escape(after.focusDiskId)}"]`)
        : null;
      (card ?? newDisk)?.focus();
    }
    setAfter(null);
  }, [after]);

  const finishRename = (updated: PublicDisk) => {
    replaceDisk(updated);
    setRenaming(null);
    setAfter({ notice: `Renamed to ${updated.name}. Recipients see the new name after you save the disk.` });
  };

  // ModalShell returns focus to the Share button that opened the dialog. If that disk is gone, go to the next card.
  const closeShare = () => {
    const current = sharing;
    setSharing(null);
    if (!current || disks.some((d) => d.diskId === current.diskId)) return;
    const i = shelf.findIndex((d) => d.diskId === current.diskId);
    const next = shelf[i + 1] ?? shelf[i - 1];
    setAfter({ notice: "", focusDiskId: next && next.diskId !== current.diskId ? next.diskId : null });
  };

  const finishDelete = (diskId: string) => {
    const gone = disks.find((d) => d.diskId === diskId);
    const i = shelf.findIndex((d) => d.diskId === diskId);
    const next = shelf[i + 1] ?? shelf[i - 1];
    removeDisk(diskId);
    setDeleting(null);
    setAfter({
      notice: gone ? `${gone.name} was deleted.` : "The disk was deleted.",
      focusDiskId: next && next.diskId !== diskId ? next.diskId : null,
    });
  };

  const forgetBrowser = () => {
    forget();
    clearDisks();
    navigate(routePaths.landing());
  };

  let announcement = "";
  if (loading) announcement = "Loading your disks";
  else if (status === "ready" && !shelfEmpty) {
    announcement = `${shelf.length} ${shelf.length === 1 ? "disk" : "disks"} shown`;
  }

  const sortButton = (value: DiskSort, label: string) => {
    const active = sort === value;
    return (
      <button
        type="button"
        aria-pressed={active}
        onClick={() => setSort(value)}
        className={`${linkButton} ${active ? "font-bold" : ""}`}
      >
        {label}
        {active && <span aria-hidden="true"> ▾</span>}
      </button>
    );
  };

  return (
    <Screen title="My disks" customHeading className="desk-felt relative min-h-screen w-full px-14 pb-10 pt-28 text-paper">
      <Wordmark className="absolute left-6 top-7 z-20 lg:left-12" />
      <header className="flex flex-wrap items-end justify-between gap-x-8 gap-y-6">
        <div>
          <p aria-hidden="true" className="font-hand text-4xl text-mustard">
            your shelf
          </p>
          <ScreenHeading className="font-display text-7xl font-extrabold leading-none tracking-tight">
            My disks
          </ScreenHeading>
        </div>
        <div className={`flex flex-wrap items-center gap-x-5 gap-y-3 ${mono}`}>
          <label className="flex items-center gap-2 border-b-2 border-paper pb-1">
            <span>Find</span>
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="disk name"
              className="w-44 bg-transparent normal-case placeholder:text-paper/80"
            />
          </label>
          <div role="group" aria-label="Sort by" className="flex items-center gap-3">
            {sortButton("date", "Date")}
            {sortButton("name", "Name")}
          </div>
          <Btn variant="paper" to={routePaths.diskNew()}>
            + New disk
          </Btn>
        </div>
      </header>

      <p className="mt-4 max-w-xl font-mono text-xs uppercase tracking-widest text-paper/90">
        This browser keeps the private edit links for these disks. Bookmark yours, or copy it somewhere safe.{" "}
        <button type="button" onClick={forgetBrowser} className={`${linkButton} uppercase`}>
          Forget this browser
        </button>
      </p>

      <LiveRegion message={announcement} visible={loading} className="mt-10 font-mono text-sm uppercase tracking-widest" />

      <LiveRegion message={notice} />

      {status === "error" && errorCode !== "UNAUTHORIZED" && (
        <div role="alert" className="on-paper mt-10 max-w-prose bg-paper p-4 text-ink shadow-[3px_3px_0_var(--color-ink)]">
          <p>{messageFor(errorCode ?? "")}</p>
          <p className="mt-3">
            <Btn variant="primary" onClick={() => void loadDisks()}>
              Try again
            </Btn>
          </p>
        </div>
      )}

      {(shelfEmpty || noMatch) && (
        <div className="mt-10 flex flex-col items-center py-10 text-center">
          {shelfEmpty && (
            <div className="mt-32">
              <Sleeve />
            </div>
          )}
          <h2 className="mt-10 font-display text-5xl font-extrabold leading-none tracking-tight">
            {shelfEmpty ? "Your shelf is empty." : `No disks match "${query.trim()}".`}
          </h2>
          <p className="mt-3 max-w-md text-lg text-paper/90">
            {shelfEmpty
              ? "Make your first disk and it will live here. This browser keeps the private link that gets you back to it."
              : "Try a different name."}
          </p>
          {shelfEmpty && (
            <div className="mt-6">
              <Btn variant="paper" to={routePaths.diskNew()}>
                Make a floppy disk
              </Btn>
            </div>
          )}
        </div>
      )}

      {shelf.length > 0 && (
        <ul aria-label="Your disks" className="mt-10 grid grid-cols-4 gap-x-8 gap-y-14">
          {shelf.map((disk, i) => (
            <DiskCard key={disk.diskId} disk={disk} index={i} onRename={setRenaming}
              onShare={(d) => setSharing({ diskId: d.diskId, name: d.name })}
              onDelete={setDeleting} />
          ))}
        </ul>
      )}

      {renaming && <RenameDialog disk={renaming} onClose={() => setRenaming(null)} onRenamed={finishRename} />}
      {sharing && <ShareDialog diskId={sharing.diskId} diskName={sharing.name} onClose={closeShare} />}
      {deleting && <DeleteDialog disk={deleting} onClose={() => setDeleting(null)} onDeleted={finishDelete} />}
    </Screen>
  );
}
