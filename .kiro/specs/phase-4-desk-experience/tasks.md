# Implementation Plan: Phase 4 Desk Experience

## Overview

This plan builds the creator-facing Floppygram app in `frontend/` in the delivery order from design.md (Open Decision 13). TypeScript strict, React, Zustand, Tailwind v4. No backend or `template.yaml` changes.

Rules that apply to every task:

- Every task that adds or changes a screen ends with `npm run typecheck`, `npm test`, and an axe check (no serious or critical violations) for that screen, written as a Vitest test in the same task. jsdom cannot judge color contrast, so contrast is covered separately in task 20.
- Magic Patterns is read live through the `magic-patterns` MCP, read-only (use read tools only, never `write_file`, `edit_file`, `create_os_file` or any other write tool). `docs/design/` is a snapshot. When they differ, the live project wins.
- Never log, persist outside the documented token key, or place in a URL: the Management_Token, an Upload_URL, a Preview_URL, a note's text, a link's URL or label, or file bytes.
- Only these new dependencies are allowed: `tailwindcss`, `@tailwindcss/vite` (runtime/build) and `fast-check` (dev). Any other dependency must be flagged to the user before it is added.
- Property tests exist only for Properties 1 to 10 in design.md, each as its own sub-task and its own test file.
- Sub-tasks marked `*` are optional. Task 19 (guided tour) is optional and the first thing to cut. Stretch goals (draggable desk objects, item spill, drag-to-insert, drag-to-reorder, night mode) and mobile layouts (Open Decision 10, Option A) are out of scope.

## Tasks

- [x] 1. Tailwind v4, design tokens and dependencies
  - [x] 1.1 Add dependencies and the Vite plugin
    - Add `tailwindcss` and `@tailwindcss/vite` to `frontend/package.json` dependencies and `fast-check` to devDependencies (all three user-approved). Register the `@tailwindcss/vite` plugin in `frontend/vite.config.ts`.
    - Remove the unused `react-rnd` dependency (the MVP does not use it; recorded in requirements.md Finding 12).
    - Add no other dependency. Flag anything else to the user first.
    - _Requirements: 16.4, 16.7_
  - [x] 1.2 Create `frontend/src/index.css` from the design tokens with the accessibility edits
    - Start with `@import 'tailwindcss';`, then the live Google Fonts `@import` (Fraunces, Caveat, Courier Prime, IBM Plex Mono, VT323), then the content of `docs/design/tokens.css`. Import `index.css` from `main.tsx`.
    - Two-tone focus ring: 3px mustard ring with an offset on every interactive control, and an ink-colored ring (`outline-color: var(--color-ink)`) on mustard and paper surfaces (measured mustard-on-paper is about 1.8:1). Expose it through a `data-tone="mustard"` attribute or a `.bg-mustard` rule.
    - Reduced-motion coverage: extend the `prefers-reduced-motion: reduce` block to cover `transition`, hover `translate`/`scale` utilities and the `.blink`/`.rise` animations, so hover motion is removed too, not only keyframe animations.
    - Keep the design token names (`phos`, `felt`, and the rest) unchanged.
    - _Requirements: 15.1, 15.4, 16.1, 16.2_
  - [x] 1.3 Verify the toolchain
    - Replace `App.tsx` content only as far as needed to prove Tailwind classes and the fonts apply (a temporary heading using `font-display`). Run `npm run typecheck`, `npm test` and `npm run build`.
    - _Requirements: 21.6_

- [x] 2. App shell, routing and token handling
  - [x] 2.1 Token storage and token slice
    - Create `frontend/src/lib/tokenStorage.ts`: read `#t=<token>` from the URL fragment, strip it with `history.replaceState`, persist to `sessionStorage` by default and to `localStorage` only when "remember" is set, and clear both on forget. It is the only module that touches token storage, and it never calls `console.*` or builds a URL containing the token.
    - Create `store/tokenSlice.ts` (`managementToken`, `remembered`, `setToken`, `forget`) and recompose `store/index.ts` so later slices can be added. Make the existing `api/client.ts` read the token from the store without changing `client.ts` itself where possible.
    - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.7, 2.8, 2.9, 17.1, 17.2_
  - [ ]* 2.2 Write property test for secrets handling
    - **Property 4: Secrets never appear in logged or persisted output**
    - Use `fast-check` with generated token-shaped, Upload_URL-shaped and Preview_URL-shaped strings. Spy on `console.*`, `history`, and both storages. Put it in `frontend/src/lib/tokenStorage.property.test.ts`.
    - **Validates: Requirements 2.1, 2.2, 11.4, 17.1, 17.2**
  - [x] 2.3 Single error-code-to-message map
    - Create `frontend/src/lib/errorMessages.ts` with `messageFor(code, context?)` covering every code in Requirement 13 and design.md's table, plus 401, 404, network and unknown. File names are interpolated by the app's own template. Never echo a Backend error string.
    - _Requirements: 13.5, 13.6, 13.7, 13.8, 13.11, 13.12, 13.13, 13.14, 13.16, 17.7_
  - [ ]* 2.4 Write unit tests for the error map
    - One assertion per known code (exhaustive, not randomized), the unknown-code fallback, and a check that no message contains raw status codes or response bodies.
    - _Requirements: 13.14, 13.16, 21.4_
  - [x] 2.5 Router, shell and shared primitives
    - Create `router/Router.tsx` and `router/routes.ts` (paths `/`, `/disks`, `/disks/new`, `/disks/:diskId/edit`, `/disks/:diskId`) using `popstate`, with no new dependency.
    - Add a shell: "Skip to content" link as first focusable element, one `h1` and a `main` landmark per screen, a document title per screen, focus moved to the new screen's `h1` on navigation with a polite announcement.
    - Create `components/LiveRegion.tsx` (polite and assertive variants) and `usePrefersReducedMotion()`.
    - Handle `401 UNAUTHORIZED` globally with a `role="alert"` message and a way back to Landing. Show Landing with an explanation when a screen needs a token and none exists.
    - Keep `frontend/src/dev/` reachable only under `import.meta.env.DEV` and out of every creator route.
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.7, 1.8, 2.5, 2.6, 15.1_
  - [x] 2.6 Landing screen
    - Create `screens/Landing.tsx` from the Landing frame `t39VzavepCoCYhsKos3RKQ` (read live, read-only). "Make a disk" is a real router action. Use static decorative SVG, no external image URLs, no `href="#"` placeholders. Mark decoration `aria-hidden`.
    - Add the axe test for Landing and a keyboard check that the skip link is the first tab stop.
    - _Requirements: 1.1, 1.3, 8.1, 16.3, 17.6_

- [x] 3. Checkpoint - shell milestone and commit
  - Run `npm run typecheck` and `npm test` in `frontend/`. Ensure all tests pass, ask the user if questions arise.
  - Commit: run `git status` and `git diff --staged`, stage files by name only, and check nothing sensitive is staged (no `.env*`, `env.json`, tokens, signed URLs, `node_modules`, or build output). Then commit with a message for the shell milestone.

- [x] 4. Shared primitives and My Disks list
  - [x] 4.1 Disk options translation table
    - Create `frontend/src/lib/diskOptions.ts` (user-approved, no backend change): curated colors (tomato, blue, mustard, black, green, grape) and label styles (plain, handwritten, typed, stickers) mapped to the backend's allowed words, duplicated here rather than imported. Add Ghost Edition helpers (`colors = [plasticColor, "ghost-white"]` when on, first element always the plastic color) and `truncateLabel()`.
    - _Requirements: 5.12, 8.3, 8.4, 8.10_
  - [x] 4.2 Port `Btn`, `Field`, `Floppy` and `Sticky`
    - Read `reference/hybrid.tsx` and `reference/Floppy.tsx` live via the magic-patterns MCP (read-only) and port into `frontend/src/components/`, one file each. `Floppy`: solid variant only, `aria-hidden` on decorative copies, label font from the label style, long names truncated. `Btn`: flat, square, hard offset shadow, no gradients. `Field`: labeled input, textarea and select wrapper with `aria-describedby` for errors.
    - _Requirements: 6.4, 8.13, 16.1, 16.2, 16.3_
  - [x] 4.3 Disks slice and My Disks list
    - Create `store/disksSlice.ts` and `screens/MyDisks.tsx` from the My Disks frame `bn5yPNEEqeyuB6NrjFPRxD`: `listDisks`, shelf with paper caption cards (name, `activeItemCount`, `totalWorkingSize`, "Never saved" or "Saved" with date), case-insensitive name search, sort by name and date with a visible active state, loading state in a `role="status"` region, empty shelf and "No disks match" states, the access-model line, "Forget this browser", "New disk", "Edit" (links to the disk route).
    - Do not show sharing statuses or a Share action. Display counts and sizes exactly as returned.
    - Add the axe test for My Disks.
    - _Requirements: 9.1, 9.2, 9.3, 9.4, 9.5, 9.12, 9.13, 9.14, 9.15, 9.16, 2.7_
  - [ ]* 4.4 Write unit tests for My Disks logic
    - Filter and sort functions with concrete examples, `diskOptions` mapping covers every curated value and only yields backend-allowed words, `truncateLabel`, and a keyboard flow that reaches "Edit" and activates it.
    - _Requirements: 8.4, 9.3, 9.4, 21.2_

- [x] 5. Disk Editor, Look step
  - [x] 5.1 Client-side validation module
    - Create `frontend/src/lib/validation.ts`: disk name (1 to 50 trimmed), "From" (0 to 50 trimmed), photo (JPEG/PNG/WebP by MIME type and matching extension, 1 byte to 10 MB), note (1 to 10,000 trimmed), link (valid `http`/`https`, at most 2,048 characters, label 1 to 100 trimmed). Pure functions, no I/O.
    - _Requirements: 8.2, 10.4, 10.5, 10.9, 10.10, 10.11_
  - [ ]* 5.2 Write property test for client validation
    - **Property 7: Client-side validation matches the documented bounds exactly**
    - Put it in `frontend/src/lib/validation.property.test.ts`.
    - **Validates: Requirements 10.9, 10.10, 10.11**
  - [x] 5.3 Look step screen
    - Create `screens/DiskEditor.tsx` (Look step only for now) from the Disk Editor frame `sBtAkRAJiUC7vLncS5dcQs`, with only the steps `Look` and `Fill` (the frame's Send step is Phase 5). Name and From fields, six plastic colors and four label styles as `role="radiogroup"` with arrow-key navigation, Ghost Edition toggle, live `Floppy` beside the form, targets at least 24 by 24 px.
    - Submit calls `createDisk` (new) or `updateDisk` (existing). Inline errors tied with `aria-describedby`, announced in a `role="alert"` region, input kept. Handle `VALIDATION_ERROR` and `DISK_LIMIT_REACHED` (with a link to My Disks). Show "Saved" or "Not saved yet" and say that name and look changes reach recipients only after Save. Omit the label line.
    - Add the axe test for the Look step.
    - _Requirements: 8.1, 8.2, 8.3, 8.5, 8.6, 8.7, 8.8, 8.11, 8.12, 15.5_
  - [x] 5.4 First-disk token notice
    - After the first `createDisk` without a token succeeds, keep the returned `managementToken` via `tokenSlice`, show a plain-words notice that the private link or this browser is the only way back and that anyone holding it can manage the disks, and offer the "Remember this browser" checkbox (default off, tab-only storage). Later `createDisk` calls send the existing token. On success go to the Sleeve route.
    - _Requirements: 2.3, 2.4, 8.9_
  - [ ]* 5.5 Write unit tests for the Look step
    - Radio-group arrow-key behavior, validation messages tied to fields, `DISK_LIMIT_REACHED` message, token never present in the DOM or console during the create flow.
    - _Requirements: 8.7, 8.8, 21.2, 21.4_

- [x] 6. Checkpoint - My Disks and Look step milestone, and commit
  - Run `npm run typecheck` and `npm test`. Ensure all tests pass, ask the user if questions arise.
  - Commit: run `git status` and `git diff --staged`, stage files by name only, and check nothing sensitive is staged (no `.env*`, `env.json`, tokens, signed URLs). Then commit.

- [x] 7. Checkpoint - Magic Patterns brief for the creator desk (user action)
  - Stop and ask the user to run the Magic Patterns briefs from design.md ("Magic Patterns briefs needed") BEFORE any desk work starts: (1) the creator desk with edit controls (add photo/letter/link, Capacity, Save and status, per-object Edit and Remove outside the open button; states for 0, 1, a few and 100 items, an upload row, and near-full/full capacity), and (2) the Ghost Edition treatment on the Desk, shelf and Sleeve. The third brief (mobile My Disks) is needed only if the user brings mobile layouts into scope (Open Decision 10 is assumed A, so it is not needed now).
  - Ask for the project or file link to the results. Do not invent these designs in code.

- [x] 8. Import the Magic Patterns results
  - [x] 8.1 Read the new designs, read-only
    - Using the `magic-patterns` MCP read tools only (never write tools), read the creator desk and Ghost Edition files the user created. Record their ids and the live differences from `docs/design/` in `docs/design/README.md`.
    - _Requirements: 16.7, 5.1, 5.12_
  - [x] 8.2 Update the snapshot and the reuse notes
    - Save the new reference code under `docs/design/reference/` and update `design.md`'s Component Reuse Plan rows for Desk, `Polaroid`, `Letter`, `Tag` and `Floppy` where the new designs change them. Do not change any other design content.
    - _Requirements: 16.7_

- [x] 9. Pure desk libraries and the remaining ported components
  - [x] 9.1 Pure libraries
    - Create `lib/capacity.ts` (used and total MB to percent, color state and "almost full" label, `aria-valuetext`), `lib/accessibleNames.ts` (kind plus file name, first note line up to 60 characters with "Note" fallback, link label plus host), `lib/deskLayout.ts` (`computeDeskLayout`: zone grid, jitter and rotation from a `fileId`-seeded PRNG, rotation clamped to -6..6, output already in visual order, ordering by type then `addedInGeneration` then `fileId`), and `lib/links.ts` (`isNavigableUrl`: only `http:` and `https:`, plus `hostOf`).
    - _Requirements: 5.4, 5.5, 5.7, 5.8, 6.1, 6.2, 13.1, 13.2, 17.4_
  - [ ]* 9.2 Write property test for layout determinism
    - **Property 1: Desk layout is deterministic**
    - File `frontend/src/lib/deskLayout.determinism.property.test.ts`, 1 to 100 items.
    - **Validates: Requirements 5.4**
  - [ ]* 9.3 Write property test for rotation bounds
    - **Property 2: Desk layout rotation stays in bounds**
    - File `frontend/src/lib/deskLayout.rotation.property.test.ts`.
    - **Validates: Requirements 5.5**
  - [ ]* 9.4 Write property test for visual order
    - **Property 3: Visual order equals array order**
    - File `frontend/src/lib/deskLayout.order.property.test.ts`.
    - **Validates: Requirements 5.7, 5.8**
  - [ ]* 9.5 Write property test for capacity thresholds
    - **Property 8: Capacity visual state matches the documented thresholds**
    - File `frontend/src/lib/capacity.property.test.ts`.
    - **Validates: Requirements 13.2**
  - [ ]* 9.6 Write property test for accessible names
    - **Property 9: Accessible names identify kind and content**
    - File `frontend/src/lib/accessibleNames.property.test.ts`.
    - **Validates: Requirements 6.1, 6.2, 6.3**
  - [ ]* 9.7 Write property test for navigable links
    - **Property 10: Only http/https links render as navigable**
    - File `frontend/src/lib/links.property.test.ts`.
    - **Validates: Requirements 17.4**
  - [x] 9.8 Port `Capacity`
    - Read `reference/hybrid.tsx` (and the imported creator desk) live, read-only. Port the 25-block meter with `role="progressbar"`, `aria-valuemin`, `aria-valuemax`, `aria-valuetext` from `lib/capacity.ts`. Mustard at 70%, tomato and "almost full" at 90%, never color alone.
    - _Requirements: 13.1, 13.2, 15.6_
  - [x] 9.9 Port `Polaroid`, `Letter` and `Tag` with separate controls
    - Port from the live reference, refactored so each object exposes one single "Open" control (a `button` for Polaroid and Letter, an `a` for Tag with `target="_blank"` and `rel="noopener noreferrer"`, host only, rendered only when `isNavigableUrl`), plus separate sibling Edit (notes and links only) and Remove buttons. Actions are always rendered and visible on focus and hover, never hover-only. Accessible names from `lib/accessibleNames.ts`. Decorative tape and shadows are `aria-hidden`. Photos use `object-cover` with the file name as the Caveat caption. Rotation props limited to -6..6. No `dangerouslySetInnerHTML`.
    - Display components take data and handlers by props only.
    - _Requirements: 5.2, 5.13, 6.1, 6.2, 6.3, 6.4, 6.5, 6.6, 16.1, 17.3, 17.4, 17.5, 19.5_
  - [x] 9.10 Port `Crt`
    - Port from the live reference. All decoration (scanlines, glow, drive slot, LED) `aria-hidden`. Every CRT text at least 12px and no dimmer than `ink/70` equivalent for dim phosphor text (replace the reference's `text-[10px]` and `text-[9px]`). Phosphor green and VT323 only here. Accepts only system text as children.
    - _Requirements: 4.7, 4.8, 4.9, 15.2, 16.1, 16.5_
  - [x] 9.11 Port `Sleeve`
    - Port from the live reference. Decorative disk and sleeve `aria-hidden`, rise animation guarded by reduced motion (disk already risen when set). Minimum text size 12px.
    - _Requirements: 3.5, 3.7, 15.1_
  - [x] 9.12 Port `DeskBar`
    - Port the thin cream bar with no clock. Include a "Skip to content" target, slots for Add, Save, status and a mute `button` with `aria-pressed` (state wired in task 18). Mute wording is superseded by Requirement 14.3: constant name "Mute sounds" with `aria-pressed` and a visible pressed style (updated in task 23.4).
    - _Requirements: 1.3, 14.3_

- [x] 10. Sleeve, CRT reading screen and read-only Desk
  - [x] 10.1 Files slice, UI slice and dirty tracking
    - Create `store/filesSlice.ts` (`filesByDisk`, `pendingUploadsByDisk`, `uploads`), `store/uiSlice.ts` (`openItemFileId`, `activeDialog`, `editorStep`, `dirtyByDisk`, `staleDisk`, `muted`, `playSounds`), and the pure `lib/dirtyTracking.ts` reducer (`write` and `save` events per disk).
    - _Requirements: 12.4, 12.5, 12.13_
  - [x] 10.2 Sleeve screen
    - Create `screens/SleeveScreen.tsx`: creator-appropriate headline naming the disk (not "<creator> sent you something"), "Open it" button, clicking the sleeve and Enter also open, "Play sounds" checkbox, "Skip the intro" control, one-line privacy statement, one accessible description of the disk, no innuendo wording. Store the "Play sounds" choice in the UI slice for task 18.
    - Add the axe test and a reduced-motion test.
    - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5, 3.7, 3.8, 3.9_
  - [x] 10.3 CRT reading screen
    - Create `screens/CrtReadingScreen.tsx`: fetch the disk and working files, boot-style log and progress bar, "DISK READY." with a polite "Disk ready" announcement and an "Open the disk" button. 404 shows "NO DISK FOUND" with a link to My Disks. Other failures show a retryable error and move focus to "Try again". Reduced motion shows the ready state immediately. Show only system text.
    - Add the axe test and a reduced-motion test.
    - _Requirements: 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 4.7, 13.13_
  - [x] 10.4 Desk screen (read-only)
    - Create `screens/Desk.tsx`: felt surface, `Floppy`, CRT summary (name, item count, status), `DeskBar`, `Capacity`, objects laid out by `computeDeskLayout` and rendered by mapping the result (DOM order equals visual order, no second sort). Zero-file state (dashed outline and sticky note), single-file state (centered and larger), vertical scroll, 100 items usable. Show Ghost Edition per the imported design. Preview_URL refresh on window focus and on image error (replace URLs once, memory only, placeholder with file name while loading).
    - Add the axe test and a tab-order test with 100 items.
    - _Requirements: 5.1, 5.3, 5.4, 5.6, 5.7, 5.9, 5.10, 5.11, 5.12, 6.5, 19.1, 19.2, 19.4_
  - [x] 10.5 Wire the disk flow into the router
    - Connect `/disks/:diskId` through arrival, reading and desk (internal screen state), the Look step's create success, My Disks "Edit", and direct URL entry. Back from the Desk returns without losing state.
    - _Requirements: 1.6, 1.7, 3.1, 8.9, 9.5_
  - [ ]* 10.6 Write keyboard-flow tests for the arrival flow
    - Open a disk from My Disks to the Desk by keyboard, "Skip the intro" path, and reduced-motion check that no animation class is present.
    - _Requirements: 21.2, 21.3_

- [x] 11. Checkpoint - Desk milestone and commit
  - Run `npm run typecheck` and `npm test`. Ensure all tests pass, ask the user if questions arise.
  - Commit: run `git status` and `git diff --staged`, stage files by name only, and check nothing sensitive is staged. Then commit.

- [x] 12. Item modal and notes and links (add, edit, remove)
  - [x] 12.1 Modal shell
    - Create `components/ModalShell.tsx`: `role="dialog"` or `alertdialog`, `aria-modal`, required accessible name, focus to the first control or a given initial ref, Tab trap, background `inert`, Esc closes, focus returns to the opener (or a fallback id), no transitions under reduced motion.
    - _Requirements: 7.2, 7.3, 7.4, 7.5, 7.10_
  - [ ]* 12.2 Write unit tests for the modal shell
    - Focus trap both directions, Esc, focus return, fallback focus target, axe check.
    - _Requirements: 7.3, 7.4, 21.1_
  - [x] 12.3 Item modal
    - Open from the single Open control. Photo with caption, file name and size. Letter in full in Courier Prime as plain text, rotation at most 1 degree. "Edit" for notes and links and "Remove" for all types. Wire openers on the Desk.
    - _Requirements: 7.1, 7.6, 7.7, 7.8, 7.9_
  - [x] 12.4 Add letter and add link
    - Forms in `ModalShell` using `Field` and `lib/validation.ts`; call `addNote` and `addLink`, refetch files, mark dirty. Add controls on the `DeskBar` with the limits text (50 MB, 10 MB, 100 items, JPEG/PNG/WebP). Inline errors with `role="alert"`.
    - _Requirements: 10.1, 10.4, 10.5, 10.12, 12.4_
  - [x] 12.5 Edit and remove
    - Edit calls `editFile` and replaces the old object with the returned file (new `fileId`). Remove calls `removeFile`, removes the object, announces it, and moves focus to the next object or the add controls. Say that the earlier saved version stays visible to recipients until Save. If the opened item is removed or replaced, close the modal and move focus the same way.
    - _Requirements: 7.11, 10.6, 10.7, 10.8_
  - [x] 12.6 Stale-write guard
    - On `STALE_WRITE` mark the disk stale, block every further write for it in code (not only disabled buttons), show the `role="alert"` message and "Reload disk", which refetches the disk and files and clears the flag. Use for add, edit and remove now and for Save in task 15.
    - _Requirements: 12.9, 13.10_
  - [ ]* 12.7 Write keyboard-flow tests for items
    - Open and close the modal with focus return, add a letter by keyboard, remove with focus moving to the next object, plain-text rendering of `<script>`-like note text.
    - _Requirements: 7.4, 7.7, 21.2_

- [x] 13. Photo upload flow
  - [x] 13.1 Upload state machine
    - Create `lib/uploadMachine.ts`, the pure reducer from design.md (statuses uploading, confirming, failed; bounded confirm attempts of 5; cancel removes the row for good).
    - _Requirements: 11.6, 11.7, 11.8, 11.9, 11.12, 11.14, 11.17_
  - [ ]* 13.2 Write property test for the upload state machine
    - **Property 5: Upload state machine stays consistent under any valid event sequence**
    - File `frontend/src/lib/uploadMachine.property.test.ts`.
    - **Validates: Requirements 11.6, 11.7, 11.8, 11.9, 11.12, 11.14, 11.17**
  - [x] 13.3 Upload controller and `UploadRow`
    - Create a controller that runs at most 2 uploads at a time through `requestUpload`, `uploadToUrl`, `confirmUpload`. Reuse the pattern (not the markup) of `frontend/src/dev/FilesDevSection.tsx`. `CONFIRMATION_IN_PROGRESS` waits `retryAfterSeconds` (2-second fallback when undefined). Handle `UPLOAD_NOT_FOUND` (offer retry), `UPLOAD_INVALID` (remove row, no same-file retry), `cancelUpload` conflicts (`ALREADY_COMMITTED` refreshes, `CONFIRMATION_IN_PROGRESS` retries cancel, bounded), `retryUpload` for a new URL. Upload_URLs live in memory only and are never logged.
    - Create `components/UploadRow.tsx`: file name, percent, `role="progressbar"` named with the file name, "Try again" and "Remove", failures in `role="alert"`.
    - _Requirements: 11.1, 11.2, 11.3, 11.4, 11.5, 11.7, 11.8, 11.9, 11.10, 11.11, 11.12, 11.14, 11.17, 11.18_
  - [x] 13.4 Add photos on the Desk
    - File picker with a visible label (JPEG, PNG, WebP, multiple). Validate with `lib/validation.ts` before `requestUpload` and name the file and limit in a `role="alert"` message. Optional drag-and-drop onto the Desk only as an addition. Show `pendingUploads` from a reload as rows with "Try again" and "Remove". Show "N photos still uploading. Save is paused until they finish." and expose the pending count for task 15. After commit, refetch files to get the Preview_URL and move focus to the new Polaroid only if focus has not moved. Mark dirty on commit.
    - _Requirements: 10.2, 10.3, 10.9, 10.10, 10.11, 11.6, 11.13, 11.15, 11.16_
  - [ ]* 13.5 Write tests for the upload flows
    - Retry, cancel and remove by keyboard, every confirm and cancel 409 path with a mocked `api/files.ts`, a console spy that fails if an Upload_URL or Preview_URL is ever logged, and an axe check with rows visible.
    - _Requirements: 21.2, 21.4_

- [x] 14. Checkpoint - content editing milestone
  - Run `npm run typecheck` and `npm test`. Ensure all tests pass, ask the user if questions arise.

- [x] 15. Save, unsaved changes, destructive prompts and the Fill step
  - [x] 15.1 Save button and status
    - "Save disk" calls `saveDisk` with the last-seen generation, shows "Saving" and disables itself, stores the returned disk, clears dirty, announces "Saved". Disabled while pending uploads exist. Show a text "Unsaved changes" indicator (and "May have unsaved changes" after a reload when `savedAt` is absent). Handle `STALE_WRITE` (task 12.6) and `UPLOADS_IN_FLIGHT` (show the uploading message and refetch). Save is allowed with no changes.
    - _Requirements: 12.1, 12.2, 12.3, 12.4, 12.5, 12.9, 12.10, 12.11, 12.14_
  - [x] 15.2 Leave guard
    - Create `components/LeaveDialog.tsx` ("Keep editing" default focus, "Save and leave", "Leave without saving"), a `beforeunload` handler while dirty, and a router guard covering in-app navigation and the Back button. Pending uploads are listed and "Save and leave" is disabled while they exist.
    - _Requirements: 1.6, 12.6, 12.7, 12.8, 12.12_
  - [x] 15.3 Rename and delete on My Disks
    - `RenameDialog` (1 to 50 characters, `updateDisk` with the other three fields unchanged, announce that the new name reaches recipients after Save). `DeleteDialog` as `role="alertdialog"` naming the disk, "Keep it" default focus, "Delete forever". Handle `OPERATION_IN_PROGRESS` with "Still deleting" and bounded retries by `retryAfterSeconds`, then a manual "Try again". Treat a 404 after starting as deleted. Announce the result and move focus to the next card or "New disk".
    - _Requirements: 9.6, 9.7, 9.8, 9.9, 9.10, 9.11, 12.12_
  - [x] 15.4 Fill step in the Disk Editor
    - Add the Fill step to `DiskEditor.tsx`: live file list (scrollable, not clipped), the same add controls, limits text and upload rows as the Desk, no reorder buttons (Open Decision 6, Option A).
    - _Requirements: 10.1, 10.12, 10.13_
  - [ ]* 15.5 Write property test for dirty tracking
    - **Property 6: Dirty flag reflects write-since-save**
    - File `frontend/src/lib/dirtyTracking.property.test.ts`.
    - **Validates: Requirements 12.4, 12.5, 12.11**
  - [ ]* 15.6 Write keyboard-flow tests for save and destructive actions
    - Save with live announcement, leave dialog (all three choices and focus), delete with confirmation and focus after removal, rename, axe checks for each dialog.
    - _Requirements: 21.1, 21.2_

- [x] 16. Capacity and error messaging
  - [x] 16.1 Capacity announcements and disabled adds
    - Announce "only about N MB left" through a `role="status"` region when under about 10% remains, "the disk is full" and disable "Add photos" when full, announce the item limit and disable all add controls at 100 items.
    - _Requirements: 13.1, 13.2, 13.3, 13.4_
  - [x] 16.2 Error notices beside controls
    - Create a shared notice component that shows messages from `errorMessages.ts` beside the control or file they concern, announced once in a live region, kept until dismissed or the situation changes, focus moved only when the action cannot continue. Cover `DISK_FULL` (file name and room left), `ITEM_LIMIT_REACHED`, `FILE_TOO_LARGE`, `UNSUPPORTED_FILE_TYPE`, in-progress codes as polite status, 404 for a disk (return to My Disks) or a file (refresh list), and the generic retryable message for network and 500 errors.
    - _Requirements: 13.5, 13.6, 13.7, 13.8, 13.11, 13.13, 13.14, 13.15_
  - [ ]* 16.3 Write tests for error and capacity behavior
    - An add that returns `DISK_FULL` keeps the rest of the Desk usable, 100-item state disables adds, generic errors show no status codes or response bodies.
    - _Requirements: 13.3, 13.4, 13.5, 13.14, 21.4_

- [x] 17. Checkpoint - editing, saving and messaging milestone, and commit
  - Run `npm run typecheck` and `npm test`. Ensure all tests pass, ask the user if questions arise.
  - Commit: run `git status` and `git diff --staged`, stage files by name only, and check nothing sensitive is staged. Then commit.

- [x] 18. Sound effects
  - [x] 18.1 Sound engine
    - Create `lib/soundEngine.ts`: Web Audio synthesis (no files, no dependency) with four triggers (open, reading, upload complete, save success), lazy `AudioContext` created only by `init()`, mute preference read from `localStorage` (`floppygram:muted`, a boolean) before anything plays, `setMuted` stopping sounds at once, and every play wrapped so failures are silent.
    - _Requirements: 14.1, 14.4, 14.5, 14.6, 14.8_
  - [x] 18.2 Wire sound and the mute control
    - Call `init()` only from "Open it" and "Skip the intro", staying muted when "Play sounds" is cleared. Wire the `DeskBar` mute `button` (constant name "Mute sounds" with `aria-pressed`, per Requirement 14.3; the earlier "name states the current state" wording is superseded, see task 23.4) and a mute control on the Sleeve screen. Trigger the four sounds at their moments, each with a visible and live-region signal that does not depend on sound.
    - _Requirements: 3.6, 14.1, 14.2, 14.3, 14.7_
  - [ ]* 18.3 Write tests for the sound engine
    - No `AudioContext` before the gesture, muted when the checkbox is cleared, mute persists and applies immediately, a failing audio call produces no error UI.
    - _Requirements: 14.1, 14.2, 14.4, 14.6, 14.8_

- [ ] 19. Guided tour (DEFERRED to a later phase by user decision; OPTIONAL, not built in Phase 4, see Requirement 18)
  - [ ]* 19.1 Build the guided tour (DEFERRED)
    - Create `screens/GuidedTour.tsx` from the Guided Tour frame `wX8xFHXZ12gubaxcbYnfKU`, read-only. "Guided tour" control on the Desk, one item at a time, Previous and Next (disabled at the ends), "N of M" counter, Left and Right arrows with a correctly-dependent effect, Esc or "Back to the desk", polite announcement per item, same item order as the Desk, no animation under reduced motion. Include an axe test.
    - _Requirements: 18.1, 18.2, 18.3, 18.4, 18.5_
  - [ ]* 19.2 Write keyboard tests for the tour (DEFERRED)
    - Arrow keys, Esc, focus on open and close, disabled ends.
    - _Requirements: 18.2, 21.2_

- [x] 20. Accessibility and quality polish
  - [x] 20.1 Reduced-motion sweep
    - Add one shared test that mocks `prefers-reduced-motion: reduce` and asserts no animation or transition class is applied on the Sleeve, CRT, Desk objects, modals and upload rows. Fix any gaps found, including hover transforms.
    - _Requirements: 15.1, 21.3_
  - [x] 20.2 Focus, order and single-control sweep
    - Verify and fix: every interactive control shows the two-tone focus ring, each Desk object has exactly one Open control, Edit and Remove are separate, DOM order equals visual order for 0, 1, a few and 100 items, and no state is conveyed by color alone.
    - _Requirements: 6.5, 5.7, 15.4, 15.6_
  - [x] 20.3 Contrast check as a unit test
    - Add a small pure contrast-ratio test over the exact pairings in Requirement 15.2 using values from `index.css`: `ink/60`, `ink/70`, `paper/80` labels on felt, walnut and slate, mustard text on felt, dim phosphor text on the CRT, and the mustard focus ring against paper. Adjust any failing pairing in `index.css`.
    - _Requirements: 15.2, 15.3_
  - [x] 20.4 Manual checklists
    - Write `docs/a11y-manual-checklist.md` with two parts. (1) Browser pass, since jsdom axe disables color-contrast: run axe or DevTools contrast on Landing, My Disks, Look step, Sleeve, CRT, Desk and each dialog in a real browser, plus focus visibility on every surface, 320 px width with no horizontal scroll, and 200% text zoom. (2) Screen-reader checklist (VoiceOver) for arrival, reading, opening an item, uploading, saving and deleting.
    - _Requirements: 15.2, 20.3, 20.4, 21.5_
  - [ ]* 20.5 Write a cross-flow secrets test
    - Run the create, upload, save and delete flows with a spy on `console.*` and on `fetch` origins. Fail if the token, an Upload_URL, a Preview_URL, note text or a link URL or label appears in console output or in a URL, or if any origin other than the configured API, the upload and preview hosts and the font host is called.
    - _Requirements: 17.1, 17.2, 17.6, 21.4_

- [x] 21. Documentation
  - [x] 21.1 README update
    - In `README.md`, under "How we used Kiro" then "Specs", add a Phase 4 bullet after the Phase 3 bullet: link `.kiro/specs/phase-4-desk-experience/`, state it used the requirements-first workflow, that the requirements left fourteen open decisions for the developer, that Magic Patterns (read live via MCP) was the visual source, and that the developer approved `fast-check` and the frontend translation table for colors. Add a short note that item order has no reordering (Open Decision 6, Option A).
    - _Requirements: 5.8, 10.13_
  - [x] 21.2 Build journal
    - Add a Phase 4 entry to `docs/build-journal.md`: the contrast and focus-ring adjustments from 1.2 and 20.3, decisions taken, and known limits (no unsaved-change detection after reload, preview URL expiry handling, `Retry-After` fallback).
    - _Requirements: 15.3_

- [x] 22. Final checkpoint - full verification and commit
  - Run `npm run typecheck`, `npm test` and `npm run build` in `frontend/`. Confirm no backend or `template.yaml` file changed (`git status`). Ask the user to run `docs/a11y-manual-checklist.md` in a browser (contrast, 320 px, VoiceOver) and report results. Ensure all tests pass, ask the user if questions arise.
  - Commit: run `git status` and `git diff --staged`, stage files by name only, and check nothing sensitive is staged (no `.env*`, `env.json`, tokens, signed URLs). Then commit.

- [x] 23. Follow-up: Kiro Edition and mute control
  - [x] 23.1 Port Kiro Edition artwork and replace Ghost wording
    - Copy `docs/design/assets/kiro-ghost.svg` into `frontend/src/assets/` and import it from there (do not copy path data). Port `EDITIONS`, `StickerArt`, `EditionChip` and `SPARKLE` from `docs/design/reference/ghostArt.tsx`. Add the `edition` prop to `Floppy` and to `Sleeve` (lavender printed sleeve with stamp).
    - Update `frontend/src/lib/diskOptions.ts`: choosing Kiro writes `colors = ["ghost-white"]`, and any `colors` array containing `ghost-white` (including disks made as Ghost Edition) reads as Kiro. Remove Ghost wording, helpers and props from app code and tests.
    - Text on Kiro purple is white or cream, never ink.
    - Finish with `npm run typecheck`, `npm test` and an axe check on any screen touched.
    - _Requirements: 8.15, 16.3, 16.8, 16.9, 5.15_
  - [x] 23.2 Look step Edition radio group (superseded by 24.2: the Edition radio group is removed)
    - Replace the Ghost checkbox in `DiskEditor.tsx` with a `role="radiogroup"` Edition group (Standard, Kiro Edition) with arrow-key navigation. While Kiro is selected, disable the plastic swatches, show the live `Floppy` in Kiro purple with sticker, sparkles and "KIRO EDITION" label line, and explain in plain words that the edition sets the color.
    - Update the Look step tests and axe check. Finish with `npm run typecheck` and `npm test`.
    - _Requirements: 8.2, 8.14, 8.16_
  - [x] 23.3 Edition chip and treatment on Sleeve, Desk and My Disks
    - Sleeve screen: lavender printed sleeve, stamp and `EditionChip`, with the edition name in the screen's accessible description. Desk: `EditionChip` under the "From <creator>" line, and optional fixed "KIRO EDITION" phrase on the CRT. My Disks cards: ghost sticker and `EditionChip`. Include the edition name in the Disk's accessible name wherever it is not `aria-hidden`.
    - Add tests for the accessible names and an axe check on each of the three screens. Finish with `npm run typecheck` and `npm test`.
    - _Requirements: 3.10, 5.12, 5.14, 5.15, 9.17_
  - [x] 23.4 Mute control wording and pressed state
    - In `DeskBar` and `MuteToggle` use the constant accessible name "Mute sounds" with `aria-pressed` reflecting the muted state, plus a visible pressed style that does not rely on color alone. Update the existing tests that assert a changing name, and keep the sound-engine behavior unchanged.
    - Finish with `npm run typecheck`, `npm test` and an axe check on the Sleeve and Desk.
    - _Requirements: 14.3_
  - [x] 23.5 Browser smoke check with chrome-devtools MCP
    - Start the local stack per `README.md` (DynamoDB Local, MinIO, SAM Local, Vite). The developer starts long-running processes; do not run watchers in the foreground. Using the `chrome-devtools` MCP, check: create a disk, the first-disk notice, sleeve, reading and desk, add a letter, add a link, upload a photo, Save, rename and delete, mute, Kiro Edition (Look step, Sleeve, Desk, My Disks), reduced motion (emulated), and a 320 px viewport with no horizontal scroll.
    - Record in `docs/build-journal.md` what was verified and what was not (for example screen-reader use and real contrast measurements), and any defects found. Do not paste tokens or signed URLs into the record.
    - _Requirements: 15.1, 20.4, 21.5, 3.10, 5.14, 9.17, 14.3_
  - [x] 23.6 Checkpoint - typecheck, tests, build, journal and commit
    - Run `npm run typecheck`, `npm test` and `npm run build` in `frontend/`. Ensure all tests pass, ask the user if questions arise. Add a short build-journal note for this follow-up.
    - Commit: run `git status` and `git diff --staged`, stage files by name only, and check nothing sensitive is staged (no `.env*`, `env.json`, tokens, signed URLs, `node_modules`, or build output). Confirm `backend/` and `template.yaml` are unchanged. Then commit.

- [x] 24. Follow-up: Kiro purple is the Kiro Edition
  - [x] 24.1 Kiro plastic in diskOptions
    - In `frontend/src/lib/diskOptions.ts`, replace `grape` with `kiro` in `CURATED_COLORS` (Kiro purple `#8F46FF`), map `kiro` to the backend word `pumpkin`, and read any stored `colors` array containing `ghost-white` as `kiro` (backward compatibility). Derive the edition from the plastic (`plastic === 'kiro'`); remove the `buildColors` edition parameter or make it derived. No backend change.
    - Update the `diskOptions` tests: kiro round trip through `pumpkin`, `ghost-white` reads as kiro, no stored edition.
    - Finish with `npm run typecheck` and `npm test`.
    - _Requirements: 8.4, 8.15, 5.12_
  - [x] 24.2 Look step without an Edition radio group
    - In `DiskEditor.tsx`, remove the Edition radio group and the disabled-swatch behavior. Show six swatches, with the kiro swatch named "Kiro purple". Choosing it turns on the Kiro treatment (ghost sticker, sparkles, "KIRO EDITION" label line) on the live `Floppy`. Keep `RadioGroup` disabled support only if another caller still uses it.
    - Update the Look step tests and axe check. Finish with `npm run typecheck` and `npm test`.
    - _Requirements: 8.2, 8.14, 8.16_
  - [x] 24.3 Derive the edition at every call site
    - In `Floppy`, `Sleeve`, `Desk`, `MyDisks`, `SleeveScreen` and `CrtReadingScreen`, derive the edition from the plastic instead of a stored or passed-in edition. Describe the plastic as "Kiro purple" in accessible names, and include "Kiro Edition" wherever the disk is not `aria-hidden`.
    - Update the tests for accessible names, and the contrast pairings (white or cream text on `#8F46FF`). Finish with `npm run typecheck` and `npm test`.
    - _Requirements: 3.10, 5.12, 5.14, 5.15, 9.17, 8.16_
  - [x] 24.4 Checkpoint - typecheck, tests and build
    - Run `npm run typecheck`, `npm test` and `npm run build` in `frontend/`. Ensure all tests pass, ask the user if questions arise.

- [ ] 25. Follow-up: dialog designs, browser-check fixes and a quieter Kiro Edition
  - [x] 25.1 Port the Rename dialog and Private link notice
    - Port from frames `fANcbUPe6YcGLD3frhG51o` and `uzN5hc4P7oBABa4gD5tzSv` and `docs/design/reference/dialogs.tsx`. Use a `DialogBtn` or `Btn` variant with `#a8321c` and white text for primary buttons on paper, and add `.on-paper :focus-visible { outline-color: #2b2118 }` to `index.css`, wrapping the dialog panels in `.on-paper`. Keep existing behaviour and tests.
    - Finish with `npm run typecheck` and `npm test`.
    - _Requirements: 9.6, 2.1, 15.7_
  - [x] 25.2 Quieter Kiro Edition
    - Remove the edition chip (Sleeve screen, Desk, My Disks), the spare sticker beside the Desk disk and the "KIRO EDITION" line on the CRT. Keep the ghost sticker, sparkles and label line on the disk and the lavender printed sleeve, and keep "Kiro Edition" in the disk's accessible name. Update tests.
    - _Requirements: 3.10, 5.14, 5.15, 9.17_
  - [x] 25.3 Desk and editor status fixes
    - Add a link back to My Disks on the Desk (with the leave guard). Clear stale live messages on the next action or Save. Show "Saved <date>" (or "Never saved") on a reloaded Desk. Make the editor preview show one save state consistent with "Unsaved changes", and a loading state instead of "NOT SAVED YET" with an empty name while an existing disk loads.
    - _Requirements: 1.9, 5.16, 8.17, 12.15, 12.16_
  - [x] 25.4 Copy fixes
    - Use swatch names in accessible text for plastics (for example "Tomato plastic", not "red plastic"). Reword the delete dialog to "Everything on it is deleted for good" so it reads correctly for 0, 1 or many items. Update tests.
    - _Requirements: 8.18, 9.8_
  - [x] 25.5 Contrast for primary buttons on paper and tomato surfaces
    - Make primary-button text on paper and tomato surfaces meet AA everywhere, using `#a8321c` with white text. Update `lib/contrast.test.ts` with the pairings.
    - _Requirements: 15.2, 15.7_
  - [x] 25.6 Browser re-check of the changed spots
    - Use the chrome-devtools MCP to re-check the Desk back link, save status after Save and reload, the editor preview, the Sleeve copy, the delete dialog, and the Rename dialog and Private link notice focus rings. Record results in the build journal.
    - _Requirements: 1.9, 5.16, 8.17, 8.18, 9.8, 12.15, 12.16, 15.7_
  - [-] 25.7 Checkpoint - typecheck, tests, build, journal and commit
    - Run `npm run typecheck`, `npm test` and `npm run build` in `frontend/`, update `docs/build-journal.md`, and commit staging files by name, including the user's `docs/design` edits and `docs/design/reference/dialogs.tsx`. Ensure all tests pass, ask the user if questions arise.

## Notes

- Tasks marked with `*` are optional and can be skipped for a faster MVP. Task 19 (guided tour) is deferred to a later phase and is not built in Phase 4.
- Task 23 is a follow-up that replaces Ghost Edition with Kiro Edition and aligns the mute control with Requirement 14.3.
- Task 24 simplifies Kiro Edition: the Kiro purple plastic is the edition, with no separate Edition choice. It supersedes the Edition radio group in task 23.2.
- Task 7 is a user action: the creator desk and Ghost Edition designs are made in Magic Patterns before any desk code is written.
- Each property test covers one design property and lives in its own file. There are no property tests beyond Properties 1 to 10.
- Axe checks run in jsdom, which cannot judge color contrast. Contrast is covered by the unit test in 20.3 and the browser pass in 20.4.
- Nothing in this plan changes `backend/` or `template.yaml`.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1"] },
    { "id": 1, "tasks": ["1.2"] },
    { "id": 2, "tasks": ["1.3"] },
    { "id": 3, "tasks": ["2.1", "2.3"] },
    { "id": 4, "tasks": ["2.2", "2.4", "2.5"] },
    { "id": 5, "tasks": ["2.6"] },
    { "id": 6, "tasks": ["3"] },
    { "id": 7, "tasks": ["4.1", "5.1"] },
    { "id": 8, "tasks": ["4.2", "5.2"] },
    { "id": 9, "tasks": ["4.3"] },
    { "id": 10, "tasks": ["4.4", "5.3"] },
    { "id": 11, "tasks": ["5.4"] },
    { "id": 12, "tasks": ["5.5"] },
    { "id": 13, "tasks": ["6"] },
    { "id": 14, "tasks": ["7"] },
    { "id": 15, "tasks": ["8.1"] },
    { "id": 16, "tasks": ["8.2"] },
    { "id": 17, "tasks": ["9.1"] },
    { "id": 18, "tasks": ["9.2", "9.3", "9.4", "9.5", "9.6", "9.7", "9.8", "9.9", "9.10", "9.11", "9.12"] },
    { "id": 19, "tasks": ["10.1"] },
    { "id": 20, "tasks": ["10.2", "10.3"] },
    { "id": 21, "tasks": ["10.4"] },
    { "id": 22, "tasks": ["10.5"] },
    { "id": 23, "tasks": ["10.6"] },
    { "id": 24, "tasks": ["11"] },
    { "id": 25, "tasks": ["12.1"] },
    { "id": 26, "tasks": ["12.2", "12.3"] },
    { "id": 27, "tasks": ["12.4"] },
    { "id": 28, "tasks": ["12.5"] },
    { "id": 29, "tasks": ["12.6"] },
    { "id": 30, "tasks": ["12.7", "13.1"] },
    { "id": 31, "tasks": ["13.2", "13.3"] },
    { "id": 32, "tasks": ["13.4"] },
    { "id": 33, "tasks": ["13.5"] },
    { "id": 34, "tasks": ["14"] },
    { "id": 35, "tasks": ["15.1"] },
    { "id": 36, "tasks": ["15.2", "15.3", "15.5"] },
    { "id": 37, "tasks": ["15.4"] },
    { "id": 38, "tasks": ["15.6"] },
    { "id": 39, "tasks": ["16.1"] },
    { "id": 40, "tasks": ["16.2"] },
    { "id": 41, "tasks": ["16.3"] },
    { "id": 42, "tasks": ["17"] },
    { "id": 43, "tasks": ["18.1"] },
    { "id": 44, "tasks": ["18.2"] },
    { "id": 45, "tasks": ["18.3", "19.1"] },
    { "id": 46, "tasks": ["19.2"] },
    { "id": 47, "tasks": ["20.1", "20.3"] },
    { "id": 48, "tasks": ["20.2", "20.4"] },
    { "id": 49, "tasks": ["20.5"] },
    { "id": 50, "tasks": ["21.1", "21.2"] },
    { "id": 51, "tasks": ["22"] },
    { "id": 52, "tasks": ["23.1"] },
    { "id": 53, "tasks": ["23.2", "23.4"] },
    { "id": 54, "tasks": ["23.3"] },
    { "id": 55, "tasks": ["23.5"] },
    { "id": 56, "tasks": ["23.6"] },
    { "id": 57, "tasks": ["24.1"] },
    { "id": 58, "tasks": ["24.2", "24.3"] },
    { "id": 59, "tasks": ["24.4"] },
    { "id": 60, "tasks": ["25.1", "25.2"] },
    { "id": 61, "tasks": ["25.3", "25.4"] },
    { "id": 62, "tasks": ["25.5"] },
    { "id": 63, "tasks": ["25.6"] },
    { "id": 64, "tasks": ["25.7"] }
  ]
}
```
