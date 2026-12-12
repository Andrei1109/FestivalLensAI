# Two photo flows — implementation brief and code review

## Local execution record, 2026-12-12

The changes are implemented locally. The original review below describes the starting point. See ADR-018 for the adopted policy and WORKLOG for the test history. Three migrations, the worker, API and web client need a coordinated rollout. Staging data is unchanged.

| Area                                | Chromium verification                                                                                                                                                                                                |
| ----------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Public event, account and organizer | Mobile event entry, organizer login, reload, logout and admin festival creation passed.                                                                                                                              |
| Upload and artist                   | Guest batch with missing and conflicting GPS approved. Organizer upload shortcut, artist invitation, favorites and publication passed. A separate local integration test approved 49 organizer uploads without EXIF. |
| Discovery                           | Stale search recovery, synthetic match to a different contributor, attachment download and withdrawal passed.                                                                                                        |
| Challenges and rewards              | Brand setup, product rule, activation, imprecise and outside location retries, successful entry, allocation and redemption passed.                                                                                   |
| Remaining checks                    | WebKit installation failed during download. Recovery email, every invalid link, real device permissions and live provider accuracy remain unverified.                                                                |

## Original implementation brief

Start with AGENTS.md, BACKEND_TASKS, WORKLOG, ARCHITECTURE, ADR-013..015 and the installed Next.js guides. Work in coordinated changesets. Developer 1 owns photos, discovery, geography and shared contracts. Assign challenge, reward and AI internals to Developer 2 and pages to the frontend owner. A backend-only agent must hand off those changes. Preserve existing local edits.

## What users should experience

**Shared festival uploads.** Users and organizers can contribute batches to the selected event without sharing location or choosing a downstream action. Both use the same upload window, checks and moderation. A close-up without EXIF can pass. Show the event name before upload and distinguish transfer completion from moderation approval. Only approved images join the event collection. Access remains permission-based.

Both actions below are optional. Neither requires a previous gallery upload.

- **Find my photos.** A participant consents to a selfie search across eligible photos contributed by anyone at that event, sees authorized matches and can download each. The selfie is a search input only.
- **Enter a challenge.** A signed-in participant picks a photo and explicitly shares their current device location once for that entry. The server checks the event perimeter first. Only then can the photo proceed through safety and item checks. Challenge photos never enter discovery, and gallery uploads never earn rewards.

An in-zone reading supports presence at submission time. Someone can submit an older image or spoof a device reading. Avoid claims that this proves capture location or identity.

## Review findings, ordered by impact

| Priority | Evidence in this checkout                                                                                                                                                                                                                                                                                                         | Consequence                                                                                                                                        |
| -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| P0       | [Photo worker](../src/modules/photos/processing.service.ts#L155) and [decision](../src/modules/photos/decision.ts#L52) use GPS, capture time and a required scene rule. The 49-file incident had 34 scene failures and 15 reviews. All 49 lacked both metadata fields and passed safety.                                          | Disabling vision alone still leaves the entire batch in review.                                                                                    |
| P0       | [Search results](../src/modules/face-recognition/search.service.ts#L170) check ownership, consent, eligibility and audience. [Download](../src/modules/photos/gallery.service.ts#L293) recognizes owner, organizer or associated artist. [Discovery UI](../src/ui/discovery.tsx#L124) renders previews only.                      | A matched participant has no download path from the results. A generic photo-ID link would either fail or require unsafe broadening of access.     |
| P0       | [Entry](../src/ui/participation.tsx#L66) supplies no location. [Creation](../src/modules/challenges/submissions.service.ts#L90) enforces attempts. [Worker](../src/modules/challenges/processing.service.ts#L129) uses EXIF. [Rules](../src/modules/challenges/domain/rules.ts#L55) require a capture interval for held products. | Adding a browser prompt alone leaves the old rejection path and could consume attempts before eligibility is known.                                |
| P1       | [Discovery](../src/ui/discovery.tsx#L25) restores a stored job, hides the form while it exists and clears it on successful withdrawal. [Expired sessions](../src/modules/face-recognition/search.service.ts#L55) return 404 on status. The screen also ignores pendingPhotos.                                                     | An expired search can leave a stale screen. A zero-result snapshot can look final while indexing is pending. Reproduce in browser.                 |
| P1       | [Brand settings](../src/ui/brand.tsx#L42) allow optional GPS. [Rule editor](../src/ui/challenge-rules.tsx#L13) offers festival context, capture interval and manually entered zone IDs. [Organizer](../src/ui/organizer.tsx#L588) falls back to overview for unknown sections.                                                    | Forms permit contradictory policies. Invalid links may look successful. Trace navigation and API responses before attributing other page failures. |
| P1       | [Artist matching SQL](../supabase/migrations/20261210140636_artist_photo_matching.sql#L35) uses GPS to distinguish stages and permits unknown location.                                                                                                                                                                           | Removing GPS can broaden artist access when performances overlap. Test access to downloads as well as candidate lists.                             |

## Execution order and acceptance criteria

### 1. Freeze contracts and establish a baseline

Use isolated local Supabase, synthetic seed data, mock vision and face providers and local workers. Verify environment targets before starting workers. The checkout previously pointed at hosted staging. No shared resets, production deployment, paid calls or real biometrics. Install with `pnpm install --frozen-lockfile`. Record baseline browser failures before changing code.

Document new endpoints in openapi.yaml and API_CONTRACTS.md first. Version affected shared contracts and log changes in INTEGRATION_CONTRACTS.md. Add migrations for schema/RPC changes with minimum grants, RLS, pgTAP and regenerated types. Preserve immutable historical challenge versions. Agree on the following proposed defaults with the owner before expanding access.

- Keep searches within the selected festival. ADR-014 grants previews only. Extend organizer settings with explicit permission for matched downloads. Keep existing grants preview-only until upgraded. Decide separately whether uploaders can opt photos into discovery for all matching participants. Until then keep organizer rights confirmation and the explicit audience. Upload approval alone does not grant discovery. Never silently enable site-wide face search.
- Use the organizer's published festival boundary, including the edge, with no automatic buffer. Organizer draws the desired nearby area. Use a narrower authorized challenge zone only if explicitly configured, intersected with the event boundary. Require an active event and challenge window based on server time. Confirm any exceptions for external venues.

### 2. Make ordinary uploads independent of location and visual context

Reuse POST `/api/v1/festivals/{festivalId}/photos/uploads` and its completion endpoint. The participant guard accepts signed-in accounts including organizers, plus guests scoped to this event. Add an upload shortcut in the organizer photo workspace that opens the same festival upload form. Keep one logical collection per festival using existing private buckets for originals and derivatives with `festivals/{festivalId}/photos/{photoId}/` paths. Originals arrive before moderation. Enforce approval and visibility in the database, never by listing storage. Keep challenge submissions separate. Proposed default is a dedicated challenge upload, with no reuse of other people's gallery photos.

Test with two festivals and distinct synthetic principals. A user and organizer contribute to A. A third participant with no uploads can find and download authorized matches from both contributors. Exclude pending, rejected, hidden, withdrawn and ineligible photos, all B photos and challenge entries. Verify ordinary upload alone creates no selfie session, challenge attempt or reward.

Developer 1 removes GPS tags, GPS timestamps, coordinate conversion and GPS writes from both ingestion paths via the shared metadata service. Disable GPS parsing in the parser, including default groups. Test with tagged originals. Stop using location, EXIF capture time and festival appearance in photo moderation. Keep dimensions, orientation and optional non-GPS time for artist matching only. Keep the existing festival upload window, authorization, duplicate controls, file validation, derivatives and safety moderation. Pass no visual rules for ordinary photos. Provider failure must never auto-approve. Retire obsolete flags, validation rows for new runs, misleading status text and fixtures. Retain historical outcomes. Originals can still contain EXIF in private storage. Serve only stripped derivatives.

Review artist association logic before release. If multiple stages are plausible, avoid granting artist access based only on time. Test concurrent performances, missing time, manual association and existing grants. Verify approval, discovery eligibility and indexing remain separate.

Acceptance requires a synthetic 49-image batch without metadata or visible stage to clear moderation when otherwise valid. Assert zero scene calls, no location requests or extracted GPS, safety rejection still works, and correct per-file outcomes on partial failure.

### 3. Complete discovery and matched downloads

Add a scoped POST under `/api/v1/festivals/{festivalId}/face-searches/{searchId}/results/{photoId}/download`. Reuse the search service's ownership and active-consent checks. Require the feature flag, completed unexpired search, actual result membership, same festival, live approval, eligibility, current audience and download permission. Deny inaccessible resources with 404. Sign only DISPLAY for a short TTL, with attachment delivery. Recheck access before issuing the response. Existing signed links remain usable until expiry. Keep generic download permissions intact.

Add a download action per authorized result, a disabled or preview-only state, retry for expired links, and a fresh search action. Clear stale job, cursor and cached results on terminal 404, withdrawal or principal change. Preserve retry on transient errors. Show pending indexing separately from no matches. Snapshots require a new search. Test another user's search, another guest, guessed non-match, cross-event access, revoked audience, hidden/deleted photo, expired search, withdrawal and disabled flag. Confirm the downloaded file opens and contains no EXIF.

### 4. Gate challenge creation before item identification

Frontend requests one fresh reading on submit over HTTPS or localhost. Explain why before prompting. Send `location: { latitude, longitude, accuracyMeters, observedAt }` on the existing challenge submission POST with its idempotency key. Never send coordinates in query strings, analytics, logs or job payloads. Handle denied, unavailable, timeout, poor accuracy and outside-zone responses with clear Romanian text and retry without losing the selected file. Ordinary uploads and selfie search must never prompt.

Developer 2 coordinates with geography to validate finite ranges, positive accuracy, freshness and clock skew against server time. Proposed initial limits are 60 seconds old, 10 seconds future skew and 50 m accuracy, subject to venue trials. The server resolves the festival and authorized geometry from the challenge version. Use PostGIS ST_Covers with longitude first. Missing geometry blocks publication. If the boundary is missing or the service fails at runtime, return a retryable error. A rejected location must issue no upload URL, consume no attempt and run no AI.

Check for an existing authorized idempotent result before charging a new attempt. Bind the successful gate atomically to the user, challenge, version and submission under the existing attempt lock. Store the verdict, server check time and boundary revision, discard raw coordinates. Prevent direct RPC creation without the gate. Enforce a short completion deadline and recheck eligibility on late completion. Retries must not double-count. Worker and reward paths require the bound verdict. No EXIF fallback or client-supplied inside flag.

Update rules, evaluation, templates, publish validators, brand editor and organizer zone selection together. Replace mandatory capture time with submission time. Remove generic festival-scene rules. Preserve product references, held-product conditions where configured, duplicate prevention, safety moderation, budget limits and atomic reward allocation. A location pass alone never wins. Test correct/wrong item, uncertain result, provider outage, replay, concurrency and no reward on failure. Cover inside, edge, outside, wrong festival, stale, inaccurate, denied and unavailable readings with synthetic coordinates and browser permission mocks.

### 5. Audit and repair pages

Run the five existing scenarios in tests/e2e/festival.spec.ts first. Extend Playwright with the matrix below. Check navigation and direct reload on mobile and desktop, including Chromium and WebKit. For every failure record route, role, fixture, steps, expected/actual, sanitized HTTP status and error code, root cause, fix and regression test. Avoid storing signed links or sensitive request bodies in traces.

| Pages                                  | Required exercise                                                                                                                                        |
| -------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Home, auth, invitation, account        | Valid and unknown slug, login return path, refresh, logout, expired session, recovery and invalid invite                                                 |
| Festival upload, photos, detail        | Guest, user and organizer shortcut, partial upload retry, pending versus rejected, pagination, expired URL, download                                     |
| Find photos                            | Feature off/on, consent, invalid selfie, interrupted upload, pending index, matches, no results, stale session, withdrawal, download                     |
| Challenges, submission detail, rewards | Deep link beyond first page, login redirect, permission states, item verdict, retry, reward redemption                                                   |
| Admin, organizer, brand, artist        | Create and publish perimeter, rights and audience, challenge references, moderation, activity, artist favorites, unauthorized links and unknown sections |

### 6. Rollout and review

Deploy additive contracts and compatible readers first. Coordinate activation of the new writer, client and worker. Require fresh location for new entries. Drain legacy work under its recorded version or explicitly retire it without awarding unverified entries. Never fabricate location evidence. Keep rollback possible by pausing new challenge submissions. Do not silently restore EXIF gates.

For the original 49, prepare a separate dry run using persisted validation and moderation history. Exclude deleted, hidden, manually decided, duplicate, unsafe or otherwise failed rows. Report counts for owner review before any shared change. Avoid re-uploading duplicates, rerunning paid inference or automatically granting biometric access.

Run `pnpm check`, `pnpm test:integration`, `pnpm db:test`, `pnpm db:lint`, `pnpm build` and `pnpm test:e2e` locally. Review role isolation, signed-link expiry, logs, migration compatibility and reward idempotency. Update WORKLOG in Romanian and task statuses with actual evidence. Deliver a page-by-page result list and outstanding blockers. Keep production face processing disabled pending the existing approval gate.
