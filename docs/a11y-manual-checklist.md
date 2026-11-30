# Manual accessibility checklist (Phase 4)

**Status: not run yet.** Every box below is unchecked. Nothing here has been checked against real S3; the local stack uses MinIO, so photo upload results say nothing about the deployed bucket.

jsdom axe tests cannot judge color contrast, so Part 1 covers contrast in a real browser. Record results next to each item (pass, fail, notes) when you run it.

Run date: ____  Browser and version: ____  macOS version: ____  Tester: ____

## 0. Start the local stack

Use the commands in the README sections "Local development", "Phase 2: run and verify locally" and "Phase 3: file uploads, run and verify locally". Do not start a second copy of anything that already runs.

- [ ] Check what is running: DynamoDB Local on 8000, MinIO on 9000 and 9001, SAM Local on 3000, Vite on 5173 (for example `lsof -i :8000 -i :9000 -i :9001 -i :3000 -i :5173`).
- [ ] If DynamoDB Local is not running, start it with the README `docker run` command, then run `node scripts/create-local-table.mjs` in `backend/`. A restart wipes data, so rerun the script and expect old management tokens to stop working.
- [ ] If MinIO is not running, start it with the README `docker run` command (your own local credentials), then run `node scripts/create-local-bucket.mjs` in `backend/`.
- [ ] If SAM Local is not running, check `backend/env.json` has the MinIO keys, then run `sam build` and `sam local start-api --port 3000 --env-vars env.json` in `backend/`.
- [ ] If Vite is not running, run `npm run dev` in `frontend/`.
- [ ] Open `http://localhost:5173`. Expected: the landing page loads with no error in the console.
- [ ] Use a fresh browser profile or clear site data before section 2 so the first-disk flow starts clean.

## 1. Browser pass (Chrome or Safari DevTools, axe extension)

### 1.1 Contrast (axe or DevTools contrast)

Run axe (or inspect contrast in DevTools) on each surface. Expected: no color-contrast violations at WCAG 2.2 AA (4.5:1 normal text, 3:1 large text and UI parts).

- [ ] Landing
- [ ] My Disks (empty and with several disks)
- [ ] Look step of the creator flow
- [ ] Sleeve screen
- [ ] CRT (reading, DISK READY, NO DISK FOUND), including dim phosphor text
- [ ] Desk with contents
- [ ] Each dialog: opened letter, link/tag, photo, add or edit letter, add or edit link, unsaved-changes, delete, rename, first-disk notice
- [ ] Small mono labels using `ink/60`, `ink/70` or `paper/80` over the felt surface
- [ ] Same labels over the walnut surface
- [ ] Same labels over the slate surface
- [ ] Mustard text on felt
- [ ] Mustard focus ring against paper
- [ ] Text over the textured areas of felt, walnut and slate is checked at the lightest and darkest spots, not only at one sample point. (DevTools only samples one color, so compare against a screenshot where needed.)
- [ ] Text on Kiro purple (Kiro Edition) is white or cream. Expected: no ink text on `#8F46FF`.

### 1.2 Focus visibility

Tab through each surface. Expected: a visible focus indicator on every focusable element, never hidden behind another object or clipped.

- [ ] Landing
- [ ] My Disks (cards, search, sort, menus)
- [ ] Creator steps, including the Look step color and label options
- [ ] Sleeve ("Open it", "Skip the intro")
- [ ] Desk objects (disk, Polaroids, letters, tags, mute control)
- [ ] Every dialog

### 1.3 320 px width

Set the viewport to 320 px wide (DevTools responsive mode).

- [ ] Landing: no horizontal scroll, nothing cut off
- [ ] My Disks: no horizontal scroll
- [ ] Creator steps: no horizontal scroll, buttons reachable
- [ ] Sleeve: no horizontal scroll
- [ ] Desk: no horizontal scroll, every object still reachable and operable
- [ ] Dialogs: content readable and the close or confirm buttons reachable

### 1.4 200% text zoom

Set browser zoom to 200% at a desktop width (and repeat at 320 px if you can).

- [ ] Landing, My Disks and creator steps: text is not clipped or overlapping, no content lost
- [ ] Sleeve and desk: all objects and the mute control are still reachable
- [ ] Dialogs: scroll within the dialog if needed, buttons stay reachable

### 1.5 Reduced motion

Turn on "Reduce motion" in macOS System Settings, Accessibility, Display, then reload.

- [ ] Sleeve rise, disk slide and cursor blink do not animate (or use a non-moving version)
- [ ] "Skip the intro" is offered on the sleeve screen and works
- [ ] Desk, dialogs and the guided tour still work without the motion
- [ ] Turn the setting off again afterwards

## 2. Keyboard-only journey

Unplug or ignore the mouse and trackpad. Expected throughout: every action is reachable with Tab, Shift+Tab, Enter, Space, arrow keys and Esc, with visible focus and a logical order.

- [ ] Landing to create a disk: pick name, colors and label style, finish and save
- [ ] First-disk notice appears, can be read and dismissed by keyboard, and focus returns somewhere sensible
- [ ] My Disks: search, sort, open a disk, open the menu for rename, delete and share
- [ ] Sleeve: reach "Open it" and "Skip the intro", activate each
- [ ] Desk: Tab order goes top to bottom, left to right. Activate a Polaroid, a letter and a tag
- [ ] Opened-item dialog: focus moves into it and stays trapped, Esc closes it, focus returns to the object that opened it
- [ ] Add, edit and remove a letter
- [ ] Add, edit and remove a link
- [ ] Add a photo using the file picker (no drag and drop needed)
- [ ] Save, and trigger the unsaved-changes warning by leaving with edits, then choose each option
- [ ] Rename and delete a disk, including the confirmation dialog
- [ ] Mute and unmute

## 3. Screen reader (VoiceOver, Safari)

Turn VoiceOver on with Cmd+F5. Expected throughout: controls have clear names and roles, headings and landmarks make sense, and nothing is announced twice or left silent. Decorative copies of the disk are not read out.

### 3.1 Create a disk and first-disk notice

- [ ] Form fields have labels, required fields and errors are announced
- [ ] Color and label-style options announce their name and selected state
- [ ] After saving, the first-disk notice is announced and its content is readable
- [ ] Save status is announced (live region)

### 3.2 Sleeve, open and skip

- [ ] The sleeve screen announces what it is and who the disk is from
- [ ] "Open it" and "Skip the intro" have clear names
- [ ] After opening or skipping, focus lands somewhere sensible on the desk and the CRT status (reading, DISK READY) is announced

### 3.3 Desk objects

- [ ] Each Polaroid, letter and tag is announced as a button or link with a meaningful name (caption, letter title, link label)
- [ ] Tab order matches the visual order
- [ ] Decorative elements (disk copies, stickers, sparkles) are skipped

### 3.4 Item modal

- [ ] Opening announces the dialog and its title
- [ ] Letter text and photo alt text or caption are readable
- [ ] Focus stays inside, Esc closes, focus returns to the opening object

### 3.5 Add, edit and remove a letter or link

- [ ] Fields are labelled and validation errors are announced
- [ ] The result (added, updated, removed) is announced
- [ ] Remove asks for confirmation and the confirmation is announced

### 3.6 Photo upload with progress, retry and cancel

- [ ] File picker button has a clear name
- [ ] Progress is announced in a live region without flooding (not every percent)
- [ ] An upload error is announced as an alert and Retry is reachable
- [ ] Cancel is reachable and its result is announced
- [ ] Capacity warnings (file too large, disk full) are announced

### 3.7 Save and unsaved warnings

- [ ] Unsaved state is exposed (not by color alone)
- [ ] Save success and failure (including a stale-save 409 and "uploads still in flight") are announced
- [ ] The unsaved-changes dialog is announced with its choices

### 3.8 Rename and delete

- [x] Rename dialog and field are labelled and the new name is announced after saving (automation: accessibility tree and live-region text; not VoiceOver)
- [x] Delete confirmation names the disk and states it cannot be undone (automation: alertdialog "Throw away <name>?", "deleted for good")
- [x] The result is announced and focus lands somewhere sensible afterwards (automation: live region "<name> was deleted.", focus moved to the next card's Edit link, Rename returned focus to the Rename button)

### 3.9 Mute

- [x] The mute control announces its name and on or off state, and updates when toggled (automation: name stays "Mute sounds", `aria-pressed` toggles on Desk and Fill step; VoiceOver wording not checked)
- [ ] The setting persists after reload

## 4. Results

- [x] All failures are written down below with the surface, the step and what happened.

Failures and notes:

Task 23.5 browser smoke check (automated, chrome-devtools MCP, local stack with DynamoDB Local `-sharedDb` and MinIO). No screenshots saved. No tokens or signed URLs recorded.

Passed by automation:
- Look step: six plastics (tomato, blue, mustard, black, green, Kiro purple), no Edition group. Picking Kiro purple renames the live preview to "Floppy disk: <name>, Kiro Edition". The created Kiro purple disk shows the "KIRO EDITION" chip on the Sleeve, the Desk and My Disks.
- My Disks: search filters, Date and Name sorts differ in order, Rename (empty name shows an alert and keeps the dialog, success is announced, focus returns to Rename), Delete (alertdialog, "Keep it" has initial focus, "Delete forever" removes the card, announces it, focus moves to the next card's Edit link).
- Fill step: add letter, item list updates, Remove, Save ("Saved").
- Mute: name stays "Mute sounds" and `aria-pressed` toggles on the Desk and the Fill step. Persistence after reload not checked.
- Focus ring on the Desk, 7 stops (Mute, Save, Add photos, Remove photo, Open photo, Edit letter, plus the heading): every stop has a 3px solid mustard outline (offset 3px) plus a 2px ink box-shadow. Both are visible on the cream button faces and on felt. Real contrast not measured.
- Reduced motion: with `prefers-reduced-motion: reduce` emulated, the Sleeve has no `.rise` element and no element has a running animation. The CRT reading screen has no `.blink` element and no running animation. Without the emulation the Sleeve has one running `rise` animation, so the check can detect it.
- 320px (viewport emulation; Chrome's window minimum is 500): no horizontal scroll (`scrollWidth` 320, `clientWidth` 320) on the Sleeve, CRT, Desk and the editor Fill step.
- Console: no errors or warnings on the pages visited, apart from one unidentified 404 logged once when opening the CRT screen (probably `/favicon.ico`; not confirmed).

Failures and defects found:
1. Editor Fill step: after Save, the live region still shows "Letter removed. Recipients still see the last saved version until you save." next to "Saved". Expected: the stale message clears on Save. Likely `frontend/src/components/FillStep.tsx` or `AddNotices.tsx`/`useRemoveItem.ts`.
2. Desk has no way back to My Disks (no link other than "Skip to content"). The Look and editor steps have "← My disks". Expected: a link or button on the Desk. Likely `frontend/src/screens/Desk.tsx` or `DeskBar.tsx`.
3. A reloaded saved Desk shows an empty status (no "Saved"), while a freshly created, never-saved disk shows "May have unsaved changes". The clean state is silent. Decide whether that is intended.
4. Editor preview chip reads "SAVED" while the separate status says "Unsaved changes" after adding a letter. The preview chip only reflects the look, so it contradicts the item state.
5. Editor preview chip reads "NOT SAVED YET" and the preview name is empty while an existing disk is loading. Brief, but a screen reader can hear it.
6. Sleeve description says "red plastic" for tomato but "Kiro purple plastic" for Kiro. Copy inconsistency (lowercase "red" for tomato). Likely `frontend/src/lib/diskOptions.ts`.
7. Delete dialog copy for an empty disk reads "Its 0 items are deleted for good." Minor grammar. Likely `frontend/src/components/DeleteDialog.tsx`.

Tool notes (not app bugs): the MCP `fill` tool with an empty value clears the DOM input without a React change event, so the My Disks search stayed filtered until a real keystroke. Meta+A does not select all in this tool.

Still needs a person: contrast on textured surfaces (1.1), VoiceOver for all of section 3 (real announcements and reading order), 200% zoom and reflow, real S3, and the unchecked boxes above.

Task 25.6 browser re-check of the changed spots (automated, chrome-devtools MCP, local stack). No screenshots saved. No tokens or signed URLs recorded.

Passed by automation:
- Desk: "← My disks" link goes to My Disks with no unsaved changes; with an unsaved removal it opens the "Leave this disk?" alertdialog (Keep editing has initial focus).
- Save status: after Save the Desk shows "Saved"; a reloaded saved Desk shows "Saved Nov 30, 2026"; a never-saved disk shows "Never saved".
- Stale messages: "Letter removed…" clears after Save on both the Desk and the editor Fill step.
- Editor: chip and status agree ("Unsaved changes" after an edit, "Saved" after Save). On reload the chip showed "Loading…" and then "Saved <date>"; "Not saved yet" with an empty name was never seen (MutationObserver log).
- Copy: Sleeve says "Tomato plastic"; delete dialog says "Everything on it is deleted for good."
- Kiro Edition: no edition chip on the Sleeve, Desk or My Disks, no KIRO EDITION line on the CRT. The disk art still has the ghost sticker and a KIRO EDITION label line, and the accessible name still includes "Kiro Edition" (screen-reader-only text on My Disks). The Sleeve still prints "Kiro Edition · Handle with care" as plain text under the disk (looks like the printed sleeve stamp; confirm that is intended).
- Rename dialog (heading "Rename <name>") and Private link notice (heading "Keep your private link."): 3 focus stops each have a 3px solid outline of rgb(43, 33, 24). Notice stops: heading, Copy edit link, Remember this browser checkbox, Continue to my disk. The notice was checked in an isolated browser context so existing disks were untouched.
- Primary buttons: "Update look", "Rename" and "Continue to my disk" are rgb(168, 50, 28) with white text.
- Console: no errors or warnings on the pages visited; one 404 during a Desk Save call was not identified (likely favicon).

Notes: "Save disk" on the Desk and Fill step is ink (rgb(43, 33, 24)) with cream text, and "Delete forever" is also ink, not rgb(168, 50, 28). Both are AA. After Save on the Fill step, the earlier "Look updated…" live-region message stays beside "Saved".
