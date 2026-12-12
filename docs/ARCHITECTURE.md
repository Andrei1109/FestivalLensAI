# Architecture

FestivalLens AI backend is a **modular monolith**: one Next.js (App Router) application that exposes versioned REST route handlers, backed by Supabase (Postgres + PostGIS, Auth, Storage) with durable background jobs on Inngest.

The Next.js frontend and API share an origin. Event uploads and challenge submissions use separate private storage paths.

## Runtime view

```mermaid
flowchart LR
  Client[Future web/mobile clients] -->|HTTPS /api/v1| API[Next.js route handlers on Vercel]
  Client -->|signed upload / download URL| Storage[(Supabase Storage - private buckets)]
  API -->|user JWT, RLS applies| DB[(Supabase Postgres + PostGIS)]
  API -->|events| Inngest[Inngest]
  Inngest -->|invokes /api/inngest| Workers[Job functions]
  Workers -->|service role, trusted path| DB
  Workers --> Storage
  Workers --> AIV[ImageValidationService - Developer 2]
  Workers --> Face[FaceRecognitionProvider - feature-flagged]
  API --> Auth[Supabase Auth]
```

## Source layout

```text
src/
  app/api/v1/...         HTTP layer only: parse → authorize → call module service → respond
  app/api/inngest/       Inngest serve endpoint (CORE-06)
  modules/<domain>/      Feature modules (business logic + data access for that domain)
  shared/
    contracts/           Cross-module and Developer 1 ↔ Developer 2 contracts (+ testing doubles)
    config/              Environment validation (Zod)
    errors/              AppError + RFC 9457 rendering
    http/                Route handler wrapper (request/correlation id, logging, errors)
    logging/             pino structured logger with redaction
    database/            Generated database types
  infrastructure/        Adapters: supabase clients, storage, inngest, AI providers
  workers/               Job function definitions (thin; call module services)
supabase/
  migrations/            Versioned SQL (source of truth)
  tests/database/        pgTAP tests (RLS, constraints, functions)
  seed.sql               Synthetic local data
tests/
  unit/ integration/ e2e/ fixtures/
```

## Modules and ownership

| Module                                                            | Owner     | Responsibility                                                                                          |
| ----------------------------------------------------------------- | --------- | ------------------------------------------------------------------------------------------------------- |
| `auth`                                                            | Dev 1     | Supabase Auth flows, principal resolution, guest sessions, invitations, guards                          |
| `festivals`                                                       | Dev 1     | Festivals, lifecycle, time windows, stages, **performance scheduling (sole owner)**, public info, QR    |
| `geography`                                                       | Dev 1     | PostGIS zones and point-in-zone checks (`GeoValidationService`)                                         |
| `photos`                                                          | Dev 1     | Uploads, metadata (`MetadataService`), pipeline, thumbnails, duplicates, gallery, moderation, downloads |
| `face-recognition`                                                | Dev 1     | Provider abstraction, festival-scoped index, selfie search, consent, deletion (feature-flagged)         |
| `artists`                                                         | Dev 1     | Artist profiles, assignments, photo matching, gallery, favorites, publication                           |
| `organizer`                                                       | Dev 1     | Moderation queue, activity feed                                                                         |
| `analytics`                                                       | Dev 1     | Organizer aggregate statistics + Developer 2 extension point                                            |
| `brands`, `challenges`, `rewards`, `brand-analytics`, `ai-vision` | **Dev 2** | Brand/challenge/reward domains and the production `ImageValidationService`                              |

## Dependency rules

1. `app/api/**` → `modules/**` → `shared/**`. Never the other way round (enforced by ESLint for `@/app/*`).
2. A module may call another module only through its exported service (`modules/<x>/index.ts`), never its internal files or tables.
3. `shared/**` contains no feature business logic.
4. `infrastructure/**` implements contracts from `shared/contracts`. Modules receive implementations through simple constructor or factory injection. No DI framework.
5. Developer 1 code never imports Developer 2 module internals, and vice versa. Integration goes only through `shared/contracts`.

## Data access and trust boundaries

- **User-scoped path (default):** a Supabase client created with the caller's access token. RLS enforces festival isolation, and application guards run as well (defense in depth).
- **Guest path:** guests have no Supabase account. The API validates the HMAC-signed guest token, then calls narrowly scoped SQL functions or uses the service role with explicit festival/session filters. (Design in AUTH-04.)
- **Trusted path:** the service-role client is used only in workers and specific admin workflows, inside `infrastructure/supabase/service-client.ts` (to be added). It is never exposed to clients.

## API conventions

See [API_CONTRACTS.md](API_CONTRACTS.md). Summary: `/api/v1`, JSON, RFC 9457 errors, cursor pagination, `Idempotency-Key` for retriable POSTs, `202 Accepted` + status resources for async work.

## Async processing

Inngest functions (ADR-001) for: `photo.process`, `photo.thumbnail.generate`, `photo.faces.index`, `face_search.process`, `artist.photos.match`, `assets.expired.delete`. Each function:

- is idempotent (keyed by resource id),
- reads and writes domain state in Postgres (status columns, results tables),
- classifies errors as retryable or terminal (`RetryableJobError` / `NonRetryableJobError`),
- has bounded concurrency per festival and per provider (throttling/backpressure).

## Feature flags

| Flag                          | Default | Notes                                                                    |
| ----------------------------- | ------- | ------------------------------------------------------------------------ |
| `FEATURE_FACE_SEARCH_ENABLED` | `false` | Must stay false in production until legal/privacy approval is documented |
| `IMAGE_VALIDATION_PROVIDER`   | `mock`  | `mock` is rejected by env validation in production                       |

Gallery uploads ignore GPS, scene and capture time for approval. Artist matching uses unambiguous performance time only. Challenges check current device presence with PostGIS before issuing upload credentials. See ADR-018.
