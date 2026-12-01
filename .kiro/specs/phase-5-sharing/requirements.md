# Requirements Document

## Introduction

Phase 5 lets a creator hand a disk to someone else, and lets that person open it. A creator opens a Share dialog from My Disks, gets a link, copies it, and can turn it off and on again. A recipient who opens the link, with no account, sees the sleeve ("<creator> sent you something."), a small CRT reading the disk, and a warm desk holding only the **last saved version** of the disk as Polaroids, letters and tags. The recipient opens items in a modal and can keep one item at a time ("Keep this"). A link that is off, deleted or wrong shows a "Link unavailable" screen. The creator can preview what a recipient will get.

Phases 1 to 4 are finished for local development (SAM Local, DynamoDB Local, MinIO, a React, TypeScript, Vite, Tailwind v4 and Zustand frontend with 386 tests). Nothing is deployed and there is no AWS account yet. Phase 5 is verified locally only after each of its delivery steps passes its checks (Requirement 17). It is not deployed and is not verified on AWS.

The backend has no sharing endpoints today. The disk record already carries `sharingEnabled` (default `false`), `savedAt`, `publishedGeneration` and the published `name`, `creatorLabel`, `colors` and `labelStyle`, and the table already defines `GSI2` on `GSI2PK`, but nothing writes `GSI2PK` yet. Phase 5 therefore needs **new backend routes and tests**. Open Decision 6 is approved: the backend changes are code only, plus one `template.yaml` change, the `ShareTokenSecret` NoEcho parameter. No backend code and no `template.yaml` change starts until the task list is approved and implementation begins. This document changes no code.

The visual direction is the approved "hybrid" design (`docs/design/`, `.kiro/steering/design-language.md`). The Magic Patterns project is the visual source of truth and was read for this document (frames: Recipient desk, Sleeve arrival, Reading the disk, Link unavailable, Share dialog). Where a state is not designed, this document gives a short brief under "Design Briefs for Undesigned States" and does not invent visuals.

### Scope boundary

In scope:
- (a) generating and showing a share link per disk, and the Share dialog opened from My Disks;
- (b) turning the link off and on, enforced on the server;
- (c) the read-only recipient flow: Sleeve arrival, CRT reading screen, recipient desk showing only the last saved version;
- (d) the opened-item modal and per-item "Keep this";
- (e) the "Link unavailable" screen;
- (f) how the creator previews what a recipient sees;
- (g) the sharing status and Share entry point on My Disks.

A "Send" step in the Disk Editor is optional (Open Decision 11).

Out of scope (boundary only, not designed here): deployment, real-AWS verification and the production Vercel configuration (Phase 6); Cognito and accounts; time capsules and every other item on the deferred list in `product-context.md`; ZIP download and "Keep everything"; view or open counts; a dedicated mobile layout (known gap, see Conflicts and Findings 12); the guided tour (stays deferred, Phase 4 Requirement 18); stretch goals (draggable objects, "spill", drag-to-insert disk, night mode).

### Open decisions

Several choices belong to the user. They are listed with options, a recommendation and a status under "Open Decisions" at the end. Decisions 1, 2 (token transport only), 3, 4, 6 and 8 are approved, and the criteria that depend on them reflect the approved outcome. Criteria that depend on a decision that is still open stay marked "(pending Open Decision N)" or name the open decision.

## Glossary

- **Desk_App**: The React application in `frontend/`.
- **Backend**: The existing REST API (API Gateway, one Lambda, DynamoDB, a private S3 bucket). Phase 5 adds routes to it.
- **Creator**: The person who made the disk and holds the Management_Token.
- **Recipient**: A person who opens a Share_Link. The Recipient has no account and no Management_Token.
- **Management_Token**: The creator's secret, unchanged from Phases 2 to 4. It is sent in the `Authorization: Bearer` header, lives in the URL fragment only at first arrival (`#t=`), and is stored in `sessionStorage` or, with "Remember this browser", `localStorage`.
- **Sharing_Token**: A long secret, independent of the Management_Token, derived by the Backend as base64url(HMAC-SHA256(server secret, `share:<diskId>:<shareCounter>`)). It opens one disk read-only. Anyone holding it can see the last saved version of that disk. It cannot manage anything. The Backend stores only its hash and the counter, never the token.
- **Sharing_Token_Hash**: The SHA-256 hash of a Sharing_Token. The disk record stores `GSI2PK = SHARE#<Sharing_Token_Hash>` so the Backend can find the disk from a Sharing_Token without a table scan.
- **Share_Link**: The full recipient address that contains the Sharing_Token (shape pending Open Decision 2).
- **Sharing_State**: One disk's sharing facts as the creator sees them: `sharingEnabled`, whether a Sharing_Token exists, the Share_Link when it may be shown, and `linkReady` (whether a bounded probe of `GSI2` found the disk, Requirement 1.15).
- **Published_View**: What a Recipient (or the creator's preview) receives for a disk: the published fields and the file items that pass the Generation_Filter. Never the draft.
- **Generation_Filter**: The rule from `tech-conventions.md`. A file is in the Published_View when it is committed, its `addedInGeneration <= publishedGeneration`, and its `removedInGeneration` is absent or `> publishedGeneration`.
- **Generation**: The integer `publishedGeneration`. It goes up by one on every Save.
- **Never_Saved_Disk**: A disk with no `savedAt` (`publishedGeneration` 0). It has never been published.
- **Revocation**: Turning the link off, or deleting the disk, so that the Sharing_Token stops opening it.
- **Recipient_Route**: The Desk_App route that serves Recipient screens (shape pending Open Decision 2).
- **Link_Unavailable_Screen**: The screen that shows "NO DISK FOUND" on the CRT and explains that the link does not open a disk.
- **Preview_Mode**: The creator's view of the Published_View through the Recipient screens, with a visible "Preview" banner (pending Open Decision 5).
- **Keep_Action**: The "Keep this" button on an opened item that saves that one item to the Recipient's device.
- **Signed_Download_URL**: A short-lived S3 address that the Backend creates for one object. Whoever holds it can fetch that object until it expires, even after Revocation.
- **Preview_URL**: A Signed_Download_URL used to display a photo on the desk (Phase 3 `downloadUrl`, 5 minutes).
- **CRT**, **Sleeve_Screen**, **Desk**, **Desk_Object**, **Item_Modal**, **Live_Region**, **Reduced_Motion**, **Design_Tokens**, **Sound_Engine**, **Mute_Preference**: As defined in Phase 4 `requirements.md`.
- **Display_Component**: A Phase 4 component that draws a screen from data and handlers passed as props (`Sleeve`, `Crt`, `Floppy`, `Polaroid`, `Letter`, `Tag`, `ModalShell`, `Notice`, `LiveRegion`, `Btn`, `Sticky`, `DeskBar`).
- **Data_Source**: The code that supplies a screen with a disk and its files. The creator Data_Source reads the store and the creator API. The recipient Data_Source reads the Published_View.

## Requirements

### Requirement 1: Sharing state and link creation (backend)

**User Story:** As a creator, I want each disk to have its own share link that I can create and read back, so that I can send it to someone.

#### Acceptance Criteria

1. THE Backend SHALL provide an authenticated operation that returns a disk's Sharing_State to its owner (provisional route `GET /disks/{diskId}/sharing`; final routes are set in design.md under approved Open Decision 6).
2. THE Backend SHALL provide an authenticated operation that turns sharing on or off for a disk its caller owns (provisional route `PUT /disks/{diskId}/sharing` with `{ "enabled": boolean }`).
3. WHEN sharing is turned on for a disk that has no Sharing_Token, THE Backend SHALL derive the Sharing_Token as base64url(HMAC-SHA256(server secret, `share:<diskId>:<shareCounter>`)) with `shareCounter` starting at 1, where the server secret is at least 32 bytes generated with `crypto.randomBytes(32)`, and SHALL store `shareCounter` and `GSI2PK = SHARE#<Sharing_Token_Hash>` on the Disk_Item and never the token itself.
4. WHEN sharing is turned on for a disk that already has a Sharing_Token, THE Backend SHALL keep the same Sharing_Token, so the link the creator already sent works again.
5. WHEN sharing is turned off, THE Backend SHALL set `sharingEnabled` to `false` and SHALL keep the Sharing_Token, so turning it on again restores the same link.
6. THE Backend SHALL treat turning sharing on when it is already on, and off when it is already off, as a success that changes nothing (idempotent).
7. THE Backend SHALL return the Share_Link or Sharing_Token only in the response of an authenticated sharing operation, with `Cache-Control: no-store`, and only in the way approved Open Decision 1 allows (derived on demand from the server secret and never stored).
8. THE Backend SHALL derive the Sharing_Token independently of the Management_Token and of any management hash, so that neither token reveals the other.
9. IF the caller does not own the disk, or the disk does not exist, or the disk is being deleted (Deleting_Marker set), THEN THE Backend SHALL return the same 404 `NOT_FOUND` as other disk routes.
10. IF the Authorization header is missing or invalid, THEN THE Backend SHALL return the generic 401 `UNAUTHORIZED` of Phase 2.
11. THE Backend SHALL change only the sharing fields (`sharingEnabled`, `GSI2PK` and `shareCounter`, the field approved Open Decision 1 adds) in a sharing operation, and SHALL leave the draft, published fields, generation and file items unchanged.
12. IF a disk is deleted, THEN THE Backend SHALL make its Sharing_Token stop opening anything, and the deleted disk SHALL be indistinguishable from an unknown token (Requirement 4.8).
13. WHERE regeneration is enabled (approved Open Decision 1, regeneration (ii)), THE Backend SHALL replace `GSI2PK` with the hash of a new Sharing_Token, by incrementing `shareCounter` and deriving the new Sharing_Token from the incremented counter in one conditional write that requires the expected counter, so the old Share_Link stops working at once.
14. THE Backend SHALL write none of the Sharing_Token, its hash, or the Share_Link to any log.
15. WHEN sharing is turned on, or the Sharing_State is read while sharing is on, THE Backend SHALL run a bounded probe of `GSI2` for the current Sharing_Token_Hash (at most 3 attempts, about 150 ms apart) and SHALL return `linkReady: true` if the probe found the disk and `linkReady: false` otherwise. A `linkReady` value of `true` means the index found the disk at probe time and is not a guarantee about later requests. A `linkReady` value of `false` is not an error and does not undo the operation.
16. IF a Disk_Item has neither `shareCounter` nor `GSI2PK` (never shared), THEN WHEN the Sharing_State is read THE Backend SHALL return `needsNewLink: false`, no Share_Link and `linkReady: false`, SHALL NOT probe `GSI2`, and the first successful operation that turns sharing on SHALL create the Sharing_Token and set `shareCounter` to 1 as in Requirement 1.3. WHEN the Sharing_State is read or changed for a Disk_Item that has a Sharing_Token, THE Backend SHALL compute `needsNewLink` by deriving the Sharing_Token from the current server secret, the `diskId` and the stored `shareCounter`, hashing it, and comparing the hash with the stored `GSI2PK`. IF they are equal, THEN THE Backend SHALL return `needsNewLink: false` and, while sharing is on, the Share_Link. IF they differ, THEN THE Backend SHALL return `needsNewLink: true`, SHALL return no Share_Link, SHALL skip the `linkReady` probe and return `linkReady: false`, and SHALL NOT store `needsNewLink`. A Sharing_Token that matches the stored `GSI2PK` SHALL keep opening the disk regardless of `needsNewLink`, and the "Make a new link" operation (Requirement 1.13) SHALL repair the state by storing a hash derived from the current server secret.

### Requirement 2: Share dialog (frontend)

**User Story:** As a creator, I want a clear dialog where I can copy my link and turn it off, so that I stay in control of who can open my disk.

#### Acceptance Criteria

1. WHEN the creator activates "Share" on a disk in My Disks, THE Desk_App SHALL open the Share dialog for that disk as a modal on `ModalShell`.
2. THE Share dialog SHALL show the disk name in its heading, a read-only "Share link" field, a "Copy link" button, two plain sentences (recipients see the last saved version and unsaved edits stay private; recipients need no account and cannot change anything), and a sharing switch button labelled "Turn link off" or "Turn link on".
3. WHILE sharing is on, THE Share dialog SHALL show the Share_Link in the read-only field and enable "Copy link".
4. WHILE sharing is off, THE Share dialog SHALL replace the field's value with the text "No link while sharing is off", disable "Copy link", and say that turning sharing on restores the same link.
5. WHEN the creator activates "Copy link", THE Desk_App SHALL write the Share_Link to the clipboard and announce "Link copied to your clipboard" through a polite `role="status"` Live_Region.
6. IF writing to the clipboard fails, THEN THE Desk_App SHALL announce the failure through a `role="alert"` Live_Region, keep "Copy link" available for another try, and keep the Share_Link selectable in its read-only field so the creator can copy it by hand.
7. WHEN the creator turns the link off or on, THE Desk_App SHALL call the sharing operation, update the dialog, and announce "Sharing is off" or "Sharing is on" through a polite Live_Region.
8. WHILE the sharing operation is running, THE Share dialog SHALL disable the switch button and show "Working…" as text.
9. WHEN the link is turned off, THE Share dialog SHALL state that a download that already started will finish, because a Signed_Download_URL stays valid until it expires.
10. IF the sharing operation fails, THEN THE Desk_App SHALL show a `role="alert"` message in the Desk_App's own wording, keep the previous state on screen, and keep the switch available for a retry.
11. IF the sharing operation returns 401, THEN THE Desk_App SHALL follow Phase 4 Requirement 2.5.
12. IF the disk is a Never_Saved_Disk, THEN THE Share dialog SHALL show the behavior approved in Open Decision 4 (the sharing switch is disabled) and SHALL explain in plain words that nobody can open the disk until it has been saved once.
13. THE Share dialog SHALL trap keyboard focus, close on Esc and on a "Close" button, and return focus to the "Share" button that opened it.
14. WHEN the Share dialog opens, THE Desk_App SHALL move focus to the dialog heading (`tabIndex={-1}`), so the Share_Link field is not read out first without context.
15. THE Share dialog SHALL be wrapped in `.on-paper` so focus rings are ink, SHALL use `DialogBtn` colors for its primary button (`#a8321c` with white text), and SHALL use `#a8321c` for error text.
16. THE Share dialog SHALL set the Share_Link in Courier Prime, headings and buttons in Fraunces, the "hand it over" lead-in in Caveat only, and small labels in IBM Plex Mono at 12px or larger.
17. THE Desk_App SHALL NOT write the Share_Link or Sharing_Token to the console, to any URL the creator navigates to, or to storage that outlives the dialog's state, except as approved Open Decision 1 explicitly allows.
18. WHERE regeneration is enabled (approved Open Decision 1, regeneration (ii)), THE Share dialog SHALL offer "Make a new link", SHALL ask for confirmation in a `role="alertdialog"` that names the disk and says the old link stops working, and SHALL give "Keep this link" default focus.
19. WHILE `linkReady` is `false`, THE Share dialog SHALL keep "Copy link" disabled, show the text "Getting your link ready…" in a polite `role="status"` Live_Region, re-read the Sharing_State a bounded number of times (no endless polling), and SHALL NOT state or imply that the link works immediately or is guaranteed to work. IF the link is still not ready after the bounded re-reads, THEN THE Share dialog SHALL show a plain message that the link may need a moment and SHALL offer a "Check again" button.
20. WHILE `needsNewLink` is true, THE Share dialog SHALL replace the link field with the text "This link can't be shown any more. Make a new link to get one you can copy.", disable "Copy link", keep the sharing switch available, announce the notice through a polite `role="status"` Live_Region, and offer "Make a new link" as the repair action, whether sharing is on or off. WHEN the creator turns sharing on while `needsNewLink` is true, THE Share dialog SHALL accept the change, show the same notice and prompt for "Make a new link". WHEN sharing is off, THE Share dialog SHALL stay off after the repair and SHALL say that turning sharing on shows the new link. The "Make a new link" confirmation SHALL say that the old link stops working.

### Requirement 3: Server-enforced revocation

**User Story:** As a creator, I want turning a link off to actually stop new visits, so that I can take a disk back.

#### Acceptance Criteria

1. WHILE `sharingEnabled` is `false`, THE Backend SHALL refuse every Recipient operation that presents the disk's current Sharing_Token (the stored `GSI2PK` matches, Requirement 4.2) with 410 `LINK_OFF` as approved in Open Decision 4, and SHALL NOT return any disk field, file field or Signed_Download_URL.
2. THE Backend SHALL decide whether sharing is on from the strongly consistent read of the Disk_Item and the stored `GSI2PK` match in Requirement 4.2, and never from the copy that `GSI2` returns, so a stale index entry (for example after "Make a new link" or turning sharing off) cannot open a disk. THE Backend SHALL apply the off classification (410 `LINK_OFF`) only after the stored `GSI2PK` matches the presented token.
3. WHEN the creator turns sharing off, THE Backend SHALL respond 410 `LINK_OFF` to every Recipient operation that starts after the write completes and presents the current Sharing_Token, with no grace period.
4. WHEN a Recipient request is already running while sharing is turned off, THE Backend SHALL complete or refuse that request according to the state it read at its start, except for the final check in Requirement 4.6 (iv), and SHALL NOT mix states within one response.
5. THE Backend SHALL create each Signed_Download_URL for a Recipient with a lifetime no longer than the value approved in Open Decision 3 (60 seconds for a Keep this URL, 5 minutes for desk previews).
6. THE Desk_App SHALL state in the Share dialog the known limit that an already issued Signed_Download_URL stays valid until it expires (Requirement 2.9).
7. WHEN a Recipient screen that is already open makes its next Backend request after Revocation, THE Desk_App SHALL show the Link_Unavailable_Screen (Requirement 11).
8. WHEN sharing is turned back on, THE Backend SHALL open the same Share_Link again, and the Published_View SHALL reflect the current published generation.
9. IF a Recipient operation targets a disk that is being deleted, THEN THE Backend SHALL respond as it does for an unknown Sharing_Token.

### Requirement 4: Published view for recipients (backend)

**User Story:** As a recipient, I want to see exactly the version the creator last saved, so that I never see half-finished work.

#### Acceptance Criteria

1. THE Backend SHALL provide a Recipient operation that returns the Published_View for a Sharing_Token, with the token sent in the `Authorization: Bearer` header (the transport approved in Open Decision 2) (provisional route `GET /shared/disk`).
2. THE Backend SHALL find the disk by `GSI2PK = SHARE#<Sharing_Token_Hash>`, then read the Disk_Item with a strongly consistent read, and SHALL classify the request in this order:
   - (a) IF the stored `GSI2PK` is absent or does not equal `SHARE#<hash of the presented token>`, THEN THE Backend SHALL respond 404 `NOT_FOUND` (malformed and unknown tokens, an index miss, and a token superseded by regeneration);
   - (b) ELSE IF the Deleting_Marker is set, THEN THE Backend SHALL respond 404 `NOT_FOUND`;
   - (c) ELSE IF the disk is a Never_Saved_Disk, THEN THE Backend SHALL respond 404 `NOT_FOUND`;
   - (d) ELSE IF `sharingEnabled` is `false`, THEN THE Backend SHALL respond 410 `LINK_OFF`, the only distinct Recipient refusal, reachable only by a holder of the disk's current Sharing_Token;
   - (e) ELSE THE Backend SHALL grant access.
3. THE Backend SHALL build the disk part of the Published_View only from the published top-level fields (`name`, `creatorLabel`, `colors`, `labelStyle`) and `savedAt`, and SHALL NOT read or return the `draft` map.
4. THE Backend SHALL include a file in the Published_View exactly when it passes the Generation_Filter and, for a photo, `uploadStatus` is `committed`.
5. THE Backend SHALL exclude every file with `uploadStatus = pending` from the Published_View.
6. THE Backend SHALL build the Published_View as one consistent snapshot of a single generation:
   - (i) THE Backend SHALL read the Disk_Item once with a strongly consistent read to establish generation N (`publishedGeneration`) and the published fields from that single item.
   - (ii) THE Backend SHALL read all pages of the file query with consistent reads and filter every page against that same N.
   - (iii) THE Backend SHALL NOT re-read the generation and SHALL NOT retry the read.
   - (iv) After the last page, THE Backend SHALL perform one final strongly consistent read of the Disk_Item and apply the order in Requirement 4.2 (a) to (d) to it.
   - (v) IF the final read shows a stored `GSI2PK` that no longer equals `SHARE#<hash of the presented token>`, or a Deleting_Marker, THEN THE Backend SHALL respond 404 `NOT_FOUND`. IF the final read shows `sharingEnabled` is now `false`, THEN THE Backend SHALL respond 410 `LINK_OFF`.
   - (vi) OTHERWISE THE Backend SHALL return the generation-N snapshot, even if a Save happened while the pages were being read.
7. THE Backend SHALL return, for each file, only `fileId`, `type`, `fileName`, `sizeBytes`, `mimeType`, `text`, `url`, `label` as the type requires, and for a photo a Preview_URL with its expiry time, and SHALL NOT return `addedInGeneration`, `removedInGeneration`, `s3Key`, lease fields, hashes or any key.
8. THE Backend SHALL return the same 404 `NOT_FOUND` response for a malformed token, an unknown token, a deleted or being-deleted disk, a Never_Saved_Disk, a lookup that misses because `GSI2` has not yet caught up, and a superseded token whose hash no longer matches the stored `GSI2PK`. The only distinct Recipient refusal SHALL be 410 `LINK_OFF` (Requirement 4.2 (d)).
9. THE Backend SHALL NOT return `diskId`, `GSI` keys, the Management_Token hash, `pendingUploadCount`, `totalWorkingSize` or any working counter to a Recipient.
10. IF the disk is a Never_Saved_Disk, THEN THE Backend SHALL respond 404 `NOT_FOUND` as in Requirement 4.2 (c), the same as for an unknown Sharing_Token, and SHALL NOT return an empty Published_View as if the disk had been saved.
11. THE Backend SHALL return the files in the order the creator Desk uses (the outcome of Phase 4 Open Decision 6), so both desks list items identically.
12. THE Backend SHALL return `Cache-Control: no-store` on every Recipient response, because the body holds Signed_Download_URLs.
13. FOR ALL sequences of add, edit, remove and Save operations on a disk, THE Published_View after the last Save SHALL equal the creator's working view at the moment of that Save (model-based property).
14. FOR ALL sequences of add, edit and remove operations performed after the last Save and before the next, THE Published_View SHALL remain unchanged (invariant).
15. WHEN the creator edits a letter or link after a Save, THE Published_View SHALL keep the old item and omit the new item until the next Save, and SHALL then show the new item and omit the old one.
16. WHEN the Published_View is requested twice with no Save between the requests, THE Backend SHALL return the same disk fields and the same file set both times (idempotence), apart from Preview_URLs and their expiry times.
17. THE Backend SHALL support disks that hold up to the item limit of 100 active items plus items removed since the last Save, reading every page of the file query.
18. THE Backend SHALL write none of the Sharing_Token, the Share_Link, a Signed_Download_URL, a note's text, a link's URL or label, or a file name to any log.

### Requirement 5: Recipient route, token handling and isolation

**User Story:** As a recipient, I want the link to open the disk directly, and as a creator, I want my private access never mixed with the link I hand out.

#### Acceptance Criteria

1. THE Desk_App SHALL provide a Recipient_Route that opens the Sleeve_Screen for a Share_Link without asking the Recipient to sign in or create anything (route shape pending Open Decision 2).
2. THE Desk_App SHALL read the Sharing_Token from the Recipient_Route and keep it in memory only for the lifetime of the page, and SHALL NOT write it to `localStorage`, `sessionStorage`, IndexedDB or a cookie. The Sharing_Token MAY remain in the address bar fragment (`#s=`), and THE Desk_App SHALL NOT remove it. It SHALL NOT be written to any browser storage.
3. THE Desk_App SHALL send the Sharing_Token to the Backend only in the `Authorization: Bearer` header (approved Open Decision 2), and never in a query string.
4. WHILE a Recipient screen is shown, THE Desk_App SHALL NOT read, write or send the Management_Token, and SHALL NOT consume a `#t=` fragment.
5. WHEN the creator opens their own Share_Link in the same browser, THE Desk_App SHALL show the Recipient flow with the Published_View and no creator controls, and SHALL keep the stored Management_Token untouched.
6. THE Desk_App SHALL use storage keys, store slices and TypeScript types for the Sharing_Token that are distinct from those of the Management_Token, so a value of one cannot be passed where the other is expected without a type error.
7. THE Desk_App SHALL set a `no-referrer` referrer policy on every page, so the browser sends no `Referer` header carrying the Share_Link to S3 (Preview_URL and download requests) or to any external link.
8. THE Desk_App SHALL mark Recipient screens `noindex` (`<meta name="robots" content="noindex">`) so unlisted links are not indexed.
9. THE Desk_App SHALL NOT call the creator API (`/disks…`) from a Recipient screen, and SHALL NOT call the Recipient API with a Management_Token.
10. THE Desk_App SHALL give every Recipient screen exactly one `h1`, a `main` landmark, a "Skip to content" link as the first focusable element, and a document title that names the screen without the disk's name or the creator's name.
11. WHEN the Recipient moves between Sleeve_Screen, CRT reading screen and Desk, THE Desk_App SHALL move focus to the new screen's `h1` and announce the new screen's name.
12. WHEN the Recipient activates the browser Back button on the Desk, THE Desk_App SHALL leave the disk without a leave dialog, because a Recipient has no unsaved changes.
13. IF the Recipient_Route carries a token that is malformed, THEN THE Desk_App SHALL show the Link_Unavailable_Screen without calling the Backend.
14. THE Desk_App SHALL NOT write the Sharing_Token, Share_Link, Signed_Download_URL, file contents, note text or link labels to the console, error reporting, analytics or any URL other than the Recipient_Route itself.

### Requirement 6: Recipient Sleeve arrival

**User Story:** As a recipient, I want an arrival that feels like receiving a personal gift, so that this does not feel like another file link.

#### Acceptance Criteria

1. WHEN the Recipient_Route loads and the Backend returns a Published_View, THE Desk_App SHALL show the Sleeve_Screen with the headline "<creator> sent you something." where the creator name is the published `creatorLabel`.
2. IF the published `creatorLabel` is empty after trimming, THEN THE Desk_App SHALL show "Someone sent you something." instead.
3. THE Sleeve_Screen SHALL render the creator name as text, wrap or clamp a name of up to 50 characters inside the viewport without horizontal scrolling at 320 CSS pixels, and keep the headline readable.
4. THE Sleeve_Screen SHALL show the disk's published first color, label style and name on the rising disk.
5. THE Sleeve_Screen SHALL contain a primary button "Open it", a "Play sounds" checkbox, a "Skip the intro" link-styled control, and the privacy line "Only people with this link can open it".
6. WHEN the Recipient activates "Open it", presses Enter on the Sleeve_Screen, or clicks the sleeve, THE Desk_App SHALL show the CRT reading screen.
7. WHEN the Recipient activates "Skip the intro", THE Desk_App SHALL go straight to the Desk and still apply the "Play sounds" choice.
8. THE Sleeve_Screen SHALL treat the click on "Open it" or "Skip the intro" as the user gesture that initializes the Sound_Engine, and SHALL NOT start audio before it.
9. WHILE Reduced_Motion is set, THE Sleeve_Screen SHALL show the disk already risen with no animation.
10. THE Sleeve_Screen SHALL render the decorative sleeve and disk with `aria-hidden="true"` and expose one accessible description of the disk by name, plastic and, for a Kiro purple disk, edition.
11. THE Sleeve_Screen SHALL NOT show the disk's contents, item counts or file names before the Recipient has opened the disk.
12. THE Sleeve_Screen SHALL use warm, plain wording and SHALL NOT use "Pull it out" or other physical verbs that read as innuendo.
13. WHILE the Published_View is loading, THE Desk_App SHALL show a loading state announced through a `role="status"` Live_Region, and SHALL NOT show the headline with a placeholder name.
14. IF the Published_View request fails for a reason other than unavailability, THEN THE Desk_App SHALL show a retryable error with a "Try again" button, move focus to it, and show no raw status codes or response bodies.
15. WHERE the disk is a Kiro_Edition disk, THE Sleeve_Screen SHALL follow Open Decision 10 for the edition treatment beyond the lavender printed sleeve with a stamp.

### Requirement 7: Recipient CRT reading screen

**User Story:** As a recipient, I want the machine to read the disk before I open it, so that opening it feels like a moment.

#### Acceptance Criteria

1. WHEN the Recipient opens the disk from the Sleeve_Screen, THE Desk_App SHALL show the CRT reading screen with a boot-style log and a `role="progressbar"` named "Reading disk", built from the Published_View already loaded.
2. THE CRT reading screen SHALL generate its log from the published item counts (photos, letters, links) and fixed phrases, and render any disk name or creator name only as plain uppercase text, truncated to fit (pending Open Decision 13).
3. WHEN the log has finished, THE CRT SHALL show "DISK READY." and THE Desk_App SHALL enable an "Open the disk" button that leads to the Desk.
4. WHEN the CRT shows "DISK READY.", THE Desk_App SHALL announce "Disk ready" through a `role="status"` Live_Region.
5. WHILE Reduced_Motion is set, THE CRT reading screen SHALL show the ready state immediately with no typing, progress animation or cursor blink.
6. THE CRT reading screen SHALL NOT claim that "your files stay in this browser tab", because "Keep this" saves items to the Recipient's device, and SHALL say instead that nothing is installed and nothing is saved to the computer unless the Recipient chooses "Keep this".
7. THE CRT reading screen SHALL NOT make a second Backend request for the Published_View.
8. THE CRT SHALL remain the only place that uses phosphor green and the VT323 font, and SHALL expose none of its decoration to assistive technology.
9. WHEN the Published_View holds no files, THE CRT reading screen SHALL log "FOUND 0 ITEMS" in the same format and still show "DISK READY.".
10. THE CRT reading screen SHALL play the reading sound only after the Sound_Engine has been initialized by the Sleeve_Screen gesture, and SHALL honor the Mute_Preference.

### Requirement 8: Recipient desk

**User Story:** As a recipient, I want to see what I was given laid out on a desk, so that I can look at each thing.

#### Acceptance Criteria

1. THE recipient Desk SHALL show the CRT (disk name, item count, "DISK READY"), the disk, "From <creator>" text, a top bar and the Published_View's files as Polaroids, letters and tags on a desk surface (felt by default).
2. THE recipient Desk SHALL contain no Add, Edit, Remove, Save, Rename, Share, capacity meter or upload controls.
3. THE recipient Desk SHALL contain no taskbar, Start menu, system tray, clock or "Guided tour" control.
4. THE recipient Desk SHALL place objects with the layout of Phase 4 (`deskLayout`) for any count from 0 to 100, with deterministic jitter derived from `fileId`, rotation within -6 and +6 degrees, vertical scrolling for large counts, and DOM order equal to visual order.
5. THE recipient Desk SHALL render each photo as a `button` with an accessible name stating the kind and the file name, each letter as a `button` with an accessible name stating the kind and the first line, and each link as an `a` element whose accessible name includes the label and the host.
6. THE recipient Desk SHALL show a link's host and not its full URL, open it in a new tab with `rel="noopener noreferrer"`, and render the `a` only when the URL protocol is `http` or `https`, even though the Backend validated it on write.
7. THE recipient Desk SHALL render note text, link labels and file names as text and SHALL NOT use `dangerouslySetInnerHTML` or any HTML or Markdown interpretation for them.
8. WHEN the Published_View holds zero files, THE recipient Desk SHALL show the dashed outline "nothing on the desk yet" and a sticky note saying the disk is empty and the creator may still be filling it, using the creator name from Requirement 6.1 and 6.2.
9. WHEN the Published_View holds exactly one file, THE recipient Desk SHALL center that object and show it larger.
10. THE recipient Desk SHALL provide an "Eject" control that returns to the Sleeve_Screen and moves focus to its `h1`.
11. THE recipient Desk SHALL provide the mute control "Mute sounds" with `aria-pressed`, per Phase 4 Requirement 14.3, and SHALL NOT show a text such as "Sound on" that changes the control's name.
12. THE recipient Desk SHALL show photo Polaroids from the Preview_URL with the file name as caption in Caveat, and a placeholder with the file name while a Preview_URL is loading or after it fails.
13. WHEN a Preview_URL expires or an image fails to load, THE Desk_App SHALL request the Published_View again once, replace the URLs in memory, and SHALL NOT loop on repeated failure.
14. THE recipient Desk SHALL keep Preview_URLs in memory only.
15. THE recipient Desk SHALL show a short hint line of at least 12px that Tab moves between items, Enter opens one and Esc puts it back.
16. WHERE the disk is a Kiro_Edition disk, THE recipient Desk SHALL follow Open Decision 10 for the edition treatment.
17. THE recipient Desk SHALL meet WCAG 2.2 AA contrast for every text on felt, walnut and slate, including the small mono labels at reduced opacity.

### Requirement 9: Recipient opened-item modal

**User Story:** As a recipient, I want to open a photo or letter and read it properly, so that I can take it in.

#### Acceptance Criteria

1. WHEN the Recipient activates a Polaroid or a letter, THE Desk_App SHALL open the Item_Modal on `ModalShell` with `role="dialog"`, `aria-modal="true"` and an accessible name.
2. WHILE the Item_Modal is open, THE Desk_App SHALL keep keyboard focus inside it and make the rest of the page inert to assistive technology.
3. WHEN the Recipient presses Esc or activates the "Put it back" button, THE Desk_App SHALL close the Item_Modal and return focus to the object that opened it.
4. THE Item_Modal SHALL show a photo with its caption, file name and size, and a letter in full in Courier Prime with any signature in Caveat.
5. THE Item_Modal SHALL rotate by 1 degree or less, and SHALL show a letter's text as plain text.
6. THE Item_Modal SHALL contain a Keep_Action (Requirement 10) and SHALL contain no Edit or Remove control.
7. WHILE Reduced_Motion is set, THE Item_Modal SHALL open and close without animation.
8. WHEN the Published_View is replaced while the Item_Modal is open and the opened file is no longer in it, THE Desk_App SHALL close the modal and move focus to the next Desk_Object.
9. THE Item_Modal SHALL meet WCAG 2.2 AA contrast for the "Keep this" and "Put it back" buttons on the dimmed overlay.

### Requirement 10: Keep this (per-item download)

**User Story:** As a recipient, I want to keep one photo or letter, so that I have it after the link is gone.

#### Acceptance Criteria

1. WHEN the Recipient activates "Keep this" on an opened photo, THE Desk_App SHALL request a fresh Signed_Download_URL from the Backend for that file and start the download in the same window (provisional route `POST /shared/files/{fileId}/download`).
2. THE Backend SHALL classify a download request in the order of Requirement 4.2 (a) to (e) and SHALL create the download URL only when access is granted and the file passes the Generation_Filter for the current published generation. IF the presented token is the disk's current token and sharing is off, THEN THE Backend SHALL respond 410 `LINK_OFF`. In every other refusal, including a file that does not pass the Generation_Filter, THE Backend SHALL respond 404 `NOT_FOUND` as for an unknown Sharing_Token.
3. THE Backend SHALL pass the sanitized original file name to `createDownloadUrl` through a new OPTIONAL input `downloadName`. WHEN `downloadName` is omitted, `createDownloadUrl` SHALL keep today's behavior (`response-content-disposition` exactly `attachment`). Only the Recipient route SHALL pass `downloadName`, producing `attachment; filename=...`, sanitized so control characters, quotes, path separators and non-ASCII characters cannot break the header (header injection) and an empty result falls back to a generic name with the right extension.
4. THE Backend SHALL create the download URL with the `Content-Type` stored for the photo, so that the browser never renders it as HTML or script.
5. WHEN the Recipient activates "Keep this" on a letter, THE Desk_App SHALL save its text as a plain-text file named from the letter's title, per Open Decision 12.
6. WHEN the Recipient activates the Keep_Action on a link, THE Desk_App SHALL follow Open Decision 12.
7. WHEN a Keep_Action starts, THE Desk_App SHALL announce "Download started" through a polite Live_Region.
8. IF the download request fails with a network or server error, THEN THE Desk_App SHALL show a `role="alert"` message in the Desk_App's own wording and keep "Keep this" available for a retry.
9. IF the download request returns the Revocation response approved in Open Decision 4 (410 `LINK_OFF`), THEN THE Desk_App SHALL show the Link_Unavailable_Screen after announcing "This disk was taken back" or the matching text.
10. THE Desk_App SHALL NOT offer "Keep everything", "Download all" or any bulk action.
11. THE Desk_App SHALL keep the download URL in memory only and SHALL NOT log, display or store it.
12. THE Backend SHALL create no more than one Signed_Download_URL per Keep_Action request and SHALL limit its lifetime to the value approved in Open Decision 3 (60 seconds).

### Requirement 11: Link unavailable

**User Story:** As a recipient with a link that does not work, I want a calm explanation and a next step, so that I do not think my computer is broken.

#### Acceptance Criteria

1. WHEN the Backend answers that a Share_Link opens no disk, THE Desk_App SHALL show the Link_Unavailable_Screen with the CRT reading "A:\ NO DISK FOUND", a plain-language reason, and "INSERT DISK_".
2. THE Link_Unavailable_Screen SHALL show a single `h1`, an explanation in plain words, a "Make your own disk" button that leads to the Landing screen, and the sticky note "nothing's wrong with your computer".
3. THE Link_Unavailable_Screen SHALL expose its CRT message through a `role="alert"` region and move focus to the `h1`.
4. THE Link_Unavailable_Screen SHALL show only the reasons that approved Open Decision 4 allows (a link that was taken back for 410 `LINK_OFF`, and one generic reason for every 404) and SHALL NOT reveal whether any other disk exists.
5. THE Link_Unavailable_Screen SHALL contain no disk name, creator name or file information.
6. THE Link_Unavailable_Screen SHALL NOT show a "try again" control for an unavailable result and SHALL show one only for a network or server error (Requirement 6.14).
7. THE Link_Unavailable_Screen SHALL render the CRT line in amber for the "INSERT DISK_" prompt and phosphor green only inside the CRT.
8. THE Link_Unavailable_Screen SHALL render text on the felt surface at WCAG 2.2 AA contrast, including the reduced-opacity explanation text.
9. IF a Recipient lookup misses because the index has not yet caught up, THEN THE Desk_App SHALL show the generic Link_Unavailable_Screen with no retry control and no wording that distinguishes it from any other unavailable result.

### Requirement 12: Creator preview of the recipient view

**User Story:** As a creator, I want to see what my recipient will get, so that I can check it before I send the link.

#### Acceptance Criteria

1. THE Desk_App SHALL offer a "Preview" action to the creator on the Desk (and in the Disk Editor if Open Decision 11 builds it), wired as Open Decision 5 chooses (pending Open Decision 5).
2. WHEN the creator activates "Preview", THE Desk_App SHALL show the Recipient screens (Sleeve_Screen, CRT reading screen, Desk) with the Published_View, so the content shown is the last saved version.
3. WHILE Preview_Mode is active, THE Desk_App SHALL show a visible "Preview" banner as text, say "Showing your last saved version. Save to include recent changes." when the disk has unsaved changes, and provide a "Back to editing" control that returns the creator to the screen they came from.
4. WHILE Preview_Mode is active, THE Desk_App SHALL use the creator-appropriate headline wording only where Open Decision 5 says so, and SHALL otherwise show the recipient headline "<creator> sent you something." so the creator sees exactly what the Recipient sees.
5. WHILE Preview_Mode is active, THE Desk_App SHALL hide the Keep_Action or show it as disabled with a visible reason, and SHALL start no download.
6. IF the disk is a Never_Saved_Disk, THEN THE Desk_App SHALL show a message that nothing has been saved yet and offer "Back to editing", and SHALL NOT show an empty recipient desk as if it were saved.
7. THE Desk_App SHALL load the preview without requiring that sharing is on, if Open Decision 5 selects a creator-authenticated preview.
8. THE Desk_App SHALL NOT expose the Sharing_Token or a Share_Link to the preview screens unless Open Decision 5 selects opening the real link.
9. WHILE Preview_Mode is active, THE Desk_App SHALL keep the Management_Token only in the existing store and SHALL NOT place it in any URL.
10. WHEN the creator leaves Preview_Mode, THE Desk_App SHALL return focus to the control that started the preview.
11. THE Desk_App SHALL show the same disk, the same items and the same order in Preview_Mode as the real Recipient flow shows for the same published generation.

### Requirement 13: My Disks sharing status and entry points

**User Story:** As a creator, I want to see which of my disks are shared and open the Share dialog from the shelf, so that I can manage links in one place.

#### Acceptance Criteria

1. THE My Disks shelf SHALL show a "Share" action on every disk, in addition to Edit, Rename and Delete, as a real `button` with an accessible name that includes the disk name.
2. THE My Disks shelf SHALL show the status "Shared" when `sharingEnabled` is `true` and `savedAt` is present, "Link off" when `sharingEnabled` is `false` and `savedAt` is present, and "Never saved" when `savedAt` is absent, and SHALL replace the Phase 4 wording that forbade sharing statuses (Phase 4 Requirement 9.2).
3. THE My Disks shelf SHALL show the status as text and not by color alone.
4. WHEN the Share dialog changes a disk's sharing state, THE Desk_App SHALL update that disk's status on the shelf without a page reload.
5. WHEN the creator closes the Share dialog, THE Desk_App SHALL return focus to the "Share" button of the same disk, or to the next card's action if the disk no longer exists.
6. WHEN the creator deletes a disk, THE Desk_App SHALL leave the Share_Link unreachable (Requirement 1.12).
7. WHERE the Disk Editor includes a Send step (pending Open Decision 11), THE Send step SHALL show the same Share_Link, "Copy link" and sharing switch as the Share dialog, from one shared component, with the same announcements.
8. WHERE the Disk Editor includes a Send step, THE Send step SHALL be reachable by keyboard in order after the Fill step and SHALL not block saving or leaving the editor.
9. THE Desk_App SHALL display each count and size exactly as the creator API returns it and SHALL NOT call the Recipient API from My Disks.

### Requirement 14: Security, privacy and abuse limits

**User Story:** As a creator and a recipient, I want links that cannot be guessed, secrets that never leak into logs, and limits that stop casual abuse, so that unlisted really means unlisted.

#### Acceptance Criteria

1. THE Backend SHALL create each Sharing_Token with at least 256 bits that cannot be guessed without the server secret (a secret of at least 32 bytes from `crypto.randomBytes(32)`), and SHALL store only the token's SHA-256 hash and the `shareCounter`.
2. THE Backend SHALL accept a Sharing_Token only if it matches the token format (43 base64url characters), and SHALL answer a malformed token as it answers an unknown token without a database call.
3. THE Backend SHALL use separate key prefixes (`SHARE#` and `MGMT#`) so that a Management_Token presented as a Sharing_Token finds nothing, and the reverse.
4. THE Backend SHALL write no Sharing_Token, Management_Token, hash, Signed_Download_URL, note text, link URL or label, or file name to any log, including error logs.
5. THE Backend SHALL return generic error bodies for Recipient operations and SHALL NOT echo any value from the request.
6. THE Backend SHALL treat every Recipient operation as read-only and SHALL NOT write to DynamoDB or S3 in a Recipient operation.
7. THE Backend SHALL send no new CORS header that is not already allowed by the API (`Content-Type`, `Authorization`) unless a further template change is approved (approved Open Decision 6 covers only the `ShareTokenSecret` parameter).
8. WHERE Open Decision 7 (pending) selects stage-level throttling, THE Backend SHALL apply the chosen request limits to Recipient operations without changing responses of normal use.
9. THE Desk_App SHALL show every Backend failure as its own wording from the single mapping of Phase 4 Requirement 13.16, extended with codes added in this phase, and SHALL show no raw status codes, stack traces or response bodies.
10. THE Desk_App SHALL send no network request from a Recipient screen to any origin except the configured Backend API base URL, the Preview_URL and download URL hosts, and the font host chosen in Phase 4.
11. THE Desk_App SHALL show the creator, in the Share dialog, that anyone with the link can see the saved disk.

### Requirement 15: Accessibility, motion and design conformance for the new screens

**User Story:** As a recipient or creator using a keyboard, screen reader or reduced-motion setting, I want every new screen to be fully usable, so that sharing is open to everyone.

#### Acceptance Criteria

1. THE Desk_App SHALL make every new screen (Share dialog, recipient Sleeve_Screen, CRT reading screen, Desk, Item_Modal, Link_Unavailable_Screen, Preview banner) operable with the keyboard alone, in a visual top-to-bottom, left-to-right tab order.
2. THE Desk_App SHALL show a visible 3px mustard focus ring on controls on felt and an ink focus ring on `.on-paper` panels.
3. WHILE Reduced_Motion is set, THE Desk_App SHALL replace every animation on the new screens (sleeve rise, disk slide, boot log, progress sweep, cursor blink, modal transitions) with an instant change.
4. THE Desk_App SHALL announce link copying, sharing on and off, "Disk ready", download start and every error through Live_Regions, and SHALL NOT convey any state by color alone.
5. THE Desk_App SHALL make every new control at least 24 by 24 CSS pixels.
6. THE Desk_App SHALL show no horizontal scrolling at a 320 CSS pixel viewport on any new screen, including at 200% text zoom.
7. THE Desk_App SHALL use Fraunces for headlines and buttons, Caveat for disk labels, photo captions and short notes only, Courier Prime for letter body text, IBM Plex Mono for small system labels, and VT323 on the CRT only, and SHALL NOT set a paragraph in Caveat.
8. THE Desk_App SHALL render buttons flat, square-cornered with a hard offset shadow, and SHALL NOT use gradients on UI chrome, rounded SaaS cards, Windows 95 chrome, emoji as icons, or phosphor green outside the CRT.
9. THE Desk_App SHALL set text on the Kiro purple plastic in white or cream and never ink.
10. IF a pairing from the approved frames fails WCAG 2.2 AA contrast, THEN THE Desk_App SHALL adjust that pairing and record the change in the build journal (Phase 4 Requirement 15.3).
11. THE Desk_App SHALL keep the small mono labels on the new screens at 12px or larger, even where the frames use 10px or 11px.

### Requirement 16: Reuse of Phase 4 components and the data-source seam

**User Story:** As the developer, I want the recipient screens built from the existing components, so that the two sides look and behave as one product.

#### Acceptance Criteria

1. THE Desk_App SHALL build the recipient screens from the Phase 4 Display_Components and SHALL NOT duplicate their markup.
2. WHERE a Phase 4 screen reads the store or calls the creator API directly (`SleeveScreen`, `CrtReadingScreen`, `Desk` take a `diskId` and read the store), THE Desk_App SHALL extract a presentational layer that takes the disk, files and handlers as props, and SHALL supply the creator Data_Source and the recipient Data_Source separately.
3. THE Desk_App and Backend SHALL keep every existing test passing, except where an expectation must change for intentional Phase 5 behavior. New tests MAY be added, and ONLY the affected expectations MAY be updated; unrelated tests need not stay untouched if the new behavior makes them incompatible, and each updated expectation SHALL be listed in the build journal. The known affected expectations are: the `MyDisks.a11y` assertion that no 'Share' or 'Link off' text appears (Requirements 13.1 and 13.2) and the route-coverage list in `deletingMatrix` (new routes need matrix rows or documented exemptions).
4. THE recipient Data_Source SHALL hold the Published_View and the Sharing_Token in its own slice, apart from the creator slices.
5. THE creator Desk's controls (add, edit, remove, Save, rename) SHALL remain separate components that the recipient Desk does not import.
6. THE Desk_App SHALL use `deskLayout`, `accessibleNames`, `links`, `diskOptions` and `errorMessages` for the recipient screens, and SHALL extend `errorMessages` with the new codes in the same single mapping.
7. THE Desk_App SHALL add no dependency without the user's approval, and SHALL use the existing Zustand, Tailwind v4, Vitest, Testing Library, `user-event` and `axe-core`.

### Requirement 17: Testing and quality gates (pending Open Decision 9)

**User Story:** As the developer, I want light but real checks built in as each part lands, so that revocation and the generation filter are proven and accessibility does not regress.

#### Acceptance Criteria

1. THE Backend SHALL include unit and property tests for the Generation_Filter that cover Requirement 4.13 to 4.16, using the existing in-memory fakes and `fast-check`.
2. THE Backend SHALL include tests that after sharing is turned off every Recipient operation refuses, that turning it on again restores the same Share_Link, and that a deleted disk and an unknown token produce identical responses.
3. THE Backend SHALL include tests that a Recipient response contains none of the forbidden fields in Requirement 4.7 and 4.9, and that no log output contains a token, URL or file content.
4. THE Backend SHALL include a test that every new creator route declares its behavior for a disk being deleted (the existing deleting-matrix test).
5. WHEN a Recipient or sharing screen is added, THE Desk_App SHALL include an automated `axe-core` check with no serious or critical violations, and keyboard-flow tests for: opening the Share dialog and returning focus, copy and turn off with announcements, the sleeve to desk journey, opening and closing the Item_Modal with focus return, "Keep this", and the Link_Unavailable_Screen.
6. THE Desk_App SHALL include a Reduced_Motion check for the new screens, and a check that the Sharing_Token, Signed_Download_URLs and Management_Token never appear in console output during the checked flows.
7. THE Desk_App SHALL include a check that the recipient Desk renders each object as a `button` or `a` with an accessible name, and that tab order equals visual order for 0, 1, 8 and 100 items.
8. THE project SHALL include a local scripted journey (`backend/scripts/phase5-journey.sh`, in the style of the earlier phases) that creates a disk, saves, shares, reads the Published_View, edits without saving, confirms the view did not change, turns sharing off and confirms refusal.
9. THE project SHALL include a browser smoke check of the recipient journey through the chrome-devtools MCP against the local stack (Reduced_Motion, 320 px width, focus ring, console clean), and a short written manual screen-reader checklist for sharing, arrival, reading, opening an item, keeping an item and the unavailable screen.
10. THE project SHALL run `npm test` and `npm run typecheck` in `backend/` and `frontend/` without failure after every delivery step.
11. THE Backend SHALL include tests using a fake file store with a page size of 1 and a hook that runs a Save and creator edits between pages, proving the response equals the generation-N set, and tests that use a fake index that lags (a new token not yet found, and an old hash still found after regeneration or after turning sharing off) proving the responses in Requirements 4.2 and 4.8.

## Open Decisions

Decisions 1, 2 (transport), 3, 4, 6 and 8 are approved and marked "Status: Approved" below. The rest are open and marked "Status: Open". A few terms first, in plain words:

- **Hash.** A one-way scramble of a secret. The Backend can check "does this secret match?" by scrambling what it was given and comparing, but it cannot turn the scramble back into the secret.
- **GSI (Global Secondary Index).** A second way to look things up in the DynamoDB table. `GSI2` lets the Backend find a disk from a Sharing_Token hash. A GSI is updated slightly after the main table, so a read through it can be a moment out of date. A **strongly consistent read** asks the main table directly and is never out of date.
- **Signed URL.** A web address to a private S3 file that carries a built-in permission and an expiry time. Anyone holding it can fetch the file until it expires. The Backend cannot cancel one it has already handed out.
- **Referer header.** When a page loads an image or opens a link, the browser tells the destination which page the visitor came from. A **Referrer-Policy** controls how much of that is sent.
- **Route.** One address the Backend answers, such as `GET /shared/disk`. `template.yaml` already forwards every address to the single Lambda, so a new route is code only.
- **Throttling.** A limit on how many requests per second API Gateway accepts. It is a setting on the existing API, not a new service.

### Which decisions gate backend work

Approved by the user (final):
- Decision 1: token created on first share; derived as HMAC-SHA256 with a 32-byte server secret from `crypto.randomBytes(32)`; confirmed regeneration ("Make a new link"). This is option B, option 2 and regeneration (ii).
- Decision 2, token transport only: `Authorization: Bearer` header.
- Decision 3: Keep this URL minted on demand with a 60 second lifetime; previews stay at 5 minutes.
- Decision 4: 410 `LINK_OFF` only when sharing is off; 404 for every other case; the Share switch is disabled for never-saved disks (option 3 for recipients, (a) for the dialog).
- Decision 6: code-only backend changes plus one `template.yaml` change, the `ShareTokenSecret` NoEcho parameter. The throttling row stays tied to Decision 7.
- Decision 8: delivery order as listed below.
- The `needsNewLink` behavior (Requirements 1.16 and 2.20) and the `sam local` NoEcho check in delivery step 1.

Open (decided at their UI step; each keeps its options and recommendation below):
- Decision 2, URL shape: recommended fragment `/d#s=<token>`, left in the URL. Confirm before the recipient-flow step (delivery step 5).
- Decision 5 (preview): recommended B. Decided at the preview step (delivery step 6). The route is code-only and reuses the same read path.
- Decision 7 (abuse limits): recommended A. Throttling can wait until Phase 6.
- Decision 9 (how to test): recommended as in Requirement 17, which already encodes it.
- Decision 10 (recipient Kiro Edition treatment): recommended A. Decided at the recipient-flow step (delivery step 5).
- Decision 11 (Send step): recommended A. Decided at the optional last step (delivery step 7).
- Decision 12 ("Keep this" for letters and links): recommended letters (a), links (a). Decided at the item-modal step (delivery step 5).
- Decision 13 (creator text on the recipient CRT): recommended (a). Decided at the recipient-flow step (delivery step 5).

The `linkReady` probe and the snapshot rules are already specified in Requirements 1.15, 2.19 and 4.6 and are not open.

### Open Decision 1: When the sharing token is created, regeneration, and how it is stored

Status: Approved. Create on first share, HMAC-SHA256 derived token with a 32-byte secret from `crypto.randomBytes(32)`, confirmed regeneration.

The tension: `tech-conventions.md` and `aws-security-cost.md` say to store token **hashes** and never raw tokens. The Share dialog (frame `mKPu9TjDn2kgpohwgc4aLg`) must show the link **every time it opens**, and a hash cannot be turned back into the link. The frame's own copy also promises "Turn it back on to use the same link again", which means the token has to survive turning the link off.

How this differs from the Management_Token: the Management_Token is shown **once**, at first creation, and the creator keeps it in their browser (or bookmarks it). It controls everything, so it is never stored in recoverable form. A Sharing_Token only lets someone **read the last saved version** of one disk, and the creator hands it to other people on purpose. Losing the management token loses the creator's disks. Losing track of a share link only means the creator needs to see it again.

**When to create it**

| Option | Description | Tradeoffs |
|---|---|---|
| A. With the disk, at creation | Every disk has a token from the start. | Simple lookup. Changes Phase 2 create. Existing disks still need a lazy path, so there are two code paths. |
| B. On first share | The first "Turn link on" creates the token and writes `GSI2PK`. | Disks never shared have no token. One path for old and new disks. |
| C. On first Save | The token appears with the first publish. | Couples sharing to Save, and a disk saved but never shared still gets a token. |

**How to let the dialog show the link again**

| Option | Description | Tradeoffs |
|---|---|---|
| 1. Store a recoverable token | Keep the token on the Disk_Item next to its hash. | Simplest, and "same link again" works. **Contradicts the steering rule** (hash only), so the steering must be amended on purpose. Anyone who can read the table can read every share link. |
| 2. Derive the token | The token is computed from a server secret plus the disk id and a counter (an HMAC). Only its hash and the counter are stored. | Meets "hash only stored" and "same link again". Needs **one server secret** (a SAM parameter, like the existing MinIO secret). If the secret leaks together with table data, links can be recomputed. Changing the secret breaks every link. |
| 3. Show once, then regenerate | Display at creation and never again. To see a link, make a new one. | Keeps hash-only. **Breaks "same link again"** and the dialog frame. Creators who forgot to copy must invalidate a link they may already have sent. |
| 4. Hold it in the creator's browser | Remember the token client-side per disk, like the Management_Token. | Hash-only on the server. Lost when the creator uses another browser or clears storage, and then option 3 is the fallback. Adds a second token store to keep separate from the first. |

**Regeneration ("Make a new link")**: (i) not in the MVP, or (ii) a confirmed action that replaces the hash and so breaks the old link. Useful if a link leaks. Needs a counter under option 2, and under options 1 and 4 it is a simple replace.

Approved: create on first share (B), derive the token (option 2), and offer regeneration (ii) as the one way to cancel a leaked link. Option 2 keeps the hash-only rule and the "same link again" behavior at the price of one secret. If the user would rather avoid a secret, option 1 is the simplest and needs the steering amendment. Requirements 1.3 to 1.8, 1.13, 2.17 and 14.1 now describe the approved option (option 2 with regeneration (ii)); the alternatives above are kept as history.

#### How regeneration works with a derived token

This is the approved design for Decision 1 (option 2 with regeneration (ii)).

- **The token is computed, not stored.** `token = base64url(HMAC-SHA256(server secret, "share:" + diskId + ":" + shareCounter))`. An HMAC is a one-way scramble that needs a secret key. The result is 32 bytes, which is 43 base64url characters. The token cannot be guessed because of the server secret (generated from at least 32 bytes of secure randomness), not because each token is random on its own.
- **The Disk_Item stores two sharing facts.** `shareCounter` (an integer) and `GSI2PK = SHARE#<SHA-256 of the current token>`. The token itself is never stored. To show the link, the Backend recomputes the token from the secret, the `diskId` and the counter.
- **"Make a new link" is one conditional UpdateItem.** The condition is `shareCounter = :expected` and no Deleting_Marker. The effect is `shareCounter = shareCounter + 1` and `GSI2PK` set to the hash of the new token. Nothing else on the Disk_Item changes.
- **The old token stops working at once.** Requirement 4.2 compares the hash of the presented token with the stored `GSI2PK` on a strongly consistent read of the Disk_Item. After regeneration the stored value is the new hash, so the old token no longer matches, even if `GSI2` still briefly returns the old entry. No denylist, extra item or cleanup is needed.
- **Turning sharing off and on does not change the counter**, so the same link returns. Regeneration works whether sharing is on or off, and it does not change `sharingEnabled`.
- **Rotating the server secret would break every link.** It is a break-glass action and not a feature. The secret would be a SAM parameter with `NoEcho` (so its value is hidden in the console and in deploy output). That is the `template.yaml` change approved under Open Decision 6.
- **Wording note.** Requirements 1.3 and 14.1 were updated to describe HMAC-SHA256 derivation from a server secret created with `crypto.randomBytes(32)`.

### Open Decision 2: Recipient URL shape, token transport, Referer and separation from the management token

Status: Transport approved (`Authorization: Bearer` header). URL shape open; recommended: fragment, left in the URL, confirm before the recipient-flow step.

`docs/design/screens.md` suggests `/d/<sharingToken>` (a path). The Share dialog frame shows `floppygram.app/d/k8XqP…R2m4`. Phase 4 puts the **management** token in the URL **fragment** (`#t=`, the part after `#`, which browsers never send to a server) and strips it. `screens.md` also says the management token is never in a URL, which Phase 4 resolved by allowing the fragment.

| Option | Description | Tradeoffs |
|---|---|---|
| A. Path: `/d/<token>` | Matches the frame. | The token reaches the hosting provider's request logs and may appear in analytics. Needs a Vercel rewrite so a reload of `/d/...` returns the app. Referrer-Policy matters most here. |
| B. Fragment: `/d#<token>` (or `/#s=<token>`) | The browser never sends the fragment to Vercel. | Keeps the token out of hosting logs and out of the `Referer` header by design. Differs from the frame's displayed link. Some chat apps or link cleaners may drop a fragment. If the key is `#t=` it collides with the management fragment, so the key must differ (`#s=`) and `consumeTokenFromFragment` must ignore it. |
| C. Path, with strict handling | Path as in A, plus `no-referrer`, a promise not to log it, and the token moved out of the path before any Backend call. | A middle option. Still reaches hosting logs. |

Separate from the page address, the Desk_App must also pass the token **to the Backend**. Options: in the `Authorization: Bearer` header (no template change, already allowed by CORS, keeps it out of API Gateway and Lambda path logs, mirrors Phase 2), in a POST body, or in the API path (logged). Recommendation: the header.

Common to every option:
- Referrer: a `no-referrer` policy on every page (a `<meta name="referrer">` tag locally, and a header in Phase 6 `vercel.json`) so S3 image and download requests do not carry the link (Requirement 5.7).
- Same-browser creators: the recipient flow keeps the token in memory only, uses separate types and storage keys, and never touches the Management_Token (Requirements 5.2 to 5.6).
- `noindex` on recipient pages (Requirement 5.8).

Recommendation: B (fragment) with the header for the API call, because it keeps the secret out of server logs and the Referer header without relying on every later config being right. If the user prefers the frame's `/d/<token>` look, A with the header and a strict `no-referrer` is acceptable. Either way the Phase 6 Vercel config needs a rewrite so the route loads on a fresh visit.

### Open Decision 3: Revocation semantics and signed download URL lifetime

Status: Approved. Keep this URL minted on demand, 60 seconds; previews stay 5 minutes.

Fixed by the data model: turning the link off sets `sharingEnabled = false`. Every **new** Recipient request after that is refused (Requirement 3.1 to 3.3). The known limit (in `aws-security-cost.md` and in the dialog copy) is that a Signed_Download_URL already issued still works until it expires. Phase 3 previews last **5 minutes**.

| Option | Description | Tradeoffs |
|---|---|---|
| A. Keep 5 minutes for everything | Previews and "Keep this" both use the Phase 3 value. | No new constant. A revoked link can still expose a photo URL for up to 5 minutes. |
| B. Shorter for recipients | For example 60 seconds for "Keep this" and 5 minutes for previews. Mint the "Keep this" URL **when the button is pressed**, so Revocation applies to it immediately. | Narrows the window where it matters most (a download), at the cost of one extra request per click. Previews need refreshing on image error, which Requirement 8.13 already allows. |
| C. Shorten previews too | One or two minutes for previews. | Smaller window. More refresh calls. A desk left open breaks sooner. |

Related fact: the Backend already receives the photo's `fileName` when it creates a download URL but does not use it, so a kept photo would download under its S3 key. Requirement 10.3 adds an optional `downloadName` input to `createDownloadUrl`. Only the Recipient route passes it, and the default behavior (`attachment` exactly) is preserved, so the existing `objectStore` test is unaffected.

Also decide what happens to a desk that is already open when the link is turned off: Requirement 3.7 shows the unavailable screen on the next request (after a Keep click, an image refresh or a reload) and does not poll.

Approved: B. It keeps previews working and gives "Keep this" a Revocation check at click time.

### Open Decision 4: Never-saved disks, "off" versus "missing", and what Link unavailable may reveal

Status: Approved. 410 `LINK_OFF` only when sharing is off; 404 for every other case; Share switch disabled for never-saved disks.

Facts: a Never_Saved_Disk has `publishedGeneration` 0 and no `savedAt`. The Link unavailable frame distinguishes "off" ("The owner turned this link off") from "missing". `screens.md` warns that "off" must not reveal which disks exist. A token is 256 bits, so guessing a live token is not possible, but the response still has to be chosen.

What a recipient sees for each case:

| Case | Option 1: distinct | Option 2: one generic screen | Option 3: only "off" distinct |
|---|---|---|---|
| Unknown or malformed token | missing | missing | missing |
| Deleted disk | missing | missing | missing |
| Link turned off | "taken back" | missing | "taken back" |
| Never saved | "not ready yet" | missing | missing |

How the Backend can answer: the same 404 for everything but "off" (which could be 403 or a body with a distinct code), or the same 404 for everything with the reason in the body. A distinct "off" is safe because only someone who already holds the real token can reach it, and the Backend keeps the token's hash while a link is off (Requirement 1.5).

For the creator's Share dialog on a never-saved disk: (a) the switch is disabled with "Save the disk first", or (b) the switch works and the Recipient sees the Never-saved answer. Requirement 4.10 says the Backend never answers a never-saved disk with an empty desk.

Approved: Option 3 for recipients (it matches the frame's friendlier "taken back" copy and the P2 note that a never-saved disk is "not yet shared") and (a) for the dialog so a creator cannot send a link that opens nothing. Option 2 is the most private and the simplest; it makes the frame's "off" variant unused.

### Open Decision 5: "Preview as recipient" for the creator

Status: Open. Recommended: B. Decided at the preview step.

Phase 4 chose no preview banner and kept the creator Desk as a working view (including unsaved changes). Phase 5 can show the **last saved version** through the recipient flow, because the Published_View now exists.

| Option | Description | Tradeoffs |
|---|---|---|
| A. No preview | The creator opens their own Share_Link to check. | Nothing new to build. Needs sharing on and a copied link. Never-saved disks cannot be checked. |
| B. Creator-authenticated preview | A route such as `GET /disks/{diskId}/preview` returns the Published_View for the owner, whether or not sharing is on. The Recipient screens render it with a "Preview" banner and "Back to editing". | The creator sees exactly what a recipient will see, with no link and no token exposure. One more route that reuses the same filter code. Keep this is disabled in preview. |
| C. Open the real link in a new tab | "Preview" opens the Share_Link. | Real end-to-end check. Needs sharing on, exposes the link to the creator tab, and mixes creator and recipient state in one browser. |

How preview differs from the real flow under B: the data comes from the creator-authenticated route (no Sharing_Token), a "Preview" banner and "Back to editing" are added, "Keep this" is disabled with a reason, and sound, headline and layout match the recipient flow. It shows the last saved version only (previewing unsaved work needs a creator working view and stays a stretch goal).

Recommendation: B.

### Open Decision 6: Backend and `template.yaml` changes (to approve before any code)

Status: Approved. Code-only backend changes plus the `ShareTokenSecret` NoEcho parameter.

Approved by the user: the code-only changes and the single `ShareTokenSecret` NoEcho parameter. Nothing has been changed yet; implementation starts only after the task list is approved.

| Change | Why | Needed? |
|---|---|---|
| New creator routes (read and set sharing state; optionally regenerate and preview) in `app.ts` and `modules/` | The creator has no way to create or turn off a link today | Yes, code only |
| New Recipient routes (read the Published_View; mint a download URL) | Recipients have no endpoint today | Yes, code only |
| A repository method to look a disk up through `GSI2` and then re-read it with a strongly consistent read | The index can lag behind a revocation, so the answer must come from the main table | Yes, code only |
| A file-store method that lists files for a published generation (the Generation_Filter) | `listWorkingFiles` returns the creator view and drops removed items, which a recipient may still see | Yes, code only |
| An optional `downloadName` input on `objectStore.createDownloadUrl` so the signed URL can carry the file name (default behavior and the existing `objectStore` test unchanged) | Kept photos would otherwise be named with their S3 key | Yes, code only |
| `GSI2` on the table | Already defined (projection ALL). The local table script already creates it | No change |
| Catch-all route and CORS | `/{proxy+}` and `ANY` already forward every address. API CORS already allows `Content-Type` and `Authorization`. The Lambda's own CORS headers do the same | No change if the token travels in `Authorization` |
| IAM permissions | `DynamoDBCrudPolicy` covers the table and its indexes, and `S3CrudPolicy` covers signing downloads | No change |
| A new SAM parameter for a server secret | Needed by approved Open Decision 1 (derived token); named `ShareTokenSecret`, `NoEcho` | Yes (approved) |
| API throttling (`MethodSettings` on the stage) | Caps request rates on Recipient routes | Only if Decision 7 selects it (open; recommended: no) |
| A custom request header for the token | Only if the user rejects the `Authorization` header; it would need a CORS header change | Avoid |
| Existing tests | The route-listing test and the deleting matrix must be updated for the new routes | Yes, tests |

Approved: the code-only changes and the `ShareTokenSecret` parameter. The only remaining separate yes/no is the throttling row, tied to Open Decision 7. Frontend hosting config (the Vercel rewrite and `Referrer-Policy` header) belongs to Phase 6.

### Open Decision 7: Abuse limits that fit a hackathon

Status: Open. Recommended: A.

Facts: a 256-bit token cannot be guessed. Recipient requests cost Lambda and DynamoDB reads, and a Signed_Download_URL costs nothing until it is used. The free tier covers 1M Lambda requests a month.

| Option | Description | Tradeoffs |
|---|---|---|
| A. Entropy only | 256-bit tokens, format check before any database call, generic errors. | No configuration. Does not stop someone hammering the endpoint. |
| B. A. plus stage throttling | A few lines of `MethodSettings` on the existing API: for example a modest burst and steady rate for the whole stage. | No new service. Caps cost from a loop or a bored visitor. A limit applies to everyone at once, so a real recipient could be slowed during abuse. |
| C. Per-visitor rate limiting | Per-IP counters or AWS WAF. | New infrastructure and cost. Not justified at this scale. |

Recommendation: A for the MVP, with B as a one-line add before deployment (Phase 6) when the real limits are known. C is not recommended. No new infrastructure is proposed.

### Open Decision 8: Delivery steps

Status: Approved. Delivery order as listed.

Suggested order, each ending with `npm test` and `npm run typecheck` in the touched project, plus the axe check for any screen it adds. The user approves each step before it starts.

1. Open Decision 6 is approved. Build the backend sharing operations and the Generation_Filter read path with tests (no frontend), including the `ShareTokenSecret` NoEcho parameter and a `sam local` check that the parameter is accepted and its value is not echoed.
2. Recipient download operation and the filename change, plus the local `phase5-journey.sh`.
3. Frontend API module, Share dialog, and My Disks status and Share entry.
4. The data-source seam (extract props, keep all 386 tests green).
5. Recipient flow: route, Sleeve_Screen, CRT reading, Desk, Item_Modal, Keep this, Link unavailable.
6. Creator preview (depends on Open Decision 5).
7. Optional Send step (Open Decision 11).
8. Browser smoke check and the manual screen-reader checklist.

### Open Decision 9: How to test

Status: Open. Requirement 17 encodes the recommendation.

Existing tools: Vitest, `fast-check` (backend and frontend), Testing Library, `user-event`, `axe-core`, the in-memory fakes, the earlier `phaseN-journey.sh` scripts and the chrome-devtools MCP.

Recommendation, as in Requirement 17: property tests for the Generation_Filter (the published view after a Save equals the working view at that Save; unsaved edits never change it); unit tests for revocation, deletion and unknown-token equivalence, forbidden fields, and no secrets in logs; axe and keyboard flows for every new screen; a `phase5-journey.sh` against the local stack; a chrome-devtools smoke check (reduced motion, 320 px, focus ring, console clean, network shows no token in any URL the browser sends to S3); and a short manual VoiceOver checklist. Playwright stays out unless the user asks for it.

### Open Decision 10: Recipient Kiro Edition treatment

Status: Open. Recommended: A.

Phase 4 removed the edition chip, the spare sticker beside the desk disk and the CRT "KIRO EDITION" line for the **creator** screens, keeping the ghost sticker, sparkles, label line and the lavender printed sleeve on the disk and sleeve. The Magic Patterns Sleeve and Recipient desk frames still show the chip, the spare sticker and the CRT line.

| Option | Description | Tradeoffs |
|---|---|---|
| A. Keep Phase 4's quieter treatment on recipient screens | Disk art and sleeve only. The accessible name keeps "Kiro Edition". | One consistent look. The recipient moment is a little less celebratory. |
| B. Restore the chip, spare sticker and CRT line for recipients | As in the frames. | A bigger payoff for the person opening a Kiro disk. The components exist. Two looks to maintain, and a creator preview would need to match. |
| C. Restore only the CRT line | A small nod on the machine. | The CRT stays the only place for it, never tinted green outside it. |

Recommendation: A, for consistency with the decision the user already made.

### Open Decision 11: The "Send" step in the Disk Editor

Status: Open. Recommended: A.

The editor frame has Look, Fill and Send steps. Phase 4 built Look and Fill only. The creator Desk has no Share button (screens.md), so without a Send step the way to a link is "My disks, then Share".

| Option | Description | Tradeoffs |
|---|---|---|
| A. No Send step | Share lives on My Disks only. | Least work. One extra navigation after editing. |
| B. A minimal Send step | Reuses the Share dialog's content in the editor's paper panel. | Matches the designed journey ("make, fill, send"). Extra screen, tests and focus rules. |
| C. A "Share" button on the creator Desk | Opens the same dialog. | Small, but screens.md says the Desk has no Share button. |

Recommendation: A first, then B only if the earlier steps finish with time to spare (delivery step 7).

### Open Decision 12: What "Keep this" means for letters and links

Status: Open. Recommended: letters (a), links (a).

Photos download through a Signed_Download_URL. Letters and links have no file.

| Item | Options |
|---|---|
| Letter | (a) Save the text as a `.txt` file made in the browser (no Backend call, needs no extra route). (b) Offer no Keep for letters. |
| Link | (a) "Copy link" instead of download. (b) "Open link", which the tag already does. (c) No Keep for links. |

Recommendation: letters (a), links (a) with the button labelled "Copy link" so the label matches what happens.

### Open Decision 13: Text from the creator on the recipient CRT, and copy corrections

Status: Open. Recommended: (a).

Phase 4 Requirement 4.7 says the CRT shows only system text and not user-supplied content. The Phase 5 frames put the disk title, "FOR MAYA" and "FROM DAN" in the CRT log. Options: (a) follow the frames, rendering name and creator as plain, uppercase, truncated text (no HTML, no styling); (b) keep to system text only and show names beside the CRT instead. Recommendation: (a), since the frames are the approved design and the text is plain; this amends Phase 4's rule for the recipient CRT. Copy corrections (not decisions): the reading frame's "Your files stay in this browser tab" is replaced (Requirement 7.6); the frame's `10px` and `11px` mono labels become 12px (Requirement 15.11).

## Design Briefs for Undesigned States

For Magic Patterns, to be written by the user or requested as new frames. No visuals are invented in the app until they exist.

1. **Share dialog, more states.** First open on a never-saved disk (switch disabled, "Save the disk first"); copy failed (alert row, link selectable); working state ("Working…"); "Make a new link" confirmation as an alertdialog on cream paper; error row. Existing frame covers on, off and copied.
2. **Recipient desk, loading and error.** A sleeve-screen loading state and a retryable error state on felt, and a Keep this error notice inside the open modal.
3. **Recipient unavailable variants.** "Not ready yet" for a never-saved disk (approved Open Decision 4 answers a never-saved disk as unavailable with the generic 404, so this variant is likely not needed), and the same screen reached from a revoked desk.
4. **Preview banner.** A slim banner for the Recipient screens with "Preview", the saved-version note and "Back to editing", plus the disabled "Keep this" with its reason, and the never-saved preview message.
5. **Recipient Keep this states.** Idle, "Download started", failed, and the letter and link variants chosen in Open Decision 12.
6. **My Disks sharing.** The "Shared", "Link off" and "Never saved" status labels on the caption card and the Share button's place in the action row.
7. **Send step in the editor** (only if Open Decision 11 picks B): the frame exists; add the copy-failed and sharing-off states.
8. **Mute control on recipient screens.** A named "Mute sounds" button with pressed state in the desk bar in place of the frame's "Sound on" text.

## Conflicts and Findings Recorded

1. **Brief and steering.** `docs/project-brief.md` describes a Windows-style desktop for the recipient. The steering files replace it with the warm desk, small CRT and tactile objects. This spec follows the steering.
2. **Hash-only storage versus "show the link again".** The steering says store hashes only. The Share dialog needs the link on every open, and promises "the same link again". Resolved by Open Decision 1 (approved), not here.
3. **Path versus fragment.** `screens.md` says `/d/<token>` and that the management token is never in a URL. Phase 4 puts the management token in the fragment (`#t=`). If the sharing token also uses a fragment, the key must differ and the management reader must ignore it (Open Decision 2; transport approved, URL shape open).
4. **"Off" versus "missing".** The Link unavailable frame distinguishes them, and `screens.md` warns that doing so can reveal which links exist. Open Decision 4 (approved).
5. **Recipient edition treatment.** The frames show the chip, spare sticker and CRT line that Phase 4 removed. Open Decision 10.
6. **Preview framing.** Phase 4 chose no preview and forbade the recipient headline on the creator Sleeve (Phase 4 Requirement 3.8). Phase 5 can preview the saved version. Open Decision 5.
7. **Phase 4 components are not yet prop-driven.** `SleeveScreen`, `CrtReadingScreen` and `Desk` take a `diskId` and read the store and creator API, although Phase 4 Requirement 19.4 intended props. Reuse needs a presentational extraction (Requirement 16.2), and existing tests must stay green.
8. **Stored published size and counts.** `totalPublishedSize` is written on Save, but there is no published item count. Counts for the recipient are computed from the filtered file list (up to 100 active items).
9. **Index lag.** `GSI2` is eventually consistent, so access is decided from the main table and the stored `GSI2PK` match, never from the index copy (Requirements 1.15, 2.19, 3.2, 4.2, 4.8 and 11.9). DynamoDB Local hides lag, so the tests use a fake index that lags (Requirement 17.11).
10. **Existing download name is unused.** `createDownloadUrl` receives `fileName` and ignores it, so a kept photo would download under its S3 key. Requirement 10.3 adds an optional `downloadName` input that only the Recipient route passes. The default behavior is preserved and the existing `objectStore` test is unaffected.
11. **Frame details that do not carry over.** The recipient desk frame has a clock, "♪ Sound on" text, a "Guided tour" button, a Tag that is not a link, an inline modal with no focus trap, 10 to 11px labels and fixed pixel positions. The app uses a real `a`, `ModalShell`, `deskLayout`, a "Mute sounds" button, 12px labels, and no clock or tour. The "for Maya" label line is also omitted (Phase 4 Open Decision 9).
12. **Known gap: phones.** Recipients are likely to open links on phones. Mobile layouts and the guided tour are out of scope. This phase keeps only the Phase 4 baseline (no horizontal scrolling at 320 px, Requirement 15.6). A mobile recipient desk and the tour are the recommended follow-up. The 104px sleeve headline in the frame needs its own small-screen sizing to meet this baseline.
13. **Copy that contradicts behavior.** "Your files stay in this browser tab" (reading frame) is untrue once "Keep this" exists. Requirement 7.6.
14. **Hosting config belongs to Phase 6.** A single-page-app rewrite for the recipient route, and a `Referrer-Policy` header, are Vercel settings. Locally a `<meta>` tag covers the referrer policy. The Desk_App must work with both.
15. **Private-link notice still applies.** The creator's Management_Token handling (Phase 4 Requirements 2.1 to 2.9) is unchanged. A Sharing_Token is never described to the creator as a way to manage the disk.
