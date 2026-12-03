/**
 * The sharing on/off control in the Share dialog. A real switch (role="switch", aria-checked)
 * rather than a button whose label changes: sharing is a persistent state the creator flips,
 * not a one-shot action, so the accessible name stays constant ("Share link") and state is
 * carried by aria-checked, the same split MuteButton uses with aria-pressed.
 * Deliberate exception to the square-corner rule: a switch reads as on/off only if it looks
 * like a physical rocker/pill, so the track and thumb are fully rounded here. Keeps the hard
 * offset shadow and the tomato/ink palette from the rest of the design language.
 */
export default function ShareSwitch({
  on,
  busy,
  disabled,
  onToggle,
  className = "",
}: {
  on: boolean;
  busy: boolean;
  disabled: boolean;
  onToggle: () => void;
  className?: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-busy={busy || undefined}
      disabled={disabled || busy}
      onClick={onToggle}
      className={`relative inline-flex h-8 w-14 shrink-0 items-center rounded-full border-2 border-ink px-1 shadow-[3px_3px_0_#2b2118] transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
        on ? "bg-[#a8321c]" : "bg-transparent"
      } ${className}`.trim()}
    >
      <span className="sr-only">Share link</span>
      <span
        aria-hidden="true"
        className={`inline-block h-5 w-5 rounded-full border-2 border-ink bg-paper transition-transform motion-reduce:transition-none ${
          on ? "translate-x-[22px]" : "translate-x-0"
        }`}
      />
    </button>
  );
}
