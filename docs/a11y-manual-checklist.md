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

- [ ] Rename dialog and field are labelled and the new name is announced after saving
- [ ] Delete confirmation names the disk and states it cannot be undone
- [ ] The result is announced and focus lands somewhere sensible afterwards

### 3.9 Mute

- [ ] The mute control announces its name and on or off state, and updates when toggled
- [ ] The setting persists after reload

## 4. Results

- [ ] All failures are written down below with the surface, the step and what happened.

Failures and notes:

(none recorded yet)
