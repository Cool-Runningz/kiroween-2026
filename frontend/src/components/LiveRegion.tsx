export interface LiveRegionProps {
  /** Text to announce. Change it to announce again; empty announces nothing. */
  message: string;
  /** `polite` waits for a pause (status). `assertive` interrupts (errors). */
  politeness?: "polite" | "assertive";
  /** Show the text on screen too. Default: visually hidden, still read aloud. */
  visible?: boolean;
  className?: string;
}

/**
 * Always-mounted live region. Mounting it before the message changes is what makes
 * screen readers announce reliably. Never put secrets or file contents in `message`.
 */
export default function LiveRegion({
  message,
  politeness = "polite",
  visible = false,
  className = "",
}: LiveRegionProps) {
  const classes = `${visible ? "" : "sr-only"} ${className}`.trim();
  return politeness === "assertive" ? (
    <div role="alert" aria-live="assertive" aria-atomic="true" className={classes}>
      {message}
    </div>
  ) : (
    <div role="status" aria-live="polite" aria-atomic="true" className={classes}>
      {message}
    </div>
  );
}
