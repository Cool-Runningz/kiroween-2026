# Floppygram

![Floppygram landing page: a floppy disk, Polaroids, a sticky note and a small CRT on a green desk](frontend/public/og-image.png)

**Live site: https://floppygram.vercel.app\*\* (no account needed)

Floppygram turns a floppy disk into a gift. You fill a virtual floppy with photos, a letter, and a few links, give it a color and a label, and send one private link. The person who gets it slides the disk into a small retro computer on a warm desk and opens each memory as a Polaroid, a sheet of lined paper, or a luggage tag.

Built for Kiroween 2026, **Resurrection** category. It doesn't bring back floppy *storage*. It brings back the feeling of being handed one. Blog post: https://blog.alyssaholland.me/kiroween-2026-hackathon

## Try it in about a minute

1. Open the site and choose **Make a floppy disk**. Pick a color (Kiro Purple is the Kiro Edition), a title, and a short message.
2. Add a photo, write a letter, and paste a link. Choose **Publish**.
3. Choose **Share**, copy the link, and open it in a private window to see what the recipient sees.

There are no accounts. Your disk is tied to the private management link in your address bar (the part with `#t=`). Bookmark it to edit the disk later, and don't share it. Disks hold up to 25 MB, with files up to 10 MB.

## Architecture

![Architecture: Vercel serves the React app; the browser calls API Gateway and one Lambda, which uses DynamoDB and a private S3 bucket](docs/architecture/architecture.png)

- **Frontend:** React, TypeScript, Vite, Tailwind CSS v4 and Zustand, hosted on Vercel.
- **Backend:** AWS SAM. API Gateway (REST) in front of one Lambda with internal routing, a single on-demand DynamoDB table, and a private S3 bucket.
- **Security:** management and share tokens are stored only as hashes. Photos go to S3 through short-lived signed URLs, land in a `pending/` prefix and are copied to `committed/` after the backend verifies them. Pending uploads expire after 7 days.
- **Save model:** a disk has a published version (what recipients see) and a draft (what the creator edits). Publishing copies the draft over in one conditional update.

## How Kiro was used

Everything Kiro used is committed in [`.kiro/`](.kiro/). Kiro proposed plans and implemented tasks. I reviewed each document and made the product and architecture decisions.

- **Specs** ([`.kiro/specs/`](.kiro/specs/)): one per phase, six in total, each with `requirements.md`, `design.md` and `tasks.md`. Foundation, disk persistence, file uploads, desk experience, sharing, and polish and launch.
- **Steering** ([`.kiro/steering/`](.kiro/steering/)): five files in every conversation. Product context, tech conventions (including the DynamoDB data model), AWS security and cost, accessibility standards, and the design language.
- **Hook** ([`.kiro/hooks/build-journal.json`](.kiro/hooks/build-journal.json)): after each spec task, an agent hook decides whether it was a milestone and writes a learning-focused entry in [docs/build-journal.md](docs/build-journal.md).
- **MCP:** Magic Patterns (the visual source of truth, read live, with the handoff in [docs/design/](docs/design/README.md)), Chrome DevTools (testing in a real browser against the local stack), and Agent Toolkit for AWS (the backend deployment in Phase 6).
- **Sub-agents:** spec tasks that touched different files ran in parallel through execution sub-agents.
- **Property-based tests:** [fast-check](https://fast-check.dev/) alongside example-based tests.

## Run it locally

You don't need to run anything to try Floppygram, since the live site above is the full app. To run it on your machine, you need Node.js, Docker and the AWS SAM CLI. No AWS account is needed. **The step-by-step setup is in [docs/running-locally.md](docs/running-locally.md).**

```bash
cd frontend && npm install && npm test   # 579 tests
cd backend && npm install && npm test    # 382 tests
```

## More

- [Project brief](docs/project-brief.md)
- [Build journal](docs/build-journal.md)
- [Design handoff](docs/design/README.md)
- [Development notes](docs/development-notes.md): a build record with per-phase verify steps and known limitations (not needed for setup)
- [Accessibility checklist](docs/a11y-manual-checklist.md): the keyboard and screen-reader pass is not complete, so the app is not claimed to meet WCAG
- [Teardown](docs/teardown.md): how to remove everything from AWS
