# Bang On Studio — Post-Production Management Platform

Unified post-production, media asset management, frame-accurate video review, automatic short-form clipping, packaging, publishing, and analytics platform built specifically for **Bang On Entertainment**.

## What This Platform Does

Begins the moment filming finishes and footage is handed over; ends after long-form episodes and short-form clips are published and tracked for performance:

1. **Footage Handover & NAS Media Management** — Structured camera/audio/graphics handover with SHA-256 verification, `ffprobe` metadata indexing, configurable NAS folder generation, and local proxy transcoding (never exposing the NAS publicly).
2. **Show, Edition, Season & Episode Operations** — Native hierarchy for `Correct Me If I'm Wrong` (Sports / Internet / Music editions), `The Game In Question`, `The Auction`, and `Louder in Court`, with configurable deliverable templates and independent deliverable approval workflows.
3. **Frame.io-Style Video Review** — Large desktop-first player with frame stepping, timecode scrubbing, timestamp and range comments, Canvas frame drawing annotations, threaded replies, immutable version stacks, side-by-side version comparison, and version-bound approvals.
4. **OpusClip-Style Short-Form Studio** — Integrated pipeline extracting audio, transcribing with word-level timestamps (`whisper.cpp` / WhisperX / configurable APIs), detecting highlights using show-specific strategies, reframing (9:16, 1:1, 16:9 with active-speaker / 2-up split / multi-person panel safe fallback), burning animated branded captions via FFmpeg + ASS, and opening every clip in a dedicated Clip Editor before approval.
5. **Multimodal Video-Watching AI SEO, Packaging, Publishing & Analytics** — Local multimodal vision + transcript AI SEO (`Qwen2.5-VL-7B-Instruct` via `llama.cpp` + `whisper.cpp` + live `yt-dlp` YouTube niche benchmarking) that watches keyframes across the video and generates YouTube titles, descriptions, clean chapters, hashtags, and multi-word keywords, alongside thumbnail versioning, cross-platform scheduling (YouTube, YouTube Shorts, Instagram Reels, TikTok, Facebook Reels), and 24h / 7d / 30d / 90d analytics snapshots.
6. **AI Editing Agent & Premiere Pro UXP Support** — Structured editing briefs for Claude Code / Codex / Gemini plus an official Adobe Premiere Pro UXP panel starter for timeline marker sync and bin imports.

## Quick Start (Local Development)

Prerequisites: **Node.js 24+**, **Python 3.12+**, **FFmpeg 7+** (`ffmpeg` and `ffprobe` on `PATH`).

```bash
# Install dependencies (see DEPLOYMENT.md for exFAT / APFS cache setup)
npm install

# Run database migrations & seed initial Bang On shows/users (dev/test)
npm run db:migrate
npm run db:seed

# Start API + Web UI + Local Media Worker
npm run dev

# Build & install native macOS Desktop App (/Applications/Bang On Studio.app)
npm run desktop:build:mac
```

- **Desktop App (macOS):** `/Applications/Bang On Studio.app` (auto-starts local API + AI Clip Factory worker; also supports connecting to a future studio NAS/server via `Studio → Connection Settings`)
- **Web App / PWA:** `http://localhost:5173` (or built server on `http://localhost:4000` with "Install App / Add to Dock" support)
- **API:** `http://localhost:4000/api`

## Persistent Documentation Map

| File | Purpose |
| --- | --- |
| [AGENTS.md](AGENTS.md) | Operating rules and resumption checklist for Claude Code, Codex, and Gemini |
| [PROJECT_CONTEXT.md](PROJECT_CONTEXT.md) | Bang On Entertainment business context, shows, team roles, scope boundaries |
| [PRODUCT_SPECIFICATION.md](PRODUCT_SPECIFICATION.md) | Complete feature requirements, status state machines, and RBAC rules |
| [RESEARCH_REPORT.md](RESEARCH_REPORT.md) | Comparative analysis of Frame.io, OpusClip, Iconik, Kitsu, Metricool, Viewstats, YouTube Studio, Premiere Pro |
| [REFERENCE_REPOSITORIES.md](REFERENCE_REPOSITORIES.md) | Audit of all 19 open-source reference repositories, licences, and adoption decisions |
| [ARCHITECTURE.md](ARCHITECTURE.md) | System architecture, NAS worker security model, media/AI pipeline, and integration boundaries |
| [DATABASE_SCHEMA.md](DATABASE_SCHEMA.md) | Relational schema (34 entities), PostgreSQL & SQLite parity, indexes, and audit guarantees |
| [DESIGN_SYSTEM.md](DESIGN_SYSTEM.md) | Dark-first studio visual system, typography, keyboard shortcuts, and authentic Bang On brand assets |
| [DEVELOPMENT_ROADMAP.md](DEVELOPMENT_ROADMAP.md) | Staged delivery roadmap (Stages 1–7) and acceptance criteria |
| [TASKS.md](TASKS.md) | Live task board tracking completed, active, and remaining work |
| [TESTING.md](TESTING.md) | End-to-end verification matrix (Tests 1–6) and executed results |
| [DEPLOYMENT.md](DEPLOYMENT.md) | Local macOS M4 setup, exFAT SSD notes, NAS worker deployment, and cloud PostgreSQL migration |
| [CHANGELOG.md](CHANGELOG.md) | Dated log of implemented modules and schema changes |
| [HANDOVER.md](HANDOVER.md) | Current session state, next concrete actions, and known risks for seamless agent handover |
