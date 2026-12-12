# Developer 2 — Backend tasks

Scope: AI vision validation engine, brands, challenges, submissions, rewards, brand analytics.
Implemented in the same repository (modular monolith), in `src/modules/{ai-vision,brands,challenges,rewards,brand-analytics}`.
Integration with Developer 1 only through `src/shared/contracts`.

Statuses: TODO · IN_PROGRESS · REVIEW · DONE (acceptance met and tests pass).

## AI vision

| ID    | Task                                | Status | Notes                                                             |
| ----- | ----------------------------------- | ------ | ----------------------------------------------------------------- |
| AI-01 | Provider choice                     | DONE   | OpenAI (owner decision)                                           |
| AI-02 | Contract alignment                  | DONE   | image-validation 2.1.0 (`subject`)                                |
| AI-03 | Production `ImageValidationService` | DONE   | `openai.provider.ts`, wired in `services.imageValidation()`       |
| AI-04 | Prompt, schema, injection defences  | DONE   | `prompt.ts`; unit-tested sanitizer                                |
| AI-05 | Deterministic decision              | DONE   | `decision.ts`; thresholds 0.6 / 0.7                               |
| AI-06 | Moderation                          | DONE   | short-circuit on flag                                             |
| AI-07 | Error mapping / retries             | DONE   | retries owned by Inngest; SDK retries off                         |
| AI-08 | Usage, cost, budgets                | DONE   | `ai_usage_logs`, `ai_budget_status`; fail closed                  |
| AI-09 | Real-provider evaluation            | TODO   | blocked: needs owner API key + budget (`AI_VISION_EVALUATION.md`) |

## Brands, challenges, submissions, rewards, analytics

| Area                        | IDs          | Status      | Notes                                                                                  |
| --------------------------- | ------------ | ----------- | -------------------------------------------------------------------------------------- |
| Brands                      | BRAND-01..07 | DONE        | profile, festival assignment, zones, assets (verified uploads), roles, invitations     |
| Challenges / rule engine    | CHALL-01..10 | DONE        | rule schema v1, templates, immutable versions, lifecycle, cron tick, public listing    |
| Submissions                 | SUB-01..12   | DONE        | idempotent create, signed upload, async validation, manual review, sponsor consent     |
| Rewards                     | REW-01..07   | DONE        | stock, transactional allocation, HMAC-derived codes, redemption, expiry cron           |
| Brand analytics and exports | STAT-04..09  | DONE        | aggregates, daily series, CSV (formula-safe) and photo ZIP exports                     |
| QA                          | QA-05..07    | IN_PROGRESS | pgTAP `004` (20) + integration `brands-challenges` (16); load/abuse tests not done yet |

Docs: `CHALLENGE_ENGINE.md`, `REWARD_ENGINE.md`, `AI_VISION_ENGINE.md`, ADR-008..013 in `DECISIONS.md`.
