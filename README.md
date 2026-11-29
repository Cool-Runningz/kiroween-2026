# Floppygram

A virtual floppy disk you fill with photos, notes, and links and give to someone. They open it on a nostalgic retro desktop. Built for Kiroween 2026 (Resurrection category). The full product brief is in [docs/project-brief.md](docs/project-brief.md).

## How we used Kiro

Everything Kiro uses lives in [`.kiro/`](.kiro/), which is committed with the code. Kiro proposed plans and implemented tasks; the developer reviewed each document and made the product and architecture decisions.

### Specs

Each phase gets its own focused spec instead of one large spec for the whole project.

- **Phase 1, Technical Foundation** ([`.kiro/specs/phase-1-technical-foundation/`](.kiro/specs/phase-1-technical-foundation/)) used the design-first workflow. Most architecture decisions were settled during planning, so the [design](.kiro/specs/phase-1-technical-foundation/design.md) came first, the [requirements](.kiro/specs/phase-1-technical-foundation/requirements.md) were derived from it, and the [task plan](.kiro/specs/phase-1-technical-foundation/tasks.md) followed. Each document went through review rounds before the next one started. The task plan maps every task to the requirements it satisfies.
- **Phase 2, Disk Persistence** ([`.kiro/specs/phase-2-disk-persistence/`](.kiro/specs/phase-2-disk-persistence/)) used the requirements-first workflow. Three open decisions were settled with the developer before the [requirements](.kiro/specs/phase-2-disk-persistence/requirements.md) were written: the management token is created on the first disk save, it travels in the `Authorization` header, and the frontend is limited to API client functions plus a dev-only test page.

### Steering

Four steering files in [`.kiro/steering/`](.kiro/steering/) are included in every Kiro conversation, so decisions carry over between sessions and phases:

- [`product-context.md`](.kiro/steering/product-context.md): what Floppygram is, MVP scope, and deferred features.
- [`tech-conventions.md`](.kiro/steering/tech-conventions.md): tech stack, the DynamoDB data model, save and upload consistency rules, and coding conventions.
- [`aws-security-cost.md`](.kiro/steering/aws-security-cost.md): AWS security patterns, free-tier notes, and cost safeguards.
- [`accessibility-standards.md`](.kiro/steering/accessibility-standards.md): keyboard, screen-reader, contrast, and reduced-motion requirements.

### Hooks

- [`build-journal.json`](.kiro/hooks/build-journal.json) runs after each spec task finishes. It decides whether the task was a milestone and, if so, adds an entry to [docs/build-journal.md](docs/build-journal.md) explaining what was built, the concepts behind it, the decisions, and the problems hit. Each entry separates what the developer did from what Kiro implemented, and adds "check yourself" questions, because this project is also a way to learn backend and AWS development.

### Spec task execution with sub-agents

Kiro ran the Phase 1 tasks through execution sub-agents and tracked their status in the task plan. Tasks that touched different files ran in parallel, following the dependency graph at the end of [`tasks.md`](.kiro/specs/phase-1-technical-foundation/tasks.md). Tasks that all edited `template.yaml` ran one at a time.

## Local development

### Create the local DynamoDB table

1. Start DynamoDB Local (requires Docker):

   ```bash
   docker run --rm -p 8000:8000 amazon/dynamodb-local \
     -jar DynamoDBLocal.jar -sharedDb -inMemory
   ```

2. In another terminal, create the table (no AWS CLI needed):

   ```bash
   cd backend
   node scripts/create-local-table.mjs
   ```

   The script creates `FloppygramTable` (PK/SK, GSI1, GSI2, on-demand billing) at `http://localhost:8000`. It sets dummy credentials and region `us-east-1` if none are configured. Override the defaults with `DYNAMODB_LOCAL_ENDPOINT` or `TABLE_NAME`.

   The database is in-memory, so rerun the script each time DynamoDB Local restarts. Running it again against the same instance is safe: it reports that the table already exists and exits 0.
