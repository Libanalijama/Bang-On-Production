# Design System — Bang On Studio (Tactical Network Command)

Original Bang On Entertainment design system combining **Football Manager** (tactical operational overview & season progression), **EA Sports FC** (premium dark-navy metallic card craft & quality rating badges), **Valorant** (razor-sharp HUD lines, bevelled badges, crisp state transitions), and **Frame.io** (distraction-free professional cinema review).

## 1. Brand Assets (Authentic Only)

Stored in `apps/web/public/brand/` (copied directly from `/Volumes/PortableSSD/BANG ON LOGOS` and `/Volumes/PortableSSD/ALL LOGOS` — never invent replacement logos):
- `bang-on-white.png` — Primary sidebar & dark-mode header wordmark
- `bang-on-transparent.png` — Clip Factory / video watermark overlay
- `bang-on-black.png` — Light surface / printable brief export
- `cmiiw-sports.png`, `cmiiw-internet.png`, `cmiiw-music.png` — Official edition emblems for Correct Me If I'm Wrong

## 2. Colour Palette

### Core Studio Surfaces (Dark-First Charcoal & Deep Navy)
| Token | Hex | Usage |
| --- | --- | --- |
| `--bg-obsidian` | `#070A12` | App root canvas & Frame.io cinema theatre backdrop |
| `--bg-navy` | `#0C1220` | Primary sidebar, topbar, main panel background |
| `--bg-panel` | `#121A2B` | Elevated tactical cards, episode cards, Clip Factory stage track |
| `--bg-panel-hover` | `#18233A` | Hover states, active list rows |
| `--border-subtle` | `rgba(148, 163, 184, 0.14)` | 1px HUD dividers |
| `--border-glow` | `rgba(56, 189, 248, 0.35)` | Active card / focused player / active pipeline node |
| `--text-primary` | `#F4F7FB` | Primary headings & figures |
| `--text-secondary` | `#94A3B8` | Labels, metadata, timestamps |
| `--text-muted` | `#64748B` | Secondary captions, empty-state hints |

### Semantic Status & Gamification Accents
| Token | Hex | Semantic Meaning |
| --- | --- | --- |
| `--accent-electric` | `#38BDF8` | Primary interactive highlight, active AI job, scrubbing playhead |
| `--accent-emerald` | `#10B981` | Approved, Verified SHA-256, Published, Objective Hit |
| `--accent-amber` | `#F59E0B` | Awaiting Review, In Progress, Approaching Deadline |
| `--accent-crimson` | `#F43F5E` | Revisions Required, Overdue, Blocked, Failed Job |
| `--accent-violet` | `#8B5CF6` | Clip Factory / AI Agent active, Highlight Score Tier |
| `--accent-gold` | `#EAB308` | Platinum/Gold Milestones, Performance Records, Publishing Streak |

### Distinct Show Colour Identities
| Show / Edition | Primary Hex | Subtle Tint | Visual Identity |
| --- | --- | --- | --- |
| **The Game In Question (`TGIQ`)** | `#10B981` (Pitch Emerald) | `rgba(16,185,129,0.12)` | Broadcast football tactics & matchday studio |
| **CMIIW: Sports (`CMIIW-S`)** | `#3B82F6` (Arena Blue) | `rgba(59,130,246,0.12)` | High-energy sports panel competition |
| **CMIIW: Internet (`CMIIW-I`)** | `#EC4899` (Viral Magenta) | `rgba(236,72,153,0.12)` | Culture & viral entertainment |
| **CMIIW: Music (`CMIIW-M`)** | `#A855F7` (Studio Violet) | `rgba(168,85,247,0.12)` | Music edition |
| **The Auction (`AUCT`)** | `#F59E0B` (Gavel Gold) | `rgba(245,158,11,0.12)` | High-stakes strategy & bidding |
| **Louder in Court (`LIC`)** | `#EF4444` (Verdict Red) | `rgba(239,68,68,0.12)` | Courtroom debate & verdict tension |

## 3. Typography & Visual Hierarchy

- **Display / Tactical Headers & Scores:** `'Space Grotesk', 'Barlow Condensed', system-ui, sans-serif` — tight tracking, tabular numerals (`font-variant-numeric: tabular-nums`) for scores, counts, and streaks.
- **UI Body:** `'Inter', -apple-system, BlinkMacSystemFont, sans-serif` — clean, compact density (`13px–14px` operational tables, `11px` uppercase tracked tactical labels).
- **Timecodes / Technical Specs / SHA-256:** `'JetBrains Mono', ui-monospace, monospace` — mandatory for `HH:MM:SS:FF`, frame counts, resolution/fps badges, and NAS paths.

## 4. Signature Components & Interaction Patterns

1. **Tactical HUD Cards:** `1px` crisp borders, subtle top accent stripe in the show's signature colour, clean `6px–10px` radius (or subtle diagonal clipped corner badge on Clip Factory score shields), zero heavy drop-shadow soup.
2. **Animated Real-Data Progress Bars:** Smooth CSS width transitions (`400ms cubic-bezier(0.22,1,0.36,1)`), subtle shimmer ONLY when a real `processing_jobs` record is `running` — static crisp fill when idle.
3. **Interactive Production Progression Map:** Horizontal 8-node tactical pipeline (`Handover → Verified → Assigned → Editing → Review → Approved → Clip Factory → Published`) with completed emerald nodes, pulsing active sky node, blocked crimson indicators, and direct click navigation.
4. **Clip Factory Cards (EA FC × OpusClip Hybrid):** 9:16 vertical hover-playable video thumbnail, top-right **Quality Rating Shield** (Gold ≥85, Electric 70–84, Slate <70 — explicitly labeled "Est. Score"), duration pill, framing-mode icon, show colour bar, and one-click Open Editor / Approve / Reject controls.
5. **Cinema-Grade Review Theatre (Frame.io Standard):** When inside `/reviews` or the Clip Editor, gamification chrome steps completely out of the way — pure `#070A12` viewport, maximized 16:9/9:16 player, crisp Canvas markup toolbar, frame-accurate timeline with comment pins, and keyboard-first controls.

## 5. Keyboard Shortcuts (Review Player & Global)

| Key | Action |
| --- | --- |
| `Space` / `K` | Play / Pause |
| `J` / `L` | Step back 5s / Step forward 5s (repeat to adjust speed) |
| `←` / `→` or `,` / `.` | Step backward / forward 1 frame (1/fps) |
| `C` | Focus comment input at current timestamp |
| `I` / `O` | Set Range In / Out point (for range comments or "Create Clip") |
| `[` / `]` | Jump to Previous / Next comment marker |
| `D` | Toggle Canvas frame drawing annotation mode |
| `F` | Toggle fullscreen |
| `M` | Mute / unmute |

## 6. Configurable Motion & Optional Tactical Audio

- **Reduced Motion:** Honors `prefers-reduced-motion` AND an explicit user toggle (`animationsEnabled`) stored in `users.notification_prefs_json` and `localStorage`.
- **Optional Sound Effects (`soundEnabled`, default OFF until toggled on or user enables in topbar/Settings):** Ultra-subtle Web Audio API synthesized tones (zero external audio files needed):
  - Crisp tactical tick on status transition
  - Warm two-note harmonic chime on Version Approved / Milestone Unlocked / Clip Render Completed
  - Muted low pulse on Failed Job / Blocked alert
  - Automatically silenced while a video player is actively playing!
