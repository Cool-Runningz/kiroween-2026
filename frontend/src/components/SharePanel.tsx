import { useRef, useState } from "react";
import { messageFor } from "../lib/errorMessages";
import { useSharing } from "../lib/useSharing";
import DialogBtn from "./DialogBtn";
import LiveRegion from "./LiveRegion";
import NewLinkDialog from "./NewLinkDialog";
import Notice from "./Notice";

export interface SharePanelProps {
  diskId: string;
  diskName: string;
}

const NEEDS_NEW_LINK = "This link can't be shown any more. Make a new link to get one you can copy.";
const OFF_FIELD = "No link while sharing is off";

/**
 * The content of the Share dialog: link field, copy, the sharing switch and "Make a new link".
 * It owns `useSharing`, so the Share_Link lives only in this component's state and is dropped on unmount.
 * Markup and copy from the Share dialog frame (Magic Patterns mKPu9TjDn2kgpohwgc4aLg) and design.md.
 * The link is never logged or stored.
 */
export default function SharePanel({ diskId, diskName }: SharePanelProps) {
  const sharing = useSharing(diskId);
  const { state, shareLink, busy } = sharing;
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const [announceCount, setAnnounceCount] = useState(0);
  const [copyFailed, setCopyFailed] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [madeWhileOff, setMadeWhileOff] = useState(false);

  /** The trailing no-break space lets the same text be announced again. */
  const announce = (text: string) => {
    setAnnounceCount((n) => n + 1);
    setAnnouncement(text);
  };

  const copy = async () => {
    if (!shareLink) return;
    try {
      if (!navigator.clipboard) throw new Error("no clipboard");
      await navigator.clipboard.writeText(shareLink);
      setCopyFailed(false);
      announce("Link copied to your clipboard");
    } catch {
      setCopyFailed(true);
      setAnnouncement("");
      inputRef.current?.focus();
      inputRef.current?.select();
    }
  };

  const toggle = async () => {
    setCopyFailed(false);
    setMadeWhileOff(false);
    const next = await sharing.toggle();
    if (next) announce(next.sharingEnabled ? "Sharing is on" : "Sharing is off");
  };

  const makeNewLink = async () => {
    setCopyFailed(false);
    const next = await sharing.regenerate();
    setConfirmOpen(false);
    if (!next) return;
    setMadeWhileOff(!next.sharingEnabled);
    announce(
      next.sharingEnabled
        ? "New link made. The old link no longer works."
        : "New link made. Turn sharing on to show it.",
    );
  };

  if (!state) {
    return (
      <div className="mt-7">
        {sharing.load === "error" ? (
          <Notice
            level="alert"
            action={
              <button
                type="button"
                onClick={() => void sharing.recheck()}
                className="min-h-8 shrink-0 px-1 font-mono text-xs uppercase tracking-widest underline underline-offset-4"
              >
                Try again
              </button>
            }
          >
            {sharing.error}
          </Notice>
        ) : (
          <p role="status" className="font-mono text-xs uppercase tracking-widest">
            Loading…
          </p>
        )}
      </div>
    );
  }

  const on = state.sharingEnabled;
  const needsNewLink = state.needsNewLink;
  const saved = state.saved;
  const canCopy = on && !needsNewLink && !!shareLink && !sharing.waitingForLink;

  const switchSentence = !saved
    ? messageFor("NOT_SAVED_YET")
    : on
      ? "Turning it off stops the link from opening new visits. A download that already started will finish."
      : madeWhileOff
        ? "Turn sharing on to show your new link."
        : "Turn it back on to use the same link again.";

  const readiness = needsNewLink
    ? NEEDS_NEW_LINK
    : sharing.waitingForLink
      ? "Getting your link ready…"
      : sharing.linkCheckExhausted
        ? "Your link may need a moment."
        : "";

  return (
    <>
      <div className={`mt-7 p-5 ${on ? "bg-mustard" : "border-2 border-dashed border-ink bg-ink/5"}`}>
        <p className="font-mono text-xs uppercase tracking-widest">
          {on ? "Anyone with this link can open the saved disk" : "Link is off"}
        </p>
        {needsNewLink ? (
          <p className="mt-2 border-2 border-ink bg-paper px-3 py-2 text-base leading-snug">{NEEDS_NEW_LINK}</p>
        ) : null}
        <div className="mt-2 flex items-stretch gap-3">
          {needsNewLink ? null : (
            <input
              ref={inputRef}
              readOnly
              aria-label="Share link"
              value={on && shareLink ? shareLink : OFF_FIELD}
              onFocus={(e) => {
                if (on && shareLink) e.currentTarget.select();
              }}
              className="min-w-0 flex-1 border-2 border-ink bg-paper px-3 py-2 font-type text-lg"
            />
          )}
          <DialogBtn variant="primary" disabled={!canCopy} onClick={() => void copy()} className={needsNewLink ? "ml-auto" : ""}>
            Copy link
          </DialogBtn>
        </div>
        <LiveRegion message={announcement ? announcement + (announceCount % 2 ? "" : "\u00a0") : ""} visible className="mt-2 min-h-5 font-mono text-xs uppercase tracking-widest" />
        <div role="status" aria-live="polite" aria-atomic="true" className={readiness === NEEDS_NEW_LINK ? "sr-only" : "mt-1 font-mono text-xs uppercase tracking-widest"}>
          {readiness}
        </div>
        {sharing.linkCheckExhausted && !needsNewLink ? (
          <div className="mt-2">
            <DialogBtn variant="ghost" onClick={() => void sharing.recheck()}>
              Check again
            </DialogBtn>
          </div>
        ) : null}
        {copyFailed ? (
          <Notice level="alert" className="mt-2">
            {messageFor("CLIPBOARD_FAILED")}
          </Notice>
        ) : null}
      </div>

      <ul className="mt-5 space-y-2 text-[15px] leading-snug">
        <li>• They see the last version you saved. Unsaved edits stay private until you save.</li>
        <li>• They don't need an account, and they can't change anything.</li>
      </ul>

      {sharing.error ? (
        <Notice level="alert" className="mt-5">
          {sharing.error}
        </Notice>
      ) : null}

      <div className="mt-7 flex items-center justify-between gap-4 border-t-2 border-ink pt-5">
        <div>
          <p className="font-display text-xl font-extrabold">{on ? "Sharing is on" : "Sharing is off"}</p>
          <p className="max-w-[300px] text-sm text-ink/80">{switchSentence}</p>
        </div>
        <DialogBtn
          variant={on ? "ghost" : "primary"}
          disabled={busy || !saved}
          onClick={() => void toggle()}
          className="shrink-0"
        >
          {busy ? "Working…" : on ? "Turn link off" : "Turn link on"}
        </DialogBtn>
      </div>

      {state.hasLink && saved ? (
        <div className="mt-4">
          {/* Not disabled while busy: the confirmation closes after the change, and a disabled opener cannot take focus back. */}
          <DialogBtn variant="ghost" onClick={() => !busy && setConfirmOpen(true)}>
            Make a new link
          </DialogBtn>
        </div>
      ) : null}

      {confirmOpen ? (
        <NewLinkDialog
          diskName={diskName}
          busy={busy}
          onKeep={() => setConfirmOpen(false)}
          onConfirm={() => void makeNewLink()}
        />
      ) : null}
    </>
  );
}
