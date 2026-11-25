# Testing Plan & Verification Results

Every feature must be verified with real database persistence, real media files, real FFmpeg/worker execution, and real RBAC enforcement — no simulated progress or mock success.

## End-to-End Test Matrix

| Test | Scenario | Verification Method | Status |
| --- | --- | --- | --- |
| **Test 1** | **Complete Episode Workflow** — Create episode → footage handover → assign editor → submit V1 cut → leave timestamped feedback → upload V2 → approve V2 → prepare packaging/thumbnail → schedule & mark published via genuine workflow | Automated E2E API + Media Worker test | Pending |
| **Test 2** | **Automatic Clipping (Clip Factory)** — Process real 2-presenter discussion video AND real multi-person panel show video → extract audio → transcribe → detect highlights → reframe (`split_2up` & `panel_safe`/`active_speaker`) → burn ASS captions + Bang On logo → render real 9:16 MP4s → submit & approve clips | Automated E2E + Real FFmpeg & Python Worker test | Pending |
| **Test 3** | **Review System** — Create timestamp, range, and general comments + Canvas frame annotation + replies → upload V2 without overwriting V1 → confirm V1 comments stay locked to V1 → mark addressed → resolve → approve V2 → confirm V3 upload invalidates V2 publish approval | Automated E2E API + UI build test | Pending |
| **Test 4** | **Media Management** — Create NAS episode folder tree → index real MP4 files with `ffprobe` → compute SHA-256 verification → generate playable H.264 proxy → stream via HTTP 206 Range request | Automated E2E + Real `ffprobe`/`ffmpeg` test | Pending |
| **Test 5** | **Failure Handling** — Missing media file detection, interrupted job lease recovery after worker restart, failed FFmpeg render error capture, unavailable AI provider fallback, failed publish retry & duplicate idempotency guard | Automated E2E Failure Injection test | Pending |
| **Test 6** | **Permissions (RBAC)** — Verify Camera Crew cannot approve; Editor cannot access unassigned episodes or publish; External Collaborator cannot access private footage without valid unexpired share link; Reviewer cannot approve or publish; unauthenticated media stream returns `401` | Automated Security & RBAC test suite | Pending |
| **Test 7** | **Gamification Integrity** — Verify episode/show/season progress bars, monthly objectives, streaks, and achievements derive strictly from real DB state and never fabricate numbers | Automated E2E Gamification test | Pending |

## Executed Test Runs

*(Test results will be recorded here as each stage is implemented and verified.)*
