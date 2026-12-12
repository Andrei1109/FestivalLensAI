# FestivalLens AI

**[FestivalLens AI presentation video (WeTransfer)](https://we.tl/t-xm1Ry1cmcNOEyfbR)**

FestivalLens AI is a multi-tenant festival photo platform. Fans upload festival photos (validated by metadata, location, time and AI). Fans find their own photos, artists access photos of their performances, and organizers configure and monitor festivals.

The Next.js app serves the Street Pink web UI and the versioned API from one origin.

> **Provenance:** this repository starts from imports of pre-existing FestivalLens work: the backend
> (commit "Import FestivalLens backend (pre-existing work)") and the Street Pink frontend draft by
> gabrielpanaitescu (commit "Import Street Pink frontend draft (pre-existing work)"). Every later
> commit is new work done in this repository. See `docs/WORKLOG.md` for the dated log.

## Stack

Next.js 16 App Router · TypeScript 6 (strict) · Supabase (Postgres 17 + PostGIS, Auth, Storage) · Inngest · Zod · pino · Vitest · pnpm

## Quick start

Requirements: Node ≥ 22.12, pnpm 10, Docker Desktop.

```bash
pnpm install
pnpm db:start                      # starts local Supabase, applies migrations + seed
cp .env.example .env.local         # fill SUPABASE_URL / keys from: pnpm exec supabase status -o env
pnpm dev
curl http://localhost:3000/api/v1/health
```

Open [the local app](http://localhost:3000) or [Festival A](http://localhost:3000/f/festival-a) from the local seed. In a separate terminal, start `pnpm jobs:dev` for photo and challenge processing. The app uses the seeded synthetic accounts documented in [the seed fixture](tests/fixtures/seed-ids.ts).

Run `pnpm exec playwright install chromium` once and `pnpm test:e2e` against the local Supabase and Inngest stack. The [UI v1 plan](docs/ui-v1/README.md) tracks the complete frontend acceptance matrix.

## Scripts

| Script                                               | Purpose                                   |
| ---------------------------------------------------- | ----------------------------------------- |
| `pnpm dev` / `pnpm build` / `pnpm start`             | Run / build the web application and API   |
| `pnpm typecheck` · `pnpm lint` · `pnpm format:check` | Static checks                             |
| `pnpm test` · `pnpm test:integration`                | Unit · integration (needs local Supabase) |
| `pnpm db:start` · `db:stop` · `db:reset`             | Local database lifecycle                  |
| `pnpm db:migration:new <name>`                       | New migration                             |
| `pnpm db:types`                                      | Regenerate DB types                       |
| `pnpm db:test` · `pnpm db:lint`                      | pgTAP tests · plpgsql lint                |
| `pnpm jobs:dev`                                      | Inngest dev server                        |

## Documentation

| Doc                                                                                     | Content                                  |
| --------------------------------------------------------------------------------------- | ---------------------------------------- |
| [AGENTS.md](AGENTS.md)                                                                  | Rules for contributors and coding agents |
| [docs/PROJECT_PLAN.md](docs/PROJECT_PLAN.md)                                            | Project roadmap and two-computer handoff |
| [docs/ui-v1/README.md](docs/ui-v1/README.md)                                            | UI v1 implementation and E2E plan        |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)                                            | Modules, ownership, dependency rules     |
| [docs/BACKEND_TASKS.md](docs/BACKEND_TASKS.md)                                          | Task status (source of truth)            |
| [docs/DATABASE.md](docs/DATABASE.md)                                                    | Schema, conventions, ER diagram          |
| [docs/API_CONTRACTS.md](docs/API_CONTRACTS.md) · [docs/openapi.yaml](docs/openapi.yaml) | API conventions and spec                 |
| [docs/INTEGRATION_CONTRACTS.md](docs/INTEGRATION_CONTRACTS.md)                          | Developer 1 ↔ Developer 2 contracts      |
| [docs/SECURITY.md](docs/SECURITY.md)                                                    | Security model                           |
| [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)                                                | Environments and deployment              |
| [docs/DECISIONS.md](docs/DECISIONS.md)                                                  | ADRs                                     |
| [docs/AI_PROVIDER_EVALUATION.md](docs/AI_PROVIDER_EVALUATION.md)                        | Face provider evaluation                 |
| [docs/WORKLOG.md](docs/WORKLOG.md)                                                      | Chronological work log (Romanian)        |
