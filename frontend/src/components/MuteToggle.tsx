import { useStore } from "../store";

/**
 * The same mute control as the Desk bar, for screens that can play a sound but have no bar
 * (the CRT reading screen and the editor's Fill step). Toggling stops any playing sound at once.
 */
export default function MuteToggle({ className = "" }: { className?: string }) {
  const muted = useStore((s) => s.muted);
  const setMuted = useStore((s) => s.setMuted);
  return (
    <button
      type="button"
      aria-pressed={muted}
      onClick={() => setMuted(!muted)}
      className={`min-h-8 font-mono text-xs uppercase tracking-widest underline underline-offset-4 ${className}`}
    >
      <span aria-hidden="true">♪ </span>
      {muted ? "Sound muted" : "Sound on"}
    </button>
  );
}
