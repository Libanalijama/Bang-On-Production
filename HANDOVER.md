# Handover — Current Project State

**Last Updated:** 2026-11-25
**Current Stage:** Stage 1 Complete → Starting Stage 2 (App Scaffold, DB, Auth, Core Post-Production Platform)

## What Is Done
- Environment verified: Apple M4 (16 GB RAM), macOS arm64, Node `v24.21.0`, npm `11.19.0`, Python `3.12.16` & `3.14.7`, FFmpeg `9.0.1` (`videotoolbox`), `whisper.cpp`, `llama.cpp`, `sqlite3 3.54.0`, `gh` CLI.
- Discovered `/Volumes/PortableSSD` is **exFAT (1 MB blocks)** — reference repos placed safely on APFS at `/Users/libanalijama/.gemini/antigravity/scratch/bang-on-references` (REA at `/Users/libanalijama/.gemini/antigravity/scratch/REA`).
- Read-only inspection of `/Volumes/PortableSSD/Bang On Back Office/content/01-shows.json` ensured exact show/edition alignment (`Correct Me If I'm Wrong` + `Sports`/`Internet`/`Music` editions, `The Game In Question`, `The Auction`, `Louder in Court`).
- Official Bang On logos copied to `apps/web/public/brand/`.
- All 15 persistent documentation files created and synced with the Gamified UI/UX + Clip Factory requirement.

## Immediate Next Steps
1. Scaffold workspace (`apps/api`, `apps/web`, `services/media-worker`, `integrations/premiere-uxp`), with APFS runtime cache symlink (`~/.bangon-postprod-runtime`) so `node_modules` doesn't waste exFAT blocks.
2. Implement 34-table SQLite (`node:sqlite`) & PostgreSQL migrations, auth/RBAC, and complete backend REST/SSE API.
3. Implement Python + FFmpeg `media-worker` (NAS folder creation, `ffprobe`, SHA-256, proxy transcoding, and full Clip Factory pipeline).
4. Build the Gamified React 19 + Tailwind v4 studio UI across all 12 navigation pages + Episode Workspace + Frame.io Cinema Review + Clip Factory + Clip Editor.
5. Run automated E2E tests (Tests 1–7) with real FFmpeg video synthesis for 2-presenter & multi-person panel shows, update `TESTING.md`/`CHANGELOG.md`/`HANDOVER.md`, and commit.

## Known Technical Risks & Mitigations
- **exFAT 1 MB allocation unit on SSD:** Mitigated by keeping `node_modules`/runtime data on APFS cache symlink (`~/.bangon-postprod-runtime/`) while keeping clean source code in git on `/Volumes/PortableSSD/Bang on post production`.
- **No local Docker/Postgres/Redis on host Mac:** Mitigated via dual-engine DB adapter (`node:sqlite` locally, PostgreSQL DDL ready for cloud) and durable DB-backed job queue (`processing_jobs` with lease recovery).
- **Whisper GGML weights not yet downloaded locally:** `media-worker` supports `whisper-cli` (when GGML model present), `faster-whisper`, or cloud Whisper API, and includes a transparent FFmpeg silence/VAD energy speech-segmenter fallback so testing works offline without blocking on multi-GB downloads or paid APIs.
- **Social API app reviews (TikTok/Meta/YouTube):** Built clean OAuth adapter structure + first-class Manual Publishing workflow so Day-1 publishing works honestly without faking API success.
