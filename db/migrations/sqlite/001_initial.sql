-- Bang On Entertainment — Post-Production Platform
-- Canonical Migration 001 (SQLite 3.54 / Node 24 node:sqlite)
-- 34 Relational Entities with Strict Foreign Keys

PRAGMA foreign_keys = ON;
PRAGMA journal_mode = WAL;

CREATE TABLE IF NOT EXISTS schema_migrations (
  version TEXT PRIMARY KEY,
  applied_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

-- 1. Identity, Organisations & RBAC
CREATE TABLE IF NOT EXISTS organisations (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  nas_folder_template_json TEXT NOT NULL DEFAULT '["01 Raw Footage","02 Audio","03 Graphics","04 Editing Projects","05 Review Versions","06 Final Exports","07 Short Form","08 Thumbnails","09 Transcripts"]',
  settings_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  organisation_id TEXT NOT NULL REFERENCES organisations(id) ON DELETE RESTRICT,
  email TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  avatar_color TEXT NOT NULL DEFAULT '#38BDF8',
  title TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  notification_prefs_json TEXT NOT NULL DEFAULT '{"animationsEnabled":true,"soundEnabled":false,"emailDigest":false,"events":{}}',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS roles (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE CHECK (code IN ('admin','producer','camera_crew','editor','reviewer','publisher','external_collaborator')),
  name TEXT NOT NULL,
  description TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS user_roles (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role_id TEXT NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  assigned_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY (user_id, role_id)
);

CREATE TABLE IF NOT EXISTS teams (
  id TEXT PRIMARY KEY,
  organisation_id TEXT NOT NULL REFERENCES organisations(id) ON DELETE RESTRICT,
  name TEXT NOT NULL,
  description TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS team_members (
  team_id TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (team_id, user_id)
);

CREATE TABLE IF NOT EXISTS user_sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  revoked_at TEXT
);

-- 2. Show Hierarchy & Configurable Templates
CREATE TABLE IF NOT EXISTS shows (
  id TEXT PRIMARY KEY,
  organisation_id TEXT NOT NULL REFERENCES organisations(id) ON DELETE RESTRICT,
  parent_show_id TEXT REFERENCES shows(id) ON DELETE RESTRICT,
  show_type TEXT NOT NULL CHECK (show_type IN ('parent_brand','edition','show')),
  title TEXT NOT NULL,
  short_name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  format TEXT,
  description TEXT,
  logo_path TEXT,
  brand_color TEXT NOT NULL DEFAULT '#38BDF8',
  target_runtime_mins INTEGER DEFAULT 60,
  deliverable_template_json TEXT NOT NULL DEFAULT '{"long_form":1,"trailer":0,"short_clip":6,"thumbnail":2,"promo":0}',
  clipping_strategy_json TEXT NOT NULL DEFAULT '{"defaultFraming":"active_speaker","targetCount":6,"minDurationSec":20,"maxDurationSec":60,"priorities":["strong_opinions","funny_moments","reactions"]}',
  external_backoffice_id TEXT,
  status TEXT NOT NULL DEFAULT 'active',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS seasons (
  id TEXT PRIMARY KEY,
  show_id TEXT NOT NULL REFERENCES shows(id) ON DELETE RESTRICT,
  season_number INTEGER NOT NULL,
  title TEXT NOT NULL,
  target_episode_count INTEGER NOT NULL DEFAULT 8,
  status TEXT NOT NULL DEFAULT 'active',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE(show_id, season_number)
);

CREATE TABLE IF NOT EXISTS episodes (
  id TEXT PRIMARY KEY,
  show_id TEXT NOT NULL REFERENCES shows(id) ON DELETE RESTRICT,
  season_id TEXT NOT NULL REFERENCES seasons(id) ON DELETE RESTRICT,
  episode_number INTEGER NOT NULL,
  title TEXT NOT NULL,
  code TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'footage_pending' CHECK (status IN (
    'footage_pending','footage_received','awaiting_assignment','assigned','editing',
    'awaiting_review','revisions_required','approved','ready_to_publish','scheduled',
    'published','blocked','on_hold','failed','archived'
  )),
  assigned_producer_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  assigned_editor_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  filmed_at TEXT,
  edit_deadline TEXT,
  target_publish_at TEXT,
  editing_instructions TEXT DEFAULT '',
  nas_folder_path TEXT,
  external_backoffice_id TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE(season_id, episode_number)
);

-- 3. NAS Storage, Footage Handover & Media Assets
CREATE TABLE IF NOT EXISTS storage_locations (
  id TEXT PRIMARY KEY,
  organisation_id TEXT NOT NULL REFERENCES organisations(id) ON DELETE RESTRICT,
  name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('nas_smb','local_disk','s3_proxy')),
  root_path TEXT NOT NULL,
  is_online INTEGER NOT NULL DEFAULT 1,
  total_bytes INTEGER,
  free_bytes INTEGER,
  last_seen_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS footage_handovers (
  id TEXT PRIMARY KEY,
  episode_id TEXT NOT NULL REFERENCES episodes(id) ON DELETE CASCADE,
  submitted_by_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'in_progress' CHECK (status IN ('in_progress','missing_items','completed','verified')),
  storage_location_id TEXT REFERENCES storage_locations(id) ON DELETE SET NULL,
  nas_folder_path TEXT,
  camera_count INTEGER NOT NULL DEFAULT 0,
  audio_track_count INTEGER NOT NULL DEFAULT 0,
  production_notes TEXT DEFAULT '',
  missing_items_notes TEXT DEFAULT '',
  confirmed_at TEXT,
  verified_by_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  verified_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS media_assets (
  id TEXT PRIMARY KEY,
  episode_id TEXT NOT NULL REFERENCES episodes(id) ON DELETE RESTRICT,
  handover_id TEXT REFERENCES footage_handovers(id) ON DELETE SET NULL,
  storage_location_id TEXT REFERENCES storage_locations(id) ON DELETE RESTRICT,
  asset_role TEXT NOT NULL CHECK (asset_role IN (
    'raw_camera','audio','screen_recording','graphics','project_file',
    'review_proxy','master_export','clip_export','thumbnail','transcript','attachment'
  )),
  file_name TEXT NOT NULL,
  relative_path TEXT NOT NULL,
  file_type TEXT,
  mime_type TEXT,
  file_size_bytes INTEGER NOT NULL DEFAULT 0,
  duration_seconds REAL,
  width INTEGER,
  height INTEGER,
  fps REAL,
  codec TEXT,
  camera_source TEXT,
  transfer_status TEXT NOT NULL DEFAULT 'received' CHECK (transfer_status IN ('pending','transferring','received','failed')),
  verification_status TEXT NOT NULL DEFAULT 'received' CHECK (verification_status IN ('unverified','received','verified','backed_up')),
  sha256_checksum TEXT,
  backup_verified_at TEXT,
  proxy_asset_id TEXT REFERENCES media_assets(id) ON DELETE SET NULL,
  ingested_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

-- 4. Deliverables, Tasks & Assignments
CREATE TABLE IF NOT EXISTS deliverables (
  id TEXT PRIMARY KEY,
  episode_id TEXT NOT NULL REFERENCES episodes(id) ON DELETE CASCADE,
  source_deliverable_id TEXT REFERENCES deliverables(id) ON DELETE SET NULL,
  deliverable_type TEXT NOT NULL CHECK (deliverable_type IN ('long_form','trailer','short_clip','thumbnail','promo')),
  title TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'not_started' CHECK (status IN (
    'not_started','generating','suggested','awaiting_editing','in_progress','editing',
    'awaiting_review','revisions_required','approved','ready_to_publish','scheduled',
    'published','rejected','failed','archived'
  )),
  is_required INTEGER NOT NULL DEFAULT 1,
  assigned_editor_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  deadline TEXT,
  aspect_ratio TEXT NOT NULL DEFAULT '16:9',
  target_platforms_json TEXT NOT NULL DEFAULT '["youtube"]',
  approved_version_id TEXT,
  approved_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS tasks (
  id TEXT PRIMARY KEY,
  episode_id TEXT NOT NULL REFERENCES episodes(id) ON DELETE CASCADE,
  deliverable_id TEXT REFERENCES deliverables(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  description TEXT DEFAULT '',
  task_type TEXT NOT NULL DEFAULT 'edit_long_form' CHECK (task_type IN (
    'ingest','edit_long_form','edit_clip','revisions','thumbnail','packaging','publish','ai_agent'
  )),
  status TEXT NOT NULL DEFAULT 'todo' CHECK (status IN ('todo','in_progress','blocked','in_review','done','cancelled')),
  priority TEXT NOT NULL DEFAULT 'medium' CHECK (priority IN ('low','medium','high','urgent')),
  assigned_to_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  assigned_by_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  is_ai_agent_task INTEGER NOT NULL DEFAULT 0,
  ai_brief_json TEXT,
  blocker_reason TEXT,
  due_at TEXT,
  completed_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS assignment_history (
  id TEXT PRIMARY KEY,
  episode_id TEXT REFERENCES episodes(id) ON DELETE CASCADE,
  deliverable_id TEXT REFERENCES deliverables(id) ON DELETE SET NULL,
  task_id TEXT REFERENCES tasks(id) ON DELETE SET NULL,
  assignee_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  assigned_by_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  action TEXT NOT NULL CHECK (action IN ('assigned','accepted','reassigned','unassigned')),
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

-- 5. Video Versions, Review Sessions, Comments, Annotations & Approvals
CREATE TABLE IF NOT EXISTS video_versions (
  id TEXT PRIMARY KEY,
  deliverable_id TEXT NOT NULL REFERENCES deliverables(id) ON DELETE CASCADE,
  version_number INTEGER NOT NULL,
  label TEXT NOT NULL,
  media_asset_id TEXT REFERENCES media_assets(id) ON DELETE RESTRICT,
  proxy_asset_id TEXT REFERENCES media_assets(id) ON DELETE SET NULL,
  duration_seconds REAL DEFAULT 0,
  fps REAL DEFAULT 25,
  width INTEGER DEFAULT 1920,
  height INTEGER DEFAULT 1080,
  uploaded_by_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  change_notes TEXT DEFAULT '',
  approval_status TEXT NOT NULL DEFAULT 'pending' CHECK (approval_status IN ('pending','in_review','changes_requested','approved','superseded')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE(deliverable_id, version_number)
);

CREATE TABLE IF NOT EXISTS review_sessions (
  id TEXT PRIMARY KEY,
  deliverable_id TEXT NOT NULL REFERENCES deliverables(id) ON DELETE CASCADE,
  video_version_id TEXT NOT NULL REFERENCES video_versions(id) ON DELETE CASCADE,
  created_by_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  share_token TEXT NOT NULL UNIQUE,
  label TEXT,
  is_external INTEGER NOT NULL DEFAULT 1,
  allow_comments INTEGER NOT NULL DEFAULT 1,
  allow_download INTEGER NOT NULL DEFAULT 0,
  expires_at TEXT NOT NULL,
  revoked_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS comments (
  id TEXT PRIMARY KEY,
  video_version_id TEXT NOT NULL REFERENCES video_versions(id) ON DELETE CASCADE,
  deliverable_id TEXT NOT NULL REFERENCES deliverables(id) ON DELETE CASCADE,
  author_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  external_author_name TEXT,
  comment_type TEXT NOT NULL DEFAULT 'timestamp' CHECK (comment_type IN ('timestamp','range','general')),
  timestamp_seconds REAL,
  end_timestamp_seconds REAL,
  frame_number INTEGER,
  body TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'general' CHECK (category IN ('pacing','audio','graphics','camera','clip_idea','color','caption','general')),
  priority TEXT NOT NULL DEFAULT 'normal' CHECK (priority IN ('low','normal','high','critical')),
  assigned_to_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','addressed','resolved','reopened')),
  addressed_by_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  addressed_at TEXT,
  resolved_by_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  resolved_at TEXT,
  attachment_asset_id TEXT REFERENCES media_assets(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS comment_replies (
  id TEXT PRIMARY KEY,
  comment_id TEXT NOT NULL REFERENCES comments(id) ON DELETE CASCADE,
  author_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  external_author_name TEXT,
  body TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS annotations (
  id TEXT PRIMARY KEY,
  comment_id TEXT NOT NULL REFERENCES comments(id) ON DELETE CASCADE,
  video_version_id TEXT NOT NULL REFERENCES video_versions(id) ON DELETE CASCADE,
  timestamp_seconds REAL NOT NULL,
  frame_number INTEGER,
  shapes_json TEXT NOT NULL,
  created_by_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS approvals (
  id TEXT PRIMARY KEY,
  deliverable_id TEXT NOT NULL REFERENCES deliverables(id) ON DELETE CASCADE,
  video_version_id TEXT REFERENCES video_versions(id) ON DELETE SET NULL,
  thumbnail_id TEXT,
  decision TEXT NOT NULL CHECK (decision IN ('approved','rejected','changes_requested','revoked')),
  decided_by_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  notes TEXT DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

-- 6. Short-Form Clip Factory, Transcription & Branding
CREATE TABLE IF NOT EXISTS transcripts (
  id TEXT PRIMARY KEY,
  episode_id TEXT NOT NULL REFERENCES episodes(id) ON DELETE CASCADE,
  media_asset_id TEXT NOT NULL REFERENCES media_assets(id) ON DELETE CASCADE,
  engine TEXT NOT NULL,
  model_name TEXT,
  language TEXT DEFAULT 'en',
  full_text TEXT NOT NULL DEFAULT '',
  word_count INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'completed' CHECK (status IN ('pending','processing','completed','failed')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS transcript_segments (
  id TEXT PRIMARY KEY,
  transcript_id TEXT NOT NULL REFERENCES transcripts(id) ON DELETE CASCADE,
  segment_index INTEGER NOT NULL,
  speaker_label TEXT DEFAULT 'SPEAKER_01',
  start_seconds REAL NOT NULL,
  end_seconds REAL NOT NULL,
  text TEXT NOT NULL,
  words_json TEXT NOT NULL DEFAULT '[]'
);

CREATE TABLE IF NOT EXISTS branding_presets (
  id TEXT PRIMARY KEY,
  organisation_id TEXT NOT NULL REFERENCES organisations(id) ON DELETE RESTRICT,
  show_id TEXT REFERENCES shows(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  logo_asset_path TEXT DEFAULT 'apps/web/public/brand/bang-on-transparent.png',
  logo_position TEXT NOT NULL DEFAULT 'top_right' CHECK (logo_position IN ('top_left','top_right','bottom_left','bottom_right','none')),
  primary_color TEXT NOT NULL DEFAULT '#38BDF8',
  accent_color TEXT NOT NULL DEFAULT '#10B981',
  safe_zone_json TEXT NOT NULL DEFAULT '{"topPct":12,"bottomPct":22,"leftPct":6,"rightPct":12}',
  intro_outro_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS caption_presets (
  id TEXT PRIMARY KEY,
  organisation_id TEXT NOT NULL REFERENCES organisations(id) ON DELETE RESTRICT,
  show_id TEXT REFERENCES shows(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  font_family TEXT NOT NULL DEFAULT 'Arial Black',
  font_size INTEGER NOT NULL DEFAULT 64,
  primary_color TEXT NOT NULL DEFAULT '#FFFFFF',
  highlight_color TEXT NOT NULL DEFAULT '#FACC15',
  outline_color TEXT NOT NULL DEFAULT '#000000',
  bg_color TEXT NOT NULL DEFAULT 'rgba(0,0,0,0.65)',
  position_y_pct INTEGER NOT NULL DEFAULT 74,
  max_words_per_line INTEGER NOT NULL DEFAULT 4,
  animation_style TEXT NOT NULL DEFAULT 'karaoke_highlight' CHECK (animation_style IN ('karaoke_highlight','word_pop','box_active','clean_sub')),
  speaker_colors_json TEXT NOT NULL DEFAULT '{"SPEAKER_01":"#FACC15","SPEAKER_02":"#38BDF8","SPEAKER_03":"#34D399","SPEAKER_04":"#F472B6"}',
  custom_dictionary_json TEXT NOT NULL DEFAULT '["Bang On","TGIQ","CMIIW","Louder in Court"]',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS clip_candidates (
  id TEXT PRIMARY KEY,
  episode_id TEXT NOT NULL REFERENCES episodes(id) ON DELETE CASCADE,
  deliverable_id TEXT NOT NULL REFERENCES deliverables(id) ON DELETE CASCADE,
  transcript_id TEXT REFERENCES transcripts(id) ON DELETE SET NULL,
  source_media_asset_id TEXT REFERENCES media_assets(id) ON DELETE SET NULL,
  start_seconds REAL NOT NULL,
  end_seconds REAL NOT NULL,
  duration_seconds REAL NOT NULL,
  suggested_hook TEXT DEFAULT '',
  suggested_title TEXT NOT NULL,
  rationale TEXT DEFAULT '',
  quality_score INTEGER NOT NULL DEFAULT 0,
  scoring_breakdown_json TEXT NOT NULL DEFAULT '{}',
  aspect_ratio TEXT NOT NULL DEFAULT '9:16' CHECK (aspect_ratio IN ('9:16','1:1','16:9')),
  framing_mode TEXT NOT NULL DEFAULT 'active_speaker' CHECK (framing_mode IN ('active_speaker','split_2up','panel_safe','manual_crop')),
  crop_keyframes_json TEXT NOT NULL DEFAULT '[]',
  caption_preset_id TEXT REFERENCES caption_presets(id) ON DELETE SET NULL,
  branding_preset_id TEXT REFERENCES branding_presets(id) ON DELETE SET NULL,
  edited_captions_json TEXT NOT NULL DEFAULT '[]',
  target_platforms_json TEXT NOT NULL DEFAULT '["youtube_shorts","tiktok","instagram_reels"]',
  status TEXT NOT NULL DEFAULT 'suggested' CHECK (status IN (
    'generating','suggested','awaiting_editing','editing','awaiting_review',
    'revisions_required','approved','scheduled','published','rejected','failed'
  )),
  rendered_version_id TEXT REFERENCES video_versions(id) ON DELETE SET NULL,
  created_by_mode TEXT NOT NULL DEFAULT 'auto_ai' CHECK (created_by_mode IN ('auto_ai','manual_review')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

-- 7. Durable Processing Job Queue & AI Cost Tracking
CREATE TABLE IF NOT EXISTS processing_jobs (
  id TEXT PRIMARY KEY,
  episode_id TEXT REFERENCES episodes(id) ON DELETE CASCADE,
  deliverable_id TEXT REFERENCES deliverables(id) ON DELETE SET NULL,
  clip_candidate_id TEXT REFERENCES clip_candidates(id) ON DELETE SET NULL,
  job_type TEXT NOT NULL CHECK (job_type IN (
    'ingest_scan','checksum_verify','proxy_transcode','transcribe',
    'detect_highlights','render_clip','export_batch','publish_post','sync_analytics'
  )),
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','claimed','running','completed','failed','cancelled')),
  priority INTEGER NOT NULL DEFAULT 50,
  payload_json TEXT NOT NULL DEFAULT '{}',
  result_json TEXT,
  progress_pct INTEGER NOT NULL DEFAULT 0,
  progress_stage TEXT DEFAULT 'queued',
  worker_id TEXT,
  lease_expires_at TEXT,
  attempt_count INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 3,
  error_message TEXT,
  created_by_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  started_at TEXT,
  completed_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS ai_usage_logs (
  id TEXT PRIMARY KEY,
  job_id TEXT REFERENCES processing_jobs(id) ON DELETE SET NULL,
  provider TEXT NOT NULL,
  model TEXT NOT NULL,
  operation TEXT NOT NULL,
  input_tokens INTEGER NOT NULL DEFAULT 0,
  output_tokens INTEGER NOT NULL DEFAULT 0,
  estimated_cost_usd REAL NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

-- 8. Content Packaging, Thumbnails, Publishing & Analytics
CREATE TABLE IF NOT EXISTS packaging_metadata (
  id TEXT PRIMARY KEY,
  deliverable_id TEXT NOT NULL UNIQUE REFERENCES deliverables(id) ON DELETE CASCADE,
  primary_title TEXT DEFAULT '',
  alt_titles_json TEXT NOT NULL DEFAULT '[]',
  description TEXT DEFAULT '',
  hashtags_json TEXT NOT NULL DEFAULT '[]',
  keywords_json TEXT NOT NULL DEFAULT '[]',
  platform_overrides_json TEXT NOT NULL DEFAULT '{}',
  approved_by_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  approved_at TEXT,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS thumbnails (
  id TEXT PRIMARY KEY,
  deliverable_id TEXT NOT NULL REFERENCES deliverables(id) ON DELETE CASCADE,
  version_number INTEGER NOT NULL,
  media_asset_id TEXT REFERENCES media_assets(id) ON DELETE SET NULL,
  label TEXT NOT NULL,
  image_url TEXT,
  is_selected INTEGER NOT NULL DEFAULT 0,
  approval_status TEXT NOT NULL DEFAULT 'pending' CHECK (approval_status IN ('pending','approved','rejected')),
  feedback_notes TEXT DEFAULT '',
  uploaded_by_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  approved_by_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE(deliverable_id, version_number)
);

CREATE TABLE IF NOT EXISTS publishing_accounts (
  id TEXT PRIMARY KEY,
  organisation_id TEXT NOT NULL REFERENCES organisations(id) ON DELETE RESTRICT,
  platform TEXT NOT NULL CHECK (platform IN ('youtube','youtube_shorts','instagram_reels','tiktok','facebook_reels')),
  account_name TEXT NOT NULL,
  channel_id TEXT,
  auth_mode TEXT NOT NULL DEFAULT 'manual' CHECK (auth_mode IN ('manual','oauth_connected')),
  oauth_meta_json TEXT NOT NULL DEFAULT '{}',
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS scheduled_publications (
  id TEXT PRIMARY KEY,
  deliverable_id TEXT NOT NULL REFERENCES deliverables(id) ON DELETE RESTRICT,
  video_version_id TEXT NOT NULL REFERENCES video_versions(id) ON DELETE RESTRICT,
  thumbnail_id TEXT REFERENCES thumbnails(id) ON DELETE SET NULL,
  publishing_account_id TEXT NOT NULL REFERENCES publishing_accounts(id) ON DELETE RESTRICT,
  platform TEXT NOT NULL CHECK (platform IN ('youtube','youtube_shorts','instagram_reels','tiktok','facebook_reels')),
  publish_mode TEXT NOT NULL DEFAULT 'manual' CHECK (publish_mode IN ('manual','direct_api')),
  scheduled_for TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT DEFAULT '',
  tags_json TEXT NOT NULL DEFAULT '[]',
  idempotency_key TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'scheduled' CHECK (status IN ('draft','scheduled','publishing','published','failed','cancelled')),
  retry_count INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  manual_instructions TEXT DEFAULT '',
  export_file_path TEXT,
  created_by_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS published_posts (
  id TEXT PRIMARY KEY,
  scheduled_publication_id TEXT NOT NULL UNIQUE REFERENCES scheduled_publications(id) ON DELETE RESTRICT,
  deliverable_id TEXT NOT NULL REFERENCES deliverables(id) ON DELETE RESTRICT,
  video_version_id TEXT NOT NULL REFERENCES video_versions(id) ON DELETE RESTRICT,
  publishing_account_id TEXT NOT NULL REFERENCES publishing_accounts(id) ON DELETE RESTRICT,
  platform TEXT NOT NULL,
  external_post_id TEXT,
  published_url TEXT NOT NULL,
  published_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS analytics_snapshots (
  id TEXT PRIMARY KEY,
  published_post_id TEXT NOT NULL REFERENCES published_posts(id) ON DELETE CASCADE,
  window_label TEXT NOT NULL CHECK (window_label IN ('24h','7d','30d','90d','latest')),
  captured_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  source TEXT NOT NULL CHECK (source IN ('youtube_api','tiktok_api','instagram_api','manual_import')),
  views INTEGER,
  impressions INTEGER,
  watch_time_minutes REAL,
  avg_view_duration_seconds REAL,
  retention_pct REAL,
  ctr_pct REAL,
  likes INTEGER,
  comments_count INTEGER,
  shares INTEGER,
  saves INTEGER,
  subscribers_gained INTEGER,
  engagement_rate_pct REAL,
  estimated_revenue_pence INTEGER,
  raw_payload_json TEXT NOT NULL DEFAULT '{}'
);

-- 9. Gamification Objectives, Achievements, Notifications & Audit Trail
CREATE TABLE IF NOT EXISTS production_objectives (
  id TEXT PRIMARY KEY,
  organisation_id TEXT NOT NULL REFERENCES organisations(id) ON DELETE RESTRICT,
  scope TEXT NOT NULL CHECK (scope IN ('monthly','daily','season')),
  title TEXT NOT NULL,
  metric_key TEXT NOT NULL CHECK (metric_key IN ('episodes_approved','clips_approved','handovers_verified','posts_published','tasks_completed')),
  target_value INTEGER NOT NULL,
  period_start TEXT NOT NULL,
  period_end TEXT NOT NULL,
  show_id TEXT REFERENCES shows(id) ON DELETE SET NULL,
  assigned_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS unlocked_achievements (
  id TEXT PRIMARY KEY,
  organisation_id TEXT NOT NULL REFERENCES organisations(id) ON DELETE RESTRICT,
  user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  code TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  tier TEXT NOT NULL DEFAULT 'bronze' CHECK (tier IN ('bronze','silver','gold','platinum')),
  entity_type TEXT,
  entity_id TEXT,
  unlocked_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_unlocked_achievements_unique
  ON unlocked_achievements(organisation_id, COALESCE(user_id, '__org__'), code);

CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  event_type TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  link_path TEXT,
  entity_type TEXT,
  entity_id TEXT,
  is_read INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS activity_logs (
  id TEXT PRIMARY KEY,
  organisation_id TEXT NOT NULL REFERENCES organisations(id) ON DELETE RESTRICT,
  actor_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  episode_id TEXT REFERENCES episodes(id) ON DELETE SET NULL,
  summary TEXT NOT NULL,
  details_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

-- Operational Indexes
CREATE INDEX IF NOT EXISTS idx_episodes_show_status ON episodes(show_id, status);
CREATE INDEX IF NOT EXISTS idx_episodes_editor ON episodes(assigned_editor_id);
CREATE INDEX IF NOT EXISTS idx_media_episode_role ON media_assets(episode_id, asset_role);
CREATE INDEX IF NOT EXISTS idx_deliverables_episode ON deliverables(episode_id, deliverable_type, status);
CREATE INDEX IF NOT EXISTS idx_tasks_assignee_status ON tasks(assigned_to_id, status);
CREATE INDEX IF NOT EXISTS idx_versions_deliverable ON video_versions(deliverable_id, version_number);
CREATE INDEX IF NOT EXISTS idx_comments_version ON comments(video_version_id, status);
CREATE INDEX IF NOT EXISTS idx_clips_episode_status ON clip_candidates(episode_id, status);
CREATE INDEX IF NOT EXISTS idx_jobs_status_priority ON processing_jobs(status, priority, created_at);
CREATE INDEX IF NOT EXISTS idx_sched_pub_date ON scheduled_publications(scheduled_for, status);
CREATE INDEX IF NOT EXISTS idx_analytics_post_window ON analytics_snapshots(published_post_id, window_label);
CREATE INDEX IF NOT EXISTS idx_notifications_user_read ON notifications(user_id, is_read, created_at);
CREATE INDEX IF NOT EXISTS idx_activity_episode_date ON activity_logs(episode_id, created_at);
