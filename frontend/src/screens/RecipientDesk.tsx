import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { PublishedView } from "../api/shared";
import Crt from "../components/Crt";
import { playEject } from "../lib/soundEngine";
import DeskSurface, { type DeskFile } from "../components/DeskSurface";
import Floppy from "../components/Floppy";
import ItemModal from "../components/ItemModal";
import KeepButton from "../components/KeepButton";
import LiveRegion from "../components/LiveRegion";
import RecipientBar from "../components/RecipientBar";
import Screen, { ScreenHeading } from "../components/Screen";
import Sticky from "../components/Sticky";
import { orderDeskItems, ZONE_WIDTH } from "../lib/deskLayout";
import { editionFromColors, labelStyleFromBackend, PLASTIC_HEX, plasticFromColors } from "../lib/diskOptions";
import { isNavigableUrl } from "../lib/links";
import { screenTitles } from "../router/routes";
import { useStore } from "../store";
import { useRecipientStore } from "../store/recipientStore";

interface RecipientDeskProps {
  view: PublishedView;
  /** "Eject": back to the sleeve. The flow moves focus to its h1. */
  onEject: () => void;
}

const FALLBACK_COLUMNS = 3;

function useColumns(ref: React.RefObject<HTMLElement | null>): number {
  const [cols, setCols] = useState(FALLBACK_COLUMNS);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      const w = el.clientWidth;
      setCols(Number.isFinite(w) && w > 0 ? Math.max(1, Math.floor(w / ZONE_WIDTH)) : FALLBACK_COLUMNS);
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref]);
  return cols;
}

function itemCountText(n: number): string {
  return `${n} ${n === 1 ? "ITEM" : "ITEMS"}`;
}

/**
 * The recipient's desk (Requirement 8): a warm desk with a small CRT, the disk and the published
 * files laid out by `computeDeskLayout`. Read-only: no Add, Edit, Remove, Save, Rename, Share,
 * capacity or upload controls. Preview URLs come from the view in memory and nowhere else.
 */
export default function RecipientDesk({ view, onEject }: RecipientDeskProps) {
  const muted = useStore((s) => s.muted);
  const setMuted = useStore((s) => s.setMuted);
  const deskRef = useRef<HTMLElement>(null);
  const cols = useColumns(deskRef);
  const [announcement, setAnnouncement] = useState({ text: "", n: 0 });
  const { disk } = view;
  const from = disk.creatorLabel.trim();

  const ordered = useMemo(
    () => orderDeskItems(view.files.map((f, i) => ({ ...f, addedInGeneration: i }))),
    [view.files],
  );
  const deskFiles = useMemo<DeskFile[]>(() => ordered, [ordered]);

  const inPreview = useRecipientStore((s) => s.source?.kind === "preview");
  const openItemFileId = useRecipientStore((s) => s.openItemFileId);
  const openFile = openItemFileId ? ordered.find((f) => f.fileId === openItemFileId) : undefined;

  // Requirement 9.8: if a refresh drops the open file, the modal is already unmounted (it renders
  // only for a file in the view). Clear the id and move focus to the next object.
  const prevIds = useRef<string[]>([]);
  useEffect(() => {
    const ids = ordered.map((f) => f.fileId);
    const openId = useRecipientStore.getState().openItemFileId;
    if (openId && !ids.includes(openId)) {
      const was = prevIds.current.indexOf(openId);
      useRecipientStore.getState().setOpenItem(null);
      const items = deskRef.current?.querySelectorAll<HTMLElement>("ul > li");
      const next = items?.[Math.max(0, Math.min(was < 0 ? 0 : was, ids.length - 1))];
      const target = next?.querySelector<HTMLElement>("button, a[href]");
      (target ?? document.querySelector<HTMLElement>("main h1"))?.focus();
    }
    prevIds.current = ids;
  }, [ordered]);

  const plastic = PLASTIC_HEX[plasticFromColors(disk.colors)];
  const count = ordered.length;

  // One refresh after an image error, then never again for this visit (Requirement 8.13).
  const onPreviewError = () => {
    const store = useRecipientStore.getState();
    if (store.refreshedAfterImageError) return;
    store.markImageRefresh();
    void store.refresh();
  };

  const announce = (text: string) => setAnnouncement((a) => ({ text, n: a.n + 1 }));
  const copyLink = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url.trim());
      announce("Link copied");
    } catch {
      announce("Couldn't copy the link");
    }
  };

  return (
    <Screen title={screenTitles.shared} customHeading className="desk-felt flex min-h-screen w-full flex-col text-paper">
      <ScreenHeading className="sr-only">{`Desk for ${disk.name}`}</ScreenHeading>
      <RecipientBar diskName={disk.name} creatorLabel={from} muted={muted} onToggleMute={() => setMuted(!muted)} />
      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        <aside aria-label="Floppy drive" className="w-full shrink-0 p-6 lg:w-[340px]">
          <Crt width={300} style={{ maxWidth: "100%" }} diskName="DISK A:" diskColor={plastic}>
            <div className="glow text-[22px] leading-[1.1]">
              <p className="break-words">{`A:\\${disk.name}`}</p>
              <p className="text-phos-dim">{itemCountText(count)}</p>
              <p>{count === 0 ? "DISK EMPTY" : "DISK READY"}</p>
            </div>
          </Crt>
          <div aria-hidden="true" className="ml-4 mt-8" style={{ filter: "drop-shadow(0 12px 14px rgba(0,0,0,.45))", transform: "rotate(-4deg)" }}>
            <Floppy
              decorative
              size={170}
              color={plastic}
              title={disk.name}
              subtitle={from ? `for ${from}` : ""}
              labelStyle={labelStyleFromBackend(disk.labelStyle)}
              edition={editionFromColors(disk.colors)}
            />
          </div>
          {from ? <p className="mt-4 font-hand text-3xl leading-7 text-paper">From {from}.</p> : null}
          <button
            type="button"
            onClick={() => {
              playEject();
              onEject();
            }}
            className="mt-4 min-h-8 px-2 font-mono text-xs uppercase tracking-widest text-paper underline underline-offset-4"
          >
            Eject
          </button>
        </aside>

        <section ref={deskRef} aria-label="Things on the floppy" className="min-w-0 flex-1 px-4 pb-16 pt-2 sm:px-8">
          {count === 0 ? (
            <div className="mt-10 flex flex-wrap items-start gap-10">
              <p className="flex min-h-[240px] w-full max-w-[420px] items-center justify-center border-2 border-dashed border-paper/70 p-4 text-center font-hand text-4xl leading-9 text-paper">
                nothing on the desk yet
              </p>
              <Sticky rotate={-3} width={230} className="mt-6 max-w-full">
                This floppy is empty. {from || "The sender"} may still be filling it. Try this link again later.
              </Sticky>
            </div>
          ) : (
            <DeskSurface
              files={deskFiles}
              cols={cols}
              single={count === 1}
              onOpen={(id) => useRecipientStore.getState().setOpenItem(id)}
              onPreviewError={onPreviewError}
              linkExtra={(f) =>
                isNavigableUrl(f.url) ? (
                  <button
                    type="button"
                    onClick={inPreview ? undefined : () => void copyLink(f.url ?? "")}
                    disabled={inPreview}
                    aria-describedby={inPreview ? "preview-keep-off" : undefined}
                    className="mt-2 min-h-8 px-2 font-mono text-xs uppercase tracking-widest text-paper underline underline-offset-4"
                  >
                    {`Copy link: ${f.label ?? ""}`}
                  </button>
                ) : null
              }
            />
          )}
          {inPreview && ordered.some((f) => isNavigableUrl(f.url)) ? (
            <p id="preview-keep-off" className="mt-4 font-mono text-xs uppercase tracking-widest text-paper/90">
              Keep this is off in preview.
            </p>
          ) : null}
          {count > 0 ? (
            <p className="mt-8 font-mono text-xs uppercase tracking-widest text-paper/90">
              Tab to move between items · Enter to open · Esc to put it back
            </p>
          ) : null}
        </section>
      </div>
      {openFile ? (
        <ItemModal
          file={{ ...openFile, downloadUrl: openFile.previewUrl }}
          onClose={() => useRecipientStore.getState().setOpenItem(null)}
          closeLabel="Put it back"
          footer={<KeepButton file={openFile} />}
        />
      ) : null}
      <LiveRegion message={announcement.text ? announcement.text + (announcement.n % 2 ? "" : "\u00a0") : ""} />
    </Screen>
  );
}
