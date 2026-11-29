# Components

Reference code: `reference/hybrid.tsx` and `reference/Floppy.tsx`. Port these into `frontend/src/components/`, keeping props and class names where possible. Styling comes from `tokens.css`.

## Floppy

SVG disk. Props: `color` (plastic), `title` (disk name), `subtitle` (label line), `font`, `ghost`, `size`. Use only the `solid` variant in the MVP. Ghost Edition adds the ghost mark on the label (the artwork must be original).

- Has `role="img"` and an `aria-label`. When a Floppy sits next to text that already names the disk, wrap it in `aria-hidden`.
- Color values come from the curated `PLASTIC` list (six colors). Do not allow free color input.
- Label text is clipped to the label area. Truncate long names; the 21px title fits about 12 characters.
- Disks in lists and My Disks are rotated slightly and drop-shadowed with `filter: drop-shadow(...)`.

## Desk objects

| Component | Represents | Rules |
|-----------|------------|-------|
| `Polaroid` | a photo | Pass `onClick` to make it a button (alt text then moves to the button's aria-label). Caption is Caveat. `imgH` sets image height for non-4:3 layouts. Image crop is `object-cover` |
| `Letter` | a note | Title in Caveat, body in Courier Prime, lined-paper background. `full` shows the whole body, otherwise 2 lines. File name shown small in mono |
| `Tag` | a link | Luggage-tag shape via `clip-path`. Renders an `<a>` that opens in a new tab with `rel="noopener noreferrer"`. Show the host, never the full URL |
| `Sticky` | a short message | Decoration or system message only, never user content storage |

Rotation (`rotate` prop) is part of the look. Keep it between -6 and 6 degrees on desk objects.

## Machine

- `Crt`: beige monitor with drive slot and activity LED. Children render inside the screen in VT323 phosphor green. `inserted` shows the disk edge in the slot and the disk name. Use it for: reading the disk, status ("DISK READY"), errors ("NO DISK FOUND"). Do not put user content inside it.
- `Sleeve`: kraft paper sleeve with the disk rising out of it. `rise` plays the entrance animation (disabled by reduced motion). Used on the arrival screen.

## Controls

- `Btn`: variants `primary` (tomato, main action such as Save), `paper` (cream, main action on dark surfaces), `ghost` (outlined), `danger` (ink, for destructive actions). Flat, square, hard offset shadow, mono uppercase label. Do not add rounded corners.
- `Capacity`: 25-block bar. Turns mustard at 70% and tomato at 90%, shows "almost full" at 90%. Has `role="progressbar"` and `aria-valuetext`. `usedMb` and `totalMb` come from the disk's size fields (see `screens.md`).
- `DeskBar`: thin cream bar across the top of desk screens, with the product name, context, and a few controls.

## Not built as components yet

Share-link dialog, upload progress item, toast/live-region wrapper, modal shell for opened items (the desk frame has one inline), form field set (the editor uses inline classes). Build these once, from the patterns in the editor frame, instead of copying the inline markup.
