import { useRef } from "react";
import type { UploadRowState } from "../lib/uploadMachine";
import { cancelUploadName, removeUploadName, tryAgainName, uploadingName } from "../lib/accessibleNames";
import { messageFor } from "../lib/errorMessages";

export interface UploadRowProps {
  row: UploadRowState;
  /** The bytes are gone (row restored after a reload): "Try again" asks for the file first. */
  needsFile?: boolean;
  rotate?: number;
  /** `card` is the Desk's placeholder Polaroid. `row` is the flat bordered row of the Disk Editor's Fill step. */
  layout?: "card" | "row";
  onCancel: (fileId: string) => void;
  /** `file` is set only when `needsFile` made the creator choose it again. */
  onRetry: (fileId: string, file?: File) => void;
  onRemove: (fileId: string) => void;
}

const link =
  "min-h-8 px-1 font-mono text-xs uppercase tracking-widest underline underline-offset-4";

/**
 * One photo that is uploading, finishing or failed, drawn as a placeholder Polaroid on the desk.
 * Ported from the Creator desk frame's UploadCard. Render inside a `<ul>`.
 */
export default function UploadRow({ row, needsFile = false, rotate = 0, layout = "card", onCancel, onRetry, onRemove }: UploadRowProps) {
  const { fileId, fileName } = row;
  const failed = row.status === "failed";
  const confirming = row.status === "confirming";
  const pct = Math.round(row.progress * 100);
  const picker = useRef<HTMLInputElement>(null);

  if (layout === "row") {
    const rowLink = "min-h-11 px-2 font-mono text-xs uppercase tracking-widest underline underline-offset-4";
    // Fill-step row (Disk Editor frame): name and percent, then a progress bar; a failed row is an alert.
    return (
      <li data-upload-row={fileId} className={`border-2 bg-white p-3 text-ink ${failed ? "border-[#a8321c]" : "border-ink"}`}>
        <div className="flex justify-between gap-3 font-mono text-xs uppercase tracking-widest">
          <span className="min-w-0 truncate">{fileName}</span>
          <span className={`shrink-0 ${failed ? "text-[#a8321c]" : ""}`}>
            {failed ? "Didn't upload" : confirming ? "Finishing…" : `Uploading ${pct}%`}
          </span>
        </div>
        {failed ? (
          <div role="alert">
            <p className="mt-1 text-sm">{messageFor(row.errorCode ?? "NETWORK_ERROR", { fileName })}</p>
          </div>
        ) : (
          <div
            role="progressbar"
            aria-label={uploadingName(fileName)}
            aria-valuenow={confirming ? 100 : pct}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuetext={confirming ? "Finishing" : `${pct}%`}
            className="mt-2 h-2 bg-ink/15"
          >
            <div className="h-full bg-felt" style={{ width: `${confirming ? 100 : pct}%` }} />
          </div>
        )}
        <div className="mt-1 flex flex-wrap gap-2">
          {failed ? (
            <>
              <button
                type="button"
                aria-label={tryAgainName(fileName)}
                className={rowLink}
                onClick={() => (needsFile ? picker.current?.click() : onRetry(fileId))}
              >
                Try again
              </button>
              <button type="button" aria-label={removeUploadName(fileName)} className={`${rowLink} text-[#a8321c]`} onClick={() => onRemove(fileId)}>
                Remove
              </button>
              {needsFile ? (
                <input
                  ref={picker}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  tabIndex={-1}
                  aria-hidden="true"
                  className="hidden"
                  data-testid={`retry-file-${fileId}`}
                  onChange={(e) => {
                    const chosen = e.target.files?.[0];
                    e.target.value = "";
                    if (chosen) onRetry(fileId, chosen);
                  }}
                />
              ) : null}
            </>
          ) : (
            <button type="button" aria-label={cancelUploadName(fileName)} className={rowLink} onClick={() => onCancel(fileId)}>
              Cancel
            </button>
          )}
        </div>
      </li>
    );
  }

  return (
    <li className="relative pt-10" style={{ width: 215 }} data-upload-row={fileId}>
      <div style={{ transform: `rotate(${rotate}deg)` }}>
        <div
          className={`relative border-[3px] bg-white p-[7px] pb-[37px] text-ink shadow-[0_10px_22px_rgba(0,0,0,.4)] ${
            failed ? "border-[#a8321c]" : "border-transparent"
          }`}
        >
          <div
            className="flex h-[161px] flex-col items-center justify-center gap-3 px-4 text-center"
            style={{ background: "repeating-linear-gradient(45deg,#e8e0cd 0 8px,#f1eadb 8px 16px)" }}
          >
            <span className="max-w-full truncate font-mono text-xs uppercase tracking-widest">{fileName}</span>
            {failed ? (
              <div role="alert">
                <p className="font-mono text-xs font-medium uppercase tracking-widest text-[#a8321c]">
                  Didn't upload
                </p>
                <p className="mt-1 font-type text-sm leading-tight">
                  {messageFor(row.errorCode ?? "NETWORK_ERROR", { fileName })}
                </p>
              </div>
            ) : (
              <div
                role="progressbar"
                aria-label={uploadingName(fileName)}
                aria-valuenow={confirming ? 100 : pct}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuetext={confirming ? "Finishing" : `${pct}%`}
                className="h-2 w-full bg-ink/20"
              >
                <div className="h-full bg-felt" style={{ width: `${confirming ? 100 : pct}%` }} />
              </div>
            )}
          </div>
          <div className="absolute inset-x-2 bottom-0.5 flex items-center justify-between">
            {failed ? (
              <>
                <button
                  type="button"
                  aria-label={tryAgainName(fileName)}
                  className={link}
                  onClick={() => (needsFile ? picker.current?.click() : onRetry(fileId))}
                >
                  Try again
                </button>
                <button
                  type="button"
                  aria-label={removeUploadName(fileName)}
                  className={`${link} text-[#a8321c]`}
                  onClick={() => onRemove(fileId)}
                >
                  Remove
                </button>
                {needsFile ? (
                  <input
                    ref={picker}
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    tabIndex={-1}
                    aria-hidden="true"
                    className="hidden"
                    data-testid={`retry-file-${fileId}`}
                    onChange={(e) => {
                      const chosen = e.target.files?.[0];
                      e.target.value = "";
                      if (chosen) onRetry(fileId, chosen);
                    }}
                  />
                ) : null}
              </>
            ) : (
              <>
                <span className="font-mono text-xs uppercase tracking-widest">
                  {confirming ? "Finishing…" : `${pct}%`}
                </span>
                <button
                  type="button"
                  aria-label={cancelUploadName(fileName)}
                  className={link}
                  onClick={() => onCancel(fileId)}
                >
                  Cancel
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </li>
  );
}
