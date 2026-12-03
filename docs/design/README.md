# Floppygram design handoff

The approved direction is the "hybrid" (warm desk, small CRT, tactile objects). This folder tells a build agent how to turn it into the React app. The rules that always apply are in `.kiro/steering/design-language.md`.

## Source of truth

Magic Patterns project: https://www.magicpatterns.com/os/vBhp8NmM29PQn7yJASRa99

| Page | What it holds |
|------|---------------|
| Floppygram Hybrid (`fdvy5STeKKHTnwwunid27H`) | The approved design: every screen and state, laid out in reading order |
| Page 1 (`eQsaobsYFX1R8GNyPXZrDp`) | Archive of the four first-round explorations (A Sunday Desk, B Phosphor, C System Mono, D Unboxing). Reference only, do not build from them |

The prototype is `skFwaoGqBD7RJfzG7CrZ8K`. Each frame is an OS file whose `index.tsx` is the exact markup. An agent with the Magic Patterns MCP can read it with `read_file` (`osId` above, `osFile` = the frame id, `path` = `index.tsx`). Shared code is in `shared/hybrid.tsx` and `shared/components/Floppy.tsx` (copied to `reference/`).

Frame ids:

| Screen | Frame id |
|--------|----------|
| Landing | `t39VzavepCoCYhsKos3RKQ` |
| Sleeve arrival | `stbNUztgFUmNP3dZSHt4Gb` |
| Reading the disk | `65ZwgpivWgKwaRoLY1thbn` |
| Recipient desk | `p4HqPrwLmQfwhGaVP3tJYS` |
| Guided tour | `wX8xFHXZ12gubaxcbYnfKU` |
| Link unavailable | `ampZPXYj4yaLRdPYuU37NT` |
| Disk editor | `sBtAkRAJiUC7vLncS5dcQs` |
| My disks | `bn5yPNEEqeyuB6NrjFPRxD` |
| Mobile desk | `eS4eEeTbTDHDJ4fcPuvuME` |
| Creator desk | `7RvDQkgzijsYKhpJoDVdxs` |
| Rename dialog | `fANcbUPe6YcGLD3frhG51o` |
| Private link notice | `uzN5hc4P7oBABa4gD5tzSv` |
| Share dialog | `mKPu9TjDn2kgpohwgc4aLg` |
| Mobile editor | `tC6Gn8FPENL1nKu6RJcDyK` |
| Design system sheet | `hTZ1g9AtnEccpHhrgatZTt` |

## Files here

- `tokens.css`: Tailwind v4 theme, desk surfaces, CRT effects, motion, focus ring.
- `components.md`: each reusable piece, its props, and rules for using it.
- `screens.md`: every screen and state, mapped to routes and to the data model, plus open questions.
- `reference/Floppy.tsx`, `reference/hybrid.tsx` and `reference/ghostArt.tsx`: working component code to port. They are reference, not compiled, and use hard-coded layout that the app must replace with computed layout.

## Before building: three things to settle

1. **Tailwind (decided: add it, not yet done).** The prototype is written in Tailwind CSS v4 utility classes, and `frontend/` does not have Tailwind yet. When UI implementation starts, add `tailwindcss` and `@tailwindcss/vite` first, then paste `tokens.css`. Do not translate the classes to hand-written CSS.
2. **`react-rnd`.** It is still in `frontend/package.json` and the Phase 1 spec, but the MVP does not use it. Leave it unused or remove it, and update the Phase 1 spec files when that is touched.
3. **Design vs. spec gaps.** Decisions are recorded in `screens.md` under "Design vs. spec gaps". Some need a backend or spec change before the screen they affect can be built.

## Build order

1. Tailwind and `tokens.css`. Confirm fonts load.
2. Core objects from `components.md`: Floppy, Btn, Capacity, Polaroid, Letter, Tag, Sticky. Render them on a dev page with the design-system frame beside it.
3. Machine pieces: Crt, Sleeve.
4. Recipient flow: sleeve, reading, desk, opened-item modal, guided tour, link unavailable. This is the product's payoff, so finish and polish it before the creator side.
5. Creator flow: landing, editor (Look, Fill, Send), My Disks, delete confirmation.
6. Mobile layout of the desk (see `screens.md`).
7. Accessibility pass and polish. The checks below should be run as each screen is built, not saved for the end.

## Acceptance checks for every screen

- Reaches the keyboard: every action works with Tab, Enter, Space and Esc, in a logical order.
- Visible focus ring on every control (3px mustard, from `tokens.css`).
- Automated axe check passes with no serious or critical issues.
- Contrast meets WCAG 2.2 AA for every text and surface pairing. Specifically verify: small mono labels at reduced opacity (`ink/60`, `ink/70`, `paper/80`), mustard text on felt, and dim phosphor text on the CRT.
- `prefers-reduced-motion`: all animation becomes an instant change. The sleeve screen has no "Skip the intro" by design.
- Screen reader: Polaroids, letters and tags have meaningful names. Save status, capacity and errors are announced.
- Looks right with 0, 1, a few, and the maximum number of items.

## Out of scope for the MVP

Window management, taskbar, Start menu, ZIP download ("Keep everything"), open/view counts, and anything in the deferred list in `product-context.md`. Stretch goals (only after the MVP works): draggable desk objects, animated spill, drag-to-insert disk, drag-to-reorder, night mode.
