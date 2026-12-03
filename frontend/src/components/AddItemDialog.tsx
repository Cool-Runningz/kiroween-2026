import { useId, useState } from "react";
import { ApiError } from "../api/client";
import { addLink, addNote, editFile, type PublicFile } from "../api/files";
import { messageFor, NETWORK_ERROR } from "../lib/errorMessages";
import { LINK_LABEL_MAX, LINK_URL_MAX, NOTE_MAX, validateLinkLabel, validateLinkUrl, validateNoteText } from "../lib/validation";
import { isDiskStale, noteStaleWrite } from "../lib/staleGuard";
import { handleUnauthorized } from "../router/unauthorized";
import { useStore } from "../store";
import Btn from "./Btn";
import Field from "./Field";
import ModalShell from "./ModalShell";

export interface AddItemDialogProps {
  diskId: string;
  kind: "letter" | "link";
  /** When set, the form edits this item (a new fileId replaces it) instead of adding one. */
  editing?: PublicFile;
  onClose: () => void;
  /** Called after the file is stored and the disk is marked dirty. The dialog does not close itself. */
  onAdded: (file: PublicFile) => void;
  /** Called with the error code when the disk's state changed (full, item limit, stale). */
  onConflict?: (code: string) => void;
}

/**
 * Add a letter or a link. Input is kept on every failure. Content, URLs and tokens are never logged.
 */
export default function AddItemDialog({ diskId, kind, editing, onClose, onAdded, onConflict }: AddItemDialogProps) {
  const headingId = useId();
  const token = useStore((s) => s.managementToken);
  const addLocalFile = useStore((s) => s.addLocalFile);
  const removeLocalFile = useStore((s) => s.removeLocalFile);
  const markDirty = useStore((s) => s.markDirty);
  const [text, setText] = useState(editing?.text ?? "");
  const [url, setUrl] = useState(editing?.url ?? "");
  const [label, setLabel] = useState(editing?.label ?? "");
  const [fieldErrors, setFieldErrors] = useState<{ text?: string; url?: string; label?: string }>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const isLetter = kind === "letter";

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setFormError(null);
    const errors: typeof fieldErrors = {};
    if (isLetter) {
      const r = validateNoteText(text);
      if (!r.ok) errors.text = r.message;
    } else {
      const u = validateLinkUrl(url);
      if (!u.ok) errors.url = u.message;
      const l = validateLinkLabel(label);
      if (!l.ok) errors.label = l.message;
    }
    setFieldErrors(errors);
    if (errors.text || errors.url || errors.label) {
      const id = errors.text ? "text" : errors.url ? "url" : "label";
      document.querySelector<HTMLElement>(`[data-add-field="${id}"]`)?.focus();
      return;
    }
    if (!token) {
      handleUnauthorized(new ApiError(401, "UNAUTHORIZED", ""));
      return;
    }
    if (isDiskStale(diskId)) {
      setFormError(messageFor("STALE_WRITE")); // blocked in code; the banner offers "Reload floppy"
      return;
    }
    setBusy(true);
    try {
      const { file } = editing
        ? await editFile(
            diskId,
            editing.fileId,
            isLetter ? { type: "note", text: text.trim() } : { type: "link", url: url.trim(), label: label.trim() },
            token,
          )
        : isLetter
          ? await addNote(diskId, text.trim(), token)
          : await addLink(diskId, url.trim(), label.trim(), token);
      if (editing) removeLocalFile(diskId, editing.fileId);
      addLocalFile(diskId, file);
      markDirty(diskId);
      onAdded(file);
    } catch (error) {
      setBusy(false);
      if (handleUnauthorized(error)) return; // the global alert explains; the input stays
      noteStaleWrite(diskId, error);
      const code = error instanceof ApiError ? error.code : NETWORK_ERROR;
      if (code === "DISK_FULL" || code === "ITEM_LIMIT_REACHED" || code === "STALE_WRITE" || code === "NOT_FOUND") onConflict?.(code);
      setFormError(messageFor(code, { fileName: isLetter ? "This letter" : "This link" }));
    }
  };

  return (
    <ModalShell labelledBy={headingId} onClose={onClose} widthClass="w-[min(92vw,560px)]">
      <form onSubmit={submit} noValidate>
        <h2 id={headingId} className="font-display text-2xl font-semibold leading-7">
          {editing ? (isLetter ? "Edit letter" : "Edit link") : isLetter ? "Add a letter" : "Add a link"}
        </h2>
        <div className="mt-5 flex flex-col gap-5">
          {isLetter ? (
            <Field
              as="textarea"
              label="Your letter"
              hint={`Up to ${NOTE_MAX.toLocaleString("en-US")} characters`}
              rows={8}
              value={text}
              onChange={(e) => setText(e.target.value)}
              error={fieldErrors.text}
              data-add-field="text"
              required
            />
          ) : (
            <>
              <Field
                label="Link address"
                hint="Starts with http:// or https://"
                type="url"
                inputMode="url"
                autoComplete="off"
                maxLength={LINK_URL_MAX + 100}
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                error={fieldErrors.url}
                data-add-field="url"
                required
              />
              <Field
                label="Label"
                hint={`Up to ${LINK_LABEL_MAX} characters`}
                autoComplete="off"
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                error={fieldErrors.label}
                data-add-field="label"
                required
              />
            </>
          )}
        </div>
        {formError ? (
          <p role="alert" className="mt-4 border-l-4 border-tomato bg-tomato/10 px-3 py-2 text-sm">
            {formError}
          </p>
        ) : null}
        <div className="mt-6 flex flex-wrap gap-3">
          <Btn type="submit" variant="primary" disabled={busy}>
            {editing ? (busy ? "Saving…" : "Save changes") : busy ? "Adding…" : isLetter ? "Add letter" : "Add link"}
          </Btn>
          <Btn variant="ghost" onClick={onClose}>
            Cancel
          </Btn>
        </div>
      </form>
    </ModalShell>
  );
}
