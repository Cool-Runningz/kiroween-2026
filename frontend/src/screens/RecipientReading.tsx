import { useEffect, useMemo, useState } from "react";
import type { PublishedView } from "../api/shared";
import CrtReadingView from "../components/CrtReadingView";
import { crtText } from "../lib/crtText";
import { playEject } from "../lib/soundEngine";
import { usePrefersReducedMotion } from "../lib/usePrefersReducedMotion";

interface RecipientReadingProps {
  view: PublishedView;
  /** Called when the person presses "View items": the flow moves on to the desk. */
  onOpen: () => void;
  /** The eject button on the CRT: back to the "Open it" screen. */
  onEject: () => void;
}

const STEP_MS = 300;
const LAST_STEP = 2;
const PROGRESS = [20, 60, 100];

/**
 * The CRT reading screen for a recipient (Requirement 7). A timed boot log over the view the flow
 * already loaded: no request is made here. The disk name and creator are shown only as plain
 * uppercase truncated text (Open Decision 13). Reduced motion shows the ready state at once.
 * The reading sound is played by `CrtReadingView` and stays silent until the sleeve started sound.
 */
export default function RecipientReading({ view, onOpen, onEject }: RecipientReadingProps) {
  const reduced = usePrefersReducedMotion();
  const [step, setStep] = useState(reduced ? LAST_STEP : 0);

  useEffect(() => {
    if (reduced) {
      setStep(LAST_STEP);
      return;
    }
    if (step >= LAST_STEP) return;
    const timer = window.setTimeout(() => setStep((s) => s + 1), STEP_MS);
    return () => window.clearTimeout(timer);
  }, [reduced, step]);

  const counts = useMemo(() => {
    const count = (type: "photo" | "note" | "link") => view.files.filter((f) => f.type === type).length;
    return { photos: count("photo"), letters: count("note"), links: count("link") };
  }, [view.files]);

  const ready = step >= LAST_STEP;
  const from = crtText(view.disk.creatorLabel, 20);
  const extraLines = from && step >= 1 ? [`MESSAGE: ${from}`] : [];

  return (
    <CrtReadingView
      disk={view.disk}
      counts={ready ? counts : null}
      state={ready ? "ready" : "reading"}
      progress={PROGRESS[step] ?? 100}
      readingLine={`READING DISK ........ ${crtText(view.disk.name, 20)}`}
      extraLines={extraLines}
      zeroAsItems
      onOpen={onOpen}
      onEject={() => {
        playEject();
        onEject();
      }}
      onRetry={() => {}}
      notFoundAction={null}
    />
  );
}
