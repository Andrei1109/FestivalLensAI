# FestivalLens AI project plan

This is the Git-versioned project brief for onboarding on either computer. It summarizes the Notion project page and Development Board as read on 2026-12-11. The board remains the place for team assignment and scheduling. Use the repository to reproduce an implementation and verify its current behavior. Git does not automatically sync either source with Notion or Figma.

## Product and ownership

FestivalLens starts with a festival QR link. Fans can submit photos, check what happened to them, and find photos they are authorized to see. Sponsors can run photo challenges and award prizes. Artists receive a gallery scoped to their performances. Organizers manage festivals, review uploads and monitor activity. The MVP excludes Lost & Found, payments and native apps.

The delivery model is two full-stack developers and one designer. Developer 1 owns core platform, auth, festivals, photos, discovery, artists and organizer tooling. Developer 2 owns vision validation, brands, challenges, rewards and brand analytics. The designer owns mobile fan flows and visual design for the fan, brand, artist and organizer interfaces. Cross-module code integration follows the shared contracts.

## Proposed roadmap from Notion

| Sprint | Developer 1                       | Developer 2                            |
| ------ | --------------------------------- | -------------------------------------- |
| 1      | Foundation and face matching PoC  | Vision and challenge PoC               |
| 2      | Auth and festival core            | AI engine and brands                   |
| 3      | Photo upload and GPS              | Challenge management                   |
| 4      | Photo processing and face index   | Challenge validation                   |
| 5      | Discovery and artist access       | Rewards                                |
| 6      | Fan web experience                | Analytics and challenge web experience |
| 7      | Artist and gallery web experience | Brand dashboard                        |
| 8      | Organizer dashboard               | Brand web experience and integration   |
| 9      | Security, QA and pilot            | Security, QA and pilot                 |

Sprint assignments are proposed. Dates and named assignees are unconfirmed. The team agreement calls for one active ticket per developer, peer review, migration scripts, automated tests and a weekly demonstration. The system uses a modular monolith, private storage, background jobs and shared EXIF, geofencing and validation services.

Open product and pilot decisions include policy for missing GPS, consent and retention for photos and biometric processing, photo and commercial usage rights, fraud controls, artist-stage match accuracy and prize allocation policies. Keep historical Notion questions distinct from decisions already documented in ADRs. For example, the backend has a configurable missing-GPS policy, OpenAI has been selected for vision, and real provider evaluation remains a separate gate. [ADRs](DECISIONS.md) · [Backend status and pilot gates](BACKEND_TASKS.md)

## First read on either computer

| Need                                     | Start here                                                                                                                                                                                                                                                                                             |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Agent scope, ownership and working rules | [AGENTS.md](../AGENTS.md)                                                                                                                                                                                                                                                                              |
| Local setup and operational commands     | [Repository README](../README.md) · [Deployment](DEPLOYMENT.md)                                                                                                                                                                                                                                        |
| Architecture, permissions and decisions  | [Architecture](ARCHITECTURE.md) · [Security](SECURITY.md) · [ADRs](DECISIONS.md)                                                                                                                                                                                                                       |
| Backend status and latest evidence       | [Developer 1 backlog](BACKEND_TASKS.md) · [Developer 2 backlog](DEVELOPER_2_TASKS.md) · [Worklog](WORKLOG.md)                                                                                                                                                                                          |
| API and module boundaries                | [HTTP contracts](API_CONTRACTS.md) · [OpenAPI](openapi.yaml) · [Shared contracts](INTEGRATION_CONTRACTS.md)                                                                                                                                                                                            |
| Web implementation and E2E handoff       | [UI v1 plan](ui-v1/README.md)                                                                                                                                                                                                                                                                          |
| Planning, assignments and design sources | [Notion project](https://app.notion.com/p/FestivalLens-AI-Project-Management-68cb0e88169c82ec9a06018854141887) · [Development Board](https://app.notion.com/p/4feb0e88169c8261959901e5b8201c92) · [Figma user flows](https://www.figma.com/design/4XBBq4kucRhS8oEkOO5Opn/FestivalLens-AI?node-id=21-2) |

1. Use the same Git branch and commit on both computers. The repository owner publishes branches. Pull or check out that ref on the second computer after publication.
2. Install dependencies from `pnpm-lock.yaml`. Rebuild the local stack with the repository instructions. Configure ignored `.env.local` independently with local credentials. The local database, browser sessions and uncommitted changes belong to each machine.
3. For each cross-machine handoff, record the branch, last commit, active ticket, actual checks and outstanding work in the tracked worklog or the relevant plan. Put durable decisions in ADRs and link the corresponding Notion ticket when one exists.
4. When roadmap or designs change, update this brief or the UI handoff with the source link and verification date. Use Git history for prior snapshots. Keep individual assignments, scheduling fields and live design editing in their source tools.

This brief captures the main product plan and roadmap. The complete live Notion ticket board, Figma frames and assets require their corresponding source permissions.
