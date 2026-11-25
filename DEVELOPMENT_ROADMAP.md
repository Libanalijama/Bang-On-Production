# Development Roadmap & Acceptance Criteria

Incremental delivery preserving the full post-production vision across 7 stages.

## Stage 1 — Research & Architecture ✅
- Inspect local M4 environment, exFAT SSD constraints, Back Office schema, brand logos, and REA.
- Verify & shallow-clone 19 reference repositories; audit licenses (avoid GPL/AGPL contamination and Remotion commercial lock-in).
- Research Frame.io, OpusClip, Iconik, Dropbox Replay, Kitsu, Metricool, Viewstats, YouTube Studio, and Premiere Pro UXP.
- Deliver 15 persistent documentation files, 34-table schema, and gamified design system.

## Stage 2 — Core Application & Gamified Command Center
- **Deliverables:** Fastify + TypeScript API, SQLite (`node:sqlite`) + PostgreSQL migrations, Argon2/scrypt auth, 7-role RBAC enforced on every endpoint, seed data for Bang On shows/editions/team, React 19 + Vite + Tailwind v4 studio UI.
- **Pages:** Dashboard (12 real KPIs, Needs Your Attention, Objectives, Streaks, Achievements, Activity Feed, Kanban/List), Shows & Editions (with configurable deliverable templates), Episodes + Episode Workspace (Interactive 8-node Progression Map), My Tasks, Editing (with AI Agent brief export), Team, Settings.
- **Acceptance:** Login/logout, backend RBAC denial tests, create show/episode/task, transition statuses, verify real computed episode/show/season progress & milestone unlocks.

## Stage 3 — Footage Handover & NAS Media Management
- **Deliverables:** Footage Handover workflow (`received` → `verified` → `backed_up`), configurable NAS episode folder generator (`01 Raw Footage`..`09 Transcripts`), Python `media-worker` with `ffprobe` metadata extraction, streaming SHA-256 verification, H.264 VideoToolbox/x264 proxy transcoding, thumbnail extraction, Media Library search/filter, authenticated HTTP 206 Byte-Range streaming.
- **Acceptance (Test 4):** Index real video files, verify SHA-256 & technical metadata, generate playable proxy, associate with episode, confirm unauthorised users are blocked from media stream.

## Stage 4 — Frame.io-Style Video Review & Version Management
- **Deliverables:** Cinema review player (play/pause, speed, frame-step, timecode, `J/K/L`, timeline comment pins, prev/next navigation), timestamp/range/general comments, Canvas frame drawing annotations (pen/arrow/rect/ellipse/text, normalized coords), replies, categories, priorities, editor "Addressed" → producer "Resolve/Reopen", immutable version stacks, side-by-side version compare, version-bound approvals, expiring external review share links, one-click "Create Clip" from timestamp range, Premiere Pro UXP starter plugin & marker export.
- **Acceptance (Test 3):** Create timestamp + range comments, frame annotation, replies; upload V2 without overwriting V1; verify V1 comments stay on V1; approve V2; confirm uploading V3 resets approval eligibility.

## Stage 5 — Automatic Short-Form Studio (Clip Factory)
- **Deliverables:** End-to-end Python/FFmpeg Clip Factory worker + Short-Form Studio UI:
  - Audio extraction + real transcription (`whisper.cpp` / WhisperX / configurable API / VAD fallback)
  - Show-specific highlight scoring (configurable LLM providers + offline acoustic/transcript scorer)
  - Automatic reframing (9:16, 1:1, 16:9; `active_speaker`, `split_2up`, `panel_safe`, `manual_crop` via OpenCV/FFmpeg smoothed crop paths)
  - Branded animated ASS karaoke captions + custom dictionary + Bang On logo overlay
  - Live stage pipeline tracker (`processing_jobs` with lease crash recovery, retry, cancel)
  - Dedicated Clip Editor (trim, captions, aspect ratio, framing, preset, re-render, submit for approval)
  - Independent clip status/approval workflow + batch export/approval
- **Acceptance (Test 2):** Process a 2-presenter test video AND a multi-person panel test video through real FFmpeg/Python worker → transcript → highlights → reframed captioned 9:16 MP4 files → submit & approve clips.

## Stage 6 — Content Packaging & Publishing
- **Deliverables:** Packaging workspace (title, alt titles, description, hashtags, keywords, optional AI suggestions without overwriting approved fields), multi-version thumbnail comparison & approval, Publishing Calendar (YouTube, YouTube Shorts, Instagram Reels, TikTok, Facebook Reels), strict approved-version-only gate, duplicate prevention (`idempotency_key`), retry logic, OAuth provider adapter architecture + honest Manual Publishing workflow (export pack + live URL capture).
- **Acceptance (Test 1):** Complete episode from creation → handover → edit → V1 feedback → V2 approval → packaging → approved-only publish → recorded live post URL.

## Stage 7 — Analytics, Failure Handling & End-to-End Verification
- **Deliverables:** Analytics page with 24h/7d/30d/90d snapshots, show/episode/clip/format/platform comparisons, internal Outlier Score, Performance Records, Publishing Consistency Streaks, honest null-handling for unavailable metrics, structured `estimated_revenue_pence`.
- **Acceptance (Tests 5 & 6):** Verify missing files, interrupted worker lease recovery, failed render error states, unavailable AI provider graceful fallback, failed publish retry, and strict RBAC enforcement across all 7 roles.
