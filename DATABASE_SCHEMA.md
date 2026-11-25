# Database Schema — Bang On Post-Production Platform

Canonical relational schema designed for **PostgreSQL 16+** (production) with 1:1 parity in **SQLite 3.54 / `node:sqlite`** (local development). All primary keys use UUID/ULID text strings, timestamps use ISO-8601 UTC, foreign keys are enforced (`ON DELETE RESTRICT` for media/audit integrity, `CASCADE` only for child replies/segments), and single-source-of-truth rules prevent redundant status fields.

## Entity-Relationship Overview (34 Tables)

### 1. Identity, Organisations & RBAC
- `organisations` (`id`, `name`, `slug`, `nas_folder_template_json`, `created_at`)
- `users` (`id`, `organisation_id`, `email` UNIQUE, `name`, `password_hash`, `avatar_color`, `is_active`, `notification_prefs_json`, `created_at`)
- `roles` (`id`, `code` UNIQUE: `admin|producer|camera_crew|editor|reviewer|publisher|external_collaborator`, `name`, `description`)
- `user_roles` (`user_id`, `role_id`, PK `(user_id, role_id)`) — supports multi-role users
- `teams` (`id`, `organisation_id`, `name`, `description`) & `team_members` (`team_id`, `user_id`)
- `user_sessions` (`id`, `user_id`, `token_hash` UNIQUE, `expires_at`, `created_at`, `revoked_at`)

### 2. Show Hierarchy & Configurable Templates
- `shows` (`id`, `organisation_id`, `parent_show_id` FK self NULLABLE, `show_type`: `parent_brand|edition|show`, `title`, `short_name`, `slug` UNIQUE, `format`, `logo_path`, `brand_color`, `target_runtime_mins`, `deliverable_template_json`, `clipping_strategy_json`, `external_backoffice_id`, `status`, `created_at`)
  - *Note:* `Correct Me If I'm Wrong` is a `parent_brand`; `Sports`, `Internet`, and `Music` reference it via `parent_show_id` (`show_type = 'edition'`).
- `seasons` (`id`, `show_id`, `season_number`, `title`, `status`, `created_at`)
- `episodes` (`id`, `show_id`, `season_id`, `episode_number`, `title`, `code`, `status`, `assigned_producer_id`, `assigned_editor_id`, `filmed_at`, `edit_deadline`, `target_publish_at`, `editing_instructions`, `nas_folder_path`, `external_backoffice_id`, `created_at`, `updated_at`)

### 3. NAS Storage, Footage Handover & Media Assets
- `storage_locations` (`id`, `organisation_id`, `name`, `kind`: `nas_smb|local_disk|s3_proxy`, `root_path`, `is_online`, `total_bytes`, `free_bytes`, `last_seen_at`, `created_at`)
- `footage_handovers` (`id`, `episode_id`, `submitted_by_id`, `status`: `in_progress|missing_items|completed|verified`, `storage_location_id`, `nas_folder_path`, `camera_count`, `audio_track_count`, `production_notes`, `missing_items_notes`, `confirmed_at`, `verified_by_id`, `verified_at`, `created_at`)
- `media_assets` (`id`, `episode_id`, `handover_id`, `storage_location_id`, `asset_role`: `raw_camera|audio|screen_recording|graphics|project_file|review_proxy|master_export|clip_export|thumbnail|transcript|attachment`, `file_name`, `relative_path`, `file_type`, `mime_type`, `file_size_bytes`, `duration_seconds`, `width`, `height`, `fps`, `codec`, `camera_source`, `transfer_status`: `pending|transferring|received|failed`, `verification_status`: `unverified|received|verified|backed_up`, `sha256_checksum`, `backup_verified_at`, `proxy_asset_id` FK self, `ingested_at`, `created_at`)

### 4. Deliverables, Tasks & Assignments
- `deliverables` (`id`, `episode_id`, `source_deliverable_id` FK self, `deliverable_type`: `long_form|trailer|short_clip|thumbnail|promo`, `title`, `status`, `is_required`, `assigned_editor_id`, `deadline`, `aspect_ratio`, `target_platforms_json`, `approved_version_id`, `approved_at`, `created_at`, `updated_at`)
- `tasks` (`id`, `episode_id`, `deliverable_id`, `title`, `description`, `task_type`: `ingest|edit_long_form|edit_clip|revisions|thumbnail|packaging|publish|ai_agent`, `status`: `todo|in_progress|blocked|in_review|done|cancelled`, `priority`: `low|medium|high|urgent`, `assigned_to_id`, `assigned_by_id`, `is_ai_agent_task`, `ai_brief_json`, `blocker_reason`, `due_at`, `completed_at`, `created_at`, `updated_at`)
- `assignment_history` (`id`, `episode_id`, `deliverable_id`, `task_id`, `assignee_id`, `assigned_by_id`, `action`: `assigned|accepted|reassigned|unassigned`, `notes`, `created_at`)

### 5. Versions, Frame.io-Style Review & Approvals
- `video_versions` (`id`, `deliverable_id`, `version_number`, `label`, `media_asset_id`, `proxy_asset_id`, `duration_seconds`, `fps`, `width`, `height`, `uploaded_by_id`, `change_notes`, `approval_status`: `pending|in_review|changes_requested|approved|superseded`, `created_at`)
  - UNIQUE `(deliverable_id, version_number)` — guarantees older versions are never overwritten.
- `review_sessions` (`id`, `deliverable_id`, `video_version_id`, `created_by_id`, `share_token` UNIQUE, `is_external`, `allow_comments`, `allow_download`, `expires_at`, `revoked_at`, `created_at`)
- `comments` (`id`, `video_version_id`, `deliverable_id`, `author_id`, `external_author_name`, `comment_type`: `timestamp|range|general`, `timestamp_seconds`, `end_timestamp_seconds`, `frame_number`, `body`, `category`: `pacing|audio|graphics|camera|clip_idea|color|caption|general`, `priority`: `low|normal|high|critical`, `assigned_to_id`, `status`: `open|addressed|resolved|reopened`, `addressed_by_id`, `addressed_at`, `resolved_by_id`, `resolved_at`, `attachment_asset_id`, `created_at`, `updated_at`)
  - Comments are strictly bound to `video_version_id` and NEVER copied blindly to new timelines.
- `comment_replies` (`id`, `comment_id`, `author_id`, `external_author_name`, `body`, `created_at`)
- `annotations` (`id`, `comment_id`, `video_version_id`, `timestamp_seconds`, `frame_number`, `shapes_json` — normalized `0..1` coordinates for pen/arrow/rect/ellipse/text, `created_by_id`, `created_at`)
- `approvals` (`id`, `deliverable_id`, `video_version_id`, `thumbnail_id`, `decision`: `approved|rejected|changes_requested|revoked`, `decided_by_id`, `notes`, `created_at`) — immutable approval audit log.

### 6. Automatic Short-Form Clipping & Branding
- `transcripts` (`id`, `episode_id`, `media_asset_id`, `engine`, `model_name`, `language`, `full_text`, `word_count`, `status`, `created_at`)
- `transcript_segments` (`id`, `transcript_id`, `segment_index`, `speaker_label`, `start_seconds`, `end_seconds`, `text`, `words_json` — array of `{word, start, end, confidence}`)
- `branding_presets` (`id`, `organisation_id`, `show_id`, `name`, `logo_asset_path`, `logo_position`, `primary_color`, `accent_color`, `safe_zone_json`, `intro_outro_json`, `created_at`)
- `caption_presets` (`id`, `organisation_id`, `show_id`, `name`, `font_family`, `font_size`, `primary_color`, `highlight_color`, `outline_color`, `bg_color`, `position_y_pct`, `max_words_per_line`, `animation_style`: `karaoke_highlight|word_pop|box_active|clean_sub`, `speaker_colors_json`, `custom_dictionary_json`, `created_at`)
- `clip_candidates` (`id`, `episode_id`, `deliverable_id`, `transcript_id`, `source_media_asset_id`, `start_seconds`, `end_seconds`, `duration_seconds`, `suggested_hook`, `suggested_title`, `rationale`, `quality_score` 0–100, `scoring_breakdown_json`, `aspect_ratio`: `9:16|1:1|16:9`, `framing_mode`: `active_speaker|split_2up|panel_safe|manual_crop`, `crop_keyframes_json`, `caption_preset_id`, `branding_preset_id`, `edited_captions_json`, `target_platforms_json`, `status`, `rendered_version_id`, `created_by_mode`: `auto_ai|manual_review`, `created_at`, `updated_at`)

### 7. Background Job Queue & AI Cost Tracking
- `processing_jobs` (`id`, `episode_id`, `deliverable_id`, `clip_candidate_id`, `job_type`: `ingest_scan|checksum_verify|proxy_transcode|transcribe|detect_highlights|render_clip|export_batch|publish_post|sync_analytics`, `status`: `queued|claimed|running|completed|failed|cancelled`, `priority`, `payload_json`, `result_json`, `progress_pct`, `progress_stage`, `worker_id`, `lease_expires_at`, `attempt_count`, `max_attempts`, `error_message`, `created_by_id`, `started_at`, `completed_at`, `created_at`)
- `ai_usage_logs` (`id`, `job_id`, `provider`, `model`, `operation`, `input_tokens`, `output_tokens`, `estimated_cost_usd`, `created_at`)

### 8. Content Packaging, Publishing & Analytics
- `packaging_metadata` (`id`, `deliverable_id` UNIQUE, `primary_title`, `alt_titles_json`, `description`, `hashtags_json`, `keywords_json`, `platform_overrides_json`, `approved_by_id`, `approved_at`, `updated_at`)
- `thumbnails` (`id`, `deliverable_id`, `version_number`, `media_asset_id`, `label`, `is_selected`, `approval_status`: `pending|approved|rejected`, `feedback_notes`, `uploaded_by_id`, `approved_by_id`, `created_at`)
- `publishing_accounts` (`id`, `organisation_id`, `platform`: `youtube|youtube_shorts|instagram_reels|tiktok|facebook_reels`, `account_name`, `channel_id`, `auth_mode`: `manual|oauth_connected`, `oauth_meta_json`, `is_active`, `created_at`)
- `scheduled_publications` (`id`, `deliverable_id`, `video_version_id`, `thumbnail_id`, `publishing_account_id`, `platform`, `publish_mode`: `manual|direct_api`, `scheduled_for`, `title`, `description`, `tags_json`, `idempotency_key` UNIQUE, `status`: `draft|scheduled|publishing|published|failed|cancelled`, `retry_count`, `last_error`, `manual_instructions`, `export_file_path`, `created_by_id`, `created_at`, `updated_at`)
- `published_posts` (`id`, `scheduled_publication_id` UNIQUE, `deliverable_id`, `video_version_id`, `publishing_account_id`, `platform`, `external_post_id`, `published_url`, `published_at`, `created_at`)
- `analytics_snapshots` (`id`, `published_post_id`, `window_label`: `24h|7d|30d|90d|latest`, `captured_at`, `source`: `youtube_api|tiktok_api|instagram_api|manual_import`, `views`, `impressions`, `watch_time_minutes`, `avg_view_duration_seconds`, `retention_pct`, `ctr_pct`, `likes`, `comments_count`, `shares`, `saves`, `subscribers_gained`, `engagement_rate_pct`, `estimated_revenue_pence`, `raw_payload_json`)

### 9. Notifications, Gamification State & Immutable Audit Logs
- `production_objectives` (`id`, `organisation_id`, `scope`: `monthly|daily|season`, `title`, `metric_key`: `episodes_approved|clips_approved|handovers_verified|posts_published|tasks_completed`, `target_value`, `period_start`, `period_end`, `show_id` NULLABLE, `assigned_user_id` NULLABLE, `created_at`) — current progress is ALWAYS computed live from source tables (never manually edited!).
- `unlocked_achievements` (`id`, `organisation_id`, `user_id` NULLABLE, `code`, `title`, `description`, `tier`: `bronze|silver|gold|platinum`, `entity_type`, `entity_id`, `unlocked_at`) — UNIQUE `(organisation_id, COALESCE(user_id,'org'), code)`, recorded only when real domain criteria are verified server-side.
- `notifications` (`id`, `user_id`, `event_type`, `title`, `body`, `link_path`, `entity_type`, `entity_id`, `is_read`, `created_at`)
- `activity_logs` (`id`, `organisation_id`, `actor_id`, `action`, `entity_type`, `entity_id`, `episode_id`, `summary`, `details_json`, `created_at`)
