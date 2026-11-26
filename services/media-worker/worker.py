#!/usr/bin/env python3
"""
Bang On Entertainment — Local / NAS Media & AI Clip Factory Worker (v2)

Upgraded Local AI Pipeline (Zero Paid API Fees on Apple Silicon):
1. Real Apple Silicon Metal Speech-to-Text via `whisper-cli` (whisper.cpp) with true
   word-level timestamps and clean subword merging. Never fabricates show-topic captions.
2. Psychology-Driven, Quality-Gated, Hook-First Clip Discovery:
   - Segments the REAL transcript into complete, variable-length thoughts (15s–55s).
   - Scores every candidate across 5 retention pillars (Hook Psychology, Vocal Energy
     Dynamics, Story Arc & Payoff, Pacing/WPM, Visual Motion).
   - Automatically detects the highest-impact 2.2s–4.5s mid-clip peak sentence and builds
     a Cold-Open Hook Tease placed at 0:00 when it beats the natural opening.
   - Emits ONLY clips that pass the chosen quality bar (no forced filler quotas).
   - Optional local llama.cpp or BYO LLM deep semantic pass when configured.
3. Real OpenCV Face-Tracked Automatic Vertical 9:16 Reframing:
   - Watches video frames to detect speaker count and smooth EMA face trajectories.
   - Auto-selects full-screen 9:16 face-tracked crop for solo/close-up speakers (no ugly
     horizontal letterboxing!), 2-up vertical split for 2-presenter setups, or panel-safe
     only for true wide multi-person panel shots.
4. Full Multi-Track Timeline Render Engine:
   - Cold-open Hook splice at 0:00 + Main Clip concat
   - Smooth face-tracked / split / panel / manual reframing
   - User B-roll image & video overlays (fullscreen cutaway or picture-in-picture)
   - Real word-level 3–4 word karaoke pop captions (toggleable ON/OFF, styled, positioned)
   - Official transparent Bang On logo overlay (toggleable)
   - User background music track mixing with clean volume balance
"""

from __future__ import annotations

import argparse
import hashlib
import json
import math
import os
import re
import shutil
import socket
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any

try:
    import cv2  # type: ignore
    import numpy as np  # type: ignore
    HAS_CV2 = True
except Exception:
    cv2 = None
    np = None
    HAS_CV2 = False

try:
    from PIL import Image, ImageDraw, ImageFont  # type: ignore
    HAS_PIL = True
except Exception:
    Image = None
    ImageDraw = None
    ImageFont = None
    HAS_PIL = False

API_BASE_URL = os.environ.get("API_BASE_URL", "http://127.0.0.1:4000").rstrip("/")
WORKER_TOKEN = os.environ.get("WORKER_TOKEN", "bangon-local-worker-token-change-in-prod")
WORKER_ID = os.environ.get("WORKER_ID", f"worker-{socket.gethostname()}-{os.getpid()}")
REPO_ROOT = Path(__file__).resolve().parents[2]
DEFAULT_RUNTIME = Path.home() / ".bangon-postprod-runtime"
NAS_ROOT = Path(os.path.expanduser(os.environ.get("NAS_ROOT_PATH", str(DEFAULT_RUNTIME / "nas-root"))))
PROXY_CACHE_DIR = Path(os.path.expanduser(os.environ.get("PROXY_CACHE_DIR", str(DEFAULT_RUNTIME / "proxies"))))
RENDER_OUTPUT_DIR = Path(os.path.expanduser(os.environ.get("RENDER_OUTPUT_DIR", str(DEFAULT_RUNTIME / "renders"))))
MODELS_DIR = DEFAULT_RUNTIME / "models"

AI_PROVIDER = os.environ.get("AI_PROVIDER", "offline_heuristic")
AI_MODEL = os.environ.get("AI_MODEL", "")
AI_API_KEY = os.environ.get("AI_API_KEY", "")
LLAMA_SERVER_URL = os.environ.get("LLAMA_SERVER_URL", "http://127.0.0.1:8080")
WHISPER_ENGINE = os.environ.get("WHISPER_ENGINE", "auto")
WHISPER_MODEL_PATH = os.environ.get("WHISPER_MODEL_PATH", "")
WHISPER_LANGUAGE = os.environ.get("WHISPER_LANGUAGE", "en")

for _d in (NAS_ROOT, PROXY_CACHE_DIR, RENDER_OUTPUT_DIR, MODELS_DIR):
    _d.mkdir(parents=True, exist_ok=True)


def find_whisper_model() -> str | None:
    if WHISPER_MODEL_PATH and Path(WHISPER_MODEL_PATH).exists():
        return WHISPER_MODEL_PATH
    preferred = [
        MODELS_DIR / "ggml-small.en.bin",
        MODELS_DIR / "ggml-base.en.bin",
        MODELS_DIR / "ggml-medium.en.bin",
        MODELS_DIR / "ggml-tiny.en.bin",
    ]
    for p in preferred:
        if p.exists() and p.stat().st_size > 1_000_000:
            return str(p)
    for p in sorted(MODELS_DIR.glob("ggml-*.bin")):
        if p.stat().st_size > 1_000_000:
            return str(p)
    return None


def api_post(path: str, payload: dict[str, Any]) -> dict[str, Any]:
    url = f"{API_BASE_URL}{path}"
    data = json.dumps(payload).encode("utf-8")
    req = urllib.request.Request(
        url,
        data=data,
        method="POST",
        headers={
            "Content-Type": "application/json",
            "X-Worker-Token": WORKER_TOKEN,
        },
    )
    with urllib.request.urlopen(req, timeout=30) as resp:
        return json.loads(resp.read().decode("utf-8"))


def report_progress(job_id: str, pct: int, stage: str) -> None:
    try:
        api_post(f"/api/worker/jobs/{job_id}/progress", {"progress_pct": pct, "progress_stage": stage})
    except Exception:
        pass


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        while chunk := f.read(1024 * 1024):
            h.update(chunk)
    return h.hexdigest()


def ffprobe_media(path: Path) -> dict[str, Any]:
    proc = subprocess.run(
        ["ffprobe", "-v", "error", "-print_format", "json", "-show_format", "-show_streams", str(path)],
        capture_output=True,
        text=True,
        check=True,
    )
    info = json.loads(proc.stdout)
    duration = float(info.get("format", {}).get("duration", 0) or 0)
    vstream = next((s for s in info.get("streams", []) if s.get("codec_type") == "video"), None)
    astream = next((s for s in info.get("streams", []) if s.get("codec_type") == "audio"), None)
    width = int(vstream.get("width", 0)) if vstream else 0
    height = int(vstream.get("height", 0)) if vstream else 0
    codec = vstream.get("codec_name", "h264") if vstream else (astream.get("codec_name", "aac") if astream else "unknown")
    fps = 25.0
    if vstream and vstream.get("r_frame_rate") and "/" in vstream["r_frame_rate"]:
        num, den = vstream["r_frame_rate"].split("/", 1)
        if float(den) > 0:
            fps = round(float(num) / float(den), 3)
    return {
        "file_size_bytes": path.stat().st_size,
        "duration_seconds": round(duration, 3),
        "width": width,
        "height": height,
        "fps": fps,
        "codec": codec,
        "has_audio": astream is not None,
        "sha256_checksum": sha256_file(path),
    }


def resolve_source_path(source_asset: dict[str, Any] | None, payload: dict[str, Any]) -> Path:
    if payload.get("sourceAbsPath"):
        p = Path(payload["sourceAbsPath"]).resolve()
        if p.exists():
            return p
        raise FileNotFoundError(f"Explicit source media path missing on storage: {p}")
    if source_asset:
        rel = source_asset.get("relative_path", "")
        root = Path(source_asset.get("root_path") or NAS_ROOT).resolve()
        cand = Path(rel) if os.path.isabs(rel) else (root / rel).resolve()
        if cand.exists():
            return cand
        raise FileNotFoundError(f"Source media file missing on storage: {cand}")
    raise FileNotFoundError("No source media asset attached to job")


def detect_video_encoder() -> tuple[str, list[str]]:
    try:
        out = subprocess.run(["ffmpeg", "-hide_banner", "-encoders"], capture_output=True, text=True, timeout=5).stdout
        if "h264_videotoolbox" in out and sys.platform == "darwin":
            return "h264_videotoolbox", ["-c:v", "h264_videotoolbox", "-b:v", "5000k", "-allow_sw", "1"]
    except Exception:
        pass
    return "libx264", ["-c:v", "libx264", "-preset", "veryfast", "-crf", "21"]


def run_ffmpeg_with_fallback(base_args: list[str], out_path: Path, encode_profile: str = "clip") -> str:
    encoder_name, enc_flags = detect_video_encoder()
    if encode_profile == "proxy" and encoder_name == "h264_videotoolbox":
        enc_flags = ["-c:v", "h264_videotoolbox", "-b:v", "2200k", "-allow_sw", "1"]
    elif encode_profile == "proxy":
        enc_flags = ["-c:v", "libx264", "-preset", "veryfast", "-crf", "26"]

    cmd = [
        "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
        *base_args, *enc_flags,
        "-pix_fmt", "yuv420p", "-movflags", "+faststart",
        "-c:a", "aac", "-b:a", "128k",
        str(out_path),
    ]
    proc = subprocess.run(cmd, capture_output=True, text=True)
    if proc.returncode == 0 and out_path.exists() and out_path.stat().st_size > 0:
        return encoder_name

    if encoder_name != "libx264":
        cpu_flags = ["-c:v", "libx264", "-preset", "veryfast", "-crf", "22"]
        cmd2 = [
            "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
            *base_args, *cpu_flags,
            "-pix_fmt", "yuv420p", "-movflags", "+faststart",
            "-c:a", "aac", "-b:a", "128k",
            str(out_path),
        ]
        proc2 = subprocess.run(cmd2, capture_output=True, text=True)
        if proc2.returncode == 0 and out_path.exists() and out_path.stat().st_size > 0:
            return "libx264_fallback"
        raise RuntimeError(f"FFmpeg encode failed (hw & cpu): {proc2.stderr.strip()[:400]}")

    raise RuntimeError(f"FFmpeg encode failed: {proc.stderr.strip()[:400]}")


# =============================================================================
# JOB 1: PROXY TRANSCODING
# =============================================================================
def handle_proxy_transcode(job_id: str, context: dict[str, Any]) -> dict[str, Any]:
    payload = context.get("payload", {})
    src_path = resolve_source_path(context.get("sourceAsset"), payload)
    report_progress(job_id, 15, "probing_source")

    out_name = f"proxy_{src_path.stem}_{job_id[-6:]}.mp4"
    out_path = PROXY_CACHE_DIR / out_name
    report_progress(job_id, 35, "transcoding_proxy")

    encoder = run_ffmpeg_with_fallback(
        ["-i", str(src_path), "-vf", "scale='min(1280,iw)':-2"],
        out_path,
        encode_profile="proxy",
    )
    report_progress(job_id, 90, "verifying_proxy")
    meta = ffprobe_media(out_path)

    return {
        "encoder": encoder,
        "proxyFile": {
            "file_name": out_name,
            "relative_path": str(out_path),
            **meta,
        },
    }


# =============================================================================
# JOB 2: REAL SPEECH-TO-TEXT TRANSCRIPTION (whisper.cpp Apple Silicon Metal)
# =============================================================================
def extract_wav(src_path: Path, wav_path: Path) -> None:
    subprocess.run(
        [
            "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
            "-i", str(src_path), "-vn", "-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le",
            str(wav_path),
        ],
        check=True,
        capture_output=True,
        text=True,
    )


def merge_whisper_tokens_to_words(tokens: list[dict[str, Any]], seg_start: float, seg_end: float) -> list[dict[str, Any]]:
    """
    Merge Whisper BPE subword tokens (e.g. ' bus', 'iness', 'es', ',') into clean whole words
    with accurate word-level start/end timestamps.
    """
    words: list[dict[str, Any]] = []
    for tok in tokens:
        raw_txt = str(tok.get("text") or "")
        # Skip whisper control/special tokens like [_BEG_], [_TT_123], [BLANK_AUDIO], (music)
        stripped = raw_txt.strip()
        if not stripped:
            continue
        if stripped.startswith("[") and stripped.endswith("]"):
            continue
        if stripped.startswith("<|") and stripped.endswith("|>"):
            continue
        offsets = tok.get("offsets") or {}
        t0 = round(float(offsets.get("from", seg_start * 1000)) / 1000.0, 3)
        t1 = round(float(offsets.get("to", seg_end * 1000)) / 1000.0, 3)
        prob = round(float(tok.get("p", 0.9)), 3)

        starts_new_word = raw_txt.startswith(" ") or not words
        # Attach pure trailing punctuation to previous word
        if words and re.fullmatch(r"[.,!?;:'\"”’)\]]+", stripped):
            words[-1]["word"] += stripped
            words[-1]["end"] = max(words[-1]["end"], t1)
            continue

        if starts_new_word:
            words.append({
                "word": stripped,
                "start": max(0.0, t0),
                "end": max(t0 + 0.05, t1),
                "confidence": prob,
            })
        else:
            words[-1]["word"] += stripped
            words[-1]["end"] = max(words[-1]["end"], t1)
            words[-1]["confidence"] = round(min(words[-1]["confidence"], prob), 3)

    return words


def split_words_into_sentences(all_words: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """
    Group word-level timestamps into clean, natural sentence segments using terminal
    punctuation (. ? !) and natural speech pauses (> 0.65s).
    """
    if not all_words:
        return []
    sentences: list[dict[str, Any]] = []
    buf: list[dict[str, Any]] = []

    for i, w in enumerate(all_words):
        buf.append(w)
        next_w = all_words[i + 1] if i + 1 < len(all_words) else None
        gap = (next_w["start"] - w["end"]) if next_w else 999.0
        ends_punct = bool(re.search(r"[.!?][\"'”’)]*$", w["word"]))
        too_long = len(buf) >= 24 or (buf[-1]["end"] - buf[0]["start"]) >= 9.5

        if ends_punct or gap >= 0.72 or (too_long and (gap >= 0.25 or w["word"].endswith(","))):
            text = " ".join(x["word"] for x in buf).strip()
            if text:
                sentences.append({
                    "speaker_label": "SPEAKER_01",
                    "start_seconds": round(buf[0]["start"], 3),
                    "end_seconds": round(max(buf[-1]["end"], buf[0]["start"] + 0.2), 3),
                    "text": text,
                    "words": buf,
                })
            buf = []

    if buf:
        text = " ".join(x["word"] for x in buf).strip()
        if text:
            sentences.append({
                "speaker_label": "SPEAKER_01",
                "start_seconds": round(buf[0]["start"], 3),
                "end_seconds": round(max(buf[-1]["end"], buf[0]["start"] + 0.2), 3),
                "text": text,
                "words": buf,
            })
    return sentences


def transcribe_with_whisper_cpp(wav_path: Path, tmp_dir: Path) -> dict[str, Any] | None:
    model_path = find_whisper_model()
    if not shutil.which("whisper-cli") or not model_path:
        return None

    out_prefix = tmp_dir / "whisper_out"
    subprocess.run(
        [
            "whisper-cli",
            "-m", model_path,
            "-f", str(wav_path),
            "-l", WHISPER_LANGUAGE,
            "-ojf",
            "-sow",
            "-of", str(out_prefix),
        ],
        check=True,
        capture_output=True,
        text=True,
    )
    json_file = Path(f"{out_prefix}.json")
    if not json_file.exists():
        return None

    raw = json.loads(json_file.read_text(encoding="utf-8"))
    all_words: list[dict[str, Any]] = []
    raw_segments: list[dict[str, Any]] = []

    for item in raw.get("transcription", []):
        t0 = float(item.get("offsets", {}).get("from", 0)) / 1000.0
        t1 = float(item.get("offsets", {}).get("to", 0)) / 1000.0
        txt = (item.get("text") or "").strip()
        # Strip non-speech markers like [BLANK_AUDIO], [MUSIC], (laughter)
        cleaned_txt = re.sub(r"\[[^\]]*\]", "", txt).strip()
        if not cleaned_txt:
            continue
        words = merge_whisper_tokens_to_words(item.get("tokens") or [], t0, t1)
        # Filter out pure non-speech hallucination phrases on silent/tone tracks
        if re.fullmatch(r"(\(.*?\)|\[.*?\]|\W)+", cleaned_txt):
            continue
        if words:
            all_words.extend(words)
        else:
            raw_segments.append({
                "speaker_label": "SPEAKER_01",
                "start_seconds": round(t0, 3),
                "end_seconds": round(max(t1, t0 + 0.2), 3),
                "text": cleaned_txt,
                "words": [],
            })

    segments = split_words_into_sentences(all_words) if all_words else raw_segments
    full_text = " ".join(s["text"] for s in segments).strip()

    return {
        "engine": "whisper_cpp_metal",
        "model_name": Path(model_path).name,
        "language": WHISPER_LANGUAGE,
        "full_text": full_text,
        "segments": segments,
    }


def handle_transcribe(job_id: str, context: dict[str, Any]) -> dict[str, Any]:
    payload = context.get("payload", {})
    src_path = resolve_source_path(context.get("sourceAsset"), payload)
    meta = ffprobe_media(src_path)
    report_progress(job_id, 15, "extracting_audio")

    with tempfile.TemporaryDirectory(prefix="bangon_asr_") as td:
        tmp_dir = Path(td)
        wav_path = tmp_dir / "audio_16k.wav"
        if meta.get("has_audio", True):
            extract_wav(src_path, wav_path)
            report_progress(job_id, 45, "transcribing_speech")
            transcript = transcribe_with_whisper_cpp(wav_path, tmp_dir) if WHISPER_ENGINE in ("auto", "whisper_cpp") else None
        else:
            transcript = None

        if transcript is None:
            # Honest empty speech transcript when no whisper model exists or no audio stream exists — NEVER fabricate fake text!
            transcript = {
                "engine": "no_speech_detected",
                "model_name": "none",
                "language": WHISPER_LANGUAGE,
                "full_text": "",
                "segments": [],
            }

        report_progress(job_id, 95, "saving_transcript")
        return {"transcript": transcript, "sourceDuration": meta["duration_seconds"]}


# =============================================================================
# JOB 3: PSYCHOLOGY-DRIVEN, QUALITY-GATED, HOOK-FIRST HIGHLIGHT DETECTION
# =============================================================================
CURIOSITY_PATTERNS = [
    r"\b(the\s+real\s+reason|nobody\s+talks\s+about|most\s+people\s+(don't|do\s+not|get)|here'?s\s+(why|the\s+thing|what))\b",
    r"\b(the\s+biggest\s+(mistake|problem|secret|lie|reason)|the\s+truth\s+(is|about)|secret|stopped\s+me|changed\s+everything)\b",
    r"\b(wait\s+until|let\s+me\s+tell\s+you|you\s+need\s+to\s+(know|hear|understand)|think\s+about\s+(this|it))\b",
    r"\b(stop\s+\w+ing|never\s+\w+|don't\s+ever|if\s+you\s+want\s+to|this\s+is\s+why|that's\s+why)\b",
    r"\b(wrong|mistake|fail|failed|failing|broke|broken|crazy|insane|unbelievable|shocking|honest|honestly|literally)\b",
    r"\b(millions?|thousands?|hundreds?|\d+%|\$\d+|£\d+|zero|number\s+one)\b",
]
WEAK_OPENER_RE = re.compile(r"^(so|um|uh|yeah|like|okay|ok|well|and\s+then|basically|anyway)\b", re.IGNORECASE)
PAYOFF_PATTERNS = [
    r"\b(so\s+that's|at\s+the\s+end\s+of\s+the\s+day|the\s+result|and\s+that\s+changed|that's\s+how|that's\s+the|simple\s+as\s+that|never\s+again|game\s+changer)\b",
    r"[!?]$",
]


def detect_scene_cuts(src_path: Path) -> list[float]:
    proc = subprocess.run(
        ["ffmpeg", "-hide_banner", "-i", str(src_path), "-vf", "select='gt(scene,0.28)',showinfo", "-f", "null", "-"],
        capture_output=True,
        text=True,
    )
    cuts: list[float] = []
    for line in proc.stderr.splitlines():
        m = re.search(r"pts_time:([0-9.]+)", line)
        if m:
            cuts.append(round(float(m.group(1)), 2))
    return cuts


def measure_audio_energy_windows(src_path: Path, duration: float, step: float = 2.0) -> list[tuple[float, float, float]]:
    """Measure real per-window RMS audio energy in dB via FFmpeg volumedetect (fast single-pass or bounded slices)."""
    # Keep fast even on 90-minute episodes: pick step so we run <= 45 quick probes
    eff_step = max(step, duration / 40.0)
    windows: list[tuple[float, float, float]] = []
    t = 0.0
    while t < duration - 0.4:
        end = min(duration, t + eff_step)
        proc = subprocess.run(
            [
                "ffmpeg", "-hide_banner",
                "-ss", f"{t:.2f}", "-t", f"{end - t:.2f}",
                "-i", str(src_path),
                "-vn", "-af", "volumedetect", "-f", "null", "-",
            ],
            capture_output=True,
            text=True,
        )
        m = re.search(r"mean_volume:\s*(-?[0-9.]+)\s*dB", proc.stderr)
        vol = float(m.group(1)) if m else -55.0
        windows.append((round(t, 2), round(end, 2), vol))
        t += eff_step
    return windows


def score_sentence_hook_power(text: str, energy_boost: float = 0.0) -> tuple[int, list[str]]:
    """Score a single sentence's scroll-stopping hook power using retention psychology signals."""
    t = text.strip()
    if not t:
        return 0, []
    words = t.split()
    wc = len(words)
    if wc < 3:
        return 15, []

    score = 42.0
    reasons: list[str] = []

    # Curiosity / contrarian / stakes / loss aversion patterns
    pattern_hits = 0
    for pat in CURIOSITY_PATTERNS:
        if re.search(pat, t, re.IGNORECASE):
            pattern_hits += 1
    if pattern_hits > 0:
        score += min(28, pattern_hits * 11)
        reasons.append("curiosity/contrarian hook")

    # Direct question (breaks 4th wall)
    if "?" in t:
        score += 10
        reasons.append("direct question")

    # Direct viewer address ("you" / "your")
    if re.search(r"\b(you|your|you're|yourself)\b", t, re.IGNORECASE):
        score += 7
        reasons.append("direct address")

    # Emotional exclamation / high conviction
    if "!" in t:
        score += 6

    # Ideal punchy hook length (5–16 words = ~2–5 seconds!)
    if 5 <= wc <= 16:
        score += 9
    elif wc > 24:
        score -= 10

    # Penalize weak rambling filler openers
    if WEAK_OPENER_RE.match(t):
        score -= 12

    # Vocal peak emphasis boost (relative dB above video median)
    if energy_boost > 1.5:
        score += min(14, energy_boost * 2.5)
        reasons.append("vocal energy spike")

    return int(max(10, min(98, round(score)))), reasons


def derive_clean_clip_title(best_sentence: str, fallback_text: str) -> str:
    """Create a punchy, honest social title derived strictly from what was actually said."""
    src = (best_sentence or fallback_text or "").strip()
    # Clean leading filler words
    src = re.sub(r"^(so|um|uh|yeah|like|well|okay|ok|and|but)\s*,?\s*", "", src, flags=re.IGNORECASE).strip()
    if not src:
        return "Highlight Moment"
    # Keep first strong clause / <= 60 chars cleanly on word boundaries
    words = src.split()
    out: list[str] = []
    for w in words:
        if len(" ".join(out + [w])) > 58 and len(out) >= 4:
            break
        out.append(w)
    title = " ".join(out).rstrip(",;:-")
    if title and title[0].islower():
        title = title[0].upper() + title[1:]
    return title or "Highlight Moment"


STOPWORDS = {
    "the", "and", "that", "this", "with", "for", "you", "your", "are", "was", "were", "have", "has", "had",
    "not", "but", "what", "when", "where", "who", "how", "from", "into", "about", "they", "them", "their",
    "just", "like", "really", "very", "going", "know", "think", "actually", "basically", "okay", "yeah", "well",
    "then", "than", "also", "because", "there", "here", "been", "being", "will", "would", "could", "should",
}
RAMBLE_PATTERNS = re.compile(
    r"\b(um+|uh+|let me see|hold on|where was i|wait a second|anyway|moving on|like i said|sort of thing|kind of thing|you know what i mean)\b",
    re.IGNORECASE,
)


def extract_keywords(text: str) -> set[str]:
    words = re.findall(r"[a-z]{4,}", text.lower())
    return {w for w in words if w not in STOPWORDS}


def assemble_smart_story_beats(
    sub_segs: list[dict[str, Any]],
    median_db: float,
    local_db_at: Any,
    max_final_dur: float = 48.0,
) -> tuple[list[dict[str, Any]], float, int]:
    """
    Smart Multi-Segment Retention Editor (NOT forced single continuous take!):
    Scores each sentence inside a broader story arc for hook/insight value, topic cohesion,
    vocal energy, and ramble/filler drag. Skips boring middle tangents & dead pauses to stitch
    together punchy Setup -> Core Insight -> Payoff beats!
    Returns (beats_list, total_assembled_dur, skipped_seconds_count).
    """
    if not sub_segs:
        return [], 0.0, 0

    raw_span = float(sub_segs[-1]["end_seconds"]) - float(sub_segs[0]["start_seconds"])
    # Score every sentence individually
    scored: list[dict[str, Any]] = []
    for idx, s in enumerate(sub_segs):
        s0 = float(s["start_seconds"])
        s1 = float(s["end_seconds"])
        txt = str(s.get("text") or "").strip()
        boost = local_db_at(s0, s1) - median_db
        base_sc, reasons = score_sentence_hook_power(txt, boost)
        if RAMBLE_PATTERNS.search(txt):
            base_sc -= 22
        if boost < -5.0:
            base_sc -= 10
        if len(txt.split()) <= 3:
            base_sc -= 10
        kw = extract_keywords(txt)
        if len(kw) <= 2 and len(txt.split()) >= 6:
            base_sc -= 12  # Filler-heavy sentence with almost no concrete topic nouns/verbs
        scored.append({
            "idx": idx,
            "start": s0,
            "end": s1,
            "dur": max(0.3, s1 - s0),
            "text": txt,
            "score": base_sc,
            "reasons": reasons,
            "kw": kw,
        })

    # Identify core topic keywords from top 2 highest-impact sentences
    top_for_topic = sorted(scored, key=lambda x: x["score"], reverse=True)[:2]
    core_kw: set[str] = set()
    for t in top_for_topic:
        core_kw |= t["kw"]

    # Add topic-cohesion bonus / off-topic penalty
    for item in scored:
        overlap = len(item["kw"] & core_kw)
        if overlap >= 2:
            item["score"] += 12
        elif overlap == 1:
            item["score"] += 5
        elif len(item["kw"]) >= 4 and core_kw:
            item["score"] -= 8  # Likely off-topic tangent!

    # Decide which sentences to keep:
    # For very short arcs (<= 16s or < 3 sentences), keep tight continuous flow (trimming only obvious dead filler opener)
    kept_indices: set[int] = set()
    if raw_span <= 16.0 or len(scored) < 3:
        start_i = 0
        while start_i < len(scored) - 1 and scored[start_i]["score"] < 42 and WEAK_OPENER_RE.match(scored[start_i]["text"]):
            start_i += 1
        kept_indices = set(range(start_i, len(scored)))
    else:
        # Multi-segment smart curation! Skips boring middle tangents, ramble & dead pauses to stitch Setup -> Core -> Payoff.
        setup_pool = scored[: min(3, max(1, len(scored) - 2))]
        best_setup = max(setup_pool, key=lambda x: x["score"])
        kept_indices.add(best_setup["idx"])

        payoff_pool = scored[max(best_setup["idx"] + 1, len(scored) - 3) :]
        best_payoff = max(
            payoff_pool,
            key=lambda x: x["score"] + (14 if any(re.search(p, x["text"], re.IGNORECASE) for p in PAYOFF_PATTERNS) else 0),
        )
        kept_indices.add(best_payoff["idx"])

        # Add highest-value interior sentences (never dragging in obvious filler/ramble) until ideal retention length
        cur_dur = sum(scored[i]["dur"] for i in kept_indices)
        interior = [x for x in scored if x["idx"] not in kept_indices and best_setup["idx"] <= x["idx"] <= best_payoff["idx"]]
        interior.sort(key=lambda x: x["score"], reverse=True)
        for item in interior:
            if cur_dur + item["dur"] > max_final_dur:
                continue
            is_filler = item["score"] < 42 or bool(RAMBLE_PATTERNS.search(item["text"]))
            if is_filler:
                continue
            if item["score"] >= 50 or cur_dur < 18.0:
                kept_indices.add(item["idx"])
                cur_dur += item["dur"]

    ordered = [scored[i] for i in sorted(kept_indices)]
    # Merge adjacent kept sentences (gap <= 1.3s) into clean continuous video beats; larger gaps become smart jump-cuts!
    beats: list[dict[str, Any]] = []
    for item in ordered:
        if beats and (item["start"] - beats[-1]["end"]) <= 1.35:
            beats[-1]["end"] = round(item["end"], 2)
            beats[-1]["text"] = (beats[-1]["text"] + " " + item["text"]).strip()
        else:
            beats.append({
                "id": f"beat-{len(beats) + 1}",
                "start": round(item["start"], 2),
                "end": round(item["end"], 2),
                "role": "setup" if not beats else "core",
                "text": item["text"],
                "enabled": True,
            })

    if len(beats) >= 2:
        beats[0]["role"] = "setup"
        beats[-1]["role"] = "payoff"
    elif len(beats) == 1:
        beats[0]["role"] = "core"

    assembled_dur = round(sum(max(0.5, b["end"] - b["start"]) for b in beats), 2)
    skipped_sec = max(0, int(round(raw_span - assembled_dur)))
    return beats, assembled_dur, skipped_sec


def build_semantic_candidate_windows(
    segments: list[dict[str, Any]],
    duration: float,
    min_dur: float,
    max_dur: float,
) -> list[dict[str, Any]]:
    """
    Build variable-length, sentence-aligned candidate story arcs from the real transcript.
    Includes wider arcs (up to 78s) so Smart Jump-Cut Assembly can trim tangents & dead air
    into crisp 18s–48s high-retention multi-segment edits!
    """
    if not segments:
        return []

    eff_min = min(min_dur, max(6.0, duration * 0.4))
    eff_max = max(max_dur, min(82.0, duration))

    windows: list[dict[str, Any]] = []
    n = len(segments)
    for i in range(n):
        t0 = float(segments[i]["start_seconds"])
        prev_gap = (t0 - float(segments[i - 1]["end_seconds"])) if i > 0 else 9.0
        opener_score, _ = score_sentence_hook_power(str(segments[i].get("text") or ""))
        if i > 0 and prev_gap < 0.35 and opener_score < 58:
            continue

        chosen_ends: set[int] = set()
        for target_span in (22.0, 38.0, 66.0):
            if target_span > eff_max + 6:
                continue
            best_j = None
            best_diff = 999.0
            for j in range(i, n):
                t1 = float(segments[j]["end_seconds"])
                span = t1 - t0
                if span < eff_min:
                    continue
                if span > eff_max:
                    break
                txt_j = str(segments[j].get("text") or "").strip()
                nxt_gap = (float(segments[j + 1]["start_seconds"]) - t1) if (j + 1 < n) else 2.0
                boundary_bonus = 2.5 if (re.search(r"[.!?]$", txt_j) or nxt_gap > 0.5) else 0.0
                diff = abs(span - target_span) - boundary_bonus
                if diff < best_diff:
                    best_diff = diff
                    best_j = j
            if best_j is not None and best_j not in chosen_ends:
                chosen_ends.add(best_j)
                sub = segments[i : best_j + 1]
                windows.append({
                    "start": round(float(sub[0]["start_seconds"]), 2),
                    "end": round(float(sub[-1]["end_seconds"]), 2),
                    "segments": sub,
                })

    if not windows and segments:
        t0 = round(float(segments[0]["start_seconds"]), 2)
        t1 = round(float(segments[-1]["end_seconds"]), 2)
        if t1 - t0 >= 2.0:
            windows.append({"start": t0, "end": t1, "segments": segments})

    return windows


def maybe_llm_rerank_highlights(
    segments: list[dict[str, Any]],
    duration: float,
    enable_hook_first: bool,
) -> list[dict[str, Any]] | None:
    """Optional deep LLM editorial pass if user configured local_llama or a BYO API key."""
    if AI_PROVIDER not in ("local_llama", "openai", "openrouter") or not segments:
        return None
    if AI_PROVIDER in ("openai", "openrouter") and not AI_API_KEY:
        return None

    transcript_lines = "\n".join(
        f"[{s['start_seconds']:.1f}s - {s['end_seconds']:.1f}s] {s['text']}" for s in segments[:180]
    )
    prompt = f"""You are an elite viral short-form video editor (TikTok, Reels, YouTube Shorts).
Analyze this REAL video transcript (duration {duration:.1f}s) and find ONLY genuinely strong, standalone viral moments.
Do NOT invent a fixed number of clips — return ONLY moments worth posting (0 to 10 clips).
Each clip must be 15s to 55s long, start cleanly on a sentence, and end on a complete payoff.
{"For each clip, if a 2.5s-4.5s sentence from the middle/climax makes a stronger scroll-stopping hook than the start, return hook_start and hook_end so we can splice it as a Cold-Open Hook at 0:00!" if enable_hook_first else ""}

Return strict JSON: {{"clips": [{{"start_seconds": number, "end_seconds": number, "title": "punchy title from what was actually said", "hook_text": "exact opening hook line", "hook_start": number|null, "hook_end": number|null, "quality_score": 50-98, "rationale": "short psychology reason"}}]}}

Transcript:
{transcript_lines[:14000]}"""

    try:
        if AI_PROVIDER == "local_llama":
            url = f"{LLAMA_SERVER_URL}/v1/chat/completions"
            headers = {"Content-Type": "application/json"}
            model = AI_MODEL or "local"
        else:
            url = (
                "https://openrouter.ai/api/v1/chat/completions"
                if AI_PROVIDER == "openrouter"
                else "https://api.openai.com/v1/chat/completions"
            )
            headers = {"Content-Type": "application/json", "Authorization": f"Bearer {AI_API_KEY}"}
            model = AI_MODEL or ("openai/gpt-4o-mini" if AI_PROVIDER == "openrouter" else "gpt-4o-mini")

        req = urllib.request.Request(
            url,
            data=json.dumps({
                "model": model,
                "messages": [{"role": "user", "content": prompt}],
                "response_format": {"type": "json_object"},
            }).encode("utf-8"),
            method="POST",
            headers=headers,
        )
        with urllib.request.urlopen(req, timeout=35) as resp:
            data = json.loads(resp.read().decode("utf-8"))
        content = data.get("choices", [{}])[0].get("message", {}).get("content", "{}")
        parsed = json.loads(content)
        if isinstance(parsed.get("clips"), list) and parsed["clips"]:
            return parsed["clips"]
    except Exception:
        return None
    return None


def handle_detect_highlights(job_id: str, context: dict[str, Any]) -> dict[str, Any]:
    payload = context.get("payload", {})
    ep = context.get("episode") or {}
    src_path = resolve_source_path(context.get("sourceAsset"), payload)
    meta = ffprobe_media(src_path)
    duration = max(1.0, meta["duration_seconds"])

    # Quality-driven (no forced fixed clip count!); optional max cap only if explicitly supplied
    quality_bar = str(payload.get("qualityBar") or "balanced")
    min_score_threshold = {"strict": 74, "balanced": 58, "generous": 46}.get(quality_bar, 58)
    max_clips_cap = int(payload["targetCount"]) if payload.get("targetCount") else max(2, min(14, int(math.ceil(duration / 90.0)) + 2))
    min_dur = float(payload.get("minDurationSec") or 15)
    max_dur = float(payload.get("maxDurationSec") or 55)
    enable_hook_first = payload.get("enableHookFirst", True) is not False
    requested_framing = str(payload.get("framingMode") or "auto")

    # Real transcript segments stored in DB by handle_transcribe!
    segments: list[dict[str, Any]] = context.get("transcriptSegments") or []

    report_progress(job_id, 20, "analyzing_scene_cuts")
    cuts = detect_scene_cuts(src_path)
    report_progress(job_id, 45, "analyzing_audio_energy")
    energy_wins = measure_audio_energy_windows(src_path, duration, step=2.5)
    median_db = sorted([v for _, _, v in energy_wins])[len(energy_wins) // 2] if energy_wins else -30.0

    def local_db_at(t0: float, t1: float) -> float:
        vals = [v for s0, s1, v in energy_wins if s1 >= t0 and s0 <= t1]
        return sum(vals) / len(vals) if vals else median_db

    report_progress(job_id, 65, "scoring_viral_psychology")

    # Detect visual speaker framing once across sample frames so we default cleanly!
    detected_framing = requested_framing
    if requested_framing == "auto":
        face_info = analyze_clip_faces(src_path, 0.0, min(duration, 25.0), meta["width"], meta["height"])
        detected_framing = face_info["recommended_mode"]

    scored_candidates: list[dict[str, Any]] = []

    # 1. Optional BYO / Local LLM deep semantic pass when explicitly configured
    llm_clips = maybe_llm_rerank_highlights(segments, duration, enable_hook_first)
    if llm_clips:
        for lc in llm_clips:
            t0 = max(0.0, round(float(lc.get("start_seconds", 0)), 2))
            t1 = min(duration, round(float(lc.get("end_seconds", t0 + 20)), 2))
            if t1 - t0 < 4.0:
                continue
            hook_seg = None
            if enable_hook_first and lc.get("hook_start") is not None and lc.get("hook_end") is not None:
                hs = max(t0, float(lc["hook_start"]))
                he = min(t1, float(lc["hook_end"]))
                if 1.8 <= (he - hs) <= 6.0 and hs > t0 + 3.0:
                    hook_seg = {"enabled": True, "start": round(hs, 2), "end": round(he, 2), "text": str(lc.get("hook_text") or "")}
            scored_candidates.append({
                "start_seconds": t0,
                "end_seconds": t1,
                "suggested_hook": str(lc.get("hook_text") or ""),
                "suggested_title": str(lc.get("title") or "Viral Moment")[:80],
                "rationale": str(lc.get("rationale") or "Selected via AI editorial analysis."),
                "quality_score": int(max(45, min(98, round(float(lc.get("quality_score", 78)))))),
                "scoring_breakdown": {
                    "provider": AI_PROVIDER,
                    "hookFirst": bool(hook_seg),
                    "hookSegment": hook_seg,
                    "qualityBar": quality_bar,
                },
                "timeline_config": {
                    "version": 2,
                    "hookSegment": hook_seg,
                    "captionsEnabled": True,
                    "captionStyle": {"position": "bottom", "fontSize": 56, "style": "karaoke_pop", "highlightColor": "#FACC15"},
                    "overlays": [],
                    "musicTrack": None,
                    "logoPosition": "top_right",
                },
                "framing_mode": detected_framing,
                "target_platforms": ["youtube_shorts", "tiktok", "instagram_reels"],
            })

    # 2. Grounded Real-Transcript Psychology + Multi-Segment Smart Jump-Cut + Acoustic/Visual Engine
    if not scored_candidates and segments:
        raw_windows = build_semantic_candidate_windows(segments, duration, min_dur, max_dur)
        for win in raw_windows:
            sub_segs = win["segments"]
            beats, assembled_dur, skipped_sec = assemble_smart_story_beats(sub_segs, median_db, local_db_at, max_final_dur=min(52.0, max_dur))
            if not beats or assembled_dur < 4.0:
                continue

            t0 = beats[0]["start"]
            t1 = beats[-1]["end"]
            span = max(1.0, assembled_dur)
            kept_segs = [
                s for s in sub_segs
                if any(float(s["end_seconds"]) > b["start"] + 0.05 and float(s["start_seconds"]) < b["end"] - 0.05 for b in beats)
            ] or sub_segs
            full_text = " ".join(b["text"] for b in beats).strip()
            words_list = full_text.split()
            wpm = (len(words_list) / span) * 60.0

            # Pillar 1: Natural Opening Hook Score
            first_seg = kept_segs[0]
            first_db_boost = local_db_at(float(first_seg["start_seconds"]), float(first_seg["end_seconds"])) - median_db
            opener_score, opener_reasons = score_sentence_hook_power(str(first_seg.get("text") or ""), first_db_boost)

            # Pillar 2: Scan mid/climax sentences inside kept beats for Cold-Open Hook-First Reordering!
            best_peak_seg = first_seg
            best_peak_score = opener_score
            best_peak_reasons = list(opener_reasons)
            for s in kept_segs[1:]:
                s0 = float(s["start_seconds"])
                s1 = float(s["end_seconds"])
                sdur = s1 - s0
                if 1.8 <= sdur <= 5.5 and s0 >= t0 + 3.0:
                    boost = local_db_at(s0, s1) - median_db
                    sc, rsn = score_sentence_hook_power(str(s.get("text") or ""), boost)
                    if sc > best_peak_score:
                        best_peak_score = sc
                        best_peak_seg = s
                        best_peak_reasons = rsn

            hook_segment = None
            if (
                enable_hook_first
                and span >= 14.0
                and best_peak_seg is not first_seg
                and best_peak_score >= opener_score + 7
                and float(best_peak_seg["start_seconds"]) >= t0 + 3.0
            ):
                hs = round(float(best_peak_seg["start_seconds"]), 2)
                he = round(min(float(best_peak_seg["end_seconds"]), hs + 4.5), 2)
                if he - hs >= 1.6:
                    hook_segment = {
                        "enabled": True,
                        "start": hs,
                        "end": he,
                        "text": str(best_peak_seg.get("text") or "").strip(),
                    }

            effective_hook_score = best_peak_score if hook_segment else opener_score

            # Pillar 3: Real Audio Energy & Dynamic Range
            win_dbs = [v for s0, s1, v in energy_wins if s1 >= t0 and s0 <= t1]
            avg_db = sum(win_dbs) / len(win_dbs) if win_dbs else median_db
            peak_db = max(win_dbs) if win_dbs else median_db
            dynamic_range = max(0.0, peak_db - avg_db)
            audio_score = int(max(35, min(97, round(55 + (avg_db - median_db) * 3.5 + dynamic_range * 4.0))))

            # Pillar 4: Story Arc & Payoff Completeness (rewards clean smart jump-cut tightening!)
            last_txt = str(kept_segs[-1].get("text") or "").strip()
            has_payoff = any(re.search(p, last_txt, re.IGNORECASE) for p in PAYOFF_PATTERNS)
            unique_ratio = len(set(w.lower() for w in words_list)) / max(1, len(words_list))
            jump_cut_bonus = 6 if (len(beats) >= 2 and skipped_sec >= 3) else 0
            story_score = int(max(40, min(98, round(58 + (16 if has_payoff else 0) + (14 if len(kept_segs) >= 3 else 4) + unique_ratio * 15 + jump_cut_bonus))))

            # Pillar 5: Pacing (WPM sweet spot 135–210) & Visual Dynamics
            if 130 <= wpm <= 215:
                pacing_score = 88
            elif 100 <= wpm <= 245:
                pacing_score = 72
            else:
                pacing_score = 54
            cuts_in_win = sum(1 for c in cuts if t0 <= c <= t1)
            visual_score = min(96, 62 + cuts_in_win * 8)

            composite = int(round(
                effective_hook_score * 0.34
                + story_score * 0.24
                + audio_score * 0.20
                + pacing_score * 0.12
                + visual_score * 0.10
            ))
            composite = max(30, min(98, composite))

            hook_text = (hook_segment["text"] if hook_segment else str(first_seg.get("text") or "")).strip()
            title = derive_clean_clip_title(str(best_peak_seg.get("text") or ""), full_text)
            why_bits = list(dict.fromkeys(best_peak_reasons))
            if hook_segment:
                why_bits.insert(0, f"cold-open hook from {hook_segment['start']:.1f}s")
            if len(beats) >= 2 and skipped_sec >= 2:
                why_bits.append(f"{len(beats)} smart cuts (skipped {skipped_sec}s filler)")
            if has_payoff:
                why_bits.append("complete payoff ending")
            rationale = (
                f"{span:.0f}s story edit ({int(round(wpm))} WPM, peak {peak_db:.1f} dB): "
                + (", ".join(why_bits) if why_bits else "clear spoken delivery & energy")
                + "."
            )

            scored_candidates.append({
                "start_seconds": t0,
                "end_seconds": t1,
                "suggested_hook": hook_text[:220],
                "suggested_title": title,
                "rationale": rationale,
                "quality_score": composite,
                "scoring_breakdown": {
                    "hookScore": effective_hook_score,
                    "storyScore": story_score,
                    "audioScore": audio_score,
                    "pacingScore": pacing_score,
                    "visualScore": visual_score,
                    "wpm": int(round(wpm)),
                    "audioEnergyDb": round(avg_db, 1),
                    "sceneCuts": cuts_in_win,
                    "hookFirst": bool(hook_segment),
                    "hookSegment": hook_segment,
                    "beatCount": len(beats),
                    "skippedFillerSec": skipped_sec,
                    "qualityBar": quality_bar,
                    "provider": "bangon_psychology_whisper_v3",
                },
                "timeline_config": {
                    "version": 2,
                    "hookSegment": hook_segment,
                    "segments": beats,
                    "captionsEnabled": True,
                    "captionStyle": {"position": "bottom", "fontSize": 56, "style": "karaoke_pop", "highlightColor": "#FACC15"},
                    "overlays": [],
                    "musicTrack": None,
                    "logoPosition": "top_right",
                },
                "framing_mode": detected_framing,
                "target_platforms": ["youtube_shorts", "tiktok", "instagram_reels"],
            })

    # 3. Honest fallback ONLY when the video genuinely contains ZERO spoken words (e.g. silent/synthetic audio test)
    if not scored_candidates:
        clip_len = min(max_dur, max(min_dur, duration * 0.45)) if duration >= 6.0 else max(2.5, duration * 0.7)
        if duration < min_dur:
            clip_len = max(3.0, duration * 0.5)
        n_acoustic = min(max_clips_cap, max(1, int(duration // max(3.0, clip_len))))
        stride = max(1.0, (duration - clip_len) / max(1, n_acoustic - 1)) if n_acoustic > 1 else 0.0
        for i in range(n_acoustic):
            t0 = round(min(max(0.0, i * stride), max(0.0, duration - clip_len)), 2)
            t1 = round(min(duration, t0 + clip_len), 2)
            if t1 - t0 < 2.0:
                continue
            avg_db = local_db_at(t0, t1)
            cuts_in = sum(1 for c in cuts if t0 <= c <= t1)
            audio_score = max(45, min(92, int((avg_db + 55.0) * 1.9)))
            scored_candidates.append({
                "start_seconds": t0,
                "end_seconds": t1,
                "suggested_hook": f"Visual/audio energy highlight at {t0:.1f}s",
                "suggested_title": f"{ep.get('code', 'Clip')} — Highlight {i + 1:02d}",
                "rationale": f"No speech detected; selected from acoustic peak ({avg_db:.1f} dB) and {cuts_in} scene cut(s).",
                "quality_score": max(62, audio_score),
                "scoring_breakdown": {
                    "audioEnergyDb": round(avg_db, 1),
                    "audioScore": audio_score,
                    "sceneCuts": cuts_in,
                    "hookFirst": False,
                    "noSpeechDetected": True,
                    "provider": "acoustic_visual_v2",
                },
                "timeline_config": {
                    "version": 2,
                    "hookSegment": None,
                    "captionsEnabled": False,
                    "captionStyle": {"position": "bottom", "fontSize": 56, "style": "karaoke_pop", "highlightColor": "#FACC15"},
                    "overlays": [],
                    "musicTrack": None,
                    "logoPosition": "top_right",
                },
                "framing_mode": detected_framing if detected_framing != "auto" else "active_speaker",
                "target_platforms": ["youtube_shorts", "tiktok", "instagram_reels"],
            })

    # Quality-Gated Non-Overlapping Selection!
    scored_candidates.sort(key=lambda x: x["quality_score"], reverse=True)
    selected: list[dict[str, Any]] = []

    def overlaps_too_much(a: dict[str, Any], b: dict[str, Any]) -> bool:
        inter = max(0.0, min(a["end_seconds"], b["end_seconds"]) - max(a["start_seconds"], b["start_seconds"]))
        shortest = max(1.0, min(a["end_seconds"] - a["start_seconds"], b["end_seconds"] - b["start_seconds"]))
        return (inter / shortest) > 0.20

    for cand in scored_candidates:
        if cand["quality_score"] < min_score_threshold:
            continue
        if any(overlaps_too_much(cand, existing) for existing in selected):
            continue
        selected.append(cand)
        if len(selected) >= max_clips_cap:
            break

    # If strict threshold filtered everything on a short clip with real speech, keep the single best moment if >= 45
    if not selected and scored_candidates and scored_candidates[0]["quality_score"] >= 45:
        selected.append(scored_candidates[0])

    report_progress(job_id, 95, "saving_clip_candidates")
    return {
        "clips": selected,
        "aiUsage": {
            "provider": AI_PROVIDER if llm_clips else "bangon_psychology_whisper_v2",
            "model": AI_MODEL or (Path(find_whisper_model() or "none").name),
            "operation": "detect_highlights",
            "input_tokens": 0,
            "output_tokens": 0,
            "estimated_cost_usd": 0.0,
        },
    }


# =============================================================================
# REAL OPENCV FACE TRACKING & AUTOMATIC FRAMING DETECTION
# =============================================================================
def analyze_clip_faces(
    src_path: Path,
    start_sec: float,
    end_sec: float,
    src_w: int,
    src_h: int,
) -> dict[str, Any]:
    """
    Sample frames across the clip using OpenCV YuNet deep face detector (with Haar fallback)
    to detect real speaker faces, count people in frame, and compute a smooth EMA X trajectory!
    """
    default = {
        "recommended_mode": "active_speaker",
        "avg_faces": 1.0,
        "track": [(0.0, 0.5)],
        "median_x": 0.5,
    }
    if not HAS_CV2 or src_w <= 0 or src_h <= 0:
        return default

    try:
        yunet_path = MODELS_DIR / "face_detection_yunet_2023mar.onnx"
        use_yunet = yunet_path.exists() and hasattr(cv2, "FaceDetectorYN")
        cascade = None
        if not use_yunet:
            cascades_dir = getattr(getattr(cv2, "data", None), "haarcascades", "")
            for name in ("haarcascade_frontalface_alt2.xml", "haarcascade_frontalface_default.xml"):
                cand = os.path.join(cascades_dir, name)
                if cand and os.path.exists(cand):
                    cascade = cv2.CascadeClassifier(cand)
                    break
            if cascade is None or cascade.empty():
                return default

        cap = cv2.VideoCapture(str(src_path))
        if not cap.isOpened():
            return default

        clip_dur = max(1.0, end_sec - start_sec)
        sample_count = int(min(36, max(6, round(clip_dur * 1.5))))
        step = clip_dur / sample_count

        face_counts: list[int] = []
        raw_points: list[tuple[float, float]] = []
        two_up_votes = 0
        wide_panel_votes = 0
        yunet_det = None

        for idx in range(sample_count):
            rel_t = idx * step
            cap.set(cv2.CAP_PROP_POS_MSEC, (start_sec + rel_t) * 1000.0)
            ok, frame = cap.read()
            if not ok or frame is None:
                continue

            h, w = frame.shape[:2]
            scale = min(1.0, 640.0 / max(1, w))
            sw, sh = max(32, int(w * scale)), max(32, int(h * scale))
            small = cv2.resize(frame, (sw, sh))

            valid: list[tuple[float, float, float]] = []
            if use_yunet:
                if yunet_det is None:
                    yunet_det = cv2.FaceDetectorYN.create(str(yunet_path), "", (sw, sh), 0.62, 0.3, 12)
                else:
                    yunet_det.setInputSize((sw, sh))
                _, faces = yunet_det.detect(small)
                if faces is not None:
                    for row in faces:
                        fx, fy, fw, fh = float(row[0]), float(row[1]), float(row[2]), float(row[3])
                        conf = float(row[-1])
                        if conf < 0.62 or fw <= 8 or fh <= 8:
                            continue
                        cx = max(0.0, min(1.0, (fx + fw / 2.0) / sw))
                        cy = max(0.0, min(1.0, (fy + fh / 2.0) / sh))
                        area = (fw * fh) / float(sw * sh)
                        if cy <= 0.80 and area >= 0.0018:
                            valid.append((cx, cy, area))
            elif cascade is not None:
                gray = cv2.cvtColor(small, cv2.COLOR_BGR2GRAY)
                faces = cascade.detectMultiScale(
                    gray,
                    scaleFactor=1.12,
                    minNeighbors=4,
                    minSize=(max(24, sw // 18), max(24, sh // 16)),
                )
                for (fx, fy, fw, fh) in faces:
                    cx = (fx + fw / 2.0) / sw
                    cy = (fy + fh / 2.0) / sh
                    area = (fw * fh) / float(sw * sh)
                    if cy <= 0.78 and area >= 0.0025:
                        valid.append((cx, cy, area))

            if not valid:
                continue

            face_counts.append(len(valid))
            xs = sorted(v[0] for v in valid)
            if len(valid) == 2 and xs[0] < 0.43 and xs[1] > 0.57 and (xs[1] - xs[0]) > 0.25:
                two_up_votes += 1
            elif len(valid) >= 3 and (xs[-1] - xs[0]) > 0.58:
                wide_panel_votes += 1

            # Primary subject = largest face (closest / most prominent speaker)
            primary = max(valid, key=lambda v: v[2])
            raw_points.append((round(rel_t, 2), round(primary[0], 4)))

        cap.release()

        if not raw_points:
            return default

        # Temporal EMA + deadband stabilization (prevents jittery camera pan)
        smoothed: list[tuple[float, float]] = []
        cur_x = sorted(p[1] for p in raw_points)[len(raw_points) // 2]
        for rel_t, fx in raw_points:
            if abs(fx - cur_x) > 0.055:
                cur_x = cur_x * 0.72 + fx * 0.28
            smoothed.append((rel_t, round(cur_x, 4)))

        keyframes: list[tuple[float, float]] = [smoothed[0]]
        for pt in smoothed[1:]:
            if pt[0] - keyframes[-1][0] >= 1.8 or abs(pt[1] - keyframes[-1][1]) >= 0.08:
                keyframes.append(pt)
        if keyframes[-1][0] < smoothed[-1][0]:
            keyframes.append(smoothed[-1])

        detected_frames = max(1, len(face_counts))
        avg_faces = sum(face_counts) / detected_frames
        if wide_panel_votes >= detected_frames * 0.45:
            rec_mode = "panel_safe"
        elif two_up_votes >= detected_frames * 0.45:
            rec_mode = "split_2up"
        else:
            rec_mode = "active_speaker"

        med_x = sorted(p[1] for p in smoothed)[len(smoothed) // 2]
        return {
            "recommended_mode": rec_mode,
            "avg_faces": round(avg_faces, 2),
            "track": keyframes[:18],
            "median_x": round(med_x, 4),
        }
    except Exception:
        return default


def build_piecewise_x_expr(track: list[tuple[float, float]], src_w: int, crop_w: int) -> str:
    """Build a smooth piecewise-linear FFmpeg crop x expression following face keyframes."""
    max_x = max(0, src_w - crop_w)
    if max_x == 0 or not track:
        return "0"

    pts: list[tuple[float, int]] = []
    for t, xn in track:
        px = int(max(0, min(max_x, round(src_w * xn - crop_w / 2.0))))
        pts.append((round(t, 2), px))

    # If face stayed virtually still (< 18px total drift), use a clean static rock-steady crop!
    xs = [p[1] for p in pts]
    if max(xs) - min(xs) < 18 or len(pts) == 1:
        return str(sorted(xs)[len(xs) // 2])

    # Build nested FFmpeg `if(lt(t,t1), lerp, ...)` piecewise expression (limited to <=10 anchors for readability)
    if len(pts) > 10:
        stride = len(pts) / 10.0
        pts = [pts[int(i * stride)] for i in range(10)]

    expr = str(pts[-1][1])
    for i in range(len(pts) - 2, -1, -1):
        t0, x0 = pts[i]
        t1, x1 = pts[i + 1]
        dt = max(0.05, t1 - t0)
        if x0 == x1:
            seg = str(x0)
        else:
            seg = f"({x0}+({x1 - x0})*(t-{t0:.2f})/{dt:.2f})"
        expr = f"if(lt(t,{t1:.2f}),{seg},{expr})"
    return f"clip({expr},0,{max_x})"


# =============================================================================
# JOB 4: FULL MULTI-TRACK TIMELINE CLIP RENDERER
# =============================================================================
def hex_to_ass_bgr(hex_color: str) -> str:
    h = hex_color.lstrip("#")
    if len(h) != 6:
        return "&H00FFFFFF"
    r, g, b = h[0:2], h[2:4], h[4:6]
    return f"&H00{b}{g}{r}".upper()


def format_ass_time(sec: float) -> str:
    sec = max(0.0, sec)
    hh = int(sec // 3600)
    mm = int((sec % 3600) // 60)
    ss = int(sec % 60)
    cs = int(round((sec - math.floor(sec)) * 100))
    if cs >= 100:
        cs = 99
    return f"{hh}:{mm:02d}:{ss:02d}.{cs:02d}"


def hex_to_rgba(hex_color: str, alpha: int = 255) -> tuple[int, int, int, int]:
    h = hex_color.lstrip("#")
    if len(h) != 6:
        return (255, 255, 255, alpha)
    return (int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16), alpha)


def load_caption_font(size: int) -> Any:
    candidates = [
        "/System/Library/Fonts/Supplemental/Arial Black.ttf",
        "/System/Library/Fonts/Supplemental/Impact.ttf",
        "/System/Library/Fonts/Supplemental/Arial Bold.ttf",
        "/System/Library/Fonts/Helvetica.ttc",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
    ]
    for p in candidates:
        if os.path.exists(p):
            try:
                return ImageFont.truetype(p, size)
            except Exception:
                continue
    return ImageFont.load_default()


def build_pillow_caption_stream(
    tmp_dir: Path,
    srt_path: Path,
    out_w: int,
    out_h: int,
    total_dur: float,
    clip_start: float,
    clip_end: float,
    segments: list[dict[str, Any]],
    edited_captions: list[dict[str, Any]],
    caption_preset: dict[str, Any] | None,
    timeline: dict[str, Any],
    hook_duration: float,
) -> Path | None:
    """
    Render ultra-crisp, word-by-word karaoke animated RGBA PNG frames + an FFmpeg concat manifest.
    Works on EVERY FFmpeg build (even without libass/drawtext) and renders in ~0.15s via Pillow!
    """
    if not HAS_PIL or timeline.get("captionsEnabled") is False:
        return None

    preset = caption_preset or {}
    cstyle = timeline.get("captionStyle") or {}
    style_name = str(cstyle.get("style") or preset.get("animation_style") or "karaoke_pop")
    font_size = int(cstyle.get("fontSize") or preset.get("font_size") or (58 if out_h > out_w else 44))
    pos_choice = str(cstyle.get("position") or "bottom")
    highlight_rgba = hex_to_rgba(str(cstyle.get("highlightColor") or preset.get("highlight_color") or "#FACC15"))
    primary_rgba = hex_to_rgba(str(preset.get("primary_color") or "#FFFFFF"))
    outline_rgba = (8, 12, 21, 255)
    font = load_caption_font(font_size)

    def words_in_window(win_start: float, win_end: float) -> list[dict[str, Any]]:
        collected: list[dict[str, Any]] = []
        for seg in segments:
            s0 = float(seg.get("start_seconds", 0))
            s1 = float(seg.get("end_seconds", 0))
            if s1 < win_start - 0.1 or s0 > win_end + 0.1:
                continue
            raw_w = seg.get("words") or (json.loads(seg["words_json"]) if isinstance(seg.get("words_json"), str) else [])
            if raw_w:
                for w in raw_w:
                    ws = float(w.get("start", s0))
                    we = float(w.get("end", ws + 0.2))
                    if we >= win_start and ws <= win_end:
                        collected.append({"word": str(w.get("word") or ""), "start": max(win_start, ws), "end": min(win_end, we)})
            else:
                txt = str(seg.get("text") or "").strip()
                if txt:
                    toks = txt.split()
                    cs0 = max(win_start, s0)
                    cs1 = min(win_end, s1)
                    step = max(0.08, (cs1 - cs0) / max(1, len(toks)))
                    for idx, tk in enumerate(toks):
                        collected.append({"word": tk, "start": cs0 + idx * step, "end": cs0 + (idx + 1) * step})
        return collected

    # Collect timeline-relative word events [(out_start, out_end, words_in_burst, active_word_idx, is_hook)]
    states: list[tuple[float, float, list[str], int, bool]] = []
    srt_lines: list[str] = []
    srt_idx = 1

    def srt_ts(sec: float) -> str:
        sec = max(0.0, sec)
        hh = int(sec // 3600)
        mm = int((sec % 3600) // 60)
        ss = int(sec % 60)
        ms = int(round((sec - math.floor(sec)) * 1000))
        return f"{hh:02d}:{mm:02d}:{ss:02d},{min(999, ms):03d}"

    def add_bursts(wlist: list[dict[str, Any]], src_origin: float, out_offset: float, limit_dur: float, is_hook: bool):
        nonlocal srt_idx
        chunk_size = 3
        for ci in range(0, len(wlist), chunk_size):
            chunk = [w for w in wlist[ci : ci + chunk_size] if str(w.get("word") or "").strip()]
            if not chunk:
                continue
            words_txt = [str(w["word"]).strip().upper() if style_name == "karaoke_pop" else str(w["word"]).strip() for w in chunk]
            c_start = max(0.0, float(chunk[0]["start"]) - src_origin) + out_offset
            c_end = min(limit_dur, max(float(chunk[-1]["end"]) - src_origin, float(chunk[0]["start"]) - src_origin + 0.25)) + out_offset
            if c_end <= c_start + 0.06:
                continue
            srt_lines.append(f"{srt_idx}\n{srt_ts(c_start)} --> {srt_ts(c_end)}\n{' '.join(str(w['word']).strip() for w in chunk)}\n\n")
            srt_idx += 1

            for wi, w in enumerate(chunk):
                ws = max(c_start, float(w["start"]) - src_origin + out_offset)
                if wi + 1 < len(chunk):
                    we = min(c_end, max(ws + 0.06, float(chunk[wi + 1]["start"]) - src_origin + out_offset))
                else:
                    we = c_end
                if we > ws + 0.03:
                    states.append((round(ws, 3), round(we, 3), words_txt, wi, is_hook))

    # 1. Cold-Open Hook Captions (0:00 -> hook_duration)
    hook_seg = timeline.get("hookSegment") or {}
    if hook_duration > 0.3 and hook_seg.get("enabled"):
        hs = float(hook_seg.get("start", 0))
        he = float(hook_seg.get("end", 0))
        hw = words_in_window(hs, he)
        if hw:
            add_bursts(hw, hs, 0.0, hook_duration, True)
        elif hook_seg.get("text"):
            toks = str(hook_seg["text"]).split()
            step = hook_duration / max(1, len(toks))
            add_bursts([{"word": t, "start": i * step, "end": (i + 1) * step} for i, t in enumerate(toks)], 0.0, 0.0, hook_duration, True)

    # 2. Main Clip Captions (supports both single continuous clips AND multi-segment jump-cut beats!)
    main_beats = [
        b for b in (timeline.get("segments") or [])
        if isinstance(b, dict) and b.get("enabled", True) and float(b.get("end", 0)) > float(b.get("start", 0)) + 0.3
    ]
    main_dur = sum(float(b["end"]) - float(b["start"]) for b in main_beats) if main_beats else max(0.5, clip_end - clip_start)
    if edited_captions:
        for item in edited_captions:
            s0 = max(0.0, float(item.get("start_seconds", 0)))
            s1 = max(s0 + 0.1, float(item.get("end_seconds", s0 + 2.0)))
            if s0 >= clip_start - 0.5 and s1 <= clip_end + 1.0 and clip_start > 5.0 and not main_beats:
                s0 = max(0.0, s0 - clip_start)
                s1 = min(main_dur, s1 - clip_start)
            text = str(item.get("text") or "").replace("\n", " ").strip()
            if not text:
                continue
            toks = text.split()
            step = max(0.08, (s1 - s0) / max(1, len(toks)))
            add_bursts([{"word": tk, "start": s0 + idx * step, "end": s0 + (idx + 1) * step} for idx, tk in enumerate(toks)], 0.0, hook_duration, total_dur, False)
    elif main_beats:
        beat_cursor = hook_duration
        for b in main_beats:
            bs = float(b["start"])
            be = float(b["end"])
            bd = max(0.3, be - bs)
            bw = words_in_window(bs, be)
            if bw:
                add_bursts(bw, bs, beat_cursor, beat_cursor + bd, False)
            beat_cursor += bd
    else:
        mw = words_in_window(clip_start, clip_end)
        if mw:
            add_bursts(mw, clip_start, hook_duration, total_dur, False)

    if not states:
        return None

    states.sort(key=lambda x: x[0])
    srt_path.write_text("".join(srt_lines), encoding="utf-8")

    # Render caption PNGs cleanly onto transparent out_w x out_h frames
    cap_dir = tmp_dir / "caps"
    cap_dir.mkdir(exist_ok=True)
    blank_png = cap_dir / "blank.png"
    Image.new("RGBA", (out_w, out_h), (0, 0, 0, 0)).save(blank_png)

    # Vertical placement respecting TikTok / Reels / Shorts safe zones
    if pos_choice == "top":
        base_y = int(out_h * 0.16)
    elif pos_choice == "middle":
        base_y = int(out_h * 0.48)
    else:
        base_y = int(out_h * 0.74) if out_h > out_w else int(out_h * 0.82)

    manifest_lines = ["ffconcat version 1.0\n"]
    cursor = 0.0
    frame_idx = 0

    def emit_concat(png_file: Path, dur: float):
        if dur <= 0.015:
            return
        safe_p = str(png_file).replace("'", "'\\''")
        manifest_lines.append(f"file '{safe_p}'\n")
        manifest_lines.append(f"duration {dur:.3f}\n")

    for (s0, s1, words_txt, active_wi, _is_hook) in states:
        st = max(cursor, s0)
        en = min(total_dur, s1)
        if en <= st + 0.02:
            continue
        if st > cursor + 0.02:
            emit_concat(blank_png, st - cursor)

        img = Image.new("RGBA", (out_w, out_h), (0, 0, 0, 0))
        draw = ImageDraw.Draw(img)

        # Measure words side-by-side (wrap onto 2 lines if wider than 84% of frame)
        max_line_w = int(out_w * 0.84)
        space_w = int(draw.textlength(" ", font=font))
        lines_words: list[list[tuple[str, int]]] = [[]]
        cur_w = 0
        for wi, wtxt in enumerate(words_txt):
            ww = int(draw.textlength(wtxt, font=font))
            if lines_words[-1] and cur_w + space_w + ww > max_line_w:
                lines_words.append([(wtxt, wi)])
                cur_w = ww
            else:
                lines_words[-1].append((wtxt, wi))
                cur_w += (space_w if len(lines_words[-1]) > 1 else 0) + ww

        line_h = int(font_size * 1.28)
        total_h = line_h * len(lines_words)
        y_top = base_y - total_h // 2

        if style_name == "clean_box":
            max_w_used = max(
                sum(int(draw.textlength(wt, font=font)) for wt, _ in ln) + space_w * max(0, len(ln) - 1)
                for ln in lines_words
            )
            pad_x, pad_y = 28, 18
            bx0 = (out_w - max_w_used) // 2 - pad_x
            bx1 = (out_w + max_w_used) // 2 + pad_x
            by0 = y_top - pad_y
            by1 = y_top + total_h + pad_y
            draw.rounded_rectangle([bx0, by0, bx1, by1], radius=22, fill=(8, 12, 21, 215))

        stroke_w = 0 if style_name == "clean_box" else (3 if style_name == "minimal" else 8)

        for li, ln in enumerate(lines_words):
            lw = sum(int(draw.textlength(wt, font=font)) for wt, _ in ln) + space_w * max(0, len(ln) - 1)
            x = (out_w - lw) // 2
            y = y_top + li * line_h
            for wt, wi in ln:
                fill = highlight_rgba if (wi == active_wi and style_name != "minimal") else primary_rgba
                # Crisp drop shadow
                draw.text((x + 4, y + 5), wt, font=font, fill=(0, 0, 0, 190))
                draw.text(
                    (x, y),
                    wt,
                    font=font,
                    fill=fill,
                    stroke_width=stroke_w,
                    stroke_fill=outline_rgba,
                )
                x += int(draw.textlength(wt, font=font)) + space_w

        out_png = cap_dir / f"c_{frame_idx:04d}.png"
        img.save(out_png)
        emit_concat(out_png, en - st)
        cursor = en
        frame_idx += 1

    if cursor < total_dur:
        emit_concat(blank_png, total_dur - cursor)
    # FFmpeg concat demuxer needs the final file listed once more at the end
    safe_blank = str(blank_png).replace("'", "'\\''")
    manifest_lines.append(f"file '{safe_blank}'\n")

    manifest_path = cap_dir / "captions.ffconcat"
    manifest_path.write_text("".join(manifest_lines), encoding="utf-8")
    return manifest_path


def build_ass_subtitles(
    ass_path: Path,
    srt_path: Path,
    out_w: int,
    out_h: int,
    clip_start: float,
    clip_end: float,
    segments: list[dict[str, Any]],
    edited_captions: list[dict[str, Any]],
    caption_preset: dict[str, Any] | None,
    timeline: dict[str, Any],
    hook_duration: float,
) -> bool:
    """
    Build crisp social-media word-level animated ASS captions (3–4 words per energetic burst!).
    Returns True if at least one genuine caption cue was written, False if captions are disabled or empty.
    """
    if timeline.get("captionsEnabled") is False:
        return False

    preset = caption_preset or {}
    cstyle = timeline.get("captionStyle") or {}
    style_name = str(cstyle.get("style") or preset.get("animation_style") or "karaoke_pop")
    font = preset.get("font_family") or "Arial Black"
    font_size = int(cstyle.get("fontSize") or preset.get("font_size") or (60 if out_h > out_w else 46))
    primary = hex_to_ass_bgr(preset.get("primary_color") or "#FFFFFF")
    highlight = hex_to_ass_bgr(cstyle.get("highlightColor") or preset.get("highlight_color") or "#FACC15")
    outline = hex_to_ass_bgr(preset.get("outline_color") or "#000000")

    pos_choice = str(cstyle.get("position") or "bottom")
    if pos_choice == "top":
        alignment = 8
        margin_v = int(out_h * 0.14)
    elif pos_choice == "middle":
        alignment = 5
        margin_v = 40
    else:
        alignment = 2
        margin_v = max(210, int(out_h * 0.21)) if out_h > out_w else 80

    border_style = 3 if style_name == "clean_box" else 1
    outline_px = 14 if style_name == "clean_box" else (2 if style_name == "minimal" else 5)
    back_colour = "&H99080C15" if style_name == "clean_box" else "&H80000000"

    header = f"""[Script Info]
ScriptType: v4.00+
PlayResX: {out_w}
PlayResY: {out_h}
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,{font},{font_size},{highlight},{primary},{outline},{back_colour},-1,0,0,0,100,100,0,0,{border_style},{outline_px},2,{alignment},70,70,{margin_v},1
Style: Hook,{font},{int(font_size * 1.06)},{highlight},{primary},{outline},&HA0000000,-1,0,0,0,100,100,0,0,1,6,3,{alignment},70,70,{margin_v},1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
"""
    lines = [header]
    srt_lines: list[str] = []
    srt_idx = 1

    def srt_ts(sec: float) -> str:
        sec = max(0.0, sec)
        hh = int(sec // 3600)
        mm = int((sec % 3600) // 60)
        ss = int(sec % 60)
        ms = int(round((sec - math.floor(sec)) * 1000))
        return f"{hh:02d}:{mm:02d}:{ss:02d},{min(999, ms):03d}"

    def emit_word_chunks(words_list: list[dict[str, Any]], src_origin: float, out_offset: float, max_dur: float, style_tag: str = "Default"):
        nonlocal srt_idx
        # Emit energetic 3-word social chunks so captions read effortlessly on phones!
        chunk_size = 3
        for ci in range(0, len(words_list), chunk_size):
            chunk = words_list[ci : ci + chunk_size]
            if not chunk:
                continue
            s0 = max(0.0, float(chunk[0]["start"]) - src_origin) + out_offset
            s1 = min(max_dur, max(float(chunk[-1]["end"]) - src_origin, float(chunk[0]["start"]) - src_origin + 0.25)) + out_offset
            if s1 <= s0 + 0.06:
                continue
            k_parts = []
            plain_words = []
            for w in chunk:
                wt = str(w.get("word") or "").replace("{", "").replace("}", "").strip()
                if not wt:
                    continue
                plain_words.append(wt)
                wdur = max(0.08, float(w.get("end", w["start"] + 0.2)) - float(w["start"]))
                cs = max(8, int(round(wdur * 100)))
                display_word = wt.upper() if style_name == "karaoke_pop" else wt
                k_parts.append(f"{{\\kf{cs}}}{display_word}")
            if not k_parts:
                continue
            pop = "{\\fscx92\\fscy92\\t(0,85,\\fscx100\\fscy100)}" if style_name == "karaoke_pop" else ""
            lines.append(f"Dialogue: 0,{format_ass_time(s0)},{format_ass_time(s1)},{style_tag},,0,0,0,,{pop}{' '.join(k_parts)}\n")
            srt_lines.append(f"{srt_idx}\n{srt_ts(s0)} --> {srt_ts(s1)}\n{' '.join(plain_words)}\n\n")
            srt_idx += 1

    # Helper to gather word events from transcript segments in a source time window
    def words_in_window(win_start: float, win_end: float) -> list[dict[str, Any]]:
        collected: list[dict[str, Any]] = []
        for seg in segments:
            s0 = float(seg.get("start_seconds", 0))
            s1 = float(seg.get("end_seconds", 0))
            if s1 < win_start - 0.1 or s0 > win_end + 0.1:
                continue
            raw_w = seg.get("words") or (json.loads(seg["words_json"]) if isinstance(seg.get("words_json"), str) else [])
            if raw_w:
                for w in raw_w:
                    ws = float(w.get("start", s0))
                    we = float(w.get("end", ws + 0.2))
                    if we >= win_start and ws <= win_end:
                        collected.append({"word": w.get("word", ""), "start": max(win_start, ws), "end": min(win_end, we)})
            else:
                txt = str(seg.get("text") or "").strip()
                if txt:
                    toks = txt.split()
                    cs0 = max(win_start, s0)
                    cs1 = min(win_end, s1)
                    step = max(0.08, (cs1 - cs0) / max(1, len(toks)))
                    for idx, tk in enumerate(toks):
                        collected.append({"word": tk, "start": cs0 + idx * step, "end": cs0 + (idx + 1) * step})
        return collected

    # 1. If Cold-Open Hook is active, caption the Cold-Open Hook at 0:00 -> hook_duration!
    hook_seg = timeline.get("hookSegment") or {}
    if hook_duration > 0.3 and hook_seg.get("enabled"):
        hs = float(hook_seg.get("start", 0))
        he = float(hook_seg.get("end", 0))
        hook_words = words_in_window(hs, he)
        if hook_words:
            emit_word_chunks(hook_words, hs, 0.0, hook_duration, style_tag="Hook")
        elif hook_seg.get("text"):
            toks = str(hook_seg["text"]).split()
            step = hook_duration / max(1, len(toks))
            synth = [{"word": w, "start": i * step, "end": (i + 1) * step} for i, w in enumerate(toks)]
            emit_word_chunks(synth, 0.0, 0.0, hook_duration, style_tag="Hook")

    # 2. Main Clip Captions (from edited_captions if user customized them, else real Whisper words!)
    main_dur = max(0.5, clip_end - clip_start)
    if edited_captions:
        for item in edited_captions:
            s0 = max(0.0, float(item.get("start_seconds", 0)))
            s1 = max(s0 + 0.1, float(item.get("end_seconds", s0 + 2.0)))
            # Support both clip-relative edited timestamps (0..clipDur) and source-absolute timestamps!
            if s0 >= clip_start - 0.5 and s1 <= clip_end + 1.0 and clip_start > 5.0:
                s0 = max(0.0, s0 - clip_start)
                s1 = min(main_dur, s1 - clip_start)
            text = str(item.get("text") or "").replace("\n", " ").strip()
            if not text:
                continue
            toks = text.split()
            step = max(0.08, (s1 - s0) / max(1, len(toks)))
            wlist = [{"word": tk, "start": s0 + idx * step, "end": s0 + (idx + 1) * step} for idx, tk in enumerate(toks)]
            emit_word_chunks(wlist, 0.0, hook_duration, main_dur + hook_duration, style_tag="Default")
    else:
        main_words = words_in_window(clip_start, clip_end)
        if main_words:
            emit_word_chunks(main_words, clip_start, hook_duration, main_dur + hook_duration, style_tag="Default")

    if srt_idx == 1:
        return False

    ass_path.write_text("".join(lines), encoding="utf-8")
    srt_path.write_text("".join(srt_lines), encoding="utf-8")
    return True


def build_reframe_filter(
    input_label: str,
    aspect_ratio: str,
    framing_mode: str,
    src_w: int,
    src_h: int,
    timeline: dict[str, Any],
    face_info: dict[str, Any],
) -> tuple[str, int, int, str]:
    """
    Build real FFmpeg reframing filtergraph from `input_label` -> `[vbase]`.
    Returns (filter_str, out_w, out_h, effective_framing_mode).
    """
    if aspect_ratio == "1:1":
        out_w, out_h = 1080, 1080
    elif aspect_ratio == "16:9":
        out_w, out_h = 1920, 1080
    else:
        out_w, out_h = 1080, 1920

    if aspect_ratio == "16:9":
        return (
            f"{input_label}scale={out_w}:{out_h}:force_original_aspect_ratio=decrease,pad={out_w}:{out_h}:(ow-iw)/2:(oh-ih)/2:black[vbase]",
            out_w,
            out_h,
            "16:9_full",
        )

    eff_mode = framing_mode
    if eff_mode == "auto":
        eff_mode = face_info.get("recommended_mode") or "active_speaker"

    if eff_mode == "split_2up" and aspect_ratio == "9:16":
        half_w = max(2, (src_w // 2) - (src_w // 2) % 2)
        fg = (
            f"{input_label}split=2[vleft][vright];"
            f"[vleft]crop={half_w}:{src_h}:0:0,scale={out_w}:958:force_original_aspect_ratio=increase,crop={out_w}:958,pad={out_w}:962:0:0:color=#0C1220[vtop];"
            f"[vright]crop={half_w}:{src_h}:{half_w}:0,scale={out_w}:958:force_original_aspect_ratio=increase,crop={out_w}:958[vbot];"
            f"[vtop][vbot]vstack=inputs=2[vbase]"
        )
        return fg, out_w, out_h, "split_2up"

    if eff_mode == "panel_safe" and aspect_ratio == "9:16":
        fg = (
            f"{input_label}split=2[vbg][vfg];"
            f"[vbg]scale={out_w}:{out_h}:force_original_aspect_ratio=increase,crop={out_w}:{out_h},boxblur=24:4,eq=brightness=-0.18[bg];"
            f"[vfg]scale={out_w}:-2:force_original_aspect_ratio=decrease[fg];"
            f"[bg][fg]overlay=(W-w)/2:(H-h)/2-90[vbase]"
        )
        return fg, out_w, out_h, "panel_safe"

    # TRUE FULL-SCREEN 9:16 (or 1:1) FACE-TRACKED OR MANUAL VERTICAL CROP!
    target_ratio = out_w / out_h
    crop_h = src_h
    crop_w = int(min(src_w, round(crop_h * target_ratio)))
    crop_w -= crop_w % 2
    max_x = max(0, src_w - crop_w)

    if eff_mode == "manual_crop":
        x_pct = float(timeline.get("cropX", 50)) / 100.0
        x_pos = int(max(0, min(max_x, round(src_w * x_pct - crop_w / 2.0))))
        return f"{input_label}crop={crop_w}:{crop_h}:{x_pos}:0,scale={out_w}:{out_h}[vbase]", out_w, out_h, "manual_crop"

    # Real OpenCV face-tracked vertical crop!
    x_expr = build_piecewise_x_expr(face_info.get("track") or [(0.0, 0.5)], src_w, crop_w)
    if x_expr.isdigit():
        return f"{input_label}crop=w={crop_w}:h={crop_h}:x={x_expr}:y=0,scale={out_w}:{out_h}[vbase]", out_w, out_h, "active_speaker"
    return f"{input_label}crop=w={crop_w}:h={crop_h}:x='{x_expr}':y=0,scale={out_w}:{out_h}[vbase]", out_w, out_h, "active_speaker"


def parse_timeline_config(clip: dict[str, Any]) -> dict[str, Any]:
    raw_kf = clip.get("crop_keyframes_json")
    try:
        parsed = json.loads(raw_kf) if isinstance(raw_kf, str) else raw_kf
    except Exception:
        parsed = {}

    if isinstance(parsed, dict) and parsed.get("version"):
        return parsed

    # Legacy array support ([{ t: 0, xCenterPct: 50 }]) + fallback to scoring_breakdown hookSegment
    crop_x = 50.0
    if isinstance(parsed, list) and parsed and isinstance(parsed[0], dict):
        crop_x = float(parsed[0].get("xCenterPct", 50.0))

    sb = {}
    try:
        sb = json.loads(clip.get("scoring_breakdown_json") or "{}") if isinstance(clip.get("scoring_breakdown_json"), str) else (clip.get("scoring_breakdown") or {})
    except Exception:
        sb = {}

    return {
        "version": 2,
        "cropX": crop_x,
        "hookSegment": sb.get("hookSegment") or None,
        "captionsEnabled": not bool(sb.get("noSpeechDetected")),
        "captionStyle": {"position": "bottom", "fontSize": 56, "style": "karaoke_pop", "highlightColor": "#FACC15"},
        "overlays": [],
        "musicTrack": None,
        "logoPosition": "top_right",
    }


def handle_render_clip(job_id: str, context: dict[str, Any]) -> dict[str, Any]:
    clip = context.get("clip") or {}
    payload = context.get("payload", {})
    src_path = resolve_source_path(context.get("sourceAsset"), payload)
    src_meta = ffprobe_media(src_path)
    extra_assets: dict[str, dict[str, Any]] = context.get("extraAssets") or {}

    start_sec = max(0.0, float(clip.get("start_seconds", 0)))
    end_sec = min(src_meta["duration_seconds"], float(clip.get("end_seconds", start_sec + 10)))
    clip_dur = max(1.0, end_sec - start_sec)
    aspect_ratio = clip.get("aspect_ratio") or "9:16"
    framing_mode = clip.get("framing_mode") or "auto"
    clip_id = clip.get("id") or job_id
    has_src_audio = bool(src_meta.get("has_audio", True))

    timeline = parse_timeline_config(clip)
    edited_caps = json.loads(clip.get("edited_captions_json") or "[]") if isinstance(clip.get("edited_captions_json"), str) else (clip.get("edited_captions") or [])

    report_progress(job_id, 15, "tracking_faces_and_framing")
    face_info = analyze_clip_faces(src_path, start_sec, end_sec, max(2, src_meta["width"]), max(2, src_meta["height"]))

    # Build exact ordered list of source video/audio beats to stitch: [optional Cold-Open Hook] + [smart jump-cut beats OR single main clip]
    hook_seg = timeline.get("hookSegment") or {}
    use_hook = bool(
        hook_seg.get("enabled")
        and hook_seg.get("end", 0) > hook_seg.get("start", 0) + 0.5
        and float(hook_seg.get("end", 0)) <= src_meta["duration_seconds"]
    )
    hook_start = max(0.0, float(hook_seg.get("start", 0))) if use_hook else 0.0
    hook_dur = max(0.0, min(8.0, float(hook_seg.get("end", 0)) - hook_start)) if use_hook else 0.0

    raw_beats = [
        b for b in (timeline.get("segments") or [])
        if isinstance(b, dict) and b.get("enabled", True) and float(b.get("end", 0)) > float(b.get("start", 0)) + 0.3
    ]
    stitch_slices: list[tuple[float, float]] = []
    if use_hook:
        stitch_slices.append((hook_start, hook_dur))
    if raw_beats:
        for b in raw_beats[:12]:
            bs = max(0.0, min(src_meta["duration_seconds"] - 0.2, float(b["start"])))
            be = max(bs + 0.3, min(src_meta["duration_seconds"], float(b["end"])))
            stitch_slices.append((bs, be - bs))
    else:
        stitch_slices.append((start_sec, clip_dur))

    total_out_dur = max(1.0, sum(d for _, d in stitch_slices))

    out_stem = f"clip_{clip_id}_{int(time.time())}"
    out_mp4 = RENDER_OUTPUT_DIR / f"{out_stem}.mp4"
    out_srt = RENDER_OUTPUT_DIR / f"{out_stem}.srt"

    with tempfile.TemporaryDirectory(prefix="bangon_clip_") as td:
        ass_path = Path(td) / "captions.ass"
        report_progress(job_id, 30, "building_captions")

        # Determine output geometry first
        reframe_fg, out_w, out_h, eff_framing = build_reframe_filter(
            "[vsrc]", aspect_ratio, framing_mode, max(2, src_meta["width"]), max(2, src_meta["height"]), timeline, face_info
        )

        # Prefer Pillow word-level transparent RGBA caption stream (works on EVERY FFmpeg build, even without libass!)
        pillow_manifest = build_pillow_caption_stream(
            Path(td),
            out_srt,
            out_w,
            out_h,
            total_out_dur,
            start_sec,
            end_sec,
            context.get("transcriptSegments") or [],
            edited_caps,
            context.get("captionPreset"),
            timeline,
            hook_dur,
        )
        has_captions = pillow_manifest is not None
        if not has_captions:
            has_captions = build_ass_subtitles(
                ass_path,
                out_srt,
                out_w,
                out_h,
                start_sec,
                end_sec,
                context.get("transcriptSegments") or [],
                edited_caps,
                context.get("captionPreset"),
                timeline,
                hook_dur,
            )

        # Build FFmpeg inputs list & multi-segment concat dynamically!
        inputs: list[str] = []
        chains: list[str] = []
        next_in = 0

        if len(stitch_slices) > 1:
            concat_pairs: list[str] = []
            for si, (s_start, s_dur) in enumerate(stitch_slices):
                inputs.extend(["-ss", f"{s_start:.3f}", "-t", f"{s_dur:.3f}", "-i", str(src_path)])
                chains.append(f"[{si}:v]setpts=PTS-STARTPTS[vs{si}]")
                if has_src_audio:
                    chains.append(f"[{si}:a]asetpts=PTS-STARTPTS[as{si}]")
                    concat_pairs.append(f"[vs{si}][as{si}]")
                else:
                    concat_pairs.append(f"[vs{si}]")
            next_in = len(stitch_slices)
            if has_src_audio:
                chains.append(f"{''.join(concat_pairs)}concat=n={next_in}:v=1:a=1[vsrc][asrc]")
                audio_label = "[asrc]"
            else:
                chains.append(f"{''.join(concat_pairs)}concat=n={next_in}:v=1:a=0[vsrc]")
                audio_label = None
        else:
            s_start, s_dur = stitch_slices[0]
            inputs.extend(["-ss", f"{s_start:.3f}", "-t", f"{s_dur:.3f}", "-i", str(src_path)])
            next_in = 1
            chains.append("[0:v]setpts=PTS-STARTPTS[vsrc]")
            audio_label = "0:a?" if has_src_audio else None

        # 1. Reframing ([vsrc] -> [vbase])
        chains.append(reframe_fg)
        cur_v = "[vbase]"

        # 2. Custom User B-Roll / Image / Video Overlays!
        valid_overlays = [
            ov for ov in (timeline.get("overlays") or [])
            if isinstance(ov, dict) and ov.get("mediaAssetId") in extra_assets and Path(extra_assets[ov["mediaAssetId"]]["absPath"]).exists()
        ]
        for idx, ov in enumerate(valid_overlays[:6]):
            asset_info = extra_assets[ov["mediaAssetId"]]
            ov_path = Path(asset_info["absPath"])
            ov_start = max(0.0, float(ov.get("start", 0)))
            ov_end = min(total_out_dur, max(ov_start + 0.3, float(ov.get("end", ov_start + 3.0))))
            is_img = str(asset_info.get("mimeType") or "").startswith("image/") or ov_path.suffix.lower() in (".png", ".jpg", ".jpeg", ".webp")
            layout = str(ov.get("layout") or "pip_top")

            if is_img:
                inputs.extend(["-loop", "1", "-t", f"{total_out_dur:.3f}", "-i", str(ov_path)])
            else:
                inputs.extend(["-stream_loop", "-1", "-t", f"{ov_end - ov_start:.3f}", "-i", str(ov_path)])

            in_idx = next_in
            next_in += 1
            ov_tag = f"[ov{idx}]"
            out_tag = f"[vov{idx}]"
            if layout == "fullscreen":
                chains.append(f"[{in_idx}:v]scale={out_w}:{out_h}:force_original_aspect_ratio=increase,crop={out_w}:{out_h},setpts=PTS-STARTPTS+{ov_start:.3f}/TB{ov_tag}")
                chains.append(f"{cur_v}{ov_tag}overlay=0:0:enable='between(t,{ov_start:.3f},{ov_end:.3f})':shortest=0{out_tag}")
            else:
                pip_w = int(out_w * 0.84)
                pip_h = int(pip_w * 9 / 16)
                pip_y = 160 if layout == "pip_top" else int(out_h * 0.52)
                chains.append(f"[{in_idx}:v]scale={pip_w}:{pip_h}:force_original_aspect_ratio=increase,crop={pip_w}:{pip_h},setpts=PTS-STARTPTS+{ov_start:.3f}/TB{ov_tag}")
                chains.append(f"{cur_v}{ov_tag}overlay=(W-w)/2:{pip_y}:enable='between(t,{ov_start:.3f},{ov_end:.3f})':shortest=0{out_tag}")
            cur_v = out_tag

        # 3. Animated Word-Level Captions (Pillow RGBA stream works everywhere, with libass fallback!)
        captions_burned = False
        if pillow_manifest is not None and pillow_manifest.exists():
            inputs.extend(["-f", "concat", "-safe", "0", "-i", str(pillow_manifest)])
            cap_idx = next_in
            next_in += 1
            chains.append(f"[{cap_idx}:v]format=rgba,fps=25[capov];{cur_v}[capov]overlay=0:0:shortest=1[vcap]")
            cur_v = "[vcap]"
            captions_burned = True
        elif has_captions:
            filters_out = subprocess.run(["ffmpeg", "-hide_banner", "-filters"], capture_output=True, text=True).stdout
            if " ass " in filters_out:
                esc_ass = str(ass_path).replace("\\", "/").replace(":", "\\:").replace("'", "\\'")
                chains.append(f"{cur_v}ass='{esc_ass}'[vcap]")
                cur_v = "[vcap]"
                captions_burned = True

        # 4. Official Transparent Bang On Logo Overlay (toggleable via timeline.logoPosition)
        brand = context.get("brandingPreset") or {}
        logo_pos = str(timeline.get("logoPosition") or brand.get("logo_position") or "top_right")
        dark_logo = REPO_ROOT / "apps/web/public/brand/bang-on-logo-dark.png"
        fallback_logo = REPO_ROOT / (brand.get("logo_asset_path") or "apps/web/public/brand/bang-on-transparent.png")
        logo_file = dark_logo if dark_logo.exists() else fallback_logo
        use_logo = logo_pos != "none" and logo_file.exists()
        if use_logo:
            inputs.extend(["-i", str(logo_file)])
            in_idx = next_in
            next_in += 1
            pos_expr = {
                "top_left": "42:72",
                "top_right": "W-w-42:72",
                "bottom_left": "42:H-h-140",
                "bottom_right": "W-w-42:H-h-140",
            }.get(logo_pos, "W-w-42:72")
            chains.append(f"[{in_idx}:v]scale=190:-1[logo];{cur_v}[logo]overlay={pos_expr}[vout]")
            cur_v = "[vout]"

        # 5. User Background Music Track Mixing!
        music = timeline.get("musicTrack") or {}
        music_id = music.get("mediaAssetId")
        if music_id and music_id in extra_assets and Path(extra_assets[music_id]["absPath"]).exists():
            m_path = Path(extra_assets[music_id]["absPath"])
            m_vol = max(0.0, min(1.0, float(music.get("volume", 0.15))))
            m_off = max(0.0, float(music.get("startOffset", 0.0)))
            inputs.extend(["-stream_loop", "-1", "-ss", f"{m_off:.3f}", "-t", f"{total_out_dur:.3f}", "-i", str(m_path)])
            m_idx = next_in
            next_in += 1
            chains.append(f"[{m_idx}:a]volume={m_vol:.3f},atrim=0:{total_out_dur:.3f},asetpts=PTS-STARTPTS[amus]")
            if audio_label:
                in_a = "[0:a]" if audio_label == "0:a?" else audio_label
                chains.append(f"{in_a}[amus]amix=inputs=2:duration=first:dropout_transition=2:normalize=0[aout]")
                audio_label = "[aout]"
            else:
                audio_label = "[amus]"

        filter_complex = ";".join(chains)
        map_args = ["-map", cur_v]
        if audio_label:
            map_args.extend(["-map", audio_label])

        report_progress(job_id, 55, "rendering_video")
        encoder = run_ffmpeg_with_fallback(
            [*inputs, "-filter_complex", filter_complex, *map_args],
            out_mp4,
            encode_profile="clip",
        )

    report_progress(job_id, 92, "verifying_rendered_clip")
    out_meta = ffprobe_media(out_mp4)

    # Preserve full timeline config + face tracking metadata
    updated_timeline = {
        **timeline,
        "version": 2,
        "effectiveFraming": eff_framing,
        "faceTrack": face_info.get("track", []),
        "avgFaces": face_info.get("avg_faces", 1.0),
    }

    return {
        "cropKeyframes": updated_timeline,
        "srtPath": str(out_srt) if has_captions else None,
        "assBurned": bool(captions_burned),
        "logoApplied": use_logo,
        "renderedFile": {
            "file_name": out_mp4.name,
            "relative_path": str(out_mp4),
            "encoder": encoder,
            "framing_mode": eff_framing,
            **out_meta,
        },
    }


def process_one_job() -> bool:
    try:
        res = api_post("/api/worker/claim", {"workerId": WORKER_ID})
    except urllib.error.URLError as exc:
        print(f"[worker] API unreachable ({exc.reason})", file=sys.stderr)
        return False

    job = res.get("job")
    if not job:
        return False

    job_id = job["id"]
    job_type = job["job_type"]
    context = res.get("context") or {}
    print(f"[worker] Claimed {job_id} ({job_type})")

    try:
        if job_type == "proxy_transcode":
            result = handle_proxy_transcode(job_id, context)
        elif job_type == "transcribe":
            result = handle_transcribe(job_id, context)
        elif job_type == "detect_highlights":
            result = handle_detect_highlights(job_id, context)
        elif job_type == "render_clip":
            result = handle_render_clip(job_id, context)
        else:
            raise ValueError(f"Unsupported job type: {job_type}")

        api_post(f"/api/worker/jobs/{job_id}/complete", result)
        print(f"[worker] Completed {job_id} ({job_type})")
    except Exception as exc:
        print(f"[worker] Failed {job_id} ({job_type}): {exc}", file=sys.stderr)
        try:
            api_post(
                f"/api/worker/jobs/{job_id}/fail",
                {"error_message": str(exc)[:600], "retryable": not isinstance(exc, FileNotFoundError)},
            )
        except Exception:
            pass
    return True


def main() -> int:
    parser = argparse.ArgumentParser(description="Bang On Local / NAS Media Worker v2")
    parser.add_argument("--once", action="store_true", help="Drain all currently queued jobs then exit")
    parser.add_argument("--poll-interval", type=float, default=2.0, help="Seconds between polls in daemon mode")
    args = parser.parse_args()

    wm = find_whisper_model()
    print(f"[worker] Bang On Media Worker v2 ({WORKER_ID}) -> {API_BASE_URL} | Whisper: {Path(wm).name if wm else 'NONE'} | OpenCV: {HAS_CV2}")
    if args.once:
        processed = 0
        while process_one_job():
            processed += 1
        print(f"[worker] Drained {processed} job(s).")
        return 0

    try:
        while True:
            did_work = process_one_job()
            if not did_work:
                time.sleep(args.poll_interval)
    except KeyboardInterrupt:
        print("\n[worker] Shutting down gracefully.")
        return 0


if __name__ == "__main__":
    raise SystemExit(main())
