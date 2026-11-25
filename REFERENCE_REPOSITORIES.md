# Reference Repositories Audit

All reference repositories were verified via GitHub API on **2026-11-25** and shallow/sparse-cloned outside the main application directory at `/Users/libanalijama/.gemini/antigravity/scratch/bang-on-references` (REA at `/Users/libanalijama/.gemini/antigravity/scratch/REA`) on APFS to avoid exFAT 1 MB block bloat.

## Audit Matrix (19 Repositories)

| # | Repository | Status | Stars | Last Push | Licence | Stack | Adoption Decision & Notes |
| :-: | --- | --- | --: | --- | --- | --- | --- |
| 1 | `morluto/rea` (local clone via `illumi-ai/REA`) | Active | 477,937 | 2026-11-25 | **MIT** | TypeScript / Node 24 | **Tooling Reference.** Verified locally (v6.7.0); provides CDP web observation & static JS analysis. |
| 2 | `Opbagya/app-reverse-engineer` | Active | 0 | 2026-10-01 | **MIT** | Shell / Agent Skill | **Skip.** Lightweight visual-DNA skill prompt; not needed beyond REA + official docs. |
| 3 | `Techiebutler/freeframe` | Active | 261 | 2026-11-25 | **MIT** | FastAPI + React + FFmpeg transcoder | **Strong Architectural Reference.** Clean Alembic migrations for version stacks, share links, review verdicts, comment visibility, and `packages/transcoder/ffmpeg_transcoder.py`. |
| 4 | `elonen/clapshot` | Active | 272 | 2026-11-05 | **GPL-2.0** ⚠️ | Rust + Svelte + SQLite/Diesel | **Conceptual Reference ONLY (Copyleft).** Do NOT copy code. Studied frame-accurate annotation data model & timeline markers. |
| 5 | `cgwire/kitsu` | Active | 776 | 2026-11-25 | **AGPL-3.0** ⚠️ | Vue.js | **Conceptual Reference ONLY (Copyleft).** Do NOT copy code. Studied episode/task/status/review UI organization. |
| 6 | `cgwire/zou` | Active | 203 | 2026-11-24 | **AGPL-3.0** ⚠️ | Python / Flask / Postgres | **Conceptual Reference ONLY (Copyleft).** Do NOT copy code. Studied relational entity/task/output_file/comment/notification models (`zou/app/models/`). |
| 7 | `mutonby/openshorts` | **Disabled (HTTP 403)** ❌ | 9,870 | 2026-11-24 | MIT (historical) | Python | **Unavailable.** GitHub reports repository disabled (`403`); cannot clone or rely on it. |
| 8 | `artbyjazi/autoclip` | Active | 561 | 2026-08-01 | **MIT** | Python + FastAPI + Vite/React | **Top Clipping Architecture Reference.** Clean local-first pipeline (`ingest → transcribe → highlights → boundaries → reframe/croppath → captions → export`) with SQLite job queue and smoothed crop paths. |
| 9 | `ghost1412/shortsflow` | Active | 18 | 2026-11-25 | **MIT** | Python + Whisper + Remotion | **Reference.** Useful patterns for active-speaker cuts and MCP integration, though relies on Remotion for captions (which we avoid due to Remotion's commercial license). |
| 10 | `Anil-matcha/AI-Youtube-Shorts-Generator` | Active | 6,558 | 2026-11-24 | **MIT** | Python | **Reference (Caution).** Default `requirements.txt` pivoted to paid `MuAPI` cloud wrapper; local path lives in `requirements-local.txt`. Not suitable as direct dependency. |
| 11 | `mediacms-io/mediacms` | Active | 5,199 | 2026-11-19 | **AGPL-3.0** ⚠️ | Django + Celery + FFmpeg | **Conceptual Reference ONLY (Copyleft).** Studied multi-profile transcoding & media taxonomy concepts. |
| 12 | `m-bain/whisperX` | Active | 25,663 | 2026-11-21 | **BSD-2-Clause** | Python (`>=3.10,<3.14`), PyTorch, `faster-whisper`, `pyannote` | **Supported Optional Local Engine.** Best for word-level forced alignment + speaker diarization on GPU/Python 3.12 (note: `pyannote-audio` requires Hugging Face token acceptance for gated diarization weights). |
| 13 | `openai/whisper` | Active | 113,485 | 2026-08-31 | **MIT** | Python / PyTorch | **Supported Engine (and `whisper.cpp` Metal binary already installed locally).** `whisper-cli` on Apple M4 gives fast, zero-PyTorch-overhead local transcription with word timestamps. |
| 14 | `FFmpeg/FFmpeg` | Active | 68,156 | 2026-11-25 | **LGPL-2.1+ / GPL-2.0+** | C | **Core Runtime Dependency (CLI Subprocess Boundary).** FFmpeg 9.0.1 + `ffprobe` + Apple `videotoolbox` already installed on host. Invoked strictly via safe argv subprocesses (`shell=False`). |
| 15 | `google-ai-edge/mediapipe` | Active | 37,843 | 2026-11-25 | **Apache-2.0** | C++ / Python | **Supported CV Engine.** Ideal for fast face detection & facial landmark mouth-motion (visual active-speaker) detection in Python 3.12 worker. |
| 16 | `opencv/opencv` | Active | 91,722 | 2026-11-25 | **Apache-2.0** | C++ / Python | **Core CV Dependency.** Lightweight face/person detection, scene cut histograms, and smooth crop-window computation. |
| 17 | `remotion-dev/remotion` | Active | 75,633 | 2026-11-25 | **Custom Commercial** ⚠️ | TypeScript / React | **DO NOT ADOPT FOR CORE RENDERING.** Free ONLY for ≤3 employees; Bang On will exceed 3 team members immediately (requiring $25/seat or $100+/mo Automator license). Replaced with zero-royalty **FFmpeg + ASS/libass + Pillow** rendering. |
| 18 | `gitroomhq/postiz-app` | Active | 42,393 | 2026-11-24 | **AGPL-3.0** ⚠️ | NestJS / Next.js | **Conceptual Reference ONLY (Copyleft).** Do NOT copy code. Studied OAuth token refresh, platform provider interface, and retry queue architecture. |
| 19 | `AdobeDocs/uxp-premiere-pro-samples` | Active | 76 | 2026-11-20 | **Apache-2.0** | TypeScript / UXP | **Official Reference.** Directly guides our `integrations/premiere-uxp/` plugin (`premiere-api`, `metadata-handler`, `oauth-workflow-sample`). |

## Licence & Security Policy Summary

1. **Zero GPL/AGPL code contamination:** All application code in `apps/` and `services/` is original Bang On code using only MIT / BSD / Apache-2.0 libraries.
2. **Process-boundary isolation:** `ffmpeg`, `ffprobe`, `whisper-cli`, and `llama-cli` are executed strictly via `execFile` / `subprocess.run(..., shell=False)` with validated paths and arguments (preventing command injection from malicious filenames or media metadata).
3. **Zero surprise commercial licensing:** Avoiding Remotion saves Bang On recurring per-render / per-seat licensing fees while delivering faster native Apple Silicon VideoToolbox rendering via FFmpeg + ASS subtitles.
