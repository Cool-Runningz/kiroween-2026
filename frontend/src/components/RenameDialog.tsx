import { useId, useState } from "react";
import { ApiError } from "../api/client";
import { updateDisk, type PublicDisk } from "../api/disks";
import { messageFor, NETWORK_ERROR } from "../lib/errorMessages";
import { isDiskStale, noteStaleWrite } from "../lib/staleGuard";
import { DISK_NAME_MAX, validateDiskName } from "../lib/validation";
import { handleUnauthorized } from "../router/unauthorized";
import { useStore } from "../store";
import Btn from "./Btn";
import Field from "./Field";
import ModalShell from "./ModalShell";

export interface RenameDialogProps {
  disk: PublicDisk;
  onClose: () => void;
  /** Called with the updated disk after the rename is stored. The dialog does not close itself. */
  onRenamed: (disk: PublicDisk) => void;
}

/**
 * Rename a disk from My Disks. Not in the Magic Patterns frames, so it reuses ModalShell, Field and Btn.
 * Writes only the working values (`updateDisk`); recipients see the name after the next Save.
 */
export default function RenameDialog({ disk, onClose, onRenamed }: RenameDialogProps) {
  const headingId = useId();
  const token = useStore((s) => s.managementToken);
  const [name, setName] = useState(disk.name);
  const [fieldError, setFieldError] = useState<string | undefined>();
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setFormError(null);
    const checked = validateDiskName(name);
    if (!checked.ok) {
      setFieldError(checked.message);
      document.querySelector<HTMLElement>("[data-rename-field]")?.focus();
      return;
    }
    setFieldError(undefined);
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
        { name: name.trim(), creatorLabel: disk.creatorLabel, colors: disk.colors, labelStyle: disk.labelStyle },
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

  return (
    <ModalShell labelledBy={headingId} onClose={busy ? () => {} : onClose} widthClass="w-[min(92vw,480px)]">
      <form onSubmit={submit} noValidate>
        <h2 id={headingId} className="font-display text-4xl font-extrabold leading-none">
          Rename this disk
        </h2>
        <div className="mt-6">
          <Field
            label="Disk name"
            hint={`1 to ${DISK_NAME_MAX} characters. Recipients see the new name after you save.`}
            autoComplete="off"
            value={name}
            onChange={(e) => setName(e.target.value)}
            error={fieldError}
            data-rename-field=""
            required
          />
        </div>
        {formError ? (
          <p role="alert" className="mt-4 border-l-4 border-tomato bg-tomato/10 px-3 py-2 text-sm">
            {formError}
          </p>
        ) : null}
        <div className="mt-7 flex flex-wrap justify-end gap-3">
          <Btn variant="ghost" onClick={onClose} disabled={busy}>
            Cancel
          </Btn>
          <Btn type="submit" variant="primary" disabled={busy}>
            {busy ? "Renaming…" : "Rename"}
          </Btn>
        </div>
      </form>
    </ModalShell>
  );
}
