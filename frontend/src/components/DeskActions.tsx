import type { ObjectKind } from "../lib/accessibleNames";
import { editName, removeName } from "../lib/accessibleNames";

export const MAX_OBJECT_ROTATION = 6;

/** Clamp a rotation prop to the desk's -6..6 degree range. */
export function clampRotation(deg: number): number {
  if (!Number.isFinite(deg)) return 0;
  return Math.max(-MAX_OBJECT_ROTATION, Math.min(MAX_OBJECT_ROTATION, deg));
}

const ACT = "min-h-8 px-3 font-mono text-xs uppercase tracking-widest shadow-[2px_2px_0_#e6a92b]";

interface DeskActionsProps {
  kind: ObjectKind;
  /** Photo file name, first line of the note, or link label. */
  title: string;
  onEdit?: () => void;
  onRemove?: () => void;
}

/**
 * Edit and Remove buttons for one desk object. Always in the DOM, so keyboard users reach
 * them; shown on hover, on focus within the object and on touch devices. Must be rendered
 * as a sibling of the Open control, never inside it. Photos get Remove only.
 */
export default function DeskActions({ kind, title, onEdit, onRemove }: DeskActionsProps) {
  return (
    <div className="absolute left-0 top-0 z-10 flex gap-2 opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 motion-safe:transition-opacity [@media(hover:none)]:opacity-100">
      {kind !== "photo" && (
        <button type="button" aria-label={editName(kind, title)} onClick={onEdit} className={`${ACT} bg-paper text-ink`}>
          Edit
        </button>
      )}
      <button type="button" aria-label={removeName(kind, title)} onClick={onRemove} className={`${ACT} bg-ink text-paper`}>
        Remove
      </button>
    </div>
  );
}
