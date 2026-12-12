# AI Vision Engine (Developer 2)

Production implementation of `ImageValidationService` (contract **2.1.0**, `src/shared/contracts/image-validation.ts`).
Code: `src/modules/ai-vision/`. Provider: **OpenAI** (owner decision, 2026-12-10).

## Configuration

| Variable                                                      | Purpose                                                                                    |
| ------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| `IMAGE_VALIDATION_PROVIDER`                                   | `mock` (local/tests only, refused in production) or `openai`                               |
| `OPENAI_API_KEY`                                              | Secret. Only in git-ignored `.env.local` / `.env.staging` / host env                       |
| `OPENAI_VISION_MODEL`                                         | Vision model chosen by the owner (required when provider = openai)                         |
| `OPENAI_MODERATION_MODEL`                                     | Default `omni-moderation-latest`                                                           |
| `OPENAI_TIMEOUT_MS`                                           | Per-request timeout (default 30 s). SDK retries are disabled                               |
| `AI_MAX_IMAGE_EDGE_PX`                                        | Longest edge of the image sent to the provider (default 1024)                              |
| `AI_PRICE_INPUT_PER_MTOK` / `_OUTPUT_` / `AI_PRICING_VERSION` | Cost estimate written to `ai_usage_logs`. Copy from the provider's price list; 0 = unknown |
| `AI_MAX_REQUESTS_PER_FESTIVAL_24H` / `_CHALLENGE_24H`         | Request budgets enforced before every call                                                 |

## Flow

1. **Budget check:** `ai_budget_status` RPC.
   - When over budget: a `BUDGET_EXCEEDED` usage row is written and `budget_exceeded` (non-retryable) is thrown.
   - It fails closed if budget data is unavailable.
2. **Image preparation:**
   - The provider reads the stored image. It is a derivative, never the original upload.
   - The image is re-encoded with sharp to JPEG: EXIF is removed, it is auto-rotated, and the longest edge is capped at `AI_MAX_IMAGE_EDGE_PX`.
   - It is sent as a data URL, so no signed URLs leave the system.
   - At most 3 reference images are included, capped at 768 px.
3. **Moderation:**
   - If the image is flagged, the result is `rejected` with reason `UNSAFE_CONTENT`, and no vision call is made.
   - With no visual rules, the result is `approved` from moderation alone.
4. **Vision:**
   - Responses API with a strict JSON schema and `store: false`.
   - `detail` is `low` for festival photos (cheaper) and `auto` for brand challenges.
5. **Validation:**
   - The output is parsed again with Zod.
   - Invalid output gives `manual_review` with reason `AI_OUTPUT_INVALID`, and an `INVALID_RESPONSE` usage row.
6. **Decision:** recomputed deterministically (`decision.ts`). The model's own `overall` field is ignored.
   - A `pass` counts only with confidence ≥ 0.6, and a `fail` only with confidence ≥ 0.7. Anything weaker counts as `uncertain`.
   - A required rule that fails means `rejected`.
   - A required rule that is uncertain or missing, or a suspected screenshot/edit, means `manual_review`.
   - Otherwise the result is `approved`. Optional rules never change the decision.
7. **Usage log:**
   - Every moderation and vision call is written to `ai_usage_logs`, whether it succeeds or fails.
   - The row records tokens, estimated cost, pricing version, duration, status and error category.
   - It never records image data, prompts or model notes.

## Error mapping

| Provider error                 | Contract category | Retryable |
| ------------------------------ | ----------------- | --------- |
| Timeout                        | `timeout`         | yes       |
| 429                            | `rate_limited`    | yes       |
| Connection / 5xx               | `unavailable`     | yes       |
| 400 (rejected input)           | `invalid_input`   | no        |
| 401 / 403 (configuration)      | `internal`        | no        |
| Unreadable / undecodable image | `invalid_input`   | no        |
| Budget exhausted               | `budget_exceeded` | no        |

Retries are owned by the job runner (Inngest backoff). The photo pipeline never auto-approves on failure: after the last attempt the AI check becomes `UNKNOWN` with reason `AI_PROVIDER_UNAVAILABLE`, and the photo goes to manual review.

## Prompt-injection defences

- The system prompt states that rule text and any text visible in the images are untrusted data.
- Rules are sent as JSON data (`rulesAsData`):
  - only whitelisted fields;
  - control characters stripped;
  - description ≤ 400 chars, ≤ 10 rules.
- The final decision does not depend on free text from the model. Only enumerated outcomes and confidences are used.
- The model is told never to identify people. Face identification is not part of this engine.

## Tests

- **Unit:** `tests/unit/ai-vision/openai-provider.test.ts`, run with a fake client and no network.
  - Decision thresholds.
  - Injection sanitizing.
  - Downscaling.
  - Moderation short-circuit.
  - Invalid output.
  - Error mapping.
  - Budget refusal.
- **Real-provider evaluation:** not run yet. It needs the owner's API key and budget, and results go in `AI_VISION_EVALUATION.md`. No accuracy numbers are claimed until then.
