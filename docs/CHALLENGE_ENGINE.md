# Challenge Engine (Developer 2)

Code: `src/modules/challenges/` (`domain/rules.ts`, `domain/evaluate.ts`, `processing.service.ts`).

## Rule schema v2

Each rule has the shape `{ id: [a-z0-9_-]{1,40}, type, required (default true), ...params }`. A challenge has 1–10 rules, and rule ids must be unique.

| Type                  | Params                                                                            | Category     |
| --------------------- | --------------------------------------------------------------------------------- | ------------ |
| `required_zone`       | `zoneIds[1..10]` (zones of the festival)                                          | GEO_TEMPORAL |
| `capture_time_window` | `from?`, `to?` (ISO; default = challenge window), `toleranceMinutes` (default 15) | GEO_TEMPORAL |
| `required_product`    | `productName`, `description?`, `referenceAssetIds?[≤3]`                           | VISUAL       |
| `required_logo`       | `brandName`, `referenceAssetIds?[≤3]`                                             | VISUAL       |
| `brand_booth`         | `description`, `referenceAssetIds?[≤3]`                                           | VISUAL       |
| `minimum_people`      | `count 1..50` (counting only, never identification)                               | VISUAL       |
| `visual_context`      | `description`                                                                     | VISUAL       |

Templates (`challenge_templates`, reference data) restrict the allowed types and require some of them. Each template is configuration, not code.

## Versions

- A draft challenge edits version 1 in place.
- Publishing (SCHEDULED or ACTIVE) **locks** the current version. A trigger then refuses any change, even from the service role.
- Changing rules after publication creates version N+1, already locked. Existing submissions keep the version they were created with (`challenge_version_id`).

## Evaluation pipeline (job `challenge.process_submission`)

1. **File:** real format (magic bytes), size and pixel limits.
2. **Duplicate:** identical bytes already submitted to the challenge give `DUPLICATE_SUBMISSION` (rejected and risk-flagged).
3. **Metadata** is unnecessary for participation. The photo worker ignores EXIF location and time.
4. **Derivatives** include a stripped preview for AI and sponsor use and a thumbnail.
5. **Presence** is verified in the creation transaction before any upload authorization. PostGIS checks the device against the event perimeter and any required subzones. Only the server timestamp, boundary ID and revision, and matching zone IDs are retained. The worker uses these values to apply the versioned rules. Existing `capture_time_window` limits apply to the server admission time. Missing presence blocks validation and allocation.

6. **AI:** skipped when a required geo/time rule or a pre-check already fails.
   - Visual rules are turned into server-written requirement texts; brand text is embedded only as data.
   - Reference assets that are READY are sent as reference images.
   - Moderation always runs.
7. **Decision:**

   | Condition                                                     | Result          |
   | ------------------------------------------------------------- | --------------- |
   | Any pre-check failure, any required `FAIL`, or unsafe content | `REJECTED`      |
   | Any required `UNCERTAIN`, missing moderation, or a risk flag  | `MANUAL_REVIEW` |
   | Otherwise                                                     | `APPROVED`      |

   An AI outage after the last retry becomes `UNCERTAIN`; it never approves.

8. **Reward:** an approval allocates the reward through `allocate_reward` (`docs/REWARD_ENGINE.md`).

## Manual review

Organizers use `/organizer/festivals/{id}/submissions` (ADR-012). Every decision is recorded in `challenge_submission_review_events`, which is append-only, and in the audit log. Approving a submission allocates its reward, and allocation is idempotent.

## Limits and abuse controls

- Attempts per user, rewards per user and maximum winners are enforced in `create_challenge_submission` / `allocate_reward`, under a per-(challenge, user) advisory lock.
- Submission creation is rate-limited, and an `Idempotency-Key` is required.
- AI budgets per festival and per challenge apply over 24 h (`AI_MAX_REQUESTS_PER_*`).

## Automatic product holding

A custom challenge can include the required `product_held` rule with `productName`.
It requires a matching product rule with at least one product reference. The event perimeter and active windows apply even without additional zone or time rules.
Only passing deterministic checks reach paid vision. Uncertain evidence is rejected with `RETAKE_PHOTO`.
Provider failures retry and ultimately fail processing. Organizer review cannot override these versions.
An approved submission resumes pending reward allocation on job retry without another vision request.
