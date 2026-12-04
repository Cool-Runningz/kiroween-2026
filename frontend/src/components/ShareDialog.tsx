import { useId, useRef } from "react";
import ModalShell from "./ModalShell";
import SharePanel from "./SharePanel";

export interface ShareDialogProps {
  diskId: string;
  diskName: string;
  /** Close button and Esc. The opener's focus return is handled by the caller (and ModalShell). */
  onClose: () => void;
}

/** The Share dialog on `ModalShell`. Focus lands on the heading so the link is not read out without context. */
export default function ShareDialog({ diskId, diskName, onClose }: ShareDialogProps) {
  const headingId = useId();
  const headingRef = useRef<HTMLHeadingElement | null>(null);

  return (
    <ModalShell
      labelledBy={headingId}
      onClose={onClose}
      initialFocusRef={headingRef}
      widthClass="w-[min(92vw,600px)]"
      rotate={-0.6}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-hand text-3xl text-[#a8321c]">hand it over</p>
          <h2
            id={headingId}
            ref={headingRef}
            tabIndex={-1}
            className="break-words font-display text-5xl font-extrabold leading-none tracking-tight outline-none"
          >
            Share {diskName}
          </h2>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="flex h-12 w-12 shrink-0 items-center justify-center border-2 border-ink font-mono text-4xl leading-none"
        >
          <span aria-hidden>×</span>
          <span className="sr-only">Close</span>
        </button>
      </div>
      <SharePanel diskId={diskId} diskName={diskName} />
    </ModalShell>
  );
}
