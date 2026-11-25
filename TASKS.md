# Tasks — Bang On Post-Production Platform

## Stage 1 — Research, Environment & Documentation
- [x] Inspect Apple M4 host environment, exFAT SSD constraints, installed binaries (`ffmpeg 9`, `whisper.cpp`, `llama.cpp`, `node 24`, `python 3.12`)
- [x] Inspect authentic Bang On logos & Back Office show definitions (read-only)
- [x] Audit & shallow/sparse-clone all 19 reference repositories outside main app (`/Users/libanalijama/.gemini/antigravity/scratch/bang-on-references`)
- [x] Research commercial reference apps (Frame.io, OpusClip, Iconik, Dropbox Replay, Kitsu, Metricool, Viewstats, YouTube Studio, Premiere Pro UXP)
- [x] Copy official Bang On logos into `apps/web/public/brand/`
- [x] Create all 15 persistent project documentation files (including Gamified UI/UX specification)

## Stage 2 — Core Application, Database & Auth
- [ ] Initialize root workspace, `apps/api`, `apps/web`, `services/media-worker`, `integrations/premiere-uxp`
- [ ] Write canonical 34-table migrations (SQLite & PostgreSQL) + migration runner + Bang On seed script
- [ ] Implement Auth (scrypt, HTTP-only sessions, Bearer token) + 7-role RBAC middleware + audit logger + SSE event hub
- [ ] Build Core API routes (shows, editions, seasons, episodes, deliverables, tasks, AI briefs, gamification engine, team, settings, notifications)
- [ ] Build Gamified Web UI shell (Sidebar, Topbar, Sound/Motion toggles, Notification drawer, Auth Login)
- [ ] Build Dashboard, Shows, Episodes + Episode Workspace (8-node Progression Map), My Tasks, Editing, Team, Settings

## Stage 3 — Footage Handover & NAS Media Management
- [ ] Build Footage Handover & Media Library API routes + authenticated HTTP 206 Byte-Range streaming
- [ ] Build `services/media-worker` NAS folder creator, `ffprobe` indexer, SHA-256 verifier, and H.264 VideoToolbox/x264 proxy transcoder
- [ ] Build Footage Handover UI (inside Episode Workspace) and Media Library page

## Stage 4 — Frame.io-Style Video Review & Version Management
- [ ] Build Video Versions, Comments, Replies, Annotations, Approvals, External Share Links & Premiere Marker Export APIs
- [ ] Build Frame.io-style Cinema Video Review player (frame stepping, J/K/L, timecode, timeline comment pins, Canvas drawing tools, side-by-side compare, Create Clip from range)
- [ ] Build `integrations/premiere-uxp/` Adobe Premiere Pro UXP starter plugin

## Stage 5 — Automatic Short-Form Studio (Clip Factory)
- [ ] Build Python Clip Factory worker pipeline (audio extract, `whisper.cpp`/WhisperX/VAD transcription, show-specific highlight detection, OpenCV/FFmpeg multi-mode reframing for 2-person & 7-person panel shows, ASS animated karaoke captions, VideoToolbox/x264 rendering)
- [ ] Build Durable Job Queue API (claim, heartbeat/lease recovery, progress, retry, cancel)
- [ ] Build Short-Form Studio / Clip Factory UI (live stage visualizer, EA FC/Valorant rating cards, dedicated Clip Editor, batch export/approval)

## Stage 6 — Content Packaging & Publishing
- [ ] Build Packaging, Multi-Version Thumbnails, Publishing Accounts & Calendar APIs (approved-only gate, idempotency, retry, manual publish workflow)
- [ ] Build Packaging tab/modal & Publishing Calendar page

## Stage 7 — Analytics & End-to-End Verification
- [ ] Build Analytics API & page (24h/7d/30d/90d snapshots, show/episode/clip/platform comparisons, outlier score, records, streaks)
- [ ] Run automated End-to-End Test Suite covering Tests 1–6 (including real FFmpeg media proxy + 2-person & 7-person panel Clip Factory renders + failure recovery + RBAC enforcement)
- [ ] Verify Web UI live build & update `TESTING.md`, `CHANGELOG.md`, `HANDOVER.md`
