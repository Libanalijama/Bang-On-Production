# Project Context — Bang On Entertainment

## 1. Business Overview

**Bang On Entertainment** is a British digital entertainment network creating original recurring entertainment shows for YouTube and short-form social platforms (YouTube Shorts, TikTok, Instagram Reels, Facebook Reels).

- **Production cadence:** Batch-recording multiple episodes per filming day.
- **Initial target volume:** ~16 full-length episodes generating ~6+ clips each = **112+ individual video deliverables** (excluding revisions, trailers, thumbnails, and alt exports), designed to scale to hundreds of episodes and thousands of clips across multiple channels.
- **Core operational pain point:** Eliminating WhatsApp chasing, lost footage paths, ambiguous edit ownership, unlinked clip feedback, and unclear approval states. One unified platform connects every raw camera card to its published links and performance metrics.

## 2. Show Catalogue (Aligned with Bang On Back Office)

Parent-child hierarchy: `Organisation → Show → Edition (optional) → Season → Episode → Deliverables → Versions`.

| Show | Type | Short Code | Format / Framing Profile | Typical Runtime | Default Deliverable Template (Configurable) |
| --- | --- | --- | --- | --- | --- |
| **Correct Me If I'm Wrong** | Parent Brand | `CMIIW` | Competitive 3v3 panel game show with host (7 people on set) | ~45–60 min | Parent brand (episodes tracked under editions) |
| **Correct Me If I'm Wrong: Sports** | Edition of CMIIW | `CMIIW-S` | 3v3 sports panel game show | ~45–60 min | 1 Long-Form Episode, 10 Short-Form Clips, 1 Promo/Trailer, 3 Thumbnail Options |
| **Correct Me If I'm Wrong: Internet** | Edition of CMIIW | `CMIIW-I` | 3v3 internet culture & entertainment panel game show | ~45–60 min | 1 Long-Form Episode, 10 Short-Form Clips, 1 Promo/Trailer, 3 Thumbnail Options |
| **Correct Me If I'm Wrong: Music** | Edition of CMIIW | `CMIIW-M` | 3v3 music & culture panel game show (planned) | ~45–60 min | 1 Long-Form Episode, 10 Short-Form Clips, 1 Promo/Trailer, 3 Thumbnail Options |
| **The Game In Question** | Standalone Show | `TGIQ` | Two-presenter research-led football discussion show (YouTube / Bang On Sports) | ~90 min | 1 Long-Form Episode, 1 Trailer, 6 Short-Form Clips, 2 Thumbnail Options |
| **The Auction** | Standalone Show | `AUCT` | Competitive strategy auction game show (auctioneer + bidding teams) | ~45–60 min | 1 Long-Form Episode, 8 Short-Form Clips, 2 Thumbnail Options |
| **Louder in Court** | Standalone Show | `LIC` | Entertainment courtroom debate (judge + 2 opposing debaters) | ~45–60 min | 1 Long-Form Episode, 8 Short-Form Clips, 2 Thumbnail Options |

## 3. Team & Multi-Role Structure

One person may hold multiple roles simultaneously.

| Person / Group | Roles | Responsibilities |
| --- | --- | --- |
| **Liban** | `admin`, `producer`, `reviewer`, `publisher` | Director, producer, creative decision-maker, final content approver |
| **Kieran** | `admin`, `producer` | Co-founder, software & systems architecture |
| **Altay** | `producer`, `camera_crew`, `editor` | Technical operator |
| **Camera Crew** | `camera_crew` | Recording, footage handover, checksum verification |
| **Editors (Human)** | `editor` | Long-form and short-form video editing, addressing timestamped notes |
| **AI Editing Agents** | `editor` (automated brief consumer) | Claude / Codex / Gemini assisted tasks via structured briefs — outputs MUST undergo human review |
| **Content Team** | `publisher`, `reviewer` | Packaging (thumbnails/titles/descriptions), scheduling, publishing, analytics |
| **External Collaborators** | `external_collaborator` | Restricted access to explicitly shared episodes or expiring review links |

## 4. Scope Boundaries & External Integration

- **In Scope:** Footage handover, NAS indexing/verification/proxies, editor assignments & briefs, editing workflow, Frame.io-style review & version stacks, approval trails, OpusClip-style automatic & manual short-form clipping, packaging (titles/descriptions/thumbnails), scheduling/publishing, 24h/7d/30d/90d performance analytics.
- **Explicitly Out of Scope:** Filming schedules, studio construction, equipment purchasing, casting/talent recruitment, scriptwriting, call sheets, on-set game software, live TV switching, automated talent payouts.
- **Back Office Alignment:** Bang On's separate Directus 12 Back Office (`shows`, `episodes`, `talent`, `contracts`, `invoices`, `expenses`) uses matching show titles and `show_type` (`Parent brand`, `Edition`, `Show`). Our `shows.external_backoffice_id` and `episodes.external_backoffice_id` fields enable clean future sync without coupling databases.
- **Future Financial Readiness:** Bang On's proposed 35% net-revenue talent pool is NOT implemented as automated payouts; `analytics_snapshots.estimated_revenue_pence` stores structured integer currency data per published post so future accounting integrations remain straightforward.

## 5. Product Feel & Gamified Network Management Experience

Bang On Studio must feel like a **premium entertainment network management simulation** that directly controls the real post-production business — blending:
- **Football Manager** tactical operational command (dense squad/show dashboards, season progression bars, live operational feeds, release fixtures, monthly objectives).
- **EA Sports FC** sleek dark-navy/charcoal card craftsmanship (bold geometric typography, rating/quality score cards in Clip Factory, distinct show color identities, crisp milestone banners).
- **Valorant** razor-sharp tactical HUD precision (1px luminous borders, high-contrast status chips, snappy micro-transitions, zero childish clutter).
- **Frame.io** distraction-free cinema precision inside Video Reviews and Clip Editing (gamification NEVER interferes with frame-accurate review or editing ergonomics).

All progress bars, streaks, milestones, achievements, and records are strictly derived from real database state (handovers, verified checksums, approvals, real FFmpeg/AI jobs, published posts, and real analytics) — never fabricated, and never rewarding rushed work over editorial quality. Animations and subtle UI sounds are user-configurable.

