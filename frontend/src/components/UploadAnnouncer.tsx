import { useEffect, useRef, useState } from "react";
import { subscribeUploadNotices, type UploadNotice } from "../lib/uploadController";
import LiveRegion from "./LiveRegion";

export interface UploadAnnouncerProps {
  /** Return true to skip a notice that the screen already announces another way. */
  ignore?: (notice: UploadNotice) => boolean;
}

/**
 * Persistent live regions for upload start, completion and failure, and for routine progress. Add problems are shown by AddNotices.
 * Mount once on the Desk, before any upload starts, so announcements are reliable.
 */
export default function UploadAnnouncer({ ignore }: UploadAnnouncerProps = {}) {
  const [status, setStatus] = useState("");
  const ignoreRef = useRef(ignore);
  ignoreRef.current = ignore;

  useEffect(() => {
    const timers = new Set<ReturnType<typeof setTimeout>>();
    const unsubscribe = subscribeUploadNotices((notice) => {
      if (ignoreRef.current?.(notice)) return;
      // Alerts are shown (and announced once) by AddNotices beside the add controls.
      if (notice.level === "alert") return;
      // Clear first so the same text twice still announces twice.
      const set = setStatus;
      set("");
      const timer = setTimeout(() => {
        timers.delete(timer);
        set(notice.message);
      }, 30);
      timers.add(timer);
    });
    return () => {
      unsubscribe();
      timers.forEach(clearTimeout);
    };
  }, []);

  return (
    <>
      <LiveRegion message={status} />
    </>
  );
}
