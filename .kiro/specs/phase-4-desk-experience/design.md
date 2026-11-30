# Design Document

## Overview

Phase 4 builds the creator-facing Floppygram app in `frontend/`. A creator arrives, makes or opens a disk, watches a small CRT "read" it, and lands on a warm desk that shows the disk's photos as Polaroids, notes as lined-paper Letters, and links as luggage Tags. From there the creator customizes the disk's look, adds and edits contents, uploads photos with retry/cancel, and explicitly saves.

This phase changes no backend code. It consumes the existing REST API through `frontend/src/api/{client,disks,files}.ts` exactly as those modules are written today. Where a design choice would require a backend change (new field, new endpoint, changed validation), this document takes the no-backend-change fallback and flags the alternative as a follow-up decision for the user, explained in plain language (see "Decisions assumed" below).

The approved visual source of truth is the Magic Patterns project (`osId vBhp8NmM29PQn7yJASRa99`), read live via the Magic Patterns MCP (read-only; this design never writes to it). `docs/design/` is a snapshot of that project's `screens.md`, `components.md`, `tokens.css` and `reference/*.tsx`; this document treats the live project as authoritative when the two differ, and calls out the gaps found while re-reading `sBtAkRAJiUC7vLncS5dcQs` (Disk Editor) and `reference/{Floppy,hybrid}.tsx` during design.

### Decisions assumed

Every Open Decision in `requirements.md` is resolved here using its **recommended** option, except where that option needs a backend or `template.yaml` change. All of these are overridable — a one-line change to this table, not a rewrite, if the user picks differently later.

| # | Decision | Option assumed | Needs backend change? | Overridable |
|---|----------|-----------------|------------------------|--------------|
| 1 | Token storage & routing | D — fragment link (`/#t=<token>`), stripped from the address bar after read; default `sessionStorage`, opt-in "Remember this browser" promotes to `localStorage`. In-house router (no new dependency). | No | Yes |
| 2 | Preview framing | B — the Desk is the creator's working view; no separate "preview as recipient" banner is required by any acceptance criterion, so none is built in Phase 4. Reusable display components satisfy Requirement 19.4-19.5. | No | Yes |
| 3 | State shape / unsaved tracking | Session-only `dirty` flag (Option B): set on any successful write this session, cleared on Save; after a reload show "Never saved" when `savedAt` is absent. Upload concurrency: 2 at a time. | No | Yes |
| 4 | Porting approach | A — component-by-component into `frontend/src/components/`, per `components.md` boundaries. | No | Yes |
| 5 | Sound assets & persistence | A — small sounds synthesized at runtime with the Web Audio API (no files, no licensing). Mute preference in `localStorage` (a harmless boolean, not a secret). | No | Yes |
| 6 | Item order / reordering | A — order by type, then `addedInGeneration`, then `fileId`. No reorder controls (Option A has none). Limitation noted in README. | No | Yes |
| 7 | Color/label-style mapping | **USER-APPROVED: Option A.** Keep a frontend translation table (curated design names to existing Backend values) in `frontend/src/lib/diskOptions.ts`, with NO backend change. This keeps the frontend decoupled from backend words. | No | Yes |
| 8 | Kiro Edition storage (replaces Ghost Edition) | **Resolved (simplified).** No backend change. Kiro Edition is the Kiro purple plastic `#8F46FF`, one of the six curated plastics; there is no separate Edition choice. The translation table in `frontend/src/lib/diskOptions.ts` maps `kiro` to `pumpkin` (formerly Grape) and reads any stored `colors` containing `ghost-white` (including disks made earlier as Ghost Edition) as `kiro`. Edition is derived (`plastic === 'kiro'`), not stored. The `Edition` type is `'none' \| 'kiro'` for component props. | No | Yes |
| 9 | Optional `labelLine` | A — omit it; show `name` only. | No | Yes |
| 10 | Mobile layouts | A — desktop/tablet only, no horizontal scroll at 320px (Requirement 20.3-20.4 still hold). | No | Yes |
| 11 | New dependencies | Tailwind v4 (`tailwindcss`, `@tailwindcss/vite`) — user-approved. Fonts: Google Fonts `@import` in the main CSS (no `@fontsource` packages) — user-approved, differs from the doc's self-host recommendation because the user chose the simpler option. | No | Yes |
| 12 | Testing approach | A — axe + Testing Library keyboard flows in Vitest/jsdom, plus a manual browser pass for contrast and screen reader. | No | Yes |
| 13 | Delivery steps | Per the suggested order, Tailwind/tokens step first (see "Delivery Order" below). | No | Yes |
| 14 | Preview URL expiry | C — refresh on window focus and on image error. | No | Yes |
| 15 | Property-test library | **USER-APPROVED:** add `fast-check` as a dev dependency for the property tests in Correctness Properties 1-10. Dev-only, no runtime weight. | No | Yes |

#### Open Decision 7: resolved (USER-APPROVED, translation table, no backend change)

**In plain words:** the approved visual design has six disk colors (Tomato, Blue, Mustard, Black, Green, Kiro purple) and four label styles (Plain, Handwritten, Typed, Stickers). The backend (already built, in a file called `backend/src/lib/diskOptions.ts`) only knows eight different, differently-named colors (`classic-gray`, `sunset-orange`, ...) and four differently-named label styles, because that file was written before the visual design existed, as a placeholder. A disk's color is sent to the backend as one of its eight approved words; the backend will reject anything else.

The user approved keeping a frontend translation table with no backend change. The table lives in `frontend/src/lib/diskOptions.ts` and maps each of the six design colors to one of the backend's eight words (for example Tomato → `cherry-red`, Kiro purple → `pumpkin`), and each of the four label styles to one of the backend's four words. This keeps the frontend decoupled from backend words. Two of the backend's eight color slots go unused. Renaming the words in `backend/src/lib/diskOptions.ts` is not part of Phase 4.

### Magic Patterns briefs needed (not designed there — build these through Magic Patterns first)

These are missing from the Magic Patterns project and should not be invented in code. Each is a short brief the user can run through Magic Patterns and import, named for what it should contain:

1. **Creator desk with edit controls.** The existing "Recipient desk" frame (`p4HqPrwLmQfwhGaVP3tJYS`) is read-only reference: fixed pixel positions for a fixed item count, a "Keep this" download action (Phase 5), and no Add/Edit/Remove/Save controls. Brief: a creator variant of the desk — same visual family (felt desk, CRT, Polaroid/Letter/Tag objects) plus a `DeskBar` with Add Photos/Letter/Link, a Capacity meter, a Save button and status text, and per-object Edit/Remove affordances that do not live inside the same button that opens the item. States: 0, 1, a few, and 100 items; an upload-in-progress row; a capacity-near/full state. Data: the same `PublicFile`/`PublicPendingUpload` shapes already in `frontend/src/api/files.ts`.
2. **Mobile My Disks.** Not designed anywhere in the project (confirmed absent from both `screens.md` and the live frames). Needed only if Open Decision 10 is later changed to include mobile layouts; not needed for this phase's assumed Option A.

The Rename dialog and the Private link notice (with "Remember this browser") now have frames and are listed in the Component Reuse Plan, so they are no longer briefs. Everything else this design needs is already in the Magic Patterns project and is reused per the table in "Architecture → Component Reuse Plan" below.

## Architecture

### High-level shape

```mermaid
graph TD
  A[main.tsx] --> B[App.tsx: Router + Providers]
  B --> C[Landing]
  B --> D[My Disks]
  B --> E[Disk Editor - Look/Fill]
  B --> F[Sleeve Screen]
  B --> G[CRT Reading Screen]
  B --> H[Desk]
  H --> I[Item Modal]
  H --> J[Upload rows]
  D --> K[Rename dialog]
  D --> L[Delete dialog]
  H --> M[Unsaved-changes leave dialog]

  C & D & E & F & G & H -.-> N[Zustand store: server slice + ui slice]
  N -.-> O[api/disks.ts, api/files.ts, api/client.ts - unchanged]
  H -.-> P[Sound engine]
  N -.-> Q[Token store - sessionStorage/localStorage]
```

### Folder layout (new/changed under `frontend/src/`)

```
src/
  main.tsx                      # unchanged entry
  App.tsx                       # replaced: mounts Router
  index.css                     # NEW: @import 'tailwindcss'; font @import; tokens.css content; a11y edits
  router/
    Router.tsx                  # NEW: tiny in-house router (path-based), route table
    routes.ts                   # NEW: route name constants + param helpers
  store/
    index.ts                    # REPLACED: composed store (see Data Models)
    disksSlice.ts                # NEW: server-derived disk records, loading/error state
    filesSlice.ts                 # NEW: server-derived file lists per disk, pending uploads
    uiSlice.ts                     # NEW: modal/open item, active screen, dirty flags, step state
    tokenSlice.ts                  # NEW: management token, "remember this browser" flag
  lib/
    tokenStorage.ts               # NEW: fragment read/strip, session/local persistence, never-log guarantee
    diskOptions.ts                # NEW: curated color/label-style lists + mapping to backend values (OD7 fallback)
    deskLayout.ts                  # NEW: pure layout algorithm (Correctness Properties 1-3)
    accessibleNames.ts             # NEW: pure accessible-name builders (Correctness Property 4)
    validation.ts                   # NEW: client-side bounds checks mirroring backend limits (Correctness Property 7)
    errorMessages.ts                 # NEW: one `code -> message` map (Requirement 13.16)
    uploadMachine.ts                   # NEW: pure reducer for the upload state machine (Correctness Property 5)
    dirtyTracking.ts                    # NEW: pure reducer for session dirty-flag (Correctness Property 6)
    soundEngine.ts                       # NEW: Web Audio synth + mute persistence
    capacity.ts                           # NEW: pure usedMb/totalMb -> visual state (Correctness Property 8)
  components/
    Floppy.tsx                     # ported, solid-only
    Btn.tsx, Capacity.tsx, Sticky.tsx   # ported, small edits
    Polaroid.tsx, Letter.tsx, Tag.tsx      # ported, refactored (separate edit/remove controls)
    Crt.tsx, Sleeve.tsx                      # ported, a11y edits
    DeskBar.tsx                                # ported, mute button + skip link, no clock
    ModalShell.tsx                               # NEW: focus-trap dialog shell
    LiveRegion.tsx                                 # NEW: polite/assertive wrapper
    Field.tsx                                        # NEW: labeled input/textarea/select wrapper
    UploadRow.tsx                                      # NEW
    RenameDialog.tsx, DeleteDialog.tsx, LeaveDialog.tsx  # NEW
  screens/
    Landing.tsx
    MyDisks.tsx
    DiskEditor.tsx                 # Look + Fill only
    SleeveScreen.tsx
    CrtReadingScreen.tsx
    Desk.tsx
  dev/                            # unchanged; gated by import.meta.env.DEV, excluded from the creator build's routes
```

`frontend/src/api/client.ts`, `disks.ts`, `files.ts` are consumed unchanged. `frontend/src/dev/*` keeps working as a standalone dev harness but is no longer reachable from any creator-facing route (Requirement 1.8).

### Routing (Open Decision 1, Option D)

A path-based in-house router (no new dependency), five routes:

| Path | Screen | Notes |
|------|--------|-------|
| `/` | Landing | Also the forget-browser / no-token fallback target |
| `/disks` | My Disks | Requires a token in the store; else shows Landing's explanation per Requirement 2.6 |
| `/disks/new` | Disk Editor (new) | |
| `/disks/:diskId/edit` | Disk Editor (existing) | |
| `/disks/:diskId` | Sleeve → CRT → Desk flow | Internal screen state (`arrival | reading | desk`) is UI-slice state, not separate routes, so Back from Desk to Sleeve stays inside one route entry when that is the better experience; direct URL entry starts at Desk if files are already cached this session, else at Sleeve (Requirement 1.7) |

The router reads `window.location.pathname` and the `#t=<token>` fragment on mount. Token handling:

1. On first mount, if `location.hash` matches `#t=...`, read it, call `tokenSlice.setToken(value)`, then `history.replaceState` with the hash removed — the token is never left visible in the address bar (Requirement 2.8).
2. The token is kept in `sessionStorage` by default. A "Remember this browser" checkbox (shown once, on first successful `createDisk`, per Requirement 2.3) opts into copying it to `localStorage`; "Forget this browser" (Requirement 2.7) clears both.
3. `tokenStorage.ts` is the only module allowed to touch `sessionStorage`/`localStorage` for the token, and it never calls `console.*`, never builds a URL containing it, and never passes it to any logging or analytics call — enforced by Correctness Property 4 below and by code review (no telemetry library exists in this project).
4. Browser Back/Forward use the native `popstate` event; the router re-derives screen state from the path, and the unsaved-changes guard (Requirement 1.6, 12.7) intercepts navigation before the store updates when `dirty` is true.

## Components and Interfaces

### Component Reuse Plan (source → target)

| Source (Magic Patterns / `docs/design/`) | Target | Treatment |
|---|---|---|
| `docs/design/tokens.css` | `frontend/src/index.css` | Copy after `@import 'tailwindcss';`. **Edits:** (a) add a second, ink-colored focus ring rule for mustard-on-paper contexts — measured mustard-on-paper is ~1.8:1, below AA, so `:where(button, a, input, select, textarea):focus-visible` inside `.bg-mustard` (or data attribute `data-tone="mustard"`) gets `outline-color: var(--color-ink)` instead; (b) extend the reduced-motion query to cover hover/transform transition utilities used by `Polaroid`/`Letter`/`Tag` hover states (`transition`, `hover:-translate-y-1`, `hover:scale-[1.03]`), not just `.blink`/`.rise`; (c) move the font `@import` from a comment into a live rule at the top of the file (Open Decision 11, Google Fonts option). |
| `reference/Floppy.tsx` | `frontend/src/components/Floppy.tsx` | Drop `outline`/`pixel`/`glossy` variants (keep `solid` only, per `components.md`); the `variant` prop becomes a comment, not a real option. Add title truncation (Correctness Property not needed — `truncate()` is a direct unit-testable pure function, see `lib/diskOptions.ts`/`deskLayout.ts` sibling `truncateLabel()`). Map `color`/`font`/`labelStyle` through `lib/diskOptions.ts`. Add an `edition` prop (`'none' | 'kiro'`): Kiro plastic `#8F46FF`, die-cut ghost sticker over the label corner, sparkles, a "KIRO EDITION" label line, white or cream text on purple (never ink, Requirement 8.16), and an accessible name that includes the edition (Requirement 5.15). Port from `docs/design/reference/ghostArt.tsx` (`EDITIONS`, `StickerArt`, `SPARKLE`; the `EditionChip` export is not used). Copy `docs/design/assets/kiro-ghost.svg` into `frontend/src/assets/` and import it; do not inline its path data in app code unless nesting inside the disk SVG requires it (per `components.md`). Never tint any part green. |
| `reference/hybrid.tsx`: `Btn`, `Capacity`, `Sticky` | `frontend/src/components/{Btn,Capacity,Sticky}.tsx` | Copy with small edits: `Capacity` gains a `role="status"` live announcement at the 70%/90% thresholds (Requirement 13.3) wired through `LiveRegion`, and reads `aria-valuenow`/`aria-valuetext` from `lib/capacity.ts`. **Newer source for `Capacity`:** the Creator desk frame's inline `Meter` (`docs/design/reference/CreatorDesk.tsx`, 25 blocks, `role="progressbar"`, `aria-valuetext`, "Almost full"/"Full" text) supersedes the `hybrid.tsx` version; port from it. Its near-full and full sentences are in Caveat ("only about N MB left.", "the disk is full…"); set them in `font-mono` instead (Caveat is for short notes only). Keep `role="status"` on a persistent region and change only its text, because a region that mounts with its text is not reliably announced. |
| `reference/hybrid.tsx`: `Polaroid`, `Letter`, `Tag` | `frontend/src/components/{Polaroid,Letter,Tag}.tsx` | Substantial refactor: the reference nests the *entire* object in one `onClick` button/anchor. The creator needs three separate affordances per object — **open** (button, opens the Item_Modal), **edit** (button, notes/links only), **remove** (button) — so each becomes a small `<li>`-like wrapper rendering up to three real controls, never one control doing three jobs. `Tag` becomes a real `<a target="_blank" rel="noopener noreferrer">` for "open" (satisfies Requirement 6.2) plus separate sibling Edit/Remove buttons (a link can't itself trigger Remove). File names are always shown (captions for Polaroid, small mono line for Letter/Tag). Hover-exposed actions are also exposed on keyboard focus (Requirement 6.6) by rendering them unconditionally, not with a hover-only `opacity-0`. **Newer source:** the Creator desk frame's inline `DeskObject`, `Actions` and `UploadCard` (`docs/design/reference/CreatorDesk.tsx`) already split Open from Edit/Remove as sibling controls and supersede `hybrid.tsx` for these three; port from it. Notes for the port: (a) the frame's `Tag` uses `href="#"`; use the file's real URL guarded by `isNavigableUrl` and render no anchor otherwise. (b) The `Actions` strip stays in the DOM (opacity only) and shows on `group-focus-within`, `group-hover` and `[@media(hover:none)]`; keep that, and keep the strip a sibling of the Open control so no interactive element is nested in another. (c) Photo `src` comes from the Preview_URL, not `picsum.photos`. (d) Letter titles and photo captions are Caveat in the frame; titles stay short (first line up to 60 characters, `truncate`), the body stays Courier Prime. (e) `UploadCard` is the model for `UploadRow`, but needs the Confirming state (the frame has uploading and failed only). |
| `reference/hybrid.tsx`: `Crt`, `Sleeve` | `frontend/src/components/{Crt,Sleeve}.tsx` | All decorative SVG/CSS (scanlines, glow, drive slot, LED, shutter) gets `aria-hidden="true"`; the CRT's text content is the only thing exposed to assistive tech, already true in the reference's `children` pattern, carried forward. Replace fixed pixel label sizes with a minimum `12px` (`text-[10px]`/`text-[9px]` utility classes in the reference drop below 12px and get bumped). `Sleeve` gains an `edition` prop: a lavender printed sleeve with a stamp for Kiro Edition (Requirement 3.10). No `EditionChip` is shown anywhere, and `Crt` prints no "KIRO EDITION" line (user decision; Requirements 3.10, 5.14, 9.17). |
| `reference/hybrid.tsx` (DeskBar pattern, inferred from `screens.md`'s "thin cream bar") | `frontend/src/components/DeskBar.tsx` | No clock (not in requirements). Add a real mute toggle `button` named "Mute sounds" with `aria-pressed` (Requirement 14.3) and a "Skip to content" link as the first child (Requirement 1.3). **Newer source:** the Creator desk frame's `<header>` (`docs/design/reference/CreatorDesk.tsx`) is the DeskBar: Floppygram wordmark, disk name, mute, `role="status"` save status ("Unsaved changes" with a dot plus text, "Saving…", "Saved"), and Save with `aria-describedby` pointing at the uploads note. Deviation: the frame's mute button changes its name ("Mute"/"Unmute") and has no `aria-pressed`. Port it as a toggle button per the WAI-ARIA APG pattern: constant accessible name "Mute sounds", `aria-pressed` reflecting whether sound is muted, and a visible pressed style (not color alone), so the state is never conveyed by a changing name (Requirement 14.3). The same `MuteToggle` component is used in `DeskBar` and on the Sleeve screen. The frame has no "Skip to content" link, Leave guard, STALE_WRITE banner or Confirming upload state; add them. |
| Disk Editor frame `sBtAkRAJiUC7vLncS5dcQs` | `frontend/src/screens/DiskEditor.tsx` | Build **Look and Fill steps only** — the frame's `Send` step (share link, private edit link) is Phase 5 and is not ported. The step list shown to the creator is `['Look', 'Fill']`. There is no Edition control: the frame's Edition control is not used, and the Kiro purple swatch (accessible name "Kiro purple") is the Kiro Edition, turning on the ghost sticker, sparkles and label line on the live disk with no swatch disabled (Requirement 8.14). The reference's color/style buttons use `onClick` only; the port adds `role="radiogroup"` with real arrow-key navigation (`ArrowLeft/Right` moves `aria-checked`, per standard radio-group keyboard behavior) since the frame's buttons are keyboard-reachable via Tab but not via arrow keys. The reference's item list (`rows`) is static sample data; the port replaces it with the live file list (scrollable, not clipped by `overflow-hidden` on the panel) and drops the up/down reorder buttons per Open Decision 6 (Option A has no reordering). Each color/style/edition control gets a real 24×24px minimum target. |
| Mobile Editor frame `tC6Gn8FPENL1nKu6RJcDyK` | (reference only for the desktop port's single-column fallback) | Not built as a separate screen under the assumed Open Decision 10 (desktop/tablet only), but its 44px-tall controls and fixed bottom Save bar inform the desktop layout's own touch-target sizing (Requirement 15.5) since the same component tree is shared. |
| My Disks frame `bn5yPNEEqeyuB6NrjFPRxD` | `frontend/src/screens/MyDisks.tsx` | Add a working Rename action (not in the frame) and wire search/sort to the live `listDisks` result instead of the frame's static sample shelf. The frame's "Share" status label and action are dropped entirely — Phase 5 (Requirement 9.2). |
| Rename dialog frame `fANcbUPe6YcGLD3frhG51o` and Private link notice frame `uzN5hc4P7oBABa4gD5tzSv` (`docs/design/reference/dialogs.tsx`) | `frontend/src/components/{RenameDialog,FirstDiskNotice}.tsx` | Port on `ModalShell`, keeping existing behaviour and tests. On cream paper the primary button is `DialogBtn` colours (`#a8321c` with white text, 6.7:1; white on tomato `#d8452a` is 4.4:1 and fails AA at 12px), and the panel is wrapped in `.on-paper` so `.on-paper :focus-visible { outline-color: #2b2118 }` (in `index.css`, from `docs/design/tokens.css`) gives an ink focus ring (mustard is 1.9:1 on paper). Requirements 9.6, 2, 15.7. || Recipient Desk frame `p4HqPrwLmQfwhGaVP3tJYS` | Visual reference only for `frontend/src/screens/Desk.tsx` | Positions are hard-coded pixels for a fixed sample count; the app computes layout with `lib/deskLayout.ts` instead (see Correctness Properties). No focus trap exists in the frame's inline modal — the port uses the new `ModalShell`. "Keep this" is not built (Phase 5). |
| Creator desk frame `7RvDQkgzijsYKhpJoDVdxs` (`docs/design/reference/CreatorDesk.tsx`) | `frontend/src/screens/Desk.tsx` (layout of the controls column, CRT summary, add group and empty state) | Newer than the Recipient Desk frame for the creator screen. Uses `Crt` with a new `legible` prop (see `hybrid.tsx`; large VT323 text, fits the 12px minimum). Layout, rotation and lift in the frame are index-based sample math; the app still uses `lib/deskLayout.ts`. Changes required at port time: (1) **Add buttons follow Requirement 13.3/13.4, not the frame.** The frame disables all three adds when the disk is full. Only "Add photos" is disabled when bytes are full; "Add letter" and "Add link" stay enabled (Requirement 13.3 disables only "Add photos" when full, and 13.4 disables all adds at 100 items; if the backend also rejects notes or links with `DISK_FULL`, the 13.5 alert covers it). At 100 items all three are disabled. (2) The frame has no `Floppy`; add the `Floppy` with its `edition` prop with no Edition_Chip, no spare sticker beside it and no CRT edition line (Requirements 5.14, 5.15), ported from `docs/design/reference/ghostArt.tsx`. (3) Replace the `picsum.photos` sample URLs with Preview_URLs. (4) The frame lacks the Confirming upload state, the STALE_WRITE banner with "Reload disk", the leave guard, focus management after Remove, and persistent live regions for capacity and save messages; add them from the requirements. (5) The desk section is a vertical scroll `<ul>` in the frame, which satisfies tab order only if DOM order equals visual order; keep the `computeDeskLayout` array order. |
| Guided Tour frame `wX8xFHXZ12gubaxcbYnfKU` | Not built in Phase 4 | **Deferred to a later phase** (Requirement 18). No `GuidedTour.tsx`, no "Guided tour" control and no delivery step in this phase. The frame stays as reference for that later phase; when it is built, replace the frame's keydown effect (no dependency array, a stale-closure risk) with a correctly-dependent `useEffect` and explicit focus management on each item change. |
| Landing frame `t39VzavepCoCYhsKos3RKQ` | `frontend/src/screens/Landing.tsx` | The frame's nav links are `href="#"` placeholders and its collage uses sample photo URLs; the port makes "Make a disk" a real router action and replaces the sample photos with static decorative SVG/illustration (no external image URLs, consistent with Requirement 17.6's origin allowlist). |
| Mobile Desk `eS4eEeTbTDHDJ4fcPuvuME`, Design System Sheet `hTZ1g9AtnEccpHhrgatZTt` | Reference only | Not built as app screens (mobile desk is recipient-side Phase 5 territory beyond this phase's creator scope; the sheet is a design reference, not a product screen). |
| `shared/data.ts` (if present in the live project) | Not ported | Uses external `picsum.photos` sample URLs; would violate Requirement 17.6 (no network origin outside the Backend/Upload/Preview/font hosts) if copied as-is. Real file data comes from `listFiles`. |

Two data gaps found while re-checking the live project and the backend's actual shapes, each resolved with a rule stated here so it doesn't get invented ad hoc later:

- **Notes have no `title` or `signature` field** (`PublicFile.text` is the only note content, confirmed in `frontend/src/api/files.ts`). The `Letter` component's `title` prop is derived: the first line of `text` up to 60 characters (trimmed), falling back to "Note" if the first line is empty. There is no signature concept; the `Letter`'s Caveat-styled "signature" from the reference is simply not rendered for notes (the whole body renders in Courier Prime, per Requirement 7.6).
- **Photos have only `fileName`**, no separate caption field (confirmed in `PublicFile`). Per Requirement 5.13, the Polaroid's caption is the file name, not a user-entered caption — the reference's separate `caption` prop collapses to `fileName`.

### Zustand store shapes

```ts
// store/tokenSlice.ts
interface TokenSlice {
  managementToken: string | null;
  remembered: boolean; // true => persisted to localStorage, false => sessionStorage/tab-only
  setToken(token: string, remember?: boolean): void;
  forget(): void; // clears both storages, resets to null
}

// store/disksSlice.ts
interface DisksSlice {
  disks: Record<string, PublicDisk>; // keyed by diskId, server-shaped, draft values only
  disksLoading: boolean;
  disksError: ApiError | null;
  setDisks(list: PublicDisk[]): void;
  upsertDisk(disk: PublicDisk): void;
  removeDisk(diskId: string): void;
}

// store/filesSlice.ts
interface FilesSlice {
  filesByDisk: Record<string, PublicFile[]>;
  pendingUploadsByDisk: Record<string, PublicPendingUpload[]>;
  uploads: Record<string, UploadRowState>; // fileId -> local transfer state, see uploadMachine.ts
  setFiles(diskId: string, files: PublicFile[], pending: PublicPendingUpload[]): void;
  patchUpload(fileId: string, patch: Partial<UploadRowState>): void;
  clearUpload(fileId: string): void;
}

// store/uiSlice.ts
interface UiSlice {
  openItemFileId: string | null;         // Item_Modal target
  activeDialog: "rename" | "delete" | "leave" | null;
  editorStep: "look" | "fill";
  dirtyByDisk: Record<string, boolean>;  // session-only; see dirtyTracking.ts
  staleDisk: Record<string, boolean>;    // true after STALE_WRITE, blocks further writes until reload
  muted: boolean;                        // mirrors localStorage, kept here for reactive UI
}
```

**Why this shape.** Server-derived data (`disksSlice`, `filesSlice`) is normalized by id and always treated as replaceable from the network — the store never computes derived server fields itself (Requirement 9.16: counts/sizes come from the Backend as-is). UI-only state (`uiSlice`) never persists except `muted` and the token slices, matching Requirement 2's never-log/never-URL rule and Requirement 14.4's persistence rule. Writes refetch the file list (no optimistic add/edit for notes/links, since the Backend assigns new `fileId`s on edit and the round trip is cheap); uploads and removal are the two exceptions that update local state optimistically because they have no server round trip to wait on for a usable UI (upload progress is inherently local; removal result is already known before the network call resolves visually, per Requirement 10.7's "remove the object from the Desk" wording).

**Unsaved-changes tracking (Open Decision 3, Option B).** `dirtyByDisk[diskId]` is set to `true` by `dirtyTracking.ts`'s reducer whenever a successful `updateDisk` (draft edit), `addNote`/`addLink`/`editFile`/`removeFile`, or a confirmed upload resolves for that disk, and cleared to `false` only on a successful `saveDisk`. On a fresh page load (no in-session history for that disk), the Desk shows "Never saved" whenever `savedAt` is absent, rather than asserting "no unsaved changes" — the Backend's `PublicDisk` has no field that would let the client know the true answer after a reload (Finding 7 in requirements.md).

### Upload state machine

```mermaid
stateDiagram-v2
  [*] --> Idle
  Idle --> Uploading: requestUpload ok, transfer starts
  Uploading --> Confirming: transfer 2xx
  Uploading --> Failed: transfer error/abort
  Confirming --> Committed: confirmUpload ok
  Confirming --> Confirming: CONFIRMATION_IN_PROGRESS, retry <= 5 attempts, honors Retry-After
  Confirming --> Failed: confirmUpload UPLOAD_INVALID (no retry) or attempts exhausted
  Confirming --> Idle: confirmUpload UPLOAD_NOT_FOUND (offer retryUpload)
  Failed --> Uploading: Try again (retryUpload, new URL)
  Failed --> [*]: Remove (cancelUpload)
  Uploading --> [*]: Remove (cancelUpload, abort transfer)
  Committed --> [*]: refresh file list, row removed
```

This mirrors the already-proven pattern in `frontend/src/dev/FilesDevSection.tsx` (`confirmWithRetry`, `transfer`, bounded attempts, `AbortController`), reused for its logic (not its markup) per `requirements.md`'s instruction that the dev page's patterns may be reused. `uploadMachine.ts` extracts this into a pure reducer `(state, event) => state` so it is unit- and property-testable without a real network (events are mocked API outcomes), and the screen component only dispatches events and renders `UploadRow`.

### Error-code-to-message mapping

`lib/errorMessages.ts` exports one function, `messageFor(code: string): string`, covering every code in Requirement 13 plus the 401/404/network/unknown cases from Requirements 2.5 and 13.13-13.14, each mapped to exactly one wording reused by every screen (Requirement 13.16). Example entries:

| Code | Message shown |
|---|---|
| `DISK_FULL` | "`<fileName>` would not fit — about `<N>` MB of room left on this disk." |
| `ITEM_LIMIT_REACHED` | "This disk already holds the most it can — 100 items. Remove something to add more." |
| `FILE_TOO_LARGE` | "`<fileName>` is too big. Photos can be 10 MB at most." |
| `UNSUPPORTED_FILE_TYPE` | "`<fileName>` isn't a type this disk accepts. Only JPEG, PNG and WebP photos." |
| `UPLOAD_INVALID` | "`<fileName>` didn't match what was expected. Choose it again to retry." |
| `STALE_WRITE` | "This disk changed somewhere else. Reload it to keep editing safely." |
| `CONFIRMATION_IN_PROGRESS` / `OPERATION_IN_PROGRESS` | "Still finishing up — this will just take a moment." |
| `ALREADY_COMMITTED` | (silent; triggers a refresh, no error shown) |
| `UPLOAD_NOT_FOUND` | "That upload wasn't found. Choose the file again to retry." |
| `DISK_LIMIT_REACHED` | "You've reached the limit of 50 disks. Manage your existing ones from My Disks." |
| `VALIDATION_ERROR` | field-specific text from the Backend's `field`, worded by the same table |
| `UNAUTHORIZED` (401) | "This browser no longer has valid access to that disk." |
| `NOT_FOUND` (404) | "That disk (or item) isn't there anymore." |
| network / `INTERNAL_ERROR` / unknown | "Something went wrong. Try again." |

Where the message needs a value the creator supplied (a file name), it is interpolated by the app's own template, never by echoing the Backend's raw error string (Requirement 17.7).

### Desk layout algorithm

`lib/deskLayout.ts` exports a pure function:

```ts
interface DeskLayoutInput { fileId: string; kind: "photo" | "note" | "link" }
interface DeskLayoutResult { fileId: string; x: number; y: number; rotateDeg: number; zoneIndex: number }

function computeDeskLayout(items: DeskLayoutInput[], viewportCols: number): DeskLayoutResult[]
```

Items are assigned to a grid of zones (row-major, wrapping at `viewportCols`), each zone sized generously enough for the largest object kind. Within a zone, `(x, y)` offset and `rotateDeg` (clamped to [-6, 6]) are derived deterministically from a seeded PRNG keyed by `fileId` (e.g. a small string hash feeding a splitmix-style generator) — the same `fileId` always yields the same jitter, so re-renders and reloads are visually stable (Requirement 5.4) without the Backend needing to store a position. The function's output array is already in the desired visual order (sorted by zone, top-to-bottom/left-to-right); `Desk.tsx` renders Desk_Objects by mapping over this array directly, so DOM order equals visual order "for free" (Requirement 5.7) rather than needing a second sort step that could drift out of sync.

Item ordering before layout follows Open Decision 6, Option A: type, then `addedInGeneration`, then `fileId`.

### Modal and focus management

`ModalShell.tsx` is a single reusable dialog shell used by the Item_Modal, Rename dialog, Delete `alertdialog`, and Leave-with-unsaved-changes dialog:

- Renders `role="dialog"` (or `role="alertdialog"` via a prop) with `aria-modal="true"` and a required `aria-label`/`aria-labelledby`.
- On mount: records `document.activeElement` as the return target, moves focus to the dialog's first focusable element (or a specified initial-focus ref, e.g. "Keep it" for Delete).
- Traps Tab/Shift+Tab within its focusable-elements list (recomputed on each render so it stays correct as content changes) and sets `inert` (or `aria-hidden="true"` with a focus guard, for environments without `inert`) on everything outside the dialog.
- Esc and clicking the close/backdrop control (where provided) close the dialog.
- On unmount: returns focus to the recorded target (or a documented fallback element id when the original target no longer exists, e.g. because the opened item was removed — Requirement 7.11).
- Honors `prefers-reduced-motion` by rendering open/close state changes with no transition classes when the media query matches (checked once via `matchMedia` and exposed as a small hook, `usePrefersReducedMotion()`, shared by every animated component).

### Sound engine and mute persistence

`lib/soundEngine.ts` wraps the Web Audio API behind four named triggers — `playOpen()`, `playReading()`, `playUploadComplete()`, `playSaveSuccess()` — each synthesizing a short tone/click with `OscillatorNode`/`GainNode` envelopes (no audio files, Open Decision 5 Option A). The module:

- Exposes `init()`, called only from the Sleeve_Screen's "Open it"/"Skip the intro" handlers (Requirement 14.1), which creates the `AudioContext` lazily (browsers require a user gesture).
- Reads the persisted mute boolean from `localStorage` (`floppygram:muted`) before anything plays, and exposes `setMuted(boolean)` which also stops any currently playing sound immediately (Requirement 14.8).
- Wraps every play call in try/catch; a failure is swallowed silently, never surfaced to the creator (Requirement 14.6).
- Is never the sole signal for an event — every call site also updates a `LiveRegion` and visible text, independent of whether sound played (Requirement 14.7).

## Data Models

No backend data model changes. The frontend introduces purely local, derived types:

```ts
// lib/diskOptions.ts — OD7 fallback mapping (no backend change)
export const CURATED_COLORS = ["tomato", "blue", "mustard", "black", "green", "kiro"] as const;
export const CURATED_LABEL_STYLES = ["plain", "handwritten", "typed", "stickers"] as const;

// Mirrors backend/src/lib/diskOptions.ts's ALLOWED_COLORS / ALLOWED_LABEL_STYLES exactly,
// duplicated here (not imported) because frontend and backend are separate deployable packages.
const COLOR_TO_BACKEND: Record<CuratedColor, BackendColor> = {
  tomato: "cherry-red", blue: "ocean-blue", mustard: "sunset-orange",
  black: "midnight-purple", green: "mint-green", kiro: "pumpkin",
};
const LABEL_STYLE_TO_BACKEND: Record<CuratedLabelStyle, BackendLabelStyle> = {
  plain: "label-maker", handwritten: "handwritten", typed: "typewriter", stickers: "neon",
};
// Kiro Edition (OD8, resolved): the kiro plastic IS the edition. Write kiro as "pumpkin"; read any colors array containing "ghost-white" (earlier Ghost disks) as kiro.
export type Edition = 'none' | 'kiro';
export const PLASTIC_HEX: Record<CuratedColor, string> = { /* ...five others from design tokens... */ kiro: "#8F46FF" };
// Derived, never stored: edition = plastic === 'kiro' ? 'kiro' : 'none'
export const editionOf = (plastic: CuratedColor): Edition => (plastic === 'kiro' ? 'kiro' : 'none');
```

```ts
// lib/uploadMachine.ts
type UploadRowState =
  | { status: "uploading"; fileName: string; fraction: number }
  | { status: "confirming"; fileName: string; attempt: number }
  | { status: "failed"; fileName: string; reason: string };

type UploadEvent =
  | { type: "progress"; fraction: number }
  | { type: "transferFailed"; reason: string }
  | { type: "transferDone" }
  | { type: "confirmRetrying"; attempt: number }
  | { type: "confirmed" }
  | { type: "confirmFailed"; reason: string };

function uploadReducer(state: UploadRowState | undefined, event: UploadEvent): UploadRowState | undefined
```

```ts
// lib/dirtyTracking.ts
type DirtyEvent = { type: "write"; diskId: string } | { type: "save"; diskId: string };
function dirtyReducer(state: Record<string, boolean>, event: DirtyEvent): Record<string, boolean>
```

```ts
// lib/deskLayout.ts, lib/accessibleNames.ts, lib/capacity.ts, lib/validation.ts
// Pure functions only — signatures given in their respective sections above.
```

All server-shaped types (`PublicDisk`, `PublicFile`, `PublicPendingUpload`, `ApiError`) are imported unchanged from `frontend/src/api/{disks,files,client}.ts`.

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system — essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

Only the pure, input-varying logic identified in the prework is covered here. UI wiring, single fixed-state screens, and the finite error-code table (Requirement 13.16) are intentionally left to example/integration tests (see Testing Strategy) because randomization over a wide input space adds no value there.

### Property 1: Desk layout is deterministic

For any list of file items (1 to 100, each with a `fileId` and a kind) and any fixed viewport column count, calling `computeDeskLayout` twice with the same input produces an identical array of positions and rotations.

**Validates: Requirements 5.4**

### Property 2: Desk layout rotation stays in bounds

For any list of file items and any fixed viewport column count, every `rotateDeg` produced by `computeDeskLayout` is between -6 and 6 inclusive.

**Validates: Requirements 5.5**

### Property 3: Visual order equals array order

For any list of file items ordered by the Open-Decision-6 rule (type, then `addedInGeneration`, then `fileId`) and passed to `computeDeskLayout`, the returned array's index order is non-decreasing in zone row then zone column — so rendering it by `.map()` with no further sort yields DOM order equal to visual (top-to-bottom, left-to-right) order.

**Validates: Requirements 5.7, 5.8**

### Property 4: Secrets never appear in logged or persisted output

For any generated string shaped like a management token, an Upload_URL, or a Preview_URL, passing it through the app's token-storage and upload/preview-URL handling code never results in that string appearing in any `console.*` call, any constructed URL path/query, or any `localStorage`/`sessionStorage` key other than the one dedicated token key.

**Validates: Requirements 2.1, 2.2, 11.4, 17.1, 17.2**

### Property 5: Upload state machine stays consistent under any valid event sequence

For any sequence of valid upload events (progress ticks, transient `CONFIRMATION_IN_PROGRESS` retries up to the bounded attempt count, success, failure, cancel) applied to `uploadReducer` starting from `undefined`, the resulting state is always one of the five defined statuses (never both "failed" and "uploading" at once), the retry/attempt counter never exceeds the documented bound, and a row removed by a cancel event never reappears from a later event in the same sequence.

**Validates: Requirements 11.6, 11.7, 11.8, 11.9, 11.12, 11.14, 11.17**

### Property 6: Dirty flag reflects write-since-save

For any sequence of `write`/`save` events applied to `dirtyReducer` per disk, the resulting flag for a given `diskId` is `true` if and only if at least one `write` event for that `diskId` occurs after the most recent `save` event for that `diskId` (or after the start, if there is no `save` event yet).

**Validates: Requirements 12.4, 12.5, 12.11**

### Property 7: Client-side validation matches the documented bounds exactly

For any candidate photo (`sizeBytes`, `mimeType`, file extension), note text, or link (url, label), the client-side validator accepts it if and only if it is within the bounds stated in Requirements 10.2, 10.4, 10.5, and 10.9 (photo: JPEG/PNG/WebP with matching extension, 1 byte to 10 MB; note: 1 to 10,000 trimmed characters; link: valid `http`/`https` url up to 2,048 characters, label 1 to 100 trimmed characters).

**Validates: Requirements 10.9, 10.10, 10.11**

### Property 8: Capacity visual state matches the documented thresholds

For any non-negative `usedMb` and positive `totalMb`, the capacity meter's color is tomato if and only if the percentage used is 90 or more, mustard if and only if it is between 70 (inclusive) and 90 (exclusive), and the default color otherwise; and the "almost full" label is present if and only if the percentage is 90 or more.

**Validates: Requirements 13.2**

### Property 9: Accessible names identify kind and content

For any photo, note, or link file item, the accessible name built by `accessibleNames.ts` always starts with a word identifying its kind ("Photo", "Letter", or "Link") and always contains the item's file name, first line of note text, or link label respectively.

**Validates: Requirements 6.1, 6.2, 6.3**

### Property 10: Only http/https links render as navigable

For any string, the Tag component's renderability check (used before rendering a real `<a href>`) returns true if and only if the string parses as a URL whose protocol is `http:` or `https:`.

**Validates: Requirements 17.4**

### Reflection on redundancy

Properties 4 and the original separate per-requirement checks for "token never logged" (Req 2.1/2.2) and "upload/preview URL never logged" (Req 17.1/17.2) were merged into one property, since both assert the identical invariant ("no secret-shaped string leaks to console/storage/URL") over the same kind of input — three secret shapes tested by one parameterized property rather than three near-duplicate ones. Properties 1-3 (desk layout determinism, rotation bounds, and order) were kept separate rather than merged, because each is falsifiable independently (a layout function could be deterministic but still violate rotation bounds, or could respect bounds but shuffle order) and merging them into one property would hide which invariant actually broke on a failing input. Capacity's color/threshold property (8) is kept distinct from the general error-message mapping (not a PBT candidate, per the prework) since it is a genuinely separate pure function over a numeric domain.

## Error Handling

- **Single mapping, Backend is authoritative.** Every `ApiError` thrown by `api/client.ts`'s `request()` carries a `code`; `lib/errorMessages.ts` is the only place that turns a `code` into creator-facing text (Requirement 13.16). Screens never construct their own wording for a Backend error.
- **Retry-After handling.** Any 409 that includes `retryAfterSeconds` (`CONFIRMATION_IN_PROGRESS`, `OPERATION_IN_PROGRESS`) is retried automatically up to a small bounded count (5, matching the dev page's existing `MAX_CONFIRM_ATTEMPTS`) using that delay, then surfaces a manual "Try again". When `retryAfterSeconds` is undefined (API Gateway's own error responses do not expose the header, per Finding 11 in requirements.md), the app falls back to a fixed 2-second wait.
- **Stale write.** A `STALE_WRITE` 409 marks that disk `stale` in `uiSlice`; every further mutating call for that disk is blocked client-side (not just visually disabled) until "Reload disk" successfully refetches both the disk and its files.
- **Network/unknown failures.** Anything that is not a recognized `ApiError` code (including a thrown `TypeError` from `fetch` on a network failure) renders the generic "Something went wrong. Try again." text and never surfaces the raw error object, stack trace, or response body (Requirement 13.14).
- **Upload-specific failures** route entirely through `uploadMachine.ts`'s reducer (Property 5) so retry/cancel/backoff logic lives in one tested place rather than being re-implemented per screen.

## Testing Strategy

**Dual approach**, per Requirement 21 and Open Decision 12 (Option A — Vitest/Testing Library/axe in jsdom, plus a manual browser pass):

- **Property tests** (Properties 1-10 above) use `fast-check` (added as a new, small dev dependency — a property-based testing library for TypeScript; USER-APPROVED, dev-only, adds no runtime weight). Each test runs a minimum of 100 iterations and is tagged with a comment referencing its design property, e.g.:

  ```ts
  // Feature: phase-4-desk-experience, Property 1: Desk layout is deterministic
  ```

  Each property is implemented as exactly one `fc.assert(fc.property(...))` test.

- **Unit/example tests** cover: every entry in the `errorMessages.ts` table (one assertion per known code, plus the unknown-code fallback — exhaustive rather than randomized, per the prework's reasoning that the domain is small and discrete); each upload-flow 409 scenario end to end with a mocked `api/files.ts`; the rename, delete-confirm, and leave-with-unsaved-changes dialogs; My Disks search/sort wired to a couple of concrete disk lists (the pure filter/sort functions themselves are covered by Property-adjacent unit tests, not full properties, since Requirements 9.3/9.4 are simple enough that a handful of examples plus the validation property's style of boundary cases is proportionate for an MVP).

- **Accessibility**: an axe check per screen (no serious/critical violations; contrast is excluded in jsdom per the existing project note and checked manually in the browser, per `docs/design/README.md`'s acceptance checklist). Keyboard-flow tests cover the eight flows named in Requirement 21.2 using `@testing-library/user-event`.

- **Reduced motion**: one shared test asserts `usePrefersReducedMotion()` suppresses every animation class across the sleeve, CRT, and modal components when the media query is mocked to `reduce`.

- **Manual checklist** (Requirement 21.5): a short written checklist for arrival, reading, opening an item, uploading, saving, and deleting, run with VoiceOver before considering the phase done, plus a manual contrast pass against the specific pairings called out in Requirement 15.2 (mustard-on-felt, dim-phosphor-on-CRT, the reduced-opacity mono labels).

- **Gate**: `npm test` and `npm run typecheck` run clean after every delivery step (Requirement 21.6).

### Delivery order (Open Decision 13)

1. Tailwind v4 + `tokens.css` (with the a11y edits above) + font `@import`; confirm fonts load; remove `react-rnd` from `package.json` (confirmed unused) as part of this step since it's a pre-existing, harmless cleanup directly touched by this phase's dependency work.
2. In-house router, token handling (`tokenSlice.ts`, `tokenStorage.ts`), Landing, My Disks list with search/sort (no rename/delete yet).
3. Disk create/edit Look step, `diskOptions.ts` mapping.
4. Core objects (`Floppy`, `Btn`, `Capacity`, `Polaroid`, `Letter`, `Tag`, `Sticky`), Sleeve_Screen, CRT reading screen, Desk with computed layout (read-only: no add/edit/remove yet).
5. Item_Modal, add/edit/remove for notes and links, `ModalShell`, `LiveRegion`.
6. Photo upload flow (`uploadMachine.ts`, `UploadRow`).
7. Save, unsaved-changes tracking and leave dialog, delete and rename dialogs on My Disks.
8. Sound engine and mute control.
9. Remaining polish. The guided tour is deferred and not part of Phase 4 (Requirement 18).

Each step ends with `npm test`, `npm run typecheck`, and an axe check for the screens it added, per Requirement 21.6.

## Requirements Traceability

| Requirement | Covered by |
|---|---|
| 1. Application shell and navigation | `router/`, every screen's `h1`/`main`/title, skip link in `DeskBar`/shared layout, focus-on-navigate in `Router.tsx` |
| 2. Management token handling | `tokenSlice.ts`, `tokenStorage.ts`, Property 4 |
| 3. Sleeve arrival screen | `screens/SleeveScreen.tsx`, ported `Sleeve.tsx`; criterion 3.10: `Sleeve` `edition` prop (lavender sleeve, stamp, no chip), `Floppy` accessible name |
| 4. CRT and floppy-drive system moments | `screens/CrtReadingScreen.tsx`, ported `Crt.tsx` |
| 5. The Desk and its objects | `screens/Desk.tsx`, `lib/deskLayout.ts`, Properties 1-3; criteria 5.14, 5.15: no chip, spare sticker or CRT edition line; edition in `Floppy` accessible name; 5.16 Desk save status after reload; Desk link back to My Disks (1.9) |
| 6. Desk objects are accessible controls | `components/{Polaroid,Letter,Tag}.tsx`, `lib/accessibleNames.ts`, Property 9 |
| 7. Opened-item modal | `components/ModalShell.tsx` |
| 8. Disk creation and customization | `screens/DiskEditor.tsx` (Look step), `lib/diskOptions.ts`; criteria 8.14 to 8.16: Kiro purple swatch turns on the Kiro treatment (no Edition control, no disabled swatches), `diskOptions.ts` `kiro` to `pumpkin` translation with `ghost-white` read as kiro and edition derived from the plastic, white/cream text on `#8F46FF` |
| 9. My Disks management | `screens/MyDisks.tsx`, `components/{RenameDialog,DeleteDialog}.tsx`; criterion 9.17: `Floppy` `edition` on shelf cards (no chip); delete dialog wording (9.8) |
| 10. Editing contents | `screens/DiskEditor.tsx` (Fill step), `screens/Desk.tsx` add/edit/remove controls, `lib/validation.ts`, Property 7 |
| 11. Photo upload flow | `lib/uploadMachine.ts`, `components/UploadRow.tsx`, Property 5 |
| 12. Explicit Save, unsaved changes | `lib/dirtyTracking.ts`, `components/LeaveDialog.tsx`, Property 6; criteria 12.15, 12.16 (clear stale live messages, one consistent editor preview save state); 8.17, 8.18 (loading preview, plastic names); 15.7 (`#a8321c` primary buttons, `.on-paper` ink focus ring) |
| 13. Capacity and error messaging | `lib/capacity.ts`, `lib/errorMessages.ts`, Property 8 |
| 14. Sound effects | `lib/soundEngine.ts`; criterion 14.3: `MuteToggle` and `DeskBar` ("Mute sounds", `aria-pressed`, visible pressed style) |
| 15. Motion, contrast and focus | `index.css` edits, `usePrefersReducedMotion()`, manual contrast pass |
| 16. Design-language conformance | Component Reuse Plan (ports preserve flat/square/no-gradient rules); criteria 16.8, 16.9: imported `kiro-ghost.svg`, `Floppy` `edition` port of `ghostArt.tsx` |
| 17. Security, privacy and logging | `tokenStorage.ts`, Property 4, Property 10 |
| 18. Optional guided tour (deferred) | Not built in Phase 4 |
| 19. Preview framing and recipient boundary | Component split: display components (`Desk`, `Crt`, `Sleeve`) accept data/handlers via props only |
| 20. Responsive layout | Assumed Open Decision 10 (A): no horizontal scroll at 320px verified by test, no dedicated mobile screens |
| 21. Testing and quality gates | Testing Strategy section above |

## Phase 5 Boundary (stated, not designed)

Sharing links, the Share dialog, the Send step, read-only recipient access, revocation, generation-filtered recipient views, and per-item "Keep this" downloads belong to Phase 5. This design's display components (`Crt`, `Sleeve`, `Desk`'s read-only object rendering) are structured to accept data and handlers via props specifically so Phase 5 can reuse them with a recipient data source, per Requirement 19.4-19.5 — no recipient behavior is implemented here.
