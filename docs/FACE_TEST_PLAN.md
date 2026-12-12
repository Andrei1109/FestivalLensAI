# Facial recognition test suite

Status: planned, not executed. Prepared 2026-12-12 from the current API and OpenCV implementation.

Use generated people for the initial dataset. Keep images in the Git-ignored
`postman/source/` directory. Processing real biometric data requires explicit owner
authorization. Run this suite on an isolated local/test environment; production
biometric use remains blocked by the documented approval requirement.

## Images to prepare

Use three distinct generated identities: A, B and C. Keep A's identity consistent
across separate images; changing a prompt's name does not guarantee identity consistency.
Begin with clear, well-lit faces at useful size, then add difficult variants.

| File in `postman/source/`    | Contents                                          | Purpose                                         |
| ---------------------------- | ------------------------------------------------- | ----------------------------------------------- |
| `face-selfie-a.png`          | A alone, frontal, unobstructed face               | Primary query                                   |
| `face-with-a.png`            | A at a festival, a separate image from the selfie | Positive match                                  |
| `face-without-b1.png`        | B at a festival, no A                             | Negative match                                  |
| `face-selfie-b.png`          | B alone, frontal                                  | Reverse identity check                          |
| `face-group-abc.png`         | A, B and C together, clearly visible              | Multiple faces in a gallery photo               |
| `face-selfie-c.png`          | C alone, frontal                                  | No-match query when only A/B photos are indexed |
| `face-no-person.png`         | Empty festival stage, no faces                    | No-face input                                   |
| `face-two-person-selfie.png` | A and B together, both clear and large            | Invalid multi-face selfie                       |
| `face-a-angle.png`           | A at a moderate angle, still recognizable         | Pose robustness                                 |
| `face-a-low-light.png`       | A in low light                                    | Lighting robustness                             |
| `face-a-small.png`           | A small in a crowd                                | Detection limits                                |
| `face-a-blurred.png`         | Blurred version of A                              | Quality limits                                  |

Also prepare a rotated JPEG with an EXIF orientation tag, a corrupt JPEG, and
an image exceeding the 10 MiB selfie limit. Do not copy the same image for the
main positive pair: that only checks an easy near-duplicate case.

Minimum first pass: the first three files. The other images extend coverage.
Do not upload selfie-only fixtures into the festival gallery.

## Prerequisites

1. API, Supabase Auth/DB/Storage and Inngest are available in the test environment.
2. `FEATURE_FACE_SEARCH_ENABLED=true`, `FACE_PROVIDER=opencv`, and the configured
   Python interpreter can import OpenCV and NumPy. Both ONNX paths must exist on
   the worker. Use the same `FACE_MODEL_VERSION` for indexing and searching.
3. Use a test festival F1, a second festival F2, its organizer, users U1/U2,
   and separate guest sessions G1/G2. U1 is the initial search owner.
4. Festival source photos must be `processing_status=COMPLETED`,
   `moderation_status=APPROVED`, discovery-eligible, and authorized for U1.
   Upload alone does not make a photo searchable.
5. Before each recognition query, wait for `pendingPhotos=0`. Record the threshold
   and model version. The supplied threshold of 0.5 is a test setting, not a
   measured accuracy guarantee.

Current setup blockers recorded in WORKLOG still apply: dependency installation
did not complete, OpenCV/Python/models were missing, public-key REST access was
not confirmed, and Inngest was not started. Do not treat this plan as a passing run.

The API limits creation attempts to 10 per principal per one-hour fixed window.
Use separate test principals or wait for the next window; do not mistake 429 for
a recognition failure. Validation errors and replays also reach this limiter.

## Common procedure

Photo policy endpoint:

`PUT /api/v1/organizer/festivals/{festivalId}/photos/{photoId}/discovery`

```json
{
  "eligible": true,
  "rightsConfirmed": true,
  "audience": ["user:<U1 UUID>"]
}
```

Use `guest:<guest-session UUID>` when testing a guest audience.

For each query, unless a case changes a step:

1. As the owner, POST `/api/v1/festivals/{festivalId}/face-searches` with a fresh
   `Idempotency-Key` and the current consent version:
   `{"consentAccepted":true,"consentVersion":"2026-12"}` for the supplied config.
   Expect 201 and `AWAITING_SELFIE`.
2. GET `/{searchId}` until `pendingPhotos=0`, before completing the selfie upload.
3. PUT the selfie to the returned signed URL with its actual supported content type.
4. POST `/{searchId}/complete`; expect 202 and `PROCESSING` for a fresh valid upload.
5. Poll GET `/{searchId}` until `COMPLETED` or `FAILED`.
6. GET `/{searchId}/results`; compare photo IDs against the fixture manifest.
7. DELETE `/{searchId}` when finished; expect 204. Do not save signed URLs or tokens
   in the test report.

All suffixes above use the face-search collection URL from step 1.

## First acceptance pass

Run FR-01 through FR-08 first. These cases are the minimum useful gate.

| ID    | Setup and action                                                                               | Expected result                                                                                                                                 |
| ----- | ---------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| FR-01 | Index `face-with-a` and `face-without-b1`, both visible to U1; query with A's selfie           | `COMPLETED`; results include A's photo and exclude B's photo. Failure to detect/index A blocks the case rather than proving a negative match.   |
| FR-02 | Same indexed set; query with B's selfie                                                        | B's photo included; A's photo excluded.                                                                                                         |
| FR-03 | Index only the A/B individual photos; query with C's selfie                                    | `COMPLETED`, empty result list. Do this before adding the group photo containing C.                                                             |
| FR-04 | Add the group photo with A/B/C, authorize it, wait for indexing, and create fresh A/B searches | Each search returns the group photo once, plus its own matching individual photo; no unrelated individual photo.                                |
| FR-05 | Submit `face-no-person` as the selfie                                                          | `FAILED` with `INVALID_SELFIE`, no results; uploaded selfie removed after processing.                                                           |
| FR-06 | Submit the clear two-person selfie                                                             | `FAILED` with `INVALID_SELFIE` if both faces are detected. If only one is detected, record a detection limitation; do not mark the case passed. |
| FR-07 | U2 requests U1's status, results, completion or deletion using the same search ID              | 404 for each; no private data or usable preview URLs.                                                                                           |
| FR-08 | U1 deletes its completed search, then requests status/results                                  | DELETE 204; subsequent status/results 404; consent withdrawn, persisted matches removed and selfie deletion recorded.                           |

## Access and lifecycle regression cases

| ID    | Setup and action                                                                                | Expected result                                                                                                                                                                                                                          |
| ----- | ----------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| FR-09 | Put a matching A photo only in F2; search F1                                                    | F2 photo never returned. Replacing F1 with F2 in U1's existing search path returns 404.                                                                                                                                                  |
| FR-10 | Matching photo is approved/eligible but U1 is absent from its audience                          | No result or preview URL for that photo.                                                                                                                                                                                                 |
| FR-11 | Return a matching photo, then remove U1 from its audience                                       | Next results read excludes it. Previously issued signed URLs can remain valid until their original TTL.                                                                                                                                  |
| FR-12 | Remove eligibility or hide/delete a matching photo after results exist                          | Subsequent results exclude it. Check index/result cleanup through the trusted test operator path.                                                                                                                                        |
| FR-13 | Try to enable discovery on an unapproved or unfinished photo as organizer                       | 409; no searchable index should be created.                                                                                                                                                                                              |
| FR-14 | Run a successful search as G1, then access it as G2                                             | G1 sees only its authorized matches; G2 receives 404. Search expiry never exceeds G1's guest-session expiry.                                                                                                                             |
| FR-15 | Omit consent / send `false`; separately send an outdated version                                | Missing/false consent: 422. Outdated version with otherwise valid input: 409. No successful search created.                                                                                                                              |
| FR-16 | Repeat create with the same owner/festival/idempotency key and valid consent; repeat completion | Same search ID; no duplicate result rows. Replays can count toward the rate limit.                                                                                                                                                       |
| FR-17 | Create search without uploading a selfie, then complete                                         | 409. A present but empty, unsupported-type or oversized object is also rejected during completion if it reaches that step; Storage may reject the PUT first.                                                                             |
| FR-18 | Complete before selfie deadline; separately allow upload or search deadlines to expire          | Expired session access returns 404. Maintenance clears expired matches/selfies; an uncompleted selfie upload can become `FAILED/SELFIE_EXPIRED` before the whole session expires. Verify eventual cleanup, not immediate cron execution. |
| FR-19 | Complete search, then index a new matching photo                                                | Existing search stays a snapshot. A fresh search after indexing can include the new photo.                                                                                                                                               |
| FR-20 | Use `limit=1` and follow each returned cursor across several matching photos                    | Each authorized photo appears once; no gaps/duplicates for a stable dataset. Ordering is by creation timestamp/photo ID, not promised similarity ranking.                                                                                |
| FR-21 | Disable face-search flag in an isolated test instance                                           | Create/status/results/complete are unavailable with 404. Owner deletion still works for cleanup.                                                                                                                                         |
| FR-22 | Exceed the creation limit for a dedicated principal with healthy rate-limit storage             | 429 with retry guidance; other principals are not charged to the same principal bucket.                                                                                                                                                  |

## Image robustness and operational cases

| ID    | Setup and action                                                                         | Expected result or measurement                                                                                                                                                                                                                                                                      |
| ----- | ---------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| FR-23 | Query clear, rotated, angled, low-light, small-face and blurred variants of A separately | Record detected-face count, returned IDs, false matches/misses and duration for each. Clear positive baseline must pass. Difficult variants measure capability; the code has no dedicated blur-quality verdict. Small faces may be excluded by the current 40 px minimum detected-face-size filter. |
| FR-24 | Submit corrupt bytes declared as a supported selfie type                                 | Safe failure, no results; if file validation returns invalid, expect `INVALID_SELFIE`. Capture other safe error paths as observed rather than claiming all corrupt files share one response.                                                                                                        |
| FR-25 | Temporarily make Python/model path invalid in an isolated worker, then restore           | Worker retries; exhausted searches become `FAILED/FACE_SEARCH_UNAVAILABLE`. Failed indexing is observable and eligible for maintenance retry. No successful result is fabricated. Check selfie cleanup eventually, including expiry maintenance.                                                    |
| FR-26 | Change model version on the isolated stack and reindex                                   | Indexing uses the new version; fresh searches never compare incompatible provider/model embeddings. Record temporary misses while reindexing is pending.                                                                                                                                            |
| FR-27 | Repeat A's query over the same stable index and threshold                                | Stable set of photo IDs; no duplicate rows. Use a separate calibration dataset before changing the threshold; report false positives and false negatives, not a guessed accuracy percentage.                                                                                                        |

The provider has no liveness or presentation-attack detection. A photo of a screen
or printed portrait may match. Do not use this feature as proof of identity or
expect spoof rejection from this suite.

## Prepare the existing Postman fixtures

This command prepares files only; it does not call the API:

```bash
pnpm postman:images \
  --face-with postman/source/face-with-a.png \
  --face-without postman/source/face-without-b1.png \
  --selfie postman/source/face-selfie-a.png
```

It generates `postman/images/face-with-photo.jpg`, `face-without-photo.jpg`, and
`selfie.jpg`, plus the ordinary fixtures. The two festival photos receive synthetic
GPS/capture time; prepare them shortly before a run. Re-encoding can affect
recognition, so the generated files are the actual test inputs.

The existing collection's `08 Face search (optional)` covers the baseline positive/
negative query, another user's status denial, and consent withdrawal. It does not
automate the whole matrix above. It depends on accounts/festival variables from
earlier folders. `pnpm postman:run --env local --skip-images --face` runs the full
collection, writes test data to whichever Supabase is configured in `.env.local`,
and can invoke paid vision providers. It is not a face-only or read-only command.
No collection run is authorized or performed by preparing this plan.

## Record results

For each case record: ID, PASS/FAIL/BLOCKED, timestamp, fixture filenames or hashes,
provider/model/threshold, expected and returned photo IDs, terminal status/reason,
and elapsed time. Record cleanup evidence without copying embeddings, selfies,
credentials, access tokens or signed URLs into reports.

Acceptance for the first pass requires FR-01..08 to pass and no cross-owner or
cross-festival data exposure. The remaining cases extend confidence; this small
synthetic dataset cannot establish production accuracy or approve production use.
