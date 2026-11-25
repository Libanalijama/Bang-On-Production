# Testing Plan & Verification Results

Every feature is verified with real database persistence (`node:sqlite` WAL + strict FKs), real FFmpeg-synthesized video files, real Python/FFmpeg worker execution, and real backend RBAC checks — zero simulated progress or mocked success.

## End-to-End Test Matrix

| Test | Scenario | Verification Method | Status |
| --- | --- | --- | --- |
| **Test 1** | **Complete Episode Workflow** — Create episode → NAS folders → footage handover → SHA-256 verification → assign editor → submit V1 cut → timestamped feedback + Canvas annotation → upload V2 → approve V2 → approve packaging → schedule & mark published with verified live URL → record 24h analytics snapshot | `apps/api/src/tests/e2e.test.ts` | ✅ Passed |
| **Test 2** | **Automatic Clipping (Clip Factory)** — Process real 2-presenter show (`TGIQ`, `split_2up` 9:16) AND real 7-person panel show (`CMIIW Internet`, `panel_safe` 9:16) through real Python/FFmpeg worker → audio extract → transcription → multimodal highlight scoring → 1080×1920 reframing → ASS karaoke captions + official Bang On logo overlay → verified MP4 outputs → producer approval | `apps/api/src/tests/e2e.test.ts` + `services/media-worker/worker.py` | ✅ Passed (6.7s) |
| **Test 3** | **Review System** — Timestamp & range comments, normalized Canvas frame annotation, threaded replies, editor `addressed` vs producer `resolved` RBAC, Premiere Pro UXP marker JSON export, V1/V2 immutability (V1 comments do not leak into V2), expiring external share link & guest media stream, unapproved-publish block, approved-packaging overwrite protection | `apps/api/src/tests/e2e.test.ts` | ✅ Passed |
| **Test 4** | **Media Management** — Configurable 9-folder NAS tree creation on disk, real `ffprobe` metadata & streaming SHA-256 indexing, real FFmpeg H.264 proxy transcode via Python worker, authenticated HTTP 206 Byte-Range streaming (`401` unauthenticated, `206` authorised) | `apps/api/src/tests/e2e.test.ts` | ✅ Passed (1.2s) |
| **Test 5** | **Failure Handling** — Missing file registration (`404`), orphaned/crashed worker expired-lease recovery + explicit missing source path error capture (`failed`), honest direct-API publish failure when OAuth is unconfigured (`422` → `failed`, never simulated), duplicate scheduling idempotency guard (`409`) | `apps/api/src/tests/e2e.test.ts` | ✅ Passed |
| **Test 6** | **Permissions (RBAC)** — Backend enforcement verified across all 7 roles: Camera Crew blocked from approvals (`403`); Editor blocked from approvals, resolving notes, and publishing (`403`); Unassigned Editor blocked from private episode & media stream (`403`); External Collaborator blocked from internal episodes & settings (`403`); Reviewer blocked from admin user creation (`403`) | `apps/api/src/tests/e2e.test.ts` | ✅ Passed |
| **Test 7** | **Gamification Integrity** — Verified real DB-derived Episode/Show/Season progress, Monthly Objectives, Publishing Streak (`1 wk`, `1 live`), and automatic server-side milestone unlocks (`VAULT_LOCKED_FIRST`, `FIRST_APPROVED_CUT`, `CLEAN_CUT_QUALITY`, `CLIP_FACTORY_LIVE`, `FIRST_BROADCAST`), plus honest `null` preservation for unavailable analytics metrics | `apps/api/src/tests/e2e.test.ts` | ✅ Passed |
| **Test 8** | **AI SEO, Undo/Delete & Social OAuth** — Verified show-tailored AI SEO pack generation (title, 3 alt titles, description, hashtags, keywords), deleting/undoing published post cleanly reverting deliverable to `approved`, deleting comments, and saving YouTube OAuth config + generating live Google OAuth URL | `apps/api/src/tests/e2e.test.ts` | ✅ Passed |

## Executed Test Runs

### Run 2 — 2026-11-25 (v0.3.0 UX Overhaul + AI SEO + Undo/Delete + Social OAuth)
- **Typecheck (`npm run typecheck`):** Passed — 0 errors across `apps/api` and `apps/web`.
- **Frontend Build (`npm run build:web`):** Passed — 1,618 modules built in `1.90s`.
- **End-to-End Suite (`npm test`):** **8/8 subtests PASSED (0 failed)** in `8.56s`.

### Run 1 — 2026-11-25 (Apple M4, Node v24.21.0, Python 3.14.7, FFmpeg 9.0.1)
- **Typecheck (`npm run typecheck`):** Passed — 0 errors across `apps/api` and `apps/web`.
- **Frontend Production Build (`npm run build:web`):** Passed — Vite 6.4.6 built 1,616 modules cleanly in `1.80s` (`dist/assets/index.js` 427 kB / 113 kB gzip, `index.css` 46 kB / 8.35 kB gzip).
- **Database Migration & Seed (`npm run db:migrate && npm run db:seed`):** Passed — 34 tables created & seeded cleanly at `~/.bangon-postprod-runtime/bangon.db`.
- **End-to-End Suite (`npm test`):** **7/7 subtests PASSED** in ~8 seconds.
- **Bugs caught & fixed during real E2E execution:**
  1. `services/media-worker/worker.py`: `split_2up` filtergraph initially used an unbounded `color=` source without duration cap, causing FFmpeg to encode indefinitely; replaced with zero-overhead `pad=1080:962:0:0:color=#0C1220` (`958 + 4 + 958 = 1920px`).
  2. `services/media-worker/worker.py`: `resolve_source_path` now raises `FileNotFoundError` immediately when an explicit `sourceAbsPath` is missing rather than silently falling back.
  3. `apps/api/src/tests/e2e.test.ts`: Converted worker runner to async `execFile` so the in-process Fastify server event loop stays responsive during worker HTTP callbacks.

## Local Dev Credentials (Seeded)
All seeded local dev accounts use password **`BangOn2026!`** (change immediately before any shared/network deployment):
- `liban@bangon.tv` — Admin, Producer, Reviewer, Publisher
- `kieran@bangon.tv` — Admin, Producer
- `altay@bangon.tv` — Producer, Camera Crew, Editor
- `camera@bangon.tv` — Camera Crew
- `maya@bangon.tv` / `devon@bangon.tv` — Editors
- `jordan@bangon.tv` — Reviewer
- `priya@bangon.tv` — Publisher, Reviewer
- `guest@partner.example` — External Collaborator
