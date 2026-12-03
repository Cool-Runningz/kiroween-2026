import { useId, useRef } from "react";
import AddNotices from "./AddNotices";
import Btn from "./Btn";
import LiveRegion from "./LiveRegion";

export const PHOTO_ACCEPT = "image/jpeg,image/png,image/webp";
export const LIMITS_TEXT = "JPEG, PNG or WebP. Up to 10 MB each. 50 MB and 100 items per disk.";

export interface AddControlsProps {
  /** `stack`: paper buttons on the felt (Desk). `tiles`: the Disk Editor's Fill-step tiles. */
  variant: "stack" | "tiles";
  /** "Add photos" is off when the disk is full, at the item limit, or stale. */
  photosDisabled: boolean;
  /** "Add letter" and "Add link" are off at the item limit or when stale. */
  othersDisabled: boolean;
  /** Why "Add photos" is off, or "". Read by screen readers through aria-describedby. */
  photosReason?: string;
  /** Why "Add letter" and "Add link" are off, or "". */
  othersReason?: string;
  /** Shows the item-limit message in a visible status region. */
  itemLimitMessage: string;
  /** Note under the limits while photos are uploading or failed; empty hides it. */
  uploadNote: string;
  /** Id for the upload note, so Save can point `aria-describedby` at it. */
  uploadNoteId?: string;
  /** Extra text before the limits (for example the drop hint). */
  hint?: string;
  /** Text colour class for the limits and notes, chosen for the surface behind. */
  textClassName?: string;
  /** Change this to clear the notices beside the controls (a new action or a successful Save). */
  clearNoticesKey?: number;
  onChooseFiles: (files: File[]) => void;
  onAddPhotos?: () => void;
  onAddLetter: () => void;
  onAddLink: () => void;
}

const stackClass = "w-full !text-left";
const tileBase =
  "flex min-h-[72px] flex-col items-start justify-between gap-4 p-3 text-left font-display text-lg font-extrabold shadow-[3px_3px_0_#2b2118] disabled:cursor-not-allowed disabled:opacity-60 lg:min-h-[112px] lg:p-4 lg:text-xl";

/**
 * "Add photos", "Add letter" and "Add link", the limits in plain text, the upload note and the
 * item-limit message. Shared by the Desk (stacked buttons) and the Disk Editor's Fill step (tiles).
 */
export default function AddControls({
  variant,
  photosDisabled,
  othersDisabled,
  photosReason = "",
  othersReason = "",
  itemLimitMessage,
  uploadNote,
  uploadNoteId,
  hint,
  textClassName = "text-paper",
  clearNoticesKey,
  onChooseFiles,
  onAddPhotos,
  onAddLetter,
  onAddLink,
}: AddControlsProps) {
  const uid = useId();
  const photosReasonId = `${uid}-photos-reason`;
  const othersReasonId = `${uid}-others-reason`;
  const photosDesc = photosDisabled && photosReason ? photosReasonId : undefined;
  const othersDesc = othersDisabled && othersReason ? othersReasonId : undefined;
  const photoInputRef = useRef<HTMLInputElement>(null);
  const pickPhotos = () => {
    photoInputRef.current?.click();
    onAddPhotos?.();
  };
  return (
    <>
      {variant === "stack" ? (
        <div role="group" aria-label="Add to the floppy" className="mt-6 flex flex-col gap-3">
          <Btn variant="paper" disabled={photosDisabled} ariaDescribedBy={photosDesc} onClick={pickPhotos} className={stackClass}>
            <span aria-hidden="true">+ </span>Add photos
          </Btn>
          <Btn variant="paper" disabled={othersDisabled} ariaDescribedBy={othersDesc} onClick={onAddLetter} className={stackClass}>
            <span aria-hidden="true">+ </span>Add letter
          </Btn>
          <Btn variant="paper" disabled={othersDisabled} ariaDescribedBy={othersDesc} onClick={onAddLink} className={stackClass}>
            <span aria-hidden="true">+ </span>Add link
          </Btn>
        </div>
      ) : (
        <div role="group" aria-label="Add to the floppy" className="grid grid-cols-3 gap-2 lg:gap-3">
          {(
            [
              ["Photos", "Add photos", "bg-felt text-paper", photosDisabled, pickPhotos, photosDesc],
              ["Letter", "Add letter", "bg-mustard text-ink", othersDisabled, onAddLetter, othersDesc],
              ["Link", "Add link", "bg-kraft text-ink", othersDisabled, onAddLink, othersDesc],
            ] as const
          ).map(([text, name, color, disabled, onClick, desc]) => (
            <button key={name} type="button" aria-label={name} disabled={disabled} aria-describedby={desc} onClick={onClick} className={`${tileBase} ${color}`}>
              <span aria-hidden="true" className="font-mono text-xs font-normal uppercase tracking-widest">
                Add
              </span>
              <span aria-hidden="true">{text}</span>
            </button>
          ))}
        </div>
      )}
      {photosDesc ? <span id={photosReasonId} className="sr-only">{photosReason}</span> : null}
      {othersDesc ? <span id={othersReasonId} className="sr-only">{othersReason}</span> : null}
      <input
        ref={photoInputRef}
        type="file"
        multiple
        accept={PHOTO_ACCEPT}
        hidden
        tabIndex={-1}
        aria-hidden="true"
        disabled={photosDisabled}
        data-testid="add-photos-input"
        onChange={(e) => {
          const list = Array.from(e.target.files ?? []);
          e.target.value = "";
          if (list.length > 0 && !photosDisabled) onChooseFiles(list);
        }}
      />
      <p className={`mt-3 font-mono text-xs leading-5 ${textClassName}`}>{hint ? `${hint} ${LIMITS_TEXT}` : LIMITS_TEXT}</p>
      {uploadNote ? <p id={uploadNoteId} className={`mt-2 font-mono text-xs leading-5 ${textClassName}`}>{uploadNote}</p> : null}
      <LiveRegion visible className={`mt-2 font-mono text-xs leading-5 ${textClassName}`} message={itemLimitMessage} />
      <AddNotices className="mt-2" clearKey={clearNoticesKey} />
    </>
  );
}
