import { useStore } from "../store";

/**
 * Presentational mute button (Requirement 14.3). The name is constant ("Mute sounds", matching the
 * visible label) and aria-pressed carries the state. Pressed shows a filled box and a check mark
 * in place of the note glyph, so state never depends on color alone.
 */
export function MuteButton({
  muted,
  onToggle,
  className = "",
}: {
  muted: boolean;
  onToggle: () => void;
  className?: string;
}) {
  return (
    <button
      type="button"
      aria-pressed={muted}
      onClick={onToggle}
      className={`min-h-8 border-2 border-current px-2 font-mono text-xs uppercase tracking-widest ${
        muted ? "bg-ink text-paper outline outline-1 outline-paper" : "underline underline-offset-4"
      } ${className}`}
    >
      <span aria-hidden="true">{muted ? "✓ " : "♪ "}</span>
      Mute sounds
    </button>
  );
}

/**
 * The same mute control as the Desk bar, for screens that can play a sound but have no bar
 * (the CRT reading screen and the editor's Fill step). Toggling stops any playing sound at once.
 */
export default function MuteToggle({ className = "" }: { className?: string }) {
  const muted = useStore((s) => s.muted);
  const setMuted = useStore((s) => s.setMuted);
  return <MuteButton muted={muted} onToggle={() => setMuted(!muted)} className={className} />;
}
