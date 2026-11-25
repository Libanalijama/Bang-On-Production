# Deployment & Environment Guide

## 1. Local Development (Apple Silicon macOS — Tested on Apple M4, 16 GB RAM)

### Host Prerequisites
- **Node.js 24+** (`v24.21.0` verified)
- **Python 3.12+** (`/opt/homebrew/bin/python3.12` verified; Python 3.12 recommended if installing optional `whisperX`/`mediapipe`/`opencv-python`)
- **FFmpeg & FFprobe** (`ffmpeg 9.0.1` with `videotoolbox` hardware encoding verified)
- **Optional Local AI Binaries (Already installed via Homebrew):**
  - `whisper-cli` (`whisper.cpp` Metal GPU transcription — download a GGML model like `ggml-base.en.bin` into `$BANGON_MODELS_DIR` to activate full local speech-to-text)
  - `llama-server` (`llama.cpp` Metal GPU local LLM for offline highlight selection)

### Important exFAT SSD Storage Note
`/Volumes/PortableSSD` is formatted **exFAT with 1 MB allocation blocks**. Storing tens of thousands of tiny files (`node_modules` or a Python `.venv`) directly on exFAT wastes 1 MB per file (~15–30 GB).
- **Recommended setup:** Keep source code & docs in `/Volumes/PortableSSD/Bang on post production`, while symlinking local runtime caches (`node_modules`, `.venv`, dev SQLite/media sandbox) to APFS at `~/.bangon-postprod-runtime/` (automated by `scripts/setup-local.sh`), OR move the project to an APFS volume / sparsebundle.
- **Reference repositories** live outside this repo on APFS at `/Users/libanalijama/.gemini/antigravity/scratch/bang-on-references`.

## 2. Environment Variables

Copy `.env.example` to `.env` (never commit `.env` to GitHub!):

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `4000` | API server port |
| `DATABASE_ENGINE` | `sqlite` | `sqlite` (local dev) or `postgres` (production) |
| `SQLITE_PATH` | `~/.bangon-postprod-runtime/bangon.db` | Local SQLite DB file path (WAL mode) |
| `DATABASE_URL` | *(empty)* | PostgreSQL connection string when `DATABASE_ENGINE=postgres` |
| `SESSION_SECRET` | *(generated)* | Secret key for signing auth sessions |
| `WORKER_TOKEN` | *(generated)* | Scoped bearer token for local/NAS `media-worker` |
| `NAS_ROOT_PATH` | `~/.bangon-postprod-runtime/nas-root` | Local mount path to Bang On 6-bay NAS (e.g. `/Volumes/BangOnNAS`) |
| `PROXY_CACHE_DIR` | `~/.bangon-postprod-runtime/proxies` | Local cache for lightweight review proxies & rendered clips |
| `AI_PROVIDER` | `offline_heuristic` | `offline_heuristic`, `local_llama`, `anthropic`, `openai`, `gemini`, `openrouter` |
| `AI_MODEL` | *(provider default)* | Override LLM model identifier |
| `AI_API_KEY` | *(empty)* | Optional BYO runtime API key (NEVER charged unless configured!) |
| `WHISPER_ENGINE` | `auto` | `auto` (`whisper.cpp` → `faster-whisper` → `vad_fallback`), `whisper_cpp`, `faster_whisper`, `openai_api` |
| `WHISPER_MODEL_PATH` | *(empty)* | Path to GGML Whisper model for `whisper-cli` |

## 3. Studio NAS Worker Deployment (6-Bay NAS, 4×12TB)

1. Mount the NAS over local Gigabit/10GbE SMB/NFS on a studio workstation (Mac Studio / Mac mini / Linux box). **Never expose NAS ports to the public internet.**
2. Set `API_BASE_URL=https://post.bangon.tv`, `WORKER_TOKEN=<token>`, and `NAS_ROOT_PATH=/Volumes/BangOnNAS`.
3. Run `python3 services/media-worker/worker.py` under `launchd` (macOS) or `systemd` (Linux).
4. The worker polls outbound over HTTPS, auto-creates episode folders (`01 Raw Footage`..`09 Transcripts`), hashes camera cards (`SHA-256`), encodes H.264 proxies, and runs Clip Factory jobs locally using GPU/VideoToolbox.
5. Maintain an independent off-NAS backup (cloud cold storage or secondary off-site drive) — RAID redundancy is NOT a backup.

## 4. Cloud Production Migration (PostgreSQL + Docker)

1. Provision PostgreSQL 16+ and run migrations in `db/migrations/postgres/`.
2. Deploy `apps/api` (serving built `apps/web/dist` static bundle) behind HTTPS reverse proxy (Caddy/Nginx).
3. Configure S3-compatible proxy bucket (Cloudflare R2 / Backblaze B2) for remote reviewer streaming while originals remain safely on the studio NAS.
4. Connect YouTube Data/Analytics OAuth credentials (and TikTok/Instagram Business OAuth once Meta/TikTok app review completes).
