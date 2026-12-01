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
