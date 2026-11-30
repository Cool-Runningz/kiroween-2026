import { useCallback, useEffect, useRef, useState } from "react";
import { setLeaveGuard } from "./navigation";

interface Options {
  /** Hold in-app navigation and Back while true. */
  blocking: boolean;
  /** Also ask the browser to confirm closing or reloading the tab while true. */
  warnOnUnload: boolean;
}

/**
 * Intercepts in-app navigation and the Back button while `blocking`, and shows the browser's own
 * leave prompt on close or reload while `warnOnUnload`. `asking` is true while a held navigation
 * waits for an answer: render the dialog then, and call `stay` or `leave`.
 */
export function useLeaveGuard({ blocking, warnOnUnload }: Options) {
  const [held, setHeld] = useState<{ proceed: () => void } | null>(null);
  const blockingRef = useRef(blocking);
  blockingRef.current = blocking;

  useEffect(
    () =>
      setLeaveGuard({
        isBlocking: () => blockingRef.current,
        request: (proceed) => setHeld({ proceed }),
      }),
    [],
  );

  useEffect(() => {
    if (!warnOnUnload) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = ""; // required by some browsers; the text itself is never shown
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [warnOnUnload]);

  const stay = useCallback(() => setHeld(null), []);
  const leave = useCallback(() => {
    const proceed = held?.proceed;
    setHeld(null);
    proceed?.();
  }, [held]);

  return { asking: held !== null, stay, leave };
}
