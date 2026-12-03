# Screens

Each entry gives the Magic Patterns frame, what it shows, its states (switchable with the frame's controls in Magic Patterns), and what data it needs. Frame ids are in `README.md`. Data names are from `.kiro/steering/tech-conventions.md` and `frontend/src/api/disks.ts` (`PublicDisk`).

API endpoints for files, uploads and public share access are not built yet (Phase 2 covers disk metadata only: create, list, get, update, save, delete). Where a screen needs one of those, it is marked "endpoint to be specified". Do not invent routes; follow the spec for that phase.

> **Wording: scratch pad and Publish.** Edits are stored on the creator's desk as they are made (a scratch pad). Nothing reaches the share link until the creator presses **Publish** (the old "Save disk"). User-facing copy says published, unpublished and "not published yet"; code and the API still use `save`, `savedAt` and `publishedGeneration`. The desk shows a plain note for the three states: "Scratch pad" (never published), "Unpublished changes" and "Published". Item and rename dialogs still say "Save changes" and "Save" because they store to the scratch pad.

## Flow

```
Recipient:  /d/<sharingToken>  ->  Sleeve arrival  ->  Reading the disk  ->  Desk  <->  Guided tour
                                      \-> Link unavailable (off or missing)
Creator:    Landing  ->  Editor (Look -> Fill -> Send)  ->  My disks
            My disks "Edit" -> Creator desk (straight in: no sleeve, no reading screen)
            Creator desk "Preview" -> Sleeve arrival (preview mode) -> Reading the disk -> Desk -> Back to editing
```

Route names above are suggestions. The sharing token is only ever in the recipient URL. The management token is never in a URL.

## Recipient

### Sleeve arrival
Desk surface, headline "<creator> sent you something.", the disk rising from a kraft sleeve, a primary button "Open it", a "Play sounds" checkbox, and a privacy line. The Floppygram wordmark sits top-left and links to the landing page. There is no way to skip the intro.
- Data: `creatorLabel`, `name`, `colors[0]`, `labelStyle`.
- Behavior: "Open it" or Enter or clicking the sleeve goes to Reading. This click is the user gesture that allows sound to start.
- Reduced motion: no rise animation.

### Reading the disk
A large CRT reads the disk with a boot-style log and progress bar. The drive starts empty and shows the disk once the insert sound lands (about 1.7 s in). Only then does the screen say "DISK READY." and enable the "View items" button, which opens the desk. Nothing moves on by itself. An Eject button (flat square, eject symbol only, accessible name "Eject disk") sits on the CRT, right-aligned under the drive letter and LED. It plays the eject sound and returns to the "Open it" screen, and is available from the moment the screen appears. Errors (no disk, read error) never show "View items" or Eject; they show "Back to My Disks" or "Try again".
- States: `phase` = reading | ready.
- Data: counts of photos, letters and links in the published view. The log text is generated, not stored.
- This screen is a short moment of delight. Auto-advance is not required; the button is the way forward. Under reduced motion, show the ready state immediately.
- Announce "Disk ready" via a live region.

### Recipient desk (the payoff screen)
Desk surface with: CRT at left showing disk name, item count and "DISK READY"; the disk and "From <creator>" copy; a per-item "Keep this" action in the opened item; "Guided tour" in the top bar; "Eject" returns to the sleeve screen. There is no "keep everything" action in the MVP. Photos are Polaroids, letters are lined paper, links are tags.
- States (frame controls): `contents` = full | one | empty; `desk` = felt | walnut | slate; `night` (optional); `open` = which item's modal is open.
- Empty disk: shows a dashed outline "nothing on the desk yet" and a sticky note explaining. One item: that item is centered and larger.
- Data: recipients see file items where `addedInGeneration <= publishedGeneration` and (`removedInGeneration` is null or `> publishedGeneration`). Counts and sizes use `totalPublishedSize`.
- Opened item: modal with focus trap, Esc closes, focus returns to the object. Photo shows caption and file name/size. Letter shows full text in Courier Prime with the signature in Caveat. A "Keep this" button downloads that single item (signed URL, `Content-Disposition: attachment`).
- Links open in a new tab with `rel="noopener noreferrer"`.
- **Desk layout.** The prototype positions objects with fixed pixel offsets for 4 photos, 2 letters and 2 links. The app must compute layout for any count: place objects in a grid of "zones" with deterministic jitter (seed from `fileId` so rotation and offset are stable between renders), wrap to new rows, and let the desk scroll vertically when there are many items. Keep the DOM order top-to-bottom, left-to-right so tab order matches visual order. Cap rotation at +/-6 degrees.
- Night mode: a radial overlay that dims the room and lights the area around the CRT. One boolean, no other behavior.

### Guided tour
Full-screen focus on one item at a time, with previous/next buttons, an "N of M" counter, dot progress, and Esc or "Back to the desk". Arrow keys flip.
- Data: the same published items, in a stable order (the order the creator set).
- Announce the new item on change (`aria-live="polite"` on the item container, as in the prototype).
- Disable previous on the first item and next on the last.

### Link unavailable
CRT shows "NO DISK FOUND" with a short reason, and copy explains it. States: `reason` = off | missing.
- Data: sharing disabled (`sharingEnabled` false) or token not found. Do not reveal which disks exist: use "off" only when the server returns a revoked state that is safe to disclose, otherwise show the generic "missing" copy.
- CTA: "Make your own disk".

### Mobile desk
At 390px, the desk becomes a vertical scatter: CRT and disk summary on top, photos in two staggered columns, letters stacked, links in a row. A fixed bottom bar has "Guided tour" as its only action. Rotations are reduced. The guided tour is the recommended default on phones.

## Creator

### Landing
Headline "Give someone a disk.", a "Make a disk" button, "no account, about 5 minutes", and a three-step line. The right side is a collage: Polaroids, a disk and a small CRT.
- Data: none. The collage is static.

### Disk editor (Look, Fill, Send)
Left: the live disk on the desk, always visible, plus a status card (saved state, capacity bar). Right: a paper panel with three steps.
- **Look:** disk name, "From" (creator label), "label line", plastic color (six curated colors), label style (Plain, Handwritten, Typed), Ghost Edition toggle.
- **Fill:** Add Photos / Letter / Link; choose-files text (file picker is required, drag-and-drop is optional on top); the item list with up/down/remove buttons.
- **Send:** share link with Copy, and the private edit link with a warning to keep it safe.
- Footer: Back, "Preview as recipient", "Publish".
- States (frame controls): `step`, `saveState` = unsaved | saving | saved, `capacity` = ok | near | full, `notice` = none | too-big.
- Data and rules:
  - Creator sees file items where `removedInGeneration` is null and `uploadStatus != 'pending'`. Capacity uses `totalWorkingSize` (limit 50 MB, 10 MB per file; the backend enforces these, the UI only explains them).
  - Look fields write only the draft (`name`, `creatorLabel`, `colors`, `labelStyle`). Save copies draft to published via `POST /disks/:id/save` with `expectedGeneration`.
  - Save is disabled and shows a reason while `pendingUploadCount > 0`. A 409 on save means stale (reload) or uploads in flight.
  - "Unsaved changes" is shown when the working state differs from the last saved state. The client must track this itself (any draft edit, add, remove or reorder since the last successful save). Warn before navigating away with unsaved changes.
  - File errors (too large, wrong type) are shown inline with `role="alert"`, naming the file and the limit.
  - Capacity warnings use `role="status"`: "only about N MB left" near the limit, "the disk is full" at the limit, with Add buttons disabled.
- Reordering uses up/down buttons (keyboard baseline). Drag-to-reorder is a stretch goal.
- **Upload states** (frame control `uploads` = none | in-flight | failed):
  - In flight: each file shows its name, a percent and a progress bar (`role="progressbar"` with the file name). The Save button is disabled and a status line says "N photos still uploading. Save is paused until they finish." This mirrors `pendingUploadCount > 0`.
  - Failed: the file shows a `role="alert"` row with a plain message, "Try again" and "Remove". The rest of the disk is unaffected, and a failed upload does not count toward capacity.
  - Announce start, completion and failure through a live region, not only visually.

### Creator desk
The owner's view of the disk, on the same felt desk as the recipient desk. Top bar: product name, disk name, Mute/Unmute, a status (`role="status"`: "Unsaved changes", "Saving…", "Saved") and Save. Left column: CRT (item count and "NOT SAVED" / "WRITING…" / "DISK READY" / "DISK FULL"), the 25-block capacity meter with "18.4 / 50 MB", and "Add photos", "Add letter", "Add link" (all disabled when the disk is full). The desk holds Polaroids, Letters and Tags.
- Per object: separate Edit and Remove buttons sit above the object, outside the button or link that opens it. They show on hover, on keyboard focus within the object, and always on touch devices (`hover: none`). Letters and Tags have Edit and Remove. Photos have Remove only. Accessible names include the item (for example "Remove photo: The dock, 6:40am").
- Upload cards appear first on the desk. In progress: file name, progress bar (`role="progressbar"`), percent, Cancel. Failed: red border, `role="alert"` message, "Try again" and "Remove". Save is disabled while any upload is in progress, with the reason in a status line (`pendingUploadCount > 0`).
- States (frame controls): `contents` = empty | one | eight | hundred; `capacity` = normal (18.4 MB) | near (45.2 MB, 90%) | full (50 MB); `uploads` = none | uploading | failed | both; `saveState`; `muted`; `desk`.
- Layout: a wrapping flow, not fixed positions. Rotation is deterministic per index and within -6 to +6 degrees. The desk region scrolls vertically (100 items). DOM order is the tab order.
- Rules: no taskbar, clock, "Keep this" or Share button on this screen. All small mono labels are at least 12px. Share lives on My Disks and the Send step.
- Desk layout here is the reference for the computed layout described under "Recipient desk".

### Kiro Edition
A state of the disk, not a separate screen. Frames that show a disk take an `edition` control: none | kiro (Sleeve arrival, Recipient desk, Disk editor). My Disks shows it per disk.
- **Disk:** Kiro purple plastic (`#8F46FF`). A die-cut Kiro ghost sticker overlaps the label's top-right corner, three white sparkles sit on the plastic, the label's top bar reads "KIRO EDITION", and the disk's accessible name includes the edition.
- **Sleeve arrival:** a lavender printed sleeve with a purple postage-style stamp and the line "Kiro Edition · Handle with care". An edition chip sits at the top right of the screen.
- **Recipient desk:** a larger disk, the edition chip under "From <creator>", a spare sticker beside the disk, and "KIRO EDITION" on the CRT.
- **My Disks shelf card:** an edition chip and a purple top rule on the caption card.
- **Editor, Look step:** an Edition radio group (Standard, Kiro) replaces the old Ghost checkbox. Choosing Kiro disables the plastic swatches.
- **Data:** an `edition` value is needed on the disk. Add it as a draft and published field like `colors` and `labelStyle`, or encode it in `labelStyle`. Decide before the editor is built. Until then, treat `edition` as a front-end value.
- The ghost is the official Kiro SVG (`docs/design/assets/kiro-ghost.svg`).

### Share dialog
Modal opened from "Share" on My Disks and from the Send step. Shows the share link in a read-only field with "Copy link" (a polite live region confirms "Link copied to your clipboard"), two plain-language bullets (recipients see the last saved version, no account, read-only), and a sharing switch (`role="switch"`, accessible name "Share link", state carried by `aria-checked`) next to a "Sharing is on"/"Sharing is off" heading.
- States: `sharing` = on | off, `copied`.
- When off: the link field is replaced with a message and Copy is disabled.
- Data: `sharingEnabled`. Turning off must be enforced server-side. Copy states the known limit honestly: a download that already started finishes, because signed URLs stay valid until they expire. Keep that TTL short (see `aws-security-cost.md`).
- The link contains only the sharing token. It never contains the management token.
- Modal rules: focus trap, Esc closes, focus returns to the control that opened it.

### My disks
Shelf of disks, each with a paper caption card: item count and size, status, last event, and actions Edit, Share, Rename, Delete. Header has search, sort and "New disk". A line explains that this browser keeps the private edit links.
- States: `query` filters by name; `confirm` shows the delete dialog.
- Empty shelf (`empty` control): an empty kraft sleeve, "Your shelf is empty.", a line explaining that this browser keeps the private link, and a "Make a disk" button. The same block shows "No disks match ..." when a search returns nothing.
- Delete dialog: `role="alertdialog"`, names the disk, says its items are deleted for good and the share link stops working, with "Keep it" (default focus) and "Delete forever". The backend also deletes the disk's S3 objects.
- Data: `listDisks(token)`. Status comes from `sharingEnabled` and `savedAt`.

### Rename dialog
Opened from "Rename" on a My Disks card. Same paper panel as the delete dialog (about -1 degree, hard-shadow buttons). Headline "Rename <current disk name>". One field, "Disk name", prefilled, 1 to 50 characters, with a live "n / 50" count. Hint: "Recipients see the new name after you save the disk." Buttons: "Cancel" (ghost) and "Rename" (primary).
- States (frame control `state`): default | empty | too-long | saving | server-error.
- Validation appears under the field (`role="alert"`), the underline turns dark red, and Rename is disabled while the value is invalid. Empty or whitespace only: "Enter a name for the disk." Over 50: "Names can be up to 50 characters. This one is N." The input has no `maxlength`, so a pasted long name is shown and explained instead of silently cut.
- Saving: the field is read-only, Cancel and Rename are disabled, Rename reads "Renaming...", and a status line announces it. Server error: a `role="alert"` line above the buttons, "Couldn't rename the disk. Check your connection and try again.", and Rename stays enabled for a retry.
- Data: a rename writes only `name` in the draft. The published name changes on Save, which the hint says.
- Modal rules: on open, focus the field and select its text. Esc and Cancel close it (not while saving). Focus returns to the card's Rename button.
- **Open question:** `listDisks` returns the published `name`, so after a successful rename the card would still show the old name until the disk is saved. Either show the draft name on the card with a small "not saved yet" marker (this reverses decision 3 below for this one case), or tell the user in the dialog's success state. Decide before building My Disks.

### First-disk private link notice
Shown once, in the editor's paper panel, after the first disk is created (the response that includes `managementToken`). Based on the dashed "Your private edit link" box from the Send step.
- Copy: "This link and this browser are the only way back to your disks. Anyone with the link can manage them, so keep it to yourself."
- "Copy edit link" copies the management link. The link text is never shown on screen, in logs, or in a URL. States (frame control `state`): default | copied | copy-failed | remember-on. Copied: a polite status line, "Edit link copied to your clipboard." Failed: a `role="alert"` line and the button stays available for a retry.
- "Remember this browser": checkbox, off by default. "Keeps you signed in on this computer. Leave it off on shared computers." When on, a status line reads "On for this browser."
- "Continue to my disk" is the primary action and is always enabled.
- Focus: when the notice appears, move focus to its heading (`tabIndex={-1}`). It is a `role="region"` labelled by the heading.
- **Open questions:** (1) Because the link is never displayed, a failed copy has no manual fallback. Decide whether to offer one, for example downloading the link as a text file. (2) The product has no accounts, so "signed in" may read oddly. Consider "Keeps your disks on this computer". (3) What "remember" stores (for example the management token in `localStorage` versus `sessionStorage`) is the same unspecified item as gap 6 below.

### Mobile editor
Single column at 390px. Top: a small disk and the capacity bar on the desk surface. Then the Look / Fill / Send step bar, the step content, and a fixed bottom bar with "Preview" and "Save disk". Reorder buttons, remove buttons and upload actions are at least 44px tall. Upload in-flight and failed states match the desktop editor, and Save shows "Waiting..." while uploads run.
- Frame controls: `step`, `uploads`, `saveState`.
- Preview on mobile follows the same rule as desktop (last saved version). The Preview button is disabled, with a visible reason under it, until the disk has been saved once ("Save the disk to preview it.") and while uploads are still in flight ("Finish uploads to preview.").

### Design system sheet
A visual reference of the disk colors, objects, machine, sleeve, buttons, focus, capacity, type and desk surfaces. Not a product screen.

## Design vs. spec gaps and decisions

Items the design touched that the data model or MVP scope does not support, with the decision for each. "Needs spec" means a backend or spec change must land before that screen can be built.

1. **"Keep everything" / "Keep all" / "Download all": cut (decided).** ZIP downloads are deferred. The MVP has "Keep this" per item only. The design frames no longer show the bulk button.
2. **Opened counts on My Disks: cut (decided).** Nothing records opens, and tracking views is a new feature. My Disks shows item count, size, status and last saved time only.
3. **Disk status on My Disks (decided).** Use "Shared" (`sharingEnabled` and saved), "Link off" (`sharingEnabled` false), and "Not published yet" (no `savedAt`). Do not show per-disk "Unsaved changes" in the list.
4. **Label line ("for Maya") (recommended, needs spec).** The disk has `name`, `creatorLabel`, `colors`, `labelStyle` and no field for the second label line. Recommendation: add an optional `labelLine` string to the draft and published fields (a fifth field alongside the four). Until that lands, the editor can omit the label line and the disk shows `name` only. The "Preview as Maya" button is now just "Preview", so the design no longer assumes a recipient name.
5. **Preview (recommended, needs spec).** Recipients only see published state. Recommendation: Preview shows the **last saved version** through the normal recipient flow, with a visible "Preview" banner and a way back to the editor. If the disk has unsaved changes, the banner says "Showing your last saved version. Save to include recent changes." Previewing unsaved work needs a creator-authenticated working view and is a stretch goal.
6. **Where edit links live (needs spec).** The design says "this browser keeps the private edit links", but browser storage of management tokens is not specified. Specify it in the My Disks spec (for example localStorage keyed by identity, never in a URL, never logged) before building My Disks.
7. **Taskbar, Start menu, windows.** Not in the design and removed from steering.
8. **Not designed yet:** mobile My Disks, the rename flow, mobile editor edition picker, the unsaved-changes navigation warning, and a first-run state on the landing page.
