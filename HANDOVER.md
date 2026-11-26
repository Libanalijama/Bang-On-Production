# Handover — Current Project State

**Last Updated:** 2026-11-26 (v0.10.0 — Native macOS Desktop App `/Applications/Bang On Studio.app` with Auto-Managed API + AI Worker, Local/NAS Connection Switcher & Installable PWA)
**Current Stage:** Stages 1–7 + v0.10.0 Native Desktop App & Multimodal Vision SEO Verified Passing (8/8 E2E Tests Green)

## What Is Built & Verified Working
1. **Backend API (`apps/api`):**
   - 34-table relational schema (`db/migrations/sqlite/001_initial.sql` + `db/migrations/postgres/001_initial.sql`).
   - Authentication (`scrypt` + HTTP-only cookies + Bearer tokens), 7-role backend RBAC (`admin`, `producer`, `camera_crew`, `editor`, `reviewer`, `publisher`, `external_collaborator`), immutable activity & approval audit trails, real-time SSE feed (`/api/events`).
   - Full endpoints for Dashboard + Real-Data Gamification Engine, Shows/Editions/Seasons/Configurable Templates, Episodes & Permanent Workspaces, AI Agent Editing Briefs, Footage Handover & SHA-256 Verification, NAS Folder Auto-Creator, Authenticated HTTP 206 Media Streaming, Frame.io Review (comments, replies, normalized Canvas annotations, immutable versions, approvals, expiring external share links, Premiere Pro marker JSON), Clip Factory & Durable Lease-Recovered Job Queue, Packaging & Multi-Version Thumbnails, Publishing Calendar (approved-only gate, idempotency, manual & API workflows), Analytics (24h/7d/30d/90d, Outlier Score, Streaks, Records).
2. **Local / NAS Media & Clip Factory Worker (`services/media-worker/worker.py`):**
   - Outbound-authenticated HTTP polling (`X-Worker-Token`), never exposes NAS publicly.
   - Real FFmpeg 9 + Apple VideoToolbox / `libx264` proxy transcoding, audio extraction, `whisper.cpp` / FFmpeg VAD transcription, show-specific multimodal highlight detection, 4-mode reframing (`active_speaker`, `split_2up` for 2-presenter shows, `panel_safe` for 7-person panel shows, `manual_crop`), and zero-royalty ASS karaoke captions + official Bang On logo overlay.
3. **Graphite Broadcast Studio Web UI (`apps/web`):**
   - Built with React 19 + Vite 6 + Tailwind v4 (`dist/` compiled cleanly, served directly by `apps/api` at `http://127.0.0.1:4000` or Vite dev on `:5173`).
   - Dark Graphite broadcast edit-suite design system (`#0F0F10 / #141415 / #19191B / #232325`, `Geist` + `Geist Mono`, 8% hairlines, warm off-white primary CTAs, Bang On Crimson `#E5484D` live broadcast tally & playhead) applied using `unslop` (`@heydamir`, CC BY 4.0), featuring the SVG multi-show Production Readiness Chart, anodized Studio Rank Pass, unified 6-stage Episode Workspace, multi-track NLE Clip Timeline Editor, Frame.io Reviews theatre with Canvas markup & side-by-side compare, and toggleable animations & optional Web Audio SFX.
4. **Premiere Pro UXP Plugin (`integrations/premiere-uxp`):** Starter panel ready to load via Adobe UXP Developer Tool.
5. **Verified Tests (`npm test`):** All 7 E2E tests (Tests 1–7) passed on Apple M4 with real FFmpeg synthesis & real Python worker execution.

## How to Run Locally Right Now
- **Option A (Native Mac App — Recommended):** Open **`/Applications/Bang On Studio.app`** (from Applications, Spotlight, or Dock) → automatically starts the local API (`:4000`) + AI Clip Factory worker and opens the native desktop window (supports `Studio → Connection Settings` for future NAS/remote server). Rebuild anytime via `npm run desktop:build:mac`.
- **Option B (Browser / One-click Script):** Double-click `Start Post Production.command` → opens `http://127.0.0.1:4000` (also supports browser "Install App / Add to Dock" via PWA manifest).
- **Option C (Developer hot-reload):** `npm run dev` → Web on `http://localhost:5173`, API on `http://127.0.0.1:4000`, Worker polling in terminal.
- **Dev Login:** `liban@bangon.tv` / `BangOn2026!` (plus quick role-switcher on login screen).

## Recommended Next Upgrades (Prioritized)
1. **Enable Full Local Metal Speech-to-Text (`whisper.cpp`):** Download `ggml-base.en.bin` (or `ggml-medium.en.bin`) into `~/.bangon-postprod-runtime/models/` and set `WHISPER_MODEL_PATH` in `.env` — `worker.py` already integrates `whisper-cli -ojf` with word-level timestamps!
2. **Enable Optional OpenCV/MediaPipe Face Tracking:** Install `opencv-python` & `mediapipe` in a Python 3.12 APFS venv (`~/.bangon-postprod-runtime/venv`) to upgrade `active_speaker` mode from center-weighted crop to per-frame EMA face-box tracking.
3. **Optional Local/Cloud LLM Highlight Selection:** Point `AI_PROVIDER=local_llama` (using Homebrew's already-installed `llama-server`) or configure `AI_PROVIDER=anthropic|openai|gemini|openrouter` with a BYO API key in `.env` (requires user approval before any paid API usage).
4. **Live Social Platform OAuth & PostgreSQL Cloud Deployment:** Wire Google OAuth client secrets for YouTube Data/Analytics v3, submit TikTok/Meta app reviews for direct Reels/TikTok posting, and switch `DATABASE_ENGINE=postgres` with `db/migrations/postgres/001_initial.sql` when deploying to a cloud server alongside the studio NAS worker.
5. **External Share Link Guest Page:** `/api/share/:token` backend is live and tested; add a dedicated unauthenticated guest route in `App.tsx` when `?shareToken=...` is present in the browser URL.

## Known Notes
- `node_modules` is currently installed in the repo root (only 178 packages). If exFAT disk space becomes tight when adding future packages, consider moving `node_modules` into an APFS sparsebundle matching Bang On Back Office's pattern.
- Reference repositories remain outside this repo at `/Users/libanalijama/.gemini/antigravity/scratch/bang-on-references` (REA at `/Users/libanalijama/.gemini/antigravity/scratch/REA`).
