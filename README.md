# FestivalLens AI — Backend

Backend for FestivalLens AI, a multi-tenant festival photo platform. Fans upload festival photos (validated by metadata, location, time and AI). Fans find their own photos, artists access photos of their performances, and organizers configure and monitor festivals.

This repository contains the **backend only**.

> **Provenance:** this repository starts from an import of pre-existing FestivalLens backend work
> (first commit, "Import FestivalLens backend (pre-existing work)"). Every later commit is new work
> done in this repository. See `docs/WORKLOG.md` for the dated log of both.

## Stack

Next.js 16 route handlers · TypeScript 6 (strict) · Supabase (Postgres 17 + PostGIS, Auth, Storage) · Inngest · Zod · pino · Vitest · pnpm

## Quick start

Requirements: Node ≥ 22.12, pnpm 10, Docker Desktop.

```bash
pnpm install
pnpm db:start                      # starts local Supabase, applies migrations + seed
cp .env.example .env.local         # fill SUPABASE_URL / keys from: pnpm exec supabase status -o env
pnpm dev
curl http://localhost:3000/api/v1/health
```

## Scripts

| Script                                               | Purpose                                   |
| ---------------------------------------------------- | ----------------------------------------- |
| `pnpm dev` / `pnpm build` / `pnpm start`             | Run / build the API                       |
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
