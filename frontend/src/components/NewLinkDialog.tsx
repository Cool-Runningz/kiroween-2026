import { useId, useRef } from "react";
import DialogBtn from "./DialogBtn";
import ModalShell from "./ModalShell";

export interface NewLinkDialogProps {
  diskName: string;
  /** "Keep this link" and Esc. */
  onKeep: () => void;
  /** "Make new link". The caller closes the dialog. */
  onConfirm: () => void;
  /** Disables both buttons while a new link is being made. */
  busy?: boolean;
}

/**
 * Confirms replacing the share link. The text always says the old link stops working, also when
 * it is opened to repair a `needsNewLink` notice. "Keep this link" has the first focus.
 */
export default function NewLinkDialog({ diskName, onKeep, onConfirm, busy = false }: NewLinkDialogProps) {
  const headingId = useId();
  const keepRef = useRef<HTMLButtonElement | null>(null);

  return (
    <ModalShell
      role="alertdialog"
      labelledBy={headingId}
      onClose={busy ? () => {} : onKeep}
      initialFocusRef={keepRef}
      widthClass="w-[min(92vw,480px)]"
    >
      <h2 id={headingId} className="font-display text-3xl font-extrabold leading-tight">
        Make a new link for {diskName}?
      </h2>
      <p className="mt-3 text-lg leading-snug">
        The old link stops working right away. Anyone you sent it to will need the new one.
      </p>
      <div className="mt-7 flex flex-wrap justify-end gap-3">
        <DialogBtn variant="ghost" buttonRef={keepRef} onClick={onKeep} disabled={busy}>
          Keep this link
        </DialogBtn>
        <DialogBtn variant="primary" onClick={onConfirm} disabled={busy}>
          Make new link
        </DialogBtn>
      </div>
    </ModalShell>
  );
}
