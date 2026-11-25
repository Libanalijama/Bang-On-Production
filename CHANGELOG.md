# Changelog

All notable changes to the Bang On Post-Production Management Platform are documented here.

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
