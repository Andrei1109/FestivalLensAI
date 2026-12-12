# Challenge Engine (Developer 2)

Code: `src/modules/challenges/` (`domain/rules.ts`, `domain/evaluate.ts`, `processing.service.ts`).

## Rule schema v1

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
| `festival_context`    | —                                                                                 | VISUAL       |

Templates (`challenge_templates`, reference data) restrict the allowed types and require some of them. Each template is configuration, not code.

## Versions

- A draft challenge edits version 1 in place.
- Publishing (SCHEDULED or ACTIVE) **locks** the current version. A trigger then refuses any change, even from the service role.
- Changing rules after publication creates version N+1, already locked. Existing submissions keep the version they were created with (`challenge_version_id`).

## Evaluation pipeline (job `challenge.process_submission`)

1. **File:** real format (magic bytes), size and pixel limits.
2. **Duplicate:** identical bytes already submitted to the challenge give `DUPLICATE_SUBMISSION` (rejected and risk-flagged).
3. **Metadata:** EXIF is read from the original. GPS and capture time are untrusted signals. A likely screenshot or messaging export is risk-flagged.
4. **Derivatives:** EXIF-free `preview` (AI and sponsor use) and `thumbnail`.
5. **Geo/time rules:**
   - Point-in-zone is checked with PostGIS.
   - A local EXIF time is resolved in the festival timezone. An ambiguous time (DST) is `UNCERTAIN`.
   - A time more than 10 minutes after submission is `FUTURE_TIMESTAMP`.
   - Missing GPS follows `gps_policy`:

     | `gps_policy`               | Result for missing GPS |
     | -------------------------- | ---------------------- |
     | `REQUIRED`                 | FAIL                   |
     | `MANUAL_REVIEW_IF_MISSING` | UNCERTAIN              |
     | `NOT_REQUIRED`             | SKIPPED                |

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
It also requires mandatory zone, capture-window and matching product rules, with at least one product reference.
These versions enforce GPS even when the challenge's general GPS policy is permissive.
Only passing deterministic checks reach paid vision. Uncertain evidence is rejected with `RETAKE_PHOTO`.
Provider failures retry and ultimately fail processing. Organizer review cannot override these versions.
An approved submission resumes pending reward allocation on job retry without another vision request.
