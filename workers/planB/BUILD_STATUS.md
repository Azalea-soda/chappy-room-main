# Plan-B build status — 2026-12-18

- Consolidation branch: `planB-consolidation-2026-12-18`, based on repository `main`.
- Worker baseline: provenance-capable implementation from `chappy-backup/planB-build`.
- Integrated follow-up: conservative drawer-name normalization from `chappy-room-main/planB-drawer-name-normalization`.
- Formal-record provenance uses append-only `record_sources` and the idempotent migration in `migrations/0002_record_sources.sql`.
- Isolated checks are under `verification/`; this combined tree requires its own GitHub Actions runs.
- No Cloudflare Worker deployment, remote D1 migration/write, binding/secret/DNS change, or production cutover has occurred.
- `preview/worker-config.js` intentionally leaves the Worker URL empty.
- The admin review prototype is disconnected and is not the live admin page.
- Android/arrows W2 playback and live provider behavior remain unverified.
