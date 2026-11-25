# System Architecture — Bang On Post-Production Platform

## 1. High-Level Topology

```
┌────────────────────────────────────────────────────────────────────────────┐
│  Web Application (apps/web — React 19 + Vite + TypeScript + Tailwind v4)  │
│  Dashboard · Shows · Episodes · My Tasks · Media · Editing · Reviews      │
│  Short-Form Studio · Publishing Calendar · Analytics · Team · Settings    │
└───────────────────────────────┬──────────────────────┬─────────────────────┘
                                │ REST JSON + Range    │ SSE Real-Time Events
                                ▼                      ▼
┌────────────────────────────────────────────────────────────────────────────┐
│  Application API (apps/api — Node 24 + TypeScript + Fastify)              │
│  • Auth (scrypt + HTTP-only sessions + expiring share tokens)             │
│  • Backend RBAC enforcement on every endpoint                             │
│  • Durable Job Queue (processing_jobs table w/ leases & crash recovery)   │
│  • Secure Authenticated Media Streaming (HTTP 206 Byte-Range)             │
│  • Pluggable AI Highlight & Packaging Client (Local/Claude/OpenAI/Gemini) │
│  • Publishing Engine (YouTube/IG/TikTok adapters + Manual workflow)       │
│  • Premiere Pro UXP & AI Editing Agent Brief endpoints                    │
└───────────────────┬────────────────────────────────────┬───────────────────┘
                    │                                    │ Outbound Auth Poll
                    ▼                                    │ (NAS never exposed!)
┌─────────────────────────────────────────┐   ┌──────────┴───────────────────┐
│  Relational Database                    │   │  Local / NAS Media Worker    │
│  • Local Dev: Node 24 built-in SQLite   │   │  (services/media-worker)     │
│    (WAL mode, strict foreign keys)      │   │  Python 3.12 + FFmpeg 9      │
│  • Cloud Prod: PostgreSQL 16+           │   │  • Episode NAS folder creator│
│  (Identical 34-table relational model)  │   │  • ffprobe + SHA-256 indexer │
└─────────────────────────────────────────┘   │  • VideoToolbox/x264 proxies │
                                              │  • whisper.cpp / WhisperX ASR│
                                              │  • OpenCV/MediaPipe reframing│
                                              │  • ASS karaoke caption render│
                                              └──────────┬───────────────────┘
                                                         ▼
                                              ┌──────────────────────────────┐
                                              │  6-Bay NAS / Local Storage   │
                                              │  Bang On/Shows/<Show>/...    │
                                              │  (Originals NEVER auto-del)  │
                                              └──────────────────────────────┘
```

## 2. Key Architectural Decisions

### ADR-001: Dual-Engine Portable Database Layer (SQLite Dev + PostgreSQL Prod)
- **Context:** The local Apple M4 development machine has Node 24 (`node:sqlite` built-in) and SQLite 3.54, with no local Postgres or Docker daemon installed. Production deployment will run PostgreSQL 16+.
- **Decision:** Keep a clean SQL repository/query layer in `apps/api/src/db/` with canonical migrations for both SQLite (`db/migrations/sqlite/`) and PostgreSQL (`db/migrations/postgres/`). Local dev boots in <1 second with zero external services; production switches via `DATABASE_URL=postgres://...`.

### ADR-002: Iconik-Style Outbound NAS Worker (Zero Public NAS Exposure)
- **Context:** Bang On's planned 6-bay NAS (4×12TB) stores terabytes of raw 4K multicam footage. A cloud web server cannot mount local SMB paths, and port-forwarding a NAS to the public internet is a severe security risk.
- **Decision:** `services/media-worker` runs on a local studio machine connected to the NAS via LAN/SMB (or locally on this Mac). It initiates **outbound HTTPS** polling/heartbeats to `/api/worker/*` using a scoped `WORKER_TOKEN`. Raw originals stay on the NAS; only lightweight H.264 proxies, waveforms, thumbnails, and rendered short-form exports are served to reviewers.

### ADR-003: Durable Database-Backed Job Queue with Crash Recovery
- **Context:** Transcription, proxy generation, face-tracking reframing, and FFmpeg rendering take seconds to minutes and must survive worker restarts without losing state.
- **Decision:** Persist all jobs in `processing_jobs` with `status` (`queued`, `claimed`, `running`, `completed`, `failed`, `cancelled`), `worker_id`, `lease_expires_at`, `progress_pct`, `progress_stage`, `attempt_count`, `max_attempts`, and `error_message`. On startup or lease expiry, orphaned `running` jobs automatically requeue or mark failed cleanly. No Redis required locally; optional Redis/BullMQ drop-in supported later.

### ADR-004: Zero-Royalty Short-Form Rendering (FFmpeg + ASS instead of Remotion)
- **Context:** Remotion's commercial license requires paid seats/automator billing once a company exceeds 3 employees.
- **Decision:** Render short-form clips using `ffmpeg` (`h264_videotoolbox` hardware encoder on Apple M4 with automatic `libx264` CPU fallback), OpenCV/MediaPipe crop-path calculation (`active_speaker`, `split_2up`, `panel_safe`, `manual_crop`), and dynamically generated **ASS (Advanced SubStation Alpha)** subtitle scripts for animated word-level karaoke highlighting, rounded speaker-colored boxes, safe zones, and Bang On PNG logo overlays.

### ADR-005: Provider-Agnostic AI & Transcription Abstraction
- **Transcription chain:** `whisper.cpp` (`whisper-cli` local Metal) → `faster-whisper` / `whisperX` (Python) → Cloud Whisper API (BYO key) → Audio VAD/energy segmenter fallback (explicitly flagged in transcript provenance).
- **Highlight & packaging AI chain:** Configurable per environment/settings (`local_llama`, `anthropic`, `openai`, `gemini`, `openrouter`, or `offline_heuristic`). Show-specific prompt profiles tailor highlight detection to `TGIQ`, `CMIIW`, `The Auction`, and `Louder in Court`. Runtime API usage and estimated token cost are logged in `ai_usage_logs`.

### ADR-006: Security & Media Access Controls
- All passwords hashed with `crypto.scryptSync` + per-user 16-byte salt.
- Sessions stored server-side (`user_sessions`) via `HttpOnly`, `SameSite=Lax` signed cookies (plus Bearer token support for UXP plugin & AI editing agents).
- Media streaming (`/api/media/:id/stream`) requires valid session + RBAC check (or valid unexpired `review_share_links` token) and validates canonical resolved file paths against registered `storage_locations` roots to block path-traversal attacks.
- Subprocesses strictly invoke binaries with argument arrays (`shell: false`) — never shell interpolation.
- Original footage has no auto-delete code path anywhere in the codebase.

### ADR-007: Back Office Interoperability
- `shows.external_backoffice_id` and `episodes.external_backoffice_id` align with Bang On's Directus 12 Back Office without modifying or coupling to it.
- `analytics_snapshots.estimated_revenue_pence` keeps revenue data structured for future finance/talent-pool integrations without implementing premature payout logic.
