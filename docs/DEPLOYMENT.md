# Deployment

> Status (2026-12-12): staging runs on Vercel project `festivallens-ai` at https://festivallens-ai.vercel.app. Its Vercel target is "Production", but `APP_ENV=staging`, with Supabase project `tsstjohbfvvxzueosdks` (synthetic data only) and the Inngest cloud "Production" environment (free plan, at most 5 concurrent runs per function). Face search is on for testing through the Python function `api/face.py` (ADR-016). Pushes to `main` deploy automatically. A real production environment does not exist yet.

## Environments

| Env        | API                              | Database                    | Jobs                                 | Notes                                                        |
| ---------- | -------------------------------- | --------------------------- | ------------------------------------ | ------------------------------------------------------------ |
| local      | `pnpm dev` (Next.js)             | Supabase CLI stack (Docker) | Inngest Dev Server (`pnpm jobs:dev`) | `.env.local` generated from `supabase status`                |
| staging    | Vercel (preview/staging project) | Separate Supabase project   | Inngest `staging` environment        | Synthetic data only. Biometric flag on for testing (ADR-016) |
| production | Vercel (production)              | Separate Supabase project   | Inngest `production` environment     | Manual promotion only. Biometric flag off until approved     |

## Local setup

```bash
pnpm install
pnpm db:start                          # needs Docker Desktop running
cp .env.example .env.local             # then fill SUPABASE_* from `pnpm exec supabase status -o env`
pnpm dev                               # http://localhost:3000/api/v1/health
pnpm jobs:dev                          # (from CORE-06) Inngest dev server
```

## Database migrations

- Local: `pnpm db:reset` recreates the database from migrations and seed.
- Staging/production (planned): `supabase link --project-ref <ref>` and `supabase db push`, run by CI after approval. Never `db reset` on a shared environment.
- Applied migrations are immutable. Fixes go in new migrations.
- **Destructive migrations** (drop or rename columns/tables) need explicit approval and a backward-compatible rollout (expand → migrate → contract).

## Rollback

- API: redeploy the previous Vercel deployment (instant rollback).
- Database: roll forward with a corrective migration. Restore a point-in-time backup only for data loss incidents (requires Supabase PITR on the paid plan, pending decision).

## Health

- `GET /api/v1/health`: liveness, no dependencies.
- `GET /api/v1/ready`: config valid + Supabase Auth reachable. Returns `503` when not ready. Exposes no versions or hosts.

## To be completed (CORE-04, CORE-07, QA-10)

- CI pipeline (GitHub Actions): install, lint, typecheck, unit tests, local Supabase migrations + pgTAP + integration tests, build.
- Vercel project and env vars per environment.
- Inngest environments and keys.
- Monitoring and alerting, backups and recovery procedure.
