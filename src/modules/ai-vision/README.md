# ai-vision (Developer 2)

Production `ImageValidationService` (contract `src/shared/contracts/image-validation.ts`).

- `openai.provider.ts`:
  - **Moderation** with `omni-moderation-latest`. If it flags the image, the provider rejects with `UNSAFE_CONTENT` and makes no vision call.
  - **Visual rules** through the Responses API, with a strict JSON schema and a second Zod validation.
- `prompt.ts`:
  - The system prompt includes prompt-injection defences: rule text and any text inside images are data, never instructions.
  - It also holds the output schema.
- `decision.ts`: the final decision is **recomputed** from per-rule outcomes and confidence thresholds. The model's own `overall` field is ignored.
- `usage.ts`:
  - Every call (success or failure) is written to `ai_usage_logs` with tokens, estimated cost and pricing version.
  - Per-festival and per-challenge 24 h request budgets are enforced before calling the provider.

Images sent to the provider are server-made derivatives: re-encoded JPEG, metadata stripped, longest edge ≤ `AI_MAX_IMAGE_EDGE_PX`. Originals never leave Storage.
