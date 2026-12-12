# AI Provider Evaluation

> Status: **not started** (FACE-01 is in Milestone 1). This document contains **no measurements yet**. Do not quote numbers from it until they are recorded below with date, dataset and method.

## Scope

1. **Face recognition** (Developer 1, FACE-01): detection, multi-face, festival-scoped indexing, 1:N search, deletion.
2. **Image content validation** (Developer 2 owns the production provider). Developer 1 only consumes the `ImageValidationService` contract.

## Candidate face recognition options (to evaluate)

| Option                                                     | Type                        | To verify                                              |
| ---------------------------------------------------------- | --------------------------- | ------------------------------------------------------ |
| AWS Rekognition (collections per festival)                 | Managed                     | EU region, deletion APIs, pricing, data use terms      |
| Azure AI Face                                              | Managed (restricted access) | Eligibility (Limited Access policy), EU region         |
| Self-hosted (e.g. InsightFace / ArcFace models + pgvector) | Self-hosted                 | Model license (commercial use), GPU/CPU cost, accuracy |
| Other managed vendors                                      | Managed                     | Data residency, retention, DPA                         |

No provider will be chosen only for ease of integration.

## Evaluation criteria

Detection accuracy, multi-face handling, false match rate (FMR), false non-match rate (FNMR), robustness to festival lighting, head pose, occlusion and low resolution, indexing and search latency, pricing, scalability, data residency, retention, deletion guarantees, vendor lock-in.

## Dataset requirements

- **Authorized only:** synthetic faces or explicitly consenting participants with signed consent. No scraped or real festival photos.
- Cases: night/stage lighting, varied head orientation, crowded scenes, partial occlusion, low resolution, look-alike negatives.
- Stored outside the repository (`tests/fixtures/private/` is git-ignored).

**Open question for the owner:** who provides the authorized test dataset, and under which consent form?

## Results

_No results recorded._

| Date | Provider | Dataset | Metric | Value | Method |
| ---- | -------- | ------- | ------ | ----- | ------ |
| —    | —        | —       | —      | —     | —      |
