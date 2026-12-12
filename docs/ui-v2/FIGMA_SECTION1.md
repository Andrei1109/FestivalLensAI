# UI v2: Figma "Section 1" implementation

Source: Figma file `4XBBq4kucRhS8oEkOO5Opn` (FestivalLens AI), page "UI Screens", section `220:20881`. The designer reworked the section twice on 2026-12-12. The frame ids moved from `220:*` to `238:*` and then to `249:*`; the state and error frames are still `237:*`. The current version has about 50 mobile frames (390×844) plus the desktop brand/organizer frames (1280×800).

The owner asked for a 1:1 implementation (2026-12-12). Texts stay in English, as in Figma.

## Conventions

- Code: `src/ui/fan/`:
  - `kit.tsx`: shared parts;
  - `screens.tsx`: Home, Menu;
  - `browse.tsx`: gallery, photo, rewards, challenges;
  - `discover.tsx`: find my photos;
  - `upload.tsx`: upload;
  - `challenge.tsx`: one challenge (intro, age, log in, snap, check, reward);
  - `states.tsx`: error screens.
- Styles: `src/app/fan.css`, scoped under `.fan`, plain CSS with the Figma values.
- Assets downloaded from Figma: `public/ui/`. Fonts (OFL): `public/fonts/`.
- Global layout of the current version: no tab bar; header 130 px; title at y=200; action buttons anchored at the bottom, with the last one at y=748.
- The state and error frames use a slightly different grid (title 30 px at y=204, buttons at 772/790). They are deliberately normalized to the main grid.
- Device chrome (the 9:41 status bar, the home indicator) is not reproduced.
- Data shown in the design (photos, brands, rewards, counts) comes from the API, not from the design images.
- Visual checks: Playwright screenshot at 390×844 with mocked API, side by side with the Figma screenshot.

## Screens

| Figma node (current) | Screen                                                                               | Route (`/f/[slug]/…`)                                                                                                                        | Status   |
| -------------------- | ------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| 249:3311             | Home                                                                                 | `` (home)                                                                                                                                    | done     |
| 249:280              | A8 · Menu                                                                            | `/menu`                                                                                                                                      | done     |
| 249:384 / 249:523    | A6 Festival gallery / A7 Photo detail                                                | `/gallery`, `/gallery/[photoId]`                                                                                                             | done     |
| 249:3946             | B6 · My rewards                                                                      | `/rewards`                                                                                                                                   | done     |
| 249:4348             | B6b · No rewards yet                                                                 | `/rewards` (empty)                                                                                                                           | review   |
| 249:3517             | Challenges                                                                           | `/challenges`                                                                                                                                | done     |
| 249:653 … 249:1111   | C0 Consent, C1 Selfie, C2, C3, C4                                                    | `/find-photos[/selfie\|/privacy]`                                                                                                            | done     |
| 237:15132…15405      | C1b, C2b, C2c                                                                        | `/find-photos[/notify]`                                                                                                                      | done     |
| 249:1263             | A2 · Pick photos                                                                     | `/upload`                                                                                                                                    | done     |
| 249:1414             | A3 · AI check                                                                        | `/upload` (after sending)                                                                                                                    | done     |
| 249:1585             | A4 · Zone check                                                                      | —                                                                                                                                            | deferred |
| 249:1782             | A5 · Live                                                                            | `/upload` (all checked)                                                                                                                      | done     |
| 237:15842            | A0 · Loading                                                                         | Home intro                                                                                                                                   | review   |
| 249:1958…2128        | Tuborg · Challenge … Reward                                                          | `/challenges/[id]`, `/age`, `/join`, `/snap`, `/check/[sid]`                                                                                 | done     |
| 249:2215…2364        | Red Bull · Challenge … Reward                                                        | same flow, brand theme                                                                                                                       | done     |
| 249:3713…3859        | Coca-Cola · Challenge … Reward                                                       | same flow, brand theme                                                                                                                       | done     |
| 237:15551            | B4b · Not accepted                                                                   | `/challenges/[id]/check/[sid]` (rejected)                                                                                                    | done     |
| 237:15691            | B7 · Staff validate code                                                             | `/brand/[brandId]/redeem`                                                                                                                    | done     |
| 249:2452…3169        | Ar1 Invite, Ar2 Create account, Ar2b Log in, Ar3 Your show, Ar4 Favorites, Ar5 Share | `/invite`, `/artist`, `/artist/performances/[id][/pick]`, `/artist/favorites`                                                                | done     |
| 237:16031…17271      | Error states                                                                         | done: camera, offline, photo rejected, outside zone, under 18, reward claimed, product not visible (as B4b); wrong password, no photos found | partial  |

The A4 Zone check is deferred by the owner (2026-12-12). It is not built because festival photo uploads have no location check. Processing strips EXIF/GPS and uses only the capture time. The screen would show invented data. If the zone check is wanted, it needs a backend decision first.

The Tuborg, Red Bull and Coca-Cola frames show one challenge flow with brand themes. In code it is one data-driven flow: name, colours and imagery come from the brand and challenge data. The age check is shown only for challenges that need it. No real brand logos are hard-coded.

## Deliberate differences from Figma

Copy is changed where the design states something the product does not do:

- **C0:** "Your selfie never leaves your phone in this demo" → "Only the photo you take is sent, and it is deleted after the search."
- **C1:**
  - "Use a demo selfie" → "Upload a selfie".
  - There is an explicit "Take selfie" button. ADR-020 sets a native camera and an explicit capture; there is no automatic face scan.
- **C2b:** The "Since 16:00" badge is omitted. "Tell me when you find me" → "Search again".
- **C2c:** The e-mail card is omitted (no backend).
- **C4:** "Full quality." is removed.
- **A2:**
  - "Location and time are read automatically." → "AI checks every photo before it goes live."
  - The browser's file picker stands in for the camera roll.
  - The required rights checkbox and the optional artist checkbox are added, because the API needs them.
- **A3:** "Real photo, taken at a festival, no unsafe content." → "Real photo, a festival scene, no unsafe content." The place is not verified.
- **Rewards:** Green/navy palette rotation is used, because the API has no brand colours.
- **Challenge flow:**
  - Brand art is a generic festival photo with the brand colour. There are no brand photos or logos, and the colour rotates per brand (green, navy, red), because the API has no brand visuals.
  - "412 fans joined today" is omitted (no data).
  - Log in shows "Log in with email" / "Create an account". Apple and Google sign-in do not exist.
  - Snap:
    - The chip "You are at the Tuborg spot" → "Location ready". The zone is only checked by the server when the photo is sent.
    - The flash button is omitted.
    - A sponsor-access checkbox and a terms line are added, because the API needs them.
  - AI check: the rows come from the challenge rule types. The photo is sent when it is taken, so "Send to Tuborg" becomes a disabled "Checking for <brand>…".
  - Reward: the QR code encodes the real reward code. "Valid until" comes from the reward expiry.
  - Under 18: "The Red Bull challenge is open to you" is omitted.
- **B7 Staff:**
  - The badge "Valid code" → "Code scanned". The API has no check-only call: redeeming is one atomic step, so the code is shown as valid only after "Mark as used" succeeds ("✓ Marked as used").
  - The brand name is left out of the result line. The redeem answer only returns the reward title.
  - A "Type the code instead" form is added. Browsers without `BarcodeDetector`, or with the camera off, need it.
- **Artist flow:**
  - Ar1: there is no invitation preview API, and the token is the only thing the page knows before you accept. So "You are on the line-up", the "HACKSTAGE AI added you" hero and the Stage / Show / Invited by card become a generic "You are invited" hero. The same invite page serves brand and organizer invites. After accepting, artists go to `/artist` and brand members go to `/brand/[id]`.
  - Ar2: "Artist name" is saved as the account display name. The password needs at least 10 characters (API rule), not 8.
  - Ar2b: Apple and Google sign-in do not exist. The screen is email + password, with "Create an account".
  - Ar3: the "Official" / "Fans" chips are omitted, because photos have no source field. Only "All N" is shown.
  - Ar4: the "Show on festival page" switch starts off, because the API does not return publication status.
    - On: saving publishes the selected photos that the fan allowed to be reposted, and takes down the ones you deselected.
    - Off: saving only changes favorites.
  - Ar5:
    - The "Main stage · 22:41" badge is omitted, because favorites have no stage/time.
    - "Share to Instagram" / "Share to TikTok" become one "Share to Instagram & more" button. It uses the system share sheet (Web Share with files) and is hidden where the browser cannot share files. There is no direct Instagram or TikTok integration.
  - The hamburger opens `/account`, because the artist area has no festival menu.

## Desktop consoles and role-specific layouts · 2026-12-12

Section 1 uses mobile frames for fans, artists and reward staff. Brand administration and organizer management use desktop frames. Navigation, tables and forms wrap on narrower devices. The app preserves the mobile camera viewfinder on large displays.

The organizer overview reads approved thumbnails and the manual review queue every 30 seconds. Metrics show actual totals from the overview API. Pending review may have multiple causes. The interface does not attribute every flag to AI. The gallery stays restricted to authorized participants and staff. Festival zone editing uses real coordinates. Challenge validation, photo uploads and selfie searches use the existing endpoints.

The root path redirects to the existing sign-in page. Fans enter at /f/[slug] from the festival QR. Platform administration, role selection and account recovery have no dedicated Section 1 frame. They share the console typography, controls and header. Invitations use the existing acceptance endpoint and a token in the URL fragment. Brand links carry a display hint only. The server verifies access. No email delivery, two-factor authentication or removal request is simulated.

Motion follows the public FestivalLens demo and FestivalLens-animatii.pdf. The home intro can be skipped and is shown once per tab. Camera permissions, manual shutter and the picker stay under user control. The header uses 86 px at 390×800 and 130 px at 390×844.
