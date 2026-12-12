# Backend Tasks (Developer 1)

Statuses: `TODO` · `IN_PROGRESS` · `BLOCKED` · `REVIEW` · `DONE`.
A task is `DONE` only when its acceptance criteria are met and its tests pass (see Definition of Done in AGENTS.md).
Chronological evidence (commands and real results) is recorded in [WORKLOG.md](WORKLOG.md).

## Summary

| Milestone                           | Tasks                                           | State                                                    |
| ----------------------------------- | ----------------------------------------------- | -------------------------------------------------------- |
| M0 Foundation                       | CORE-01, CORE-02, CORE-03, CORE-09              | CORE-02/03 DONE · CORE-01/09 REVIEW                      |
| M1 Proofs of concept                | FACE-01, FEST-04 PoC, PHOTO-04 PoC, CORE-05 PoC | TODO                                                     |
| M2 Core platform                    | CORE-04..08, AUTH-01..07                        | AUTH-01/04 DONE · storage, jobs, invitations in progress |
| M3 Festivals & uploads              | FEST-_, PHOTO-_                                 | FEST-01..09 DONE · PHOTO TODO                            |
| M4 Photo discovery                  | FACE-02..12                                     | TODO (production BLOCKED on legal approval)              |
| M5 Artists                          | ART-*                                           | TODO                                                     |
| M6 Analytics, security, integration | STAT-_, QA-_                                    | TODO / partial                                           |

---

## Phase 1 — Project foundation

### CORE-01 — Initialize project and Git repository

- **Status:** REVIEW
- **Depends on:** none
- **Acceptance:** installs and starts locally. Build and typecheck succeed. No secrets committed.
- **Notes:** Next.js 16.5 (route handlers only), TS 6.0.3 strict (ADR-003), ESLint strictTypeChecked, Prettier, Vitest projects (unit/integration), pnpm scripts for dev/build/typecheck/lint/test/test:integration/db:*. `.gitignore` excludes `.env*` except the example.
- **Tests:** `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm build` and a smoke test (`/health` 200, `/ready` 200) all pass.
- **Limitations:** the Git repository is not initialized yet (owner will create it). "No secrets committed" will be checked at the first commit.

### CORE-02 — Define modular project architecture

- **Status:** DONE
- **Depends on:** CORE-01
- **Acceptance:** modules can evolve independently. Shared contracts are defined. Dev 2 can work without unfinished features.
- **Notes:** `docs/ARCHITECTURE.md` (modules, ownership, dependency rules, trust boundaries). `src/modules/*/README.md` give ownership per module. ESLint forbids modules from importing `@/app/*`.
- **Tests:** lint rule active (`pnpm lint`).
- **Limitations:** cross-module "public API only" is a convention. An automated boundary check (e.g. dependency-cruiser) is an optional improvement.

### CORE-03 — Configure database and migrations

- **Status:** DONE
- **Depends on:** CORE-01
- **Acceptance:** a fresh DB initializes. Migrations run in order. Seed supports dev and test. Generated types match the schema.
- **Notes:** Supabase CLI 3.6 (`supabase/config.jsonc`), Postgres 17, PostGIS + pgcrypto in `extensions`. Migrations `20261210120000_core_extensions`, `20261210120100_core_identity_festivals`. Synthetic seed (6 accounts, 2 festivals). `pnpm db:types` generates types.
- **Tests:** `supabase start` applies all migrations and the seed. `pnpm db:lint` clean. `pnpm db:test` passes 25/25 pgTAP. Integration suite passes 6/6 (real Auth + PostgREST).
- **Limitations:** the CLI suggested an experimental local stack, which was not enabled. The `vector` logging container restarts on Windows (harmless).

### CORE-04 — Configure development and staging environments

- **Status:** IN_PROGRESS
- **Depends on:** CORE-01
- **Acceptance:** separate local/staging/production. `.env.example` documented. Env validated at startup.
- **Notes:** done: `.env.example`, Zod validation with production guards (no mock providers, no Inngest dev mode). Remaining: staging/production Supabase projects, Vercel env setup.
- **Tests:** `tests/unit/shared/env.test.ts` (5 tests).
- **Local connectivity check (2026-12-12):** supplied staging configuration saved only in ignored `.env.local` (0600). Supabase Auth health, service-key schema HEAD and Storage bucket listing returned HTTP 200 (7 buckets); OpenAI model metadata GET returned HTTP 200 for both configured models. Publishable-key REST requests returned HTTP 401 (`Secret API key required`). Local startup verification is **BLOCKED** by dependency download timeouts; OpenCV Python/models are also absent (supplied paths target Windows). No functional tests or AI/biometric processing were performed. CORE-04 remains IN_PROGRESS.
- **Limitations:** staging credentials supplied; publishable-key REST access and local startup remain unresolved. Vercel/production configuration and hosting region decision pending.

### CORE-05 — Configure private image storage

- **Status:** IN_PROGRESS
- **Depends on:** CORE-03, CORE-09
- **Acceptance:** private buckets per area. Festival-scoped server-generated paths. Signed upload/download URLs with expiry. Ownership validation. Storage policies. Abandoned-upload cleanup. Direct uploads.
- **Notes:** contract `StorageService` + `InMemoryStorageService` double exist.
- **Tests:** —
- **Limitations:** —

### CORE-06 — Implement background job infrastructure

- **Status:** IN_PROGRESS
- **Depends on:** CORE-09, ADR-001
- **Acceptance:** creation, status, retries with exponential backoff, max attempts, terminal failure, idempotency, timeout, recovery after restart, cancellation, correlation ids. Durable queue. Shared contract for Dev 2.
- **Notes:** Inngest. `JobService` contract + `InMemoryJobService` double exist. `pnpm jobs:dev` script ready.
- **Tests:** —
- **Limitations:** staging/production Inngest keys **BLOCKED** (no account yet).

### CORE-07 — Configure CI/CD pipeline

- **Status:** TODO
- **Depends on:** CORE-01, CORE-03, Git repository
- **Acceptance:** CI runs install, lint, typecheck, unit tests, integration tests (local Supabase in CI), migration validation and build. Deployment procedures documented. No automatic production deploy.
- **Notes:** blocked in practice until the repository exists.
- **Tests:** —
- **Limitations:** —

### CORE-08 — Implement logging and error handling

- **Status:** IN_PROGRESS
- **Depends on:** CORE-01
- **Acceptance:** structured logs with request/correlation/festival ids, durations, error codes, provider error categories. Sensitive data never logged. Centralized RFC 9457 errors.
- **Notes:** done: pino logger with redaction, `withHandler` (request/correlation ids, duration, problem+json), `AppError` with stable codes. Remaining: festivalId and provider categories wired once those modules exist.
- **Tests:** `tests/unit/shared/errors-and-handler.test.ts` (9 tests).
- **Limitations:** redaction is a safety net only.

### CORE-09 — Define shared API contracts

- **Status:** REVIEW
- **Depends on:** CORE-02
- **Acceptance:** stable contracts for identity, festival context, storage, metadata, geo, AI validation, jobs, errors. Mocks available.
- **Notes:** `src/shared/contracts/*` (v1.0.0) + `testing/` doubles. Documented in `docs/INTEGRATION_CONTRACTS.md`.
- **Tests:** `tests/unit/shared/contracts.test.ts` (8 tests).
- **Limitations:** **awaiting Developer 2 review**, especially `ImageValidationService` and how the provider reads image bytes.

---

## Phase 2 — Authentication and authorization

### AUTH-01 — User registration and login

- **Status:** DONE · **Depends on:** CORE-03, CORE-08
- **Acceptance:** register, login, refresh, logout, `me` via Supabase Auth. No custom hashing or tokens.
- **Notes / Tests / Limitations:** seed accounts and real sign-in are already exercised by the integration suite.

### AUTH-02 — Role-based access control

- **Status:** IN_PROGRESS · **Depends on:** AUTH-01, CORE-09
- **Acceptance:** reusable guards (`requireAuthenticatedUser`, `requireFestivalMembership`, `requireFestivalPermission`, `requireArtistPerformanceAccess`, `requireOrganizerAccess`). Server-side on every protected operation.
- **Notes:** `AuthorizationService` contract and `PERMISSIONS` map defined (unit-tested).
- **Production admin provisioning (2026-12-12):** requested; BLOCKED pending identification of the Supabase project used by Vercel. No account or role changes made. AUTH-02 remains IN_PROGRESS.

### AUTH-03 — Festival-scoped permissions

- **Status:** IN_PROGRESS · **Depends on:** CORE-03
- **Acceptance:** memberships and permissions. No cross-festival access via ids. App-level + RLS. Narrow trusted paths.
- **Notes:** `festival_memberships`, RLS helpers and policies for core tables are done. Every future table adds its policies in the same migration.
- **Tests:** pgTAP 25/25, integration 6/6.

### AUTH-04 — Anonymous fan sessions

- **Status:** DONE · **Depends on:** AUTH-02, QA-01
- **Acceptance:** festival-scoped, time-limited, revocable, rate-limited, unguessable tokens. Replay protection. No IP-only identity. No storage browsing.
- **Notes:** design: 256-bit random token + HMAC (`GUEST_SESSION_SECRET`), store SHA-256 hash only.

### AUTH-05 — Brand and artist invitations

- **Status:** IN_PROGRESS · **Depends on:** AUTH-03
- **Acceptance:** create, secure token, expiration, accept, revoke, no duplicate memberships. Hashed tokens. Generic membership contract for Dev 2.

### AUTH-06 — Password recovery

- **Status:** REVIEW · **Depends on:** AUTH-01
- **Acceptance:** Supabase recovery flow with expiring tokens and generic responses (no account enumeration). Email provider documented.
- **Limitations:** production SMTP provider not chosen (needs credentials).

### AUTH-07 — Authorization and isolation tests

- **Status:** IN_PROGRESS · **Depends on:** AUTH-01..06
- **Acceptance:** unauthorized, expired sessions, invalid invitations, cross-festival, guest/artist/organizer, privilege escalation, RLS for anon and authenticated.
- **Tests so far:** pgTAP `001_core_rls.test.sql`, integration `supabase-auth-rls.test.ts`.

---

## Phase 3 — Festival management

### FEST-01 — Festival database schema

- **Status:** DONE · **Depends on:** CORE-03
- **Acceptance:** UUID ids, `timestamptz`, IANA timezone, suggested fields.
- **Notes:** `festivals` table includes the optional upload window, status enum and archived consistency check. Timezone validated by trigger.
- **Tests:** pgTAP (invalid timezone, immutable columns, RLS).

### FEST-02 — Festival CRUD

- **Status:** DONE · **Depends on:** FEST-01, AUTH-02
- **Acceptance:** create (platform admin, ADR-002), update, get, list authorized, archive. No hard delete.
- **Notes:** `admin_create_festival()` exists and is tested.

### FEST-03 — Date and time configuration

- **Status:** DONE · **Depends on:** FEST-01
- **Acceptance:** validates window, timezone, upload window. Handles multi-day, past midnight, DST, ambiguous timestamps.

### FEST-04 — Geographical festival zones

- **Status:** DONE · **Depends on:** CORE-03
- **Acceptance:** PostGIS Polygon/MultiPolygon, GeoJSON in/out (lon,lat), WGS84, validation (ranges, closure, self-intersection, empty), GiST index, reusable service for festival, stage and external zones.

### FEST-05 — Public festival endpoint

- **Status:** DONE · **Depends on:** FEST-01
- **Acceptance:** returns only approved public fields.
- **Notes:** `get_public_festival(slug)` exists (whitelisted columns, published only, tested). The HTTP endpoint is still to do.

### FEST-06 — QR codes and public links

- **Status:** DONE · **Depends on:** FEST-05
- **Acceptance:** stable public URLs from `PUBLIC_FRONTEND_URL`. QR codes reference public URLs only.

### FEST-07 — Stage management

- **Status:** DONE · **Depends on:** FEST-04
- **Acceptance:** create, update, list, archive stages. Geometry valid and inside the festival.

### FEST-08 — Artist performance schedules

- **Status:** DONE · **Depends on:** FEST-07, ART-01 (schema)
- **Acceptance:** stage in festival, artist assigned, start < end, inside window (or approved exception), stage conflicts detected. Single scheduling owner.

### FEST-09 — Festival lifecycle

- **Status:** DONE · **Depends on:** FEST-02
- **Acceptance:** DRAFT→PUBLISHED→ACTIVE→ENDED→ARCHIVED with explicit transitions. Uploads blocked outside windows. Audited.

### FEST-10 — Festival isolation tests

- **Status:** IN_PROGRESS · **Depends on:** all FEST, PHOTO, ART
- **Acceptance:** Festival A users cannot access or modify Festival B festivals, stages, zones, memberships, photos, schedules or storage.
- **Tests so far:** festivals and memberships (pgTAP + integration).

---

## Phase 4 — Photo upload and processing

| ID       | Title                             | Status | Depends on                | Acceptance (summary)                                                                                                                  |
| -------- | --------------------------------- | ------ | ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| PHOTO-01 | Photo schema                      | DONE   | FEST-01, ADR-007          | Separate processing/moderation/face-index states. Ownership constraints. Festival-consistent FKs                                      |
| PHOTO-02 | Direct and multiple uploads       | DONE   | CORE-05, CORE-06, AUTH-04 | Upload sessions, idempotency keys, signed direct uploads, size limits, expiry, verified finalization, job creation                    |
| PHOTO-03 | Format and size validation        | DONE   | PHOTO-02                  | Magic bytes, JPEG/PNG/WebP (HEIC only if verified), dimension and decompression-bomb limits                                           |
| PHOTO-04 | EXIF extraction                   | DONE   | —                         | Optional time and offset, orientation and dimensions. Never extract GPS or device identifiers                                         |
| PHOTO-05 | Gallery location independence     | DONE   | FEST-04, PHOTO-04         | ADR-018 replaces GPS checks. Tagged and untagged originals follow the same safety checks                                              |
| PHOTO-06 | Optional capture time             | DONE   | FEST-03, PHOTO-04         | No capture-time gate for gallery uploads. Ambiguous or missing time cannot create an artist association                               |
| PHOTO-07 | AI content validation integration | DONE   | CORE-09 (Dev 2 provider)  | Consumes `ImageValidationService`. Mock local only. Never auto-approves on failure                                                    |
| PHOTO-08 | Processing pipeline               | DONE   | PHOTO-03..07, CORE-06     | Durable, idempotent stages, retries, manual review, restarts, no repeated AI calls                                                    |
| PHOTO-09 | Thumbnails                        | DONE   | PHOTO-08                  | Orientation preserved, metadata stripped, no GPS, deterministic paths                                                                 |
| PHOTO-10 | Duplicate detection               | DONE   | PHOTO-01                  | SHA-256 per festival. No leak of other users' uploads                                                                                 |
| PHOTO-11 | Gallery API                       | DONE   | PHOTO-09                  | Cursor pagination, signed thumbnail URLs, no paths, GPS, uploader or provider data                                                    |
| PHOTO-12 | Rejection reasons and status      | DONE   | PHOTO-08                  | Stable reason codes. Internal vs user-facing separation                                                                               |
| PHOTO-13 | Organizer moderation              | DONE   | PHOTO-08, AUTH-02         | Queue, approve/reject/hide, history with actor, reason, previous and new state                                                        |
| PHOTO-14 | Pipeline integration tests        | DONE   | PHOTO-*                   | Valid, invalid format, oversized, no EXIF, outside zone/time, duplicate, AI timeout, restart, repeated finalize, unauthorized gallery |

### Investigație batch 49 fotografii — 2026-12-12

- **Status:** REVIEW — diagnosticul inițial a fost read-only. ADR-018 modifică politica locală. Starea lotului din staging nu a fost modificată.
- Sesiunea `d812b2c5-2583-40b1-a786-1bae8c8b2ba6`: 49 procesate `COMPLETED`, dintre care 34 `REJECTED` (`CONTENT_REJECTED`, AI `RULE_NOT_SATISFIED`) și 15 `PENDING_REVIEW`. Toate 49 au `MISSING_GPS` și `MISSING_TIMESTAMP`; verificările FILE, DUPLICATE și AI_MODERATION au trecut pentru toate.
- Regula cerută de pipeline este `festival_context`: scena trebuie să sugereze un festival, concert sau eveniment. Șase imagini trec AI_CONTENT, nouă sunt incerte; lipsa metadatelor le menține în review. Eventuala schimbare de politică necesită decizia owner-ului. Dovezi și limite în WORKLOG.

## Phase 5 — Photo discovery and face recognition

> Production biometric processing stays disabled (`FEATURE_FACE_SEARCH_ENABLED=false`) until legal approval is documented. **Production use: BLOCKED (legal/DPIA).**

| ID      | Title                          | Status    | Depends on         | Acceptance (summary)                                                                 |
| ------- | ------------------------------ | --------- | ------------------ | ------------------------------------------------------------------------------------ |
| FACE-01 | Provider research and PoC      | TODO (M1) | authorized dataset | Comparison per `AI_PROVIDER_EVALUATION.md` with real measurements on authorized data |
| FACE-02 | Provider abstraction           | TODO      | FACE-01            | detect/index/search/delete interface. Deterministic mock                             |
| FACE-03 | Multiple faces per photo       | TODO      | FACE-02            | Minimal data. No global identity. No names                                           |
| FACE-04 | Festival-scoped indexing       | TODO      | FACE-03            | Per-festival collections. Deletable. Respects the flag                               |
| FACE-05 | Selfie upload and quality      | TODO      | CORE-05, FACE-02   | Exactly one face, quality check, short retention, no enrollment                      |
| FACE-06 | Similarity search              | TODO      | FACE-04            | Thresholds configurable, dedup, pagination, timeouts. Probabilistic                  |
| FACE-07 | Threshold configuration        | TODO      | FACE-01            | FAR/FRR documented. Conservative defaults                                            |
| FACE-08 | Anonymous search sessions      | TODO      | AUTH-04            | Session binding, consent, expiry, anti-enumeration, rate limits                      |
| FACE-09 | Personalized gallery           | TODO      | FACE-06            | Only authorized photos. Publication policy still applies                             |
| FACE-10 | Secure downloads and sharing   | TODO      | CORE-05            | Short-lived signed URLs. Revocable, time-limited share tokens                        |
| FACE-11 | Consent and biometric deletion | TODO      | FACE-04            | Versioned consent, withdrawal, provider-side deletion confirmed or recorded          |
| FACE-12 | Accuracy and performance tests | TODO      | FACE-06            | Measured vs projected, kept separate                                                 |

Manual suite prepared (2026-12-12): [Facial recognition test plan](FACE_TEST_PLAN.md), with image fixtures, 27 cases and expected outcomes. Not executed; FACE-12 remains TODO until measurements exist.

## Phase 6 — Artist management

| ID     | Title                         | Status      | Depends on        | Acceptance (summary)                                                          |
| ------ | ----------------------------- | ----------- | ----------------- | ----------------------------------------------------------------------------- |
| ART-01 | Artist schema                 | DONE        | FEST-01           | Artists separate from accounts. Assignments, favorites, publications          |
| ART-02 | Artist CRUD and assignment    | DONE        | ART-01, AUTH-05   | Organizer-managed. Festival-scoped                                            |
| ART-03 | Stage and performance slots   | DONE        | FEST-08           | Reuses FEST-08 scheduling only                                                |
| ART-04 | Avoid ambiguous stage matches | DONE        | FEST-04, PHOTO-11 | Approved photos only. No time-only assignment across overlapping performances |
| ART-05 | Match by timestamp            | DONE        | ART-04, PHOTO-06  | Configurable tolerance. No definitive matches                                 |
| ART-06 | Artist gallery                | DONE        | ART-05            | Only own performances and festivals                                           |
| ART-07 | Favorites                     | DONE        | ART-06            | Unique per artist and photo. Access re-validated                              |
| ART-08 | Selected photo publishing     | DONE        | ART-07            | Explicit, revocable, audited. Favorites ≠ publication                         |
| ART-09 | Downloads and sharing         | DONE        | FACE-10           | Reuses shared download service                                                |
| ART-10 | Artist isolation tests        | IN_PROGRESS | ART-*             | Unrelated artists, cross-festival, revoked, expired URLs                      |

## Phase 7 — Organizer analytics

| ID      | Title                       | Status | Depends on       | Acceptance (summary)                                          |
| ------- | --------------------------- | ------ | ---------------- | ------------------------------------------------------------- |
| STAT-01 | Overview statistics         | DONE   | PHOTO-08, ART-02 | Aggregate counts only. Efficient queries                      |
| STAT-02 | Upload and validation stats | DONE   | PHOTO-08         | Bounded ranges and intervals. Throughput, outcomes, durations |
| STAT-03 | Activity monitoring         | DONE   | QA-08            | Paginated, polling. Dev 2 extension point                     |

## Phase 8 — Security and production readiness

| ID    | Title                      | Status      | Depends on  | Acceptance (summary)                                                                                         |
| ----- | -------------------------- | ----------- | ----------- | ------------------------------------------------------------------------------------------------------------ |
| QA-01 | Rate limiting              | TODO        | —           | Distributed, configurable. Backend choice pending (Upstash Redis vs Postgres)                                |
| QA-02 | Storage access security    | TODO        | CORE-05     | Private, expiring, ownership, no enumeration, cleanup                                                        |
| QA-03 | Festival isolation testing | IN_PROGRESS | all modules | Restricted DB roles. Id tampering across all resources (core tables done)                                    |
| QA-04 | Retention and deletion     | TODO        | CORE-06     | Configurable retention, scheduled cleanup                                                                    |
| QA-08 | Audit logs                 | IN_PROGRESS | CORE-03     | `audit_logs` append-only + RLS done. Wiring into each admin action remains                                   |
| QA-09 | Backend E2E (shared)       | DONE        | all         | Postman/newman on staging, real OpenAI + OpenCV face search: 103/103 (2026-12-11; 2026-12-12 on new project) |
| QA-10 | Production config (shared) | TODO        | all         | Deploy config, monitoring, backups, flags, rollback. `/health` and `/ready` done                             |

The [complete UI v1 plan](ui-v1/README.md) tracks frontend E2E separately from backend QA-09. Five local Playwright scenarios passed on the initial production build and on the local development server after the [Street Pink refresh](ui-v1/DESIGN.md#implemented-street-pink-refresh). UI-07 acceptance remains in progress.

## Open questions for the owner

| #   | Question                                                                                                                                       | Needed by       |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------- | --------------- |
| 1   | Who provides the authorized face dataset for FACE-01, and under which consent form?                                                            | Milestone 1     |
| 2   | ~~Default gallery visibility~~ **Answered 2026-12-10 (owner):** organizers and artists only; fans see their own photos and face-search results | PHOTO-11        |
| 3   | ~~Rate limiting backend~~ **Decided 2026-12-10:** Postgres-based (no extra vendor), see WORKLOG                                                | QA-01 / AUTH-04 |
| 4   | Hosting region / data residency (EU) for Vercel functions and Inngest (Supabase staging is in eu-west-1)                                       | CORE-04         |
| 5   | Photo rights: what licence do uploaders grant (gallery display, artist publication, commercial use)?                                           | ART-08          |
| 6   | Production email (SMTP) provider for auth emails                                                                                               | AUTH-06         |

## Implementation update — automatic challenges and discovery (2026-12-11)

FACE-02..11 are IN_PROGRESS. Session APIs, worker registration, CPU provider, eligibility,
withdrawal, retention and exact pgvector search are implemented. Local database checks
and the synthetic integration flow pass. Real-face calibration and authorized-data
evaluation remain pending. Production biometrics stay disabled pending approval.

Challenges with a required `product_held` rule use automatic decisions and reward allocation.
Existing challenge versions retain their rules. Product-reference, zone and capture-time
requirements are validated. Real OpenAI evaluation remains pending.

### Pilot safety update — 2026-12-11

Implemented organizer-controlled discovery eligibility and bounded preview audiences, atomic withdrawal, cleanup surviving session deletion, retryable failed indexes and model-version reindexing. Challenge references resolve the configured product assets, duplicate-image claims serialize in SQL, approved rewards have reconciliation, and real environments refuse mock challenge processing. Vision request budgets reserve attempts atomically before paid inference. FACE remains IN_PROGRESS until authorized-data calibration and real-image evaluation. The pilot audience policy supports at most 100 viewers per photo.

Verification for this update: 74 unit tests, 50 integration tests and 105 pgTAP checks pass, as do typecheck, lint, formatting and build. OpenAI authentication and live moderation succeeded. Live product validation is BLOCKED by the provider response `credit_balance_exhausted` / `insufficient_quota`. Authorized real-face accuracy remains unverified. These gates keep the pilot discovery work IN_PROGRESS.

## Two photo flows — 2026-12-12

- **REVIEW** · [Static audit, code review and execution plan](PHOTO_FLOWS_HANDOFF.md), ADR-018.
- **REVIEW** · Shared uploads, optional artist time signal, matched downloads, device presence, item validation and UI changes implemented locally. ADR-018 supersedes historical PHOTO-05/06 and ART-04 requirements. No staging rollout or historical approvals.
- **REVIEW** · Organizer upload shortcut and authorized discovery across contributors exercised locally with synthetic images. Browser coverage and remaining limits are recorded in WORKLOG.

## Teste private reale — 2026-12-12

- **REVIEW** · 66/66 imagini moderate și aprobate în trei festivaluri locale. OpenCV real la 0.9 fără rezultate, comparație locală la 0.5 cu 2/7/6 candidați, download și izolare verificate. Calibrarea rămâne deschisă.
- **REVIEW** · Challenge Coca-Cola cu imagine reală, verificare OpenAI și recompensă ALLOCATED. Locația browserului simulată și referința identică cu imaginea de intrare limitează concluziile. Fără deploy sau date personale în Git.

## Public guest selfie upload — 2026-12-12

- **REVIEW** · ADR-019 and discovery contract v1.3.0. Public matching switch, direct single-selfie entry, optional guided scanning and guest downloads implemented. Reward participation requires login. Private audiences retain their restrictions.

- **REVIEW** · Buton Încarcă un selfie vizibil pe homepage și pagina festivalului. Homepage navighează după selectarea festivalului, fără login. Mesaj de indisponibilitate când funcția este oprită.

- **REVIEW** · Fix scanner startup cu runtime/model pe același origin, timeout și revenire la upload manual. Compatibilitate pentru preview pe DB fără coloana de grant download. Migrarea shared pentru download rămâne necesară.

- **REVIEW** · Album QR găzduit: 40 fotografii reale din folderul general încărcate, moderate, aprobate și activate pentru public matching, conform cererii owner-ului. Toate cele 40 INDEXED; selfie guest real pe Vercel: HTTP 200, o potrivire. Scanner laptop: raport video corect, procesare limitată pe cadre noi, centrare și filtrare a detecțiilor suprapuse. 77 unitare, 2 integrări și 9 E2E trecute; test privat cu selfie real 1/1. Modelul și WASM se încarcă în paralel, cu cache și anulare. Calibrarea, performanța la prima încărcare și validarea pe hardware fizic rămân deschise.

## Cameră nativă pentru căutare — 2026-12-12

- **DONE** · ADR-020 înlocuiește scannerul browser din ADR-017. Camera capturează explicit un JPEG și pornește automat fluxul single-selfie existent. Fără model client sau cinci poziții. Feedback, retry și cleanup implementate. Build, typecheck/lint/format, 75 unitare și 13 E2E trecute. Cameră live cu selfie autorizat ca video de test: 241 ms, cinci rezultate afișate și încărcate, zero cereri de model. Flux guest complet verificat. Matching-ul real și verificarea live sunt consemnate în WORKLOG. Nu declarăm calibrarea generală a preciziei sau hardware-ul fizic validate.

## 2026-12-12 · Section 1 și festivalul de test

- **REVIEW** · Integrarea consolelor cu API-urile existente, păstrarea camerei ADR-020 și a uploadului, înlocuirea interfeței vechi. Verificările automate au trecut. Diferențele vizuale și funcționale rămân documentate în docs/ui-v2/FIGMA_SECTION1.md.
- **REVIEW** · Beach Please este singurul festival public din staging. Celelalte patru sunt arhivate, nu șterse fizic.
- **REVIEW** · Pe 4533cf2 au trecut build, lint, typecheck, format, 75 teste unitare, 53 de integrare, 117 pgTAP și 15 E2E. Validarea pe dispozitive fizice rămâne deschisă.
- **REVIEW** · Home pe /, reluare selfie și upload, feedback pentru semnal slab. Fără contracte noi. Precizia pe publicul real nu a fost certificată.
- **REVIEW** · 236c79a verificat cu 261 de teste automate, loginul separat și cache-ul validate pe domeniul public. Măsurarea preciziei recunoașterii pe date reale și testul de teren rămân deschise.

## 2026-12-12 · Moderare și download

- **REVIEW** · ADR-021, discovery 2.0.0. Acțiuni doar la verificare manuală, download automat pentru potriviri autorizate. Testele vizate trec. Lint global trece după sincronizare.
- **REVIEW** · 704f0d0 păstrează originalul până la 10 MiB. Cele 261 de teste trec. Cauza căutării reale cu zero rezultate rămâne neconfirmată.

## 2026-12-12 · Indexarea fotografiilor de grup

- **REVIEW** · Păstrăm rezoluția DISPLAY la indexare. Impactul asupra potrivirilor reale rămâne de măsurat pe date autorizate.

## 2026-12-12 · Fluxul de căutare și export

- **REVIEW** · Cameră și fișier la repetare, previzualizare temporară, descărcarea selecției într-un ZIP cu autorizarea existentă. 77 teste unitare și 16 E2E trecute. Durata pe rețeaua fizică a festivalului rămâne nemăsurată.
