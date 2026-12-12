# Architecture Decision Records

Status values: Proposed · Accepted · Superseded. Newest last.

---

## ADR-001 — Background jobs run on Inngest

- **Status:** Accepted (owner decision, 2026-12-10)
- **Context:** The HTTP API is deployed on Vercel, so long-running image processing cannot run inside requests. We need durable jobs with retries, backoff, idempotency, timeouts and concurrency limits that survive restarts.
- **Decision:** Use Inngest (managed) for durable execution. Locally we use the Inngest Dev Server (`pnpm jobs:dev`), which needs no credentials. Application code depends only on the `JobService` contract (`src/shared/contracts/jobs.ts`). Inngest functions are served from `/api/inngest`.
- **Consequences:**
  - No in-memory production queue. Retries, backoff, dedup (`idempotency`), concurrency and throttling are configured per function.
  - Domain state such as `photos.processing_status` stays in Postgres, so status queries never depend on the vendor.
  - Staging/production need Inngest environments and keys: **BLOCKED** until an account is configured.
  - Function step limits and timeouts must be checked against Inngest's plan limits before production.
  - Vendor lock-in is limited by the `JobService` interface.
- **Alternatives considered:** Postgres queue + separate worker (more infrastructure to run), Trigger.dev.

## ADR-002 — Festival creation is a trusted operation; platform admin flag is DB-only

- **Status:** Accepted (owner decision, 2026-12-10)
- **Context:** The owner requires that festivals are created only from the database, or by a super admin account, together with their organizer. The brief asks for an ADR before introducing any platform-level role.
- **Decision:**
  - `profiles.is_platform_admin` is a boolean that can be set **only** from the database (service role / SQL). There is no column grant for `authenticated`, and no API endpoint changes it.
  - `public.admin_create_festival(...)` (SECURITY DEFINER) creates the festival and its first `ORGANIZER` membership atomically, and writes an audit event. It runs only for operators (no JWT, e.g. SQL console/service role) or platform admins.
  - Every other permission remains festival-scoped (`festival_memberships`).
- **Consequences:** No self-service festival creation. The platform admin flag grants festival creation plus read visibility. It does not bypass the biometric feature flag or legal restrictions.

## ADR-003 — TypeScript 6.0.x instead of 7.x

- **Status:** Accepted
- **Context:** TypeScript 7.0.2 (native port) is the latest version, but `typescript-eslint@8.75.0` and `eslint-config-next@16.5.1` declare peer `typescript >=4.8.4 <6.1.0`.
- **Decision:** Pin TypeScript 6.0.3. Path aliases without `baseUrl` (deprecated in TS 6).
- **Consequences:** Revisit when typescript-eslint supports TS 7.

## ADR-004 — Single repository, modular monolith shared with Developer 2

- **Status:** Accepted (owner decision, 2026-12-10)
- **Decision:** One Next.js project. Feature modules live in `src/modules/<domain>`. Developer 2 owns `src/modules/{brands,challenges,rewards,brand-analytics,ai-vision}`. Shared contracts live in `src/shared/contracts`. Migrations use timestamped filenames in one `supabase/migrations` folder.
- **Consequences:** Contract changes are versioned in `docs/INTEGRATION_CONTRACTS.md`. Shared enum/table changes require coordination.

## ADR-005 — Errors use RFC 9457 Problem Details

- **Status:** Accepted
- **Decision:** All error responses are `application/problem+json` with `type`, `title`, `status`, `detail`, plus extensions `code` (stable machine-readable), `requestId` and optional `errors[]` (field issues). Unknown errors become `INTERNAL_ERROR` without internal details.

## ADR-006 — No ORM; SQL migrations + supabase-js + SQL functions

- **Status:** Accepted
- **Decision:** SQL migrations are the source of truth. Types are generated with `supabase gen types`. Data access uses `@supabase/supabase-js` with the caller's JWT, so RLS applies. Multi-step state transitions use SQL functions (transactional). The service-role client is used only on narrowly defined trusted paths (workers, admin workflows).
- **Consequences:** No second schema definition to keep in sync. Complex transactions live in Postgres functions, which are tested with pgTAP.

## ADR-007 — Consolidated photo data model (proposal)

- **Status:** Proposed (applied when PHOTO-01 is implemented)
- **Decision:** Several proposed entities from the brief are merged:
  - `photo_metadata` is merged into `photos`. It is 1:1 and always read together; the metadata columns are typed.
  - `processing_jobs` is not created. Inngest is the queue. Domain progress lives in `photos.processing_status` / `processing_stage` and `photo_validation_results`.
  - `photo_access_grants` is not created. Access is derived from moderation status, the festival gallery visibility setting, publications, artist associations and search results. Share links get their own table, `photo_share_links`.
  - Stage geometry lives in `festival_zones` (`kind = 'stage'`), referenced from `stages.zone_id`, so there is one geometry service.
- **Consequences:** Fewer tables and joins. Each consolidation is documented in `docs/DATABASE.md`.

## ADR-008 — Rate limiting in Postgres

- **Status:** Accepted
- **Decision:** Fixed-window counters live in `private.rate_limit_counters` and are read through `rate_limit_hit` (service role). This works across serverless instances without Redis. The limiter fails open if Postgres is unavailable, and the outage is logged.

## ADR-009 — Gallery visibility

- **Status:** Accepted (owner decision, 2026-12-10)
- **Decision:** The festival gallery is visible to organizers and to artists (for photos matched to their performances). It is not public.

## ADR-010 — Reward inventory on the reward row

- **Status:** Accepted
- **Decision:** `rewards.allocated_count` and `redeemed_count` change only inside `allocate_reward`, `redeem_reward` and `expire_reward_allocations`.
  - These functions run under row locks with a conditional increment (`allocated_count < total_quantity`).
  - A check constraint makes over-allocation impossible even if application code is wrong.
  - Allocation is idempotent per submission.

## ADR-011 — Reward codes are derived, never stored

- **Status:** Accepted
- **Decision:** The code is computed as `base32(HMAC(REWARD_CODE_SECRET, "code:" + allocationId))`: 16 chars, 80 bits.
  - The database stores only `HMAC(secret, "hash:" + code)`, which is unique.
  - The fan's wallet recomputes the code on demand.
- **Consequences:**
  - A database leak reveals no usable codes.
  - Rotating the secret invalidates unredeemed codes.
  - Codes of other brands look exactly like unknown codes to staff.

## ADR-012 — Who reviews challenge submissions

- **Status:** Accepted (assumption, can be changed by the owner)
- **Decision:** Uncertain submissions are reviewed by **festival organizers**, at `/organizer/festivals/{id}/submissions`.
  - Brands see only approved photos whose authors consented to sponsor access, and only aggregates otherwise.
  - The reason: brands are a party with an interest in the outcome, and RLS already hides non-approved submissions from them.

## ADR-013 — AI vision provider: OpenAI, deterministic final decision

- **Status:** Accepted (owner decision: OpenAI)
- **Decision:**
  - The model returns per-rule outcomes with confidences. The final decision is recomputed in code from those outcomes and thresholds; the model's own verdict is ignored.
  - Moderation runs first.
  - Images sent to the provider are EXIF-free derivatives.
  - Calls are budgeted and logged in `ai_usage_logs`.
  - Details are in `docs/AI_VISION_ENGINE.md`.

## ADR-014 — Pilot automatic challenges and discovery audience

- **Status:** Implemented for the owner-requested backend pilot, 2026-12-11.
- **Decision:** Challenges containing `product_held` require the configured product reference, zone and capture interval, and use automatic decisions. Uncertain evidence requests a retake. Provider failures remain technical failures. The submitting account receives the reward when someone in frame visibly holds the product. EXIF coordinates are evidence supplied by the uploaded file.
- **Decision:** For the private pilot, organizers explicitly confirm collection rights and grant photo preview access to account or festival guest identifiers. A similarity match requires that explicit audience grant. This bounded pilot policy uses at most 100 viewers per photo. The audience can be replaced to revoke future signed URLs, while previously issued URLs expire at their original TTL.
- **Limitations:** Real biometric evaluation requires authorized data. OpenCV model calibration and real OpenAI item validation remain launch gates. This policy does not verify that a selfie belongs to the account holder. Explicit preview grants bound the accessible collection.

## ADR-015 — Proposed UI v1 in the existing Next.js app

- **Status** · Owner authorized frontend implementation on 2026-12-11. Frontend implementation and acceptance are tracked in UI v1. Backend QA-09 is tracked separately.
- **Decision** · Implement the web application in the existing Next.js App Router project, with UI route groups and same-origin versioned REST calls. Use a browser-tab session with a single-flight refresh through the existing `/auth/refresh` API. Preserve the bearer and guest API contracts, and keep file transfers direct to private storage via signed URLs. Use Playwright with local Supabase and Inngest workers for browser acceptance.
- **Consequences** · The backend owns authorization and resource visibility. The same checkout can reproduce the API and web demo on both computers. Browser session persistence is per tab for the local UI. Review session and deployment architecture before an external pilot. See the [implementation plan](ui-v1/README.md).

## ADR-018 — Separate discovery uploads from challenge location checks

- **Status** · Implemented locally on 2026-12-12. See [handoff](PHOTO_FLOWS_HANDOFF.md).
- Ordinary photos require no location extraction or festival-scene classification. Participants search with a selfie and download authorized matches. Challenge entries use current device location against the organizer's event perimeter before item identification. Location indicates submission presence only.
- Supersedes ADR-014 for new challenge entry and download grants. Presence uses server admission time, a device reading at most 60 seconds old or 10 seconds ahead, accuracy within 50 metres and the organizer boundary including its edge. No automatic buffer is added. Device readings can be spoofed. Gallery previews retain the festival audience restriction. Downloads require an additional explicit grant and expire within 60 seconds.
- Roll out the migrations with the API, frontend and workers together. Pause entries and drain outstanding submissions first. No new reward can be allocated without a recorded gate. Already allocated rewards remain valid. Review legacy challenges lacking a visual objective or an active boundary before reopening. Older clients must update before submitting.
- Users and organizers contribute to one moderated private collection per event. Contributing is independent of searching or entering challenges. Only authorized, eligible photos feed discovery.

## ADR-016 — Face embeddings as a Vercel Python function (staging)

- **Status** · Implemented 2026-12-12 at the owner's request, so face search can be tested on the Vercel deployment.
- **Context** · `FACE_PROVIDER=opencv` starts a local Python process (`execFile`). Vercel Node functions have no Python, so the provider cannot run there.
- **Decision** · Add `FACE_PROVIDER=remote`. The backend sends the normalized JPEG to the Vercel Python function `api/face.py`, which runs the same YuNet/SFace code (`api/_face_core.py`, also used by `scripts/face-embeddings.py`). A shared secret (`FACE_SERVICE_SECRET`, ≥ 32 characters, header `x-face-secret`) protects the function. Without it the function answers 404. The function neither stores nor logs images or embeddings. The two public OpenCV Zoo models (YuNet MIT, SFace Apache-2.0, about 39 MB) are committed in `api/_models/`, because Git-triggered deploys cannot read the ignored `models/` folder and runtime download from GitHub returned empty files.
- **Consequences** · Embeddings computed in the cloud match the local ones on the synthetic set: selfie A vs. photo A has cosine 0.829, vs. photo B 0.174, the same as locally. A request takes about 4–7 s including cold start. The selfie travels over HTTPS between two functions of the same deployment. `FACE_MATCH_THRESHOLD=0.5` remains an uncalibrated test value. Production biometrics remain blocked by legal approval and authorized-data calibration, as stated in ADR-014.

## ADR-017 — Guided live face scan

- **Status** · Implemented 2026-12-12 at the owner's request. Validated on synthetic data only.
- **Context** · A single frontal selfie barely matches photos taken from the side. On synthetic images, the frontal selfie scored 0.521 against a near-profile festival photo, just above the 0.5 threshold. The best frame of a multi-angle scan scored 0.620. Other people stayed at or below 0.309. The owner wants the site to guide the head movement live, not ask for several photos.
- **Decision**
  - **Browser.** MediaPipe Face Landmarker (`@mediapipe/tasks-vision` 1.4.0, Apache-2.0) tracks the head in the browser. WASM comes from jsDelivr and the model from Google Storage, both version-pinned. When the head holds each requested pose (frontal, then both sides, then further to both sides), one frame is captured automatically. Video never leaves the device. Only the 5 frames are uploaded. The first side is chosen at random. The second side is "the other one" relative to the capture, so the sign of the head-turn measure is not assumed.
  - **API.** `POST face-searches` accepts `frames` (1–5, default 1) and returns one signed upload per frame (contract 1.2.0, backward compatible). The request that creates the session fixes the frame count. An idempotent replay with a different count gets 409.
  - **Server.** Each frame must contain exactly one face (`INVALID_SELFIE`). Each frame must resemble frame 0 with cosine ≥ 0.4 (`INCONSISTENT_SCAN`), so one session cannot search for several people. The check is skipped only for the synthetic mock provider. `complete_face_search_scan` matches each photo by its best similarity to any frame. All 5 possible frame objects are deleted after processing, on withdrawal and in the cleanup queue.
  - **Fallback.** Uploading a single photo remains available when the camera cannot be used.
- **Consequences** · Recall on side views is better on the synthetic set. More probes slightly raise impostor scores, so the threshold must be calibrated on multi-frame scans. The guided movement is a weak liveness signal: a video of another person can still pass it. The pose thresholds (0.05 / 0.12 / 0.24 on the nose-to-face-edge ratio) and the 0.4 consistency floor are uncalibrated. Loading MediaPipe from public CDNs exposes the visitor's IP address to those CDNs. Self-hosting the WASM and model is a later option. Biometric data is collected from several angles, so the consent text and DPIA must cover it. Production remains blocked (ADR-014).

## ADR-019 — Public guest selfie matching

- **Status** · Implemented locally on 2026-12-12 at the owner's request.
- Visitors can upload a single selfie immediately, with explicit consent and an automatically issued festival guest session. Guided scanning remains optional. Search ownership, expiry, withdrawal and rate limits apply to guests. Reward participation requires an account.
- Organizers can enable publicMatching per eligible approved photo. The reserved festival audience marker authorizes matching visitors within that event without individual grants. Preview access requires an actual match. Download access additionally requires allowDownload. Private grants stay private until explicitly updated. This extends ADR-014 and ADR-018.

ADR-017 update, 2026-12-12. MediaPipe runtime and the pinned model are served from public/face-scan on the same origin. Startup fails visibly after 90 seconds with camera cleanup and a file-upload fallback. This replaces the original CDN loading decision.

## ADR-020 — Native camera capture for public selfie search

- **Status** · Implemented 2026-12-12 at the owner's request for fast, reliable camera search. Supersedes the browser workflow in ADR-017.
- **Decision** · Open the native camera without downloading a face model or WASM. After permission, enable capture only when a real video frame is available. The visitor presses Fotografiază și caută to capture and submit one JPEG through the existing single-selfie API. Face count and matching remain server responsibilities. No head-turn or client face-size gate. Multi-frame API compatibility remains for existing clients/sessions; this change adds no endpoint or migration.
- **Reliability** · Stop the camera on capture, cancellation, navigation, disconnect and failure. Stop late permission results after unmount. Detect a camera that produces no frames within five seconds after permission; offer retry and file upload. Show upload and processing feedback, readable failure messages and a retry path. Camera startup target is under five seconds after permission in browser tests; network page loading and the user's permission decision are measured separately. No liveness guarantee is made.
- **Reason** · Live checks of the guided workflow took 61–90 seconds, and valid faces could remain below its size/pose gates. The owner confirmed successful matching through single-photo upload. Removing the browser model avoids its download/initialization entirely. Accuracy calibration remains separate from camera usability.

## ADR-021 · Descărcare la aprobare

2026-12-12 · Proprietarul a confirmat descărcarea pentru toate potrivirile autorizate, inclusiv private și existente. Aprobarea nu schimbă audiența sau eligibilitatea. în admin doar PENDING_REVIEW cere intervenție. API-ul de ascundere rămâne disponibil.
