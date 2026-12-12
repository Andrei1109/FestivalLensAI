# Database

Supabase Postgres 17 + PostGIS. **SQL migrations in `supabase/migrations/` are the source of truth.** TypeScript types are generated with `pnpm db:types` into `src/shared/database/database.types.ts`. Do not edit that file by hand.

## Conventions

- Migration files are named `YYYYMMDDHHMMSS_<area>_<what>.sql` (created with `pnpm db:migration:new <name>`). Timestamps keep Developer 1 and Developer 2 files unique.
- **Never modify a migration that has been applied to a shared environment** (staging/production). Write a new migration instead. Locally applied but unshared migrations may be edited, followed by `pnpm db:reset`.
- UUID primary keys (`gen_random_uuid()`), except append-only logs, which use `bigint identity`.
- `timestamptz` everywhere. Festival-local interpretation uses `festivals.timezone` (IANA).
- `created_at` / `updated_at` on mutable tables (`private.set_updated_at()` trigger).
- RLS enabled on **every** table in `public`. Privileges start from `revoke all`, then minimal table/column grants.
- Helper functions live in the `private` schema (not exposed via PostgREST), `SECURITY DEFINER` with `search_path = ''`.
- Extensions live in the `extensions` schema.
- JSONB only for genuinely flexible data (audit metadata, normalized provider metadata), always size-checked.
- Festival consistency: child tables that carry `festival_id` and reference a festival-scoped parent use composite foreign keys `(festival_id, parent_id)` so a row cannot point to a parent in another festival.
- Deletion policy: festivals are never hard-deleted (`ARCHIVED`). Personal and biometric data have explicit retention and deletion (QA-04, FACE-11).

## Implemented (Milestone 0)

| Migration                                    | Contents                                                                                                                                            |
| -------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `20261210120000_core_extensions.sql`         | `postgis`, `pgcrypto` (schema `extensions`), schema `private`                                                                                       |
| `20261210120100_core_identity_festivals.sql` | enums, `profiles`, `festivals`, `festival_memberships`, `audit_logs`, RLS helpers, `admin_create_festival()`, `get_public_festival()`, RLS policies |

### Tables

**profiles**: 1:1 with `auth.users` (created by trigger). `display_name`, `is_platform_admin` (DB-only, ADR-002).
Users may read and update only their own `display_name`.

**festivals**: `name`, `slug` (unique, kebab-case), `description`, `timezone` (validated against `pg_timezone_names`), `starts_at`, `ends_at`, optional `upload_opens_at`/`upload_closes_at`, `status` (`DRAFT|PUBLISHED|ACTIVE|ENDED|ARCHIVED`), `created_by`, `archived_at`.
Members read. Organizers may update descriptive and time columns only. `status` changes go through lifecycle functions (FEST-09). There is no INSERT policy: creation only via `admin_create_festival()`. No deletes.

**festival_memberships**: `(festival_id, user_id, role)` unique, `status ACTIVE|REVOKED`, `granted_by`, `revoked_at`.
A user can hold several roles per festival and different roles across festivals. A trigger keeps at least one active organizer per festival. No direct writes from `authenticated`: changes go through invitation/revocation workflows (AUTH-05).

**audit_logs**: append-only (UPDATE/DELETE/TRUNCATE rejected by trigger), `actor_type`, `actor_user_id`, `festival_id`, `action` (`domain.verb`), `resource_type`, `resource_id`, `correlation_id`, `metadata` (≤ 4 KB).
Organizers read their festival's entries. Written only through `private.write_audit()` (service role / SECURITY DEFINER workflows).

### Functions

| Function                                       | Who                       | Purpose                                                     |
| ---------------------------------------------- | ------------------------- | ----------------------------------------------------------- |
| `private.is_platform_admin()`                  | RLS                       | Caller has the DB-managed super admin flag                  |
| `private.has_festival_role(festival, roles[])` | RLS                       | Caller holds an ACTIVE membership with one of the roles     |
| `private.is_festival_member(festival)`         | RLS                       | Any active role                                             |
| `private.write_audit(...)`                     | service role              | Append an audit event                                       |
| `public.admin_create_festival(...)`            | operator / platform admin | Create festival + first organizer + audit event, atomically |
| `public.get_public_festival(slug)`             | anon, authenticated       | Approved public fields of PUBLISHED/ACTIVE/ENDED festivals  |

## Proposed full schema (to be implemented per milestone)

Consolidations versus the brief are explained in ADR-007.

```mermaid
erDiagram
  profiles ||--o{ festival_memberships : has
  festivals ||--o{ festival_memberships : has
  festivals ||--o{ festival_invitations : has
  festivals ||--o{ festival_zones : has
  festivals ||--o{ stages : has
  festival_zones |o--o| stages : "stage geometry"
  artists ||--o{ festival_artists : "assigned to"
  festivals ||--o{ festival_artists : has
  profiles |o--o{ artist_accounts : "linked to"
  artists ||--o{ artist_accounts : has
  festivals ||--o{ performances : has
  stages ||--o{ performances : hosts
  festival_artists ||--o{ performances : performs

  festivals ||--o{ guest_sessions : has
  festivals ||--o{ upload_sessions : has
  guest_sessions |o--o{ upload_sessions : owns
  profiles |o--o{ upload_sessions : owns
  upload_sessions ||--o{ photos : contains
  festivals ||--o{ photos : has
  photos ||--o{ photo_assets : derivatives
  photos ||--o{ photo_validation_results : checks
  photos ||--o{ photo_moderation_events : history
  photos ||--o{ photo_share_links : shared

  photos ||--o{ face_index_entries : faces
  festivals ||--o{ face_search_sessions : has
  face_search_sessions ||--o{ face_search_results : results
  photos ||--o{ face_search_results : matched
  consent_records |o--o{ face_search_sessions : authorizes

  performances ||--o{ artist_photo_associations : candidates
  photos ||--o{ artist_photo_associations : candidates
  artists ||--o{ artist_photo_favorites : favorites
  photos ||--o{ artist_photo_favorites : favorited
  photos ||--o{ photo_publications : published

  festivals ||--o{ audit_logs : events
```

| Table                       | Task         | Notes                                                                                                                                                                                                                                                         |
| --------------------------- | ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `festival_invitations`      | AUTH-05      | `token_hash` (SHA-256), `role`, `email`, `expires_at`, `accepted_at`, `revoked_at`. Plaintext token never stored                                                                                                                                              |
| `guest_sessions`            | AUTH-04      | `festival_id`, `token_hash`, `expires_at`, `revoked_at`, `last_seen_at`. HMAC-signed opaque token                                                                                                                                                             |
| `festival_zones`            | FEST-04      | `kind festival_boundary                                                                                                                                                                                                                                       | stage                                                     | external`, `owner_module` (`core`/ Dev 2),`geom geometry(MultiPolygon,4326)` + GiST index |
| `stages`                    | FEST-07      | `festival_id`, `name`, `zone_id` → `festival_zones` (same festival, composite FK), `archived_at`                                                                                                                                                              |
| `artists`                   | ART-01       | Artist profile, separate from auth accounts                                                                                                                                                                                                                   |
| `festival_artists`          | ART-02       | Assignment of an artist to a festival (`status`)                                                                                                                                                                                                              |
| `artist_accounts`           | ART-01       | Link between `profiles` and `artists` (an account may manage an artist)                                                                                                                                                                                       |
| `performances`              | FEST-08      | `festival_id`, `stage_id`, `artist_id`, `starts_at`, `ends_at`, `status`. Exclusion constraint (`btree_gist`) prevents overlaps on one stage                                                                                                                  |
| `upload_sessions`           | PHOTO-02     | Owner (user or guest), `idempotency_key`, `expires_at`, `status`                                                                                                                                                                                              |
| `photos`                    | PHOTO-01     | Includes the metadata (merged `photo_metadata`): `captured_at`, `capture_time_kind`, `gps geography(Point)`, `width`, `height`, `orientation`, `format`, `content_hash`. Separate `processing_status`, `moderation_status`, `face_index_status`, `deleted_at` |
| `photo_assets`              | PHOTO-09     | `kind thumbnail                                                                                                                                                                                                                                               | preview`, storage key, dimensions. No EXIF in derivatives |
| `photo_validation_results`  | PHOTO-05..07 | One row per check (`file                                                                                                                                                                                                                                      | location                                                  | timestamp                                                                                 | ai`) with `outcome`, `reason_code`, normalized provider metadata |
| `photo_moderation_events`   | PHOTO-13     | Actor, reason, previous/new state (append-only)                                                                                                                                                                                                               |
| `photo_share_links`         | FACE-10      | `token_hash`, `expires_at`, `revoked_at`                                                                                                                                                                                                                      |
| `face_index_entries`        | FACE-03/04   | `festival_id`, `photo_id`, `provider`, `provider_face_ref`, `model_version`, `quality`. **No embeddings when a managed provider is used**                                                                                                                     |
| `face_search_sessions`      | FACE-08      | Guest/user owner, `consent_record_id`, `status`, `expires_at`                                                                                                                                                                                                 |
| `face_search_results`       | FACE-06      | `search_id`, `photo_id`, `similarity`, deduplicated                                                                                                                                                                                                           |
| `consent_records`           | FACE-11      | Versioned consent text id, subject (guest/user), `granted_at`, `withdrawn_at`. No biometric data                                                                                                                                                              |
| `artist_photo_associations` | ART-04/05    | Candidate matches (`stage_match`, `time_match`, `confidence`). Not definitive                                                                                                                                                                                 |
| `artist_photo_favorites`    | ART-07       | Unique `(artist_id, photo_id)`                                                                                                                                                                                                                                |
| `photo_publications`        | ART-08       | Explicit publication state, revocable, audited                                                                                                                                                                                                                |

Developer 2 owns its brand, challenge, submission, reward and brand-analytics tables.

## Local workflow

```bash
pnpm db:start        # start local stack (Docker required); applies migrations + seed
pnpm db:reset        # recreate local DB from migrations + seed
pnpm db:types        # regenerate TS types after a migration
pnpm db:lint         # plpgsql_check on public/private schemas
pnpm db:test         # pgTAP tests in supabase/tests/database
```

Seed accounts (synthetic, password `FestivalLens-dev-2026`): `superadmin@`, `organizer.a@`, `organizer.b@`, `artist.a@`, `brand.a@`, `fan@festivallens.test`. Festivals: `festival-a` (PUBLISHED, organizer A, plus artist/brand/fan members) and `festival-b` (DRAFT, organizer B).
