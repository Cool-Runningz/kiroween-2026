import { useId, type ReactNode } from "react";
import type { PublicFile } from "../api/files";
import { editName, noteTitle, removeName } from "../lib/accessibleNames";
import { formatBytes } from "../lib/diskList";
import { hostOf, isNavigableUrl } from "../lib/links";
import ModalShell from "./ModalShell";

export interface ItemModalProps {
  file: PublicFile;
  onClose: () => void;
  /** Wired by the edit and remove flows (task 12.5). Absent means the button does nothing yet. */
  onEdit?: (fileId: string) => void;
  onRemove?: (fileId: string) => void;
  /** Label of the top-right close button. */
  closeLabel?: string;
  /** Extra content under the item, for example a Keep button. */
  footer?: ReactNode;
}

const BTN = "min-h-10 px-4 font-mono text-xs uppercase tracking-widest shadow-[3px_3px_0_#e6a92b]";

/**
 * The opened-item modal on the creator desk: a photo with caption, file name and size, a letter in
 * full as plain text, or a link with its label and host. Read only; Edit and Remove are entry points.
 */
export default function ItemModal({ file, onClose, onEdit, onRemove, closeLabel = "Close", footer }: ItemModalProps) {
  const headingId = useId();
  const isPhoto = file.type === "photo";
  const title = isPhoto ? file.fileName ?? "Photo" : file.type === "note" ? noteTitle(file.text) : file.label ?? "Link";
  const kindLabel = isPhoto ? "Photo" : file.type === "note" ? "Letter" : "Link";
  const url = file.url ?? "";
  const navigable = isNavigableUrl(url);
  const host = hostOf(url);

  return (
    <ModalShell
      labelledBy={headingId}
      onClose={onClose}
      textual={!isPhoto}
      widthClass={file.type === "note" ? "w-[min(92vw,640px)]" : "w-[min(92vw,520px)]"}
    >
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="font-mono text-xs uppercase tracking-widest text-ink/70">{kindLabel}</p>
          <h2 id={headingId} className="mt-1 break-words font-display text-2xl font-semibold leading-7">
            {title}
          </h2>
        </div>
        <button type="button" onClick={onClose} className={`${BTN} shrink-0 bg-ink text-paper`}>
          {closeLabel}
        </button>
      </div>

      {isPhoto ? (
        <figure className="mt-5 bg-white p-3 pb-4 shadow-[0_8px_18px_rgba(0,0,0,.3)]">
          {file.downloadUrl ? (
            <img src={file.downloadUrl} alt={file.fileName ?? "Photo"} className="max-h-[55vh] w-full bg-[#cfc7b5] object-contain" />
          ) : (
            <p data-testid="item-photo-placeholder" className="flex h-48 items-center justify-center bg-[#cfc7b5] font-mono text-xs uppercase tracking-widest text-ink/80">
              Preview unavailable
            </p>
          )}
          <figcaption className="mt-3 text-center font-hand text-2xl leading-6">{file.fileName}</figcaption>
          <p className="mt-1 text-center font-mono text-xs uppercase tracking-widest text-ink/70">
            {file.fileName} · {formatBytes(file.sizeBytes ?? 0)}
          </p>
        </figure>
      ) : null}

      {file.type === "note" ? (
        <div className="paper-lines mt-5 max-h-[55vh] overflow-y-auto bg-paper-2 px-6 pb-8 pt-8 [background-attachment:local]">
          <p className="whitespace-pre-wrap break-words font-type text-base leading-8">{file.text}</p>
        </div>
      ) : null}

      {file.type === "link" ? (
        <div className="mt-5 bg-[#e9d2a2] px-5 py-4">
          <p className="break-words font-hand text-3xl leading-8">{file.label}</p>
          {host ? <p className="mt-2 font-mono text-xs uppercase tracking-widest text-ink/70">{host}</p> : null}
          {navigable ? (
            <a
              href={url.trim()}
              target="_blank"
              rel="noopener noreferrer"
              className={`${BTN} mt-4 inline-flex items-center bg-ink text-paper`}
            >
              Open link<span className="sr-only"> in a new tab</span>
            </a>
          ) : null}
        </div>
      ) : null}

      {onEdit || onRemove || footer ? (
        <div className="mt-6 flex flex-wrap gap-3">
          {onEdit && file.type !== "photo" ? (
            <button
              type="button"
              aria-label={editName(file.type, title)}
              onClick={() => onEdit(file.fileId)}
              className={`${BTN} bg-paper-2 text-ink`}
            >
              Edit
            </button>
          ) : null}
          {onRemove ? (
            <button type="button" aria-label={removeName(file.type, title)} onClick={() => onRemove(file.fileId)} className={`${BTN} bg-paper-2 text-ink`}>
              Remove
            </button>
          ) : null}
          {footer}
        </div>
      ) : null}
    </ModalShell>
  );
}
