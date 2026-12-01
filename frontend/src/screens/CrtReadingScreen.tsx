import { useCallback, useEffect, useState } from "react";
import { getDisk, type PublicDisk } from "../api/disks";
import { ApiError } from "../api/client";
import Btn from "../components/Btn";
import CrtReadingView from "../components/CrtReadingView";
import { NETWORK_ERROR } from "../lib/errorMessages";
import { routePaths } from "../router/routes";
import { handleUnauthorized } from "../router/unauthorized";
import { useStore } from "../store";
import type { PublicFile } from "../api/files";

interface CrtReadingScreenProps {
  diskId: string;
  /** "Open the disk": the router (task 10.5) moves on to the Desk. */
  onOpen: () => void;
}

const NO_FILES: PublicFile[] = [];

/**
 * The machine reading the disk. Progress is real: half for the disk record, half
 * for the working files. Reduced motion shows the ready state as soon as the data is
 * here, with no slide, sweep or blinking cursor.
 */
export default function CrtReadingScreen({ diskId, onOpen }: CrtReadingScreenProps) {
  const token = useStore((s) => s.managementToken);
  const loadFiles = useStore((s) => s.loadFiles);
  const filesStatus = useStore((s) => s.filesStatusByDisk[diskId] ?? "idle");
  const filesError = useStore((s) => s.filesErrorByDisk[diskId] ?? null);
  const files = useStore((s) => s.filesByDisk[diskId] ?? NO_FILES);

  const [disk, setDisk] = useState<PublicDisk | null>(null);
  const [diskError, setDiskError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    setDisk(null);
    setDiskError(null);
    getDisk(diskId, token)
      .then((d) => {
        if (!cancelled) setDisk(d);
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        handleUnauthorized(error);
        setDiskError(error instanceof ApiError ? error.code : NETWORK_ERROR);
      });
    void loadFiles(diskId);
    return () => {
      cancelled = true;
    };
  }, [diskId, token, attempt, loadFiles]);

  const errorCode = diskError ?? (filesStatus === "error" ? filesError ?? NETWORK_ERROR : null);
  const notFound = errorCode === "NOT_FOUND";
  const failed = errorCode !== null && !notFound;
  const ready = errorCode === null && disk !== null && filesStatus === "ready";
  const progress = errorCode === null ? (disk ? 50 : 0) + (filesStatus === "ready" ? 50 : 0) : 0;

  const retry = useCallback(() => setAttempt((n) => n + 1), []);

  const state = notFound ? "notFound" : failed ? "error" : ready ? "ready" : "reading";
  const count = (type: PublicFile["type"]) => files.filter((f) => f.type === type).length;
  const counts = ready ? { photos: count("photo"), letters: count("note"), links: count("link") } : null;

  return (
    <CrtReadingView
      disk={disk}
      counts={counts}
      state={state}
      progress={progress}
      extraLines={disk ? ["DISK LABEL OK"] : []}
      footnote="Nothing is installed. This disk is private to you."
      onOpen={onOpen}
      onRetry={retry}
      notFoundAction={<Btn to={routePaths.disks()}>Back to My Disks</Btn>}
    />
  );
}
