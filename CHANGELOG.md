# Changelog

All notable changes to the Bang On Post-Production Management Platform are documented here.

## [0.10.0] — 2026-11-26

### Native macOS Desktop App (`Bang On Studio.app`) & Installable PWA
- **Standalone Electron Desktop Application (`apps/desktop/`, `scripts/build-mac-app.sh`):**
  - Packaged Bang On Studio as a native Apple Silicon macOS desktop app (`/Applications/Bang On Studio.app`, `com.bangon.studio`) with a custom Bang On Entertainment dark graphite + red power-emblem `.icns` icon.
  - Auto-manages the local Fastify API server (`http://127.0.0.1:4000`) and Python AI Clip Factory / Whisper worker on launch (with full Homebrew/Node `PATH` enrichment so FFmpeg, Whisper, `llama-mtmd-cli` Qwen2.5-VL SEO, and `yt-dlp` work natively from Finder/Dock/Spotlight) and stops managed child services cleanly on Quit (`Cmd+Q`).
  - Added a Graphite Broadcast splash/recovery screen (`splash.html`), a native macOS `Studio` menu bar (`Open Media / NAS Folder`, `Open AI Renders Folder`, `Open Desktop Logs`, `Restart Local Services`, `Connection Settings`), persistent window bounds, native download notifications, and built-in **Local Mac / Remote NAS Server** switcher (`settings.html`) ready for future NAS deployment.
  - Added `npm run desktop:build:mac` using APFS staging (`~/.bangon-postprod-runtime/desktop-build`) to build, ad-hoc sign, and install `/Applications/Bang On Studio.app` cleanly without bloating exFAT storage.
- **Installable Studio PWA (`apps/web/public/manifest.webmanifest`, `apps/web/public/icons/`, `apps/web/index.html`):**
  - Added web app manifest, theme color (`#141415`), Apple touch icon, favicon, and 192px/512px icons so editors and team members can also install Bang On Studio via Chrome/Safari "Install App / Add to Dock".

## [0.9.0] — 2026-11-26

### Multimodal Video-Watching AI SEO (Qwen2.5-VL + Live YouTube Research) & Flexible Camera/Source Picker
- **Real Multimodal Video-Watching & YouTube-Researched SEO (`apps/api/src/lib/videoSeo.ts`, `apps/api/src/routes/integrations.ts`, `EpisodeWorkspacePage.tsx`):**
  - Replaced rule-based regex title templates with a full local multimodal video-understanding pipeline powered by **`ggml-org/llama.cpp` (`llama-mtmd-cli`)** + **`Qwen2.5-VL-7B-Instruct` (`Q4_K_M` + `mmproj` on Apple Silicon Metal GPU)** and live YouTube competitor research via **`yt-dlp`**.
  - When clicking **Generate SEO**, the engine extracts **8 keyframes across the full video arc** via FFmpeg so the AI literally *watches* the scenes/locations/people, combines them with the Whisper spoken transcript digest, benchmarks **live top-viewed YouTube titles** in the video's exact niche, and enforces strict JSON schema output for high-CTR titles, 3 distinct viral angles, a natural hook-first description, clean 2–5 word YouTube chapters, hashtags, and keywords.
  - Displays what the AI visually saw (`Seen in video: ...`) and a collapsible list of the top YouTube videos researched directly inside `05 Packaging`.
- **Flexible "Choose / Custom" Camera & Source Selector (`apps/web/src/pages/EpisodeWorkspacePage.tsx`):**
  - Removed the pre-filled `CAM-A` default in `02 Footage` → `Upload raw footage`; replaced with a `Choose...` dropdown offering standard studio presets (`CAM-A`, `CAM-B`, `CAM-C`, `Wide`, `Close-up`, `Host`, `Guest`, `Lav mic / audio`, `Screen recording`, `B-roll`) plus a **`Custom (write your own)...`** inline input mode.

## [0.8.0] — 2026-11-26

### Strict Video-Only AI SEO, Auto Editor Task Sync, Open Pipeline UX & Editor Status Lock
- **Strict Video-Only AI SEO & Fixed On-Demand Whisper Transcription (`apps/api/src/routes/integrations.ts`, `EpisodeWorkspacePage.tsx`):**
  - Fixed the `storage_locations` SQL query bug (`no such column: is_primary`) that silently prevented on-demand Whisper Metal transcription from running on newly uploaded videos before Clip Factory ran.
  - Matched transcripts strictly to the episode's active `media_asset_id` (ignoring non-speech `ffmpeg_vad_fallback` rows) and increased transcription timeout for long-form episodes.
  - Completely removed the episode-title/notes fallback — `POST /api/deliverables/:id/packaging/ai-generate` now generates SEO exclusively from the video's actual spoken speech and cleanly returns HTTP `422` if no spoken video is present.
- **Automatic Editor Task Sync & Live Status Telemetry (`apps/api/src/lib/tasks.ts`, `production.ts`, `media.ts`, `review.ts`, `TasksAndEditingPages.tsx`):**
  - Assigning an editor, uploading/verifying raw footage, submitting a cut, requesting revisions, or approving a cut now automatically creates and keeps the editor's task in sync (with live notifications when raw footage is ready).
  - Enriched `GET /api/tasks` and **My tasks** with live episode status, raw footage count, verification state, cut count, open revision note count, and progress %.
- **Clear "Open pipeline" Flow & Strict Editor Status Lock (`TasksAndEditingPages.tsx`, `EpisodeWorkspacePage.tsx`, `production.ts`, `media.ts`):**
  - Replaced the awkward split buttons on **Editing** with a clear **`Open pipeline →`** primary button and ensured assigned editors always see all of their active assigned episodes.
  - Locked Episode `Status` (and producer editing instructions) read-only for editors on both UI and backend RBAC (`403` if an editor tries to change episode status back to `footage_pending` or `awaiting_assignment`).
  - Added authenticated `?download=1` (`Content-Disposition: attachment`) download support on raw footage files inside `02 Footage`.

## [0.7.0] — 2026-11-26

### Unslop Graphite Broadcast Studio Redesign
- **Design System & Typography (`apps/web/index.html`, `apps/web/src/styles.css`, `apps/web/src/lib/api.ts`):**
  - Applied the [`unslop`](https://github.com/heydamir/unslop) design methodology by Damir Sokolovsky (`@heydamir`, CC BY 4.0) to transform Bang On Studio into a quiet, exact London broadcast grading & edit suite.
  - Replaced Inter/Space Grotesk/JetBrains Mono with **`Geist` (400/500/600) + `Geist Mono`**, sentence-case headings, weight discipline (`400–500`), and `tabular-nums` on every timecode, KPI, and score.
  - Replaced deep navy `#080C15` / cyan-glow surfaces with a neutral **Dark Graphite hardware ramp** (`#0F0F10` recessed obsidian rail/wells, `#141415` canvas, `#19191B` elevated cards, `#232325` raised controls, `rgba(237,237,237,0.08)` hairlines), warm off-white primary buttons (`.btn-primary`: `#EDEDED` / `#0F0F10`), and **Bang On Crimson (`#E5484D`)** reserved for the live broadcast tally dot and draggable NLE/Reviews playhead.
  - Eliminated all AI-slop tells across the entire UI: zero neon glows, zero violet-to-cyan gradients, zero `Sparkles`/`Wand2` icons, zero thick colored top/left card stripes, zero uppercase tracked kicker tags, zero bouncing/shimmering progress bars, and one crisp easing curve (`cubic-bezier(0.22, 1, 0.36, 1)`).
- **Dashboard Hero Moments (`apps/web/src/pages/DashboardPage.tsx`):**
  - Added a live SVG **Show Readiness Curve Chart** (`ShowReadinessChart`) colored strictly by each Bang On show's real brand color over a quiet graphite grid with interactive show toggles, plus a tactile anodized **Studio Rank Pass** (`StudioRankPass`) with Personal / Studio switcher and real verified XP ledger.
  - Rebuilt all 5 role-specific dashboards (Producer, Editor, Camera Crew, Publisher, Reviewer) with calm `28px` weight-500 headers and pure-number stat cards.
- **Navigation Shell, Login, Onboarding & Controls (`AppShell.tsx`, `LoginScreen.tsx`, `Select.tsx`, `OnboardingTour.tsx`, `App.tsx`):**
  - Redesigned the `256px` `#0F0F10` navigation rail with uniform `36px` rows, `.nav-active` raised graphite selection with inset top hairline, `16px` `stroke-1.5` muted icons, and crimson live tally breadcrumb bar.
- **Full-Suite Workspace Harmonization (`EpisodeWorkspacePage.tsx`, `ShortFormStudioPage.tsx`, `ClipTimelineEditor.tsx`, `ReviewsPage.tsx`, `ShowsPage.tsx`, `EpisodesPage.tsx`, `PublishingPage.tsx`, `AnalyticsPage.tsx`, `MediaLibraryPage.tsx`, `TasksAndEditingPages.tsx`, `TeamAndSettingsPages.tsx`):**
  - Unified the NLE Clip Timeline Editor and Frame.io Reviews player around obsidian `#0F0F10` video wells and the Bang On Crimson `#E5484D` smooth draggable playhead, harmonized all 11 studio pages and modals to the Graphite system, and preserved 100% of existing workflows, APIs, and local studio data.

## [0.6.0] — 2026-11-26

### Pro NLE Clip Timeline Editor, Global Back/Forward Navigation, Video-Grounded AI SEO & Studio UX Polish
- **Pro Multi-Track NLE Clip Timeline Editor (`apps/web/src/components/ClipTimelineEditor.tsx`):**
  - Replaced click-only scrubbing with **60fps smooth draggable blue playhead** (`pointermove` capture across ruler, handle, and track area with live scrubbing timecode pill and magnetic snapping).
  - Rebuilt the bottom timeline into a true pixel-scaled, **zoomable & horizontally scrollable NLE** (`Fit`, zoom slider, `⌘/Alt + scroll`) with sticky track headers (`V2 B-Roll`, `T1 Captions`, `V1 Video`, `A1 Music`), real **Web Audio waveform** visualization, sleek `✂` cut-seam badges where filler was skipped, and **draggable left/right trim handles** on every clip beat, hook, caption, and B-roll overlay.
  - Added real NLE actions: **`Split (S)`** at playhead, **`Delete (Backspace)`**, **`Undo / Redo (⌘Z / ⌘⇧Z)`**, frame step (`←`/`→`), speed (`0.5x–2x`), and accurate multi-beat caption mapping so caption bars never overlap or spill off-screen.
- **Global Back & Forward History Navigation (`apps/web/src/App.tsx`, `apps/web/src/components/AppShell.tsx`):**
  - Added a studio-wide navigation history stack synced with browser Back/Forward gestures and a clean **`← Back · <Previous Page>`** + **`→`** bar with current page breadcrumb at the top-left of every page.
  - Wired notification bell items to navigate directly to the linked episode, review, or clip on click.
- **Real Video-Transcript AI SEO Generator (`apps/api/src/routes/integrations.ts`, `apps/web/src/pages/EpisodeWorkspacePage.tsx`):**
  - `POST /api/deliverables/:id/packaging/ai-generate` now reads the episode's actual spoken transcript — and automatically runs local **Whisper Metal transcription on demand** if a video has been uploaded without a transcript yet — generating grounded titles, real spoken key takeaways, real video-length timestamped YouTube chapters, real content hashtags, and a transparent grounding badge + **Copy All** button.
- **Practical Full-App UX Polish (`ReviewsPage.tsx`, `MediaLibraryPage.tsx`, `TasksAndEditingPages.tsx`, `TeamAndSettingsPages.tsx`):**
  - Upgraded the Frame.io Reviews player scrubber to **smooth pointer-drag playhead scrubbing** with a visible draggable thumb.
  - Cleaned up technical jargon across Media Library, My Tasks, Editing, and Settings (removing raw NAS path clutter from task rows, showing `"Local Whisper Metal + Face Track"` instead of `"Offline Heuristic"`, tucking raw storage folder templates under Admin Advanced, and adding safe media unlink inside Media Library).

## [0.5.0] — 2026-11-26

### Smart Story Jump-Cut AI Clipping, Role-Tailored Workspaces, Personal XP Leveling & Clean Handover/Cuts Flow
- **Bulk Delete Clips (`apps/api/src/routes/clips.ts`, `apps/web/src/pages/ShortFormStudioPage.tsx`):** Added `Select All / Clear Selection` and a red **`Delete (N)`** batch action to Clip Factory (`POST /api/clips/batch-action` with `action: 'delete'`), safely skipping any clip tied to a scheduled/published post.
- **Cleaner Footage Handover & Separated Final Cuts (`apps/web/src/pages/EpisodeWorkspacePage.tsx`):**
  - Removed `Init Folders` / storage path clutter and manual `Camera Angles` / `Audio Tracks` steppers from `02 Footage` (counts are now auto-derived silently behind the scenes).
  - Restricted `02 Footage` strictly to raw production files (`Raw Footage`, `Raw Audio`, `Screen Recording`, `Graphics / Assets`) — rendered clips, thumbnails, and edit exports no longer pollute the Footage Handover file list or badge count.
  - Added a direct 1-step **Upload & Submit New Cut** drag-and-drop uploader directly inside `03 Cuts & Review` (`master_export` + Review Version creation in one click).
- **Fixed Double Captions & Background Audio Bleed (`ClipTimelineEditor.tsx`, `ShortFormStudioPage.tsx`):**
  - Live HTML captions/B-roll preview overlays now render ONLY in `Raw Source` preview mode — never doubled on top of already burned-in `Rendered Output` captions.
  - Clicking `Edit Timeline` immediately pauses every playing clip card `<video>` on the Clip Factory page so no background audio bleeds behind the editor.
- **Multi-Segment Smart Jump-Cut / Story Assembly AI Clipping (`services/media-worker/worker.py`, `ClipTimelineEditor.tsx`):**
  - AI Clip Factory now scans wider story arcs (up to ~82s), detects and skips boring middle filler/tangents, and stitches Setup → Core → Payoff beats (`timeline_config.segments`) seamlessly via multi-segment FFmpeg `concat` + beat-synced Pillow RGBA karaoke captions (with Cold-Open Hook at `0:00`).
  - Added full **Story Beats** editing directly inside the Clip Timeline Editor (toggle beats on/off, adjust In/Out per beat, add a cut, or grab another spoken moment from the episode transcript).
- **Role-Tailored Workspaces & Real-Data Personal XP Leveling (`gamification.ts`, `production.ts`, `AppShell.tsx`, `DashboardPage.tsx`, `LoginScreen.tsx`):**
  - Every role (`Admin/Producer`, `Editor`, `Camera Crew`, `Publisher`, `Reviewer`) now gets an uncluttered, role-filtered sidebar and dedicated dashboard showing only what matters to their job.
  - Added a real-data XP & Leveling progression system (`computeUserLevelProfile` & `computeStudioLevel`) with role-specific rank titles (`Camera Operator`, `Senior Editor`, `Distribution Lead`, `Network Director`, etc.) and an expandable **"How XP was earned"** breakdown backed 100% by real verified database completions.

## [0.4.0] — 2026-11-25

### Major AI Clipping, Timeline Studio & Creator UX Overhaul (Full 9-Page Feedback Release)
- **Real Apple Silicon Whisper Metal Transcription & Zero Preloaded Captions (`services/media-worker/worker.py`):** Installed `ggml-base.en.bin` (`whisper-cli` Metal GPU) with real BPE subword-to-word timestamp merging and sentence segmentation. Captions and titles are now 100% derived from the video's actual spoken words — never preloaded from show tags or fabricated.
- **Psychology-Driven, Quality-Gated, Hook-First AI Clipping (`services/media-worker/worker.py`, `apps/api/src/routes/clips.ts`):**
  - Removed forced clip quotas (`Clips/Ep` and arbitrary clip counts). Clip Factory now scores every natural, sentence-aligned moment (15s–55s variable duration) across 5 retention pillars (Hook Psychology, Vocal Energy Dynamics, Story Arc/Payoff, Pacing/WPM, Visual Motion) and outputs ONLY clips clearing the quality bar (`Strict`, `Balanced`, `More Options`).
  - Automatic **Cold-Open Hook Tease**: scans the middle/climax of each clip for the punchiest 2.2s–4.5s line and automatically splices it at `0:00` before the main build-up when it outscores the natural start.
- **Real OpenCV YuNet Face-Tracked 9:16 Vertical Reframing:** Installed OpenCV 5.1 + YuNet (`face_detection_yunet_2023mar.onnx`) in `~/.bangon-postprod-runtime/venv`. Auto-framing now detects speaker faces and outputs true full-screen 9:16 vertical video smoothly tracking the speaker (no horizontal letterboxing on solo/talking-head videos!), 2-up vertical split for dual presenters, or panel-safe only for true wide group shots.
- **Full-Screen Multi-Track Clip Studio Timeline Editor (`apps/web/src/components/ClipTimelineEditor.tsx`):** Replaced the cramped modal with a full timeline editing suite featuring live 9:16 monitor + safe zones + live caption/B-roll preview, **Track 1 (Cold-Open Hook + Main Video trim)**, **Track 2 (Toggleable & styled word-level Captions)**, **Track 3 (Upload/place custom B-Roll images & videos)**, and **Track 4 (Upload/mix Background Music with volume control)** — all rendered natively via FFmpeg.
- **Customizable Shows & Show-Filtered Episodes (`ShowsPage.tsx`, `EpisodesPage.tsx`, `apps/api/src/routes/production.ts`):** Removed rigid `LF / Clips / Thumbs` template quota badges; added Show **Customize** modal supporting name, code, description, brand color swatches, **custom Show Logo upload** (`POST /api/shows/:id/logo`), default framing, and delete show. Clicking **View Episodes** now filters Episodes strictly to that show.
- **Unified Single-Rail Episode Workspace (`EpisodeWorkspacePage.tsx`):** Eliminated the duplicate top 8-step bar + bottom 7-tab row; replaced with one unified 6-stage rail (`01 Overview` → `02 Footage` → `03 Cuts & Review` → `04 Clips` → `05 Packaging` → `06 Publishing`) and moved `Copy Brief for Editor / AI` cleanly inside Overview with a plain-English explanation.
- **Interactive Non-Blurred Spotlight Onboarding Tour (`OnboardingTour.tsx`, `AppShell.tsx`):** Replaced blurry centered modal cards with a real click-locked spotlight walkthrough that highlights the exact sidebar buttons to press, blocks clicks elsewhere (while keeping `Skip Tour` and `×`), and advances automatically as you navigate.

## [0.3.1] — 2026-11-25

### Fixed & Polished (Handover Flow, Transparent Dark Logo, Channel Connections & Native Input Audit)
- **Authentic Dark-Mode Transparent Bang On Logo (`apps/web/public/brand/bang-on-logo-dark.png`):** Tightly cropped the official white-letters + red power-button Bang On logo on a clean 100% transparent background, removing the white rectangle from the sidebar (`AppShell.tsx`), login screen (`LoginScreen.tsx`), and show cards (`seed.ts`).
- **Streamlined Footage Handover UX (`EpisodeWorkspacePage.tsx`, `apps/api/src/routes/media.ts`, `apps/api/src/routes/integrations.ts`):**
  - Replaced the 3-button handover flow (`Save Draft` / `Confirm Handover` / `Verify Checksums`) with one clear **`Complete & Verify Handover`** primary action (disabled until at least one footage file is attached) plus a quiet `Save Notes` secondary action.
  - Upgraded **Add Media** with **drag-and-drop multi-file upload**, automatic NAS folder creation on first upload, clear field labels, an expandable `"Link existing NAS file"` path input, and an inline list of attached files with safe **`DELETE /api/media/:id`** unlink (never deletes original files on disk).
  - Replaced misleading hardcoded `3` / `4` counts with `0`-default / auto-detected stepper counters (`−` / `+`), replaced the native white checkbox with a sleek dark custom toggle switch, gated `Generate Clips` when 0 videos exist, added a header completion bar + `"Next"` stage indicator, and made all success/error banners dismissible (`×`).
- **Simplified Connect Social Channels Modal (`PublishingPage.tsx`):** Replaced raw developer API textboxes with clean one-click **YouTube**, **Instagram Reels**, and **TikTok** channel cards and tucked one-time Client ID/Secret fields into a collapsible **"Admin Developer Setup"** drawer with a one-click Copy Redirect URI button.
- **Zero Native White Dropdowns or Checkboxes App-Wide:** Replaced the final 8 native `<select>` elements in `ShowsPage.tsx` and `TasksAndEditingPages.tsx` with `<Select>`, replaced the Clip Factory card checkbox with a custom dark check button, and added `color-scheme: dark` + hidden native number spinners in `styles.css`.

## [0.3.0] — 2026-11-25

### Changed & Added (UX Simplification + Creator Feedback Iteration)
- **Custom Dark Studio Dropdowns (`apps/web/src/components/Select.tsx`):** Replaced native OS white `<select>` menus across Reviews, Episodes, Episode Workspace, Clip Factory, Media Library, Publishing, and Analytics with animated dark-navy popovers (no checkmarks, clean active highlight, zero text clipping, automatic upward flip near viewport bottom).
- **Minimal, Breathable UI Overhaul:** Stripped verbose helper text across the app; replaced the cluttered 63-pill Team grid with clean active-role chips + Edit Roles & Add Member modals; simplified Dashboard to 4 headline cards with expandable 12-metric drawer; moved Create Episode, Generate Clips, and Schedule Release into clean modals; grouped sidebar cleanly.
- **Reviews Player Upgrades (`ReviewsPage.tsx`):** Replaced verbose annotation text with a minimal `✎ Drawing` pill; added a `Clear` In/Out button beside `In` / `Out`; auto-resets comment type back to `Timestamp` (`@ time`) after posting or resuming/scrubbing playback; added Delete Comment and Undo Approval controls.
- **AI SEO Packaging Generator (`POST /api/deliverables/:id/packaging/ai-generate`):** One-click generation of primary title, 3 clickable alternative titles, structured description, keywords, and hashtags (thumbnails stay human-uploaded with a new 1-click direct upload right inside Packaging).
- **Undo / Delete Everywhere Practical:** Added `DELETE /api/publishing/:id` (undo scheduled or published post and restore `approved` status), `DELETE /api/comments/:id`, `POST /api/versions/:id/revoke-approval`, `DELETE /api/clips/:id`, `DELETE /api/tasks/:id`, `DELETE /api/thumbnails/:id`, `DELETE /api/episodes/:id` (archive), and `DELETE /api/team/users/:id`.
- **Real Social Platform OAuth & API Connectors (`apps/api/src/routes/integrations.ts`):** Added in-app Connect Channels modal for YouTube Data/Analytics OAuth 2.0 (with real resumable scheduled uploads & live `POST /api/analytics/sync`), Instagram Reels Graph API token setup, and TikTok Content Posting API credentials.
- **Interactive First-Time Onboarding Walkthrough (`apps/web/src/components/OnboardingTour.tsx`):** 6-step guided tour shown automatically on first visit and replayable anytime via the top-bar `Tour` button.

## [0.2.0] — 2026-11-25

### Added
- **Full Backend API (`apps/api`):** Node 24 + TypeScript + Fastify server with canonical 34-table SQLite (`node:sqlite`) & PostgreSQL 16 migrations, scrypt session/Bearer auth, backend-enforced 7-role RBAC, SSE live event hub, durable job queue with lease crash recovery, authenticated HTTP 206 Byte-Range media streaming, Frame.io review/annotations/version stack/expiring share link APIs, Premiere Pro UXP marker JSON export, Clip Factory orchestration, packaging/thumbnail versioning, approved-only publishing calendar with idempotency, analytics snapshots, and real-data gamification engine.
- **Local / NAS Media & Clip Factory Worker (`services/media-worker/worker.py`):** Outbound-authenticated Python + FFmpeg worker supporting Apple Silicon VideoToolbox hardware encoding (with automatic `libx264` CPU fallback), proxy transcoding, `whisper.cpp` Metal / VAD transcription, show-specific multimodal highlight scoring, 4-mode reframing (`active_speaker`, `split_2up`, `panel_safe`, `manual_crop`), and zero-royalty ASS karaoke captions + official Bang On logo overlay.
- **Gamified Studio Web Application (`apps/web`):** React 19 + Vite 6 + Tailwind v4 desktop-first dark-navy/charcoal studio across all 12 navigation pages (`Dashboard`, `Shows`, `Episodes` + permanent `EpisodeWorkspace` with 8-node Interactive Progression Map, `My Tasks`, `Media Library`, `Editing`, Frame.io-style `Reviews` with Canvas drawing & side-by-side version compare, `Short-Form Studio / Clip Factory` with live pipeline telemetry & Clip Editor, `Publishing Calendar`, `Analytics`, `Team`, `Settings`) plus configurable animations & Web Audio tactical SFX.
- **Adobe Premiere Pro UXP Integration (`integrations/premiere-uxp`):** Starter UXP panel importing Bang On review notes onto active sequences as Premiere Pro timeline markers.
- **Automated E2E Test Suite (`apps/api/src/tests/e2e.test.ts`):** All 7 end-to-end tests verified passing against real FFmpeg media, real Python worker, real RBAC denials, and real crash recovery.
- **macOS Double-Click Launcher (`Start Post Production.command`):** One-click local startup running migrations, seed, media worker, and built studio at `http://127.0.0.1:4000`.

### Fixed
- Fixed FFmpeg `split_2up` 9:16 filtergraph divider to use `pad` (`958 + 4 + 958 = 1920`) instead of unbounded `color=` generator.
- Enforced immediate `FileNotFoundError` in `worker.py` when an explicitly specified `sourceAbsPath` is missing on disk.

## [0.1.0] — 2026-11-25

### Added
- Completed Stage 1 commercial research, 19-repository open-source & license audit, official Bang On brand asset import, and all 15 persistent project documentation files.
