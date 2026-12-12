# Teste — inventar și rezultate

Toate suitele de teste ale proiectului, cum se rulează și ultimul rezultat real. Datele sunt sintetice. Nicio imagine cu o față reală nu intră în repo. Jurnalul detaliat al fiecărei rulări este în [WORKLOG.md](WORKLOG.md).

Ultima actualizare: 2026-12-12.

## Sumar

| Suită                          | Comandă                                         | Unde rulează                              | Rezultat                       | Data       |
| ------------------------------ | ----------------------------------------------- | ----------------------------------------- | ------------------------------ | ---------- |
| Verificare tipuri              | `pnpm typecheck`                                | local                                     | trece                          | 2026-12-12 |
| Lint                           | `pnpm lint`                                     | local                                     | trece                          | 2026-12-12 |
| Formatare                      | `pnpm format:check`                             | local                                     | trece                          | 2026-12-12 |
| Unit (Vitest)                  | `pnpm test`                                     | local                                     | **82/82** (11 fișiere)         | 2026-12-12 |
| Integrare (Vitest + Supabase)  | `pnpm test:integration`                         | Supabase local                            | **51/51** (7 fișiere)          | 2026-12-12 |
| Bază de date (pgTAP)           | `pnpm db:test`                                  | Supabase local                            | **112/112** (7 fișiere)        | 2026-12-12 |
| Lint SQL                       | `pnpm db:lint`                                  | local + staging                           | fără erori în schemele proprii | 2026-12-12 |
| E2E UI (Playwright, `app`)     | `pnpm exec playwright test --project app`       | build local, Chrome instalat              | **5/5**                        | 2026-12-12 |
| E2E scanare live (`face-scan`) | `pnpm exec playwright test --project face-scan` | build local, cameră falsă, OpenCV         | **1/1** (2 rulări)             | 2026-12-12 |
| E2E API (Postman/newman)       | `node scripts/postman-run.mjs --face`           | site-ul live pe Vercel + Supabase staging | **103/103**                    | 2026-12-12 |

## 1. Teste unitare — `tests/unit` (82)

| Fișier                              | Teste | Ce acoperă                                                                                                    |
| ----------------------------------- | ----: | ------------------------------------------------------------------------------------------------------------- |
| `ai-vision/openai-provider.test.ts` |    15 | Decizia din răspunsul modelului, curățarea regulilor, moderare, redimensionare, erori, buget (Developer 2)    |
| `challenges/product-held.test.ts`   |     3 | Provocări „ține produsul în mână” (Developer 2)                                                               |
| `challenges/rules-engine.test.ts`   |    10 | Schema regulilor, evaluarea înscrierilor, zonă/fereastră/GPS, coduri de premiu, CSV (Developer 2)             |
| `photos/decision.test.ts`           |     9 | Decizia foto (aprobare, respingere, verificare manuală), verificarea orei în fusul orar al festivalului       |
| `photos/face-provider.test.ts`      |     3 | Providerul facial sintetic; providerul `remote`, care trimite secretul și cade închis la erori                |
| `photos/face-scan.test.ts`          |     4 | Scanare live: numărul de cadre, similaritatea cosinus, consistența aceleiași persoane, excepția pentru `mock` |
| `photos/metadata.test.ts`           |     7 | Formate după magic bytes, EXIF (GPS, oră, offset), dimensiuni pentru imagini rotite                           |
| `shared/contracts.test.ts`          |     9 | Permisiuni, mock-uri pentru validare, joburi și stocare                                                       |
| `shared/env.test.ts`                |     9 | Validarea configurației, reguli de producție, provider OpenAI și provider facial `remote`                     |
| `shared/errors-and-handler.test.ts` |     8 | RFC 9457, ID-uri de request/corelare, ascunderea erorilor neașteptate                                         |
| `shared/zoned.test.ts`              |     5 | Ora locală: trecerea la ora de vară/iarnă, UTC, offseturi negative                                            |

## 2. Teste de integrare — `tests/integration` (51)

Necesită `pnpm db:start` și `.env.local`. Rulează pe API-ul real, cu Supabase local, providerul AI `mock` și providerul facial `mock`.

| Fișier                      | Teste | Ce acoperă                                                                                                                                                         |
| --------------------------- | ----: | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `auth-api.test.ts`          |     8 | Login/refresh/logout, sesiuni de invitat, invitații și membri, protecția ultimului organizator                                                                     |
| `brands-challenges.test.ts` |    17 | Branduri, provocări, înscrieri, premii, galerie sponsor, analitică brand (Developer 2)                                                                             |
| `face-search.test.ts`       |     2 | Căutare facială: doar poze eligibile, proprietar, retragere; **scanare live** cu 3 cadre, 409 la cadre lipsă sau la alt număr de cadre, ștergerea tuturor cadrelor |
| `festivals-api.test.ts`     |     6 | Festivaluri, geografie, scene, program                                                                                                                             |
| `gallery-artists.test.ts`   |     9 | Galerie, portal artist, favorite                                                                                                                                   |
| `photo-pipeline.test.ts`    |     3 | Upload invitat → validare → moderare                                                                                                                               |
| `supabase-auth-rls.test.ts` |     6 | RLS cu utilizatori reali Supabase Auth                                                                                                                             |

## 3. Teste de bază de date (pgTAP) — `supabase/tests/database` (112)

| Fișier                                 | Teste | Ce acoperă                                                                                                             |
| -------------------------------------- | ----: | ---------------------------------------------------------------------------------------------------------------------- |
| `001_core_rls.test.sql`                |    25 | RLS de bază: festivaluri, membri, roluri                                                                               |
| `002_geo_stages_performances.test.sql` |    22 | Geografie, scene, spectacole                                                                                           |
| `003_photos_privacy.test.sql`          |    20 | Poze, confidențialitate, stocare                                                                                       |
| `004_brands_challenges.test.sql`       |    20 | Branduri și provocări                                                                                                  |
| `005_face_discovery.test.sql`          |     6 | Sesiuni de căutare facială, embeddings                                                                                 |
| `006_pilot_safety.test.sql`            |    12 | Siguranța pilotului                                                                                                    |
| `007_face_scan.test.sql`               |     7 | Coloana `selfie_frames` (1–5), `complete_face_search_scan` doar pentru `service_role`, respingerea pentru 0 și 6 cadre |

## 4. E2E UI — Playwright (`tests/e2e`)

Config: `playwright.config.ts`. `E2E_PORT` (implicit 3000) și `E2E_CHANNEL=chrome` folosesc Chrome-ul instalat.

Proiectul `app` — `festival.spec.ts` (5/5):

1. Intrarea în festival funcționează pe ecran de telefon.
2. Organizatorul se autentifică, redeschide spațiul de lucru și se deloghează.
3. Upload invitat, moderare și artiști favoriți pe stack-ul real.
4. Adminul platformei creează un festival și îl vede în listă.
5. Proprietarul de brand publică o provocare și validează premiul câștigat.

Proiectul `face-scan` — `face-scan.spec.ts` (1/1, de 2 ori: 23.2 s și 22.3 s):

- „guided live scan captures five poses and completes the search”: camera falsă (`FACE_SCAN_Y4M`, video `.y4m` din imagini AI sintetice ale aceleiași persoane: frontal, ambele părți, profil și profil oglindit). Site-ul ghidează rotirea capului și capturează automat 5 cadre. Căutarea ajunge la „Procesat”, fără `INVALID_SELFIE`, `INCONSISTENT_SCAN` sau „Eșuat”.
- În baza locală, sesiunea a avut `COMPLETED`, `selfie_frames = 5`, fără motiv de eșec, iar cadrele au fost șterse.
- Fișierele wasm și modelul MediaPipe sunt servite local în test (`FACE_SCAN_MODEL`), pentru că CDN-ul era foarte lent. Pagina reală folosește CDN-ul.
- Testul este sărit dacă `FACE_SCAN_Y4M` nu este setat.

## 5. E2E API — Postman/newman (`postman/`)

Colecția `FestivalLens.postman_collection.json` are 100 de request-uri: Setup 3, Accounts 10, Festival 14, Photos 13, Artist portal 5, Brand and challenge 14, Submissions and rewards 14, Analytics 8, Face search 19.

- Ultima rulare: `2026-12-12T11-18-47Z`, pe `festivallens-ai.vercel.app` și Supabase staging, cu OpenAI real și OpenCV real prin funcția Python Vercel (`FACE_PROVIDER=remote`). Rezultat: 116 execuții, **103/103 aserțiuni**, aproximativ 185 s.
- Rulare locală anterioară, pe staging: 103/103.
- Rapoartele sunt în `postman/runs/` (ignorat de Git, cu token-uri mascate).

## 6. Măsurători (nu sunt teste automate)

- Comparația dintre un singur selfie frontal și scanare, făcută cu OpenCV YuNet + SFace pe imagini AI sintetice, este în [WORKLOG.md](WORKLOG.md) (2026-12-12).
- Pe profil, scorul a crescut de la 0.521 la 0.620. Persoanele diferite au rămas la cel mult 0.309.
- Limite: o singură identitate și imagini generate. Nu este o calibrare FAR/FRR.

## Ce nu este acoperit încă

- E2E cu respingerea `INCONSISTENT_SCAN` folosind OpenCV real: există doar test unitar.
- Pragul facial `FACE_MATCH_THRESHOLD=0.5` nu este calibrat pe un set de date reprezentativ.
- Scanarea live pe site-ul public nu a fost testată cu o cameră reală.
- Developer 2 trebuie să-și confirme separat testele pentru modulele sale.
