# API Contracts

Machine-readable spec: [openapi.yaml](openapi.yaml) (OpenAPI 3.1). An endpoint is added to OpenAPI **before** it is implemented.

## Conventions

| Topic           | Convention                                                                                                                                   |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| Base path       | `/api/v1`. Breaking changes require `/api/v2`                                                                                                |
| Format          | JSON (`application/json`), UTF-8. Timestamps in ISO 8601 with offset (UTC `Z`)                                                               |
| IDs             | UUID strings                                                                                                                                 |
| Auth (users)    | `Authorization: Bearer <supabase access token>`                                                                                              |
| Auth (guests)   | `X-Guest-Session: <opaque signed token>` (festival-scoped, AUTH-04)                                                                          |
| Errors          | RFC 9457 `application/problem+json` with `code`, `requestId`, optional `errors[]` (see below)                                                |
| Validation      | Zod schemas per endpoint. Invalid input → `422 VALIDATION_FAILED` with field paths                                                           |
| Pagination      | Cursor-based: `?limit=` (1–100, default 30) and `?cursor=` (opaque). Response `{ items, nextCursor }`. Stable sort with a tiebreaker on `id` |
| Idempotency     | `Idempotency-Key` header on retriable POSTs (upload init/complete, search create). Same key + same body → same result                        |
| Async work      | `202 Accepted` + resource with `status`, then polling via `GET .../status`                                                                   |
| Correlation     | Responses include `x-request-id`. Clients may send `x-correlation-id` (8–128 chars `[A-Za-z0-9._-]`)                                         |
| Caching         | `cache-control: no-store` by default. Public festival info may be cached briefly                                                             |
| Existence leaks | Resources in inaccessible festivals return `404`, not `403`                                                                                  |

## Error format

```json
{
  "type": "https://festivallens.app/problems/validation-failed",
  "title": "Validation Failed",
  "status": 422,
  "detail": "The request is invalid.",
  "code": "VALIDATION_FAILED",
  "requestId": "b012feb8-9feb-44da-bd22-7c9f3666bb69",
  "instance": "/api/v1/festivals",
  "errors": [{ "path": "name", "message": "Too small: expected string to have >=2 characters" }]
}
```

Stable error codes: `VALIDATION_FAILED` (422), `BAD_REQUEST` (400), `UNAUTHENTICATED` (401), `FORBIDDEN` (403), `FEATURE_DISABLED` (403), `NOT_FOUND` (404), `CONFLICT` (409), `INVALID_STATE_TRANSITION` (409), `FESTIVAL_NOT_ACCEPTING_UPLOADS` (409), `GONE` (410), `PAYLOAD_TOO_LARGE` (413), `UNSUPPORTED_MEDIA_TYPE` (415), `RATE_LIMITED` (429, `Retry-After`), `DEPENDENCY_UNAVAILABLE` (503), `INTERNAL_ERROR` (500).

Photo rejection reason codes (PHOTO-12) are returned in photo status resources, not as HTTP errors: `INVALID_FILE`, `FILE_TOO_LARGE`, `UNSUPPORTED_FORMAT`, `CONTENT_REJECTED`, `DUPLICATE_IMAGE`, `AI_PROVIDER_UNAVAILABLE`, `MANUAL_REVIEW_REQUIRED`.

## Endpoint notes (implemented)

- **Register** returns `201` with tokens when Supabase issues a session, otherwise `202 {status: "CONFIRMATION_PENDING"}`. It never reveals whether the email already exists. The same applies to password reset, which always returns `202`.
- **Login / refresh** return `{accessToken, refreshToken, expiresAt, user: {id, email}}`. Wrong credentials return a generic `401`.
- **Invitations:** `POST` returns `{invitationId, invitationToken, expiresAt}`, and the token appears **only once**. It is bound to the invited email. An invalid, expired, revoked or foreign token on accept returns `404`. A duplicate pending invitation returns `409`.
- **Members** list `{memberId, userId, displayName, role, status}`, with no emails. Revoking the last active organizer returns `409`.
- **Guest sessions:**
  - `POST` returns `{sessionId, festivalId, token, expiresAt}`; only PUBLISHED, ACTIVE or ENDED festivals accept them.
  - The guest sends `X-Guest-Session: <token>` and may revoke only its own session.
- **Lifecycle:** `POST /festivals/{id}/status {status}`, with `publish` and `archive` as shortcuts. An invalid transition returns `409 INVALID_STATE_TRANSITION`.
- **Zones:**
  - GeoJSON `Polygon` / `MultiPolygon` in WGS84; zones are returned as `MultiPolygon`.
  - Invalid geometry returns `422` with the reason (`INVALID_GEOJSON`, `EMPTY_GEOMETRY`, `COORDINATE_OUT_OF_RANGE`, `SELF_INTERSECTION`).
  - A second active boundary returns `409`. `DELETE` archives the zone.
- **Performances:**
  - A stage overlap returns `409`. A slot outside the festival window returns `422`, unless `allowOutsideFestivalWindow` is set.
  - Cancelling a performance frees the slot.
- **Public festival** returns name, dates, timezone, stages and schedule (artist names only). Unpublished or unknown slugs return `404`.
- **QR:** `?format=svg|png` encodes `PUBLIC_FRONTEND_URL/f/{slug}`.
- **Uploads:**
  - `POST .../photos/uploads` requires an `Idempotency-Key` and the body `{files: [{contentType, sizeBytes}], termsAccepted: true, termsVersion, allowArtistPublication}`.
  - It returns `201 {uploadId, expiresAt, items: [{photoId, status, upload: {method: "PUT", url, headers}}]}`. Upload each file with `PUT url` and those headers.
  - Same key + same body → `200` with fresh URLs; same key + different body → `409`.
  - Unpublished festival → `404`; outside the upload window → `409 FESTIVAL_NOT_ACCEPTING_UPLOADS`.
  - `POST .../complete` returns `202 {uploadId, items: [{photoId, status}]}`, where status is `QUEUED` or `UPLOAD_MISSING`. It is idempotent.
- **Photo status:** `{processingStatus, moderationStatus, reasonCodes[], checks: [{type, outcome, reasonCode}]}`.
- **Gallery:**
  - Approved photos only. Organizers see all of them; artists see only photos matched to their performances. Other members get `403`.
  - Items carry short-lived `thumbnailUrl` / `previewUrl`.
  - Cursor pagination with `?limit=&cursor=`.
- **Downloads** return `{url, expiresAt}`: a signed URL to the DISPLAY derivative (EXIF/GPS stripped), never the original. They are allowed for the uploader, organizers and matched artists. Authorized face-search results use the dedicated endpoint below.
- **Statistics:**
  - `stats/overview` returns aggregates only: photo counts by status, distinct uploaders, storage bytes, stages, artists, performances, matched photos, members by role.
  - `stats/photos?from=&to=&bucket=hour|day` returns upload buckets, reason-code counts and check outcomes. Hourly ranges are capped at 14 days and daily ranges at 93 days; larger ranges return `422`.
  - `activity?limit=&cursor=&action=` is the audit feed.
- **Artist endpoints:** `?artistId=` is required when the account is linked to several artist profiles; otherwise the call returns `422`. Publishing requires the uploader's `allowArtistPublication`.

### Developer 2 endpoint notes (implemented)

- **Brand access:**
  - Outsiders get `404`. Members whose role does not allow the action get `403`.
  - Organizers of a festival the brand is assigned to act as `ORGANIZER`.
  - Managers can invite and remove only `STAFF`. The last owner cannot be removed (`409`).
- **Assets:**
  - `POST` returns a signed `PUT` upload; `/complete` checks the real file (magic bytes, size, pixel limit).
  - The result is `READY` or `REJECTED`. An asset used by an open challenge cannot be deleted (`409`).
- **Challenges:**
  - Rules use schema v2, documented in `docs/CHALLENGE_ENGINE.md`. Template constraints are enforced (`422`).
  - Editing rules on a draft changes version 1 in place. After publication it creates a new, locked version that applies to future submissions only.
  - Lifecycle errors are `409 INVALID_STATE_TRANSITION` and `409 CHALLENGE_NOT_READY`.
- **Submissions:**
  - `Idempotency-Key` is required (8–128 chars). A replay returns `200` with the same submission.
  - Errors:

    | Code                               | Status |
    | ---------------------------------- | ------ |
    | `LOCATION_INVALID`                 | 422    |
    | `OUTSIDE_ZONE`                     | 422    |
    | `CHALLENGE_NOT_ACTIVE`             | 409    |
    | `PARTICIPATION_LIMIT_REACHED`      | 409    |
    | `REWARD_ALREADY_RECEIVED`          | 409    |
    | `ELIGIBILITY_DECLARATION_REQUIRED` | 422    |

  - `/complete` returns `202` and validation runs asynchronously; poll `GET /submissions/{id}`.
  - Per-rule results are `PASS`, `FAIL`, `UNCERTAIN` or `SKIPPED`, each with a reason code.
- **Rewards:**
  - `GET /me/rewards` shows the code (`XXXX-XXXX-XXXX-XXXX`) only while it is `ALLOCATED`.
  - Redeem returns `200 {outcome: "REDEEMED", rewardTitle}`.
  - Errors:

    | Code                      | Status | Meaning                                  |
    | ------------------------- | ------ | ---------------------------------------- |
    | `INVALID_REWARD_CODE`     | 404    | Unknown code, or a code of another brand |
    | `REWARD_ALREADY_REDEEMED` | 409    |                                          |
    | `REWARD_CODE_EXPIRED`     | 410    |                                          |
    | `REWARD_CODE_REVOKED`     | 409    |                                          |

  - Failed attempts are rate-limited.
- **Sponsor photos:**
  - Only approved submissions are included, and only where the author consented and has not withdrawn.
  - URLs are signed, short-lived and point to EXIF-free derivatives. No user identities are returned.
- **Exports:** `POST` returns `202`. Poll `GET /exports/{id}`; when it is `READY`, `downloadUrl` is signed and valid for 5 minutes, and the file expires after 24 h. CSV cells are quoted, and formula-like values are prefixed with `'`.

## Endpoint catalogue

Status: ✅ implemented · 📝 planned (spec written in OpenAPI before implementation).

| Method       | Path                                                                  | Auth                                     | Task        | Status |
| ------------ | --------------------------------------------------------------------- | ---------------------------------------- | ----------- | ------ |
| GET          | `/health`                                                             | none                                     | CORE-08     | ✅     |
| GET          | `/ready`                                                              | none                                     | QA-10       | ✅     |
| POST         | `/auth/register`                                                      | none                                     | AUTH-01     | ✅     |
| POST         | `/auth/login`                                                         | none                                     | AUTH-01     | ✅     |
| POST         | `/auth/refresh`                                                       | refresh token                            | AUTH-01     | ✅     |
| POST         | `/auth/logout`                                                        | user                                     | AUTH-01     | ✅     |
| GET          | `/auth/me`                                                            | user                                     | AUTH-01     | ✅     |
| POST         | `/auth/password/reset`                                                | none                                     | AUTH-06     | ✅     |
| POST         | `/auth/password/update`                                               | recovery session                         | AUTH-06     | ✅     |
| POST         | `/festivals/{festivalId}/guest-sessions`                              | none (rate-limited)                      | AUTH-04     | ✅     |
| DELETE       | `/festivals/{festivalId}/guest-sessions/{sessionId}`                  | guest                                    | AUTH-04     | ✅     |
| GET          | `/festivals`                                                          | user                                     | FEST-02     | ✅     |
| POST         | `/festivals`                                                          | **platform admin** (ADR-002)             | FEST-02     | ✅     |
| GET          | `/festivals/{festivalId}`                                             | member                                   | FEST-02     | ✅     |
| PATCH        | `/festivals/{festivalId}`                                             | organizer                                | FEST-02/03  | ✅     |
| POST         | `/festivals/{festivalId}/publish`                                     | organizer                                | FEST-09     | ✅     |
| POST         | `/festivals/{festivalId}/archive`                                     | organizer                                | FEST-09     | ✅     |
| GET          | `/public/festivals/{slug}`                                            | none                                     | FEST-05     | ✅     |
| GET          | `/festivals/{festivalId}/qr`                                          | organizer                                | FEST-06     | ✅     |
| GET/POST     | `/festivals/{festivalId}/zones`                                       | organizer                                | FEST-04     | ✅     |
| PATCH/DELETE | `/festivals/{festivalId}/zones/{zoneId}`                              | organizer                                | FEST-04     | ✅     |
| GET/POST     | `/festivals/{festivalId}/stages`                                      | member / organizer                       | FEST-07     | ✅     |
| PATCH        | `/festivals/{festivalId}/stages/{stageId}`                            | organizer                                | FEST-07     | ✅     |
| GET/POST     | `/festivals/{festivalId}/performances`                                | member / organizer                       | FEST-08     | ✅     |
| PATCH        | `/festivals/{festivalId}/performances/{performanceId}`                | organizer                                | FEST-08     | ✅     |
| POST         | `/festivals/{festivalId}/invitations`                                 | organizer                                | AUTH-05     | ✅     |
| GET          | `/festivals/{festivalId}/members`                                     | organizer                                | AUTH-05     | ✅     |
| DELETE       | `/festivals/{festivalId}/members/{memberId}`                          | organizer                                | AUTH-05     | ✅     |
| POST         | `/invitations/accept`                                                 | user                                     | AUTH-05     | ✅     |
| GET          | `/festivals/{festivalId}/invitations`                                 | organizer                                | AUTH-05     | ✅     |
| DELETE       | `/festivals/{festivalId}/invitations/{invitationId}`                  | organizer                                | AUTH-05     | ✅     |
| POST         | `/festivals/{festivalId}/status`                                      | organizer                                | FEST-09     | ✅     |
| POST         | `/festivals/{festivalId}/photos/uploads`                              | guest or user                            | PHOTO-02    | ✅     |
| POST         | `/festivals/{festivalId}/photos/uploads/{uploadId}/complete`          | upload owner                             | PHOTO-02    | ✅     |
| GET          | `/festivals/{festivalId}/photos/{photoId}/status`                     | photo owner                              | PHOTO-12    | ✅     |
| GET          | `/festivals/{festivalId}/gallery`                                     | per gallery visibility                   | PHOTO-11    | ✅     |
| POST         | `/festivals/{festivalId}/photos/{photoId}/download`                   | authorized                               | FACE-10     | ✅     |
| GET          | `/organizer/festivals/{festivalId}/photos`                            | organizer                                | PHOTO-13    | ✅     |
| GET          | `/organizer/festivals/{festivalId}/moderation`                        | organizer                                | PHOTO-13    | ✅     |
| POST         | `/organizer/festivals/{festivalId}/photos/{photoId}/approve`          | organizer                                | PHOTO-13    | ✅     |
| POST         | `/organizer/festivals/{festivalId}/photos/{photoId}/reject`           | organizer                                | PHOTO-13    | ✅     |
| POST         | `/organizer/festivals/{festivalId}/photos/{photoId}/hide`             | organizer                                | PHOTO-13    | ✅     |
| GET          | `/festivals/{festivalId}/photos/mine`                                 | guest or user (own photos)               | PHOTO-12    | ✅     |
| POST         | `/festivals/{festivalId}/photo-search`                                | guest or user, **flag**                  | FACE-08     | 📝     |
| POST         | `/festivals/{festivalId}/photo-search/{searchId}/complete`            | search owner                             | FACE-05     | 📝     |
| GET          | `/festivals/{festivalId}/photo-search/{searchId}/status`              | search owner                             | FACE-08     | 📝     |
| GET          | `/festivals/{festivalId}/photo-search/{searchId}/results`             | search owner                             | FACE-09     | 📝     |
| DELETE       | `/festivals/{festivalId}/photo-search/{searchId}`                     | search owner                             | FACE-11     | 📝     |
| GET/POST     | `/festivals/{festivalId}/artists`                                     | organizer                                | ART-02      | ✅     |
| PATCH        | `/festivals/{festivalId}/artists/{artistId}`                          | organizer                                | ART-02      | ✅     |
| GET          | `/artists/me/performances`                                            | artist                                   | ART-03      | ✅     |
| GET          | `/artists/me/performances/{performanceId}/photos`                     | artist                                   | ART-06      | ✅     |
| GET          | `/artists/me/favorites`                                               | artist                                   | ART-07      | ✅     |
| POST/DELETE  | `/artists/me/favorites/{photoId}`                                     | artist                                   | ART-07      | ✅     |
| POST         | `/artists/me/photos/{photoId}/publish`                                | artist                                   | ART-08      | ✅     |
| POST         | `/artists/me/photos/{photoId}/download`                               | artist                                   | ART-09      | ✅     |
| GET          | `/organizer/festivals/{festivalId}/stats/overview`                    | organizer                                | STAT-01     | ✅     |
| GET          | `/organizer/festivals/{festivalId}/stats/photos`                      | organizer                                | STAT-02     | ✅     |
| GET          | `/organizer/festivals/{festivalId}/activity`                          | organizer                                | STAT-03     | ✅     |
| GET/POST     | `/festivals/{festivalId}/brands`                                      | organizer                                | BRAND-02/03 | ✅     |
| PUT          | `/festivals/{festivalId}/brands/{brandId}/status`                     | organizer                                | BRAND-03    | ✅     |
| GET/PUT      | `/festivals/{festivalId}/brands/{brandId}/zones`                      | organizer                                | BRAND-05    | ✅     |
| GET          | `/festivals/{festivalId}/challenges`                                  | organizer                                | CHALL-10    | ✅     |
| GET          | `/brands/me`                                                          | user                                     | BRAND-06    | ✅     |
| GET/PATCH    | `/brands/{brandId}`                                                   | brand member / owner, manager, organizer | BRAND-01    | ✅     |
| GET          | `/brands/{brandId}/members`                                           | owner, manager, organizer                | BRAND-06    | ✅     |
| DELETE       | `/brands/{brandId}/members/{memberId}`                                | owner, manager (staff only), organizer   | BRAND-06    | ✅     |
| POST         | `/brands/{brandId}/invitations`                                       | owner, manager (staff only), organizer   | BRAND-07    | ✅     |
| GET/POST     | `/brands/{brandId}/assets`                                            | brand member / owner, manager            | BRAND-04    | ✅     |
| POST         | `/brands/{brandId}/assets/{assetId}/complete`                         | owner, manager                           | BRAND-04    | ✅     |
| DELETE       | `/brands/{brandId}/assets/{assetId}`                                  | owner, manager                           | BRAND-04    | ✅     |
| GET/POST     | `/brands/{brandId}/challenges`                                        | brand member / owner, manager            | CHALL-01    | ✅     |
| GET/PATCH    | `/challenges/{challengeId}`                                           | brand member, organizer / owner, manager | CHALL-04    | ✅     |
| PUT          | `/challenges/{challengeId}/rules`                                     | owner, manager                           | CHALL-05    | ✅     |
| POST         | `/challenges/{challengeId}/status`                                    | owner, manager, organizer                | CHALL-08    | ✅     |
| PUT          | `/challenges/{challengeId}/reward`                                    | owner, manager                           | REW-01      | ✅     |
| GET          | `/challenges/{challengeId}/allocations`                               | owner, manager                           | REW-07      | ✅     |
| GET          | `/challenges/{challengeId}/sponsor-photos`                            | owner, manager                           | SUB-12      | ✅     |
| GET          | `/challenges/{challengeId}/stats/daily`                               | brand member, organizer                  | STAT-05     | ✅     |
| GET          | `/challenge-templates`                                                | none                                     | CHALL-03    | ✅     |
| GET          | `/public/festivals/{slug}/challenges`                                 | none                                     | CHALL-09    | ✅     |
| POST         | `/challenges/{challengeId}/submissions`                               | user (Idempotency-Key)                   | SUB-02      | ✅     |
| POST         | `/submissions/{submissionId}/complete`                                | submission owner                         | SUB-03      | ✅     |
| GET          | `/submissions/{submissionId}`                                         | submission owner                         | SUB-09      | ✅     |
| DELETE       | `/submissions/{submissionId}/sponsor-access`                          | submission owner                         | SUB-12      | ✅     |
| GET          | `/me/submissions`                                                     | user                                     | SUB-09      | ✅     |
| GET          | `/me/rewards`                                                         | user                                     | REW-04      | ✅     |
| POST         | `/brands/{brandId}/rewards/redeem`                                    | any brand member                         | REW-05      | ✅     |
| GET          | `/organizer/festivals/{festivalId}/submissions`                       | organizer                                | SUB-11      | ✅     |
| POST         | `/organizer/festivals/{festivalId}/submissions/{submissionId}/review` | organizer                                | SUB-11      | ✅     |
| GET          | `/brands/{brandId}/analytics`                                         | brand member, organizer                  | STAT-04..07 | ✅     |
| GET/POST     | `/brands/{brandId}/exports`                                           | owner, manager                           | STAT-08/09  | ✅     |
| GET          | `/brands/{brandId}/exports/{exportId}`                                | owner, manager                           | STAT-08/09  | ✅     |
| POST         | `/inngest` (internal, signed)                                         | Inngest signing key                      | CORE-06     | 📝     |

An importable API collection (`docs/api-collection/`, Bruno or Postman) will be added with the first business endpoints (Milestone 2).

### FACE-05..11 — Festival face searches

All paths are under `/api/v1/festivals/{festivalId}/face-searches`. A user or festival guest owns each session.

| Method | Path suffix            | Contract                                                                                                                                                                                                                                           |
| ------ | ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| POST   | (collection)           | Requires `Idempotency-Key` and `{ consentAccepted: true, consentVersion, frames? }`. `frames` (1–5, default 1) is the number of live-scan frames. Returns session ID, status, expiry, `upload` (frame 0) and `uploads` (one signed PUT per frame). |
| POST   | `/{searchId}/complete` | Verifies that every frame was uploaded and queues recognition. Returns 202.                                                                                                                                                                        |
| GET    | `/{searchId}`          | Returns status, expiry and any failure reason.                                                                                                                                                                                                     |
| GET    | `/{searchId}/results`  | Returns approved eligible photo IDs and short-lived preview URLs. Supports `limit` and `cursor`.                                                                                                                                                   |
| DELETE | `/{searchId}`          | Withdraws session consent, invalidates results and removes the selfie. Returns 204.                                                                                                                                                                |

A challenge version with a required `product_held` rule requires a matching required product with a reference asset. Its submissions decide automatically and cannot be overridden through organizer review.

### Photo discovery access (pilot)

`PUT /api/v1/organizer/festivals/{festivalId}/photos/{photoId}/discovery` requires organizer access. Body has `eligible` (boolean), `rightsConfirmed` (literal true) and `audience` (up to 100 strings `user:<uuid>` or `guest:<uuid>`). The organizer confirms the collection's rights and explicitly authorizes viewers. Replacing the list revokes future result URLs for removed viewers. Existing signed links expire at their original TTL. An uploaded portrait alone does not grant access. Eligible photos must be approved and completely processed. Results are a snapshot; create a new search after later uploads finish indexing.

Live scan (contract 1.2.0, ADR-017): every frame must contain exactly one face, and every frame must resemble frame 0 (cosine ≥ 0.4, uncalibrated), otherwise the search fails with `INVALID_SELFIE` or `INCONSISTENT_SCAN`. This stops one session from searching for several people. A photo matches when its best similarity to any frame reaches `FACE_MATCH_THRESHOLD`. All frames are deleted after processing, like the single selfie.

Face-search status includes `pendingPhotos`, the number of eligible approved photos awaiting indexing or in failure. Results remain a snapshot. Changing the face model schedules reindexing; new searches compare only the current provider/model. Physical cleanup survives account/session deletion through a private durable queue.

## Festival collection and discovery v1.2.0

Metadata v2.0.0 ignores GPS even in tagged originals. Gallery admission uses file, duplicate and safety checks. Optional capture time supports artist matching only. Organizer discovery PUT accepts allowDownload (default false). Results include canDownload. POST `/festivals/{festivalId}/face-searches/{searchId}/results/{photoId}/download` requires the active search owner, current audience and download grant. Returns photoId, url and expiresAt for DISPLAY only, or 404. Withdrawal blocks new links. Existing signed links expire at their original TTL.

## Device presence v1.1.0

Challenge creation requires location {latitude, longitude, accuracyMeters, observedAt (ISO UTC)}. Accept readings within 60 seconds, at most 10 seconds ahead and accuracy above zero up to 50 metres. The event boundary includes its edge. Required challenge subzones further restrict entry. Reject before reserving an attempt. Never persist raw readings. A successful reading indicates device presence at submission only.

## Public guest matching v1.3.0

Selfie upload, matching and authorized result downloads accept festival guest sessions without account login. Organizer discovery PUT accepts publicMatching (default false). When enabled, matching participants in this festival can view the photo without individual audience grants. Internally the audience contains the reserved festival marker. A photo must still be approved, eligible and matched. Downloads still require allowDownload. Challenges and rewards require an account. Existing private grants are preserved.

On older schemas without face_search_download, search previews remain available. canDownload is false and result download is denied until the access migration is applied. Missing permission evidence never grants access.

Camera UI update (ADR-020, 2026-12-12): the public browser captures one JPEG on explicit confirmation and submits `frames: 1` through the same flow as file upload. No browser face model, head-turn sequence or additional endpoint is required. Existing 1–5-frame clients remain supported by contract v1.3.0; server face-count checks, ownership, consent, expiry and deletion remain in force.
