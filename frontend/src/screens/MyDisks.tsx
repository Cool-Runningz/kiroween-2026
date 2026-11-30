import { useEffect, useMemo, useState } from "react";
import Btn from "../components/Btn";
import Floppy from "../components/Floppy";
import LiveRegion from "../components/LiveRegion";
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
import { isGhostEdition, labelStyleFromBackend, PLASTIC_HEX, plasticFromColors } from "../lib/diskOptions";
import { messageFor } from "../lib/errorMessages";
import Link from "../router/Link";
import { navigate } from "../router/navigation";
import { routePaths } from "../router/routes";
import { useStore } from "../store";

// My Disks frame (bn5yPNEEqeyuB6NrjFPRxD). Share, Rename and Delete are not here yet:
// Share is Phase 5, Rename and Delete arrive with task 15.3.

const ROTATIONS = [-2, 1.5, -1, 2];
const mono = "font-mono text-xs uppercase tracking-widest";
const linkButton = "underline underline-offset-4";

function DiskCard({ disk, index }: { disk: PublicDisk; index: number }) {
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
        className="transition hover:-translate-y-2"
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
          ghost={isGhostEdition(disk.colors)}
        />
      </div>
      <div className="-mt-3 bg-paper px-4 py-3 text-ink shadow-lg">
        <p className="font-mono text-[10px] uppercase tracking-widest text-ink/70">{counts}</p>
        <p className="mt-0.5 flex items-center gap-2 font-mono text-[10px] uppercase tracking-widest">
          <span
            aria-hidden="true"
            className={`inline-block h-2 w-2 rounded-full ${disk.savedAt ? "bg-felt" : "bg-tomato"}`}
          />
          {savedStatus(disk.savedAt)}
        </p>
        <div className="mt-3 flex gap-3 font-mono text-[11px] uppercase tracking-widest">
          <Link to={routePaths.disk(disk.diskId)} aria-label={`Edit ${disk.name}`} className={linkButton}>
            Edit
          </Link>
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

  useEffect(() => {
    void loadDisks();
  }, [loadDisks]);

  const shelf = useMemo(() => sortDisks(filterDisks(disks, query), sort), [disks, query, sort]);
  const loading = status === "idle" || status === "loading";
  const shelfEmpty = status === "ready" && disks.length === 0;
  const noMatch = status === "ready" && disks.length > 0 && shelf.length === 0;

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
    <Screen title="My disks" customHeading className="desk-felt relative min-h-screen w-full px-14 py-10 text-paper">
      <header className="flex items-end justify-between">
        <div>
          <p aria-hidden="true" className="font-hand text-4xl text-mustard">
            your shelf
          </p>
          <ScreenHeading className="font-display text-7xl font-extrabold leading-none tracking-tight">
            My disks
          </ScreenHeading>
        </div>
        <div className={`flex items-center gap-5 ${mono}`}>
          <label className="flex items-center gap-2 border-b-2 border-paper pb-1">
            <span>Find</span>
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="disk name"
              className="w-44 bg-transparent normal-case outline-none placeholder:text-paper/80"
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

      <p className="mt-4 max-w-xl font-mono text-[11px] uppercase tracking-widest text-paper/80">
        This browser keeps the private edit links for these disks. Bookmark yours, or copy it somewhere safe.{" "}
        <button type="button" onClick={forgetBrowser} className={`${linkButton} uppercase`}>
          Forget this browser
        </button>
      </p>

      <LiveRegion message={announcement} visible={loading} className="mt-10 font-mono text-sm uppercase tracking-widest" />

      {status === "error" && errorCode !== "UNAUTHORIZED" && (
        <div role="alert" className="mt-10 max-w-prose bg-paper p-4 text-ink shadow-[3px_3px_0_var(--color-ink)]">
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
                Make a disk
              </Btn>
            </div>
          )}
        </div>
      )}

      {shelf.length > 0 && (
        <ul aria-label="Your disks" className="mt-10 grid grid-cols-4 gap-x-8 gap-y-14">
          {shelf.map((disk, i) => (
            <DiskCard key={disk.diskId} disk={disk} index={i} />
          ))}
        </ul>
      )}
    </Screen>
  );
}
