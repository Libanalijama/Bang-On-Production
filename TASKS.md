# Tasks — Bang On Post-Production Platform

## Stage 1 — Research, Environment & Documentation ✅
- [x] Inspect Apple M4 host environment, exFAT SSD constraints, installed binaries (`ffmpeg 9`, `whisper.cpp`, `llama.cpp`, `node 24`, `python 3.12`)
- [x] Inspect authentic Bang On logos & Back Office show definitions (read-only)
- [x] Audit & shallow/sparse-clone all 19 reference repositories outside main app (`/Users/libanalijama/.gemini/antigravity/scratch/bang-on-references`)
- [x] Research commercial reference apps (Frame.io, OpusClip, Iconik, Dropbox Replay, Kitsu, Metricool, Viewstats, YouTube Studio, Premiere Pro UXP)
- [x] Copy official Bang On logos into `apps/web/public/brand/`
- [x] Create all 15 persistent project documentation files (including Gamified UI/UX & Clip Factory specification)

## Stage 2 — Core Application, Database & Auth ✅
- [x] Initialize root workspace, `apps/api`, `apps/web`, `services/media-worker`, `integrations/premiere-uxp`
- [x] Write canonical 34-table migrations (SQLite & PostgreSQL) + migration runner + Bang On seed script
- [x] Implement Auth (scrypt, HTTP-only sessions, Bearer token) + 7-role backend RBAC + audit logger + SSE real-time hub
- [x] Build Core API routes (dashboard, shows, editions, seasons, episodes, deliverables, tasks, AI briefs, gamification engine, team, settings, notifications)
- [x] Build Gamified Web UI shell (Sidebar, Topbar, configurable Motion & Web Audio SFX toggles, Notification drawer, Milestone banner, Login)
- [x] Build Dashboard, Shows, Episodes + Episode Workspace (8-node Interactive Progression Map), My Tasks, Editing, Team, Settings

## Stage 3 — Footage Handover & NAS Media Management ✅
- [x] Build Footage Handover & Media Library API routes + authenticated HTTP 206 Byte-Range streaming + path-traversal guard
- [x] Build `services/media-worker` NAS folder creator, `ffprobe` indexer, SHA-256 verifier, and H.264 VideoToolbox/x264 proxy transcoder
- [x] Build Footage Handover UI (inside Episode Workspace) and Media Library page

## Stage 4 — Frame.io-Style Video Review & Version Management ✅
- [x] Build Video Versions, Comments, Replies, Annotations, Approvals, Expiring External Share Links & Premiere Marker Export APIs
- [x] Build Frame.io-style Cinema Video Review player (frame stepping, J/K/L, timecode, timeline comment pins, normalized Canvas drawing tools, side-by-side compare, Create Clip from range)
- [x] Build `integrations/premiere-uxp/` Adobe Premiere Pro UXP starter plugin

## Stage 5 — Automatic Short-Form Studio (Clip Factory) ✅
- [x] Build Python Clip Factory worker pipeline (audio extract, `whisper.cpp`/VAD transcription, show-specific highlight detection, 4-mode reframing including `split_2up` & `panel_safe`, ASS animated karaoke captions + Bang On logo overlay, VideoToolbox/x264 rendering)
- [x] Build Durable Job Queue API (atomic claim, lease crash recovery, live progress, retry, cancel)
- [x] Build Short-Form Studio / Clip Factory UI (live stage telemetry, EA FC/Valorant rating cards, dedicated Clip Editor, batch render/approve)

## Stage 6 — Content Packaging & Publishing ✅
- [x] Build Packaging, Multi-Version Thumbnails, Publishing Accounts & Calendar APIs (approved-only gate, idempotency guard, retry, manual publish workflow)
- [x] Build Packaging & Thumbnails tab + Publishing Calendar page

## Stage 7 — Analytics, Verification & Next Upgrades
- [x] Build Analytics API & page (24h/7d/30d/90d snapshots, internal Outlier Score, Performance Records, Streaks, honest null handling)
- [x] Run automated End-to-End Test Suite covering Tests 1–7 with real FFmpeg synthesis & Python worker (all 7 passing)
- [ ] Optional next upgrade: Download local `whisper.cpp` GGML model (e.g. `ggml-base.en.bin`) and point `WHISPER_MODEL_PATH` for full local Metal speech-to-text
- [ ] Optional next upgrade: Install `opencv-python` + `mediapipe` in Python 3.12 APFS venv for dynamic face-box tracking inside `active_speaker` mode
- [ ] Optional next upgrade: Connect live YouTube Data/Analytics OAuth client credentials (and TikTok/Meta Business OAuth once approved)
- [ ] Optional next upgrade: Add PostgreSQL runtime driver adapter (`pg`) when moving from local macOS SQLite to cloud Linux server
