import { useEffect, useRef, useState } from "react";
import LinkStatusIcon from "./LinkStatusIcon";

interface CopyLinkButtonProps {
  /** Full accessible name, for example "Copy link: Our playlist". */
  name: string;
  /** Resolves true when the copy worked. */
  onCopy: () => Promise<boolean>;
  disabled?: boolean;
  describedBy?: string;
}

type State = "idle" | "copied" | "failed";

/** "Copy link" with a chain icon. After a click the visible text changes to "Copied" for 2 seconds. */
export default function CopyLinkButton({ name, onCopy, disabled, describedBy }: CopyLinkButtonProps) {
  const [state, setState] = useState<State>("idle");
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const click = async () => {
    const ok = await onCopy();
    setState(ok ? "copied" : "failed");
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setState("idle"), 2000);
  };
  const text = state === "copied" ? "Copied" : state === "failed" ? "Couldn't copy" : "Copy link";
  return (
    <button
      type="button"
      onClick={disabled ? undefined : () => void click()}
      disabled={disabled}
      aria-label={name}
      aria-describedby={describedBy}
      className={`mt-2 inline-flex min-h-8 items-center gap-2 border-2 px-3 font-mono text-xs uppercase tracking-widest shadow-[2px_2px_0_rgba(0,0,0,.45)] motion-safe:transition-[background-color,box-shadow,transform] motion-safe:active:translate-x-[1px] motion-safe:active:translate-y-[1px] motion-safe:active:shadow-none disabled:opacity-70 ${
        state === "copied"
          ? "border-paper bg-paper text-ink"
          : "border-paper/80 bg-transparent text-paper hover:bg-paper/15"
      }`}
    >
      {state === "copied" ? (
        <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M3 8.5l3.2 3.2L13 4.8" />
        </svg>
      ) : (
        <LinkStatusIcon on />
      )}
      <span aria-hidden="true">{text}</span>
    </button>
  );
}
