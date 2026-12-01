import { useEffect, useRef, useState } from "react";
import LiveRegion from "../components/LiveRegion";
import Screen from "../components/Screen";
import { NETWORK_ERROR, messageFor } from "../lib/errorMessages";
import { readSharingFragment, type FragmentResult } from "../lib/sharingToken";
import { screenTitles } from "../router/routes";
import { useRecipientStore } from "../store/recipientStore";
import LinkUnavailable from "./LinkUnavailable";
import RecipientDesk from "./RecipientDesk";
import RecipientReading from "./RecipientReading";
import RecipientSleeve from "./RecipientSleeve";

const felt = "desk-felt relative flex min-h-screen w-full flex-col items-center justify-center overflow-hidden px-6 py-12 text-paper";

type View = "loading" | "error" | "sleeve" | "reading" | "desk" | "missing" | "off";

const STAGE_NAMES: Record<View, string> = {
  loading: "Getting your disk",
  error: "We couldn't open this disk",
  sleeve: screenTitles.shared,
  reading: "Reading your disk",
  desk: "Desk",
  missing: "Link unavailable",
  off: "Link unavailable",
};

// Stages whose h1 takes focus when they appear. Loading and error keep their own focus rules.
const FOCUS_H1: ReadonlySet<View> = new Set(["sleeve", "reading", "desk", "missing", "off"]);

/** The status region mounts empty and receives its text after mounting, so screen readers announce it. */
function LoadingStatus() {
  const [text, setText] = useState("");
  useEffect(() => setText("Getting your disk"), []);
  return (
    <p role="status" className="mt-4 font-mono text-xs uppercase tracking-widest">
      {text}
    </p>
  );
}

function RetryError({ onRetry }: { onRetry: () => void }) {
  const retry = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    retry.current?.focus();
  }, []);
  return (
    <Screen title={screenTitles.shared} heading="We couldn't open this disk" className={felt}>
      <p role="alert" className="mt-4 max-w-prose text-center">
        {messageFor(NETWORK_ERROR)}
      </p>
      <button
        ref={retry}
        type="button"
        onClick={onRetry}
        className="mt-6 bg-mustard px-6 py-3 font-display text-xl font-extrabold text-ink shadow-[5px_5px_0_#2b2118]"
      >
        Try again
      </button>
    </Screen>
  );
}

/**
 * `/d#s=<token>`: sleeve, then reading, then desk, or Link unavailable. The Sharing_Token is read
 * from the fragment once on mount and stays in the address bar so a reload keeps access.
 * Nothing here reads the Management_Token.
 */
export default function RecipientFlow() {
  const [fragment] = useState<FragmentResult>(() => readSharingFragment());
  const status = useRecipientStore((s) => s.status);
  const stage = useRecipientStore((s) => s.stage);
  const view = useRecipientStore((s) => s.view);
  const setStage = useRecipientStore((s) => s.setStage);
  const [announcement, setAnnouncement] = useState("");

  useEffect(() => {
    if (fragment.kind === "token") useRecipientStore.getState().start({ kind: "shared", token: fragment.token });
    return () => useRecipientStore.getState().reset();
  }, [fragment]);

  let current: View;
  if (fragment.kind !== "token" || status === "unavailable" || status === "notSaved") current = "missing";
  else if (status === "off") current = "off";
  else if (status === "error") current = "error";
  else if (status === "ready" && view) current = stage === "arrival" ? "sleeve" : stage;
  else current = "loading";

  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    setAnnouncement(`${STAGE_NAMES[current]} page`);
    if (FOCUS_H1.has(current)) document.querySelector<HTMLElement>("main h1")?.focus();
  }, [current]);

  const retry = () => {
    const source = useRecipientStore.getState().source;
    if (source) useRecipientStore.getState().start(source);
  };

  let body;
  if (current === "loading") {
    body = (
      <Screen title={screenTitles.shared} className={felt}>
        <LoadingStatus />
      </Screen>
    );
  } else if (current === "error") {
    body = <RetryError onRetry={retry} />;
  } else if (current === "sleeve" && view) {
    body = <RecipientSleeve disk={view.disk} onOpen={() => setStage("reading")} onSkip={() => setStage("desk")} />;
  } else if (current === "reading") {
    body = view ? <RecipientReading view={view} onOpen={() => setStage("desk")} /> : null;
  } else if (current === "desk") {
    body = view ? <RecipientDesk view={view} onEject={() => setStage("arrival")} /> : null;
  } else {
    body = <LinkUnavailable reason={current === "off" ? "off" : "missing"} />;
  }

  return (
    <>
      <LiveRegion message={announcement} />
      {body}
    </>
  );
}
