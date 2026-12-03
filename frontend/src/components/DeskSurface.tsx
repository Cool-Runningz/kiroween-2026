import type { ReactNode } from "react";
import { computeDeskLayout, ZONE_HEIGHT, ZONE_WIDTH, type DeskKind } from "../lib/deskLayout";
import Letter from "./Letter";
import { DeskPolaroid } from "./Polaroid";
import Tag from "./Tag";

/** The narrow shape both the creator's files and a recipient's published files map onto. */
export interface DeskFile {
  fileId: string;
  type: DeskKind;
  fileName?: string;
  text?: string;
  url?: string;
  label?: string;
  previewUrl?: string | null;
}

export interface DeskSurfaceProps {
  /** Already in desk order. DOM order follows computeDeskLayout, which is the visual order. */
  files: readonly DeskFile[];
  cols: number;
  single: boolean;
  onOpen: (fileId: string) => void;
  onPreviewError?: () => void;
  /** Creator only. Without it no Edit or Remove controls are rendered. */
  actions?: { onEdit: (fileId: string) => void; onRemove: (fileId: string) => void };
  /** Extra control rendered inside each link's item (the recipient's "Copy link"). */
  linkExtra?: (file: DeskFile) => ReactNode;
  /** Rendered before the desk objects in the same list (upload rows). */
  leading?: ReactNode;
}

/** Widths when the desk holds exactly one object ("centered and larger"). */
const SINGLE_WIDTH: Readonly<Record<DeskKind, number>> = { photo: 300, note: 420, link: 260 };

/** The list of desk objects, placed by the grid with only the layout's jitter applied. */
export default function DeskSurface({ files, cols, single, onOpen, onPreviewError, actions, linkExtra, leading }: DeskSurfaceProps) {
  // One column (a phone or a narrow window): centre the column and each object in it.
  const centered = cols === 1;
  const layout = computeDeskLayout(files.map((f) => ({ fileId: f.fileId, kind: f.type })), cols);
  return (
    <ul
      className={single ? "flex justify-center pt-6" : `grid items-start gap-x-4 gap-y-3 ${centered ? "justify-center justify-items-center" : "justify-start"}`}
      style={single ? undefined : { gridTemplateColumns: `repeat(${cols}, minmax(0, ${ZONE_WIDTH}px))` }}
    >
      {leading}
      {layout.map((place) => {
        const f = files[place.zoneIndex]!;
        // The layout's x and y are zone corner plus jitter; the grid places the zone, so only
        // the jitter is applied here (a relative nudge that never moves DOM order).
        const jitterX = place.x - (place.zoneIndex % cols) * ZONE_WIDTH;
        const jitterY = place.y - Math.floor(place.zoneIndex / cols) * ZONE_HEIGHT;
        const common = {
          rotate: place.rotateDeg,
          className: "max-w-full",
          style: single ? { maxWidth: "100%" } : { maxWidth: "100%", top: jitterY, left: centered ? 0 : Math.max(0, jitterX) },
        };
        if (f.type === "photo") {
          return (
            <DeskPolaroid
              key={f.fileId}
              fileName={f.fileName ?? "Photo"}
              previewUrl={f.previewUrl}
              width={single ? SINGLE_WIDTH.photo : undefined}
              {...common}
              onOpen={() => onOpen(f.fileId)}
              onRemove={actions ? () => actions.onRemove(f.fileId) : undefined}
              onPreviewError={onPreviewError}
            />
          );
        }
        if (f.type === "note") {
          return (
            <Letter
              key={f.fileId}
              fileName="LETTER.TXT"
              text={f.text ?? ""}
              width={single ? SINGLE_WIDTH.note : undefined}
              {...common}
              onOpen={() => onOpen(f.fileId)}
              onEdit={actions ? () => actions.onEdit(f.fileId) : undefined}
              onRemove={actions ? () => actions.onRemove(f.fileId) : undefined}
            />
          );
        }
        return (
          <Tag
            key={f.fileId}
            label={f.label ?? ""}
            url={f.url ?? ""}
            width={single ? SINGLE_WIDTH.link : undefined}
            {...common}
            onEdit={actions ? () => actions.onEdit(f.fileId) : undefined}
            onRemove={actions ? () => actions.onRemove(f.fileId) : undefined}
            extra={linkExtra?.(f)}
          />
        );
      })}
    </ul>
  );
}
