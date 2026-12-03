import { useEffect, useRef, useState } from "react";
import { useStore } from "../store";
import DialogBtn from "./DialogBtn";
import LiveRegion from "./LiveRegion";

// Markup and copy from the Private link notice frame (Magic Patterns uzN5hc4P7oBABa4gD5tzSv).
// The link itself is never rendered.

const mono = "font-mono text-xs uppercase tracking-widest";

/**
 * Shown once, after the first createDisk issued a Management_Token. The token stays in the
 * store. The fragment link is built only inside the copy handler and goes straight to the
 * clipboard: it is never rendered, stored in state, or logged.
 */
export default function FirstDiskNotice({ onContinue }: { onContinue: () => void }) {
  const remembered = useStore((s) => s.remembered);
  const setToken = useStore((s) => s.setToken);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [announcement, setAnnouncement] = useState("");
  const [copyFailed, setCopyFailed] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    headingRef.current?.focus();
    setAnnouncement("Floppy created. Keep your private link safe: it is the only way back to your floppies.");
  }, []);

  const onRemember = (checked: boolean) => {
    const token = useStore.getState().managementToken;
    if (!token) return;
    setToken(token, checked);
    setAnnouncement(
      checked
        ? "This browser will remember your access, even after you close it."
        : "This browser will keep your access only until you close this tab.",
    );
  };

  const copy = async () => {
    const token = useStore.getState().managementToken;
    if (!token) return;
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/#t=${encodeURIComponent(token)}`);
      setCopyFailed(false);
      setCopied(true);
      setAnnouncement("Edit link copied to your clipboard.");
    } catch {
      setCopyFailed(true);
      setCopied(false);
      setAnnouncement("");
    }
  };

  return (
    <div className="flex flex-1 flex-col">
      <LiveRegion message={announcement} />
      <div className="flex-1 p-5 lg:p-8">
        <p className={mono}>Floppy created</p>
        <h2
          ref={headingRef}
          tabIndex={-1}
          className="mt-2 text-balance font-display text-4xl font-extrabold leading-none tracking-tight outline-offset-4 lg:text-5xl"
        >
          Keep your private link.
        </h2>

        <div className="mt-7 border-2 border-dashed border-ink p-5">
          <p className={mono}>Your private edit link</p>
          <p className="mt-2 text-base leading-snug">
            This link and this browser are the only way back to your floppies. Anyone with the link can manage them,
            so keep it to yourself.
          </p>
          <div className="mt-4">
            <DialogBtn variant="ghost" onClick={copy}>
              Copy edit link
            </DialogBtn>
          </div>
          <p className="mt-3 min-h-5 text-sm font-medium">{copied ? "Edit link copied to your clipboard." : ""}</p>
          {copyFailed && (
            <p role="alert" className="mt-2 border-l-4 border-[#a8321c] bg-[#a8321c]/10 px-3 py-2 text-sm">
              The link didn't copy. Your browser may have blocked it. Press Copy edit link to try again.
            </p>
          )}
        </div>

        <div className="mt-6">
          <label className="flex min-h-11 cursor-pointer items-center gap-3">
            <input
              type="checkbox"
              checked={remembered}
              onChange={(e) => onRemember(e.target.checked)}
              aria-describedby="remember-help"
              className="h-5 w-5 shrink-0 accent-[#2b2118]"
            />
            <span className={mono}>Remember this browser</span>
          </label>
          <p id="remember-help" className="ml-8 text-sm leading-snug text-ink/80">
            Keeps you signed in on this computer. Leave it off on shared computers.
          </p>
          <p className="ml-8 mt-1 min-h-5 text-sm font-medium">{remembered ? "On for this browser." : ""}</p>
        </div>
      </div>

      <footer className="flex items-center justify-end border-t-2 border-ink p-5">
        <DialogBtn variant="primary" onClick={onContinue}>
          Continue to my floppy
        </DialogBtn>
      </footer>
    </div>
  );
}
