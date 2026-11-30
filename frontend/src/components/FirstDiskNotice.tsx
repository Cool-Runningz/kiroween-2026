import { useEffect, useRef, useState } from "react";
import { useStore } from "../store";
import Btn from "./Btn";
import LiveRegion from "./LiveRegion";

// Visual pattern: the "Your private edit link" dashed box in the Disk Editor frame
// (Magic Patterns sBtAkRAJiUC7vLncS5dcQs, Send step). The link itself is never rendered.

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

  useEffect(() => {
    headingRef.current?.focus();
    setAnnouncement("Disk created. Keep your private link safe: it is the only way back to your disks.");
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
      setAnnouncement("Private edit link copied. Keep it somewhere safe.");
    } catch {
      setCopyFailed(true);
      setAnnouncement("");
    }
  };

  return (
    <div className="flex-1 space-y-6 p-5 lg:p-8">
      <LiveRegion message={announcement} />
      <h2
        ref={headingRef}
        tabIndex={-1}
        className="font-display text-4xl font-extrabold leading-none tracking-tight outline-offset-4 lg:text-5xl"
      >
        Keep your way back.
      </h2>
      <p className="text-xl">Your disk is made. There are no accounts here, so one private link is how you come back.</p>

      <div className="border-2 border-dashed border-ink p-5">
        <p className={mono}>Your private edit link</p>
        <p className="mt-1 text-sm">
          Keep this to yourself. It is the only way back to change or delete your disks, along with this browser.
          Anyone who has the link can manage all of your disks. Copy it somewhere safe.
        </p>
        <button
          type="button"
          onClick={copy}
          className={`mt-2 inline-flex min-h-11 items-center text-[#a8321c] underline underline-offset-4 ${mono}`}
        >
          Copy edit link
        </button>
        {copyFailed && (
          <p role="alert" className="mt-2 border-l-4 border-tomato bg-tomato/10 px-3 py-2 text-sm">
            We couldn't copy the link. Try again, or use a browser that allows copying.
          </p>
        )}
      </div>

      <label className={`flex min-h-11 items-start gap-3 ${mono}`}>
        <input
          type="checkbox"
          checked={remembered}
          onChange={(e) => onRemember(e.target.checked)}
          className="mt-0.5 h-6 w-6 shrink-0 accent-[#2b2118]"
          aria-describedby="remember-help"
        />
        Remember this browser
      </label>
      <p id="remember-help" className="text-sm">
        Off: this browser forgets your access when you close the tab. On: it keeps your access after you close
        it. Leave it off on a shared or public computer.
      </p>

      <div className="border-t-2 border-ink pt-5">
        <Btn variant="primary" onClick={onContinue} className="min-h-11">
          Continue to my disk
        </Btn>
      </div>
    </div>
  );
}
