# FestivalLens UI v1 · complete frontend implementation plan

**Status** · Implementation underway, 2026-12-11. Backend reference commit `3bce796`. Visual reference [Street Pink PDF](../FestivalLens%20AI.pdf).

## Implementation mandate

Build the **entire FestivalLens web frontend** for the capabilities implemented in this backend. The scope includes public festival entry, guests and registered fans, account and invitation flows, artist tools, brand management, challenge rules and rewards, organizer operations, and platform administration. Cover every exported backend HTTP method through a reachable product flow, a background browser operation, or an explicit operational or contract test. Cover worker-driven outcomes through their product states and integration tests. Use the existing backend and permissions as the authority for data and operations.

The first QR-to-moderation demonstration is the first milestone. **Continue through all milestones in this document.** UI v1 is complete only when the entire coverage matrix and release checks are satisfied. Use the designer’s Street Pink direction as a visual language across the whole application. The visual direction, components, responsive defaults and key screen compositions are specified in the visual implementation document. Execute those decisions throughout the application. Use the documented patterns to resolve remaining implementation details and record material divergences or contract gaps.

## Read and execute

1. Read [AGENTS.md](../../AGENTS.md), the [project brief](../PROJECT_PLAN.md), [backend tasks](../BACKEND_TASKS.md), [worklog](../WORKLOG.md), [architecture](../ARCHITECTURE.md) and [Developer 2 status](../DEVELOPER_2_TASKS.md). The owner authorized execution of this frontend plan. The backend ownership boundaries continue to apply. [Architecture proposal](../DECISIONS.md#adr-015--proposed-ui-v1-in-the-existing-nextjs-app)
2. Use [design and UX](DESIGN.md), the [visual implementation specification](COMPONENTS.md), and the [complete screen specification](SCREENS.md). Read [integration](INTEGRATION.md) for cross-cutting browser behavior, and use the [endpoint coverage matrix](COVERAGE.md) as the implementation checklist. Read the relevant guides under the installed `node_modules/next/dist/docs/`, including route groups, Server and Client Components, and Playwright.
3. Deliver the milestones below with working UI, real API interactions and E2E evidence. Follow the [execution and E2E plan](DELIVERY.md) for local and CI checks. The Notion sprint IDs are planning references. The route and method matrix defines technical coverage.

## Delivery sequence

| Slice                                    | Required delivery                                                                                                                                                     | Dependency                               | Evidence                                       |
| ---------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------- | ---------------------------------------------- |
| UI-01 · Foundation and identity          | Street Pink primitives, public festival shell, role-aware navigation, sign-in, registration, recovery, logout, session renewal and invitation acceptance              | Local Supabase and mail capture          | E2E-01–02, E2E-10 and auth contracts           |
| UI-02 · Guest and fan photos             | QR entry, guest lifecycle, signed batch upload, per-file status and downloads, scoped gallery, organizer review and moderation actions                                | UI-01, Storage and Inngest               | E2E-03–04 and first live demo                  |
| UI-03 · Platform and festival operations | Admin festival creation, lifecycle, time windows, QR, zones, stages, artist roster, performances, team and festival invitations, organizer statistics and activity    | UI-01. Photo views from UI-02            | E2E-07, E2E-11 and E2E-14                      |
| UI-04 · Artist workspace                 | Invite onboarding, performer selection, scoped photos, favorites, publishing and withdrawal of publication, authorized downloads                                      | UI-01–03                                 | E2E-05                                         |
| UI-05 · Brand and challenge operations   | Festival brands, zones, brand membership, profile and assets, template-driven setup, versioned rules, lifecycle, reward settings and allocations                      | UI-01 and UI-03                          | E2E-07 and E2E-12                              |
| UI-06 · Participation and reporting      | Fan challenges, upload, validation, history and rewards, staff redemption, organizer exception review, sponsor consent withdrawal, analytics, galleries and exports   | UI-02 and UI-05                          | E2E-06, E2E-13 and E2E-15                      |
| UI-07 · Private discovery and release    | Organizer audience controls, consent-gated search, in-scope results, withdrawal and expiry, complete accessibility and cross-browser pass, CI and two-PC verification | UI-02–03 and synthetic discovery profile | E2E-08–09, E2E-16 and the full coverage matrix |

## Product constraints

- Festival gallery access follows the backend. Fans see their uploads and authorized discovery results. Artists and organizers get scoped galleries. Festival entry is by slug or QR. [Gallery policy](../BACKEND_TASKS.md#open-questions-for-the-owner)
- The discovery UI and automated test are included in UI v1 using a disposable local environment and a deterministic synthetic provider. Real biometric processing remains gated on documented approval, authorized data and calibration. [Pilot audience policy](../DECISIONS.md#adr-014--pilot-automatic-challenges-and-discovery-audience)
- Challenges use deterministic synthetic fixtures and local mock vision for browser acceptance. Evaluate the live provider under its existing backend pilot gates. Keep Developer 2 changes within that owner's backlog. [Backend pilot status](../BACKEND_TASKS.md#pilot-safety-update--2026-12-11) · [Ownership](../ARCHITECTURE.md#modules-and-ownership)

## Current implementation state

The web application includes the Street Pink shell, festival entry, accounts, guest photo uploads, a moderation workspace, platform festival creation, and initial organizer, artist, brand and participant workspaces. Playwright coverage is implemented for representative local flows. The full browser acceptance matrix remains open, including recovery, artist publishing, reward redemption and report exports with real browser interactions, the synthetic discovery profile, and the planned cross-browser and two-computer verification. Treat the [worklog](../WORKLOG.md) as the current evidence and the remaining screen specifications as acceptance criteria.

## Completion evidence

A clean checkout can run the web application and reproduce all supported user journeys on two independently configured local stacks. For each coverage row, document the corresponding UI entry or automation case and its result. Every delivered route has loading, empty, error, success and permission states where applicable. Verify keyboard interaction, narrow layouts, focus and screen-reader feedback. A passing first demo alone does not close UI v1. Backend QA-09 is tracked separately. Record exact commands, test counts, tested commit, fixture profile and feature gates in the Romanian worklog.
