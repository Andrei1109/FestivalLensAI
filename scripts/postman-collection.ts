/**
 * Builds the Postman end-to-end collection and environment (postman/*.json).
 *   pnpm postman:build
 * The collection is meant for the Collection Runner (it polls async jobs with setNextRequest).
 */
import { mkdirSync, writeFileSync } from "node:fs";

type Script = string[];
interface Req {
  name: string;
  method: string;
  path: string;
  auth?: string; // variable holding a bearer token
  guest?: boolean;
  headers?: Record<string, string>;
  body?: unknown;
  file?: string; // binary upload from postman/images
  rawUrl?: string; // absolute URL variable (signed uploads)
  pre?: Script;
  test?: Script;
  description?: string;
}
interface Folder {
  name: string;
  description?: string;
  items: Req[];
}

const set = (name: string, expr: string) => `pm.collectionVariables.set(${JSON.stringify(name)}, ${expr});`;
const expectStatus = (...codes: number[]) =>
  `pm.test("status ${codes.join(" or ")}", () => pm.expect(pm.response.code, pm.response.text()).to.be.oneOf(${JSON.stringify(codes)}));`;
const json = "const b = pm.response.json();";

/** Polls the same request until `donePredicate` holds (max ~60 s). */
const poll = (doneExpr: string, finalTests: string[]): Script => [
  json,
  `const key = "poll_" + pm.info.requestId; const n = Number(pm.collectionVariables.get(key) || 0);`,
  `if (!(${doneExpr}) && n < 30) {`,
  `  pm.collectionVariables.set(key, n + 1);`,
  `  setTimeout(() => {}, 2000);`,
  `  pm.execution.setNextRequest(pm.info.requestName);`,
  `} else {`,
  `  pm.collectionVariables.unset(key);`,
  ...finalTests.map((t) => `  ${t}`),
  `}`,
];

function login(who: string): Req[] {
  return [
    {
      name: `Register ${who}`,
      method: "POST",
      path: "/auth/register",
      body: {
        email: `{{${who}Email}}`,
        password: "{{testPassword}}",
        displayName: `Postman ${who}`,
      },
      test: [
        `pm.test("registered and signed in (disable 'Confirm email' in Supabase Auth if this is 202)", () => pm.expect(pm.response.code, pm.response.text()).to.eql(201));`,
      ],
    },
    {
      name: `Login ${who}`,
      method: "POST",
      path: "/auth/login",
      body: { email: `{{${who}Email}}`, password: "{{testPassword}}" },
      test: [expectStatus(200), json, set(`${who}Token`, "b.accessToken"), set(`${who}UserId`, "b.user.id")],
    },
  ];
}

const square = (x0: number, y0: number, x1: number, y1: number) => ({
  type: "Polygon",
  coordinates: [
    [
      [x0, y0],
      [x1, y0],
      [x1, y1],
      [x0, y1],
      [x0, y0],
    ],
  ],
});

const putSigned = (name: string, urlVar: string, ctVar: string, file: string): Req => ({
  name,
  method: "PUT",
  path: "",
  rawUrl: `{{${urlVar}}}`,
  headers: { "content-type": `{{${ctVar}}}`, "x-upsert": "false" },
  file,
  test: [expectStatus(200, 201)],
  description: "Direct upload to Supabase Storage with the signed URL (no API token).",
});

const folders: Folder[] = [
  {
    name: "00 Setup",
    items: [
      {
        name: "Health",
        method: "GET",
        path: "/health",
        pre: [
          "// A fresh run id per run keeps accounts, slugs and brands unique.",
          set("runId", "Date.now().toString(36)"),
          'for (const who of ["organizer", "artist", "brand", "fan", "fan2"]) pm.collectionVariables.set(who + "Email", "pm." + who + "." + pm.collectionVariables.get("runId") + "@" + pm.environment.get("emailDomain"));',
        ],
        test: [expectStatus(200)],
      },
      { name: "Ready", method: "GET", path: "/ready", test: [expectStatus(200)] },
      {
        name: "Login platform admin",
        method: "POST",
        path: "/auth/login",
        body: { email: "{{superadminEmail}}", password: "{{superadminPassword}}" },
        test: [expectStatus(200), json, set("adminToken", "b.accessToken")],
        description: "The platform admin flag is set only in the database (ADR-002).",
      },
    ],
  },
  {
    name: "01 Accounts",
    items: [...login("organizer"), ...login("artist"), ...login("brand"), ...login("fan"), ...login("fan2")],
  },
  {
    name: "02 Festival",
    items: [
      {
        name: "Create festival (platform admin)",
        method: "POST",
        path: "/festivals",
        auth: "adminToken",
        pre: [
          set("festivalSlug", '"postman-" + pm.collectionVariables.get("runId")'),
          set("festivalStart", "new Date(Date.now() - 24 * 3600e3).toISOString()"),
          set("festivalEnd", "new Date(Date.now() + 48 * 3600e3).toISOString()"),
          set("perfStart", "new Date(Date.now() - 2 * 3600e3).toISOString()"),
          set("perfEnd", "new Date(Date.now() + 2 * 3600e3).toISOString()"),
          set("challengeStart", "new Date(Date.now() - 3600e3).toISOString()"),
          set("challengeEnd", "new Date(Date.now() + 24 * 3600e3).toISOString()"),
          set("today", "new Date().toISOString().slice(0, 10)"),
          set("festivalStartEnc", 'encodeURIComponent(pm.collectionVariables.get("festivalStart"))'),
          set("festivalEndEnc", 'encodeURIComponent(pm.collectionVariables.get("festivalEnd"))'),
        ],
        body: {
          name: "Postman Fest {{runId}}",
          slug: "{{festivalSlug}}",
          timezone: "Europe/Bucharest",
          startsAt: "{{festivalStart}}",
          endsAt: "{{festivalEnd}}",
          organizerUserId: "{{organizerUserId}}",
        },
        test: [expectStatus(201), json, set("festivalId", "b.id")],
      },
      {
        name: "Get festival (organizer)",
        method: "GET",
        path: "/festivals/{{festivalId}}",
        auth: "organizerToken",
        test: [expectStatus(200)],
      },
      {
        name: "Zone: festival boundary",
        method: "POST",
        path: "/festivals/{{festivalId}}/zones",
        auth: "organizerToken",
        body: {
          kind: "FESTIVAL_BOUNDARY",
          name: "Festival site",
          geometry: square(26.08, 44.4, 26.13, 44.45),
        },
        test: [expectStatus(201)],
      },
      {
        name: "Zone: main stage",
        method: "POST",
        path: "/festivals/{{festivalId}}/zones",
        auth: "organizerToken",
        body: { kind: "STAGE", name: "Main stage area", geometry: square(26.085, 44.405, 26.095, 44.415) },
        test: [expectStatus(201), json, set("stageZoneId", "b.id")],
      },
      {
        name: "Zone: brand booth",
        method: "POST",
        path: "/festivals/{{festivalId}}/zones",
        auth: "organizerToken",
        body: { kind: "EXTERNAL", name: "Brand booth", geometry: square(26.1, 44.42, 26.105, 44.425) },
        test: [expectStatus(201), json, set("boothZoneId", "b.id")],
      },
      {
        name: "Create stage",
        method: "POST",
        path: "/festivals/{{festivalId}}/stages",
        auth: "organizerToken",
        body: { name: "Main Stage", zoneId: "{{stageZoneId}}" },
        test: [expectStatus(201), json, set("stageId", "b.id")],
      },
      {
        name: "Create artist",
        method: "POST",
        path: "/festivals/{{festivalId}}/artists",
        auth: "organizerToken",
        body: { name: "The Synthetic Band" },
        test: [expectStatus(201), json, set("artistId", "b.artistId")],
      },
      {
        name: "Create performance (now ± 2h)",
        method: "POST",
        path: "/festivals/{{festivalId}}/performances",
        auth: "organizerToken",
        body: {
          stageId: "{{stageId}}",
          artistId: "{{artistId}}",
          startsAt: "{{perfStart}}",
          endsAt: "{{perfEnd}}",
        },
        test: [expectStatus(201), json, set("performanceId", "b.id")],
      },
      {
        name: "Publish festival",
        method: "POST",
        path: "/festivals/{{festivalId}}/publish",
        auth: "organizerToken",
        test: [expectStatus(200)],
      },
      {
        name: "Public festival page",
        method: "GET",
        path: "/public/festivals/{{festivalSlug}}",
        test: [expectStatus(200)],
      },
      {
        name: "Festival QR (svg)",
        method: "GET",
        path: "/festivals/{{festivalId}}/qr?format=svg",
        auth: "organizerToken",
        test: [expectStatus(200)],
      },
      {
        name: "Invite artist account",
        method: "POST",
        path: "/festivals/{{festivalId}}/invitations",
        auth: "organizerToken",
        body: { email: "{{artistEmail}}", role: "ARTIST", artistId: "{{artistId}}" },
        test: [expectStatus(201), json, set("artistInvitation", "b.invitationToken")],
      },
      {
        name: "Accept invitation (artist)",
        method: "POST",
        path: "/invitations/accept",
        auth: "artistToken",
        body: { token: "{{artistInvitation}}" },
        test: [expectStatus(200)],
      },
      {
        name: "Members (organizer)",
        method: "GET",
        path: "/festivals/{{festivalId}}/members",
        auth: "organizerToken",
        test: [expectStatus(200)],
      },
    ],
  },
  {
    name: "03 Photos (guest upload + AI validation)",
    description:
      "Requires the Inngest dev server (pnpm jobs:dev). With IMAGE_VALIDATION_PROVIDER=openai the AI check is real.",
    items: [
      {
        name: "Guest session",
        method: "POST",
        path: "/festivals/{{festivalId}}/guest-sessions",
        test: [expectStatus(201), json, set("guestToken", "b.token")],
      },
      {
        name: "Init upload (2 photos)",
        method: "POST",
        path: "/festivals/{{festivalId}}/photos/uploads",
        guest: true,
        headers: { "idempotency-key": "{{$guid}}" },
        pre: ["// Declared sizes only need to be >= the real files (limit 25 MiB)."],
        body: {
          files: [
            { contentType: "image/jpeg", sizeBytes: 5000000 },
            { contentType: "image/jpeg", sizeBytes: 5000000 },
          ],
          termsAccepted: true,
          termsVersion: "{{termsVersion}}",
          allowArtistPublication: true,
        },
        test: [
          expectStatus(201),
          json,
          set("uploadId", "b.uploadId"),
          set("photo1Id", "b.items[0].photoId"),
          set("photo1Url", "b.items[0].upload.url"),
          set("photo1Type", 'b.items[0].upload.headers["content-type"]'),
          set("photo2Id", "b.items[1].photoId"),
          set("photo2Url", "b.items[1].upload.url"),
          set("photo2Type", 'b.items[1].upload.headers["content-type"]'),
        ],
      },
      putSigned("PUT photo 1 (at the stage)", "photo1Url", "photo1Type", "festival-photo.jpg"),
      putSigned("PUT photo 2 (outside the festival)", "photo2Url", "photo2Type", "outside-photo.jpg"),
      {
        name: "Complete upload",
        method: "POST",
        path: "/festivals/{{festivalId}}/photos/uploads/{{uploadId}}/complete",
        guest: true,
        test: [expectStatus(200, 202)],
      },
      {
        name: "Poll photo 1 status",
        method: "GET",
        path: "/festivals/{{festivalId}}/photos/{{photo1Id}}/status",
        guest: true,
        test: poll('b.processingStatus === "COMPLETED" || b.processingStatus === "FAILED"', [
          'pm.test("photo 1 processed", () => pm.expect(b.processingStatus).to.eql("COMPLETED"));',
          'console.log("photo 1:", b.moderationStatus, JSON.stringify(b.checks));',
        ]),
      },
      {
        name: "Poll photo 2 status (expect rejected: outside)",
        method: "GET",
        path: "/festivals/{{festivalId}}/photos/{{photo2Id}}/status",
        guest: true,
        test: poll('b.processingStatus === "COMPLETED" || b.processingStatus === "FAILED"', [
          'pm.test("photo 2 rejected or in review", () => pm.expect(b.moderationStatus).to.be.oneOf(["REJECTED", "MANUAL_REVIEW"]));',
        ]),
      },
      {
        name: "My photos (guest)",
        method: "GET",
        path: "/festivals/{{festivalId}}/photos/mine",
        guest: true,
        test: [expectStatus(200)],
      },
      {
        name: "Moderation queue (organizer)",
        method: "GET",
        path: "/organizer/festivals/{{festivalId}}/moderation",
        auth: "organizerToken",
        test: [expectStatus(200)],
      },
      {
        name: "Approve photo 1 (organizer)",
        method: "POST",
        path: "/organizer/festivals/{{festivalId}}/photos/{{photo1Id}}/approve",
        auth: "organizerToken",
        body: { reason: "Postman E2E" },
        test: [expectStatus(200)],
      },
      {
        name: "Organizer photos",
        method: "GET",
        path: "/organizer/festivals/{{festivalId}}/photos",
        auth: "organizerToken",
        test: [expectStatus(200)],
      },
      {
        name: "Gallery (organizer)",
        method: "GET",
        path: "/festivals/{{festivalId}}/gallery",
        auth: "organizerToken",
        test: [expectStatus(200)],
      },
      {
        name: "Download photo 1 (organizer)",
        method: "POST",
        path: "/festivals/{{festivalId}}/photos/{{photo1Id}}/download",
        auth: "organizerToken",
        test: [expectStatus(200)],
      },
    ],
  },
  {
    name: "04 Artist portal",
    items: [
      {
        name: "My performances",
        method: "GET",
        path: "/artists/me/performances",
        auth: "artistToken",
        test: [expectStatus(200)],
      },
      {
        name: "Photos of my performance",
        method: "GET",
        path: "/artists/me/performances/{{performanceId}}/photos",
        auth: "artistToken",
        test: [expectStatus(200), json, 'console.log("matched photos:", (b.items || []).length);'],
      },
      {
        name: "Add favorite",
        method: "POST",
        path: "/artists/me/favorites/{{photo1Id}}",
        auth: "artistToken",
        test: [expectStatus(200, 201, 204, 404)],
        description: "404 when photo 1 was not matched to the performance (e.g. AI or GPS check failed).",
      },
      {
        name: "Publish photo",
        method: "POST",
        path: "/artists/me/photos/{{photo1Id}}/publish",
        auth: "artistToken",
        test: [expectStatus(200, 201, 404)],
      },
      {
        name: "Download photo (artist)",
        method: "POST",
        path: "/artists/me/photos/{{photo1Id}}/download",
        auth: "artistToken",
        test: [expectStatus(200, 404)],
      },
    ],
  },
  {
    name: "05 Brand and challenge",
    items: [
      {
        name: "Create brand (organizer)",
        method: "POST",
        path: "/festivals/{{festivalId}}/brands",
        auth: "organizerToken",
        body: { name: "{{brandName}} {{runId}}", slug: "brand-{{runId}}", websiteUrl: "https://example.com" },
        test: [expectStatus(201), json, set("brandId", "b.id")],
      },
      {
        name: "Brand zones (organizer)",
        method: "PUT",
        path: "/festivals/{{festivalId}}/brands/{{brandId}}/zones",
        auth: "organizerToken",
        body: { zoneIds: ["{{boothZoneId}}"] },
        test: [expectStatus(200)],
      },
      {
        name: "Invite brand owner",
        method: "POST",
        path: "/brands/{{brandId}}/invitations",
        auth: "organizerToken",
        body: { email: "{{brandEmail}}", brandRole: "OWNER" },
        test: [expectStatus(201), json, set("brandInvitation", "b.invitationToken")],
      },
      {
        name: "Accept invitation (brand)",
        method: "POST",
        path: "/invitations/accept",
        auth: "brandToken",
        body: { token: "{{brandInvitation}}" },
        test: [expectStatus(200)],
      },
      { name: "My brands", method: "GET", path: "/brands/me", auth: "brandToken", test: [expectStatus(200)] },
      {
        name: "Init logo upload",
        method: "POST",
        path: "/brands/{{brandId}}/assets",
        auth: "brandToken",
        body: { kind: "LOGO", label: "Logo", contentType: "image/jpeg", sizeBytes: 5000000 },
        test: [
          expectStatus(201),
          json,
          set("logoAssetId", "b.assetId"),
          set("logoUrl", "b.upload.url"),
          set("logoType", 'b.upload.headers["content-type"]'),
        ],
      },
      putSigned("PUT logo", "logoUrl", "logoType", "logo.jpg"),
      {
        name: "Complete logo upload",
        method: "POST",
        path: "/brands/{{brandId}}/assets/{{logoAssetId}}/complete",
        auth: "brandToken",
        test: [expectStatus(200), json, 'pm.test("logo READY", () => pm.expect(b.status).to.eql("READY"));'],
      },
      {
        name: "Challenge templates",
        method: "GET",
        path: "/challenge-templates",
        test: [expectStatus(200)],
      },
      {
        name: "Create challenge",
        method: "POST",
        path: "/brands/{{brandId}}/challenges",
        auth: "brandToken",
        body: {
          festivalId: "{{festivalId}}",
          title: "Photo at the {{brandName}} booth",
          slug: "booth-{{runId}}",
          description: "Take a photo at the {{brandName}} booth.",
          startsAt: "{{challengeStart}}",
          endsAt: "{{challengeEnd}}",
          gpsPolicy: "REQUIRED",
          rules: [
            { id: "booth", type: "required_zone", zoneIds: ["{{boothZoneId}}"], required: true },
            { id: "time", type: "capture_time_window", required: true },
            {
              id: "scene",
              type: "visual_context",
              description: "{{challengeVisualRequirement}}",
              required: true,
            },
            {
              id: "logo",
              type: "required_logo",
              brandName: "{{brandName}}",
              referenceAssetIds: ["{{logoAssetId}}"],
              required: false,
            },
          ],
        },
        test: [expectStatus(201), json, set("challengeId", "b.id")],
      },
      {
        name: "Set reward",
        method: "PUT",
        path: "/challenges/{{challengeId}}/reward",
        auth: "brandToken",
        body: {
          title: "Free drink",
          totalQuantity: 10,
          redemptionLocation: "{{brandName}} booth",
          allocationTtlHours: 48,
        },
        test: [expectStatus(200)],
      },
      {
        name: "Activate challenge",
        method: "POST",
        path: "/challenges/{{challengeId}}/status",
        auth: "brandToken",
        body: { status: "ACTIVE" },
        test: [expectStatus(200)],
      },
      {
        name: "Get challenge",
        method: "GET",
        path: "/challenges/{{challengeId}}",
        auth: "brandToken",
        test: [expectStatus(200)],
      },
      {
        name: "Public challenges",
        method: "GET",
        path: "/public/festivals/{{festivalSlug}}/challenges",
        test: [expectStatus(200)],
      },
    ],
  },
  {
    name: "06 Submissions and rewards",
    description:
      "Requires the Inngest dev server. With IMAGE_VALIDATION_PROVIDER=openai the visual rules are checked by AI.",
    items: [
      {
        name: "Fan: create submission",
        method: "POST",
        path: "/challenges/{{challengeId}}/submissions",
        auth: "fanToken",
        headers: { "idempotency-key": "{{$guid}}" },
        body: {
          contentType: "image/jpeg",
          sizeBytes: 5000000,
          termsAccepted: true,
          termsVersion: "{{termsVersion}}",
          sponsorPhotoAccessConsent: true,
        },
        test: [
          expectStatus(201),
          json,
          set("submissionId", "b.submissionId"),
          set("submissionUrl", "b.upload.url"),
          set("submissionType", 'b.upload.headers["content-type"]'),
        ],
      },
      putSigned("PUT challenge photo", "submissionUrl", "submissionType", "challenge-photo.jpg"),
      {
        name: "Fan: complete submission",
        method: "POST",
        path: "/submissions/{{submissionId}}/complete",
        auth: "fanToken",
        test: [expectStatus(202)],
      },
      {
        name: "Fan: poll submission",
        method: "GET",
        path: "/submissions/{{submissionId}}",
        auth: "fanToken",
        test: poll('b.processingStatus === "COMPLETED" || b.processingStatus === "FAILED"', [
          'pm.test("submission processed", () => pm.expect(b.processingStatus).to.eql("COMPLETED"));',
          set("submissionValidation", "b.validationStatus"),
          'console.log("submission:", b.validationStatus, b.rewardStatus, JSON.stringify(b.rules));',
        ]),
      },
      {
        name: "Organizer: review queue",
        method: "GET",
        path: "/organizer/festivals/{{festivalId}}/submissions?status=MANUAL_REVIEW",
        auth: "organizerToken",
        test: [expectStatus(200)],
      },
      {
        name: "Organizer: approve submission (only if in review)",
        method: "POST",
        path: "/organizer/festivals/{{festivalId}}/submissions/{{submissionId}}/review",
        auth: "organizerToken",
        pre: [
          'if (pm.collectionVariables.get("submissionValidation") !== "MANUAL_REVIEW") pm.execution.skipRequest();',
        ],
        body: { decision: "APPROVED", reason: "Checked manually in Postman" },
        test: [expectStatus(200)],
      },
      {
        name: "Fan: my rewards",
        method: "GET",
        path: "/me/rewards",
        auth: "fanToken",
        test: [
          expectStatus(200),
          json,
          'const r = (b.items || []).find((x) => x.challenge.id === pm.collectionVariables.get("challengeId"));',
          set("rewardCode", 'r && r.code ? r.code : ""'),
          'console.log("reward:", r ? r.status : "none");',
        ],
      },
      {
        name: "Brand: redeem code",
        method: "POST",
        path: "/brands/{{brandId}}/rewards/redeem",
        auth: "brandToken",
        pre: ['if (!pm.collectionVariables.get("rewardCode")) pm.execution.skipRequest();'],
        body: { code: "{{rewardCode}}" },
        test: [
          expectStatus(200),
          json,
          'pm.test("redeemed", () => pm.expect(b.outcome).to.eql("REDEEMED"));',
        ],
      },
      {
        name: "Brand: redeem same code again (409)",
        method: "POST",
        path: "/brands/{{brandId}}/rewards/redeem",
        auth: "brandToken",
        pre: ['if (!pm.collectionVariables.get("rewardCode")) pm.execution.skipRequest();'],
        body: { code: "{{rewardCode}}" },
        test: [expectStatus(409)],
      },
      {
        name: "Fan 2: submission outside the zone",
        method: "POST",
        path: "/challenges/{{challengeId}}/submissions",
        auth: "fan2Token",
        headers: { "idempotency-key": "{{$guid}}" },
        body: {
          contentType: "image/jpeg",
          sizeBytes: 5000000,
          termsAccepted: true,
          termsVersion: "{{termsVersion}}",
        },
        test: [
          expectStatus(201),
          json,
          set("submission2Id", "b.submissionId"),
          set("submission2Url", "b.upload.url"),
          set("submission2Type", 'b.upload.headers["content-type"]'),
        ],
      },
      putSigned("PUT outside photo", "submission2Url", "submission2Type", "outside-photo.jpg"),
      {
        name: "Fan 2: complete",
        method: "POST",
        path: "/submissions/{{submission2Id}}/complete",
        auth: "fan2Token",
        test: [expectStatus(202)],
      },
      {
        name: "Fan 2: poll (expect REJECTED, OUTSIDE_ZONE)",
        method: "GET",
        path: "/submissions/{{submission2Id}}",
        auth: "fan2Token",
        test: poll('b.processingStatus === "COMPLETED" || b.processingStatus === "FAILED"', [
          'pm.test("rejected outside the zone", () => { pm.expect(b.validationStatus).to.eql("REJECTED"); pm.expect(b.reasonCodes).to.include("OUTSIDE_ZONE"); });',
        ]),
      },
      {
        name: "Brand: sponsor photos",
        method: "GET",
        path: "/challenges/{{challengeId}}/sponsor-photos",
        auth: "brandToken",
        test: [expectStatus(200)],
      },
    ],
  },
  {
    name: "07 Analytics and exports",
    items: [
      {
        name: "Organizer: overview",
        method: "GET",
        path: "/organizer/festivals/{{festivalId}}/stats/overview",
        auth: "organizerToken",
        test: [expectStatus(200)],
      },
      {
        name: "Organizer: photo stats (daily)",
        method: "GET",
        path: "/organizer/festivals/{{festivalId}}/stats/photos?bucket=day&from={{festivalStartEnc}}&to={{festivalEndEnc}}",
        auth: "organizerToken",
        test: [expectStatus(200)],
      },
      {
        name: "Organizer: activity",
        method: "GET",
        path: "/organizer/festivals/{{festivalId}}/activity",
        auth: "organizerToken",
        test: [expectStatus(200)],
      },
      {
        name: "Organizer: festival challenges",
        method: "GET",
        path: "/festivals/{{festivalId}}/challenges",
        auth: "organizerToken",
        test: [expectStatus(200)],
      },
      {
        name: "Brand: analytics",
        method: "GET",
        path: "/brands/{{brandId}}/analytics?festivalId={{festivalId}}",
        auth: "brandToken",
        test: [expectStatus(200)],
      },
      {
        name: "Brand: daily challenge stats",
        method: "GET",
        path: "/challenges/{{challengeId}}/stats/daily?from={{today}}&to={{today}}",
        auth: "brandToken",
        test: [expectStatus(200)],
      },
      {
        name: "Brand: request CSV export",
        method: "POST",
        path: "/brands/{{brandId}}/exports",
        auth: "brandToken",
        body: { kind: "REPORT_CSV", festivalId: "{{festivalId}}" },
        test: [expectStatus(202), json, set("exportId", "b.exportId")],
      },
      {
        name: "Brand: poll export",
        method: "GET",
        path: "/brands/{{brandId}}/exports/{{exportId}}",
        auth: "brandToken",
        test: poll('b.status === "READY" || b.status === "FAILED"', [
          'pm.test("export ready", () => pm.expect(b.status).to.eql("READY"));',
        ]),
      },
    ],
  },
  {
    name: "08 Face search (optional)",
    description:
      "Runs only when the environment has faceSearch = on (pnpm postman:run --face). Needs FEATURE_FACE_SEARCH_ENABLED=true, " +
      "FACE_PROVIDER=opencv and the images face-with-photo.jpg, face-without-photo.jpg and selfie.jpg (pnpm postman:images --face-with ...). " +
      "Use only faces of people who consented, or generated faces.",
    items: [
      {
        name: "Face: init upload (2 photos)",
        method: "POST",
        path: "/festivals/{{festivalId}}/photos/uploads",
        guest: true,
        headers: { "idempotency-key": "{{$guid}}" },
        body: {
          files: [
            { contentType: "image/jpeg", sizeBytes: 5000000 },
            { contentType: "image/jpeg", sizeBytes: 5000000 },
          ],
          termsAccepted: true,
          termsVersion: "{{termsVersion}}",
          allowArtistPublication: false,
        },
        test: [
          expectStatus(201),
          json,
          set("faceUploadId", "b.uploadId"),
          set("faceWithId", "b.items[0].photoId"),
          set("faceWithUrl", "b.items[0].upload.url"),
          set("faceWithType", 'b.items[0].upload.headers["content-type"]'),
          set("faceWithoutId", "b.items[1].photoId"),
          set("faceWithoutUrl", "b.items[1].upload.url"),
          set("faceWithoutType", 'b.items[1].upload.headers["content-type"]'),
        ],
      },
      putSigned("Face: PUT photo with the person", "faceWithUrl", "faceWithType", "face-with-photo.jpg"),
      putSigned(
        "Face: PUT photo without the person",
        "faceWithoutUrl",
        "faceWithoutType",
        "face-without-photo.jpg",
      ),
      {
        name: "Face: complete upload",
        method: "POST",
        path: "/festivals/{{festivalId}}/photos/uploads/{{faceUploadId}}/complete",
        guest: true,
        test: [expectStatus(200, 202)],
      },
      {
        name: "Face: poll photo with the person",
        method: "GET",
        path: "/festivals/{{festivalId}}/photos/{{faceWithId}}/status",
        guest: true,
        test: poll('b.processingStatus === "COMPLETED" || b.processingStatus === "FAILED"', [
          'pm.test("processed", () => pm.expect(b.processingStatus).to.eql("COMPLETED"));',
          'console.log("photo with the person:", b.moderationStatus, JSON.stringify(b.reasonCodes));',
        ]),
      },
      {
        name: "Face: poll photo without the person",
        method: "GET",
        path: "/festivals/{{festivalId}}/photos/{{faceWithoutId}}/status",
        guest: true,
        test: poll('b.processingStatus === "COMPLETED" || b.processingStatus === "FAILED"', [
          'pm.test("processed", () => pm.expect(b.processingStatus).to.eql("COMPLETED"));',
          'console.log("photo without the person:", b.moderationStatus, JSON.stringify(b.reasonCodes));',
        ]),
      },
      {
        name: "Face: approve photo with the person",
        method: "POST",
        path: "/organizer/festivals/{{festivalId}}/photos/{{faceWithId}}/approve",
        auth: "organizerToken",
        body: { reason: "Postman face search E2E" },
        test: [expectStatus(200)],
      },
      {
        name: "Face: approve photo without the person",
        method: "POST",
        path: "/organizer/festivals/{{festivalId}}/photos/{{faceWithoutId}}/approve",
        auth: "organizerToken",
        body: { reason: "Postman face search E2E" },
        test: [expectStatus(200)],
      },
      ...(["faceWithId", "faceWithoutId"] as const).map((v): Req => ({
        name: `Face: discovery for ${v === "faceWithId" ? "photo with" : "photo without"} the person (audience: fan)`,
        method: "PUT",
        path: `/organizer/festivals/{{festivalId}}/photos/{{${v}}}/discovery`,
        auth: "organizerToken",
        body: { eligible: true, rightsConfirmed: true, audience: ["user:{{fanUserId}}"] },
        test: [expectStatus(200)],
        description:
          "Both photos are visible to the fan, so only the face match decides what the search returns.",
      })),
      {
        name: "Face: create search (fan, consent)",
        method: "POST",
        path: "/festivals/{{festivalId}}/face-searches",
        auth: "fanToken",
        headers: { "idempotency-key": "{{$guid}}" },
        body: { consentAccepted: true, consentVersion: "{{faceConsentVersion}}" },
        test: [
          expectStatus(201),
          json,
          set("faceSearchId", "b.searchId"),
          set("selfieUrl", "b.upload.url"),
          set("selfieType", '"image/jpeg"'),
        ],
      },
      {
        name: "Face: wait for indexing",
        method: "GET",
        path: "/festivals/{{festivalId}}/face-searches/{{faceSearchId}}",
        auth: "fanToken",
        test: poll("b.pendingPhotos === 0", [
          'pm.test("photos indexed", () => pm.expect(b.pendingPhotos).to.eql(0));',
        ]),
        description:
          "Results are a snapshot, so the selfie is sent only after the eligible photos are indexed.",
      },
      putSigned("Face: PUT selfie", "selfieUrl", "selfieType", "selfie.jpg"),
      {
        name: "Face: complete search",
        method: "POST",
        path: "/festivals/{{festivalId}}/face-searches/{{faceSearchId}}/complete",
        auth: "fanToken",
        test: [expectStatus(202)],
      },
      {
        name: "Face: poll search",
        method: "GET",
        path: "/festivals/{{festivalId}}/face-searches/{{faceSearchId}}",
        auth: "fanToken",
        test: poll('b.status === "COMPLETED" || b.status === "FAILED"', [
          'pm.test("search completed (FAILED + INVALID_SELFIE means the selfie did not have exactly one face)", () => pm.expect(b.status, b.failureReason).to.eql("COMPLETED"));',
        ]),
      },
      {
        name: "Face: results",
        method: "GET",
        path: "/festivals/{{festivalId}}/face-searches/{{faceSearchId}}/results",
        auth: "fanToken",
        test: [
          expectStatus(200),
          json,
          "const ids = (b.items || []).map((i) => i.photoId);",
          'console.log("face search returned", ids.length, "photo(s)");',
          'pm.test("finds the photo with the person", () => pm.expect(ids).to.include(pm.collectionVariables.get("faceWithId")));',
          'pm.test("does not return the photo without the person", () => pm.expect(ids).to.not.include(pm.collectionVariables.get("faceWithoutId")));',
        ],
      },
      {
        name: "Face: another user cannot read the search (404)",
        method: "GET",
        path: "/festivals/{{festivalId}}/face-searches/{{faceSearchId}}",
        auth: "fan2Token",
        test: [expectStatus(404)],
      },
      {
        name: "Face: withdraw consent (delete search)",
        method: "DELETE",
        path: "/festivals/{{festivalId}}/face-searches/{{faceSearchId}}",
        auth: "fanToken",
        test: [expectStatus(204)],
      },
      {
        name: "Face: search gone after withdrawal (404)",
        method: "GET",
        path: "/festivals/{{festivalId}}/face-searches/{{faceSearchId}}/results",
        auth: "fanToken",
        test: [expectStatus(404)],
      },
    ],
  },
];

// Folder 08 runs only when the environment enables it.
const faceOnly = 'if (pm.environment.get("faceSearch") !== "on") pm.execution.skipRequest();';
for (const r of folders.find((f) => f.name.startsWith("08 "))?.items ?? [])
  r.pre = [faceOnly, ...(r.pre ?? [])];

// ---------------------------------------------------------------- Postman JSON

function toItem(r: Req) {
  const header = [
    ...(r.auth ? [{ key: "Authorization", value: `Bearer {{${r.auth}}}` }] : []),
    ...(r.guest ? [{ key: "X-Guest-Session", value: "{{guestToken}}" }] : []),
    ...Object.entries(r.headers ?? {}).map(([key, value]) => ({ key, value })),
    ...(r.body !== undefined ? [{ key: "Content-Type", value: "application/json" }] : []),
  ];
  const raw = r.rawUrl ?? `{{baseUrl}}${r.path}`;
  const body =
    r.file !== undefined
      ? { mode: "file", file: { src: r.file } }
      : r.body !== undefined
        ? { mode: "raw", raw: JSON.stringify(r.body, null, 2), options: { raw: { language: "json" } } }
        : undefined;
  const event = [
    ...(r.pre ? [{ listen: "prerequest", script: { type: "text/javascript", exec: r.pre } }] : []),
    ...(r.test ? [{ listen: "test", script: { type: "text/javascript", exec: r.test } }] : []),
  ];
  return {
    name: r.name,
    ...(event.length ? { event } : {}),
    request: {
      method: r.method,
      header,
      ...(body ? { body } : {}),
      // A string, not { raw }: newman ignores `raw` and builds the URL from host/path, which would be empty.
      url: raw,
      ...(r.description ? { description: r.description } : {}),
    },
  };
}

const collection = {
  info: {
    name: "FestivalLens API — end to end",
    description:
      "Full flow: accounts → festival → guest photos (AI) → artist portal → brand + challenge → submissions (AI) → rewards → analytics. See postman/README.md. Run with the Collection Runner.",
    schema: "https://schema.getpostman.com/json/collection/v2.1.0/collection.json",
  },
  item: folders.map((f) => ({
    name: f.name,
    ...(f.description ? { description: f.description } : {}),
    item: f.items.map(toItem),
  })),
  variable: [] as unknown[],
};

const environment = {
  name: "FestivalLens local API",
  values: [
    { key: "baseUrl", value: "http://localhost:3000/api/v1", enabled: true },
    { key: "superadminEmail", value: "", enabled: true },
    { key: "superadminPassword", value: "", type: "secret", enabled: true },
    { key: "testPassword", value: "Postman-Test-Passw0rd!", type: "secret", enabled: true },
    { key: "emailDomain", value: "example.com", enabled: true },
    { key: "termsVersion", value: "2026-12", enabled: true },
    // The brand the AI looks for in the challenge photo; must match the logo image (pnpm postman:run --brand).
    { key: "brandName", value: "Fizzy", enabled: true },
    // Folder 08 (face search) runs only when this is "on" (pnpm postman:run --face).
    { key: "faceSearch", value: "off", enabled: true },
    { key: "faceConsentVersion", value: "2026-12", enabled: true },
    {
      key: "challengeVisualRequirement",
      value: "a photo taken at an outdoor event, a festival or a branded booth",
      enabled: true,
    },
  ],
  _postman_variable_scope: "environment",
};

mkdirSync("postman", { recursive: true });
writeFileSync("postman/FestivalLens.postman_collection.json", `${JSON.stringify(collection, null, 2)}\n`);
writeFileSync(
  "postman/FestivalLens.local.postman_environment.json",
  `${JSON.stringify(environment, null, 2)}\n`,
);
const count = folders.reduce((n, f) => n + f.items.length, 0);
process.stdout.write(`Postman collection: ${String(folders.length)} folders, ${String(count)} requests\n`);
