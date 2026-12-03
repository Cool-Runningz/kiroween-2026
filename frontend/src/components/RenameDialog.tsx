import { useId, useRef, useState } from "react";
import { ApiError } from "../api/client";
import { updateDisk, type PublicDisk } from "../api/disks";
import { messageFor, NETWORK_ERROR } from "../lib/errorMessages";
import { isDiskStale, noteStaleWrite } from "../lib/staleGuard";
import { CREATOR_LABEL_MAX, DISK_NAME_MAX, validateCreatorLabel, validateDiskName } from "../lib/validation";
import { handleUnauthorized } from "../router/unauthorized";
import { useStore } from "../store";
import DialogBtn from "./DialogBtn";
import ModalShell from "./ModalShell";

export interface RenameDialogProps {
  disk: PublicDisk;
  onClose: () => void;
  /** Called with the updated disk after the rename is stored. The dialog does not close itself. */
  onRenamed: (disk: PublicDisk) => void;
}

/**
 * Rename a disk and edit its "From" line from My Disks. Markup and copy from the Rename dialog frame (Magic Patterns fANcbUPe6YcGLD3frhG51o).
 * Writes only the working values (`updateDisk`); recipients see the changes after the next Save.
 */
export default function RenameDialog({ disk, onClose, onRenamed }: RenameDialogProps) {
  const uid = useId();
  const headingId = `${uid}-title`;
  const fieldId = `${uid}-field`;
  const hintId = `${uid}-hint`;
  const errorId = `${uid}-error`;
  const fromId = `${uid}-from`;
  const fromErrorId = `${uid}-from-error`;
  const inputRef = useRef<HTMLInputElement>(null);
  const fromRef = useRef<HTMLInputElement>(null);
  const token = useStore((s) => s.managementToken);
  const [name, setName] = useState(disk.name);
  const [from, setFrom] = useState(disk.creatorLabel);
  const [fieldError, setFieldError] = useState<string | undefined>();
  const [fromError, setFromError] = useState<string | undefined>();
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setFormError(null);
    const checked = validateDiskName(name);
    const fromChecked = validateCreatorLabel(from);
    setFieldError(checked.ok ? undefined : checked.message);
    setFromError(fromChecked.ok ? undefined : fromChecked.message);
    if (!checked.ok) {
      inputRef.current?.focus();
      return;
    }
    if (!fromChecked.ok) {
      fromRef.current?.focus();
      return;
    }
    if (!token) {
      handleUnauthorized(new ApiError(401, "UNAUTHORIZED", ""));
      onClose();
      return;
    }
    if (isDiskStale(disk.diskId)) {
      setFormError(messageFor("STALE_WRITE"));
      return;
    }
    setBusy(true);
    try {
      const updated = await updateDisk(
        disk.diskId,
        { name: name.trim(), creatorLabel: from.trim(), colors: disk.colors, labelStyle: disk.labelStyle },
        token,
      );
      onRenamed(updated);
    } catch (error) {
      setBusy(false);
      if (handleUnauthorized(error)) {
        onClose(); // the global alert explains; closing keeps it reachable
        return;
      }
      noteStaleWrite(disk.diskId, error);
      setFormError(messageFor(error instanceof ApiError ? error.code : NETWORK_ERROR));
    }
  };

  const tooLong = name.length > DISK_NAME_MAX;
  const fromTooLong = from.length > CREATOR_LABEL_MAX;

  return (
    <ModalShell
      labelledBy={headingId}
      onClose={busy ? () => {} : onClose}
      widthClass="w-[min(92vw,480px)]"
      rotate={-1}
      initialFocusRef={inputRef}
    >
      <form onSubmit={submit} noValidate>
        <h2 id={headingId} className="break-words font-display text-4xl font-extrabold leading-none">
          Rename {disk.name}
        </h2>
        <div className="mt-7">
          <div className="flex items-baseline justify-between">
            <label htmlFor={fieldId} className="font-mono text-xs uppercase tracking-widest">
              Floppy name
            </label>
            <span
              aria-hidden
              className={`font-mono text-xs tracking-widest ${tooLong ? "font-medium text-[#a8321c]" : "text-ink/80"}`}
            >
              {name.length} / {DISK_NAME_MAX}
            </span>
          </div>
          <input
            ref={inputRef}
            id={fieldId}
            value={name}
            onChange={(e) => setName(e.target.value)}
            readOnly={busy}
            required
            aria-invalid={fieldError ? true : undefined}
            aria-describedby={fieldError ? `${hintId} ${errorId}` : hintId}
            autoComplete="off"
            spellCheck={false}
            className={`mt-1 w-full border-b-2 bg-transparent py-1 font-display text-2xl ${fieldError ? "border-[#a8321c]" : "border-ink"}`}
          />
          {fieldError ? (
            <p id={errorId} role="alert" className="mt-2 text-sm font-medium text-[#a8321c]">
              {fieldError}
            </p>
          ) : null}
          <p id={hintId} className="mt-2 text-sm leading-snug text-ink/80">
            Recipients see the changes after you publish the floppy.
          </p>
        </div>
        <div className="mt-6">
          <div className="flex items-baseline justify-between">
            <label htmlFor={fromId} className="font-mono text-xs uppercase tracking-widest">
              From
            </label>
            <span
              aria-hidden
              className={`font-mono text-xs tracking-widest ${fromTooLong ? "font-medium text-[#a8321c]" : "text-ink/80"}`}
            >
              {from.length} / {CREATOR_LABEL_MAX}
            </span>
          </div>
          <input
            ref={fromRef}
            id={fromId}
            value={from}
            onChange={(e) => setFrom(e.target.value)}
            readOnly={busy}
            aria-invalid={fromError ? true : undefined}
            aria-describedby={fromError ? fromErrorId : undefined}
            autoComplete="off"
            spellCheck={false}
            className={`mt-1 w-full border-b-2 bg-transparent py-1 font-display text-2xl ${fromError ? "border-[#a8321c]" : "border-ink"}`}
          />
          {fromError ? (
            <p id={fromErrorId} role="alert" className="mt-2 text-sm font-medium text-[#a8321c]">
              {fromError}
            </p>
          ) : null}
        </div>
        {busy ? (
          <p role="status" className="mt-4 font-mono text-xs uppercase tracking-widest">
            Saving your changes…
          </p>
        ) : null}
        {formError ? (
          <p role="alert" className="mt-4 border-l-4 border-[#a8321c] bg-[#a8321c]/10 px-3 py-2 text-sm">
            {formError}
          </p>
        ) : null}
        <div className="mt-7 flex flex-wrap justify-end gap-3">
          <DialogBtn variant="ghost" onClick={onClose} disabled={busy}>
            Cancel
          </DialogBtn>
          <DialogBtn type="submit" variant="primary" disabled={busy}>
            {busy ? "Saving…" : "Save"}
          </DialogBtn>
        </div>
      </form>
    </ModalShell>
  );
}
