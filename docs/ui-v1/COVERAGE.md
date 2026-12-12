# Backend-to-frontend coverage matrix

The inventory at backend commit `3bce796` contains **91 route files and 111 exported HTTP methods**. Each row assigns every listed method to an interaction or automated verification. The endpoints below are absolute API paths. Parameter names are those exported by the App Router, and the screen paths are in the [product specification](SCREENS.md). Record implementation and test status per row when delivering UI v1. [E2E and API cases](DELIVERY.md)

## Identity, invitation acceptance and public festival

| Method | Path                                         | UI or automation responsibility                                | Evidence       |
| ------ | -------------------------------------------- | -------------------------------------------------------------- | -------------- |
| POST   | `/api/v1/auth/login`                         | Email sign-in and return to invoking flow                      | E2E-02         |
| POST   | `/api/v1/auth/register`                      | Registration and signed-in or confirmation-pending response    | E2E-10         |
| POST   | `/api/v1/auth/password/reset`                | Generic recovery request and recovery password form            | E2E-10         |
| POST   | `/api/v1/auth/password/update`               | Generic recovery request and recovery password form            | E2E-10         |
| POST   | `/api/v1/auth/refresh`                       | Single-flight browser renewal and refresh-token contract check | API-01         |
| POST   | `/api/v1/auth/logout`                        | Account bootstrap and logout                                   | E2E-02         |
| GET    | `/api/v1/auth/me`                            | Account bootstrap and logout                                   | E2E-02         |
| POST   | `/api/v1/invitations/accept`                 | Scoped artist, organizer or brand token acceptance             | E2E-11, E2E-12 |
| GET    | `/api/v1/public/festivals/[slug]`            | Festival landing by QR or slug                                 | E2E-01         |
| GET    | `/api/v1/public/festivals/[slug]/challenges` | Published challenge list and scoped fan detail                 | E2E-06         |

## Guest, photos and private discovery

| Method      | Path                                                                | UI or automation responsibility                                   | Evidence       |
| ----------- | ------------------------------------------------------------------- | ----------------------------------------------------------------- | -------------- |
| DELETE      | `/api/v1/festivals/[festivalId]/guest-sessions/[sessionId]`         | Create and end the festival guest session                         | E2E-03         |
| POST        | `/api/v1/festivals/[festivalId]/guest-sessions`                     | Create and end the festival guest session                         | E2E-03         |
| POST        | `/api/v1/festivals/[festivalId]/photos/uploads/[uploadId]/complete` | Signed photo batch init and complete                              | E2E-03         |
| POST        | `/api/v1/festivals/[festivalId]/photos/uploads`                     | Signed photo batch init and complete                              | E2E-03         |
| GET         | `/api/v1/festivals/[festivalId]/photos/[photoId]/status`            | Own uploads list and processing or moderation detail              | E2E-03, E2E-04 |
| GET         | `/api/v1/festivals/[festivalId]/photos/mine`                        | Own uploads list and processing or moderation detail              | E2E-03, E2E-04 |
| POST        | `/api/v1/festivals/[festivalId]/photos/[photoId]/download`          | Authorized photo download                                         | E2E-03         |
| GET         | `/api/v1/festivals/[festivalId]/gallery`                            | Organizer and artist approved gallery                             | E2E-04, E2E-05 |
| POST        | `/api/v1/festivals/[festivalId]/face-searches/[searchId]/complete`  | Consented search init, completion, status, results and withdrawal | E2E-08         |
| GET         | `/api/v1/festivals/[festivalId]/face-searches/[searchId]/results`   | Consented search init, completion, status, results and withdrawal | E2E-08         |
| GET, DELETE | `/api/v1/festivals/[festivalId]/face-searches/[searchId]`           | Consented search init, completion, status, results and withdrawal | E2E-08         |
| POST        | `/api/v1/festivals/[festivalId]/face-searches`                      | Consented search init, completion, status, results and withdrawal | E2E-08         |

## Platform and organizer workspaces

| Method        | Path                                                                         | UI or automation responsibility                                | Evidence               |
| ------------- | ---------------------------------------------------------------------------- | -------------------------------------------------------------- | ---------------------- |
| GET, POST     | `/api/v1/festivals`                                                          | Festival switcher and platform-admin create                    | E2E-14                 |
| GET, PATCH    | `/api/v1/festivals/[festivalId]`                                             | Festival settings view and edit                                | E2E-07                 |
| POST          | `/api/v1/festivals/[festivalId]/archive`                                     | Festival lifecycle actions and entrance QR                     | E2E-01, E2E-14, API-02 |
| POST          | `/api/v1/festivals/[festivalId]/publish`                                     | Festival lifecycle actions and entrance QR                     | E2E-01, E2E-14, API-02 |
| GET           | `/api/v1/festivals/[festivalId]/qr`                                          | Festival lifecycle actions and entrance QR                     | E2E-01, E2E-14, API-02 |
| POST          | `/api/v1/festivals/[festivalId]/status`                                      | Festival lifecycle actions and entrance QR                     | E2E-01, E2E-14, API-02 |
| PATCH         | `/api/v1/festivals/[festivalId]/artists/[artistId]`                          | Zone editor, stage settings, roster and performance scheduling | E2E-07                 |
| GET, POST     | `/api/v1/festivals/[festivalId]/artists`                                     | Zone editor, stage settings, roster and performance scheduling | E2E-07                 |
| PATCH         | `/api/v1/festivals/[festivalId]/performances/[performanceId]`                | Zone editor, stage settings, roster and performance scheduling | E2E-07                 |
| GET, POST     | `/api/v1/festivals/[festivalId]/performances`                                | Zone editor, stage settings, roster and performance scheduling | E2E-07                 |
| PATCH         | `/api/v1/festivals/[festivalId]/stages/[stageId]`                            | Zone editor, stage settings, roster and performance scheduling | E2E-07                 |
| GET, POST     | `/api/v1/festivals/[festivalId]/stages`                                      | Zone editor, stage settings, roster and performance scheduling | E2E-07                 |
| PATCH, DELETE | `/api/v1/festivals/[festivalId]/zones/[zoneId]`                              | Zone editor, stage settings, roster and performance scheduling | E2E-07                 |
| GET, POST     | `/api/v1/festivals/[festivalId]/zones`                                       | Zone editor, stage settings, roster and performance scheduling | E2E-07                 |
| DELETE        | `/api/v1/festivals/[festivalId]/invitations/[invitationId]`                  | Festival members and invitation management                     | E2E-11                 |
| GET, POST     | `/api/v1/festivals/[festivalId]/invitations`                                 | Festival members and invitation management                     | E2E-11                 |
| DELETE        | `/api/v1/festivals/[festivalId]/members/[memberId]`                          | Festival members and invitation management                     | E2E-11                 |
| GET           | `/api/v1/festivals/[festivalId]/members`                                     | Festival members and invitation management                     | E2E-11                 |
| PUT           | `/api/v1/festivals/[festivalId]/brands/[brandId]/status`                     | Festival brand directory, association state and zones          | E2E-12                 |
| GET, PUT      | `/api/v1/festivals/[festivalId]/brands/[brandId]/zones`                      | Festival brand directory, association state and zones          | E2E-12                 |
| GET, POST     | `/api/v1/festivals/[festivalId]/brands`                                      | Festival brand directory, association state and zones          | E2E-12                 |
| GET           | `/api/v1/festivals/[festivalId]/challenges`                                  | Organizer festival challenge list                              | E2E-15                 |
| GET           | `/api/v1/organizer/festivals/[festivalId]/activity`                          | Organizer overview, activity and photo series                  | E2E-04                 |
| GET           | `/api/v1/organizer/festivals/[festivalId]/stats/overview`                    | Organizer overview, activity and photo series                  | E2E-04                 |
| GET           | `/api/v1/organizer/festivals/[festivalId]/stats/photos`                      | Organizer overview, activity and photo series                  | E2E-04                 |
| GET           | `/api/v1/organizer/festivals/[festivalId]/moderation`                        | Photo library, review queue and moderation actions             | E2E-04                 |
| POST          | `/api/v1/organizer/festivals/[festivalId]/photos/[photoId]/approve`          | Photo library, review queue and moderation actions             | E2E-04                 |
| POST          | `/api/v1/organizer/festivals/[festivalId]/photos/[photoId]/hide`             | Photo library, review queue and moderation actions             | E2E-04                 |
| POST          | `/api/v1/organizer/festivals/[festivalId]/photos/[photoId]/reject`           | Photo library, review queue and moderation actions             | E2E-04                 |
| GET           | `/api/v1/organizer/festivals/[festivalId]/photos`                            | Photo library, review queue and moderation actions             | E2E-04                 |
| PUT           | `/api/v1/organizer/festivals/[festivalId]/photos/[photoId]/discovery`        | Organizer discovery rights and audience                        | E2E-08                 |
| POST          | `/api/v1/organizer/festivals/[festivalId]/submissions/[submissionId]/review` | Organizer submission list and permitted manual review          | E2E-15                 |
| GET           | `/api/v1/organizer/festivals/[festivalId]/submissions`                       | Organizer submission list and permitted manual review          | E2E-15                 |

## Artist workspace

| Method       | Path                                                     | UI or automation responsibility               | Evidence |
| ------------ | -------------------------------------------------------- | --------------------------------------------- | -------- |
| GET          | `/api/v1/artists/me/performances/[performanceId]/photos` | Artist performances and matched-photo gallery | E2E-05   |
| GET          | `/api/v1/artists/me/performances`                        | Artist performances and matched-photo gallery | E2E-05   |
| POST, DELETE | `/api/v1/artists/me/favorites/[photoId]`                 | Favorites list, add and remove                | E2E-05   |
| GET          | `/api/v1/artists/me/favorites`                           | Favorites list, add and remove                | E2E-05   |
| POST         | `/api/v1/artists/me/photos/[photoId]/download`           | Publish, unpublish and authorized download    | E2E-05   |
| POST, DELETE | `/api/v1/artists/me/photos/[photoId]/publish`            | Publish, unpublish and authorized download    | E2E-05   |

## Brand, challenge, rewards and reporting

| Method     | Path                                                 | UI or automation responsibility                             | Evidence |
| ---------- | ---------------------------------------------------- | ----------------------------------------------------------- | -------- |
| GET, PATCH | `/api/v1/brands/[brandId]`                           | Brand switcher and profile view or edit                     | E2E-12   |
| GET        | `/api/v1/brands/me`                                  | Brand switcher and profile view or edit                     | E2E-12   |
| POST       | `/api/v1/brands/[brandId]/invitations`               | Brand membership and invitations                            | E2E-12   |
| DELETE     | `/api/v1/brands/[brandId]/members/[memberId]`        | Brand membership and invitations                            | E2E-12   |
| GET        | `/api/v1/brands/[brandId]/members`                   | Brand membership and invitations                            | E2E-12   |
| POST       | `/api/v1/brands/[brandId]/assets/[assetId]/complete` | Asset library, signed upload verification and delete        | E2E-12   |
| DELETE     | `/api/v1/brands/[brandId]/assets/[assetId]`          | Asset library, signed upload verification and delete        | E2E-12   |
| GET, POST  | `/api/v1/brands/[brandId]/assets`                    | Asset library, signed upload verification and delete        | E2E-12   |
| GET, POST  | `/api/v1/brands/[brandId]/challenges`                | Brand challenge list and draft creation                     | E2E-12   |
| GET        | `/api/v1/challenge-templates`                        | Challenge templates                                         | E2E-12   |
| PUT        | `/api/v1/challenges/[challengeId]/reward`            | Challenge detail, edit, rules, transitions and reward setup | E2E-12   |
| GET, PATCH | `/api/v1/challenges/[challengeId]`                   | Challenge detail, edit, rules, transitions and reward setup | E2E-12   |
| PUT        | `/api/v1/challenges/[challengeId]/rules`             | Challenge detail, edit, rules, transitions and reward setup | E2E-12   |
| POST       | `/api/v1/challenges/[challengeId]/status`            | Challenge detail, edit, rules, transitions and reward setup | E2E-12   |
| GET        | `/api/v1/challenges/[challengeId]/allocations`       | Brand allocation ledger under role controls                 | E2E-06   |
| POST       | `/api/v1/challenges/[challengeId]/submissions`       | Fan signed submission init                                  | E2E-06   |
| POST       | `/api/v1/submissions/[submissionId]/complete`        | Submission completion and processing detail                 | E2E-06   |
| GET        | `/api/v1/submissions/[submissionId]`                 | Submission completion and processing detail                 | E2E-06   |
| DELETE     | `/api/v1/submissions/[submissionId]/sponsor-access`  | Fan sponsor consent withdrawal                              | E2E-13   |
| GET        | `/api/v1/me/rewards`                                 | Fan history and reward wallet                               | E2E-06   |
| GET        | `/api/v1/me/submissions`                             | Fan history and reward wallet                               | E2E-06   |
| POST       | `/api/v1/brands/[brandId]/rewards/redeem`            | Brand staff redemption                                      | E2E-06   |
| GET        | `/api/v1/challenges/[challengeId]/sponsor-photos`    | Consented sponsor gallery                                   | E2E-13   |
| GET        | `/api/v1/brands/[brandId]/analytics`                 | Brand aggregate, comparison and daily challenge analytics   | E2E-13   |
| GET        | `/api/v1/challenges/[challengeId]/stats/daily`       | Brand aggregate, comparison and daily challenge analytics   | E2E-13   |
| GET        | `/api/v1/brands/[brandId]/exports/[exportId]`        | Export list, request, status and CSV or ZIP download        | E2E-13   |
| GET, POST  | `/api/v1/brands/[brandId]/exports`                   | Export list, request, status and CSV or ZIP download        | E2E-13   |

## Operational routes

| Method         | Path             | UI or automation responsibility                         | Evidence |
| -------------- | ---------------- | ------------------------------------------------------- | -------- |
| GET            | `/api/v1/health` | Liveness and readiness checks in local and CI harness   | OPS-01   |
| GET            | `/api/v1/ready`  | Liveness and readiness checks in local and CI harness   | OPS-01   |
| GET, POST, PUT | `/api/inngest`   | Worker serve endpoint and registration in local Inngest | OPS-01   |

## Backend behavior without a first-class screen

| Backend operation                                       | Coverage                                                                                                                                                                          |
| ------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Signed Storage transfer and download                    | E2E-03/05/06/08/12/13 confirm direct transfer and authorized access. Verify content type, partial failure, expiry and reload.                                                     |
| `photo-process`                                         | E2E-03/04 observe processing, metadata decisions, review and approved output. E2E-05 verifies matching and media access.                                                          |
| `face-index`, `face-search`, `face-maintenance`         | E2E-08 covers synthetic indexing, audience enforcement and withdrawal. Complement with integration checks for cleanup retries and provider changes.                               |
| `challenge-process-submission`, `challenge-maintenance` | E2E-06/15 verify automatic and manual paths, reward availability and submission status. Use integration tests for cron transitions, reprocessing, reward expiry and quota guards. |
| `brand-export`                                          | E2E-13 verifies async status and scoped CSV/ZIP download. Keep export retry, expiry and artifact sanitization in integration coverage.                                            |
| `platform-maintenance` and trusted adapters             | Existing integration and database checks cover cleanup, private storage, RLS, rate limits and guards. E2E verifies user-facing expiry and scoped access.                          |

Use the actual worker registry and contracts as sources for test setup. Product pages report domain outcomes from their own endpoints. Operational calls and raw job controls belong in the test harness and existing development tooling. [Worker registry](../../src/infrastructure/jobs/registry.ts)
