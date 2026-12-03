# Phase 6 smoke results

Checks are recorded honestly as pass, fail or not run. Nothing here is claimed as verified until its check has actually passed. No tokens, share links, signed URLs or note text are recorded.

## 3.3 Contrast pass in a real browser (local stack)

Run against the local stack (DynamoDB Local :8000, MinIO :9000/9001, SAM Local :3000, Vite :5173, all already running and reused) with the chrome-devtools MCP, in an isolated browser context, desktop viewport. Test disks were created through the app UI and deleted afterwards. One disk had one 1x1 PNG, one dummy letter and one link; the second was a never-saved Kiro purple disk.

Method:
1. axe-core 4.14.1 `color-contrast` run on every surface. axe cannot judge text over gradients or textures, so those nodes come back as "incomplete" (reason `bgGradient`, `bgOverlap`, `pseudoContent`, `nonBmp`). A pass from axe alone is therefore not enough on felt.
2. A second check run in the page for every visible text element: computed text color (including element opacity such as `text-paper/80`) composited over the real backdrop found with `elementsFromPoint`. Over a textured surface it also measures the worst-case pixel: the base color with the texture's lightest and darkest overlay from `index.css` (felt: +6% white, -8% black; walnut: +4% white, -10% black; slate: +5% white). Thresholds: 4.5:1 normal text, 3:1 large text (24 px, or 18.66 px bold). Elements at opacity 0 (hover-revealed Edit and Remove, blinking cursor in its off phase) and disabled controls (exempt under WCAG 1.4.3) are not counted as failures.
3. The helper scripts were temporary and have been removed from the repository.

### Failures (not fixed here; task 3.6 does that)

| # | Surface | Element | Colors | Ratio | Need | Notes |
|---|---------|---------|--------|-------|------|-------|
| F1 | Sleeve (creator sleeve, creator preview sleeve, recipient sleeve) | "Handle with care · 3½"" line on the kraft sleeve, `p.font-mono.text-xs.uppercase.tracking-[0.25em].text-ink/70` (`Sleeve.tsx` line 57, edition "none") | text `#5f503b` (ink at 70%) on `#d9bf8c` | 4.36 (axe), 4.37 (own check) | 4.5 | 12 px text. Flat color, so the number is exact. Seen on all three sleeve screens. Kiro purple disk's sleeve (lavender, `text-ink/80`) passed. |
| F2 | Felt (sleeve, CRT reading screen, My Disks) | Small mono labels at `text-paper/80`: "Your disk" and "A private delivery" (`tracking-[0.3em]`, sleeve screens); "Nothing is installed, and nothing is saved to your computer ..." (`mt-4 font-mono text-xs`, under the CRT in reading and DISK READY states); "This browser keeps the private edit link ..." and the "Forget this browser" button (My Disks, with disks and with an empty shelf) | text `#d2d0bf` on `#416155` at the lightest texture pixel (felt base `#35574a` plus the 6% white dot) | 4.41 at the lightest pixel; 5.07 on the plain felt base | 4.5 | 12 px text. Fails only where the text sits on a lightest dot. Recorded as a fail because the checklist asks for the lightest and darkest spots. axe marks these nodes incomplete (`bgGradient`), so axe alone does not catch it. The Desk screens did not contain this pairing. |

### Passes

| Surface | State | axe violations | Own check (lowest ratio) | Result |
|---|---|---|---|---|
| Share dialog | link off (saved disk) | 0 | 5.71 (on state); off state: only the disabled "Copy link" is below 4.5 (2.77, `#d4998e` on `#a8321c`, 50% opacity, exempt as a disabled control) | Pass |
| Share dialog | link on | 0 | 5.71 | Pass |
| Share dialog | link off again after on (Make a new link visible) | 0 | disabled "Copy link" 2.77 exempt, rest pass | Pass |
| Share dialog | never saved | 0 | "Copy link" and "Turn link on" are disabled (2.77, exempt); rest pass | Pass |
| Share dialog | Make a new link confirmation (alertdialog) | 0 | 6.69 | Pass |
| Share dialog | after a page reload with sharing on | 0 | 5.71 | Pass |
| Unsaved-changes dialog, Rename dialog, Delete dialog (My Disks and Desk) | open | 0 | 13.44 (unsaved), Rename and Delete no failures | Pass |
| Add letter dialog, Add link dialog (creator Desk) | open | 0 | no failures | Pass |
| CRT | reading ("one moment, reading it...") | 0 (10 incomplete) | phosphor list lines 15.16, amber DISK READY text 10.82; failing only the F2 hint line. The "Open the disk" button is disabled during reading (3.03, exempt) | Pass except F2 |
| CRT | DISK READY | 0 | same as above; F2 hint line only | Pass except F2 |
| CRT | phosphor-dim progress bar border (UI part) | not measured in the page | computed from tokens: `#3d9a5c` on `#07120b` = 5.43 (need 3) | Pass |
| Desk (creator) | empty, then with a Polaroid, a letter and a tag | 0 | lowest 4.62, no failures; hover-only Edit and Remove buttons measured after focusing each (no failures) | Pass |
| Desk (recipient) | with photo, letter, link tag, Eject, Mute | 0 | lowest 4.62, no failures | Pass |
| Item dialog | photo, letter (recipient), "Put it back" and "Keep this" buttons | 0 | 5.45 | Pass |
| Item dialog | letter, photo (creator desk) | 0 | 5.45 | Pass |
| "Copy link" on the link tag | after click, "Link copied" announced | 0 | no failures | Pass |
| Preview banner | creator preview, desk | 0 | lowest 4.62, no failures | Pass |
| Never-saved preview | "Nothing to preview yet" | 0 | lowest 5.84 | Pass |
| Link unavailable | missing link ("We can't find that disk.") | 0 | 5.11 | Pass |
| Link unavailable | sharing off ("This disk was taken back.") | 0 | 5.11 | Pass |
| Link unavailable | disk deleted (shows the same "We can't find that disk." screen as missing) | 0 | 5.11 | Pass |
| Look step (creator flow), including the Kiro purple plastic selected | form | 0 | lowest 3.28 is a large-text element, no failures | Pass |
| First-disk notice dialog | open | 0 | no failures | Pass |
| Kiro purple disk, sleeve (lavender sleeve) | open | 0 | the label `text-ink/80` passed; only F2 | Pass except F2 |
| My Disks with disks, empty shelf | open | 0 | only F2 | Pass except F2 |
| Opacity composite check | `text-ink/70`, `text-paper/80`, `text-paper/90` labels on felt, sleeve, paper | see F1, F2 | the only pairings found below 4.5 are F1 and F2 | See F1, F2 |

### Walnut and slate

The app never applies `desk-walnut` or `desk-slate` to any screen (`index.css` defines them; every screen uses `desk-felt`), so no real screen on those surfaces exists. As a stand-in, the root class was swapped from `desk-felt` to each of them in the live DOM, on four screens, and both checks were run:

| Screen | Walnut | Slate |
|---|---|---|
| Sleeve (creator disk) | Pass, lowest 5.57, F2 label passes | Pass, lowest 6.08 |
| CRT DISK READY | Pass, lowest 5.57 | Pass, lowest 6.08 |
| Desk (recipient) | Pass, lowest 4.62 | Pass, lowest 4.62 |
| Link unavailable | Pass, lowest 5.43 | Pass, lowest 5.43 |

This is a simulation by class swap, not a screen the app can show. Walnut and slate appear only in the swap; no recipient can reach them today.

### Not reached or not measured

- Share dialog "needs a new link": not reached. The state comes from the backend reporting that a link is on but cannot be shown again. After creating the link, reloading the page and reopening the dialog, the link was still shown, and no way to cause the state on the local stack was found without changing the backend secret or faking the response. The static copy and layout of this state are covered by the jsdom tests only, not by a real-browser contrast check.
- Share dialog / Keep this / Copy link error text: not reached (no error was triggered).
- Text drawn inside the disk label artwork (SVG `text` on the floppy art, axe `bgOverlap`): not measured. The art is decorative (aria-hidden copies and role=image).
- CRT list items drawn with CSS pseudo-content (`::before`): axe reports `pseudoContent` and the own check measures the element color only (phosphor `#7dffa0` on `#07120b` = 15.16).
- Mustard text on felt and the mustard focus ring against paper (checklist 1.1): not part of this task; focus rings are checked in 3.5.
- Walnut and slate on real screens: see above (swap only).
- Text behind an open modal is covered by the backdrop and was not measured while the dialog was open; each screen was measured separately with the dialog closed.

### Notes

- Console: a `GET /favicon.ico` 404 on every page load (known gap, task 5.4) and an expected 409 when previewing a never-saved disk.
- The chrome-devtools tool prints the new URL after in-page navigation, so the throwaway local disk's share fragment appeared in the tool's own output once. It belongs to a local disk that is now deleted; it is not recorded here.

## 3.4 True 200% zoom check (emulation, local stack)
Method: chrome-devtools page at a 640 x 400 CSS px viewport, device scale factor 2 (confirmed `innerWidth` 640, DPR 2). Each screen was measured twice: **viewport only** (root font 16px, which is what real 200% browser zoom gives) and **root font 200%** (root 32px, a harsher stress test on top of it). Checked: horizontal scroll (`scrollWidth` > `clientWidth`), controls whose rect sits outside the viewport, text clipped by overflow, dialog scrollability and whether every dialog control can be focused into view, and the focus ring after Tab.
Verdict on the emulation: convincing for layout. The viewport reported 640 wide and the layout responded, which the Phase 5 160 px attempt did not. It is still not a true browser zoom (no browser UI, no zoom-level media query behaviour), so a real Cmd-plus run is listed below for confirmation.
| Screen | Viewport only (16px root) | Root font 200% (32px root) | Notes |
|---|---|---|---|
| Landing | Pass | Pass | The "Floppygram" wordmark touches the "How it works" link at 200% font; nothing overlaps or clips. |
| My Disks | **Fail** (2 px horizontal scroll; "+ New disk" right edge at 642) | **Fail** (page scrolls sideways; search input, Date, Name and "+ New disk" sit at x 492 to 1245 on a 640 viewport) | The toolbar row does not wrap. |
| My Disks, Rename dialog | Pass | Pass (dialog scrolls, 1054 inside 360, Cancel and Rename reached by focus) | Page behind still has the My Disks overflow. |
| My Disks, Delete dialog | Pass | Pass (dialog scrolls, both buttons reachable) | |
| Share dialog (link on) | Pass (all five controls in view) | Pass (dialog scrolls, 2124 inside 360; every control scrolled into view on focus) | The Close "x" scrolls away with the content (not pinned); Esc still closes. |
| New disk form (Look step) | Pass | **Fail**, minor (16 px horizontal scroll: the step list and its panel reach x 656; controls themselves are inside the viewport) | |
| Creator sleeve (preview) | Pass | Pass (page scrolls vertically, "Open it" and "Skip the intro" reachable) | |
| Creator CRT ("all there.") | Pass | Pass | |
| Creator Desk (Save, Add, items) | Pass | Pass | Truncation with an ellipsis on the toolbar disk name, label art, letter excerpt and link tag is by design. |
| Creator dialogs: Add letter, Add link, Open letter, leave-without-saving guard | Pass | Pass (each scrolls; every control focusable into view) | In Add letter at 200% font the textarea is taller than the 360 px dialog, so it is partly in view, not unreachable. Remove letter showed no dialog (not a zoom matter). "Open link" was not exercised. |
| Recipient Sleeve | Pass | Pass | |
| Recipient CRT | Pass | Pass | |
| Recipient Desk | Pass | Pass | CRT title line is cut short at 200% font ("A:\ZOOM TEST DISK WI"); the full name is in the heading. |
| Recipient item dialog (letter) | Pass | Pass (dialog scrolls, "Put it back" and "Keep this" reachable) | |
| Link unavailable | Pass | Pass | |
Focus: a visible ring (3 px mustard outline plus 2 px ink halo, or the ink outline on paper) was present after real Tab presses on Landing, the New disk form and Link unavailable, and on focus in the dialogs. No dialog, no hidden-focus case found.
### Failures (not fixed here; task 3.6 does that)
- Z1: My Disks toolbar overflows at 200% zoom. Search, sort buttons and "+ New disk" go off the right edge at 200% font and "+ New disk" by 2 px at viewport only.
- Z2: New disk form, 16 px horizontal scroll at 200% font (the step list `ol` and its panel).
### Real Cmd-plus check still worth doing (four screens)
1. My Disks (confirms Z1 at a real 200%).
2. New disk form (confirms Z2 or clears it).
3. Share dialog (scroll and reach every button).
4. Recipient Desk with the item dialog open.
### Notes
- Throwaway local disk with a note and a link created and then deleted; the shelf was empty afterwards. No tokens, share links or note text are recorded here (the tool echoed the share fragment once in its own output; it belonged to the deleted disk).
- Console: the known `favicon.ico` 404 only.
## VoiceOver

| Check | Result |
|---|---|
| VoiceOver pass (Safari) | **Not run**, by the user's choice (Q11, task 3.1) |

Screen-reader behavior is covered only by automated axe, accessibility-tree and live-region checks. No VoiceOver pass is claimed, and the VoiceOver boxes in `docs/a11y-manual-checklist.md` stay unchecked.

## 3.5 Focus ring on paper panels
Method: local stack, chrome-devtools page. Real Tab and Shift+Tab key presses; on each `focusin` the script waited 450 ms (so the 150 ms `transition` on `DialogBtn`/`Btn` has finished) and read `getComputedStyle` for `outline`, `outline-offset` and `box-shadow`, plus the nearest opaque ancestor background. Contrast is the WCAG relative-luminance ratio of the ring colour against that background. Paper is `#f6ecd9`; ink is `#2b2118`. Requirement: at least 3:1. A throwaway local disk with one letter was used and then deleted through the app.

Ring on a `.on-paper` panel is `outline: 3px solid #2b2118`, `outline-offset: 3px`, `box-shadow: 0 0 0 2px #2b2118`, which is 13.44:1 on paper.

| Control group | `.on-paper` | Outline (width, colour) | Offset | Box-shadow | Background | Ratio | Result |
|---|---|---|---|---|---|---|---|
| Editor panel, Look step: Look and Fill tabs, Disk name and From inputs, plastic and label radios, "My disks" link, "Update look" | yes | 3px `#2b2118` | 3px | 2px `#2b2118` | `#f6ecd9` | 13.44:1 | **Pass** |
| Editor panel, Fill step: Add photos (green), Add letter (mustard), Add link (tan), Save disk (ink), Mute sounds, Edit letter, Remove letter | yes | 3px `#2b2118` | 3px | 2px `#2b2118` (none on the mustard "Add letter" button, by design) | `#f6ecd9` | 13.44:1 | **Pass** |
| Add-letter dialog (creator item dialog): textarea, Add letter, Cancel, Shift+Tab back | yes | 3px `#2b2118` | 3px | 2px `#2b2118` | `#f6ecd9` | 13.44:1 | **Pass** (see transient note) |
| Opened-letter dialog (desk): Edit letter, Remove letter, Close | yes | 3px `#2b2118` | 3px | 2px `#2b2118` | `#f6ecd9` | 13.44:1 | **Pass** |
| Share dialog, link off: heading, Close, Share link input, Turn link on | yes | 3px `#2b2118` | 3px | 2px `#2b2118` | `#f6ecd9` | 13.44:1 | **Pass** |
| Share dialog, link on: Close | yes | 3px `#2b2118` | 3px | 2px `#2b2118` | `#f6ecd9` | 13.44:1 | **Pass** |
| Share dialog, link on: Share link input and Copy link (inside the mustard link strip) | yes | 3px `#2b2118` | 3px | none | `#e6a92b` | 7.56:1 | **Pass** |
| Share dialog, link on: Turn link off | yes | 3px `#2b2118` | 3px | 2px `#2b2118` | `#f6ecd9` | 13.44:1 | **Pass** |
| Shelf (My Disks) card: Edit, Rename, Share, Delete | **no** | 3px `#e6a92b` (mustard) | 3px | 2px `#2b2118` | `#f6ecd9` | outline 1.78:1; ink halo 13.44:1 | **Fail** |

### Failure
- **F1: shelf cards are not wrapped in `.on-paper`.** The four card controls get the default mustard outline, 1.78:1 on the cream card, below the 3:1 target and against the rule in `design-language.md` ("on cream paper ... shelf cards use the ink focus ring"). The 2px ink halo (13.44:1) is still drawn against the control, so a focus indicator is visible, but the mustard ring itself fails. Fix for 3.6: add `on-paper` to the shelf card wrapper in `frontend/src/screens/MyDisks.tsx`.

### Notes
- Transient white outline on primary buttons: read at `focusin` (before the 150 ms `motion-safe:transition` finished), "Update look" and "Add letter" (`bg-[#a8321c] text-white`) showed `outline-color #ffffff` (1.17:1 on paper) and the hard offset shadow, because the outline colour animates from `currentColor`. After 450 ms both read the ink ring above. Observed only for a moment under motion-safe; not scored as a failure. A cleaner fix is to avoid animating `outline-color`, if 3.6 wants it.
- Not measured: the My Disks "Find" search box and the "Make a new link" button (not tabbed to), plus the recipient-side item dialog (it uses the same `ModalShell` paper panel as the opened-letter dialog above). Controls on felt (Skip link, Date, Name, + New disk, Forget this browser) use the mustard ring on felt `#35574a` at 3.85:1, which passes, but they are not paper panels.
- Throwaway local disk created, shared once, and deleted through the app; the shelf was empty afterwards. No tokens, share links, signed URLs or letter text are recorded here.

## 3.6 Fixes and re-checks (local stack, frontend only)

Re-run with the chrome-devtools MCP against the running Vite dev server (:5173) and local stack, in an isolated context at a 640 x 400 CSS px viewport, device scale factor 2. A throwaway local disk was created and deleted through the app; the shelf was empty afterwards. No tokens, share links, signed URLs or note text are recorded.

| Finding | Fix | Re-check | Result |
|---|---|---|---|
| Contrast F1 (sleeve "Handle with care" line) | `text-ink/70` to `text-ink/80` in `Sleeve.tsx` | `rgba(42,32,24,0.8)` on kraft `#d9bf8c` = 5.65:1 (need 4.5) | **Pass** |
| Contrast F2 (small mono labels on felt) | `text-paper/80` to `text-paper/90` in `SleeveView.tsx` (eyebrow), `CrtReadingView.tsx` (footnote), `MyDisks.tsx` (hint line; the "Forget this browser" button inherits it) | `paper` at 90% on the lightest texture pixel `#416155` = 5.11:1 (5.94 on the plain base). Sleeve eyebrow and My Disks hint and "Forget this browser" measured; the CRT footnote has the same class, colour and backdrop (class confirmed in the page) | **Pass** |
| Zoom Z1 (My Disks toolbar) | `flex-wrap` with gaps on the header and the toolbar row in `MyDisks.tsx` | `scrollWidth` 640 on a 640 viewport at 16px root and at 200% root; no element past the right edge | **Pass** |
| Zoom Z2 (New disk form) | `grid-cols-1` below `lg` in `DiskEditor.tsx` (a single `minmax(0,1fr)` column) | `scrollWidth` 640 at 16px and at 200% root (was 656); no element past the right edge | **Pass** |
| Focus F1 (shelf cards) | `on-paper` added to the card's paper block in `MyDisks.tsx` | Real Tab onto Rename: outline `rgb(43,33,24)` 3px, offset 3px, ink halo; 13.44:1 on cream | **Pass** |
| Transient white outline on red primary buttons | `motion-safe:transition` to `motion-safe:transition-[background-color,color,box-shadow,transform]` in `Btn.tsx` and `DialogBtn.tsx` (outline colour no longer animates) | Rename dialog primary button focused: outline was ink in four samples 40 ms apart | **Pass** |

Not re-run: the CRT footnote and the Kiro purple lavender sleeve measurement (only the same class change; no layout change).

Deferred minor notes (not fixed; each needs markup or layout work beyond a trivial change):
- Add-letter textarea is taller than the 360 px dialog at 200% root font. The dialog scrolls and the textarea is reachable.
- Recipient Desk CRT title is cut short at 200% root font ("A:\ZOOM TEST DISK WI"). The full name is in the heading.
- Share dialog Close "x" scrolls away at 200% root font. Esc still closes it.

## 5.1 Motion and reduced motion
Run with the chrome-devtools MCP against the running Vite dev server (:5173) and the local stack (API :3000), in an isolated context at 1100 x 800, with `prefers-reduced-motion: reduce` emulated. A throwaway local disk (one letter, one link) was created through the API, saved and shared, then deleted; its storage was cleared and the page closed. No tokens, share links, signed URLs or note text are recorded here. No code changed.

### Inventory (every motion found, with its reduced-motion path)
| Motion | Where | Reduced-motion path |
|---|---|---|
| Sleeve rise (`.rise`) | `Sleeve.tsx` | Class omitted when `reduced`; `index.css` also sets `animation: none` |
| Disk slide (`.rise` on the floppy above the CRT) | `CrtReadingView.tsx` (only while reading, `motion && !ready`) | Not rendered under reduce; ready state shown at once |
| Boot log timing and progress sweep (`transition-[width] duration-500`) | `CrtReadingView.tsx`, `RecipientReading.tsx`, `CrtReadingScreen.tsx` | `motion ? ... : ""`; lines and 100% bar shown at once |
| Cursor blink (`.blink`) | `CrtReadingView.tsx`, `Landing.tsx`, `LinkUnavailable.tsx` | Span omitted when `reduced`; `.blink { animation: none }` in `index.css` |
| Modal fade (`transition-opacity duration-150`) | `ModalShell.tsx` | Empty when `reduced` |
| Desk action fade-in | `DeskActions.tsx` (`motion-safe:transition-opacity`) | Not applied under reduce |
| Hover lift and press shift | `motion-safe:` classes in `Btn`, `DialogBtn`, `Polaroid`, `Letter`, `Tag`, `DeskBar`, `DeleteDialog`, `LeaveDialog`, `SleeveView`, `MyDisks` | Not applied under reduce |
| Global backstop | `index.css` `@media (prefers-reduced-motion: reduce)` | `transition-duration`, `animation-duration` and delays forced to 0s, `scroll-behavior: auto` |
Search of `frontend/src` found no `animate-`, `motion-reduce:`, `.animate(` or smooth-scroll use. `Landing.tsx` calls `scrollIntoView` without `behavior: smooth`, so it is instant. No eject animation exists. No motion lacks a reduced-motion path.

### Results (`document.getAnimations().length`, expected 0)
| Screen | Result |
|---|---|
| Link unavailable (`/d` with no link) | 0, **Pass** |
| Sleeve (recipient) | 0; no `.rise` or `.blink` element; 0 elements with a non-zero transition or animation duration, **Pass** |
| CRT reading (recipient, sampled every 25 ms and on each DOM change after "Open it") | max 0 over 242 samples; the screen was already in its ready state when first sampled, as intended; progress bar `transition-duration` 0s, **Pass** |
| Desk (recipient) | 0; 0 non-zero durations, **Pass** |
| Item dialog (opened letter, sampled every 10 ms while opening) | max 0, 0 afterwards, backdrop opacity 1 at once, **Pass** |
| Share dialog (My Disks) | 0; 0 non-zero durations, **Pass** |
| Creator desk (extra) | 0, **Pass** |
| Control, motion allowed (`no-preference`) on the recipient Sleeve | 1 running animation (the rise), so the check does detect motion, **Pass** |

Not run: hover and press movement under a real pointer (the MCP has no hover action). It is covered by the 0s computed durations above, by the `motion-safe:` classes (not generated under reduce) and by `reducedMotion.test.tsx`.
Note: one 404 resource request appeared in the console on the recipient page, source not identified (probably the missing favicon, which is task 5.3).

## 5.2 Sound
Run with the chrome-devtools MCP against the running Vite dev server (:5173) and the local stack (API :3000; ports 8000, 9000, 9001, 3000, 5173 were already up and reused, nothing started), in an isolated context. A throwaway local disk (one note, saved, shared) was created through the API from the page, then deleted through the API (200; the share link then returned 404), session and local storage cleared, page closed. No tokens, share links, signed URLs or note text are recorded. No code changed; no defect found.

### Sound inventory (`frontend/src/lib/soundEngine.ts`, Web Audio oscillators, no audio files)
Durations are the longest tone end in the code (start offset plus length).
| Name | Where it fires | Rough duration | Notes |
|---|---|---|---|
| `playOpen`: since 5.6 plays the recorded `inserting-disc.mp3` (1.8 s); was a synthesized soft low clunk (triangle 140 to 60 Hz plus a square 900 Hz blip), still in the code as `playOpenSynth` | `startSound.ts`, in the sleeve click handler, only for "Open it" (not "Skip the intro"). Used by `SleeveScreen` (creator, preview) and `RecipientSleeve` | 1.8 s (was about 0.15 s) | Source switch: `OPEN_SOUND` in `soundEngine.ts` |
| `playEject` (new in 5.6): recorded `ejecting-disc.mp3` | `RecipientDesk.tsx`, "Eject" click, before returning to the sleeve | 2.7 s | Recipient desk only |
| `playReading` (still synthesized; `reading-disk.mp3` is not wired yet) (drive whirr: sawtooth 90 to 150 Hz, plus three square ticks) | `CrtReadingView.tsx`, a `useEffect` on mount of the CRT reading screen | about 0.5 s | Dev StrictMode runs the effect twice, so 10 oscillators were seen at the "Open it" click (2 + 4 + 4); production plays it once |
| `playUploadComplete` (two rising sine notes, 660 then 880 Hz) | `uploadController.ts`, after a photo upload settles as committed | about 0.21 s | Creator only |
| `playSaveSuccess` (three sine notes, 523, 659, 784 Hz) | `useSaveDisk.ts`, after a successful Save | about 0.34 s | Creator only |

Gating in code: `init()` creates the `AudioContext` and is called only from `startSound` (sleeve gesture). `play()` returns at once if muted or if there is no context. `setMuted(true)` stops any playing oscillators. The stored value is read once at module load (`muted = readStoredMuted()`), and the store reads it again for `muted` initial state.

### Results
| Check | Method | Result |
|---|---|---|
| No audio context before the gesture | `navigate_page` `initScript` (runs before page scripts) wraps `window.AudioContext` to log every construction, `createOscillator` and `resume`. After load on the recipient sleeve the log was empty. Also empty on the creator edit page (Look and Fill steps), including after toggling Mute and after pressing Save disk (Save sound is silent with no context) | **Pass** |
| Context created only by "Open it" | Click "Open it" (real click): log shows `click`, then one `new AudioContext` (state running), then oscillators for the clunk and reading whirr | **Pass** |
| Context created only by "Skip the intro" | Fresh reload, empty log, Skip click: exactly one `new AudioContext`, no oscillators (Skip plays no cue) | **Pass** |
| Mute survives reload and applies before any sound | Muted on the reading screen (`floppygram:muted` = "true"), reloaded. At load the "Play sounds" checkbox was unchecked and `floppygram:muted` was still "true" before any script ran. After "Open it": a context is created (needed for later unmute) but zero oscillators were created, so nothing played. Mute button still pressed | **Pass** |
| Unmute persists | Toggled back: `aria-pressed` false, storage "false"; after reload the checkbox was checked | **Pass** |
| Control name and `aria-pressed` | Name "Mute sounds" (the leading note or check glyph is `aria-hidden`; no `aria-label`) with `aria-pressed` toggling false, true, false and storage matching, on: CRT reading screen, recipient desk, creator Fill step | **Pass** |
| Creator Desk (Fill step) | Same control present once, toggles correctly | **Pass** |
| Creator preview sleeve | Same `SleeveScreen` code path as above; not driven separately | Not run |
| Audible output | Not heard; verified by instrumentation only (oscillator creation), not by listening | Not run |

### Console 404 on the recipient page
The one 404 resource is `/favicon.ico` (Resource Timing entry `/favicon.ico` with `responseStatus` 404, logged on the "Open it" click). Identified only; not fixed (task 5.3/5.4).

## 5.4 Favicon
Original floppy-disk icon (option a), no Kiro ghost, no text, no external references, no scripts. `frontend/public/favicon.svg` (32 x 32 viewBox, 355 bytes): ink `#2b2118` body with a clipped corner, mustard `#e6a92b` shutter with an ink slot, paper `#f6ecd9` label with a mustard line. One line added to `frontend/index.html`: `<link rel="icon" type="image/svg+xml" href="/favicon.svg" />`. No dependency.
| Check | Result |
|---|---|
| Landing page load on the Vite dev server (:5173, reused; ports 8000, 9000, 9001, 3000 and 5173 were already up, nothing started), isolated browser context | `GET /favicon.svg` 200. No `/favicon.ico` request at all, so no 404. Console: only the Vite debug lines and the React DevTools info line, no errors or warnings. **Pass** |
| Legibility | The same SVG rendered as images at 16, 32 and 64 px in a page screenshot: the shutter, slot and label stay distinct at 16 px. **Pass** (screenshot viewed, not saved to the repo) |
| Vite serves `public/` | Yes |
| `npm run typecheck` | Pass |
| `npm test` | 62 files, 562 tests passed |
| `npm run build` | Built; `dist/favicon.svg` present (355 bytes) and `dist/index.html` contains the icon link |
Only the landing page was loaded; the recipient page 404 seen in 5.2 comes from the same missing default request, which is now not made (the link is in the shared `index.html`). The temporary test images added to the page by script were not persisted. Page closed. No tokens or share links recorded.
## 5.6 Sound files (inject and eject)
Approved scope: `inserting-disc.mp3` replaces the synthesized open tone on "Open it"; `ejecting-disc.mp3` plays on the recipient Desk "Eject". `reading-disk.mp3` (12.2 s, being trimmed by the user) is not wired and not bundled. Upload and save sounds stay synthesized. No new dependency or animation.
### Files
| File | Size | Duration | Format |
|---|---|---|---|
| `frontend/src/assets/sounds/inserting-disc.mp3` | 35,520 bytes | 1.78 s decoded (1.8 s) | MP3, plays in the browser (decoded by Web Audio) |
| `frontend/src/assets/sounds/ejecting-disc.mp3` | 28,364 bytes | 1.34 s decoded (trimmed from 2.71 s / 54,240 bytes; original kept as `ejecting-disc.original.mp3`, 1.70 s version as `ejecting-disc.v2.mp3`; both local only) | MP3, plays in the browser |
Build: both appear in `dist/assets` with hashed names (35.52 kB and 54.24 kB, about 90 kB together). `reading-disk.mp3` is absent from `dist` because nothing imports it. The JS bundle is `index-DSFZNZ3R.js`, 374.86 kB (114.73 kB gzip); the engine change adds roughly 1 kB of code and the files are separate assets, not inlined.
### How it plays
Vite imports give the file URLs. `soundEngine.ts` `playClip` fetches and decodes the file with the existing `AudioContext` and plays an `AudioBufferSourceNode`. It returns at once if muted or if `init()` has not created the context, so nothing is fetched, decoded or played before the click on "Open it" or "Skip the intro". The decoded buffer is cached after first use. Any fetch or decode error is swallowed. Muting calls `stopAll`, which stops playing clips and cancels clips still loading. `RecipientFlow` unmount calls `stopSounds()`. The Desk's unmount does not stop sound, so the eject clip finishes after the sleeve appears.
### Browser checks (chrome-devtools MCP, Vite :5173 and local API :3000 reused, nothing started, isolated context)
Instrumentation (`initScript`) wrapped `AudioContext` (constructor, `decodeAudioData`, `createBufferSource().start/stop`, `createOscillator`), `Audio` and `fetch` for `.mp3`. Throwaway disk with one note, saved and shared through the API, deleted afterward (200; the share link then returned 404). Storage cleared, page closed. No tokens or links recorded.
| Check | Result |
|---|---|
| Nothing before the click | On the sleeve after load the log was empty: no `AudioContext`, no `Audio`, no mp3 fetch. **Pass** |
| "Open it" plays the inject sound once | One `new AudioContext`, one `fetch inserting-disc.mp3`, one `decode`, one clip start (duration 1.78 s). The 8 oscillators are the reading whirr (dev StrictMode doubles it); there is no open clunk. **Pass** |
| "Eject" plays the eject sound once | One fetch, one decode, one clip start (2.71 s before the trim; now 1.34 s), no stop logged, so it ran to the end after the sleeve ("Test sent you something.") was showing. **Pass** |
| Muted: no playback | With "Play sounds" cleared (`floppygram:muted` "true"), Open it, Open the disk and Eject produced an empty log (no fetch, no clip). **Pass** |
| Muting during playback stops it | Clicked "Mute sounds" 0.5 s into the inject clip: log shows `clip start`, then `clip stop`; `aria-pressed` true, storage "true". **Pass** |
| Files served with a 200 and an audio type | Dev server: `curl -I` on `inserting-disc.mp3` returned 200, `Content-Type: audio/mpeg`, `Content-Length` 35520; the in-page fetch had a 200 and 35,520 encoded bytes. The Resource Timing entries for both mp3 URLs with initiator `script` are Vite's JS modules (the URL export), not audio. **Pass** (dev). The Vercel content type for the built files is not checked (task 9). |
### Follow-up: whirr disabled for a listening test
The overlap was the synthesized `playReading()` whirr, which fired in `CrtReadingView.tsx` when the reading screen appeared. The effect and import are commented out there (to re-enable: uncomment both). `playOpenSynth` is not called (`OPEN_SOUND` is "file"); "Open the disk" and the desk mount play nothing. Re-check on the local stack with a throwaway disk (deleted afterward; the share link then returned 404): after "Open it" the log held one `AudioContext`, one `inserting-disc.mp3` fetch, one clip start (1.78 s) and **zero oscillators**; "Eject" added one `ejecting-disc.mp3` fetch and one clip start (2.71 s before the trim; now 1.34 s), nothing else. Test change: `RecipientReading.test.tsx` now expects `playReading` not to be called. Mute and init gating unchanged. Upload and save sounds unchanged.
Not run: audible output (the assistant cannot hear; the user listens, as in 5.5), the creator preview sleeve path (same `startSound` code), and the built output served by a real host.
### Tests
New `soundClips.test.ts` (6 tests: nothing before init, plays once after init, silent when muted and mute stops a clip, mute or unmount before decode finishes, silent on fetch and decode failure, source switch still exported). `soundEngine.test.ts` "plays all four cues" now calls `playOpenSynth` (changed expectation: `playOpen` is a clip, not an oscillator tone). `soundWiring.test.tsx` start test now expects no oscillators from `playOpen` and checks `playOpenSynth` separately.
| Command | Result |
|---|---|
| `npm run typecheck` | passed |
| `npm test` | 63 files, 568 tests passed |
| `npm run build` | passed |

## Step 4 security review

Review of the repository and `backend/template.yaml` (tasks 7.1 to 7.4). Pattern scans below are not proof. No secrets, tokens, share links or signed URLs are recorded here. No code, template or README was changed.

| Check | Result |
|---|---|
| S-1 Frontend storage: management token in `sessionStorage` by default (`frontend/src/lib/tokenStorage.ts`, key `floppygram:management-token`), in `localStorage` only if the creator chooses remember | Pass |
| `#t=` consumed and removed from the address bar with `history.replaceState` (except on the `/d` path) | Pass |
| Sharing token memory-only; `#s=` stays in the address bar by design | Pass (by design) |
| Mute boolean is the only other `localStorage` use; no `document.cookie` or `indexedDB` in non-test code | Pass |
| Console calls in non-test frontend code | Pass (0) |
| External links use `rel="noopener noreferrer"`; `index.html` has meta referrer `no-referrer` | Pass |
| S-2 Backend logging: 8 `console` calls in non-test code (`app.ts:68`, `fileStore.ts:163` and `:533`, `objectStore.ts:59`, `disksRepository.ts:137`, `files.ts:379`, `sharing.ts:44`), each writes only an error name and a fixed context label (`app.ts:68`: fixed string plus `err.name`) | Pass |
| 55 helper-call sites all pass string-literal contexts | Pass |
| Hashes (`MGMT#`, `SHARE#`, `GSI2PK`) never returned in responses | Not run (not re-checked in this step) |
| S-3 Pattern scan, tracked, staged and untracked-not-ignored files: no `AKIA`/`ASIA`, no `X-Amz-Credential`, no private keys, no 43-character tokens after `#s=` or `#t=` | Pass (not proof) |
| Two 64-hex hits | Pass: a public SHA-256 test vector (`backend/src/lib/tokens.test.ts`) and a sha256 image digest in `docs/build-journal.md` |
| `X-Amz-Signature` in 16 tracked files | Pass: only as a name or dummy test value |
| `backend/env.json` | Pass: git-ignored and untracked; `env.json.example` holds a placeholder |
| `backend/samconfig.toml` | Pass: no `parameter_overrides` |
| `frontend/.env.development` | Pass: only `VITE_API_BASE_URL` |
| Scan coverage | Not covered: other secret formats, ignored files, git history, build output (task 1.2), the AWS side, screenshots, shell history, clipboard, chat |
| S-4 Presigned URL lifetimes: 15 min upload, 5 min preview, 60 s "Keep this" | Pass |
| Upload URLs bound to exact content length and type; downloads use `Content-Disposition: attachment` | Pass |
| S-8 Template: `DynamoDBCrudPolicy` and `S3CrudPolicy` scoped to the one table and bucket | Pass |
| Bucket Block Public Access, all four settings true | Pass |
| API Gateway CORS pinned to `AllowedOrigin` | Pass |
| `ShareTokenSecret` and `S3SecretAccessKey` are `NoEcho` | Pass, with a limit: values are still stored in CloudFormation and the Lambda environment (S-6) |
| S-9 Validation: every input-taking route uses the shared validators (`parseRequestBody`, `validateDiskMetadata`, `validateExpectedGeneration`, `validatePhotoDeclaration`, `validateNote`, `validateLink`, `isValidDiskId`, `isValidTokenFormat`) | Pass |
| Two inline checks (sharing enabled boolean, file type) | Consistency notes only, no change |
| Photo file names: only length and extension checked; S3 keys never use the name; recipient downloads go through `sanitizeDownloadName` | Pass |
| Frontend never renders a file name as HTML: search of `frontend/src` for `dangerouslySetInnerHTML` and `innerHTML` (also `outerHTML`, `insertAdjacentHTML`) in non-test code | Pass: 0 hits in non-test code. The only hits are in tests (`RecipientJourney.test.tsx`, `DiskEditor.a11y.test.tsx`, `RecipientFlow.previewJourney.test.tsx`, `Crt.test.tsx`), which read `innerHTML` or `outerHTML` to assert something is absent. The creator listing shows the raw name as text, so safety relies on React escaping. |

### Findings (template, all LOW)

| # | Finding | Decision | Status |
|---|---|---|---|
| 1 | Logs statement covers every Lambda log group in the region and account (`template.yaml` about lines 143-149) | Fix A by the user: delete the custom statement, because SAM already attaches `AWSLambdaBasicExecutionRole`. Done in Step 5 with the S3 CORS edit as one template approval, verified on the deployed stack | Not done now |
| 2 | Bucket CORS `AllowedHeaders *` and methods include POST and DELETE, but the browser needs only GET, PUT and HEAD | Deferred; revisit after the real-S3 browser upload test (Step 7). Accepted for the demo | Open |
| 3 | Lambda CORS falls back to `*` if `ALLOWED_ORIGIN` is unset (`backend/src/lib/response.ts:4-6`); the template always sets it | Deferred and accepted for the demo | Open |

### Known limit (to repeat in the README)

An issued presigned URL stays valid until it expires, even after the share link is revoked. The lifetimes above keep that window short.

### Accepted risks (S-12)

- The management token is readable by XSS, and a remembered token persists on the device.
- The secret is readable by anyone with stack-parameter or Lambda-configuration read access.
- No throttling.
- Whoever holds a management token controls that management identity.

Task 7.4: no real findings in `frontend/`, so nothing was fixed there. No change to `backend/` or `backend/template.yaml`.

## 7.6 Local rehearsal

Full local demo path walked once through the real UI with the chrome-devtools MCP. Ports 8000, 9000, 9001, 3000 and 5173 were already listening and were reused; nothing was started. Creator and recipient ran in two separate isolated browser contexts. Throwaway disk deleted at the end. No tokens, links, signed URLs or letter text are recorded here.

Total time: about 5 minutes 20 seconds, start to finish (includes setup of the fixture and the recipient hand-off).

| # | Step | Result |
| --- | --- | --- |
| 1 | Pre-flight: all five ports listening, API and Vite answer 200 | Pass |
| 2 | Create a disk (name, from, Kiro purple plastic) and continue past the private-link screen | Pass |
| 3 | Open the desk (sleeve, reading screen, "Open the disk") | Pass |
| 4 | Add a photo | Pass, with a workaround: the MCP refused the file path for the file chooser, so a 70-byte PNG was built in the page and handed to the real `input[type=file]` change handler. Upload, commit and listing used the real UI code and API. |
| 5 | Add a letter | Pass |
| 6 | Add a link | Pass |
| 7 | Save ("SAVED", status "DISK READY") | Pass |
| 8 | My disks shows 3 items, saved date, "LINK OFF" | Pass |
| 9 | Share: turn the link on ("SHARING IS ON") | Pass |
| 10 | Recipient (isolated context) opens the link: sleeve, "Open it", reading screen "FOUND 1 PHOTO 1 LETTER 1 LINK", "Open the disk" | Pass. The link was handed to the recipient context through a temporary local relay, not typed into the tool call, but the tool still echoed the resulting URL in its output. |
| 11 | Open the photo (modal, image loads from signed URL), Put it back, focus returns to the photo | Pass |
| 12 | Open the letter (modal), Put it back | Pass |
| 13 | Link item is a real anchor, opens in a new tab with the host shown | Pass (not clicked, to avoid leaving the app) |
| 14 | Keep this on the photo and on the letter ("Download started") | Pass |
| 15 | Eject returns to the sleeve | Pass |
| 16 | Turn the link off ("SHARING IS OFF") | Pass |
| 17 | Recipient reloads: "NO DISK FOUND", "The owner turned this link off", heading "This disk was taken back." | Pass |
| 18 | Delete the throwaway disk ("DELETE FOREVER"), shelf shows "Your shelf is empty." | Pass |

Result: 18 of 18 pass. No fixes were made in this task.

### Observations (not fixed)

- The recipient sleeve that was already open when the link was turned off did not notice. Clicking "Open it" again still ran the reading screen and said "DISK READY" with the old counts, using the data fetched earlier. Only a reload showed the unavailable state. Reasonable for a cached session, but a recipient who stays on the page sees a disk the owner has already taken back.
- On My disks the "EDIT" link opens the sleeve page (`/disks/<id>`, "Rehearsal 7.6 is ready", "Open it"), not an editor. The editing desk is reached by Open it, then Open the disk, which is two screens and a reading animation before any editing. Confusing wording: the button says "EDIT" but the first screen looks like the recipient sleeve.
- The creator sleeve says "This disk is private to you." while the page is in creator preview. Fine, but the same "Open it" button text appears for both roles.
- Several actions go through a short "WORKING…" or "LOADING…" state before the result appears (Create disk, Add letter, Turn link off, My disks list). Each resolved within about a second locally. The snapshot taken straight after a click often showed the intermediate state.
- After Turn link off, the share dialog showed "SHARING IS OFF" with the text "Turn it back on to use the same link again", and "MAKE A NEW LINK" stayed visible. Clear enough.
- The Add link dialog accepted a click on "ADD LINK" with empty fields without visible error in the snapshot I took; the link still saved once with the filled values. Not investigated further.
- Disk space shows "0.0 / 50 MB" for a 70-byte file, which is correct but reads as if nothing was stored. The My disks card shows "70 B".
- The My disks Share dialog held the link in a read-only text box that is readable by the page and by tool output. Expected for a copy field.
- The photo fixture could not go through the MCP file chooser because the MCP accepts only paths inside its own configured roots, which did not include this repository or `/tmp`.
- A leftover recipient page from an earlier phase (Phase 5, unavailable-link state) was still open in its own isolated context; left alone.

## 9.6 Cost budget

Gate G3 (one cost alert exists). The user created the budget in the AWS console, because the assistant's create call was blocked by Kiro's permission layer and the assistant did not work around the block. The assistant then checked it with read-only calls through the aws-mcp. No account ID and no email address was returned, and none is recorded here.

### Verified (read-only)
- One budget exists, named `Monthly Cost Budget`. This is the console default name. The planned name `floppygram-monthly-10usd` was not used.
- Limit: 25 USD. TimeUnit `MONTHLY`, type `COST`.
- Three notifications: ACTUAL greater than 100%, ACTUAL greater than 85%, and FORECASTED greater than 100%.
- Each notification has 2 subscribers, both of type EMAIL. The assistant did not see the addresses.
- The optional CloudWatch `EstimatedCharges` alarm was NOT created.

### Differences from the recommendation (accepted by the user)
- Limit: the recommendation was 10 USD; the user chose 25 USD. Their reasoning: the Free plan has a 100 USD credit ceiling and they expect no charge unless they upgrade. This matches the AWS docs the assistant read: no charges unless you upgrade to a paid plan, and the free plan ends after 6 months or when credits are used.
- Alerts: the recommendation was 50% actual, 80% actual and 100% forecast. The user's are 100% actual, 85% actual and 100% forecast.

### UNVERIFIED
- Why each alert has two email subscribers. It may be a console default.
- Whether AWS requires a confirmation click for budget emails.

### Result
G3 is satisfied on the existence of the alert. The "confirmed email subscription" wording is not verified. The user should confirm that the first alert email, if any, arrives, or that no confirmation email is pending in the inbox.

## 9.19 Git history scan
Read-only pattern check over all 55 commits (`git log --all -p`, one branch `main`, no tags). This is a pattern check, not proof that nothing sensitive is in history. Counts and file names only; no matched values are recorded.

| Pattern | Matches | Classification |
|---|---|---|
| 64-character hex | 2 | Both public: the SHA-256 of `"abc"` in `backend/src/lib/tokens.test.ts` (commit a753aa3, a test fixture) and a Docker image digest in `docs/build-journal.md` (commit a47037f, documentation). Not secrets. |
| `AKIA`/`ASIA` + 16 characters | 0 | none |
| `X-Amz-Signature=` + 16 hex | 0 | none |
| `-----BEGIN ... PRIVATE KEY-----` | 0 | none |
| `#s=`/`#t=` + 43 base64url characters | 0 | none |
| Secret-name assignments with 8+ character value | 1 | `backend/src/lib/objectStore.test.ts` (a47037f): a placeholder value for a local test (`dummy-...`). Not real. |
| Bearer token | 1 | `backend/src/app.test.ts` (a753aa3): a fake test header. Not real. |
| `NAME=value` lines added in shell scripts | 85 | Variables in `backend/scripts/*.sh` and one design doc. No secret names. |
| `.env` content | 1 file | `frontend/.env.development` holds `VITE_API_BASE_URL` only. |

Files that ever existed in history: `backend/env.json.example`, `frontend/.env.development`, `tasks.meta.json` for phases 1 to 5 (task tracking, no secrets), and two sound files (`inserting-disc.mp3`, `ejecting-disc.mp3`). Never in history: `backend/env.json`, `.aws-sam/`, `node_modules/`, `dist/`, `*.pem`, `*.key`, credentials files, `docs/bugs-and-polish.md`, `reading-disk.mp3`. No blob over 300 KB. `backend/samconfig.toml` is tracked; `ShareTokenSecret` count in it is 0 and its history has no secret-named lines.

Ignore rules: `.gitignore` covers `backend/env.json`, `**/.env.local`, `.aws-sam`, `node_modules`, `dist`. Gaps: other `.env*` names (for example `.env`, `.env.production`) and `*.pem`/`*.key` are not ignored. `docs/bugs-and-polish.md` is excluded only through `.git/info/exclude` (local, not shared), is not tracked and is not in history. Proposed addition (not made, needs approval): `.env`, `.env.*.local`, `*.pem`, `*.key`. `frontend/.env.production` is meant to be tracked (public addresses only).

Not covered by this check: other secret formats (passwords, API keys of other vendors, short or oddly encoded tokens), secrets inside binary files, anything in third-party dependencies, personal data such as emails in text, and GitHub's own secret scanning, which runs after the push. Result: no real secret found by these patterns.

## 9.10 Stage A (prompt masking, offline)

The user ran Stage A in their own terminal app (zsh assumed), with the stand-in template (`DummySecret` with NoEcho, `DummyPlain`, one `WaitConditionHandle`), a throwaway directory from `mktemp`, fake credentials, and Ctrl-C at the prompt after the dummy parameters. The assistant did not run it and saw no output. The user's words were "it appears all 7 have passed". That is a self-report without per-item detail, so every row below is recorded as user-reported. No dummy value is recorded here.

| Check | What it looks at | Result |
|-------|------------------|--------|
| A1 | Positive control: a visible control echoes | pass (user-reported) |
| A2 | Typed input is not echoed | pass (user-reported) |
| A3 | Pasted input is not echoed | pass (user-reported) |
| A4 | Scrollback pattern check | pass (user-reported) |
| A5 | Process list during the prompt | pass (user-reported) |
| A6 | Shell history | pass (user-reported) |
| A7 | Cleanup of directory, clipboard and scrollback | pass (user-reported) |

### What a pass proves
- The guided prompt did not echo typed or pasted input in the user's terminal.
- The dummy was not in the process list during the prompt, and it was not in shell history.
- The dummy left no trace after cleanup.
- A4, A5 and A6 are pattern checks on specific places (scrollback, the process list at one moment, the history file). They are not proof of absence everywhere.

### What it does NOT prove
- Whether SAM writes the dummy to `samconfig.toml`.
- Whether the confirmation summary masks it.
- Whether the secret reaches the parameter on a real deploy.
- `UsePreviousValue` behavior on redeploys.
- Anything on AWS. Stage A was offline.

**The primary technique is STILL NOT VERIFIED until Stage B passes (Requirement 7.3, Property 12).**

### Next gate
9.11 (Stage B approval, checks G1 to G6) is a separate explicit approval. It has not been given.

## 9.11 Stage B preconditions (G1 to G6)

Stage B is the AWS-touching masking test. This section records the state of its preconditions. Task 9.11 is not complete. No Stage B command has been given or run.

| Gate | What it requires | State |
|------|------------------|-------|
| G1 | Approve the stand-in template's resource list: one `AWS::CloudFormation::WaitConditionHandle` (never created), a NoEcho parameter `DummySecret`, a plain parameter `DummyPlain`, no Transform | RECORDED as approved by the user's reply "ok lets do stage b but be very clear about wat steps i need to take.", given after the assistant's message that described this exact template and listed G1 to G6 |
| G2 | Stack name and region | Fixed as `fgtest-maskprobe-20261201`, region `us-east-2`, written before any command |
| G3 | Cost alert exists with its email subscription confirmed | The AWS Budget "Monthly Cost Budget" (25 USD, alerts at 85% and 100% actual and 100% forecast) EXISTS, verified read-only via the MCP. Whether the email subscription is "confirmed" is UNVERIFIED (AWS Budgets may not need a confirmation click, unknown). Status: G3 RECORDED. No AWS confirmation email arrived; the user sees the budget in the console; the user explicitly said they are not worried and accepts running on that basis (the user's own acceptance of the unconfirmed-subscription risk; Budgets may simply not send one). Still UNVERIFIED whether any email subscription needs confirmation |
| G4 | User reviewed the cleanup commands C1 to C5 | G4 RECORDED. The user reviewed the cleanup plan C1 to C5 (given in the assistant's earlier message) and approved it, including that the assistant deletes the test stack (C1) and the uploaded template versions (C2) AFTER announcing it and getting a yes at that time, and the user does C4. The managed stack `aws-sam-cli-managed-default` stays as an intended leftover (C3) |
| G5 | Explicit separate approval to run the AWS-touching test, knowing it may create the persistent `aws-sam-cli-managed-default` stack and versioned bucket | RECORDED as approved by the same user reply |
| G6 | AWS CLI installed, `sts get-caller-identity` succeeds under profile `kiro-agent`, Stage A passed | VERIFIED (CLI 2.43.1; the user reported identity success earlier; Stage A A1 to A7 user-reported pass) |

**Rule:** Stage B commands are not given until G3 and G4 are RECORDED.

**Status (2026-12-01):** G1 to G6 are all recorded. Stage B may proceed. Task 9.11 is still not complete.

### Plan to reduce the user's steps
- The assistant does the read-only inventories (B0 before, B4 after) through the aws-mcp.
- The assistant runs the cleanup (C1, C2) only after announcing it and getting the user's yes.
- The user runs only the interactive `sam deploy --guided` in their own terminal.

## AWS test residue (Stage B)

### Before inventory (B0, 2026-12-01, region us-east-2, read-only via aws-mcp)
- CloudFormation stacks not in DELETE_COMPLETE: none (0).
- Stack `aws-sam-cli-managed-default`: does not exist. If it appears after `sam deploy --guided`, it is Stage B residue (intended leftover C3).
- S3 buckets: 0 in total. None start with `aws-sam-cli-managed-default`.
- Stacks starting with `fgtest-maskprobe`: none.

### User-reported Stage B results (2026-12-01)
- SAM looked for resources, created the managed bucket (a few minutes), uploaded to the test stack's prefix, created the changeset and said it was created successfully. The run then ended.
- B1: `grep -c 'DUMMY-NOT-A-SECRET' samconfig.toml` = 0 and `grep -c 'DummySecret' samconfig.toml` = 0. PASS (user-reported). The user sees no dummy anywhere.
- B2: PASS (user-reported). The user first missed it, then found the SAM summary "Parameter overrides" line. It lists `DummyPlain` and `DummySecret` with the secret shown as `*****`, and no dummy value appears anywhere.
- B3: PASS (user-reported). Nothing appeared on screen when pasting at the hidden prompt.
- `--no-execute-changeset` together with `--guided`: accepted. The changeset was created and nothing was executed. The assistant asked in the previous message and the user reported no flag error.

### After inventory (B4, 2026-12-01, read-only via aws-mcp, us-east-2)
- CloudFormation stacks not DELETE_COMPLETE: 2.
  - `aws-sam-cli-managed-default`: CREATE_COMPLETE.
  - `fgtest-maskprobe-20261201`: REVIEW_IN_PROGRESS.
- `aws-sam-cli-managed-default` resources: `SamCliSourceBucket` (AWS::S3::Bucket) and `SamCliSourceBucketBucketPolicy` (AWS::S3::BucketPolicy). Output key names: `SourceBucket`. Bucket name: `aws-sam-cli-managed-default-samclisourcebucket-puyzaqdyuxuw`.
- `fgtest-maskprobe-20261201`: resources 0; changesets 1 (status CREATE_COMPLETE, execution status AVAILABLE, not executed).
- S3: 1 bucket in total, and it is the SAM managed bucket above. Public access block: all four flags true. Versioning: Enabled. Default encryption: aws:kms.
- `ListObjectVersions` under `fgtest-maskprobe-20261201/`: 1 Version (`fgtest-maskprobe-20261201/58987898f5fcb506498a70ff7653fb90.template`), 0 DeleteMarkers. The whole bucket holds 1 version in total.
- us-east-2 stacks: only the two above.
- us-east-1: `cloudformation:ListStacks` is denied by a service control policy (AccessDenied), so that region could NOT be inspected. The same SCP means stacks are unlikely to be creatable there, but this is not verified by a listing. No command in Stage B targeted us-east-1.

### Comparison with the design.md EXPECTED LIST
| # | Expected item | Result |
|---|---|---|
| 1 | `aws-sam-cli-managed-default` with exactly `SamCliSourceBucket` and `SamCliSourceBucketBucketPolicy` | MATCH |
| 2 | `fgtest-maskprobe-20261201` in REVIEW_IN_PROGRESS, one changeset, no resources | MATCH |
| 3 | One template object (one version) under `fgtest-maskprobe-20261201/` in the managed bucket | MATCH |
| - | No other stack, bucket, or stack in CREATE_COMPLETE (us-east-2) | MATCH (the managed stack is CREATE_COMPLETE, which is item 1 and expected) |
| - | Other region (us-east-1) | NOT CHECKABLE (SCP denies ListStacks) |

Result: nothing unexpected in us-east-2. No hard stop. Default encryption is `aws:kms` (the expectation had named only "an algorithm"; nothing to act on). Intended leftover C3 (managed stack and bucket) exists as predicted.

The B4 after-inventory above was taken before the cleanup. It matched the expected list.

## 9.12 Stage B results and cleanup (2026-12-01, us-east-2)

| Check | Result |
|---|---|
| B0 inventory before | Done (read-only): no stacks, no buckets |
| B1 dummy not in `samconfig.toml` | PASS (user-reported; both greps returned 0) |
| B2 summary masks the secret | PASS (user-reported; `*****` in "Parameter overrides"; first missed, then found) |
| B3 hidden prompt shows nothing | PASS (user-reported) |
| B4 inventory after | Matched the expected list (before cleanup) |
| B5 cleanup C1 to C5 | See below. C4 partly pending |

### Cleanup
- **C2 (delete the template object version) and C1 (delete the test stack):** done by the user. Kiro's permission layer blocked the assistant's DeleteObject call. The assistant did not work around the block, and the user ran the commands.
- **Verified by the assistant, read-only via aws-mcp, us-east-2, after the cleanup:**
  - Stacks not DELETE_COMPLETE: one, `aws-sam-cli-managed-default` (CREATE_COMPLETE).
  - `fgtest-maskprobe-20261201`: DELETE_COMPLETE.
  - Buckets: exactly one, the managed bucket `aws-sam-cli-managed-default-samclisourcebucket-puyzaqdyuxuw`.
  - Under the prefix `fgtest-maskprobe-20261201/`: 0 versions, 0 delete markers.
  - Whole bucket: 0 versions, 0 delete markers.
- **C3 (intended leftover, recorded):** stack `aws-sam-cli-managed-default` and its bucket. Created by Stage B in us-east-2 on 2026-12-01. It did not exist before. The bucket is versioned. Remove it at the final Teardown, after checking that no other SAM project uses it.
- **C4 (local traces), partly done:**
  - Terminal scrollback cleared: done (user).
  - Clipboard cleared: PENDING the user's report.
  - zsh history grep returns 0: PENDING the user's report.
  - Throwaway folder deleted: PENDING the user's report.
- **Time box:** not exceeded as far as known (not independently timed).
- us-east-1 was not inspected (service control policy denies `ListStacks`). No Stage B command targeted it.

### Verdict (design "Verdict")
Stage A all pass. Stage B B0 to B4 pass with G1 to G6 recorded.

**Primary technique verified to meet 7.3 on the prompt, samconfig.toml and summary.**

Stated limits:
- The checks were pattern and behaviour checks in one terminal.
- The CloudFormation parameter and the Lambda environment still hold the secret by design.
- Behaviour on a real deploy, including `UsePreviousValue` on redeploys, is UNVERIFIED until the post-deploy checks.
- An upgrade of SAM CLI, or a different terminal app, means re-running the test.

The technique still needs the user's approval (task 9.14, Open Question 1) before any real deploy. No approval has been given. Task 9.12 status is not changed here, and C4 is not complete.

## 11.3 First deployment checks (2026-12-02, us-east-2)

Read-only via aws-mcp plus public curl. No tokens used. No secret, parameter value, environment value or account ID was read or recorded.

**ApiUrl:** `https://c2zg7yushj.execute-api.us-east-2.amazonaws.com/prod/`

### A. Local checks

| Item | Result |
|------|--------|
| `ShareTokenSecret` occurrences in `backend/samconfig.toml` | PASS: 0 |
| Lines containing "secret" (any case) in `backend/samconfig.toml` | PASS: 0 |
| 64-hex strings in tracked files (excluding package-lock) | PASS: only `backend/src/lib/tokens.test.ts` and `docs/build-journal.md` (known fixtures) |
| `parameter_overrides` keys | AllowedOrigin, DynamoDbEndpoint, S3AccessKeyId, S3Endpoint, S3PublicEndpoint. ShareTokenSecret and S3SecretAccessKey are NOT present. |
| `samconfig.toml` diff | 6 insertions, 1 deletion: region us-east-1 to us-east-2, new `parameter_overrides`, `image_repositories = []`, new `[default.global.parameters]` with region. Not staged. |
| Other uncommitted files | `.kiro/specs/phase-6-polish-and-launch/tasks.md`, `backend/template.yaml`, `docs/build-journal.md`, this file, untracked `tasks.meta.json` and `frontend/amplify.jsonc` |

### B. Stack inspection

| Item | Result |
|------|--------|
| Stack status | PASS: CREATE_COMPLETE |
| Resources (9) | RestApi, Deployment, Stage `prod`, S3 Bucket, Lambda Function, 2 Lambda Permissions, IAM Role, DynamoDB Table. All CREATE_COMPLETE. |
| Outputs | ApiUrl only (shown above) |
| DynamoDB | PASS: PAY_PER_REQUEST, point-in-time recovery DISABLED |
| Bucket public access block | PASS: all four settings true |
| Bucket versioning | Not enabled |
| Lifecycle | PASS: `ExpirePendingUploads`, Enabled, prefix `uploads/pending/`, 7 days |
| Bucket CORS | PASS: 1 rule. Origins `https://floppygram.vercel.app`, `http://localhost:5173`. Methods GET, PUT, POST, DELETE, HEAD. Headers `*`. Max age 3000. |
| Lambda | nodejs24.x, arm64, 256 MB, 10 s timeout |
| Lambda env var names | ALLOWED_ORIGIN, BUCKET_NAME, DYNAMODB_ENDPOINT, NODE_OPTIONS, S3_ACCESS_KEY_ID, S3_ENDPOINT, S3_PUBLIC_ENDPOINT, S3_SECRET_ACCESS_KEY, SHARE_TOKEN_SECRET, TABLE_NAME |
| ALLOWED_ORIGIN equals `https://floppygram.vercel.app` | PASS: true |
| SHARE_TOKEN_SECRET present, length 64 | PASS: true, true |
| S3_ENDPOINT empty | PASS: true |
| Stack parameter ShareTokenSecret shows `****` | PASS: true (NoEcho masking works) |
| Log group | `/aws/lambda/floppygram-FloppygramFunction-ntRDWdoCtPnZ` does not exist yet (Lambda had not run when checked). Retention therefore not set; the default is never expire. |

### C. Public API smoke

| Request | Expected | Result |
|---------|----------|--------|
| GET `health` | 200 JSON | PASS: 200, `{"status":"ok",...,"version":"1.0.0"}` |
| GET `unknown-path` | 404 | PASS: 404 `NOT_FOUND` |
| GET `shared/disk` without Authorization | generic 404 | PASS: 404 `NOT_FOUND`, `cache-control: no-store` |
| GET `disks` without Authorization | 401 | PASS: 401 `UNAUTHORIZED` |
| OPTIONS `health`, Origin `https://floppygram.vercel.app` | allow-origin exactly that | PASS: 200, allow-origin `https://floppygram.vercel.app` |
| OPTIONS `health`, Origin `https://evil.example` | no `*`, no echo | PASS: allow-origin is `https://floppygram.vercel.app` (fixed value, not echoed, not `*`). A browser on the evil origin would block the response. |
| OPTIONS `health`, Origin `http://localhost:5173` | no `*` | PASS: allow-origin is `https://floppygram.vercel.app`. Local development against this API is blocked by design. |

Other CORS headers on all responses: allow-methods `GET,POST,PUT,DELETE,OPTIONS`, allow-headers `Content-Type,Authorization`, expose-headers `Retry-After`.

### Observations (not fixed)

- `Cache-Control` appears only on the `shared/disk` 404 (`no-store`). `health`, `unknown-path` and the `disks` 401 carry no `Cache-Control`. This is not a failure of any listed expectation. Whether error responses on authenticated routes should carry `no-store` is a question for the user.
- The API allows only the Vercel origin. The `http://localhost:5173` entry exists on the bucket only.
- The Vercel site at `https://floppygram.vercel.app` was not checked here.
- Task status is not changed. Nothing was staged or committed.

## 11.5 Frontend production environment (Vercel)

Amplify is dropped for now (Gen 3 quota is 0, request open with Support). The host is Vercel at `https://floppygram.vercel.app`.

**Created**
- `frontend/vercel.json`: one rewrite of every path to `/index.html` and a `Referrer-Policy: no-referrer` response header on every path. The `<meta name="referrer">` tag in `index.html` stays. Vercel serves existing static files before applying rewrites (documented Vercel behaviour), so assets and the favicon should still resolve. NOT yet verified on the deployed site; check after the push deploys.
- `frontend/.env.production`: `VITE_API_BASE_URL=https://c2zg7yushj.execute-api.us-east-2.amazonaws.com/prod` (public address, not a secret). No trailing slash needed: `client.ts` strips trailing slashes.

**Deleted:** `frontend/amplify.jsonc` (untracked, unused).

**Ignore rules:** `.env.production` is not ignored by the root `.gitignore`; there is no `frontend/.gitignore`. `.env.local` stays ignored (`.gitignore` line 8).

**Results in `frontend/`**
| Check | Result |
|---|---|
| `npm run typecheck` | PASS |
| `npm test` | PASS: 63 files, 574 tests |
| `npm run build` | PASS |
| `dist` contains the API address | 1 match (expected, public) |
| `dist` 64-hex strings | 0 |
| `dist` `ShareTokenSecret` | 0 |
| `dist` `X-Amz-Signature` | 0 |
| `dist` `AKIA` / `ASIA` | 0 |

**Secret-paste echo check:** user-reported PASS. Nothing appeared on screen when the real secret was pasted, and the clipboard was emptied afterwards.

**Not done:** the deployed Vercel site (rewrite, header, API calls) has not been checked. Nothing pushed.

## 13 Real-AWS and deployed-site verification (2026-12-02, us-east-2)

Method: `curl` (status codes and header names only), the chrome-devtools MCP in an isolated browser context on https://floppygram.vercel.app, and read-only boto3 calls through the AWS MCP (profile `kiro-agent`) that returned names, counts and booleans. One throwaway disk named "E2E test" with a 70-byte 1x1 PNG, a dummy letter and a link to example.com. It was deleted afterwards. No token, share link, signed URL, note text or account number is recorded here. Results are pass, fail or not run; nothing else.

### Deployed site (curl)

| Check | Result |
|---|---|
| `/` returns 200 `text/html` | Pass |
| `/d` and `/disks/abc` return 200 `text/html` | Pass |
| `/d` and `/disks/abc` bodies are byte-identical to `/` (the rewrite serves `index.html`) | Pass (same hash for all three) |
| `/favicon.svg` returns 200 `image/svg+xml` (real files are served before the rewrite) | Pass |
| `Referrer-Policy: no-referrer` response header on `/` | Pass |
| Meta referrer tag present once in `index.html` | Pass |
| API `/health` 200, `/nope` 404, `/disks` 401, `/shared/disk` 404 | Pass |
| CORS preflight with `null`, the production origin with a trailing slash, and the production origin | Pass: `access-control-allow-origin` was always exactly the production origin, never `*`, never the sent value |
| CORS preflight with `https://evil.example` and `http://localhost:5173` on the API | Pass (rerun later in the session): the header was exactly the production origin both times |

### Browser run on the deployed site (matrix rows in brackets)

| Check | Result | Notes |
|---|---|---|
| Create a disk (D1) | Pass | `POST /disks` 201. The private edit link was not shown in any snapshot. |
| Browser photo upload straight to the real bucket (V-5) | Pass | Sequence: preflight OPTIONS to S3 200, signed `PUT` to S3 200, confirm `POST` 200. The Polaroid appeared and "Uploaded ..." was announced. The S3 URL carries the usual signature query. The management token was not in any S3 URL. |
| Add a letter and a link, Save | Pass | Status went "UNSAVED CHANGES" to "SAVED". My Disks showed "3 ITEMS" and "LINK OFF". |
| Share link on, open as recipient | Pass | Recipient saw the sleeve, then the photo, letter and link. |
| Keep this on a photo | Pass in part | "Download started" announced, `POST /shared/files/<id>/download` 200, signed GET from S3 200. The `Content-Disposition: attachment` header was **not inspected** (reading it prints the signed URL). Not run. |
| Turn the link off, reload as recipient (V-12) | Pass | "This disk was taken back." |
| Turn it on again | Pass | The same link was shown again, as the dialog says. |
| Make a new link (V-11) | Pass | Confirmation dialog, then "New link made. The old link no longer works." The old link then showed "We can't find that disk." (generic, one console 404). The new link opened the disk. |
| Delete the disk (V-8, V-9, creator side) | Pass | "E2E test was deleted." |
| Old and new links answer the generic 404 after the disk is deleted | **Not run** (the links were cleared from the browser before the delete) |
| Index lag (V-10) | One sample, no retry needed | The disk was listed on My Disks and the share link opened on the first try, a few seconds after each write. One sample is not proof that lag cannot happen. |
| Creator preview, reduced motion, sleeve sound gating, keyboard and focus, 320 px and zoom, phone widths, no-Referer check | Not run on the deployed site |
| Journey scripts, signed-header enforcement (V-6), missing-key HEAD (V-7), cold and warm latency (V-14) | Not run |

### Read-only AWS checks

| Check | Result |
|---|---|
| Stack shape (V-1): 9 resources, all `CREATE_COMPLETE`, types as expected, no NAT, EC2 or EIP | Pass |
| Before the run: 0 table items, 0 objects under `uploads/` | Pass |
| After upload and confirm: 0 objects under `uploads/pending/`, 1 under `uploads/committed/` (the copy, update and delete steps worked under the Lambda's role) | Pass |
| After delete: 0 objects under `uploads/`, table holds 1 item, the identity item (`OWNER#`) | Pass. The identity item stays after the last disk is deleted. It holds only `createdAt`. |
| Log hygiene (V-15), whole Lambda log group, 118 events: `X-Amz-Signature` 0, `X-Amz-Credential` 0, `amazonaws.com/uploads` 0, `#s=` 0, `Bearer` 0, `example.com` 0, dummy letter text 0 | Pass |
| Token-shaped strings in the logs: 4 events match a 64-character hex string or a 43-character run | Explained, not a leak. All four are the `INIT_START` line the Lambda runtime prints on each cold start, which includes the runtime's own ARN hash. No application log line matched. |
| Log events with `ERROR`, `Task timed out` or `Runtime.` | 0 |

### Notes

- The browser tool printed the recipient page's address once on opening, so the share link of the throwaway disk appeared in tool output. That disk is deleted, and the link is not recorded here.
- Console: one expected 404 from the old link after "Make a new link". No other errors.
- The photo was set on the page's real file input from the page itself. The browser tool refused a local file path outside its own allowed folders, so the file chooser was not driven by hand. The app code that reads the file, requests the upload address, sends it to S3 and confirms it is the real one.
- Also checked read-only: no bucket policy exists (`NoSuchBucketPolicy`, pass), all four Block Public Access settings are true (pass), and the bucket CORS rule lists the production origin plus `http://localhost:5173` (expected until the lock-down edit, 13.13).
- Not checked: anonymous GET of a stored object returning 403 (no object was left after cleanup) and the `ShareTokenSecret` (deliberately untouched).

## 13.12 Security hardening (2026-12-02, us-east-2)

Approved by the user. Only `backend/template.yaml` changed. Nothing was built or deployed.

| Change | Old | New |
|---|---|---|
| API throttling on `FloppygramApi` | None set (API Gateway account defaults) | `MethodSettings`: `ResourcePath "/*"`, `HttpMethod "*"`, `ThrottlingRateLimit 20`, `ThrottlingBurstLimit 40`. The limit is per API, shared by all visitors, not per visitor. |
| CORS on gateway-made errors | Only Lambda responses and the OPTIONS preflight carried `Access-Control-Allow-Origin`. A throttled 429 had none, so the browser reported a network error. | `GatewayResponses` `DEFAULT_4XX` and `DEFAULT_5XX` add `Access-Control-Allow-Origin: !Sub "'${AllowedOrigin}'"` |
| Lambda logging permission | Custom statement (`logs:CreateLogGroup`, `CreateLogStream`, `PutLogEvents` on every `/aws/lambda/*` group in the account) | Removed. The role already has the managed `AWSLambdaBasicExecutionRole`. `DynamoDBCrudPolicy` and `S3CrudPolicy` unchanged. |

- `sam validate --lint --region us-east-2`: valid SAM template.
- Property names and the `ResponseParameters: Headers:` shape were checked against the AWS SAM documentation (MethodSettings is a list of CloudFormation MethodSetting; the GatewayResponses example uses `ResponseParameters` then `Headers`).
- Frontend on a 429 (read only, not changed): `frontend/src/api/client.ts` throws `ApiError(429, "UNKNOWN_ERROR", ...)` when the body has no `code`. API Gateway's body is `{"message":"Too Many Requests"}`, so the code is unknown and `messageFor` returns "Something went wrong. Try again." That is graceful. Without the CORS header the fetch would reject instead and show the `NETWORK_ERROR` text. The `Retry-After` header is read if present, but API Gateway does not send one on a throttle. Proposed, optional: map status 429 to a specific message such as "Lots of people are here right now. Try again in a moment." Not made.
- Nothing in `backend/src` depends on the 429 shape (throttling happens before the Lambda).

### Log retention
- `DescribeLogGroups` (prefix `/aws/lambda/floppygram`): one group, `/aws/lambda/floppygram-FloppygramFunction-ntRDWdoCtPnZ`, retention not set.
- `PutRetentionPolicy` (14 days, us-east-2) through the aws-mcp: succeeded on the first attempt.
- `DescribeLogGroups` afterwards: `retentionInDays` is 14.
- The template does not manage this log group, so a stack redeploy does not change it.

### Still to run by the user
1. `sam build` in `backend/`, then plain `sam deploy` (keep the existing parameter values).
2. Check a normal API call from the deployed site still works (CORS unchanged).
3. Check the stage shows the throttle (API Gateway, stage `prod`, default method throttling 20 / 40).
4. Check an error from the gateway carries the header, for example `curl -si -H "Origin: <production origin>" <api-url>/prod/` on a path that gives a gateway 4xx (a wrong method on a missing route, or a request over the limit) and look for `access-control-allow-origin`.
5. Check the function still writes logs (invoke any route, then look for a new stream in the log group).

### 13 second pass: scripts, signed-header enforcement, timing (2026-12-02, us-east-2)

Method: the three journey scripts run with `API_URL` set to the deployed API (tokens and signed URLs stay in shell variables, only PASS, FAIL and SKIP print), a throwaway Node script in `/tmp` for the signed-header and missing-key checks (statuses only, deleted its own disk), `curl` timings, read-only AWS queries, and a small browser pass at 320 px with reduced motion emulated. Nothing sensitive is recorded.

| Check | Result |
|---|---|
| `phase5-journey.sh` (sharing, published view, Keep this, off and on, regenerate, old link refused, delete) | Pass: 70 PASS, 0 FAIL |
| It includes: Keep this response is an attachment (`Content-Disposition`) on real S3 | Pass (the script printed PASS, not SKIP) |
| It includes: both links answer 404 after the disk is deleted, and the old and unknown tokens get the same body | Pass |
| `phase2-journey.sh` | Pass: 23 PASS, 0 FAIL |
| `phase3-journey.sh` (photos, notes, links, limits, 10 MB and 50 MB reservations, delete sweep) | Pass: 90 PASS, 0 FAIL. Run from a temporary copy in `/tmp` with the delete-race step skipped, because that step writes to DynamoDB Local and cannot work on AWS. The repository script was not changed. |
| Delete-race step (lease seeding) | Not applicable on AWS. Left unrun on purpose: unmodified, it would fail and leave a disk behind whose token the script then loses. |
| Forced HEAD 403 | SKIP in the script, as before (covered by unit tests) |
| V-6: signed-header enforcement. Upload URL for 1000 bytes: control upload | 200 |
| V-6: body longer than signed (2000), shorter (500), wrong `Content-Type` | All three rejected by real S3 with 403 `SignatureDoesNotMatch`. Real S3 enforces the signed headers, so `HeadObject` at confirmation is not the only size check. No change to backend code is needed. |
| V-7: confirm for a reserved upload that was never sent | 409 `UPLOAD_NOT_FOUND`. The missing-key HEAD answer is handled. |
| Confirm of my 1000-byte filler (not a real PNG) | 400 `UPLOAD_INVALID`. Expected: confirmation checks the file contents, and filler bytes are not a PNG. |
| V-14: `/health` three times | 0.17 s, 0.24 s, 0.20 s (all warm) |
| V-14: `GET /shared/disk` with an unknown token, three times | 0.17 s, 0.18 s, 0.25 s (404, all warm) |
| V-14: cold starts, from the log group (8 so far) | Init duration 218 ms to 324 ms. Handler duration median 34 ms, maximum 605 ms. A cold start is therefore well under a second. Warming before the demo is optional. I could not force a fresh cold request. |
| Table after all scripts | 6 items, all identity items (`OWNER#`), no disk or file items |
| Bucket after all scripts | 0 objects under `uploads/` |
| V-15 log hygiene, 901 events: `X-Amz-Signature` 0, `X-Amz-Credential` 0, `Bearer` 0, `#s=` 0, `example.com` 0, `ERROR` / timeout / runtime failure 0, token-shaped matches outside the runtime's `INIT_START` line 0 | Pass |
| Deployed site at 320 px with `prefers-reduced-motion: reduce`: new-disk form, My Disks, link-unavailable screen | Pass: no horizontal scroll, `document.getAnimations()` is 0 on each, no control under 24 by 24 px on My Disks (controls not counted when the screen has none shown) |
| Index lag (V-10) | Still one live sample from the browser, plus the scripts' bounded retry loops passing. No lag was seen. Not conclusive. |
| Deployed sleeve, desk and dialogs under reduced motion; sound gating; keyboard and focus; 200% zoom; the no-Referer check on outbound requests | Not run on the deployed site |

Notes:
- The six identity items are tiny records (a hash and a date). Each journey run makes its own. They can only be removed by deleting items from the table, which I did not do. They go away with the stack at teardown.
- One page in a separate browser context (`deployed-check`, the new-disk form) was already open before my run and was left alone.

### 13 lock-down redeploy (2026-12-02, us-east-2)

The user ran `sam build` and `sam deploy`. The change removed `http://localhost:5173` from the S3 CORS rule and also deployed the earlier template edits (API throttling, CORS headers on gateway errors, the narrower Lambda log permission). Results use statuses, names and counts only.

| Check | Result |
|---|---|
| Stack status | `UPDATE_COMPLETE` |
| Bucket CORS origins (V-16) | Pass: the production origin only |
| S3 preflight from `https://floppygram.vercel.app` | Pass: 200 |
| S3 preflight from `http://localhost:5173` | Pass: refused (403) |
| API preflight from localhost and `https://evil.example` | Pass: header is exactly the production origin |
| API stage throttling | Pass: rate 20, burst 40 on all methods |
| CORS header on API Gateway's own 4xx and 5xx responses | Pass: present on both default responses |
| Lambda role | Pass: `AWSLambdaBasicExecutionRole` attached (log permission) plus the two SAM policies for the table and bucket. The custom region-wide logs statement is gone. Logging still works (new log events were written after the deploy). |
| Share-token secret survived the deploy | Pass: still 64 characters (boolean check only), and `phase5-journey.sh` passed again (70 PASS, 0 FAIL), which needs working share links |
| Browser upload to the real bucket after lock-down (V-5 repeat) | Pass: S3 preflight 200, signed `PUT` 200, confirm 200, "Uploaded" announced |
| Delete of the test disk | Pass. 0 objects under `uploads/` afterwards. The table holds 8 identity items and nothing else. |
| Log hygiene after the redeploy | Pass for signed-URL parts, credential, bearer, share fragment, error and access-denied searches (0 each) and token-shaped strings outside `INIT_START` (0). The total event count was capped at 1000 by the query, so "no errors" rests on the filtered searches, not a full read. |

Not repeated after lock-down: V-3 for every hostile origin on the API (two were rerun), V-8 delete sweep with a share link in the browser (the journey script covered it), the throttling behaviour under load (the setting is confirmed, a 429 was not provoked).
