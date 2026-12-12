# Face discovery

Festival-scoped, private selfie search runs through the API and Inngest jobs.
The feature remains disabled by default.

Set `FACE_PROVIDER=opencv`, `FACE_PYTHON` to a Python interpreter with
`opencv-python-headless`, and `FACE_YUNET_MODEL` / `FACE_SFACE_MODEL` to local ONNX files.
Set `FACE_MODEL_VERSION` to identify the exact pair and calibrate `FACE_MATCH_THRESHOLD`
on authorized images before production. Real photos stay outside Git. The public model pair is committed in `api/_models/` for the Vercel function (ADR-016).
`FACE_PROVIDER=remote` sends the image to the Vercel Python function `api/face.py` (same code, see ADR-016);
set `FACE_SERVICE_URL` and `FACE_SERVICE_SECRET`.
`FACE_PROVIDER=mock` deterministically matches identical normalized images for synthetic development.

Apply the discovery migration first. Trusted operators mark authorized source photos
`face_search_eligible=true`. The maintenance job indexes approved eligible photos every
five minutes. Hiding or removing eligibility deletes indexes and persisted matches.
Search results recheck photo visibility. Short-lived signed URLs remain valid until expiry.

The API supports session creation, direct selfie upload, completion, status, paginated
results and deletion. Search ownership is bound to the authenticated user or festival guest.
Selfies are removed after processing or timeout. The maintenance job sweeps stale signed
upload destinations after the provider's two-hour upload lifetime.

Production biometric processing requires the approval documented by the project.
The mock provider is rejected in production. A face match supplies a candidate association.
Source-photo distribution rights must cover the people in the photo.

The pilot organizer PUT discovery endpoint confirms collection rights and sets up to 100 explicit viewers per photo. Preview delivery requires an audience grant even if the portrait matches. Ordinary uploads remain excluded until approved and enabled. Index failures retry through maintenance, including provider/model changes. Search status exposes pending photos, and searches are snapshots. Cleanup tasks preserve Storage deletion across session/account deletion.
