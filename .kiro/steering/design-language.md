---
inclusion: always
---
# Floppygram — Design Language

The approved visual direction is the "hybrid": a warm desk, a small CRT on it, and tactile objects for memories. Full detail and reference code live in `docs/design/`. The Magic Patterns project is the visual source of truth: https://www.magicpatterns.com/os/vBhp8NmM29PQn7yJASRa99?file=fdvy5STeKKHTnwwunid27H

Before building or changing any UI, read `docs/design/README.md`.

## The concept in three parts

1. **The desk is the world.** Every recipient screen sits on a desk surface (felt by default). The disk, sticky notes and contents lie on it like physical objects.
2. **The CRT is the machine's voice.** A small beige monitor with a floppy drive handles system moments only: reading the disk, "DISK READY", "NO DISK FOUND". Phosphor green appears only here.
3. **Memories are tactile objects.** Photos are Polaroids, letters are lined paper, links are luggage tags. Never render contents as rows in a file manager or as generic cards.

## Rules

- Phosphor green (`phos`) is for the CRT screen only. Photos, letters and tags are never tinted green.
- Fonts have jobs: Fraunces for headlines and buttons, Caveat for disk labels, photo captions and short notes only, Courier Prime for letter body text, IBM Plex Mono for small system labels, VT323 on the CRT screen only. Never set a paragraph in Caveat.
- Buttons are flat, square-cornered, with a hard offset shadow. No gradients on UI chrome.
- Avoid: rounded SaaS cards, dashboard layouts, Windows 95 chrome, purple gradients, emoji as icons.
- Slight rotation (about -6 to 6 degrees) on desk objects is part of the look. Remove rotation from anything that holds long text being read (opened letter modal rotation stays at 1 degree or less).
- Copy is warm and plain. The sleeve button says "Open it". Do not use "Pull it out" or other physical verbs that read as innuendo.

## Kiro Edition

- The **Kiro Edition** is the Kiro purple plastic (`#8F46FF`), one of the six curated plastics (tomato, blue, mustard, black, green, kiro). The creator chooses it like any other colour; there is no separate edition control. Reference: `docs/design/reference/ghostArt.tsx`.
- Choosing the Kiro purple plastic adds the treatment: a die-cut Kiro ghost sticker over the label corner, sparkles, an edition line on the label, a lavender printed sleeve with a stamp, and an edition chip.
- Never tint the edition green. Green is for the CRT only (the CRT may print "KIRO EDITION").
- The ghost is the official Kiro artwork: `docs/design/assets/kiro-ghost.svg` (20 x 24). Import that file in the app instead of copying path data.
- Text on Kiro purple is white or cream, never ink (ink on `#8F46FF` fails AA).

## Scope decisions (MVP)

- No draggable or resizable windows, no taskbar, no Start menu, no system tray. The desk is a fixed arrangement. `react-rnd` is not used for the MVP.
- Opened items appear in a modal on the desk, or in the guided tour. There is no window manager.
- Sound is initialized when the recipient (or creator preview) clicks "Open it" on the sleeve screen, with a mute control always available.
- Stretch goals, only after the MVP works end to end: drag objects around the desk (needs a keyboard equivalent), animated item "spill", drag-to-insert disk on arrival, drag to reorder in the editor (up/down buttons are the baseline).
- Night mode (CRT glow dims the room) is optional. Build it only if it stays a single toggle on the desk container.

## Accessibility reminders specific to this design

- Every Polaroid, letter and tag must be a real `button` or `a` with an accessible name. Decorative copies of the disk are `aria-hidden`.
- Desk objects need a logical tab order (top to bottom, left to right), not DOM order based on absolute position.
- The opened-item modal traps focus, closes on Esc, and returns focus to the object that opened it.
- On cream paper (dialogs, the editor panel, shelf cards) use the ink focus ring: wrap the panel in `.on-paper` (`docs/design/tokens.css`). The default mustard ring is 1.9:1 on paper and fails 3:1.
- White text on tomato (`#d8452a`) is 4.4:1, below AA for 12px text. On paper panels use `DialogBtn` (`#a8321c`, 6.7:1) and `#a8321c` for error text. See `docs/design/components.md`.
- Save status, capacity warnings and upload errors are announced in live regions (`role="status"` or `role="alert"`).
- Text over the felt, walnut and slate surfaces must meet WCAG 2.2 AA. Check the small mono labels that use reduced opacity before shipping.
- Every motion (sleeve rise, disk slide, cursor blink) has a `prefers-reduced-motion` version, and the sleeve screen has no "Skip the intro" (decided: the arrival is always played through; motion is already instant under `prefers-reduced-motion`).
