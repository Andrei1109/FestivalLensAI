# Integration Contracts (Developer 1 ↔ Developer 2)

All shared contracts live in `src/shared/contracts/` and are imported from `@/shared/contracts`.
Test doubles and the local mock AI provider live in `@/shared/contracts/testing`.

**Rules**

- No silent breaking changes. Bump the contract version constant and add a change-log entry below.
- Breaking changes need agreement from both developers before merge.
- Do not modify the other developer's modules. Do not create duplicate storage, geo or auth services.
- Shared enum or table changes (e.g. `festival_role`) are coordinated before the migration is written.

## Contract index

| Contract                                      | File                  | Version | Implementation owner | Status                                                      |
| --------------------------------------------- | --------------------- | ------- | -------------------- | ----------------------------------------------------------- |
| Identity / AuthorizationService / permissions | `identity.ts`         | 1.0.0   | Dev 1                | Interface defined. Implementation in AUTH-02                |
| StorageService                                | `storage.ts`          | 2.1.0   | Dev 1                | Implemented: `SupabaseStorageService` (CORE-05)             |
| MetadataService                               | `metadata.ts`         | 2.0.0   | Dev 1                | Interface. Implementation in PHOTO-03/04                    |
| GeoValidationService                          | `geo.ts`              | 1.1.0   | Dev 1                | Interface + stub. Implementation in FEST-04                 |
| ImageValidationService                        | `image-validation.ts` | 2.1.0   | **Dev 2**            | Interface + deterministic mock (Dev 1, local/test only)     |
| JobService                                    | `jobs.ts`             | 1.0.0   | Dev 1                | Implemented: `InngestJobService` + `/api/inngest` (CORE-06) |
| Errors (AppError, RFC 9457)                   | `src/shared/errors`   | 1.0.0   | Dev 1                | Implemented                                                 |

## Identity

- `Principal = user | guest | anonymous`. Guests are festival-scoped anonymous sessions, not a role.
- Festival roles: `ORGANIZER | ARTIST | BRAND | FAN` (DB enum `public.festival_role`).
- `PERMISSIONS` maps permission → roles. Dev 2 uses `brand.access` for festival-level brand access. Fine-grained brand permissions stay inside Dev 2's module.
- Guards report inaccessible festival resources as `NOT_FOUND`, never as `FORBIDDEN`.
- Brand accounts are invited through the generic invitation flow (AUTH-05) with `role = BRAND`. Brand entity creation belongs to Dev 2, which links its brand entity to the membership.

## Storage

- Areas: `festival-photos-original`, `festival-photos-derived`, `selfies-temp`, `artist-assets`, `challenge-submissions` (reserved for Dev 2).
- Object keys are always generated server-side: `festivals/{festivalId}/...`. They are never returned to clients.
- Uploads go directly to storage through signed upload URLs. The API verifies existence before accepting completion.
- Signed URLs are never logged.

## Metadata

- `validateImageFile` checks magic bytes, size and pixel limits. It does not trust extensions or MIME types.
- `extractMetadata` runs on original bytes. `CaptureTime` distinguishes `exact` (has offset), `local` (wall-clock time, interpreted in festival timezone), `missing` and `invalid`.
- Device serial numbers and identifiers are never extracted.

## Geo

- GeoJSON `[longitude, latitude]`, WGS84 (SRID 4326), Polygon/MultiPolygon.
- `GeoValidationResult.status`: `inside | outside | unknown`. Missing coordinates → `unknown`, never `inside`.
- Dev 2 brand zones use `checkPointInZone` with zones of `kind = 'external'` (FEST-04).

## Image validation (Dev 2 implements)

```ts
interface ImageValidationService {
  validateImage(input: ImageValidationInput): Promise<ImageValidationResult>;
}
```

- `purpose: "festival_photo" | "brand_challenge"`.
- Failures throw `ImageValidationProviderError { category, retryable }`. The photo pipeline retries retryable errors and **never auto-approves on failure**.
- Provider selection: `IMAGE_VALIDATION_PROVIDER=mock|developer2`. `mock` is refused in production by env validation.
- **Open item for Dev 2:** how the provider receives image bytes (direct `StorageService.readObject` vs short-lived URL). The proposal is `imageAssetId` + `StorageService.readObject`, so no URL leaves the trusted path.

## Jobs

- Job types are namespaced: Dev 1 uses `photo.*`, `face_search.*`, `artist.*`, `assets.*`. Dev 2 uses `challenge.*` and `brand.*`.
- Payloads contain ids and small scalars only (no images, embeddings, URLs or tokens).
- `idempotencyKey` deduplicates by `type + key`.
- Errors: throw `RetryableJobError` or `NonRetryableJobError`.

## Analytics extension point (STAT-03)

Dev 2 will expose a `ChallengeStatsProvider` (to be defined jointly in Milestone 6) that returns aggregate counts per festival. Dev 1 does not read Dev 2 tables directly.

## Change log

| Date       | Contract         | Version | Change                                                                                                                                                                                                                                                                                                                                                                                                |
| ---------- | ---------------- | ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 2026-12-10 | all              | 1.0.0   | Initial contracts (Milestone 0)                                                                                                                                                                                                                                                                                                                                                                       |
| 2026-12-10 | storage          | 2.0.0   | **Breaking:** `StorageObjectRef.festivalId` is optional (brand-scoped objects under `brands/{brandId}/`). New areas `brand-assets` and `exports`. The implementation re-validates keys (no traversal, festival prefix).                                                                                                                                                                               |
| 2026-12-10 | image-validation | 2.0.0   | **Breaking:** `imageAssetId` and `rules` were replaced by `imageRef: StorageObjectRef`, which points to a derivative with EXIF stripped and edge ≤ `AI_MAX_IMAGE_EDGE_PX`. New optional inputs: `visualRules[]`, `referenceImages[]`, `challengeId`. The result adds `moderation`, `ruleResults[]` and `usage`. New error category `budget_exceeded`. The mock accepts an injected decision function. |
| 2026-12-10 | storage          | 2.1.0   | Additive: `createTemporaryAccessUrls(objects, ttl)` batch signing for galleries.                                                                                                                                                                                                                                                                                                                      |
| 2026-12-10 | image-validation | 2.1.0   | Additive: optional `subject {photoId, submissionId, brandId}` for usage attribution (never sent to the provider).                                                                                                                                                                                                                                                                                     |

## 2026-12-11 — Pilot photo discovery HTTP contract v1.1

Organizer PUT discovery sets eligibility and an explicit preview audience after confirmation of collection rights. Face-search results now require an audience grant in addition to similarity, approval and festival scope. Face-search status includes `pendingPhotos` to expose unfinished indexing. See API_CONTRACTS and OpenAPI. Existing general galleries retain their role checks.

## Festival collection and discovery v1.2.0

Metadata v2.0.0 ignores GPS even in tagged originals. Gallery admission uses file, duplicate and safety checks. Optional capture time supports artist matching only. Organizer discovery PUT accepts allowDownload (default false). Results include canDownload. POST `/festivals/{festivalId}/face-searches/{searchId}/results/{photoId}/download` requires the active search owner, current audience and download grant. Returns photoId, url and expiresAt for DISPLAY only, or 404. Withdrawal blocks new links. Existing signed links expire at their original TTL.

## Device presence v1.1.0

Challenge creation requires location {latitude, longitude, accuracyMeters, observedAt (ISO UTC)}. Accept readings within 60 seconds, at most 10 seconds ahead and accuracy above zero up to 50 metres. The event boundary includes its edge. Required challenge subzones further restrict entry. Reject before reserving an attempt. Never persist raw readings. A successful reading indicates device presence at submission only.

Challenge rule schema v2 requires a visual objective. Stored v1 rules are read without festival_context. New held-product rules need a matching reference. Event time and perimeter are enforced independently.

## Public guest matching v1.3.0

Selfie upload, matching and authorized result downloads accept festival guest sessions without account login. Organizer discovery PUT accepts publicMatching (default false). When enabled, matching participants in this festival can view the photo without individual audience grants. Internally the audience contains the reserved festival marker. A photo must still be approved, eligible and matched. Downloads still require allowDownload. Challenges and rewards require an account. Existing private grants are preserved.

## Face discovery v2.0.0 · 2026-12-12

Breaking change. All visible approved matches are downloadable, including existing private matches. Legacy allowDownload and face_search_download no longer restrict access. Audience, ownership, approval and consent checks still apply. Direct downloads require approval even for organizers and uploaders.
