# Security

## Principles

1. **Defense in depth.** Application guards **and** Postgres RLS both enforce festival isolation.
2. **Least privilege.** Tables start with `revoke all`, then minimal table and column grants. The service role is used only on trusted server paths.
3. **No existence leaks.** Inaccessible festival resources return `404`.
4. **Fail safe.** Missing GPS, AI failures and provider outages never auto-approve content.
5. **Privacy by default.** Biometric features are off (`FEATURE_FACE_SEARCH_ENABLED=false`) until legal approval.

## Authorization model

- Identity comes from Supabase Auth (JWT). Guests use festival-scoped, time-limited, HMAC-signed session tokens (AUTH-04). Only a hash is stored. IP addresses are never used as identity.
- Roles are festival-scoped (`festival_memberships`): `ORGANIZER`, `ARTIST`, `BRAND`, `FAN`.
- Platform admin (`profiles.is_platform_admin`) is DB-only and can create festivals (ADR-002).
- RLS helpers (`private.has_festival_role`, `private.is_festival_member`, `private.is_platform_admin`) are `SECURITY DEFINER`, use `search_path = ''`, and answer only about `auth.uid()`.

### Enforced today (Milestone 0, tested)

| Control                                                                                                                             | Test                            |
| ----------------------------------------------------------------------------------------------------------------------------------- | ------------------------------- |
| RLS enabled on all tables                                                                                                           | pgTAP                           |
| anon has no direct access to `festivals`; public data only through `get_public_festival` (published festivals, whitelisted columns) | pgTAP + integration             |
| Members see only their festivals; cross-festival reads and updates have no effect                                                   | pgTAP + integration             |
| Organizers cannot change `status`, `id`, `created_by`                                                                               | pgTAP (column grants + trigger) |
| No direct membership writes by users                                                                                                | pgTAP                           |
| Users cannot set `is_platform_admin`                                                                                                | pgTAP + integration             |
| Only platform admins/operators can create festivals                                                                                 | pgTAP + integration             |
| `audit_logs` append-only                                                                                                            | pgTAP                           |
| Last active organizer cannot be revoked                                                                                             | pgTAP                           |

## Secrets and configuration

- All configuration is validated at startup (`src/shared/config/env.ts`). Error messages contain variable names, never values.
- `SUPABASE_SERVICE_ROLE_KEY`, `GUEST_SESSION_SECRET` and `INNGEST_SIGNING_KEY` are server-only. `.env*` is git-ignored except `.env.example`.
- Production refuses the mock AI provider, the mock face provider with face search enabled, and the Inngest dev mode.

## Logging

Structured JSON (pino). Redaction covers passwords, tokens, authorization/cookie headers, signed URLs, embeddings, selfies, emails, secrets and API keys. Redaction is a safety net: code must not pass these values to the logger. Client errors (4xx) are logged without stack traces. 5xx errors are logged with the cause, and the client gets only a generic message.

## Storage (planned, CORE-05 / QA-02)

Private buckets only. Server-generated keys scoped by festival. Short-lived signed URLs. Ownership is verified on upload completion. Abandoned uploads are cleaned up. No permanent public URLs for private assets.

## Biometric data (FACE-*)

- Legal prerequisites before any real processing: legal basis (GDPR Art. 9), DPIA, consent and notice, rights of all photographed people (not just the selfie uploader), minors, retention, provider DPA and international transfers.
- Selfie uploader consent does **not** authorize indexing every person in festival photos.
- Development uses synthetic data or explicitly consenting participants only. `tests/fixtures/private/` is git-ignored.
- No global identity database, no names, no raw embeddings in API responses or logs.

## Open security items

| Item                                                          | Task    | Status                     |
| ------------------------------------------------------------- | ------- | -------------------------- |
| Distributed rate limiting backend (Upstash Redis vs Postgres) | QA-01   | Decision pending           |
| Email provider for auth emails (SMTP)                         | AUTH-06 | Pending, needs credentials |
| Data residency / hosting region (EU) for Supabase and Inngest | QA-10   | Pending owner decision     |
| Legal approval for biometric processing                       | FACE-*  | BLOCKED (legal)            |
