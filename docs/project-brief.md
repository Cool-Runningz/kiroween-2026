# Floppygram — Project Brief

> The original brief used the working name "Diskette". The project is now named Floppygram, and this copy uses that name throughout. The content is otherwise unchanged. Decisions made after the brief are listed in the addendum at the end.

> **Design update:** the visual direction was later replaced by the "hybrid" desk design. Where this brief describes a Windows-style desktop (taskbar, Start menu, overlapping windows, welcome screen with a Start action), follow `.kiro/steering/design-language.md` and `docs/design/` instead.

## 1. Project Overview

**Name:** Floppygram

**Hackathon:** Kiroween 2026 — Resurrection category.

**Concept:** Bring the floppy disk back to life as a personalized digital gift and keepsake experience.

Floppygram lets someone create a virtual floppy disk, customize its appearance, fill it with photos, notes, letters, and links, and share it with someone else.

The recipient opens the shared disk through a nostalgic retro computer interface and explores its contents.

The product is not intended to be a cloud storage replacement or a conventional file-sharing application with a retro skin.

The experience of creating, giving, receiving, and exploring a virtual floppy disk is the product.

## 2. Product Vision and Positioning

Floppygram brings a little nostalgia and personality back to digital sharing.

Instead of sending someone a collection of files or a generic folder link, users can package those things into a personalized virtual floppy disk and give it to someone.

Its value is making digital sharing feel:

- More personal.
- More intentional.
- More playful.
- More memorable.

The primary experience should be designed around creating a disk for someone else as a digital gift or keepsake.

Users should also be able to create disks for themselves and optionally share them.

The product does not need to solve a major unmet functional need. Its value is experiential and emotional.

## 3. Target Experience

The experience should feel like interacting with a small, nostalgic personal computer.

The user journey:

1. Visit Floppygram and enter through a welcome screen.
2. Arrive at a retro desktop.
3. Insert a blank floppy disk.
4. Format and customize the disk.
5. Add photos, notes, letters, and links.
6. Save and eject the disk.
7. Find the disk in My Disks.
8. Generate a sharing link.
9. Send the link to someone.
10. The recipient opens the link and explores the disk through the retro computer interface.

The recipient should land directly in the computer environment with the shared disk already inserted.

## 4. MVP Functionality

### Welcome and desktop

- Short welcome screen with a Start action.
- Full retro desktop environment after starting.
- Teal default desktop background.
- A small selection of alternative backgrounds.
- Desktop icons for primary functionality.
- Persistent taskbar with Start menu, open-window indicators, clock/date, and system tray.
- Sound toggle.

### Disk creation and customization

- Create a blank virtual floppy disk.
- Simulate inserting the disk into a drive.
- Format the disk with a name and appearance.
- Curated disk colors.
- A few label styles, fonts, and decorative details.
- Special Kiroween Ghost Edition using original ghost artwork.
- Avoid building a full freeform editor.

### Disk contents

Supported content:

- JPEG, PNG, and WebP photos.
- Text notes and letters.
- External links.

User interactions:

- Drag and drop files.
- File picker alternative.
- Add and edit notes.
- Add and edit links.
- Browse contents through a file explorer.
- Photo viewer with previous/next navigation.
- Notepad-style note viewer.
- Link opens in a browser tab or appropriate browser-style window.
- Download individual files.
- Show disk capacity with a visual meter and actual numbers.

Capacity limits:

- Maximum disk capacity: 50 MB.
- Individual file size limit: TBD. (Decided: 10 MB. See addendum.)
- Enforce limits on the backend, not only the frontend.

### Save behavior

Saving should be explicit.

- Provide a Save action.
- Indicate unsaved changes.
- Warn users before discarding unsaved changes.
- Prompt before ejecting or closing a disk with unsaved changes.
- Support upload progress and retry.
- Confirm destructive actions.
- Text and metadata drafts may be held locally, but uploaded files must complete successfully and be explicitly saved.

### My Disks

- A private management area for the creator.
- Show disks in a grid.
- Search by disk name.
- Simple sorting by name or date.
- Rename, edit, delete, and share disks.
- Create one private management link for a guest creator to manage all their disks.
- Allow the user to bookmark that link.

### Sharing

- Generate an unlisted sharing link for each disk.
- Shared disks are read-only.
- Anyone with the link can view and download individual files.
- No account required for recipients.
- Creator can revoke sharing access.
- Shared links show the latest explicitly saved version.
- The recipient opens directly into the retro computer environment with the disk inserted.
- A simple preview card containing disk name and creator label is optional if inexpensive to implement.
- Do not expose disk contents in the preview before the recipient opens it.

## 5. User Accounts and Access

The MVP is guest-first.

No registration or login wall.

When a guest creates disks, they receive a private management link.

The management link allows them to manage their disks.

Recipients receive separate read-only sharing links.

These links must use independently generated, cryptographically secure random tokens.

Store hashes of tokens rather than raw secrets.

Never expose management tokens in recipient URLs or application logs.

Explain clearly that anyone possessing the private management link can control the creator's disks. Losing the link means losing access to those disks.

Cognito and traditional user registration are deferred.

## 6. Deferred Features

Do not include these in the MVP:

- Time capsules and scheduled unlocking.
- Cognito or account registration.
- Audio and video uploads.
- Collaboration or recipient contributions.
- Public gallery or community.
- Received Disks collection.
- Password-protected sharing.
- ZIP downloads.
- Advanced desktop customization.
- Custom artwork uploads.
- Full freeform disk editor.
- Recycle Bin with recovery.
- Advanced folders and file organization.

Time capsules are the preferred stretch goal if the core experience is complete.

If implemented later, unlocking must be checked server-side. A scheduled job should not be necessary; the backend can check the unlock date when access is requested.

## 7. Technical Architecture

### Frontend

- React.
- TypeScript.
- Vite.
- Vercel hosting.

### Backend

- AWS API Gateway.
- AWS Lambda.
- DynamoDB.
- Private S3 bucket.
- AWS SAM for infrastructure configuration and deployment.

Use a REST API.

Start with one Lambda function organized into small internal modules. Avoid microservices and unnecessary infrastructure.

### Data responsibilities

DynamoDB stores:

- Disk records.
- File metadata.
- Access information.
- Sharing and management token hashes.

S3 stores actual uploaded photos.

The frontend communicates with the backend through the API.

The backend controls authorization and generates temporary signed S3 upload and download URLs.

The frontend uploads files directly to S3 using authorized temporary upload URLs.

The backend verifies completed uploads and associates them with saved disk metadata.

For downloads, the backend checks access before issuing temporary signed URLs.

S3 objects must never be permanently public.

### Local development

- Vite for local frontend development.
- AWS SAM CLI for local Lambda/API development.
- DynamoDB Local or a separate development table, depending on which is simpler.
- Isolate AWS-specific integrations so they can be tested or replaced where practical.

### Infrastructure philosophy

- One repository containing frontend and backend.
- One initial development deployment.
- No separate production environment initially.
- Keep the architecture understandable and affordable.
- Validate the backend foundation early rather than building the entire frontend before testing AWS integration.

## 8. Security Requirements

- Private S3 storage.
- Server-side authorization.
- Secure random access tokens.
- Store token hashes, not raw tokens.
- Validate file extensions, MIME types, and actual content where practical.
- Enforce upload size limits on the backend.
- Use safe storage filenames.
- Never execute uploaded content.
- Prevent uploaded HTML or scripts from being served as executable content.
- Verify uploads before marking them as saved.
- Use short-lived signed download URLs.
- Enforce ownership and sharing revocation.
- Delete S3 files when a disk is permanently deleted.
- Do not expose management tokens to recipients.

Important limitation: revoking a share link prevents future access through that link, but an already issued signed download URL may remain valid until it expires.

## 9. Design Direction

The visual direction is an original 1990s-inspired computer environment.

It should feel nostalgic, playful, and polished without being a pixel-perfect recreation of Windows 95.

Design characteristics:

- Teal default desktop background.
- Retro desktop icons.
- Overlapping application windows.
- Taskbar and Start-style menu.
- Floppy disk drive and file explorer.
- Pixel-inspired display typography paired with readable modern typography.
- Original artwork and branding.
- Curated customization options.

The Kiroween Ghost Edition should use original ghost artwork rather than copied Kiro assets.

Avoid:

- Copying Windows branding or proprietary assets.
- Pixelating everything.
- Sacrificing readability.
- Building a full operating system simulator.
- Overcomplicating the desktop environment.
- Excessive animations or visual clutter.

## 10. Interaction and Sound

The experience should include expressive animations for signature interactions:

- Disk insertion.
- Disk ejection.
- Formatting.
- Saving.
- Loading.
- Opening and closing windows.

Sound effects are an important part of the experience.

- Sounds enabled by default.
- Persistent mute toggle.
- Initialize audio after the user clicks Start.
- Use original or appropriately licensed sound effects.
- Never copy proprietary Windows sounds.
- Respect reduced-motion preferences.

Not every button needs animation or sound. Prioritize interactions that reinforce the floppy disk experience.

## 11. Accessibility

Accessibility is non-negotiable.

Requirements:

- Keyboard navigation for all essential actions.
- Semantic HTML and screen-reader support.
- Accessible desktop icons and window controls.
- Visible focus indicators.
- WCAG 2.2 AA contrast targets.
- Accessible dialogs and menus.
- Reduced-motion support.
- Mute controls.
- File picker alternative to drag and drop.
- Announcements for upload progress, save status, and errors.
- Logical focus management.

The retro experience must not depend on inaccessible mouse-only interactions.

Perform automated accessibility checks and manual keyboard/screen-reader checks as the experience develops.

## 12. Testing Expectations

This is a time-limited hackathon project.

Do not create an elaborate testing infrastructure or a comprehensive test suite that becomes a project of its own.

Prioritize:

- Critical user journeys.
- Basic automated checks where practical.
- Keyboard and focus testing.
- Screen-reader checks for essential workflows.
- Final smoke testing.
- Fixing obvious bugs and accessibility issues.

Testing should be integrated into implementation, not treated as a separate major phase.

## 13. AWS Cost Considerations

Cost is an important constraint.

Prefer free-tier-eligible services and conservative usage.

Do not assume the entire architecture is free.

Consider costs from:

- API Gateway.
- Lambda.
- DynamoDB.
- S3 storage and requests.
- Data transfer.

Use billing alerts or budgets and verify current free-tier eligibility and limits before deploying.

Avoid unnecessary services and keep resource usage small.

If AWS becomes a significant obstacle to completing the project, recommend a simpler alternative rather than sacrificing the entire project.

## 14. Development Approach

The developer is an experienced React and TypeScript frontend developer but is less experienced with AWS backend architecture.

This project is an opportunity to learn backend development while building a polished hackathon submission.

Priorities:

1. A polished, working core experience.
2. Meaningful AWS usage.
3. Meaningful use of Kiro.
4. Understandable architecture.
5. Accessibility and security.
6. Manageable implementation scope.

Use spec-driven development.

Create focused specifications for individual phases rather than one enormous specification covering the entire project.

Explain unfamiliar AWS concepts and important architectural decisions.

Do not introduce unnecessary abstractions or infrastructure.

Do not implement deferred features without explicit approval.

Do not advance between phases without approval.

The developer remains the decision-maker.

## 15. Proposed Development Phases

These are the initial proposed phases. Kiro may recommend adjustments, but explain the reasoning before changing their scope.

### Phase 0 — Project foundation and planning

- Inspect the empty repository.
- Establish project structure.
- Create Kiro steering documents.
- Establish initial specs.
- Recommend AWS foundation.
- Produce Phase 1 plan.

No application features should be implemented.

### Phase 1 — Technical foundation

- React, TypeScript, and Vite setup.
- AWS SAM configuration.
- API Gateway and Lambda foundation.
- DynamoDB and S3 foundation.
- Validate local development and deployment.

### Phase 2 — Disk persistence

- Create disks.
- Retrieve disks.
- Save disk metadata.
- Implement guest management access.

### Phase 3 — File uploads and storage

- Secure S3 uploads.
- File metadata.
- Upload progress and retry.
- Photo previews.
- Capacity enforcement.

### Phase 4 — Retro desktop and disk experience

- Welcome screen.
- Desktop.
- Windows and taskbar.
- Disk creation and formatting.
- File explorer.
- Photo, note, and link viewers.

### Phase 5 — Sharing

- Sharing link generation.
- Read-only recipient access.
- Recipient desktop experience.
- Access revocation.
- Individual file downloads.

### Phase 6 — Polish and submission

- Accessibility review.
- Animations and sound.
- Security review.
- Deployment.
- Final smoke testing.
- Hackathon demo preparation.

The order may be refined as implementation details become clearer, but validate AWS integration early.

## 16. Definition of Success

Floppygram should feel like a complete, cohesive experience rather than a collection of disconnected features.

A successful MVP lets someone:

1. Enter the retro computer.
2. Create and personalize a floppy disk.
3. Add photos, notes, and links.
4. Save the disk.
5. Share it with someone.
6. Let the recipient open and explore it.
7. Manage or revoke the disk afterward.

The experience should make the recipient feel like they received something personal, not just another file-sharing link.

---

## Addendum: Decisions made after the brief

Settled in Phases 0–2. Details live in `.kiro/steering/`, `.kiro/specs/phase-1-technical-foundation/`, and `.kiro/specs/phase-2-disk-persistence/`.

- **Name:** Floppygram replaces the working name Diskette.
- **File size limit:** 10 MB per file, with the existing 50 MB per-disk limit, both enforced on the backend.
- **Frontend libraries:** Zustand for state management; react-rnd for window drag and resize, with custom styling and keyboard-accessible controls.
- **Data model:** single DynamoDB table with separate disk and file items, and GSIs on management and sharing token hashes. Working vs. published state uses a generation counter; Save is one conditional update. See `.kiro/steering/tech-conventions.md`.
- **S3 cleanup:** uploads land in `uploads/pending/` and move to `uploads/committed/` on confirmation; a 7-day lifecycle rule applies to `uploads/pending/` only. No cleanup Lambda.
- **Concurrency:** one creator session edits a disk at a time. Conditional writes guard against stale updates; full concurrent-edit handling is out of scope.
- **Phase 1 status:** complete for local development. Deployment (tasks 9.1–11) is on hold until an AWS account exists.
- **Management token creation:** created on the first disk save, not when the user clicks Start. The first `POST /disks` with no token returns the raw token once; only its hash is stored. Later creates that send the token join the same identity.
- **Management token transport:** sent in the `Authorization: Bearer` request header, never in a URL path or query string. Phase 4 is expected to carry it in the bookmarkable link's URL fragment (`#`).
- **Token check:** a small identity item (`OWNER#<tokenHash>`) is written with the first disk and read with a strongly consistent read, so a new token works immediately.
- **Draft vs published metadata:** edits to name, creator label, colors and label style are stored as a draft; Save publishes them, so recipients only ever see the last saved version.
- **Phase 2 frontend scope:** typed API client functions plus a dev-only test page. No My Disks view.
- **Phase 2 status:** complete for local development (SAM Local and DynamoDB Local). Not deployed.
