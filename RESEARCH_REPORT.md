# Commercial Applications Research & Feature Comparison

Researched via official documentation, public product specifications, API docs, and local tool evaluation (REA capabilities verified locally at `/Users/libanalijama/.gemini/antigravity/scratch/REA`).

## 1. Commercial Reference Breakdown

### Frame.io (V4) — Primary Video Review Reference
- **Standout strengths:** Metadata-driven Collections, Spacebar Quicklook, frame-accurate timecode commenting, timestamp ranges, visual frame markup (freehand pen, arrow, rectangle, line, color palette), threaded replies, resolve/reopen workflow, automatic **Version Stacks**, side-by-side & onion-skin version comparison, expiring Share Links, and modern **Adobe Premiere Pro UXP panel** (bidirectional folder/bin import, one-click timeline upload to version stack, cloud comments synced as Premiere timeline markers).
- **Adopt into Bang On:** Full dark-mode review theatre, SMPTE timecode, `J/K/L` + frame-step shortcuts, Canvas vector annotations stored normalized (`0..1` coordinates so they scale cleanly at any player resolution), version stacks with strict comment-to-version isolation, side-by-side version compare, expiring review links, and Premiere Pro UXP marker export.

### OpusClip — Primary Short-Form Generation Reference
- **Standout strengths:** **ClipAnything** (multimodal highlight scoring combining transcript semantics + audio energy/sentiment + visual cues + custom prompts), **ReframeAnything** (active speaker & moving subject tracking into 9:16), Virality/Quality heuristic ranking (1–99 with rationale), transcript-based clip trimming, animated word-highlighted captions with brand kits, and batch export.
- **Bang On-specific adaptation:** Unlike single-host podcasts, Bang On runs **2-person shows** (`TGIQ`, `Louder in Court`) AND **7-person panel shows** (`Correct Me If I'm Wrong`). Naive single-face cropping jumps erratically in 7-person shoots. Our clipping engine therefore adds **explicit show-specific highlight prompts** and **4 framing modes** (`active_speaker`, `split_2up`, `panel_safe`, `manual_crop`) with crop-path smoothing, deadband hysteresis, and confidence-based fallback.

### Iconik — Hybrid Media Asset Management (MAM) Reference
- **Standout strengths:** **Iconik Storage Gateway (ISG)** runs on-premise next to the local NAS, indexes files in place without uploading raw terabytes, generates local FFmpeg proxies & keyframes, and syncs only lightweight metadata + proxies to the web application.
- **Adopt into Bang On:** Exact architectural pattern for Bang On's planned 6-bay (4×12TB) NAS! Our `services/media-worker` runs locally on the studio Mac / NAS host, connects outbound to the API with a scoped worker token (never opening inbound ports to the NAS), auto-creates episode folders (`01 Raw Footage`..`09 Transcripts`), hashes files (`SHA-256`), probes streams (`ffprobe`), and encodes H.264 proxies locally.

### Dropbox Replay — Alternative Review & Live Sync Reference
- **Standout strengths:** Zero-friction browser review, synchronized Live Review Sessions (shared playhead across remote stakeholders), clean comment-to-NLE marker export, approval status pill right in the player header.
- **Adopt into Bang On:** Clean status/approval pill in the review header, SSE/WebSocket live comment updates, and simple share-link guest review flow.

### Kitsu (CGWire) — Production Tracking Reference
- **Standout strengths:** Strict relational hierarchy (`Project → Episode → Sequence/Shot → Task → Preview File → Comment`), department-specific task statuses, deadline tracking, supervisor validation queues, and casting/dependency visibility.
- **Adopt into Bang On:** Our Show → Edition → Season → Episode → Deliverable → Task → Version model borrows Kitsu's strict separation between **Deliverable** (what must ship) and **Task/Version** (who is working on it and which file iteration is under review), ensuring episode readiness is computed from real deliverable approvals.

### Metricool — Social Calendar & Multi-Channel Scheduling Reference
- **Standout strengths:** Visual drag-and-drop cross-platform publishing calendar, channel/account binding, best-time indicators, unified status badges (Draft / Scheduled / Published / Failed), and cross-platform analytics rollup.
- **Adopt into Bang On:** Unified Publishing Calendar with per-platform payload overrides, strict approved-version gate, duplicate guard, retry queue, and manual-publishing fallback checklist.

### Viewstats — YouTube Content Intelligence Reference
- **Standout strengths:** Outlier score calculation (`video_views / channel_median_views`), thumbnail & title comparison boards, historical performance snapshots.
- **Adopt into Bang On:** Lightweight internal Outlier Score across Bang On's own episodes & clips + Thumbnail A/B comparison workspace inside Content Packaging (external competitor scraping kept out of core scope per brief).

### YouTube Studio & Official Social Platform APIs (Critical Constraints)
| Platform | API & Key Capabilities | Real-World Constraints & Limitations |
| --- | --- | --- |
| **YouTube Data + Analytics API v3** | Resumable video upload, scheduled `publishAt`, thumbnail upload, views/watchTime/AVD/subs/revenue + thumbnail impressions & CTR enums. | Default 10,000 quota units/day; `videos.insert` capped (~100/day in dedicated bucket); second-by-second retention requires bulk reporting jobs; OAuth verification needed for public apps. |
| **TikTok Content Posting API** | Direct post or Inbox draft upload via pull URL or chunked upload. | Requires Business verification + formal app audit (video walkthrough). Unaudited apps restricted to `SELF_ONLY` private drafts; ~6 req/min, ~15 posts/day. |
| **Instagram Reels Graph API** | 3-step container workflow (`POST /media` → poll status → `POST /media_publish`). | Business/Creator account only (linked to FB Page); **100 posts / 24h**, strict **200 API calls/hour/account** (must throttle polling!). |
| **Facebook Reels API** | Page Video/Reels resumable upload. | Requires Meta App Review (`pages_manage_posts`, `pages_read_engagement`). |

**Design consequence:** Direct API connectors are built as clean provider adapters behind OAuth credentials, while a first-class **Manual Publishing Workflow** (export pack + platform checklist + live URL capture) ensures Bang On can publish reliably on Day 1 without faking API success.

### Adobe Premiere Pro (UXP API)
- Adobe transitioned modern panel extensibility from CEP/ExtendScript to **UXP** (`const ppro = require("premierepro")`).
- Official UXP APIs support `Project`, `Sequence`, `MarkerCollection` (create/read/color timeline markers), `ProjectItem` bin imports, and sequence/encoder export hooks.
- **Proxy gotcha documented:** Premiere exports from full-res masters by default even when proxy toggle is active; export presets must explicitly keep full-res master linkage for final delivery and proxy linkage for fast review cuts.

## 2. Summary Synthesis Matrix

| Capability Domain | Primary Commercial Benchmark | Bang On Original Implementation |
| --- | --- | --- |
| Video Review & Annotations | Frame.io V4 / Dropbox Replay | HTML5 Video + Normalized Canvas Markup + Version Stacks + Side-by-Side Compare |
| Auto Short-Form Clipping | OpusClip | Local Python/FFmpeg + `whisper.cpp`/WhisperX + Pluggable LLM + OpenCV/MediaPipe Reframing + ASS Karaoke Captions |
| Hybrid NAS Media Management | Iconik ISG | Outbound-authenticated `media-worker` + SHA-256 + `ffprobe` + VideoToolbox/x264 Proxies |
| Production & Task Tracking | Kitsu | Show/Edition/Season/Episode/Deliverable/Task relational engine + Kanban/List + AI Briefs |
| Publishing & Calendar | Metricool / YouTube Studio | Unified Calendar + Approved-Only Gate + Provider Adapters + Manual Publish Workflow |
| Performance Analytics | YouTube Studio / Viewstats | 24h/7d/30d/90d Snapshots + Internal Outlier Score + Honest Unavailable-Metric Handling |
| NLE Integration | Frame.io UXP Panel | Official Premiere Pro UXP Panel Starter (`integrations/premiere-uxp`) + Marker JSON/CSV |
