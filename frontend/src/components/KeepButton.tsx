import { useId, useRef, useState } from "react";
import { requestKeepUrl, type PublishedView } from "../api/shared";
import { ApiError } from "../api/client";
import { announceOutside } from "../lib/announceOutside";
import { NETWORK_ERROR, messageFor } from "../lib/errorMessages";
import { keepLetter } from "../lib/keepLetter";
import { isNavigableUrl } from "../lib/links";
import { useRecipientStore } from "../store/recipientStore";
import LiveRegion from "./LiveRegion";

type PublishedFile = PublishedView["files"][number];

const BTN =
  "min-h-10 px-4 font-mono text-xs uppercase tracking-widest bg-mustard text-ink shadow-[3px_3px_0_#2b2118]";

export const PREVIEW_REASON = "Keep this is off in preview.";

function saveBlob(blob: Blob, fileName: string): void {
  const objectUrl = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = objectUrl;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
}

/**
 * The Keep action for one opened item (Requirement 10). Photo: asks the Backend for a fresh
 * download URL at click time and starts it in this window; the URL exists only in a local
 * variable. Letter: saves the text as a .txt file, no Backend call. Link: "Copy link".
 * One item at a time; there is no bulk action.
 */
export default function KeepButton({ file }: { file: PublishedFile }) {
  const [status, setStatus] = useState({ text: "", n: 0 });
  const [error, setError] = useState("");
  const busy = useRef(false);
  const inPreview = useRecipientStore((s) => s.source?.kind === "preview");
  const reasonId = useId();
  const say = (text: string) => setStatus((s) => ({ text, n: s.n + 1 }));

  if (file.type === "link" && !isNavigableUrl(file.url)) return null;

  const keepPhoto = async () => {
    const source = useRecipientStore.getState().source;
    // Preview has no Sharing_Token, so nothing starts. The control is also disabled in preview.
    const token = source?.kind === "shared" ? source.token : undefined;
    if (!token || busy.current) return;
    busy.current = true;
    setError("");
    try {
      const { url } = await requestKeepUrl(token, file.fileId);
      window.location.assign(url);
      say("Download started");
    } catch (err) {
      if (err instanceof ApiError && err.status === 410) {
        announceOutside(messageFor("LINK_OFF"));
        useRecipientStore.setState({ status: "off", openItemFileId: null });
      } else if (err instanceof ApiError && err.status === 404) {
        useRecipientStore.setState({ status: "unavailable", openItemFileId: null });
      } else {
        setError(messageFor(err instanceof ApiError ? err.code : NETWORK_ERROR));
      }
    } finally {
      busy.current = false;
    }
  };

  const keepLetterText = () => {
    setError("");
    try {
      const { blob, fileName } = keepLetter(file.text ?? "");
      saveBlob(blob, fileName);
      say("Download started");
    } catch {
      setError("Couldn't save the letter. Try again.");
    }
  };

  const copy = async () => {
    setError("");
    try {
      await navigator.clipboard.writeText((file.url ?? "").trim());
      say("Link copied");
    } catch {
      setError(messageFor("CLIPBOARD_FAILED"));
    }
  };

  const [label, onClick] =
    file.type === "photo"
      ? ["Keep this", () => void keepPhoto()]
      : file.type === "note"
        ? ["Keep this", keepLetterText]
        : ["Copy link", () => void copy()];

  return (
    <>
      <button
        type="button"
        onClick={inPreview ? undefined : onClick}
        disabled={inPreview}
        aria-describedby={inPreview ? reasonId : undefined}
        className={inPreview ? `${BTN} cursor-not-allowed opacity-60` : BTN}
      >
        {label}
      </button>
      {inPreview ? (
        <p id={reasonId} className="w-full text-sm">
          {PREVIEW_REASON}
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="w-full text-sm text-[#a8321c]">
          {error}
        </p>
      ) : null}
      <LiveRegion message={status.text ? status.text + (status.n % 2 ? "" : "\u00a0") : ""} />
    </>
  );
}
