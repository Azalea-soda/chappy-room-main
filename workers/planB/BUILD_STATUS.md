# Plan-B build status — 2026-12-18

- Current work branch: `planB-consolidation-2026-12-18`.
- Mother-facing frontend now requests `/memory-candidates` using the existing device-authenticated request helper.
- Only pending `mother` and `chappy` domains are included; fixed-rule and unknown-origin candidates remain excluded.
- Candidate content is placed in a separate unapproved-reference section, bounded to 30 entries and 400 characters each. The prompt explicitly prohibits asserting candidate-only details as known facts, gives approved memories priority, and forbids treating conversation use as approval or registration.
- Candidate-fetch errors are logged and fail open to ordinary conversation.
- Worker list response exposes domain and provenance labels; device route remains read-only.
- Added isolated runtime checks for authentication, M/C domain filtering, provenance fields, and no device-side mutation.
- Frontend syntax and local integration flow have passed on earlier commits. Latest frontend syntax check is queued at time of writing; latest source-check workflow status has not yet been verified as passing.
- No Worker deployment, remote D1 migration/write, binding/secret/DNS change, or production cutover has been performed.
- Cloudflare Pages branch preview may build automatically from the Git branch; it is not the production Worker and does not establish live Worker/D1 behavior.
- Android/arrows W2 playback and live provider behavior remain unverified.
- Next: obtain the latest CI results, correct any test failures, then run the complete isolated verification suite. Do not connect live production resources without explicit approval.
