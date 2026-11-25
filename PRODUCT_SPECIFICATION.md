# Product Specification — Bang On Post-Production Platform

## 1. Navigation & Operational Pages (12 Pages)

1. **Dashboard** — Operational command center: 12 real-time KPI cards, "Needs Your Attention" actionable queue (direct deep links), List & Kanban episode board.
2. **Shows** — Parent brands, editions, seasons, configurable deliverable templates, show-specific clipping strategies & brand presets.
3. **Episodes** — Filterable directory (List & Kanban) of all episodes across shows/editions/seasons; clicking opens the permanent **Episode Workspace** (overview, footage handover, media files, editing brief, versions, comments, short-form clips, packaging, publishing, analytics, activity log).
4. **My Tasks** — Personalised Editor & Producer workspace: assigned episodes/clips, deadlines, editing briefs (exportable for Claude/Codex/Gemini), footage paths, blockers, missing footage alerts, and unresolved review notes.
5. **Media Library** — NAS-indexed asset catalogue, storage locations, verification badges (`received` / `verified` / `backed_up`), proxy generation trigger, SHA-256 checksums, technical metadata (`ffprobe`), and search/filter by show, episode, camera angle, or type.
6. **Editing** — Active editing pipeline view across human editors and AI editing agents, status transitions, first-cut/revision submissions, Premiere Pro UXP marker export, and structured AI brief dispatch.
7. **Reviews** — Frame.io-style media review workspace: large video player, frame stepping (`←`/`→`, `,`/`.`), playback speed (`0.5x–2x`), `J/K/L` shuttle, SMPTE/HH:MM:SS.ff timecode, timeline comment markers, prev/next comment navigation, timestamp & range comments, Canvas frame drawing annotations (pen/arrow/rect/ellipse/text), threaded replies, categories/priorities, resolve/reopen workflow, version selector, side-by-side version compare, one-click **"Create Clip"** from range, and version-bound Approval Controls + Expiring External Review Links.
8. **Short-Form Studio (Clip Factory)** — Dedicated **Clip Factory** pipeline & studio workspace across all shows: visual live stage pipeline (`Audio Extract → Transcribe → Highlight Detection → Reframing → Captions → Render`) connected to real `processing_jobs` telemetry; EA FC / Valorant-inspired clip rating cards with video previews, quality score badge, duration, framing strategy, and approval status; Grid/List views, multi-filters, batch export/approval (explicitly authorised), and dedicated **Clip Editor** (trim in/out, edit transcript/captions, switch 9:16/1:1/16:9, framing strategy: `active_speaker` / `split_2up` / `panel_safe` / `manual_crop`, caption preset, logo overlay, re-render version, submit for review).
9. **Publishing Calendar** — Cross-platform schedule (Month/Week/List) for YouTube, YouTube Shorts, Instagram Reels, TikTok, Facebook Reels; enforces **approved version only** gate, duplicate prevention, OAuth account config, direct API dispatch where configured, and honest manual-publishing workflow recording export path + instructions + live URL.
10. **Analytics** — Published content performance across 24h / 7d / 30d / 90d snapshots: views, impressions, CTR, watch time, AVD, retention, engagement, revenue; comparisons by show, episode, clip, format, platform, and publish time. Unavailable metrics stay explicitly `null` ("Unavailable") — never fabricated.
11. **Team** — User management, multi-role assignment, workload summary, notification preferences.
12. **Settings** — NAS storage roots & configurable folder structure, AI/transcription provider configuration (local `whisper.cpp`, WhisperX, `llama.cpp`, OpenRouter, Anthropic, OpenAI, Gemini — with cost tracking), show branding/caption presets, social OAuth app settings, Premiere Pro UXP bridge settings, and audit log viewer.

## 2. Core Status State Machines

### Primary Episode Workflow
`footage_pending` → `footage_received` → `awaiting_assignment` → `assigned` → `editing` → `awaiting_review` → `revisions_required` → `approved` → `ready_to_publish` → `scheduled` → `published`

Exception states: `blocked`, `on_hold`, `failed`, `archived`.

### Deliverable Statuses (Independent per Deliverable)
Long-form, trailers, and thumbnails track independent statuses (`not_started`, `in_progress`, `awaiting_review`, `revisions_required`, `approved`, `ready_to_publish`, `scheduled`, `published`, `rejected`, `archived`).
**Episode readiness** is computed automatically from required template deliverables and their approvals — never a manual percentage slider.

### Short-Form Clip Statuses
`generating` → `suggested` → `awaiting_editing` → `editing` → `awaiting_review` → `revisions_required` → `approved` → `scheduled` → `published` (plus `rejected`, `failed`).

### Media Verification States
`pending` → `received` → `verified` (checksum + ffprobe confirmed) → `backed_up` (independent copy verified).

## 2B. Gamified Network Management & Progression Systems (Real Data Only)

- **Multi-Level Completion Progress:** Animated progress bars strictly calculated from required deliverables & verified approvals for every **Episode**, **Show / Edition**, and **Season** (never arbitrary manual percentages).
- **Interactive Production Progression Map:** Visual 8-stage node map on each Episode Workspace (`Handover → Media Verified → Assigned → Editing → Review → Approved → Clip Factory → Published`) where clicking any node jumps straight to that operational module.
- **Monthly Production Objectives & Daily Task Objectives:** Configurable targets (e.g., episodes approved this month, clips approved, verified handovers) plus daily personal task targets derived directly from real DB rows.
- **Production Milestones, Achievements & Quality Guardrails:** Real achievements unlocked solely on genuine events (e.g., *Clean Cut* — approved with zero critical revisions; *Vault Locked* — 100% SHA-256 verified handover; *Clip Factory Live* — first rendered & approved short-form clip; *Season Shipped* — all season episodes published). Achievements reward craft, reliability, and consistency — NEVER careless speed.
- **Publishing Consistency Streaks & Performance Records:** Computed dynamically from real `published_posts` dates and `analytics_snapshots` (top episode views, highest CTR, top clip, longest weekly publish streak); empty states display transparently without fabricated numbers.
- **Real-Time Activity Feed & Milestone Notifications:** Live SSE feed of real state transitions, job progress, and subtle animated milestone unlocks.
- **Configurable Motion & Audio:** Per-user toggles in Settings and quick header controls for **Animations** (`full` / `reduced`) and **Optional Sound Effects** (subtle Web Audio API tactical clicks/chimes, off or low-volume by default). Video Review and Clip Editor stay completely distraction-free.

## 3. Role-Based Access Control (Backend Enforced)

| Capability | Admin | Producer | Camera Crew | Editor | Reviewer | Publisher | External Collab |
| --- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| Manage users, roles, settings, integrations | Yes | No | No | No | No | No | No |
| Create/edit shows, episodes, templates | Yes | Yes | No | No | No | No | No |
| Submit/update footage handovers & media | Yes | Yes | Yes | No | No | No | No |
| Assign editors & set deadlines | Yes | Yes | No | No | No | No | No |
| Access assigned media & upload versions | Yes | Yes | No | Assigned | No | Approved | Shared only |
| Create/reply to review comments & annotations | Yes | Yes | No | Assigned | Assigned | No | Shared only |
| Mark feedback addressed | Yes | Yes | No | Assigned | No | No | No |
| Resolve/reopen comments & approve versions | Yes | Yes | No | No | No | No | No |
| Trigger AI clipping & edit clips | Yes | Yes | No | Assigned | No | No | No |
| Schedule/publish approved deliverables | Yes | Yes | No | No | No | Yes | No |
| View full analytics & audit logs | Yes | Yes | No | Limited | Limited | Yes | No |
