# Requirements Document

## Introduction

Phase 4 builds the creator-facing Floppygram interface in `frontend/`. A creator arrives, opens a disk from a kraft sleeve, watches a small CRT read it, and lands on a warm desk where the disk's photos, letters and links lie as Polaroids, lined-paper letters and luggage tags. From there the creator can create and customize disks, manage them in "My Disks", add, edit and remove contents (with upload progress, retry and cancel), and Save explicitly. Sound effects start after the creator clicks "Open it", with a persistent mute control.

The backend from Phases 1 to 3 is finished and is consumed as it is, through `frontend/src/api/client.ts`, `disks.ts` and `files.ts`. Phase 4 changes no backend code and no `template.yaml` unless the user approves one of the Open Decisions that says so.

The visual direction is the approved "hybrid" design (`docs/design/`, `.kiro/steering/design-language.md`). The Phase 1 to 3 dev test page (`frontend/src/dev/`) is a throwaway harness. Its patterns (upload state machine, live regions, focus handling after removal) may be reused. Its markup is not.

### Scope boundary

In scope: everything in the first paragraph above, plus the capacity and error messaging for the backend codes listed in Requirement 13.

Out of scope (boundary only, not designed here):
- Phase 5: sharing links, the Share dialog, the "Send" step of the editor, read-only recipient access, revocation, recipient generation-filtered views, individual file downloads ("Keep this").
- Deployment, real-AWS verification, Cognito, time capsules and every other item on the deferred list in `product-context.md`.
- Stretch goals: draggable desk objects, animated item "spill", drag-to-insert disk, drag-to-reorder, night mode.

### Open decisions

Several choices belong to the user, not to this document. They are listed with options and a recommendation under "Open Decisions" at the end. Acceptance criteria touched by an open decision are worded so they hold under every option, or are marked "(pending Open Decision N)". No criterion picks an option.

## Glossary

- **Desk_App**: The React application in `frontend/` that this phase builds.
- **Backend**: The existing REST API (API Gateway, one Lambda, DynamoDB, private S3 bucket) consumed through the `api/` modules. A server you call over HTTP; Phase 4 does not change it.
- **Management_Token**: A long random secret that identifies a creator. The Backend stores only a hash of it. Anyone holding the token can manage all of that creator's disks. It is sent in the `Authorization: Bearer` request header and never in a URL path or query string.
- **Disk**: One virtual floppy disk as returned by the Backend (`PublicDisk`): `diskId`, `name`, `creatorLabel`, `colors`, `labelStyle`, counters and `savedAt`.
- **Working_State**: What the creator is editing now. The Backend returns the Working_State metadata (the draft) in every `PublicDisk` and the Working_State files from `GET /disks/{diskId}/files`.
- **Published_State**: What recipients will see after the last Save. The Backend does not return published metadata to the creator, only `publishedGeneration` and `savedAt`.
- **Generation**: An integer (`publishedGeneration`) that goes up by one on every Save. Save sends the Generation the client last saw (`expectedGeneration`), and the Backend refuses with `STALE_WRITE` if it has moved on. It stops one browser tab from silently overwriting another.
- **Save**: The explicit action that publishes the Working_State by calling `POST /disks/{diskId}/save`.
- **Unsaved_Changes**: Any change to the Working_State (draft metadata, add, edit, remove) since the last successful Save in this browser session. The Backend cannot report this, so the Desk_App tracks it (see Open Decision 3).
- **Desk**: The main creator screen: a desk surface with the Disk, the CRT and the disk's contents as objects.
- **CRT**: The small beige monitor with a floppy drive that speaks for the machine ("READING", "DISK READY", "NO DISK FOUND"). Phosphor green is used only here.
- **Sleeve_Screen**: The arrival screen with a kraft sleeve, the Disk rising out of it, the "Open it" button, the "Play sounds" checkbox and the "Skip the intro" link.
- **Desk_Object**: One item of Disk content on the Desk: a Polaroid (photo), a Letter (note) or a Tag (link).
- **Item_Modal**: The dialog that shows one opened Desk_Object in full.
- **Pending_Upload**: A photo for which the Backend reserved space but whose upload is not yet confirmed. While any exist, Save is refused (`pendingUploadCount > 0`).
- **Upload_URL**: A short-lived signed URL that lets the browser send a photo straight to S3 without passing through the Backend. Holding it is holding a credential: keep it in memory, never log or store it.
- **Preview_URL**: A short-lived (5 minutes) signed URL returned as `downloadUrl` on each committed photo, used to display the photo.
- **Confirmation**: The Backend step after the browser upload that checks the stored object and commits it. It uses a short claim ("lease") so two requests cannot confirm the same photo at once. A request that collides gets `CONFIRMATION_IN_PROGRESS` with a `Retry-After` header.
- **Retry_After**: The number of seconds the Backend asks the client to wait, exposed as `ApiError.retryAfterSeconds`.
- **Capacity_Meter**: The 25-block bar showing `totalWorkingSize` against 50 MB.
- **Live_Region**: An element a screen reader announces when its text changes. `role="status"` is polite, `role="alert"` interrupts.
- **Reduced_Motion**: The `prefers-reduced-motion: reduce` browser setting.
- **Design_Tokens**: The colors, fonts, desk surfaces and motion defined in `docs/design/tokens.css`.
- **Mute_Preference**: The creator's persistent sound on/off choice.
- **Sound_Engine**: The Desk_App module that plays sound effects and honors the Mute_Preference.
- **Kiro_Edition**: The one special Disk edition. It replaces the earlier Ghost Edition. A Disk is a Kiro_Edition Disk exactly when its plastic is Kiro purple (`#8F46FF`), one of the six curated plastics; there is no separate Edition choice. Choosing that plastic turns on the Kiro treatment: the die-cut Kiro ghost sticker over the label corner, sparkles, a "KIRO EDITION" label line, and a lavender printed sleeve with a stamp. There is no edition chip, no spare sticker beside the Desk disk and no CRT edition line (user decision, Conflicts and Findings 19). The ghost is the official artwork file `docs/design/assets/kiro-ghost.svg`. Any other plastic gives a plain Disk.
- **Edition_Chip** (removed): The small badge that earlier drafts showed on the Sleeve_Screen, Desk and My Disks. It is no longer shown anywhere (see Conflicts and Findings 19). The term stays only so that older references resolve.

## Requirements

### Requirement 1: Application shell and navigation

**User Story:** As a creator, I want clear screens and a predictable way to move between them, so that I always know where I am and can get back to my disks.

#### Acceptance Criteria

1. THE Desk_App SHALL provide these screens: Landing, Disk Editor (Look and Fill steps), Sleeve_Screen, CRT reading screen, Desk, and My Disks.
2. THE Desk_App SHALL give every screen exactly one `h1`, a `main` landmark, and a document title that names the screen.
3. THE Desk_App SHALL provide a "Skip to content" link as the first focusable element on every screen.
4. WHEN the creator navigates between screens, THE Desk_App SHALL move keyboard focus to the new screen's `h1` or first meaningful control and announce the new screen name to assistive technology.
5. THE Desk_App SHALL make every screen reachable and operable with the keyboard alone, in a visual top-to-bottom, left-to-right tab order.
6. WHEN the browser Back button is used, THE Desk_App SHALL return to the previous screen without losing Unsaved_Changes silently (see Requirement 12).
7. THE Desk_App SHALL support direct entry by URL to My Disks and to a specific Disk's Desk (route shape pending Open Decision 1).
8. THE Desk_App SHALL remove the Phase 1 to 3 dev test page from the creator-facing build while leaving it available under `import.meta.env.DEV` for development.
9. THE Desk SHALL provide a visible, keyboard-reachable link or button back to My Disks (subject to the leave guard of Requirement 12.7).

### Requirement 2: Management token handling

**User Story:** As a creator, I want my private access kept safe and understandable, so that I can come back to my disks without an account and without exposing them.

#### Acceptance Criteria

1. THE Desk_App SHALL send the Management_Token only in the `Authorization: Bearer` header through the existing `request()` helper.
2. THE Desk_App SHALL keep the Management_Token out of every URL path and query string, every console message, every error message shown to the creator, and every analytics or telemetry call.
3. WHEN the first `createDisk` call without a token succeeds and returns `managementToken`, THE Desk_App SHALL keep the token for later requests and tell the creator, in plain words, that the private link or this browser is the only way back to their disks and that anyone holding it can manage them.
4. WHEN a `createDisk` call is made with an existing token, THE Desk_App SHALL send that token so the new Disk joins the same identity.
5. IF the Backend returns 401 `UNAUTHORIZED` for a request, THEN THE Desk_App SHALL tell the creator in a `role="alert"` message that this browser no longer has valid access and offer a way to return to the Landing screen.
6. WHEN there is no Management_Token available and the creator opens a screen that needs one, THE Desk_App SHALL show the Landing screen with an explanation instead of an error.
7. WHERE the creator chooses to forget this browser's access, THE Desk_App SHALL remove the Management_Token from wherever Open Decision 1 stores it and return to the Landing screen.
8. WHERE the Management_Token is stored in the URL fragment, THE Desk_App SHALL remove it from the visible address bar after reading it (pending Open Decision 1).
9. THE Desk_App SHALL satisfy criteria 1 to 7 under every option listed in Open Decision 1.

### Requirement 3: Sleeve arrival screen

**User Story:** As a creator opening a disk, I want an arrival moment that feels like handling a physical disk, so that the product feels personal and not like a file manager.

#### Acceptance Criteria

1. WHEN the creator chooses to open a Disk from My Disks or after creating a Disk, THE Desk_App SHALL show the Sleeve_Screen with the Disk's `name`, `creatorLabel`, first color and label style.
2. THE Sleeve_Screen SHALL contain a primary button labelled "Open it", a "Play sounds" checkbox, a "Skip the intro" link-styled control, and a one-line privacy statement.
3. WHEN the creator activates "Open it", presses Enter on the Sleeve_Screen, or clicks the sleeve, THE Desk_App SHALL show the CRT reading screen.
4. WHEN the creator activates "Skip the intro", THE Desk_App SHALL go straight to the Desk and still apply the creator's "Play sounds" choice.
5. WHILE Reduced_Motion is set, THE Sleeve_Screen SHALL show the Disk already risen with no animation.
6. THE Sleeve_Screen SHALL treat the click on "Open it" or "Skip the intro" as the user gesture that initializes the Sound_Engine (Requirement 14).
7. THE Sleeve_Screen SHALL render the decorative disk and sleeve artwork with `aria-hidden="true"` and give the screen one accessible description of the disk by name.
8. THE Sleeve_Screen SHALL use creator-appropriate headline copy that names the disk, and not the recipient-phrased headline "<creator> sent you something." (pending Open Decision 2 for any "preview as recipient" framing).
9. THE Sleeve_Screen SHALL use only warm, plain wording and not "Pull it out" or other physical verbs that read as innuendo.
10. WHERE the Disk is a Kiro_Edition Disk, THE Sleeve_Screen SHALL show a lavender printed sleeve with a stamp and NO Edition_Chip, and SHALL include the edition name in the screen's accessible description of the disk.

### Requirement 4: CRT and floppy-drive system moments

**User Story:** As a creator, I want the small monitor to report what the machine is doing, so that loading and errors feel part of the world.

#### Acceptance Criteria

1. WHEN the CRT reading screen opens, THE Desk_App SHALL fetch the Disk and its Working_State files and show a boot-style log with a progress bar while the data loads.
2. WHEN the data has loaded, THE CRT SHALL show "DISK READY." and THE Desk_App SHALL enable an "Open the disk" button that leads to the Desk.
3. WHEN the CRT shows "DISK READY.", THE Desk_App SHALL announce "Disk ready" through a `role="status"` Live_Region.
4. WHILE Reduced_Motion is set, THE CRT reading screen SHALL show the ready state immediately with no typing, progress animation or cursor blink.
5. IF the Disk fetch returns 404 `NOT_FOUND`, THEN THE CRT SHALL show "NO DISK FOUND" with a short plain-language reason and a link back to My Disks.
6. IF the fetch fails for any other reason, THEN THE CRT SHALL show a retryable error with a "Try again" button and move focus to it.
7. THE CRT SHALL display only system text generated by the Desk_App (counts, status, fixed phrases) and not user-supplied content such as note text, link labels or file names.
8. THE CRT SHALL be the only place that uses phosphor green and the VT323 font.
9. THE Desk_App SHALL render CRT decoration (scanlines, glow, drive slot, LED) so that none of it is exposed to assistive technology.

### Requirement 5: The Desk and its objects

**User Story:** As a creator, I want to see my disk's contents laid out on a desk as photos, letters and tags, so that I can see what I am giving.

#### Acceptance Criteria

1. THE Desk SHALL show the Disk, the CRT (disk name, item count, status), a top bar, and the disk's Working_State files as Desk_Objects on a desk surface (felt by default).
2. THE Desk_App SHALL render each photo as a Polaroid, each note as a lined-paper Letter, and each link as a luggage Tag, and SHALL NOT render contents as rows in a list or as generic cards.
3. THE Desk_App SHALL build the Desk from `GET /disks/{diskId}/files`, using only `files` (committed, not removed) for Desk_Objects and `pendingUploads` for Pending_Upload items (Requirement 11).
4. THE Desk_App SHALL compute Desk_Object placement for any item count from 0 to 100, using a grid of zones with jitter derived deterministically from `fileId`, so that rotation and offset are the same on every render.
5. THE Desk_App SHALL limit the rotation of Desk_Objects to between -6 and +6 degrees.
6. WHEN the Desk holds more objects than fit the viewport, THE Desk SHALL scroll vertically.
7. THE Desk_App SHALL keep the DOM order of Desk_Objects equal to their visual order, top to bottom and left to right, so tab order matches what the creator sees.
8. THE Desk_App SHALL order Desk_Objects by a rule that is stable across reloads (pending Open Decision 6, because the Backend does not return a creation or user-set order).
9. WHEN the Disk has zero files, THE Desk SHALL show a dashed outline reading "nothing on the desk yet" and a sticky note that points the creator to the add actions.
10. WHEN the Disk has exactly one file, THE Desk SHALL center that object and show it larger.
11. WHEN the Disk has the maximum 100 active items, THE Desk SHALL remain usable and keep tab order correct.
12. THE Desk_App SHALL show the Disk using the curated color and label style chosen in the Look step (a Kiro purple plastic shows the Kiro treatment) (storage resolved in Open Decision 8).
13. THE Desk_App SHALL show photo Desk_Objects from the Preview_URL supplied with each photo, with `object-cover` cropping and the file name as the caption in the Caveat font.
14. WHERE the Disk is a Kiro_Edition Disk, THE Desk SHALL show the Disk with its ghost sticker, sparkles and label line only, and SHALL NOT show an Edition_Chip, a spare sticker beside the Disk, or a "KIRO EDITION" line on the CRT.
15. THE Desk_App SHALL include the edition name in the accessible name of the Disk on every screen where the Disk is not `aria-hidden`.
16. WHEN a saved Disk is loaded and nothing has changed in this session, THE Desk SHALL show "Saved <date>" from `savedAt`, or "Never saved" when `savedAt` is absent, and SHALL NOT show a blank status.

### Requirement 6: Desk objects are accessible controls

**User Story:** As a creator using a keyboard or screen reader, I want every object on the desk to be a real control with a name, so that I can open and manage my contents.

#### Acceptance Criteria

1. THE Desk_App SHALL render each Polaroid and each Letter as a `button` with an accessible name that states the kind and the file name, note title (first line) or link label.
2. THE Desk_App SHALL render each Tag as an `a` element with an accessible name that includes the link label and the host, SHALL show the host and never the full URL on the Tag, and SHALL open it in a new tab with `rel="noopener noreferrer"`.
3. THE Desk_App SHALL give every photo an `alt` that equals the file name unless the Polaroid is the content of a labelled button, in which case the name moves to the button.
4. THE Desk_App SHALL render decorative copies of the Disk, tape, shadows and sticky-note decoration with `aria-hidden="true"`.
5. THE Desk_App SHALL show a visible focus ring (3px mustard, from the Design_Tokens) on every Desk_Object and every other interactive control.
6. WHEN a creator's pointer hovers a Desk_Object, THE Desk_App SHALL expose the same actions available on keyboard focus.

### Requirement 7: Opened-item modal

**User Story:** As a creator, I want to open a photo, letter or link to read or edit it in full, so that I can check what I have added.

#### Acceptance Criteria

1. WHEN the creator activates a Polaroid or a Letter, THE Desk_App SHALL open the Item_Modal for that item.
2. THE Item_Modal SHALL have `role="dialog"`, `aria-modal="true"` and an accessible name.
3. WHILE the Item_Modal is open, THE Desk_App SHALL keep keyboard focus inside the Item_Modal and make the rest of the page inert to assistive technology.
4. WHEN the creator presses Esc or activates the close button, THE Desk_App SHALL close the Item_Modal and return focus to the Desk_Object that opened it.
5. WHEN the Item_Modal opens, THE Desk_App SHALL move focus to the dialog's first meaningful control.
6. THE Item_Modal SHALL show a photo with its caption, file name and size, and SHALL show a letter in full in Courier Prime with any signature in Caveat.
7. THE Desk_App SHALL render a Letter's text as plain text and SHALL NOT interpret it as HTML or Markdown.
8. THE Desk_App SHALL limit the rotation of the Item_Modal to 1 degree or less.
9. THE Item_Modal SHALL offer "Edit" for notes and links and "Remove" for every type, using the flows in Requirement 10.
10. WHILE Reduced_Motion is set, THE Item_Modal SHALL open and close without animation.
11. IF the opened item is removed or replaced by an edit while the modal is open, THEN THE Desk_App SHALL close the modal and move focus to the next Desk_Object, or to the add controls when none remains.

### Requirement 8: Disk creation and customization

**User Story:** As a creator, I want to make a disk and choose how it looks, so that it feels like a gift for one person.

#### Acceptance Criteria

1. WHEN the creator activates "Make a disk" (Landing) or "New disk" (My Disks), THE Desk_App SHALL show the Disk Editor with the Look step.
2. THE Look step SHALL provide a disk name field (1 to 50 characters after trimming), a "From" field (0 to 50 characters after trimming), six curated plastic colors (Tomato, Blue, Mustard, Black, Green and Kiro purple), and four label styles. The Look step SHALL NOT include an Edition radio group or any other separate edition control.
3. THE Desk_App SHALL offer plastic colors and label styles only from the curated sets and SHALL NOT accept free color input.
4. THE Desk_App SHALL map each curated choice to a value the Backend accepts (`ALLOWED_COLORS`, `ALLOWED_LABEL_STYLES` in `backend/src/lib/diskOptions.ts`), with the mapping pending Open Decision 7.
5. THE Look step SHALL show the live Disk next to the form, updating as the creator types or chooses.
6. WHEN the creator submits the Look step, THE Desk_App SHALL call `createDisk` for a new Disk or `updateDisk` for an existing one.
7. IF validation fails on the client or the Backend returns 400 `VALIDATION_ERROR`, THEN THE Desk_App SHALL show an inline message tied to the field with `aria-describedby`, announce it in a `role="alert"` region, and keep the creator's input.
8. IF the Backend returns 409 `DISK_LIMIT_REACHED` (50 disks per identity), THEN THE Desk_App SHALL tell the creator they have reached the limit and link to My Disks.
9. WHEN `createDisk` succeeds, THE Desk_App SHALL show the Sleeve_Screen for the new Disk, which has no files yet.
10. THE Desk_App SHALL show the Disk's first color on the live Disk and truncate a long name so it stays inside the label (about 12 characters visible at the label size).
11. WHERE the optional `labelLine` field is not available, THE Desk_App SHALL omit the label line and show `name` only (pending Open Decision 9).
12. THE Look step SHALL display "Saved" or "Not saved yet" state clearly, and state in plain words that changes to name and look reach recipients only after Save.
13. THE Desk_App SHALL set the first Disk's label text in the font assigned by the chosen label style, and SHALL set paragraphs only in Courier Prime or Fraunces, never in Caveat.
14. THE Desk_App SHALL NOT disable any plastic color swatch, and WHEN the creator chooses the Kiro purple swatch, THE Desk_App SHALL show the live Disk in Kiro purple (`#8F46FF`) with the ghost sticker, sparkles and "KIRO EDITION" label line.
15. THE Desk_App SHALL write the Kiro purple plastic to the Backend as the color word `pumpkin` (the word formerly used for Grape), SHALL read any Disk whose stored `colors` array contains `ghost-white`, including Disks created as Ghost Edition earlier, as Kiro purple, and SHALL derive Kiro_Edition from the plastic without storing it separately (Open Decision 8).
16. THE Desk_App SHALL set text on the Kiro purple plastic in white or cream and SHALL NOT set ink-colored text on Kiro purple.
17. WHILE an existing Disk is loading, THE Disk Editor preview SHALL show a loading state and SHALL NOT show placeholder text such as "NOT SAVED YET" or an empty name.
18. THE Desk_App SHALL describe each plastic in accessible text (Sleeve_Screen, Desk, My Disks, Disk name) with the same name as its swatch, for example "Tomato plastic" and "Kiro purple plastic", and never with a colour word such as "red".

### Requirement 9: My Disks management

**User Story:** As a creator, I want a shelf of all my disks with search, sort, rename and delete, so that I can find and manage them.

#### Acceptance Criteria

1. WHEN My Disks opens, THE Desk_App SHALL call `listDisks` and show each Disk on a shelf with a paper caption card containing name, item count (`activeItemCount`), size (`totalWorkingSize`), status, and last saved time (`savedAt`).
2. THE Desk_App SHALL show status as "Never saved" when `savedAt` is absent and "Saved" with the date otherwise, and SHALL NOT show sharing statuses such as "Shared" or "Link off" in this phase.
3. THE Desk_App SHALL provide a search field that filters the shelf by Disk name, ignoring letter case, as the creator types.
4. THE Desk_App SHALL provide sorting by name and by date, with a visible indication of the active sort.
5. WHEN the creator activates "Edit" on a Disk, THE Desk_App SHALL open that Disk via the Sleeve_Screen.
6. WHEN the creator activates "Rename", THE Desk_App SHALL open a dialog with the current name, validate 1 to 50 characters, and call `updateDisk` with the other three fields unchanged.
7. WHEN a rename succeeds, THE Desk_App SHALL announce the result and say that the new name reaches recipients after Save.
8. WHEN the creator activates "Delete", THE Desk_App SHALL open a `role="alertdialog"` that names the Disk, says everything on it is deleted for good (wording that reads correctly for 0, 1 or many items), and offers "Keep it" (default focus) and "Delete forever".
9. WHEN the creator confirms deletion, THE Desk_App SHALL call `deleteDisk` and remove the card on success, announce the result, and move focus to the next card or to "New disk".
10. IF `deleteDisk` returns 409 `OPERATION_IN_PROGRESS`, THEN THE Desk_App SHALL keep the dialog open in a "Still deleting" state, show that a delete is in progress, and call `deleteDisk` again after the number of seconds in Retry_After, up to a bounded number of attempts, then offer a manual "Try again" button.
11. IF `deleteDisk` returns 404 `NOT_FOUND` after a delete was started, THEN THE Desk_App SHALL treat the Disk as deleted.
12. WHEN the shelf is empty, THE Desk_App SHALL show an empty kraft sleeve, "Your shelf is empty.", a line explaining this browser keeps access, and a "Make a disk" button.
13. WHEN a search returns no Disks, THE Desk_App SHALL show a "No disks match" message that includes the search text.
14. THE Desk_App SHALL show a line explaining the access model stated in Requirement 2.3.
15. WHILE `listDisks` is loading, THE Desk_App SHALL show a loading state announced through a `role="status"` Live_Region.
16. THE Desk_App SHALL display Disk counts and sizes exactly as returned by the Backend and SHALL NOT call the file listing for every Disk to compute them.
17. WHERE a Disk is a Kiro_Edition Disk, THE Desk_App SHALL show its edition on that Disk's shelf entry through the Disk art only (no Edition_Chip), and SHALL include the edition name in the Disk's accessible name.

### Requirement 10: Editing contents (add, edit, remove)

**User Story:** As a creator, I want to add photos, letters and links, change them, and take them away, so that the disk holds what I mean to give.

#### Acceptance Criteria

1. THE Desk SHALL provide "Add photos", "Add letter" and "Add link" controls.
2. THE "Add photos" control SHALL be a file picker with a visible label that accepts JPEG, PNG and WebP, and THE Desk_App SHALL allow multiple selection.
3. WHERE drag and drop onto the Desk is provided, THE Desk_App SHALL treat it as an addition to the file picker and never as the only way to add photos.
4. WHEN the creator adds a letter, THE Desk_App SHALL open a form with a text area (1 to 10,000 characters after trimming) and call `addNote`.
5. WHEN the creator adds a link, THE Desk_App SHALL open a form with a URL field (valid `http` or `https`, at most 2,048 characters) and a label field (1 to 100 characters after trimming) and call `addLink`.
6. WHEN the creator edits a letter or link, THE Desk_App SHALL call `editFile` and replace the old object with the returned file, which has a new `fileId`.
7. WHEN the creator activates "Remove" on a Desk_Object, THE Desk_App SHALL call `removeFile`, remove the object from the Desk, announce the removal, and move focus to the next Desk_Object or to the add controls.
8. THE Desk_App SHALL tell the creator, where a removal or edit happens, that the earlier saved version stays visible to recipients until the next Save.
9. THE Desk_App SHALL validate photo type (by MIME type and extension), size (1 byte to 10 MB) and, for notes and links, the bounds in criteria 4 and 5 before sending, and SHALL treat the Backend's answer as authoritative when the two disagree.
10. WHEN a selected file fails client validation, THE Desk_App SHALL show an inline `role="alert"` message that names the file and the limit and SHALL NOT call `requestUpload`.
11. IF the file name's extension and its MIME type disagree, or the type is not JPEG, PNG or WebP, THEN THE Desk_App SHALL show the `UNSUPPORTED_FILE_TYPE` message of Requirement 13.
12. THE Desk_App SHALL show the limits (50 MB per disk, 10 MB per file, 100 items, JPEG, PNG, WebP) in plain text near the add controls.
13. THE Desk_App SHALL order items according to Open Decision 6 and SHALL provide reorder controls only if Open Decision 6 selects an option that includes them.

### Requirement 11: Photo upload flow

**User Story:** As a creator, I want to see my photos upload, and retry or cancel when something goes wrong, so that a bad connection does not ruin the disk.

#### Acceptance Criteria

1. WHEN the creator selects a photo that passes client validation, THE Desk_App SHALL call `requestUpload`, send the file to the returned Upload_URL with `uploadToUrl`, and then call `confirmUpload`.
2. WHILE a photo is transferring, THE Desk_App SHALL show its file name and percent, and a `role="progressbar"` with `aria-valuenow` and an accessible name that includes the file name.
3. WHEN an upload starts, completes or fails, THE Desk_App SHALL announce it through a Live_Region (failures through `role="alert"`).
4. THE Desk_App SHALL keep every Upload_URL only in memory for the duration of the transfer and SHALL NOT log, persist or display it.
5. THE Desk_App SHALL send no `Authorization` header to the Upload_URL (this is already the behavior of `uploadToUrl`).
6. WHILE any Pending_Upload exists, THE Desk_App SHALL disable "Save disk" and show "N photos still uploading. Save is paused until they finish."
7. IF the transfer or Confirmation fails, THEN THE Desk_App SHALL show a `role="alert"` row naming the file, with a "Try again" button (which calls `retryUpload` for a new Upload_URL and repeats the transfer) and a "Remove" button (which calls `cancelUpload`).
8. WHEN `confirmUpload` returns 409 `CONFIRMATION_IN_PROGRESS`, THE Desk_App SHALL wait for Retry_After seconds and call `confirmUpload` again, up to a bounded number of attempts, then show the retry row.
9. WHEN `confirmUpload` returns 409 `UPLOAD_NOT_FOUND`, THE Desk_App SHALL treat the file as not received and offer "Try again" through `retryUpload`.
10. WHEN `confirmUpload` returns 400 `UPLOAD_INVALID`, THE Desk_App SHALL tell the creator the file did not match its type or size, remove the Pending_Upload row (the Backend has released the reservation), and not offer "Try again" with the same file unchanged.
11. WHEN `cancelUpload` returns 409 `ALREADY_COMMITTED`, THE Desk_App SHALL refresh the file list and show the photo as uploaded.
12. WHEN `cancelUpload` returns 409 `CONFIRMATION_IN_PROGRESS`, THE Desk_App SHALL tell the creator the upload is finishing and retry the cancel after Retry_After seconds, up to a bounded number of attempts.
13. WHEN the Desk loads and `pendingUploads` is not empty (for example after a reload mid-upload), THE Desk_App SHALL show each as a Pending_Upload row with "Try again" and "Remove", because the browser has lost the file bytes.
14. THE Desk_App SHALL keep a failed upload from affecting other files, and SHALL NOT count a failed upload toward the capacity shown.
15. WHEN an upload commits, THE Desk_App SHALL refresh the file list to obtain its Preview_URL and show the new Polaroid, and move focus to it only when the creator has not moved focus elsewhere since the upload began.
16. WHEN the creator leaves the screen while uploads are in progress, THE Desk_App SHALL warn that the uploads will not finish (Requirement 12).
17. THE Desk_App SHALL run uploads with a bounded number in parallel (pending Open Decision 3 for the exact bound).
18. THE Desk_App SHALL satisfy criteria 1 to 17 without a change to the Backend.

### Requirement 12: Explicit Save, unsaved changes and destructive prompts

**User Story:** As a creator, I want Save to be deliberate and to be warned before I lose work, so that nothing reaches the recipient by accident.

#### Acceptance Criteria

1. THE Desk SHALL provide a "Save disk" button and a status area announced through a `role="status"` Live_Region.
2. WHEN the creator activates "Save disk", THE Desk_App SHALL call `saveDisk` with the Generation it last received.
3. WHILE the Save request is running, THE Desk_App SHALL show "Saving" and disable the button.
4. WHEN Save succeeds, THE Desk_App SHALL store the returned Disk (new Generation and `savedAt`), clear Unsaved_Changes, and announce "Saved".
5. WHILE Unsaved_Changes exist, THE Desk_App SHALL show an "Unsaved changes" indicator that is visible as text and not by color alone.
6. WHILE Unsaved_Changes exist and the creator tries to close or reload the tab, THE Desk_App SHALL show the browser's standard leave warning.
7. WHILE Unsaved_Changes exist and the creator tries to navigate inside the Desk_App (including the browser Back button), THE Desk_App SHALL show a confirmation dialog with "Keep editing" (default focus), "Save and leave" and "Leave without saving".
8. WHERE the Disk has Pending_Uploads, THE Desk_App SHALL list them in the leave warning and SHALL disable "Save and leave" until they finish.
9. IF `saveDisk` returns 409 `STALE_WRITE`, THEN THE Desk_App SHALL tell the creator in a `role="alert"` message that the disk was changed elsewhere, stop sending further edits for that Disk, and offer "Reload disk", which refetches the Disk and its files.
10. IF `saveDisk` returns 409 `UPLOADS_IN_FLIGHT`, THEN THE Desk_App SHALL show the uploading message of Requirement 11.6 and refresh the file list.
11. WHEN Save succeeds with no Unsaved_Changes at all, THE Desk_App SHALL still succeed and announce "Saved" (Save is allowed at any time).
12. THE Desk_App SHALL require confirmation through a dialog before every destructive action: deleting a Disk (Requirement 9.8) and leaving with Unsaved_Changes (criterion 7).
13. THE Desk_App SHALL satisfy criteria 5 to 8 under every option in Open Decision 3, including its choice of how Unsaved_Changes are detected after a reload.
14. THE Desk_App SHALL carry out the Save through one request and never call the Backend to publish individual files.
15. WHEN the creator starts the next action or Save succeeds, THE Desk_App SHALL clear earlier live messages such as "Letter removed…" so a stale message is not shown or re-announced.
16. THE Disk Editor preview SHALL show exactly one save state at a time, consistent with the Unsaved_Changes indicator (never "SAVED" while "Unsaved changes" is shown).

### Requirement 13: Capacity and error messaging

**User Story:** As a creator, I want plain explanations when something is full, too big or went wrong, so that I know what to do next.

#### Acceptance Criteria

1. THE Desk SHALL show a Capacity_Meter with `role="progressbar"`, `aria-valuemin`, `aria-valuemax` and an `aria-valuetext` that states used and total megabytes, driven by `totalWorkingSize` against 50 MB.
2. WHEN `totalWorkingSize` reaches 70% of capacity, THE Capacity_Meter SHALL turn mustard, and at 90% turn tomato and show "almost full".
3. WHEN less than about 10% of capacity remains, THE Desk_App SHALL announce "only about N MB left" through a `role="status"` Live_Region, and WHEN the disk is full THE Desk_App SHALL announce "the disk is full" and disable the "Add photos" control.
4. WHEN `activeItemCount` reaches 100, THE Desk_App SHALL announce the item limit and disable all add controls.
5. IF the Backend returns 409 `DISK_FULL`, THEN THE Desk_App SHALL show a `role="alert"` message that the photo would not fit, name the file and say how much room remains, and keep the rest of the Desk usable.
6. IF the Backend returns 409 `ITEM_LIMIT_REACHED`, THEN THE Desk_App SHALL show a `role="alert"` message that the disk holds at most 100 items and suggest removing something.
7. IF the Backend returns 400 `FILE_TOO_LARGE`, THEN THE Desk_App SHALL show a `role="alert"` message that names the file and the 10 MB limit.
8. IF the Backend returns 400 `UNSUPPORTED_FILE_TYPE`, THEN THE Desk_App SHALL show a `role="alert"` message that names the file and says only JPEG, PNG and WebP photos are accepted.
9. IF the Backend returns 400 `UPLOAD_INVALID`, THEN THE Desk_App SHALL show the message in Requirement 11.10.
10. IF the Backend returns 409 `STALE_WRITE` on an add, edit or remove, THEN THE Desk_App SHALL show the message and "Reload disk" action of Requirement 12.9.
11. IF the Backend returns 409 `CONFIRMATION_IN_PROGRESS` or 409 `OPERATION_IN_PROGRESS`, THEN THE Desk_App SHALL show a polite `role="status"` message that the step is still finishing, honor Retry_After, and not present it as a failure until the bounded attempts run out.
12. IF the Backend returns 409 `ALREADY_COMMITTED` or 409 `UPLOAD_NOT_FOUND`, THEN THE Desk_App SHALL follow Requirement 11.11 and 11.9.
13. IF the Backend returns 404 `NOT_FOUND` for a Disk or file the Desk_App was showing, THEN THE Desk_App SHALL tell the creator it is no longer there and offer to return to My Disks, or refresh the list for a file.
14. IF a request fails because the network is unreachable, or returns 500 `INTERNAL_ERROR` or an unknown code, THEN THE Desk_App SHALL show a generic retryable message and SHALL NOT show raw status codes, stack traces or response bodies.
15. THE Desk_App SHALL show each message beside the control or file it concerns and in one Live_Region, move focus to the message only when the creator's action cannot continue without it, and keep every error visible until the creator dismisses it or the situation changes.
16. THE Desk_App SHALL keep a single mapping from Backend `code` to message, so each code has one wording across all screens.

### Requirement 14: Sound effects

**User Story:** As a creator, I want a few small sounds that add to the feeling, with a mute I can always reach, so that sound is a pleasure and never a surprise.

#### Acceptance Criteria

1. THE Sound_Engine SHALL initialize only after the creator activates "Open it" or "Skip the intro" on the Sleeve_Screen, and SHALL NOT start audio before that.
2. WHEN the "Play sounds" checkbox is cleared at that moment, THE Sound_Engine SHALL stay muted.
3. THE Desk_App SHALL provide a mute control on every screen that can play sound, as a `button` with a constant accessible name "Mute sounds" and `aria-pressed` reflecting whether sound is muted (the state is conveyed by `aria-pressed` and a visible pressed style, not by changing the name).
4. THE Desk_App SHALL remember the Mute_Preference across visits (storage pending Open Decision 5) and apply it before any sound plays.
5. THE Sound_Engine SHALL play sounds only for a small named set of moments: opening the disk, reading the disk, a photo upload completing, and Save succeeding.
6. IF audio fails to load or play, THEN THE Sound_Engine SHALL continue without sound and without an error message to the creator.
7. THE Desk_App SHALL NOT use sound as the only signal for any event, and every sound-linked event SHALL also have a visible and a Live_Region announcement.
8. THE Desk_App SHALL honor the Mute_Preference immediately when it changes, including stopping a sound that is playing.
9. THE Sound_Engine SHALL use original or appropriately licensed assets (pending Open Decision 5).

### Requirement 15: Motion, contrast and focus

**User Story:** As a creator with motion sensitivity or low vision, I want a calm, readable interface, so that I can use Floppygram comfortably.

#### Acceptance Criteria

1. WHILE Reduced_Motion is set, THE Desk_App SHALL replace every animation (sleeve rise, disk slide, cursor blink, boot log, progress sweep, modal transitions) with an instant change.
2. THE Desk_App SHALL meet WCAG 2.2 AA contrast for every text and control pairing, including the small IBM Plex Mono labels at reduced opacity (`ink/60`, `ink/70`, `paper/80`) on felt, walnut and slate surfaces, mustard text on felt, and dim phosphor text on the CRT.
3. IF a pairing from the approved design does not meet AA contrast, THEN THE Desk_App SHALL adjust that pairing and record the change in the build journal.
4. THE Desk_App SHALL show a visible 3px mustard focus ring on every interactive control with an offset that keeps it visible on every surface.
5. THE Desk_App SHALL make every touch or pointer target in the editing, upload and My Disks controls at least 24 by 24 CSS pixels, and 44 pixels tall where mobile layouts are in scope (pending Open Decision 10).
6. THE Desk_App SHALL NOT convey any state by color alone.
7. THE Desk_App SHALL set text on a primary button on cream paper in white on `#a8321c` (6.7:1), not on tomato `#d8452a` (white on tomato is 4.4:1 and fails AA at 12px), and SHALL show an ink (`#2b2118`) focus ring on controls inside `.on-paper` panels (the mustard ring is 1.9:1 on paper). Reference: `docs/design/reference/dialogs.tsx` and `docs/design/tokens.css`.

### Requirement 16: Design-language conformance

**User Story:** As the product owner, I want the app to follow the approved design, so that it feels like one world.

#### Acceptance Criteria

1. THE Desk_App SHALL use Fraunces for headlines and buttons, Caveat for disk labels, photo captions and short notes only, Courier Prime for letter body text, IBM Plex Mono for small system labels, and VT323 on the CRT only.
2. THE Desk_App SHALL render buttons flat, square-cornered, with a hard offset shadow and no gradients on UI chrome.
3. THE Desk_App SHALL NOT use rounded SaaS cards, dashboard layouts, Windows 95 chrome, purple gradients, or emoji as icons, except that the Kiro_Edition plastic (`#8F46FF`) and the Kiro ghost sticker are permitted.
4. THE Desk_App SHALL NOT include a window manager, taskbar, Start menu or system tray, and SHALL NOT use `react-rnd`.
5. THE Desk_App SHALL NOT tint photos, letters or tags with phosphor green.
6. THE Desk_App SHALL use warm, plain copy throughout.
7. THE Desk_App SHALL follow the Design_Tokens and the component rules in `docs/design/components.md`, with the approach to porting pending Open Decisions 4 and 11.
8. THE Desk_App SHALL render the Kiro ghost by importing the official file `docs/design/assets/kiro-ghost.svg` and SHALL NOT copy its path data into components, and SHALL NOT tint any part of the Kiro_Edition green.
9. THE Desk_App SHALL render Kiro_Edition artwork following `docs/design/reference/ghostArt.tsx` and the "Kiro Edition" sections of `docs/design/screens.md` and `docs/design/components.md`, including the `edition` prop on the Disk component.

### Requirement 17: Security, privacy and logging in the browser

**User Story:** As a creator, I want my secrets and content kept private in the browser, so that using Floppygram does not expose me.

#### Acceptance Criteria

1. THE Desk_App SHALL NOT write the Management_Token, an Upload_URL, a Preview_URL, a file's bytes, a note's text, or a link's URL or label to the console, error reporting or any URL.
2. THE Desk_App SHALL keep Upload_URLs and Preview_URLs in memory only and SHALL NOT store them in `localStorage`, `sessionStorage`, IndexedDB or the URL.
3. THE Desk_App SHALL render note text, link labels and file names as text and SHALL NOT use `dangerouslySetInnerHTML` or any HTML injection for user content.
4. THE Desk_App SHALL render a Tag's link only when its URL protocol is `http` or `https`.
5. THE Desk_App SHALL set `rel="noopener noreferrer"` on every link that opens a user-supplied URL.
6. THE Desk_App SHALL send no network request to any origin except the configured Backend API base URL, the Upload_URL host and Preview_URL host, and the font host chosen under Open Decision 11.
7. IF an error message from the Backend contains a value the creator supplied, THEN THE Desk_App SHALL show the Desk_App's own wording from the mapping in Requirement 13.16.

### Requirement 18: Optional guided tour (deferred to a later phase)

**Status:** Deferred to a later phase by user decision. The guided tour is NOT built in Phase 4. The criteria below are kept for the later phase, and each applies only WHERE the tour is built.

**User Story:** As a creator, I want to step through my disk one item at a time, so that I can check how it reads in order.

#### Acceptance Criteria

1. WHERE the guided tour is included in this phase, THE Desk SHALL provide a "Guided tour" control that opens a full-screen view of one item at a time.
2. WHERE the guided tour is included, THE tour SHALL provide Previous and Next buttons (Previous disabled on the first item, Next on the last), an "N of M" counter, Left and Right arrow key support, and Esc or "Back to the desk" to leave.
3. WHERE the guided tour is included, THE tour SHALL announce each new item through a polite Live_Region and follow the order rule of Open Decision 6.
4. WHERE the guided tour is included, THE tour SHALL meet Requirement 7's focus, Esc and Reduced_Motion rules.
5. WHERE time is short, THE guided tour SHALL be the first item removed from the delivery plan, with no change to the other requirements.

### Requirement 19: Preview framing and recipient experience boundary

**User Story:** As the product owner, I want it to be clear how much recipient experience this phase builds, so that Phase 5 does not repeat or fight it.

#### Acceptance Criteria

1. THE Desk_App SHALL display the creator's own Disk on the Desk from the Working_State returned by `GET /disks/{diskId}/files` and `GET /disks/{diskId}`, because the Backend has no recipient endpoint.
2. THE Desk_App SHALL NOT call or assume any recipient or sharing endpoint.
3. THE Desk_App SHALL NOT present the creator Desk as what a recipient sees unless the content shown is the last saved version (pending Open Decision 2).
4. THE Desk_App SHALL build the Sleeve_Screen, CRT reading screen and Desk so Phase 5 can reuse them for recipients by supplying a different data source and hiding creator-only controls.
5. THE Desk_App SHALL treat the creator controls (add, edit, remove, Save, rename) as separate components from the display components, so that the display components accept data and handlers by props.

### Requirement 20: Responsive layout

**User Story:** As a creator on a phone, I want the editor to work at a narrow width, so that I can add a photo from my phone.

#### Acceptance Criteria

1. WHERE mobile layouts are in scope (Open Decision 10), THE Desk_App SHALL provide a single-column layout at 390 pixels wide, with the CRT and disk summary on top and a fixed bottom bar containing "Save disk".
2. WHERE mobile layouts are in scope, THE Desk_App SHALL make reorder, remove and upload controls at least 44 pixels tall and reduce Desk_Object rotation.
3. THE Desk_App SHALL show no horizontal scrolling at a 320 CSS pixel viewport width for any screen, at 200% text zoom as well.
4. THE Desk_App SHALL keep every control reachable and operable at a 320 pixel wide viewport.

### Requirement 21: Testing and quality gates (pending Open Decision 12)

**User Story:** As the developer, I want light but real checks built in as each screen lands, so that accessibility regressions are caught early.

#### Acceptance Criteria

1. WHEN a screen is added, THE Desk_App SHALL include an automated axe check that reports no serious or critical violations for that screen (colour contrast is checked manually, since jsdom cannot judge it).
2. THE Desk_App SHALL include keyboard-flow checks for: opening a disk from My Disks, opening and closing the Item_Modal with focus return, adding a letter, uploading a photo through retry and cancel, Save, delete with confirmation, and the unsaved-changes leave dialog.
3. THE Desk_App SHALL include a Reduced_Motion check that no animation class or running animation is present when the preference is set.
4. THE Desk_App SHALL include checks that every error code in Requirement 13 maps to one message, and that the Management_Token, Upload_URL and Preview_URL never appear in console output during the checked flows.
5. THE Desk_App SHALL provide a short written manual screen-reader checklist for: arrival, reading, opening an item, uploading, saving and deleting.
6. THE Desk_App SHALL run the existing frontend tests (`npm test`) and `npm run typecheck` without failure after every delivery step.

## Open Decisions

These are for the user to decide. Nothing above chooses between the options.

### Open Decision 1: Routing and where the Management_Token lives

The conflict: the brief addendum expects the bookmarkable link to carry the token in the URL fragment (the part after `#`); `docs/design/screens.md` says the management token is "never in a URL"; `Requirement 2.1` and the Phase 2 design say it never goes in a path or query string. A fragment is never sent to a server, so it is not the same risk as a path or query, but it can still appear in browser history, screenshots, and shared screens.

| Option | How it works | Tradeoffs |
|---|---|---|
| A. Fragment link, copied to memory then kept in `localStorage` | The creator bookmarks `/#t=<token>`. On load, the app reads the fragment, stores the token, and strips it from the address bar. | Matches the brief and gives a real "bookmark to come back" story. Token sits in `localStorage` (readable by any script on the origin, shared computers keep it). Needs a "Forget this browser" button. |
| B. `localStorage` only, no link | The token is saved on first create. No bookmarkable link. | Simplest, no URL concern. Losing the browser data means losing the disks. Contradicts the brief's bookmark idea. |
| C. Fragment link, memory only (`sessionStorage` or in-memory) | Token lives for the tab only. Creator must paste or open the link each visit. | Safest on shared computers. Poor everyday experience, and reload may lose access if in-memory. |
| D. Fragment link plus optional "Remember this browser" checkbox | Default is `sessionStorage`; the checkbox opts in to `localStorage`. | Best balance of safety and convenience. Slightly more UI and copy to write and test. |

Recommendation: D. It keeps the brief's bookmark link and lets a shared-computer user avoid persistence. Whatever is chosen, the fragment must be stripped from the address bar after reading and the token never logged. Routing library (`react-router`, a tiny hash/path router, or state-only screens) is part of this decision. A new routing dependency is a user decision; the recommendation is a minimal in-house router if only five or six routes are needed.

### Open Decision 2: "Preview as recipient" and how much recipient experience is built now

No recipient endpoint exists. The creator Desk would use the working-files list (Working_State, includes unsaved changes).

| Option | Description | Tradeoffs |
|---|---|---|
| A. No preview. The Desk is a creator workspace only. | Reuses sleeve, CRT and desk visuals for the creator. | Smallest. A creator cannot see what recipients get until Phase 5. |
| B. Desk is the creator view; add a "Preview" banner saying it shows the working version, including unsaved changes. | Honest labelling, no new data. | Small. Creator may think unsaved items are already visible to recipients; banner must be clear. |
| C. Preview shows only what is saved, by hiding items added since the last Save. | Needs generation data per file, which `PublicFile` already includes (`addedInGeneration`) but removed items are not returned. | Cannot show removed-but-published items, so it is not a faithful preview. Risks misleading the creator. |
| D. Full recipient preview in Phase 4. | Needs the Phase 5 recipient endpoint. | Out of scope; would pull Phase 5 work forward. |

Recommendation: B, with the display components reusable by Phase 5 (Requirement 19). Option C is rejected for the reason shown.

### Open Decision 3: Zustand state shape

Questions: separate server state (disks, files) from UI state (open modal, steps, upload rows)? Optimistic updates, or refetch after each action? How are Unsaved_Changes tracked, given that the Backend returns only the Working_State metadata and no published values?

Findings that constrain this: (a) `PublicDisk` returns draft values only, so the client cannot compare draft with published after a reload. (b) After a reload, the client knows only that `savedAt` exists and `publishedGeneration`, not whether the Working_State differs from the Published_State. (c) Rename in My Disks writes only the draft.

| Option | Description | Tradeoffs |
|---|---|---|
| A. Session-only tracking. A `dirty` flag per Disk set on any successful write this session, cleared on Save. | Simple. | After a reload the app cannot tell if there are unsaved changes, so it must either assume none or assume "possibly". |
| B. Same as A, but on load after a reload show "Never saved" when `savedAt` is absent, and "Saved <date>" otherwise, rather than asserting that nothing has changed. | Honest about uncertainty. | Slightly noisy; one extra sentence of copy. |
| C. Persist a per-Disk `dirty` flag in `localStorage` (no content, just a boolean and generation). | Survives reload on the same browser. | Another storage use; lost on a different browser. |
| D. Backend change: return a `hasUnsavedChanges` boolean or published values. | Accurate everywhere. | Backend and test change; not allowed without approval. |

On the other axes, the recommendation is: server data in a normalized store slice per resource, UI state in a separate slice, refetch the file list after every write that changes it (optimistic only for removal and for upload progress, which are local), no persisted file content. Recommendation for unsaved tracking: B, with D noted as a later improvement. Upload concurrency (Requirement 11.17): recommend 2 at a time.

### Open Decision 4: How the Magic Patterns reference code is ported

The reference (`docs/design/reference/hybrid.tsx`, `Floppy.tsx`) is hard-coded layout in one file with decorative elements mixed with content.

Options: (A) port component by component from `components.md` into `frontend/src/components/`, one file per component, props as listed there; (B) copy the reference file as is and refactor later; (C) rewrite from the screens alone.

Recommendation: A. Component boundaries: `Floppy`, `Btn`, `Capacity`, `Polaroid`, `Letter`, `Tag`, `Sticky`, `Crt`, `Sleeve`, `DeskBar`, `ModalShell`, `LiveRegion`, `Field`. Tailwind classes kept as written (once Open Decision 11 is approved) and `tokens.css` pasted into the main CSS. Decorative elements get `aria-hidden` inside each component, so pages never have to remember. Also decide whether to rename the Tailwind token names (`phos`, `felt`) or keep them; recommendation is keep.

### Open Decision 5: Sound assets, licensing and mute persistence

Options for assets: (A) small original sounds synthesized at runtime with the Web Audio API (no files, no licensing, no dependency); (B) CC0 sound files from a source such as Freesound or Kenney, added to `frontend/public/sounds/`; (C) recorded originals. For persistence: `localStorage` key holding only the boolean, or `sessionStorage`.

Recommendation: A for the four sounds in Requirement 14.5 (soft clicks and a short tone), no licensing work, no files to ship; `localStorage` for the Mute_Preference only, with a note that this is a harmless preference and not a token. If A sounds poor, fall back to B with a recorded license for each file.

### Open Decision 6: Item order and reordering

The Backend assigns each file a random UUID v4 as `fileId` and stores it as the sort key, and `GET /files` returns items in key order. That is a stable but meaningless order, and an edit gives a note a new `fileId`, so an edited item would jump to a new position. There is no order field, no creation time on `PublicFile`, and `addedInGeneration` is only coarse.

| Option | Description | Tradeoffs |
|---|---|---|
| A. No reordering. Order by type then by `addedInGeneration` then by `fileId`. | No Backend change. | Edited items move. Creator cannot control the tour order. |
| B. Client-side order stored in `localStorage` per Disk. | No Backend change. | Not shared with other browsers or with recipients, so useless for Phase 5. |
| C. Add an `order` field (or a time-sortable id and `createdAt`) and a reorder endpoint. | Real ordering, edits keep position. | Backend, spec and `template.yaml`-free but code change, with tests; extends Phase 3. |

Recommendation: A for this phase, noting the limitation in the README, and C as a candidate follow-up before Phase 5 if the user wants ordering. The up/down buttons in `screens.md` are omitted under A.

### Open Decision 7: Mapping design choices to Backend values

The design has six plastic colors (Tomato, Blue, Mustard, Black, Green, Kiro purple) and four label styles (Plain, Handwritten, Typed, Stickers). The Backend accepts eight placeholder colors (`classic-gray`, `sunset-orange`, `midnight-purple`, `mint-green`, `cherry-red`, `ocean-blue`, `ghost-white`, `pumpkin`) and four label styles (`handwritten`, `typewriter`, `label-maker`, `neon`). Its comment says the names are placeholders until the Phase 4 design is chosen.

Options: (A) map without a Backend change (for example Tomato to `cherry-red`, Blue to `ocean-blue`, Mustard to `sunset-orange`, Black to `midnight-purple`, Green to `mint-green`, Kiro purple to `pumpkin`, Plain to `label-maker`, Typed to `typewriter`, and Stickers to `neon`, per Open Decision 8), which is a poor fit in names and leaves `classic-gray` unused; (B) change `diskOptions.ts` to the design names, which is a small Backend change plus test updates, and does not need a data migration because nothing is deployed.

Recommendation: B, as one small, reviewed change, because it removes a permanent translation table. Without approval, do A. Under either option, `ghost-white` must stay accepted so that older Ghost disks keep working and read as Kiro purple (Open Decision 8).

### Open Decision 8: Where Kiro Edition is stored (resolved)

Resolved by user decision (simplified): Kiro Edition is the Kiro purple plastic, with no Backend change and no separate Edition choice. The translation table maps `kiro` to `pumpkin` (the word formerly used for Grape), and any stored `colors` array that contains `ghost-white` (including disks created earlier as Ghost Edition) also reads back as `kiro`. Kiro Edition is derived from the plastic (`plastic === 'kiro'`) and is not stored separately. The translation lives in one documented function (Requirement 8.15).

### Open Decision 9: Optional `labelLine`

The design shows a second label line ("for Maya"). The Backend has no such field. Options: (A) omit it for now (Requirement 8.11); (B) add `labelLine` to the draft and published fields (Backend and test change).

Recommendation: A. It is a nice touch rather than a requirement, and B can follow with Phase 5 if wanted.

### Open Decision 10: Mobile layouts

Options: (A) desktop and tablet only, but with no horizontal scrolling at 320 px; (B) full mobile desk and editor per `screens.md`; (C) mobile editor and desk, but not My Disks (which is not designed).

Recommendation: A for this phase, with Requirement 20.3 and 20.4 still applying, and B as a polish step if time remains. The mobile My Disks has no design.

### Open Decision 11: New dependencies (Tailwind v4 and font loading)

`frontend/package.json` has no Tailwind and no font loading. The approved design is written in Tailwind v4 classes.

- Tailwind: add `tailwindcss` and `@tailwindcss/vite` (steering already decides Tailwind v4; adding the packages is the user's approval step, as `docs/design/README.md` says). Alternative: hand-written CSS, which duplicates the prototype and is not recommended.
- Fonts: (A) load from Google Fonts using the `@import` in `tokens.css` (simple, but sends each visitor's request to a third party, which should be stated in the privacy line); (B) self-host the five font families with `@fontsource` packages (more dependencies, no third-party requests, better privacy); (C) download the font files into `frontend/public/fonts/` (no packages, a larger repo).

Recommendation: add Tailwind v4 with `@tailwindcss/vite`; self-host the fonts under option C to avoid both a third-party request and five new packages. This also decides what Requirement 17.6 allows.

### Open Decision 12: Testing approach

Existing tooling: Vitest, Testing Library, `user-event`, `axe-core`, `jsdom`. Options: (A) axe per screen and keyboard flows in Vitest and Testing Library, plus a manual checklist, per Requirement 21; (B) add Playwright for end-to-end journeys (new dependency and browser download, can check real contrast and focus); (C) manual only.

Recommendation: A, with a final manual pass in the browser for contrast, focus visibility and a screen reader (VoiceOver), as the steering suggests. Playwright is a user decision if wanted.

### Open Decision 13: Delivery steps

Suggested order, each ending with typecheck, tests and the axe check for the screens it added: (1) shell, routing and Tailwind with tokens; (2) token handling, Landing and My Disks list with search and sort; (3) disk create and edit Look step; (4) core objects, Sleeve_Screen, CRT and Desk with objects; (5) Item_Modal and edit, add and remove for notes and links; (6) photo upload flow; (7) Save, unsaved changes, delete and rename; (8) sound; (9) optional guided tour, mobile and polish. The user approves steps before they start.

### Open Decision 14: Preview URL expiry

Each committed photo's Preview_URL lasts 5 minutes. A creator who leaves the Desk open longer sees broken images.

Options: (A) when an image fails to load, refetch `GET /files` once and replace the URLs; (B) refresh the URLs on a timer every 4 minutes; (C) refresh on window focus and on image error.

Recommendation: C. It costs no requests while the page is hidden and covers the main case (return after a break). Any refresh keeps the URLs in memory only and shows a Polaroid placeholder with the file name while loading.

## Conflicts and Findings Recorded

1. **Brief and design-language (superseded).** `docs/project-brief.md` describes a Windows-style desktop with a taskbar, Start menu, overlapping windows, a file explorer, a teal desktop and "Start" welcome action. `.kiro/steering/design-language.md` replaces all of it with the warm desk, small CRT and tactile objects, no window manager, and sound initialized on "Open it". This spec follows the steering. The brief's Phase 4 bullet list is superseded.
2. **Token-in-URL wording.** The brief addendum says the bookmarkable link carries the token in the fragment; `screens.md` says the management token is never in a URL. Both hold only if "URL" means path or query in one and fragment in the other. Settled by Open Decision 1, not here.
3. **Recipient-designed screens in a creator phase.** The sleeve, reading and desk screens are designed for a recipient (headline "<creator> sent you something", "Keep this" and "Eject" in the desk top bar). Phase 4 reuses them for the creator with creator-appropriate copy and without "Keep this" (Phase 5). See Requirement 3.8 and Open Decision 2.
4. **Share and Send step belongs to Phase 5.** The designed editor has a Look, Fill, Send step bar, the Share dialog and a "Preview as Maya" button. The Send step, the Share dialog and share status labels on My Disks are Phase 5. Phase 4 has Look and Fill only.
5. **Not designed.** Mobile My Disks, the rename flow, the unsaved-navigation warning, a first-run Landing state, and the Look-step edition behavior beyond what `docs/design/` states. This spec specifies behavior for rename (Requirement 9.6) and the leave dialog (Requirement 12.7) and leaves visuals to implementation, to be reviewed by the user.
6. **Backend values do not match the design.** Colors and label styles differ (Open Decision 7).
7. **No published values for the creator.** `PublicDisk` returns draft values only, so unsaved detection after a reload is not exact (Open Decision 3).
8. **Meaningless file order.** Random UUID ids give no creation order, and an edit changes a file's id (Open Decision 6).
9. **Rename only writes the draft.** A rename on My Disks changes the working name; recipients see it after Save (Requirement 9.7). Whether to offer "Save" from My Disks is left to the design phase.
10. **Per-identity limit.** The Backend refuses a 51st disk with `DISK_LIMIT_REACHED`. The brief and design do not mention it; Requirement 8.8 covers it.
11. **Exposed header.** The build journal records that API Gateway's own CORS block does not list `Retry-After` as an exposed header. The Lambda sets it on real responses, so the client reads it. Retry-After may be missing on Gateway-generated responses; the Desk_App therefore falls back to a fixed short wait when `retryAfterSeconds` is undefined. Changing `template.yaml` is not proposed.
12. **`react-rnd` is still a dependency.** `frontend/package.json` still lists `react-rnd`, which the MVP does not use. Removal is a user decision, listed here so it is not forgotten.
13. **No Backend change is required** by any acceptance criterion. Open Decisions 6 (option C), 7 (option B) and 9 (option B) are the only paths that would need one, and each needs the user's approval first.
14. **Mute control name (user-delegated).** The user delegated the choice. The Magic Patterns frame changes the label between "Mute" and "Unmute". That is not used. The control keeps the constant name "Mute sounds" and conveys state through `aria-pressed` and a visible pressed style (Requirement 14.3).
15. **Guided tour deferred.** By user decision the guided tour (Requirement 18) is not built in Phase 4. The requirement text is kept for the later phase, and Open Decision 13 step 9 no longer includes it.
16. **Contrast changes accepted.** The user accepts any change to the approved design's colors or opacities as long as WCAG 2.2 AA is met (Requirement 15.2 and 15.3). Each change is recorded in the build journal.
17. **Kiro Edition replaces Ghost Edition.** The edition rules come from `.kiro/steering/design-language.md`, `docs/design/screens.md`, `docs/design/components.md` and `docs/design/reference/ghostArt.tsx`. Storage is resolved in Open Decision 8 with no Backend change.
18. **Kiro Edition simplified (user decision).** There is no separate Edition choice. The six curated plastics are Tomato, Blue, Mustard, Black, Green and Kiro purple (`#8F46FF`, replacing Grape), and choosing Kiro purple IS the Kiro Edition and turns on its treatment. The Magic Patterns Disk Editor frame's Edition control is not used; the user may update the frame separately.
19. **Quieter Kiro Edition and dialog frames (user decision).** The Kiro Edition keeps the ghost sticker, sparkles, "KIRO EDITION" label line and lavender printed sleeve on the disk itself; the edition chip (Sleeve screen, Desk, My Disks), the spare sticker beside the Desk disk and the CRT "KIRO EDITION" line are removed. The Disk's accessible name keeps "Kiro Edition". The Rename dialog (frame `fANcbUPe6YcGLD3frhG51o`) and Private link notice (frame `uzN5hc4P7oBABa4gD5tzSv`) are now designed; Conflicts item 5 no longer applies to the rename flow. Seven browser-check bugs (task 23.5) are covered by Requirements 1.9, 5.16, 8.17, 8.18, 9.8, 12.15 and 12.16.
