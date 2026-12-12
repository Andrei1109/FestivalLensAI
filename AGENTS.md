# AGENTS.md — instructions for coding agents

FestivalLens AI backend (Developer 1 scope). Read this file, then `docs/BACKEND_TASKS.md` (current state), `docs/WORKLOG.md` (chronological log, in Romanian) and `docs/ARCHITECTURE.md`.

## Scope

- **Backend only.** No pages, React components or UI.
- Developer 1 owns: core platform, auth, festivals, geography, photos, face recognition, artists, organizer monitoring and analytics.
- Developer 2 owns: AI vision validation engine (production `ImageValidationService`), brands, challenges, rewards, brand analytics. **Do not modify Developer 2 modules.** Integrate only through `src/shared/contracts`.
- Explicitly excluded: Lost & Found, payments, native apps, microservices, Kubernetes.

## Working rules

- Log every meaningful action, decision and test result (with real output) in `docs/WORKLOG.md`, in Romanian.
- Update the task status in `docs/BACKEND_TASKS.md`. Use `DONE` only when acceptance criteria are met and tests pass.
- Ask the owner when a product or architecture decision is unclear. Record decisions in `docs/DECISIONS.md` (ADR).
- Never invent credentials, test results, provider capabilities or performance numbers.
- Never run destructive DB operations on shared environments, deploy to production, enable paid services or process real biometric data without explicit authorization.
- Do not run `git init` or push. The owner manages the repository.

## Stack

Next.js 16 (route handlers only) · TypeScript 6.0 strict · Supabase (Postgres 17 + PostGIS, Auth, Storage) · Inngest (jobs) · Zod 4 · pino · Vitest 5 · pnpm.

## Commands

```bash
pnpm install
pnpm db:start            # local Supabase (Docker Desktop must be running)
pnpm dev                 # API on http://localhost:3000/api/v1
pnpm typecheck && pnpm lint && pnpm format:check
pnpm test                # unit
pnpm test:integration    # needs pnpm db:start + .env.local
pnpm db:test             # pgTAP (RLS etc.)
pnpm db:lint
pnpm db:reset            # rebuild local DB from migrations + seed
pnpm db:types            # regenerate src/shared/database/database.types.ts after migrations
pnpm build
```

## Conventions

- Route handlers are thin: wrap with `withHandler`, validate with Zod, authorize, call a module service, return `json(...)`.
- Throw `AppError` (`errors.*` helpers). Never return raw errors. Responses are RFC 9457.
- Inaccessible festival resources → `404`.
- No `any`. No `console` (use `logger` / `ctx.log`). Never log tokens, signed URLs, selfies, embeddings or emails.
- New table ⇒ same migration enables RLS, revokes defaults, grants the minimum, adds policies **and** pgTAP tests.
- Never edit an applied shared migration. Create a new one (`pnpm db:migration:new <name>`).
- New endpoint ⇒ add it to `docs/openapi.yaml` and `docs/API_CONTRACTS.md` first.
- Contract change ⇒ bump the version constant and log it in `docs/INTEGRATION_CONTRACTS.md`.
- Synthetic test data only. Real face images never enter the repo (`tests/fixtures/private/` is ignored).

## Definition of Done

Business requirement implemented · migrations · input validation · authorization (app + RLS) · error handling · tests pass · typecheck and lint pass · OpenAPI and docs updated · contracts updated if needed · no secrets or unnecessary personal data exposed · no Developer 2 code modified · `BACKEND_TASKS.md` and `WORKLOG.md` reflect reality.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
