import { MuteButton } from "./MuteToggle";

export interface RecipientBarProps {
  diskName: string;
  /** Trimmed creator label; the "from" part is left out when empty. */
  creatorLabel: string;
  muted: boolean;
  onToggleMute: () => void;
}

/**
 * Thin cream bar for the recipient desk. The wordmark, where the disk is from, and the mute
 * control. No Save, My disks, clock, tour or "Sound on" text. The shell supplies the skip link.
 */
export default function RecipientBar({ diskName, creatorLabel, muted, onToggleMute }: RecipientBarProps) {
  const from = creatorLabel.trim();
  const where = `A:\\${diskName.toUpperCase()}${from ? ` · from ${from}` : ""}`;
  return (
    <header className="relative z-30 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 bg-paper/95 px-6 py-2.5 text-ink shadow-md">
      <div className="flex min-w-0 items-center gap-4">
        <span className="font-display text-base font-extrabold tracking-tight">Floppygram</span>
        <span aria-hidden="true" className="h-5 w-px bg-ink/40" />
        <span title={where} className="min-w-0 max-w-[40ch] truncate font-mono text-xs tracking-widest text-ink/80">
          {where}
        </span>
      </div>
      <MuteButton muted={muted} onToggle={onToggleMute} />
    </header>
  );
}
