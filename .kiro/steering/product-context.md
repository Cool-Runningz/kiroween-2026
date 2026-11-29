---
inclusion: always
---

# Floppygram — Product Context

## What It Is

Floppygram is a virtual floppy disk gift and keepsake experience for Kiroween 2026 (Resurrection category). Users create personalized virtual floppy disks filled with photos, notes, letters, and links, then share them. Recipients explore the shared disk through a nostalgic retro computer interface.

The experience of creating, giving, receiving, and exploring is the product — not file sharing with a retro skin.

## MVP Scope

- Create and customize virtual floppy disks (curated colors, label styles, fonts, decorations, Kiroween Ghost Edition)
- Add photos (JPEG/PNG/WebP), text notes/letters, and external links
- Explicit save with unsaved-change warnings and destructive-action prompts
- "My Disks" management area (grid, search, sort, rename, edit, delete, share)
- Unlisted sharing links (read-only, no account needed for recipients)
- Guest-first access via cryptographically secure management links (token hashes stored, not raw tokens)
- Recipient experience on a warm desk with a small CRT and floppy drive (sleeve arrival, disk reading, desk with contents, optional guided tour). See `design-language.md`. No window manager, taskbar or Start menu in the MVP
- Sound effects with persistent mute toggle, initialized after the user clicks "Open it" on the sleeve screen
- Disk capacity: 50 MB total, 10 MB per file, enforced on backend
- Accessible: keyboard navigation, screen-reader support, reduced-motion, WCAG 2.2 AA

## Deferred Features (Not MVP)

Time capsules/scheduled unlocking (preferred stretch goal), Cognito/account registration, audio/video uploads, collaboration/recipient contributions, public gallery, received disks collection, password-protected sharing, ZIP downloads, advanced desktop customization, custom artwork uploads, full freeform disk editor, recycle bin with recovery, advanced file organization.

## Key Principles

- The experience is the product — prioritize how it feels over feature breadth
- Accessibility is non-negotiable
- Security by default — private S3, token hashing, signed URLs, server-side authorization
- Keep architecture lightweight and affordable for a hackathon
- Validate AWS integration early rather than building the entire frontend first
