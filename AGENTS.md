# AGENTS.md — AI Coding Agent Instructions

This repository is maintained for seamless multi-session development across **Antigravity (Gemini)**, **Claude Code**, and **OpenAI Codex**. Read this file and [HANDOVER.md](HANDOVER.md) first before making changes.

## 1. Non-Negotiable Product & Engineering Rules

1. **Scope discipline:** Post-production & distribution ONLY (footage handover → published analytics). Never build filming schedules, studio builds, casting, scripts, call sheets, or live on-set controllers.
2. **Do not touch unrelated repos:** Bang On's separate Back Office lives at `/Volumes/PortableSSD/Bang On Back Office`. Read-only reference only — NEVER modify it.
3. **Reference repositories live outside this repo:** Cloned at `/Users/libanalijama/.gemini/antigravity/scratch/bang-on-references` (APFS disk to avoid exFAT 1 MB block bloat). REA is at `/Users/libanalijama/.gemini/antigravity/scratch/REA`.
4. **Licence compliance:** Never copy code from GPL/AGPL repos (`clapshot`, `kitsu`, `zou`, `mediacms`, `postiz-app`) or lock core rendering to Remotion (paid license once >3 employees). Invoke `ffmpeg`/`ffprobe`/`whisper-cli` strictly across CLI subprocess boundaries.
5. **No fake data or simulated progress:**
   - Never fake progress percentages, transcoding, clip rendering, analytics, or publishing success.
   - Empty states must be functional and guide the user to the next real action.
   - Every visible button must execute real logic or clearly show why it is unavailable.
6. **Backend-enforced RBAC:** Permissions must be checked in Express/Fastify middleware/handlers on every API route — never rely solely on hiding UI buttons.
7. **Immutable versioning & approvals:** Never overwrite video versions. Comments remain locked to the exact `video_version_id`. Approval is bound to a specific `video_version_id`; uploading a new version invalidates publication eligibility until the new version is approved. Approving an episode never auto-approves its clips or thumbnails.
8. **Original media safety:** Never delete original camera footage automatically. Never expose raw unreleased media via public unauthenticated URLs.
9. **Authentic branding:** Use only the official Bang On logos in `apps/web/public/brand/`. Do not invent replacement logos.
10. **Storage / exFAT awareness:** `/Volumes/PortableSSD` is formatted **exFAT with 1 MB allocation blocks**. Keep this repo lean; do NOT clone huge dependency trees directly onto exFAT without checking disk usage. See [DEPLOYMENT.md](DEPLOYMENT.md) for the APFS runtime symlink strategy.
11. **Paid services:** Never enable paid API services or cloud billing without explicit user approval. Default AI/transcription providers must support local/offline execution (`whisper.cpp`, `llama.cpp`, or deterministic audio/transcript heuristics) plus configurable BYO API keys (Anthropic, OpenAI, Gemini, OpenRouter).

## 2. Session Resumption Protocol

1. Read [HANDOVER.md](HANDOVER.md) and [TASKS.md](TASKS.md).
2. Run `git status` and `npm test` to confirm the baseline is green.
3. Implement and test one cohesive module at a time.
4. Update [TASKS.md](TASKS.md), [CHANGELOG.md](CHANGELOG.md), [TESTING.md](TESTING.md), and [HANDOVER.md](HANDOVER.md) before committing.
5. Commit working, tested changes regularly with descriptive messages.

## 3. Repository Layout

```
Bang on post production/
├── apps/
│   ├── api/                 # Node 24 + TypeScript + Fastify REST/SSE API + SQLite/Postgres DB layer
│   └── web/                 # React 19 + Vite + TypeScript + Tailwind v4 studio UI
├── services/
│   └── media-worker/        # Python 3.12+ NAS/local worker (ffprobe, SHA-256, proxies, clipping, reframing, ASS captions)
├── integrations/
│   └── premiere-uxp/        # Official Adobe Premiere Pro UXP panel starter (Apache-2.0 pattern)
├── db/
│   └── migrations/          # Portable relational schema migrations (SQLite & PostgreSQL)
├── scripts/                 # Dev, migration, seed, and test runner helpers
└── *.md                     # 15 persistent project documentation files
```
