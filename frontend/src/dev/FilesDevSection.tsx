import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { ApiError } from "../api/client";
import { getDisk, type PublicDisk } from "../api/disks";
import {
  addLink,
  addNote,
  cancelUpload,
  confirmUpload,
  editFile,
  listFiles,
  removeFile,
  requestUpload,
  retryUpload,
  UploadTransferError,
  uploadToUrl,
  type PublicFile,
  type PublicPendingUpload,
} from "../api/files";

// Mirrors backend/src/lib/fileConstants.ts. Dev tool only.
const CAPACITY_LIMIT_BYTES = 50 * 1024 * 1024;
const ITEM_LIMIT = 100;
const MAX_CONFIRM_ATTEMPTS = 5;

type UploadStatus = "uploading" | "confirming" | "failed";

interface UploadState {
  fileName: string;
  fraction: number;
  status: UploadStatus;
}

type EditTarget = { fileId: string; type: "note" | "link" } | null;

function describeError(error: unknown): string {
  if (error instanceof ApiError) {
    switch (error.code) {
      case "STALE_WRITE":
        return `STALE_WRITE (${error.status}): the disk changed since it was loaded. Reload and try again.`;
      case "DISK_FULL":
        return `DISK_FULL (${error.status}): this disk has no room for that file.`;
      case "ITEM_LIMIT_REACHED":
        return `ITEM_LIMIT_REACHED (${error.status}): this disk already has the maximum number of items.`;
      case "CONFIRMATION_IN_PROGRESS":
        return `CONFIRMATION_IN_PROGRESS (${error.status}): another confirmation is running${
          error.retryAfterSeconds !== undefined ? `; retry in ${error.retryAfterSeconds}s` : ""
        }.`;
      default:
        return `${error.code} (${error.status}): ${error.message}`;
    }
  }
  if (error instanceof UploadTransferError) {
    return error.aborted
      ? "Upload cancelled."
      : `Transfer to storage failed${error.status ? ` (status ${error.status})` : " (network error)"}.`;
  }
  return "Request failed before a response was received (network or CORS error).";
}

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new UploadTransferError("Upload cancelled", 0, true));
      return;
    }
    const timer = window.setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      window.clearTimeout(timer);
      reject(new UploadTransferError("Upload cancelled", 0, true));
    };
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

interface Props {
  diskId: string;
  token: string;
}

/**
 * Dev-only files section. Signed URLs live in component state or closures only: they are
 * never logged, persisted, or rendered as text. File contents are never logged.
 */
export default function FilesDevSection({ diskId, token }: Props) {
  const [disk, setDisk] = useState<PublicDisk | null>(null);
  const [files, setFiles] = useState<PublicFile[]>([]);
  const [pendingUploads, setPendingUploads] = useState<PublicPendingUpload[]>([]);
  const [uploads, setUploads] = useState<Record<string, UploadState>>({});
  const [previewFailed, setPreviewFailed] = useState<Record<string, boolean>>({});
  const [announcement, setAnnouncement] = useState("");
  const [alertMessage, setAlertMessage] = useState("");

  const [noteText, setNoteText] = useState("");
  const [linkUrl, setLinkUrl] = useState("");
  const [linkLabel, setLinkLabel] = useState("");
  const [editing, setEditing] = useState<EditTarget>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  // Local File objects (for retry) and abort controllers; never rendered or logged.
  const localFiles = useRef(new Map<string, File>());
  const controllers = useRef(new Map<string, AbortController>());
  const milestones = useRef(new Map<string, number>());

  function announce(message: string) {
    setAnnouncement("");
    window.setTimeout(() => setAnnouncement(message), 50);
  }

  // When the control that had focus is removed from the page, move focus to a stable target
  // instead of letting it fall back to <body>.
  function keepFocus(fallbackId: string) {
    window.setTimeout(() => {
      const active = document.activeElement;
      if (!active || active === document.body) document.getElementById(fallbackId)?.focus();
    }, 0);
  }

  function fail(error: unknown, prefix: string) {
    const message = describeError(error);
    setAlertMessage(`${prefix}: ${message}`);
    announce(`${prefix} failed`);
  }

  const refresh = useCallback(async () => {
    if (!diskId || !token) return;
    const [d, list] = await Promise.all([getDisk(diskId, token), listFiles(diskId, token)]);
    setDisk(d);
    setFiles(list.files);
    setPendingUploads(list.pendingUploads);
    setPreviewFailed({});
  }, [diskId, token]);

  async function handleRefresh() {
    try {
      await refresh();
      announce("Files reloaded");
    } catch (error) {
      fail(error, "Reload");
    }
  }

  // Abort in-flight transfers if the page goes away.
  useEffect(() => {
    const active = controllers.current;
    return () => active.forEach((c) => c.abort());
  }, []);

  function patchUpload(fileId: string, patch: Partial<UploadState>) {
    setUploads((current) =>
      current[fileId] ? { ...current, [fileId]: { ...current[fileId], ...patch } } : current,
    );
  }

  async function confirmWithRetry(fileId: string, signal: AbortSignal) {
    for (let attempt = 1; ; attempt += 1) {
      try {
        await confirmUpload(diskId, fileId, token);
        return;
      } catch (error) {
        if (
          error instanceof ApiError &&
          error.code === "CONFIRMATION_IN_PROGRESS" &&
          attempt < MAX_CONFIRM_ATTEMPTS
        ) {
          announce(`Confirmation in progress; waiting ${error.retryAfterSeconds ?? 1}s`);
          await sleep((error.retryAfterSeconds ?? 1) * 1000, signal);
          continue;
        }
        throw error;
      }
    }
  }

  async function transfer(fileId: string, uploadUrl: string, file: File) {
    const controller = new AbortController();
    controllers.current.set(fileId, controller);
    milestones.current.set(fileId, 0);
    const name = file.name;
    patchUpload(fileId, { status: "uploading", fraction: 0 });
    announce(`Uploading ${name}`);
    try {
      await uploadToUrl(
        uploadUrl,
        file,
        (fraction) => {
          patchUpload(fileId, { fraction });
          const step = Math.floor(fraction * 4) * 25;
          if (step > (milestones.current.get(fileId) ?? 0) && step < 100) {
            milestones.current.set(fileId, step);
            announce(`Uploading ${name}: ${step}%`);
          }
        },
        { mimeType: file.type, signal: controller.signal },
      );
      patchUpload(fileId, { status: "confirming", fraction: 1 });
      await confirmWithRetry(fileId, controller.signal);
      localFiles.current.delete(fileId);
      setUploads((current) => {
        const { [fileId]: _done, ...rest } = current;
        return rest;
      });
      announce(`Uploaded ${name}`);
      await refresh();
      keepFocus("dev-photo-input");
    } catch (error) {
      if (error instanceof UploadTransferError && error.aborted) return; // cancel handles UI
      patchUpload(fileId, { status: "failed" });
      fail(error, `Upload of ${name}`);
    } finally {
      controllers.current.delete(fileId);
    }
  }

  async function handleFileChosen(list: FileList | null) {
    const chosen = list ? Array.from(list) : [];
    if (fileInputRef.current) fileInputRef.current.value = "";
    for (const file of chosen) {
      setAlertMessage("");
      try {
        const reservation = await requestUpload(
          diskId,
          { fileName: file.name, mimeType: file.type, sizeBytes: file.size },
          token,
        );
        const { fileId } = reservation.file;
        localFiles.current.set(fileId, file);
        setUploads((current) => ({
          ...current,
          [fileId]: { fileName: file.name, fraction: 0, status: "uploading" },
        }));
        // Not awaited: uploads run concurrently, each reporting its own state.
        void transfer(fileId, reservation.uploadUrl, file);
      } catch (error) {
        fail(error, `Upload request for ${file.name}`);
      }
    }
  }

  async function handleRetry(fileId: string) {
    const file = localFiles.current.get(fileId);
    if (!file) return;
    setAlertMessage("");
    try {
      const reservation = await retryUpload(diskId, fileId, token);
      void transfer(fileId, reservation.uploadUrl, file);
      keepFocus(`dev-cancel-${fileId}`);
    } catch (error) {
      fail(error, `Retry of ${file.name}`);
    }
  }

  async function handleCancel(fileId: string, name: string) {
    controllers.current.get(fileId)?.abort();
    try {
      await cancelUpload(diskId, fileId, token);
      localFiles.current.delete(fileId);
      setUploads((current) => {
        const { [fileId]: _gone, ...rest } = current;
        return rest;
      });
      announce(`Cancelled upload of ${name}`);
      await refresh();
      keepFocus("dev-photo-input");
    } catch (error) {
      fail(error, `Cancel of ${name}`);
    }
  }

  async function handleRemove(file: PublicFile) {
    try {
      await removeFile(diskId, file.fileId, token);
      announce(`Removed ${itemName(file)}`);
      await refresh();
      keepFocus("dev-items-heading");
    } catch (error) {
      fail(error, `Remove of ${itemName(file)}`);
    }
  }

  function itemName(file: PublicFile): string {
    if (file.type === "photo") return file.fileName ?? "photo";
    if (file.type === "link") return file.label ?? "link";
    return `note ${(file.text ?? "").slice(0, 20)}`;
  }

  async function handleAddNote(event: FormEvent) {
    event.preventDefault();
    setAlertMessage("");
    try {
      if (editing?.type === "note") {
        await editFile(diskId, editing.fileId, { type: "note", text: noteText }, token);
        announce("Note edited");
        setEditing(null);
      } else {
        await addNote(diskId, noteText, token);
        announce("Note added");
      }
      setNoteText("");
      await refresh();
    } catch (error) {
      fail(error, editing?.type === "note" ? "Edit note" : "Add note");
    }
  }

  async function handleAddLink(event: FormEvent) {
    event.preventDefault();
    setAlertMessage("");
    try {
      if (editing?.type === "link") {
        await editFile(diskId, editing.fileId, { type: "link", url: linkUrl, label: linkLabel }, token);
        announce("Link edited");
        setEditing(null);
      } else {
        await addLink(diskId, linkUrl, linkLabel, token);
        announce("Link added");
      }
      setLinkUrl("");
      setLinkLabel("");
      await refresh();
    } catch (error) {
      fail(error, editing?.type === "link" ? "Edit link" : "Add link");
    }
  }

  function startEdit(file: PublicFile) {
    if (file.type === "note") {
      setEditing({ fileId: file.fileId, type: "note" });
      setNoteText(file.text ?? "");
      document.getElementById("dev-note-text")?.focus();
    } else if (file.type === "link") {
      setEditing({ fileId: file.fileId, type: "link" });
      setLinkUrl(file.url ?? "");
      setLinkLabel(file.label ?? "");
      document.getElementById("dev-link-url")?.focus();
    }
  }

  function cancelEdit() {
    keepFocus(editing?.type === "link" ? "dev-link-url" : "dev-note-text");
    setEditing(null);
    setNoteText("");
    setLinkUrl("");
    setLinkLabel("");
  }

  const ready = Boolean(diskId && token);
  const uploadEntries = Object.entries(uploads);
  // Pending uploads from the server that this page has no local state for (e.g. after reload).
  const orphanPending = pendingUploads.filter((p) => !uploads[p.fileId]);
  const noteEditing = editing?.type === "note";
  const linkEditing = editing?.type === "link";

  return (
    <section aria-labelledby="dev-files-heading">
      <h3 id="dev-files-heading">Files for the disk above</h3>
      {!ready && <p>Enter a management token and disk ID to use this section.</p>}

      <button type="button" onClick={handleRefresh} disabled={!ready}>
        Reload files
      </button>

      <dl>
        <dt>pendingUploadCount</dt>
        <dd>{disk?.pendingUploadCount ?? "–"}</dd>
        <dt>totalWorkingSize (bytes)</dt>
        <dd>{disk?.totalWorkingSize ?? "–"}</dd>
        <dt>Capacity limit (bytes)</dt>
        <dd>{CAPACITY_LIMIT_BYTES}</dd>
        <dt>activeItemCount</dt>
        <dd>{disk?.activeItemCount ?? "–"}</dd>
        <dt>Item limit</dt>
        <dd>{ITEM_LIMIT}</dd>
      </dl>

      <div>
        <label htmlFor="dev-photo-input">Choose photos (JPEG, PNG or WebP)</label>{" "}
        <input
          id="dev-photo-input"
          ref={fileInputRef}
          type="file"
          multiple
          accept="image/jpeg,image/png,image/webp"
          disabled={!ready}
          onChange={(e) => void handleFileChosen(e.target.files)}
        />
      </div>

      <div role="alert">{alertMessage}</div>

      {(uploadEntries.length > 0 || orphanPending.length > 0) && (
        <>
          <h4>Uploads</h4>
          <ul>
            {uploadEntries.map(([fileId, u]) => (
              <li key={fileId}>
                <label htmlFor={`dev-progress-${fileId}`}>
                  {u.fileName}: {u.status}
                </label>{" "}
                <progress
                  id={`dev-progress-${fileId}`}
                  aria-label={`Upload progress for ${u.fileName}`}
                  value={u.fraction}
                  max={1}
                >
                  {Math.round(u.fraction * 100)}%
                </progress>{" "}
                {Math.round(u.fraction * 100)}%{" "}
                {u.status === "failed" && localFiles.current.has(fileId) && (
                  <button type="button" onClick={() => void handleRetry(fileId)}>
                    Retry {u.fileName}
                  </button>
                )}{" "}
                <button
                  type="button"
                  id={`dev-cancel-${fileId}`}
                  onClick={() => void handleCancel(fileId, u.fileName)}
                >
                  Cancel {u.fileName}
                </button>
              </li>
            ))}
            {orphanPending.map((p) => (
              <li key={p.fileId}>
                {p.fileName}: pending on the server (no local file; choose it again to retry){" "}
                <button type="button" onClick={() => void handleCancel(p.fileId, p.fileName)}>
                  Cancel {p.fileName}
                </button>
              </li>
            ))}
          </ul>
        </>
      )}

      <h4>Notes and links</h4>
      <form onSubmit={(e) => void handleAddNote(e)}>
        <label htmlFor="dev-note-text">{noteEditing ? "Edit note text" : "Note text"}</label>{" "}
        <textarea
          id="dev-note-text"
          rows={3}
          value={noteText}
          disabled={!ready || linkEditing}
          onChange={(e) => setNoteText(e.target.value)}
        />{" "}
        <button type="submit" disabled={!ready || linkEditing}>
          {noteEditing ? "Save note edit" : "Add note"}
        </button>
        {noteEditing && (
          <>
            {" "}
            <button type="button" onClick={cancelEdit}>
              Cancel note edit
            </button>
          </>
        )}
      </form>
      <form onSubmit={(e) => void handleAddLink(e)}>
        <label htmlFor="dev-link-url">{linkEditing ? "Edit link URL" : "Link URL"}</label>{" "}
        <input
          id="dev-link-url"
          type="url"
          value={linkUrl}
          disabled={!ready || noteEditing}
          onChange={(e) => setLinkUrl(e.target.value)}
        />{" "}
        <label htmlFor="dev-link-label">{linkEditing ? "Edit link label" : "Link label"}</label>{" "}
        <input
          id="dev-link-label"
          type="text"
          value={linkLabel}
          disabled={!ready || noteEditing}
          onChange={(e) => setLinkLabel(e.target.value)}
        />{" "}
        <button type="submit" disabled={!ready || noteEditing}>
          {linkEditing ? "Save link edit" : "Add link"}
        </button>
        {linkEditing && (
          <>
            {" "}
            <button type="button" onClick={cancelEdit}>
              Cancel link edit
            </button>
          </>
        )}
      </form>

      <h4 id="dev-items-heading" tabIndex={-1}>
        Items
      </h4>
      {files.length === 0 ? (
        <p>No items loaded.</p>
      ) : (
        <ul>
          {files.map((file) => (
            <li key={file.fileId}>
              {file.type === "photo" && (
                <>
                  <div>
                    Photo {file.fileName} ({file.sizeBytes} bytes, {file.mimeType})
                  </div>
                  {file.downloadUrl && !previewFailed[file.fileId] && (
                    <img
                      src={file.downloadUrl}
                      alt={file.fileName ?? "Uploaded photo"}
                      style={{ maxWidth: 160, maxHeight: 160 }}
                      onError={() => {
                        setPreviewFailed((c) => ({ ...c, [file.fileId]: true }));
                        announce(`Preview did not render for ${file.fileName ?? "photo"}`);
                      }}
                    />
                  )}
                  {previewFailed[file.fileId] && (
                    <p>
                      Preview did not render for {file.fileName} (the download URL may be sent as
                      an attachment, or it expired).
                    </p>
                  )}
                </>
              )}
              {file.type === "note" && <div>Note: {file.text}</div>}
              {file.type === "link" && (
                <div>
                  Link: {file.label} → {file.url}
                </div>
              )}{" "}
              {file.type !== "photo" && (
                <>
                  <button type="button" onClick={() => startEdit(file)}>
                    Edit {itemName(file)}
                  </button>{" "}
                </>
              )}
              <button type="button" onClick={() => void handleRemove(file)}>
                Remove {itemName(file)}
              </button>
            </li>
          ))}
        </ul>
      )}

      <div role="status" aria-live="polite">
        {announcement}
      </div>
    </section>
  );
}
