# Manual accessibility checklist (Phase 4)

**Status: partly checked by automation. No person has run this checklist, and no screen-reader testing is claimed.** The ticked boxes were ticked by automation only: axe, accessibility-tree, live-region and keyboard checks (sections 3.8 and 3.9, and the notes in section 4), and the Phase 6 real-browser contrast, 200% zoom emulation and focus-ring checks recorded in `docs/phase6-smoke-results.md` (sections 1.1 and 1.4). Each ticked box says "automation, not VoiceOver" or names its method. The VoiceOver pass was **not run in Phase 6, by the user's choice**. Every VoiceOver box (sections 3.1 to 3.7 and the Phase 5 section) remains unchecked, as do boxes with no recorded pass or with a deferred note. Nothing here has been checked against real S3; the local stack uses MinIO, so photo upload results say nothing about the deployed bucket.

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
- [x] My Disks (empty and with several disks) (automation, not VoiceOver: axe plus computed-ratio check, Phase 6 task 3.3; the one failure was fixed and re-measured in 3.6)
- [x] Look step of the creator flow (automation, not VoiceOver: Phase 6 task 3.3, no failures)
- [x] Sleeve screen (automation, not VoiceOver: Phase 6 task 3.3; two failures fixed and re-measured in 3.6)
- [ ] CRT (reading, DISK READY, NO DISK FOUND), including dim phosphor text
- [x] Desk with contents (automation, not VoiceOver: creator and recipient Desk, Phase 6 task 3.3, no failures)
- [ ] Each dialog: opened letter, link/tag, photo, add or edit letter, add or edit link, unsaved-changes, delete, rename, first-disk notice
- [x] Small mono labels using `ink/60`, `ink/70` or `paper/80` over the felt surface (automation, not VoiceOver: Phase 6 tasks 3.3 and 3.6; labels now `ink/80` and `paper/90`, re-measured 5.11:1 at the lightest felt pixel. The CRT footnote was not re-measured, only its class change confirmed)
- [ ] Same labels over the walnut surface
- [ ] Same labels over the slate surface
- [ ] Mustard text on felt
- [ ] Mustard focus ring against paper
- [x] Text over the textured areas of felt, walnut and slate is checked (automation, not VoiceOver: Phase 6 task 3.3 measured the lightest and darkest texture pixels; walnut and slate were a class swap on felt screens because no real screen uses them) at the lightest and darkest spots, not only at one sample point. (DevTools only samples one color, so compare against a screenshot where needed.)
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

- [x] Landing, My Disks and creator steps: text is not clipped or overlapping, no content lost (automation, not VoiceOver: Phase 6 task 3.4 emulation at 640 x 400 CSS px, device scale factor 2, not a real Cmd-plus run; My Disks and New disk form failures fixed and re-measured in 3.6)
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

---

# Phase 5: sharing and recipient experience

**Status: VoiceOver not run; two contrast boxes ticked by automation.** The VoiceOver pass was **not run in Phase 6, by the user's choice**, so every VoiceOver box below (5.1 to 5.8) remains unchecked and no screen-reader testing is claimed. The only ticked boxes are two in 5.0, ticked from the Phase 6 real-browser contrast check recorded in `docs/phase6-smoke-results.md` (automation, not VoiceOver). The wording in quotes is what the app is meant to say. If VoiceOver reads it slightly differently (for example it adds "dialog" or "button"), that is fine. Mark fail if the text is missing, wrong, read twice, or read at a confusing time.

Run date: ____  Browser (Safari or Chrome) and version: ____  macOS version: ____  Tester: ____

Setup: VoiceOver on with Cmd+F5. Use the local stack from section 0. You need one saved disk with a photo, a letter and a link, one never-saved disk, and a second browser window or private window for the recipient side. Do not paste share links or tokens into this file. Repeat the whole section once in Safari and once in Chrome, and note which one each result is for.

## 5.0 Contrast pass in a real browser (axe or DevTools)

jsdom axe cannot check color contrast, so check these in a real browser. Expected: no color-contrast violations at WCAG 2.2 AA.

- [ ] Share dialog on paper (on, off, never saved, needs a new link, Make a new link confirmation)
- [ ] Recipient Sleeve on felt, then on walnut and slate if the disk uses them
- [ ] CRT (reading, DISK READY, error), including the dim phosphor text
- [ ] Desk on felt, walnut and slate, including the hint line and small mono labels
- [ ] Opened item dialog (photo, letter, link) on paper
- [x] Link unavailable screens (missing, off, gone) (automation, not VoiceOver: Phase 6 task 3.3, axe 0 violations, lowest 5.11:1)
- [x] Preview banner and the never-saved preview screen (automation, not VoiceOver: Phase 6 task 3.3, axe 0 violations, lowest 4.62:1 and 5.84:1)
- [ ] "Keep this" and "Copy link" buttons, and their error text
- [ ] Focus ring visible on felt and on paper in each of the above

## 5.1 Sharing (creator): Share dialog

Start on My Disks or the Desk, with a saved disk.

- [ ] **Open the dialog.** Tab to the Share button ("Share <name>" on My Disks) and press Enter. Hear: the dialog name, then focus on the dialog heading. Pass/fail: [ ] pass [ ] fail
- [ ] **Link field.** Tab to the link field. Hear: its label, the link text, and that it is read-only. Pass/fail: [ ] pass [ ] fail
- [ ] **Copy link.** Activate "Copy link". Hear: "Link copied to your clipboard". Hear it once only. Pass/fail: [ ] pass [ ] fail
- [ ] **Turn sharing off.** Activate the switch. Hear: "Sharing is off". The state of the switch is also read when you land on it. Pass/fail: [ ] pass [ ] fail
- [ ] **Link field when off.** Hear: "No link while sharing is off" (or the field is skipped), and "Copy link" is announced as dimmed or unavailable. Pass/fail: [ ] pass [ ] fail
- [ ] **Turn sharing on.** Hear: "Sharing is on", and the link field and Copy link work again. Pass/fail: [ ] pass [ ] fail
- [ ] **Never-saved disk.** Open Share on the never-saved disk. Hear: the sentence that says the disk must be saved first, and the switch and Copy link announced as dimmed. Pass/fail: [ ] pass [ ] fail
- [ ] **Needs a new link.** Open Share on a disk whose link can't be shown (for example after the browser lost it). Hear: "This link can't be shown any more. Make a new link to get one you can copy." Copy link is dimmed. Pass/fail: [ ] pass [ ] fail
- [ ] **Make a new link.** Activate "Make a new link". Hear: an alert dialog with its name and text, and focus lands on a safe choice (the keep option). Pass/fail: [ ] pass [ ] fail
- [ ] **Keep this link** (or Esc). The alert dialog closes, focus returns to "Make a new link", and the link is unchanged. Pass/fail: [ ] pass [ ] fail
- [ ] **Make new link.** Confirm. The alert dialog closes, the new link is read or announced, and Copy link works. Pass/fail: [ ] pass [ ] fail
- [ ] **Copy fails.** If you can block the clipboard, activate Copy link. Hear: the error as an alert, and the link field is still reachable to copy by hand. Pass/fail: [ ] pass [ ] fail
- [ ] **Focus trap.** Tab and Shift+Tab many times. Focus stays inside the dialog and never reaches the page behind it. Pass/fail: [ ] pass [ ] fail
- [ ] **Close.** Press Esc (and then try the Close button). Focus returns to the Share button that opened it. On My Disks, if the disk no longer exists, focus goes to the next card's action. Pass/fail: [ ] pass [ ] fail
- [ ] **My Disks status.** Each card reads its status as text: "Shared", "Link off" or "Never saved". Pass/fail: [ ] pass [ ] fail

## 5.2 Arrival (recipient): sleeve

Open a real share link in a fresh private window.

- [ ] **Sleeve headline.** On load, hear the page title or h1 and who the disk is from, and a description of the disk (plastic color). Nothing is read twice. Pass/fail: [ ] pass [ ] fail
- [ ] **Open it.** Tab to it. Hear: "Open it", button. Pass/fail: [ ] pass [ ] fail
- [ ] **Skip the intro.** Tab to it. Hear: "Skip the intro", button. Activating it goes straight on to reading. Pass/fail: [ ] pass [ ] fail
- [ ] **Play sounds.** Hear the sounds choice with its name and state, and that sound only starts after "Open it". Pass/fail: [ ] pass [ ] fail
- [ ] **Tab order.** Order is headline, then the sleeve controls, with nothing skipped and no trap. Pass/fail: [ ] pass [ ] fail
- [ ] **Decorations.** The decorative disk art, stickers and sparkles are skipped. Pass/fail: [ ] pass [ ] fail
- [ ] **Reduce motion on.** With "Reduce motion" on, the sleeve does not animate and the controls read the same. Pass/fail: [ ] pass [ ] fail

## 5.3 Reading (CRT)

- [ ] **Progress bar.** While reading, hear a progress bar with a name (for example "Reading the disk"). It does not announce every percent. Pass/fail: [ ] pass [ ] fail
- [ ] **Disk ready.** When reading ends, hear "Disk ready" once. Pass/fail: [ ] pass [ ] fail
- [ ] **Open the disk.** Tab to it. Hear: "Open the disk", button. Activating it moves to the desk. Pass/fail: [ ] pass [ ] fail
- [ ] **Footnote.** The text "Nothing is installed, and nothing is saved to your computer unless you choose Keep this." is readable. Pass/fail: [ ] pass [ ] fail
- [ ] **Error state.** If reading fails (for example turn the network off before reading), hear the error as an alert and a Try again control. Pass/fail: [ ] pass [ ] fail
- [ ] **CRT decoration.** Phosphor text that duplicates the status is not read twice. Pass/fail: [ ] pass [ ] fail

## 5.4 The desk

- [ ] **Landing point.** After "Open the disk", focus and the reading position land somewhere sensible (the heading or the first object), and the disk name is read. Pass/fail: [ ] pass [ ] fail
- [ ] **Photos.** Each Polaroid is a button with a meaningful name (caption or "Photo"). Pass/fail: [ ] pass [ ] fail
- [ ] **Letters.** Each letter is a button with its title or first words as the name. Pass/fail: [ ] pass [ ] fail
- [ ] **Links.** Each tag is a link (not a button) with its label, and it opens in a new tab or says it does. Pass/fail: [ ] pass [ ] fail
- [ ] **Tab order.** Top to bottom, left to right, matching what you see. No object is skipped or read twice. Pass/fail: [ ] pass [ ] fail
- [ ] **Hint line.** The hint line on the desk is read in the page flow, and does not interrupt other speech. Pass/fail: [ ] pass [ ] fail
- [ ] **Mute sounds.** Tab to it. Hear: "Mute sounds", with a toggle or pressed state. Activate it and hear the state change, while the name stays the same. Reload and check the state kept. Pass/fail: [ ] pass [ ] fail
- [ ] **Empty disk.** On a disk with no items, hear "DISK EMPTY" or an equivalent plain sentence, and nothing broken or silent. Pass/fail: [ ] pass [ ] fail
- [ ] **Reload.** Reload on the desk. The desk comes back without asking for the link again. Pass/fail: [ ] pass [ ] fail

## 5.5 Opening an item

- [ ] **Open a photo.** Activate a Polaroid. Hear: a dialog with a name (the caption or "Photo"), and the photo's alt text or caption. Pass/fail: [ ] pass [ ] fail
- [ ] **Open a letter.** Hear: a dialog with the letter's title, and the full text readable in order. Pass/fail: [ ] pass [ ] fail
- [ ] **Focus moves in.** Focus lands inside the dialog on opening. Pass/fail: [ ] pass [ ] fail
- [ ] **Focus trap.** Tab and Shift+Tab many times. Focus stays inside and never reaches the desk behind it. The desk behind is not read. Pass/fail: [ ] pass [ ] fail
- [ ] **Esc.** Esc closes the dialog. Pass/fail: [ ] pass [ ] fail
- [ ] **Focus returns.** Focus is back on the exact photo or letter that opened it, and its name is read again. Pass/fail: [ ] pass [ ] fail
- [ ] **Close button.** The Close button has a clear name and gives the same result as Esc. Pass/fail: [ ] pass [ ] fail

## 5.6 Keeping an item

- [ ] **Keep a photo.** In an opened photo, activate "Keep this". Hear: "Download started". Heard once, and the file arrives. Pass/fail: [ ] pass [ ] fail
- [ ] **Keep a letter.** Same, with "Keep this" on a letter. Hear: "Download started". Pass/fail: [ ] pass [ ] fail
- [ ] **Copy a link.** On a tag, the action reads "Copy link" and then "Link copied". Pass/fail: [ ] pass [ ] fail
- [ ] **Keep fails.** Turn sharing off from the creator window, then Keep a photo. Hear: the failure as an alert in plain words (no status codes), and focus is not lost. Pass/fail: [ ] pass [ ] fail
- [ ] **Letter or copy fails.** If you can force a failure, hear "Couldn't save the letter. Try again." or the copy failure as an alert. Pass/fail: [ ] pass [ ] fail
- [ ] **Not repeated.** The status is not read again when you move focus away and back. Pass/fail: [ ] pass [ ] fail

## 5.7 Unavailable screen

Open a wrong token, then turn sharing off and Keep or refresh, to see each screen.

- [ ] **Alert text.** On load, hear the screen's message as an alert once, for example "We can't find that disk." plus its explanation. Pass/fail: [ ] pass [ ] fail
- [ ] **Heading focus.** Focus is on the h1, and it is read first. Pass/fail: [ ] pass [ ] fail
- [ ] **Each variant.** The missing, off and gone screens each have distinct, plain text. Pass/fail: [ ] pass [ ] fail
- [ ] **CRT text.** The CRT line (for example "NOTHING LIVES AT THIS ADDRESS.") is not read twice. Pass/fail: [ ] pass [ ] fail
- [ ] **Nothing exposed.** No token, status code or response body is read anywhere. Pass/fail: [ ] pass [ ] fail

## 5.8 Creator preview

From the editor or Desk of a saved disk, open the preview.

- [ ] **Banner.** Hear the preview banner early (before the sleeve controls), saying this is a preview of the saved disk. Pass/fail: [ ] pass [ ] fail
- [ ] **Back to editing.** Tab to it. Hear: "Back to editing", button. Activating it returns to the editor or Desk. Pass/fail: [ ] pass [ ] fail
- [ ] **Walk through.** Sleeve, reading and desk all work with the same announcements as 5.2 to 5.4. Pass/fail: [ ] pass [ ] fail
- [ ] **Keep disabled.** In an opened photo or letter, "Keep this" is announced as dimmed, and the reason "Keep this is off in preview." is read with it (the button is linked to the reason). Pass/fail: [ ] pass [ ] fail
- [ ] **Tags in preview.** The reason line is read once on the desk when links are present. Pass/fail: [ ] pass [ ] fail
- [ ] **Never-saved disk.** Open the preview on a never-saved disk. Hear: "Nothing has been saved yet, so there is nothing to preview." and a "Back to editing" button, and the banner does not repeat the button. Pass/fail: [ ] pass [ ] fail
- [ ] **No token in the address bar.** The preview address contains no management token and no share token. Pass/fail: [ ] pass [ ] fail

## 5.9 Phase 5 results

- [ ] Every failure is written below with the surface, the browser (Safari or Chrome), the step and what VoiceOver said.

Failures and notes:

