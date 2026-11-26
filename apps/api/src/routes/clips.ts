import crypto from 'node:crypto';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { queryAll, queryOne, runSql, withTransaction } from '../db/connection.js';
import {
  canUserAccessEpisode,
  hasAnyRole,
  requireAuth,
  requireRoles,
  requireWorkerAuth,
  resolveSafeStoragePath,
} from '../lib/auth.js';
import { config } from '../config.js';
import { broadcastEvent, logActivity, notifyRoleUsers } from '../lib/events.js';
import { evaluateAchievements } from '../lib/gamification.js';

export async function clipsAndJobsRoutes(app: FastifyInstance) {
  // Short-Form Studio / Clip Factory — List & Filter Clips
  app.get('/api/clips', { preHandler: requireAuth }, async (req) => {
    const q = req.query as {
      showId?: string;
      episodeId?: string;
      status?: string;
      platform?: string;
      editorId?: string;
      minDuration?: string;
      maxDuration?: string;
      sort?: string;
    };
    const user = req.authUser!;
    const conds: string[] = [];
    const params: (string | number)[] = [];

    if (q.showId) {
      conds.push(`(e.show_id = ? OR s.parent_show_id = ?)`);
      params.push(q.showId, q.showId);
    }
    if (q.episodeId) {
      conds.push(`c.episode_id = ?`);
      params.push(q.episodeId);
    }
    if (q.status) {
      conds.push(`c.status = ?`);
      params.push(q.status);
    }
    if (q.platform) {
      conds.push(`c.target_platforms_json LIKE ?`);
      params.push(`%"${q.platform}"%`);
    }
    if (q.editorId) {
      conds.push(`d.assigned_editor_id = ?`);
      params.push(q.editorId);
    }
    if (q.minDuration) {
      conds.push(`c.duration_seconds >= ?`);
      params.push(Number(q.minDuration));
    }
    if (q.maxDuration) {
      conds.push(`c.duration_seconds <= ?`);
      params.push(Number(q.maxDuration));
    }

    if (!hasAnyRole(user, ['admin', 'producer', 'publisher', 'reviewer'])) {
      if (user.roles.includes('editor')) {
        conds.push(`(d.assigned_editor_id = ? OR e.assigned_editor_id = ?)`);
        params.push(user.id, user.id);
      } else {
        return { clips: [] };
      }
    }

    const orderBy =
      q.sort === 'newest'
        ? 'c.created_at DESC'
        : q.sort === 'duration'
          ? 'c.duration_seconds DESC'
          : 'c.quality_score DESC, c.created_at DESC';

    const where = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
    const rows = queryAll<Record<string, unknown>>(
      `SELECT c.*, e.code as episode_code, e.title as episode_title,
              s.id as show_id, s.title as show_title, s.short_name as show_short_name, s.brand_color,
              d.assigned_editor_id, d.approved_version_id, u.name as editor_name,
              vv.media_asset_id as rendered_media_asset_id, vv.version_number as rendered_version_number
       FROM clip_candidates c
       JOIN episodes e ON e.id = c.episode_id
       JOIN shows s ON s.id = e.show_id
       JOIN deliverables d ON d.id = c.deliverable_id
       LEFT JOIN users u ON u.id = d.assigned_editor_id
       LEFT JOIN video_versions vv ON vv.id = c.rendered_version_id
       ${where}
       ORDER BY ${orderBy} LIMIT 200`,
      ...params
    );

    const clips = rows.map((c) => ({
      ...c,
      target_platforms: JSON.parse((c.target_platforms_json as string) || '[]'),
      scoring_breakdown: JSON.parse((c.scoring_breakdown_json as string) || '{}'),
      edited_captions: JSON.parse((c.edited_captions_json as string) || '[]'),
      crop_keyframes: JSON.parse((c.crop_keyframes_json as string) || '[]'),
    }));

    return { clips };
  });

  app.get('/api/clips/:id', { preHandler: requireAuth }, async (req, reply) => {
    const { id } = req.params as { id: string };
    const clip = queryOne<Record<string, unknown>>(
      `SELECT c.*, e.code as episode_code, e.title as episode_title, s.title as show_title, s.brand_color,
              d.assigned_editor_id, d.approved_version_id, vv.media_asset_id as rendered_media_asset_id
       FROM clip_candidates c
       JOIN episodes e ON e.id = c.episode_id
       JOIN shows s ON s.id = e.show_id
       JOIN deliverables d ON d.id = c.deliverable_id
       LEFT JOIN video_versions vv ON vv.id = c.rendered_version_id
       WHERE c.id = ?`,
      id
    );
    if (!clip) return reply.code(404).send({ error: 'Clip not found' });
    if (!canUserAccessEpisode(req.authUser!, clip.episode_id as string)) return reply.code(403).send({ error: 'Access denied' });

    const versions = queryAll(
      `SELECT vv.*, m.file_name, m.file_size_bytes FROM video_versions vv
       LEFT JOIN media_assets m ON m.id = vv.media_asset_id
       WHERE vv.deliverable_id = ? ORDER BY vv.version_number DESC`,
      clip.deliverable_id as string
    );
    const segments = clip.transcript_id
      ? queryAll(
          `SELECT * FROM transcript_segments WHERE transcript_id = ? AND end_seconds >= ? AND start_seconds <= ? ORDER BY segment_index ASC`,
          clip.transcript_id as string,
          (clip.start_seconds as number) - 1,
          (clip.end_seconds as number) + 1
        )
      : [];
    const allTranscriptSegments = clip.transcript_id
      ? queryAll(
          `SELECT * FROM transcript_segments WHERE transcript_id = ? ORDER BY segment_index ASC LIMIT 500`,
          clip.transcript_id as string
        )
      : [];
    const episodeMedia = queryAll(
      `SELECT id, asset_role, file_name, mime_type, duration_seconds, width, height, file_size_bytes
       FROM media_assets WHERE episode_id = ? ORDER BY created_at DESC LIMIT 80`,
      clip.episode_id as string
    );
    const sourceAsset = clip.source_media_asset_id
      ? queryOne(`SELECT id, file_name, duration_seconds, width, height FROM media_assets WHERE id = ?`, clip.source_media_asset_id as string)
      : null;

    const rawKf = JSON.parse((clip.crop_keyframes_json as string) || '{}');
    const timeline_config = Array.isArray(rawKf) ? {} : rawKf;

    return {
      clip: {
        ...clip,
        target_platforms: JSON.parse((clip.target_platforms_json as string) || '[]'),
        scoring_breakdown: JSON.parse((clip.scoring_breakdown_json as string) || '{}'),
        edited_captions: JSON.parse((clip.edited_captions_json as string) || '[]'),
        crop_keyframes: Array.isArray(rawKf) ? rawKf : [],
        timeline_config,
      },
      versions,
      transcriptSegments: segments,
      allTranscriptSegments,
      episodeMedia,
      sourceAsset,
    };
  });

  // Trigger Automatic Short-Form Clip Factory Pipeline for an Episode!
  app.post('/api/episodes/:id/generate-clips', { preHandler: requireRoles(['admin', 'producer', 'editor']) }, async (req, reply) => {
    const { id } = req.params as { id: string };
    if (!canUserAccessEpisode(req.authUser!, id)) return reply.code(403).send({ error: 'Access denied' });

    const ep = queryOne<{ id: string; code: string; show_id: string; clipping_strategy_json: string }>(
      `SELECT e.id, e.code, e.show_id, s.clipping_strategy_json
       FROM episodes e JOIN shows s ON s.id = e.show_id WHERE e.id = ?`,
      id
    );
    if (!ep) return reply.code(404).send({ error: 'Episode not found' });

    const strategy = JSON.parse(ep.clipping_strategy_json || '{}') as Record<string, unknown>;
    const parsed = z
      .object({
        source_media_asset_id: z.string().optional(),
        target_count: z.number().int().min(1).max(30).optional(),
        quality_bar: z.enum(['strict', 'balanced', 'generous']).default('balanced'),
        enable_hook_first: z.boolean().default(true),
        min_duration_sec: z.number().min(5).max(120).default(Number(strategy.minDurationSec) || 15),
        max_duration_sec: z.number().min(10).max(180).default(Number(strategy.maxDurationSec) || 55),
        framing_mode: z.enum(['auto', 'active_speaker', 'split_2up', 'panel_safe', 'manual_crop']).default('auto'),
        aspect_ratio: z.enum(['9:16', '1:1', '16:9']).default('9:16'),
        auto_render: z.boolean().default(true),
      })
      .safeParse(req.body || {});
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.flatten() });

    let sourceAssetId = parsed.data.source_media_asset_id;
    if (!sourceAssetId) {
      const candidate = queryOne<{ id: string }>(
        `SELECT id FROM media_assets WHERE episode_id = ? AND asset_role IN ('master_export','review_proxy','raw_camera')
         ORDER BY CASE asset_role WHEN 'master_export' THEN 1 WHEN 'review_proxy' THEN 2 ELSE 3 END, created_at DESC LIMIT 1`,
        id
      );
      if (!candidate) {
        return reply.code(400).send({ error: 'No video asset found on this episode. Hand over or upload video footage first.' });
      }
      sourceAssetId = candidate.id;
    }

    const jobId = `job-${crypto.randomUUID().slice(0, 8)}`;
    runSql(
      `INSERT INTO processing_jobs (id, episode_id, job_type, status, priority, payload_json, progress_stage, created_by_id)
       VALUES (?, ?, 'transcribe', 'queued', 20, ?, 'queued_for_clip_factory', ?)`,
      jobId,
      id,
      JSON.stringify({
        episodeId: id,
        showId: ep.show_id,
        sourceMediaAssetId: sourceAssetId,
        targetCount: parsed.data.target_count ?? null,
        qualityBar: parsed.data.quality_bar,
        enableHookFirst: parsed.data.enable_hook_first,
        minDurationSec: parsed.data.min_duration_sec,
        maxDurationSec: parsed.data.max_duration_sec,
        framingMode: parsed.data.framing_mode,
        aspectRatio: parsed.data.aspect_ratio,
        autoRender: parsed.data.auto_render,
        showStrategy: strategy,
      }),
      req.authUser!.id
    );

    broadcastEvent('job_queued', { jobId, jobType: 'transcribe', episodeId: id });
    logActivity({
      actorId: req.authUser!.id,
      action: 'clip_factory.started',
      entityType: 'processing_job',
      entityId: jobId,
      episodeId: id,
      summary: `Started AI Clip Factory for ${ep.code} (${parsed.data.quality_bar} quality, ${parsed.data.framing_mode} framing)`,
    });

    return reply.code(202).send({ jobId, status: 'queued', sourceMediaAssetId: sourceAssetId });
  });

  // Manual Clipping from Review Player timestamp range
  app.post('/api/episodes/:id/clips/manual', { preHandler: requireRoles(['admin', 'producer', 'editor']) }, async (req, reply) => {
    const { id } = req.params as { id: string };
    if (!canUserAccessEpisode(req.authUser!, id)) return reply.code(403).send({ error: 'Access denied' });

    const ep = queryOne<{ id: string; code: string; show_id: string; assigned_editor_id: string | null }>(
      `SELECT id, code, show_id, assigned_editor_id FROM episodes WHERE id = ?`,
      id
    );
    if (!ep) return reply.code(404).send({ error: 'Episode not found' });

    const parsed = z
      .object({
        source_media_asset_id: z.string().min(1),
        start_seconds: z.number().min(0),
        end_seconds: z.number().positive(),
        title: z.string().min(2),
        hook: z.string().default(''),
        aspect_ratio: z.enum(['9:16', '1:1', '16:9']).default('9:16'),
        framing_mode: z.enum(['active_speaker', 'split_2up', 'panel_safe', 'manual_crop']).default('active_speaker'),
        queue_render: z.boolean().default(true),
      })
      .safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.flatten() });
    if (parsed.data.end_seconds <= parsed.data.start_seconds + 1) {
      return reply.code(400).send({ error: 'End timestamp must be at least 1 second after start timestamp' });
    }

    const delId = `del-clip-${crypto.randomUUID().slice(0, 8)}`;
    const clipId = `clp-${crypto.randomUUID().slice(0, 8)}`;
    const duration = Number((parsed.data.end_seconds - parsed.data.start_seconds).toFixed(2));
    const capPreset = queryOne<{ id: string }>(`SELECT id FROM caption_presets WHERE show_id = ? LIMIT 1`, ep.show_id);
    const brandPreset = queryOne<{ id: string }>(`SELECT id FROM branding_presets WHERE show_id = ? LIMIT 1`, ep.show_id);

    let renderJobId: string | null = null;
    withTransaction(() => {
      runSql(
        `INSERT INTO deliverables (id, episode_id, deliverable_type, title, status, is_required, assigned_editor_id, aspect_ratio, target_platforms_json)
         VALUES (?, ?, 'short_clip', ?, ?, 0, ?, ?, '["youtube_shorts","tiktok","instagram_reels"]')`,
        delId,
        id,
        parsed.data.title,
        parsed.data.queue_render ? 'generating' : 'awaiting_editing',
        ep.assigned_editor_id,
        parsed.data.aspect_ratio
      );

      runSql(
        `INSERT INTO clip_candidates (id, episode_id, deliverable_id, source_media_asset_id, start_seconds, end_seconds, duration_seconds, suggested_hook, suggested_title, rationale, quality_score, aspect_ratio, framing_mode, caption_preset_id, branding_preset_id, status, created_by_mode)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'Manually flagged from Producer review range', 85, ?, ?, ?, ?, ?, 'manual_review')`,
        clipId,
        id,
        delId,
        parsed.data.source_media_asset_id,
        parsed.data.start_seconds,
        parsed.data.end_seconds,
        duration,
        parsed.data.hook,
        parsed.data.title,
        parsed.data.aspect_ratio,
        parsed.data.framing_mode,
        capPreset?.id || null,
        brandPreset?.id || null,
        parsed.data.queue_render ? 'generating' : 'awaiting_editing'
      );

      if (parsed.data.queue_render) {
        renderJobId = `job-${crypto.randomUUID().slice(0, 8)}`;
        runSql(
          `INSERT INTO processing_jobs (id, episode_id, deliverable_id, clip_candidate_id, job_type, status, priority, payload_json, created_by_id)
           VALUES (?, ?, ?, ?, 'render_clip', 'queued', 25, ?, ?)`,
          renderJobId,
          id,
          delId,
          clipId,
          JSON.stringify({ clipCandidateId: clipId }),
          req.authUser!.id
        );
      }
    });

    logActivity({
      actorId: req.authUser!.id,
      action: 'clip.manual_created',
      entityType: 'clip_candidate',
      entityId: clipId,
      episodeId: id,
      summary: `Created manual clip "${parsed.data.title}" (${parsed.data.start_seconds.toFixed(1)}s–${parsed.data.end_seconds.toFixed(1)}s)`,
    });

    return reply.code(201).send({ clipId, deliverableId: delId, renderJobId });
  });

  // Update Clip in Clip Editor
  app.patch('/api/clips/:id', { preHandler: requireRoles(['admin', 'producer', 'editor']) }, async (req, reply) => {
    const { id } = req.params as { id: string };
    const clip = queryOne<Record<string, unknown>>(`SELECT * FROM clip_candidates WHERE id = ?`, id);
    if (!clip) return reply.code(404).send({ error: 'Clip not found' });
    if (!canUserAccessEpisode(req.authUser!, clip.episode_id as string)) return reply.code(403).send({ error: 'Access denied' });

    const parsed = z
      .object({
        start_seconds: z.number().min(0).optional(),
        end_seconds: z.number().positive().optional(),
        suggested_title: z.string().min(1).optional(),
        suggested_hook: z.string().optional(),
        aspect_ratio: z.enum(['9:16', '1:1', '16:9']).optional(),
        framing_mode: z.enum(['auto', 'active_speaker', 'split_2up', 'panel_safe', 'manual_crop']).optional(),
        crop_keyframes: z.array(z.record(z.unknown())).optional(),
        timeline_config: z.record(z.unknown()).optional(),
        caption_preset_id: z.string().nullable().optional(),
        branding_preset_id: z.string().nullable().optional(),
        edited_captions: z.array(z.record(z.unknown())).optional(),
        target_platforms: z.array(z.string()).optional(),
        status: z
          .enum(['suggested', 'awaiting_editing', 'editing', 'awaiting_review', 'revisions_required', 'rejected'])
          .optional(),
      })
      .safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.flatten() });

    const startSec = parsed.data.start_seconds ?? (clip.start_seconds as number);
    const endSec = parsed.data.end_seconds ?? (clip.end_seconds as number);
    if (endSec <= startSec + 0.5) return reply.code(400).send({ error: 'Invalid trim range' });

    const nextKfJson = parsed.data.timeline_config
      ? JSON.stringify({ ...parsed.data.timeline_config, version: 2 })
      : parsed.data.crop_keyframes
        ? JSON.stringify(parsed.data.crop_keyframes)
        : (clip.crop_keyframes_json as string);

    runSql(
      `UPDATE clip_candidates
       SET start_seconds = ?, end_seconds = ?, duration_seconds = ?, suggested_title = ?, suggested_hook = ?,
           aspect_ratio = ?, framing_mode = ?, crop_keyframes_json = ?, caption_preset_id = ?, branding_preset_id = ?,
           edited_captions_json = ?, target_platforms_json = ?, status = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
       WHERE id = ?`,
      startSec,
      endSec,
      Number((endSec - startSec).toFixed(2)),
      parsed.data.suggested_title ?? (clip.suggested_title as string),
      parsed.data.suggested_hook ?? (clip.suggested_hook as string),
      parsed.data.aspect_ratio ?? (clip.aspect_ratio as string),
      parsed.data.framing_mode ?? (clip.framing_mode as string),
      nextKfJson,
      parsed.data.caption_preset_id !== undefined ? parsed.data.caption_preset_id : (clip.caption_preset_id as string | null),
      parsed.data.branding_preset_id !== undefined ? parsed.data.branding_preset_id : (clip.branding_preset_id as string | null),
      parsed.data.edited_captions ? JSON.stringify(parsed.data.edited_captions) : (clip.edited_captions_json as string),
      parsed.data.target_platforms ? JSON.stringify(parsed.data.target_platforms) : (clip.target_platforms_json as string),
      parsed.data.status ?? (clip.status as string),
      id
    );

    if (parsed.data.suggested_title || parsed.data.aspect_ratio) {
      runSql(
        `UPDATE deliverables SET title = ?, aspect_ratio = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`,
        parsed.data.suggested_title ?? (clip.suggested_title as string),
        parsed.data.aspect_ratio ?? (clip.aspect_ratio as string),
        clip.deliverable_id as string
      );
    }

    return { ok: true };
  });

  // Trigger render / re-render of a single clip
  app.post('/api/clips/:id/render', { preHandler: requireRoles(['admin', 'producer', 'editor']) }, async (req, reply) => {
    const { id } = req.params as { id: string };
    const clip = queryOne<{ id: string; episode_id: string; deliverable_id: string; suggested_title: string }>(
      `SELECT id, episode_id, deliverable_id, suggested_title FROM clip_candidates WHERE id = ?`,
      id
    );
    if (!clip) return reply.code(404).send({ error: 'Clip not found' });

    const jobId = `job-${crypto.randomUUID().slice(0, 8)}`;
    withTransaction(() => {
      runSql(`UPDATE clip_candidates SET status = 'generating', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`, id);
      runSql(
        `INSERT INTO processing_jobs (id, episode_id, deliverable_id, clip_candidate_id, job_type, status, priority, payload_json, created_by_id)
         VALUES (?, ?, ?, ?, 'render_clip', 'queued', 20, ?, ?)`,
        jobId,
        clip.episode_id,
        clip.deliverable_id,
        id,
        JSON.stringify({ clipCandidateId: id }),
        req.authUser!.id
      );
    });

    broadcastEvent('job_queued', { jobId, jobType: 'render_clip', clipId: id });
    return reply.code(202).send({ jobId, status: 'queued' });
  });

  // Approve or reject an individual clip (Producer/Admin only; requires rendered version for approval!)
  app.post('/api/clips/:id/decision', { preHandler: requireRoles(['admin', 'producer']) }, async (req, reply) => {
    const { id } = req.params as { id: string };
    const clip = queryOne<{ id: string; episode_id: string; deliverable_id: string; rendered_version_id: string | null; suggested_title: string }>(
      `SELECT id, episode_id, deliverable_id, rendered_version_id, suggested_title FROM clip_candidates WHERE id = ?`,
      id
    );
    if (!clip) return reply.code(404).send({ error: 'Clip not found' });

    const parsed = z
      .object({
        decision: z.enum(['approved', 'revisions_required', 'rejected']),
        notes: z.string().default(''),
      })
      .safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.flatten() });

    if (parsed.data.decision === 'approved' && !clip.rendered_version_id) {
      return reply.code(400).send({ error: 'Clip must be rendered with a verified output version before approval' });
    }

    withTransaction(() => {
      runSql(
        `INSERT INTO approvals (id, deliverable_id, video_version_id, decision, decided_by_id, notes)
         VALUES (?, ?, ?, ?, ?, ?)`,
        `app-${crypto.randomUUID().slice(0, 8)}`,
        clip.deliverable_id,
        clip.rendered_version_id,
        parsed.data.decision === 'revisions_required' ? 'changes_requested' : parsed.data.decision,
        req.authUser!.id,
        parsed.data.notes
      );

      runSql(`UPDATE clip_candidates SET status = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`, parsed.data.decision, id);
      if (parsed.data.decision === 'approved' && clip.rendered_version_id) {
        runSql(`UPDATE video_versions SET approval_status = 'approved' WHERE id = ?`, clip.rendered_version_id);
        runSql(
          `UPDATE deliverables SET status = 'approved', approved_version_id = ?, approved_at = strftime('%Y-%m-%dT%H:%M:%fZ','now'), updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`,
          clip.rendered_version_id,
          clip.deliverable_id
        );
      } else {
        runSql(
          `UPDATE deliverables SET status = ?, approved_version_id = NULL, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`,
          parsed.data.decision,
          clip.deliverable_id
        );
      }
    });

    const unlocked = evaluateAchievements(req.authUser!.organisation_id, req.authUser!.id);
    logActivity({
      actorId: req.authUser!.id,
      action: `clip.${parsed.data.decision}`,
      entityType: 'clip_candidate',
      entityId: id,
      episodeId: clip.episode_id,
      summary: `Clip "${clip.suggested_title}" marked ${parsed.data.decision}`,
    });

    return { ok: true, status: parsed.data.decision, newlyUnlockedAchievements: unlocked };
  });

  // Explicitly authorised Batch Clip Actions (render, approve, reject, or bulk delete!)
  app.post('/api/clips/batch-action', { preHandler: requireRoles(['admin', 'producer']) }, async (req, reply) => {
    const parsed = z
      .object({
        action: z.enum(['render', 'approve', 'reject', 'delete']),
        clip_ids: z.array(z.string()).min(1).max(100),
        explicit_confirm: z.literal(true),
      })
      .safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: 'Explicit confirmation and valid clip_ids required' });

    let succeeded = 0;
    const skipped: Array<{ id: string; reason: string }> = [];
    for (const clipId of parsed.data.clip_ids) {
      const c = queryOne<{ id: string; episode_id: string; deliverable_id: string; rendered_version_id: string | null; suggested_title: string }>(
        `SELECT id, episode_id, deliverable_id, rendered_version_id, suggested_title FROM clip_candidates WHERE id = ?`,
        clipId
      );
      if (!c) {
        skipped.push({ id: clipId, reason: 'Not found' });
        continue;
      }
      if (parsed.data.action === 'render') {
        runSql(`UPDATE clip_candidates SET status = 'generating' WHERE id = ?`, clipId);
        runSql(
          `INSERT INTO processing_jobs (id, episode_id, deliverable_id, clip_candidate_id, job_type, status, priority, payload_json, created_by_id)
           VALUES (?, ?, ?, ?, 'render_clip', 'queued', 30, ?, ?)`,
          `job-${crypto.randomUUID().slice(0, 8)}`,
          c.episode_id,
          c.deliverable_id,
          clipId,
          JSON.stringify({ clipCandidateId: clipId }),
          req.authUser!.id
        );
        succeeded++;
      } else if (parsed.data.action === 'approve') {
        if (!c.rendered_version_id) {
          skipped.push({ id: clipId, reason: 'No rendered video version' });
          continue;
        }
        runSql(`UPDATE video_versions SET approval_status = 'approved' WHERE id = ?`, c.rendered_version_id);
        runSql(`UPDATE clip_candidates SET status = 'approved', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`, clipId);
        runSql(
          `UPDATE deliverables SET status = 'approved', approved_version_id = ?, approved_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`,
          c.rendered_version_id,
          c.deliverable_id
        );
        runSql(
          `INSERT INTO approvals (id, deliverable_id, video_version_id, decision, decided_by_id, notes) VALUES (?, ?, ?, 'approved', ?, 'Batch approved')`,
          `app-${crypto.randomUUID().slice(0, 8)}`,
          c.deliverable_id,
          c.rendered_version_id,
          req.authUser!.id
        );
        succeeded++;
      } else if (parsed.data.action === 'reject') {
        runSql(`UPDATE clip_candidates SET status = 'rejected' WHERE id = ?`, clipId);
        runSql(`UPDATE deliverables SET status = 'rejected', approved_version_id = NULL WHERE id = ?`, c.deliverable_id);
        succeeded++;
      } else if (parsed.data.action === 'delete') {
        const hasPub = queryOne(`SELECT id FROM scheduled_publications WHERE deliverable_id = ?`, c.deliverable_id);
        if (hasPub) {
          skipped.push({ id: clipId, reason: 'Has scheduled/published post' });
          continue;
        }
        withTransaction(() => {
          runSql(`DELETE FROM clip_candidates WHERE id = ?`, clipId);
          runSql(`DELETE FROM deliverables WHERE id = ?`, c.deliverable_id);
        });
        succeeded++;
      }
    }
    if (parsed.data.action === 'delete' && succeeded > 0) {
      logActivity({
        actorId: req.authUser!.id,
        action: 'clips.bulk_deleted',
        entityType: 'clip_candidate',
        entityId: parsed.data.clip_ids[0],
        summary: `Bulk deleted ${succeeded} clip(s)`,
      });
    }
    evaluateAchievements(req.authUser!.organisation_id, req.authUser!.id);
    return { ok: true, succeeded, skipped };
  });

  // Caption & Branding Presets
  app.get('/api/presets', { preHandler: requireAuth }, async () => {
    const captionPresets = queryAll(`SELECT * FROM caption_presets ORDER BY name ASC`);
    const brandingPresets = queryAll(`SELECT * FROM branding_presets ORDER BY name ASC`);
    return { captionPresets, brandingPresets };
  });

  app.post('/api/presets/captions', { preHandler: requireRoles(['admin', 'producer']) }, async (req, reply) => {
    const parsed = z
      .object({
        name: z.string().min(2),
        show_id: z.string().nullable().optional(),
        font_family: z.string().default('Arial Black'),
        font_size: z.number().int().min(24).max(120).default(62),
        primary_color: z.string().default('#FFFFFF'),
        highlight_color: z.string().default('#FACC15'),
        position_y_pct: z.number().int().min(10).max(90).default(74),
        animation_style: z.enum(['karaoke_highlight', 'word_pop', 'box_active', 'clean_sub']).default('karaoke_highlight'),
        custom_dictionary: z.array(z.string()).default([]),
      })
      .safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.flatten() });

    const id = `cap-${crypto.randomUUID().slice(0, 8)}`;
    runSql(
      `INSERT INTO caption_presets (id, organisation_id, show_id, name, font_family, font_size, primary_color, highlight_color, position_y_pct, animation_style, custom_dictionary_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      id,
      req.authUser!.organisation_id,
      parsed.data.show_id || null,
      parsed.data.name,
      parsed.data.font_family,
      parsed.data.font_size,
      parsed.data.primary_color,
      parsed.data.highlight_color,
      parsed.data.position_y_pct,
      parsed.data.animation_style,
      JSON.stringify(parsed.data.custom_dictionary)
    );
    return reply.code(201).send({ id });
  });

  // Background Processing Jobs Queue Management
  app.get('/api/jobs', { preHandler: requireAuth }, async (req) => {
    const q = req.query as { episodeId?: string; status?: string };
    const conds: string[] = [];
    const params: string[] = [];
    if (q.episodeId) {
      conds.push(`j.episode_id = ?`);
      params.push(q.episodeId);
    }
    if (q.status) {
      conds.push(`j.status = ?`);
      params.push(q.status);
    }
    const where = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
    const jobs = queryAll(
      `SELECT j.*, e.code as episode_code, c.suggested_title as clip_title
       FROM processing_jobs j
       LEFT JOIN episodes e ON e.id = j.episode_id
       LEFT JOIN clip_candidates c ON c.id = j.clip_candidate_id
       ${where}
       ORDER BY j.created_at DESC LIMIT 80`,
      ...params
    );
    return { jobs };
  });

  app.post('/api/jobs/:id/retry', { preHandler: requireRoles(['admin', 'producer', 'editor']) }, async (req, reply) => {
    const { id } = req.params as { id: string };
    const job = queryOne<{ id: string; status: string }>(`SELECT id, status FROM processing_jobs WHERE id = ?`, id);
    if (!job) return reply.code(404).send({ error: 'Job not found' });

    runSql(
      `UPDATE processing_jobs SET status = 'queued', progress_pct = 0, progress_stage = 'requeued', error_message = NULL, worker_id = NULL, lease_expires_at = NULL WHERE id = ?`,
      id
    );
    broadcastEvent('job_updated', { jobId: id, status: 'queued' });
    return { ok: true };
  });

  app.post('/api/jobs/:id/cancel', { preHandler: requireRoles(['admin', 'producer']) }, async (req, reply) => {
    const { id } = req.params as { id: string };
    runSql(`UPDATE processing_jobs SET status = 'cancelled', completed_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ? AND status IN ('queued','claimed','running')`, id);
    broadcastEvent('job_updated', { jobId: id, status: 'cancelled' });
    return { ok: true };
  });

  // =========================================================================
  // WORKER PROTOCOL (Outbound authenticated from local/NAS media-worker)
  // =========================================================================
  app.post('/api/worker/claim', { preHandler: requireWorkerAuth }, async (req) => {
    const body = (req.body || {}) as { workerId?: string; jobTypes?: string[] };
    const workerId = body.workerId || 'local-worker';
    const nowIso = new Date().toISOString();
    const leaseUntil = new Date(Date.now() + 180_000).toISOString(); // 3 min renewable lease

    const claimed = withTransaction(() => {
      // 1. Recover orphaned jobs whose worker crashed / lease expired!
      runSql(
        `UPDATE processing_jobs
         SET status = CASE WHEN attempt_count < max_attempts THEN 'queued' ELSE 'failed' END,
             error_message = CASE WHEN attempt_count >= max_attempts THEN 'Worker lease expired after max retry attempts' ELSE 'Recovered after worker lease expiry' END,
             worker_id = NULL, lease_expires_at = NULL
         WHERE status IN ('claimed','running') AND lease_expires_at IS NOT NULL AND lease_expires_at < ?`,
        nowIso
      );

      // 2. Claim highest-priority queued job atomically
      const next = queryOne<Record<string, unknown>>(
        `SELECT * FROM processing_jobs WHERE status = 'queued' ORDER BY priority ASC, created_at ASC LIMIT 1`
      );
      if (!next) return null;

      runSql(
        `UPDATE processing_jobs
         SET status = 'running', worker_id = ?, lease_expires_at = ?, attempt_count = attempt_count + 1,
             started_at = COALESCE(started_at, strftime('%Y-%m-%dT%H:%M:%fZ','now')),
             progress_stage = 'claimed_by_worker'
         WHERE id = ?`,
        workerId,
        leaseUntil,
        next.id as string
      );

      // Hydrate job context for the worker so it needs minimal round-trips
      const payload = JSON.parse((next.payload_json as string) || '{}');
      let context: Record<string, unknown> = { payload };
      if (next.clip_candidate_id) {
        const clip = queryOne<Record<string, unknown>>(`SELECT * FROM clip_candidates WHERE id = ?`, next.clip_candidate_id as string);
        if (clip) {
          const src = clip.source_media_asset_id
            ? queryOne<Record<string, unknown>>(
                `SELECT m.*, sl.root_path FROM media_assets m LEFT JOIN storage_locations sl ON sl.id = m.storage_location_id WHERE m.id = ?`,
                clip.source_media_asset_id as string
              )
            : null;
          const cap = clip.caption_preset_id
            ? queryOne(`SELECT * FROM caption_presets WHERE id = ?`, clip.caption_preset_id as string)
            : null;
          const brand = clip.branding_preset_id
            ? queryOne(`SELECT * FROM branding_presets WHERE id = ?`, clip.branding_preset_id as string)
            : null;
          const segments = clip.transcript_id
            ? queryAll(
                `SELECT * FROM transcript_segments WHERE transcript_id = ? ORDER BY segment_index ASC`,
                clip.transcript_id as string
              )
            : [];
          // Resolve any B-roll overlay or music mediaAssetIds referenced in the clip timeline
          const extraAssets: Record<string, { absPath: string; mimeType: string | null; fileName: string }> = {};
          try {
            const tl = JSON.parse((clip.crop_keyframes_json as string) || '{}') as {
              overlays?: Array<{ mediaAssetId?: string }>;
              musicTrack?: { mediaAssetId?: string } | null;
            };
            const ids = new Set<string>();
            if (Array.isArray(tl.overlays)) {
              tl.overlays.forEach((o) => o?.mediaAssetId && ids.add(o.mediaAssetId));
            }
            if (tl.musicTrack?.mediaAssetId) ids.add(tl.musicTrack.mediaAssetId);
            for (const aid of ids) {
              const a = queryOne<{ relative_path: string; mime_type: string | null; file_name: string; root_path: string | null }>(
                `SELECT m.relative_path, m.mime_type, m.file_name, sl.root_path
                 FROM media_assets m LEFT JOIN storage_locations sl ON sl.id = m.storage_location_id WHERE m.id = ?`,
                aid
              );
              if (a) {
                const absPath = path.isAbsolute(a.relative_path)
                  ? a.relative_path
                  : resolveSafeStoragePath(a.root_path || config.nasRootPath, a.relative_path);
                extraAssets[aid] = { absPath, mimeType: a.mime_type, fileName: a.file_name };
              }
            }
          } catch {
            // ignore non-object crop_keyframes
          }
          context = { ...context, clip, sourceAsset: src, captionPreset: cap, brandingPreset: brand, transcriptSegments: segments, extraAssets };
        }
      } else if (payload.sourceMediaAssetId || payload.mediaAssetId) {
        const mid = (payload.sourceMediaAssetId || payload.mediaAssetId) as string;
        const src = queryOne<Record<string, unknown>>(
          `SELECT m.*, sl.root_path FROM media_assets m LEFT JOIN storage_locations sl ON sl.id = m.storage_location_id WHERE m.id = ?`,
          mid
        );
        const transcriptSegments = payload.transcriptId
          ? queryAll(
              `SELECT * FROM transcript_segments WHERE transcript_id = ? ORDER BY segment_index ASC`,
              payload.transcriptId as string
            )
          : [];
        context = { ...context, sourceAsset: src, transcriptSegments };
      }
      if (next.episode_id) {
        const ep = queryOne(
          `SELECT e.*, s.title as show_title, s.short_name as show_short_name, s.clipping_strategy_json
           FROM episodes e JOIN shows s ON s.id = e.show_id WHERE e.id = ?`,
          next.episode_id as string
        );
        context = { ...context, episode: ep };
      }

      return { job: queryOne(`SELECT * FROM processing_jobs WHERE id = ?`, next.id as string), context };
    });

    if (claimed?.job) {
      broadcastEvent('job_updated', {
        jobId: (claimed.job as Record<string, unknown>).id,
        status: 'running',
        stage: 'claimed_by_worker',
      });
    }
    return claimed || { job: null };
  });

  app.post('/api/worker/jobs/:id/progress', { preHandler: requireWorkerAuth }, async (req) => {
    const { id } = req.params as { id: string };
    const body = (req.body || {}) as { progress_pct?: number; progress_stage?: string };
    const pct = Math.max(0, Math.min(100, Math.round(body.progress_pct ?? 0)));
    const leaseUntil = new Date(Date.now() + 180_000).toISOString();
    runSql(
      `UPDATE processing_jobs SET progress_pct = ?, progress_stage = ?, lease_expires_at = ? WHERE id = ? AND status = 'running'`,
      pct,
      body.progress_stage || 'processing',
      leaseUntil,
      id
    );
    broadcastEvent('job_progress', { jobId: id, progressPct: pct, stage: body.progress_stage || 'processing' });
    return { ok: true };
  });

  app.post('/api/worker/jobs/:id/complete', { preHandler: requireWorkerAuth }, async (req, reply) => {
    const { id } = req.params as { id: string };
    const job = queryOne<Record<string, unknown>>(`SELECT * FROM processing_jobs WHERE id = ?`, id);
    if (!job) return reply.code(404).send({ error: 'Job not found' });

    const body = (req.body || {}) as Record<string, unknown>;
    const payload = JSON.parse((job.payload_json as string) || '{}');
    const jobType = job.job_type as string;

    withTransaction(() => {
      if (jobType === 'proxy_transcode' && body.proxyFile) {
        const pf = body.proxyFile as Record<string, unknown>;
        const proxyId = `med-pxy-${crypto.randomUUID().slice(0, 8)}`;
        runSql(
          `INSERT INTO media_assets (id, episode_id, storage_location_id, asset_role, file_name, relative_path, file_type, mime_type, file_size_bytes, duration_seconds, width, height, fps, codec, transfer_status, verification_status, sha256_checksum)
           VALUES (?, ?, 'stor-nas-primary', 'review_proxy', ?, ?, 'mp4', 'video/mp4', ?, ?, ?, ?, ?, ?, 'received', 'verified', ?)`,
          proxyId,
          job.episode_id as string,
          pf.file_name as string,
          pf.relative_path as string,
          Number(pf.file_size_bytes || 0),
          Number(pf.duration_seconds || 0),
          Number(pf.width || 1280),
          Number(pf.height || 720),
          Number(pf.fps || 25),
          String(pf.codec || 'h264'),
          String(pf.sha256_checksum || '')
        );
        if (payload.mediaAssetId) {
          runSql(`UPDATE media_assets SET proxy_asset_id = ? WHERE id = ?`, proxyId, payload.mediaAssetId as string);
          runSql(`UPDATE video_versions SET proxy_asset_id = ? WHERE media_asset_id = ?`, proxyId, payload.mediaAssetId as string);
        }
      }

      if (jobType === 'transcribe' && body.transcript) {
        const tr = body.transcript as {
          engine: string;
          model_name?: string;
          language?: string;
          full_text: string;
          segments: Array<{ speaker_label?: string; start_seconds: number; end_seconds: number; text: string; words?: unknown[] }>;
        };
        const trId = `trn-${crypto.randomUUID().slice(0, 8)}`;
        const wordCount = tr.full_text.trim() ? tr.full_text.trim().split(/\s+/).length : 0;
        runSql(
          `INSERT INTO transcripts (id, episode_id, media_asset_id, engine, model_name, language, full_text, word_count, status)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'completed')`,
          trId,
          job.episode_id as string,
          (payload.sourceMediaAssetId as string) || '',
          tr.engine || 'whisper_cpp',
          tr.model_name || 'local',
          tr.language || 'en',
          tr.full_text,
          wordCount
        );
        tr.segments.forEach((seg, idx) => {
          runSql(
            `INSERT INTO transcript_segments (id, transcript_id, segment_index, speaker_label, start_seconds, end_seconds, text, words_json)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
            `seg-${crypto.randomUUID().slice(0, 8)}`,
            trId,
            idx,
            seg.speaker_label || 'SPEAKER_01',
            seg.start_seconds,
            seg.end_seconds,
            seg.text,
            JSON.stringify(seg.words || [])
          );
        });

        // Chain highlight detection job automatically!
        runSql(
          `INSERT INTO processing_jobs (id, episode_id, job_type, status, priority, payload_json, progress_stage, created_by_id)
           VALUES (?, ?, 'detect_highlights', 'queued', 20, ?, 'queued_highlights', ?)`,
          `job-${crypto.randomUUID().slice(0, 8)}`,
          job.episode_id as string,
          JSON.stringify({ ...payload, transcriptId: trId }),
          (job.created_by_id as string) || null
        );
      }

      if (jobType === 'detect_highlights' && Array.isArray(body.clips)) {
        const ep = queryOne<{ show_id: string; assigned_editor_id: string | null }>(
          `SELECT show_id, assigned_editor_id FROM episodes WHERE id = ?`,
          job.episode_id as string
        );
        const capPreset = ep ? queryOne<{ id: string }>(`SELECT id FROM caption_presets WHERE show_id = ? LIMIT 1`, ep.show_id) : null;
        const brandPreset = ep ? queryOne<{ id: string }>(`SELECT id FROM branding_presets WHERE show_id = ? LIMIT 1`, ep.show_id) : null;

        const clipsList = body.clips as Array<{
          start_seconds: number;
          end_seconds: number;
          suggested_hook: string;
          suggested_title: string;
          rationale: string;
          quality_score: number;
          scoring_breakdown?: Record<string, unknown>;
          timeline_config?: Record<string, unknown>;
          target_platforms?: string[];
          framing_mode?: string;
        }>;

        for (const c of clipsList) {
          const delId = `del-clip-${crypto.randomUUID().slice(0, 8)}`;
          const clipId = `clp-${crypto.randomUUID().slice(0, 8)}`;
          const dur = Number((c.end_seconds - c.start_seconds).toFixed(2));
          const willRender = Boolean(payload.autoRender);

          runSql(
            `INSERT INTO deliverables (id, episode_id, deliverable_type, title, status, is_required, assigned_editor_id, aspect_ratio, target_platforms_json)
             VALUES (?, ?, 'short_clip', ?, ?, 0, ?, ?, ?)`,
            delId,
            job.episode_id as string,
            c.suggested_title,
            willRender ? 'generating' : 'suggested',
            ep?.assigned_editor_id || null,
            (payload.aspectRatio as string) || '9:16',
            JSON.stringify(c.target_platforms || ['youtube_shorts', 'tiktok', 'instagram_reels'])
          );

          runSql(
            `INSERT INTO clip_candidates (id, episode_id, deliverable_id, transcript_id, source_media_asset_id, start_seconds, end_seconds, duration_seconds, suggested_hook, suggested_title, rationale, quality_score, scoring_breakdown_json, aspect_ratio, framing_mode, crop_keyframes_json, caption_preset_id, branding_preset_id, target_platforms_json, status, created_by_mode)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'auto_ai')`,
            clipId,
            job.episode_id as string,
            delId,
            (payload.transcriptId as string) || null,
            (payload.sourceMediaAssetId as string) || null,
            c.start_seconds,
            c.end_seconds,
            dur,
            c.suggested_hook || '',
            c.suggested_title,
            c.rationale || '',
            Math.max(1, Math.min(99, Math.round(c.quality_score || 70))),
            JSON.stringify(c.scoring_breakdown || {}),
            (payload.aspectRatio as string) || '9:16',
            c.framing_mode || (payload.framingMode as string) || 'auto',
            JSON.stringify(c.timeline_config || {}),
            capPreset?.id || null,
            brandPreset?.id || null,
            JSON.stringify(c.target_platforms || ['youtube_shorts', 'tiktok', 'instagram_reels']),
            willRender ? 'generating' : 'suggested'
          );

          if (willRender) {
            runSql(
              `INSERT INTO processing_jobs (id, episode_id, deliverable_id, clip_candidate_id, job_type, status, priority, payload_json, progress_stage, created_by_id)
               VALUES (?, ?, ?, ?, 'render_clip', 'queued', 25, ?, 'queued_render', ?)`,
              `job-${crypto.randomUUID().slice(0, 8)}`,
              job.episode_id as string,
              delId,
              clipId,
              JSON.stringify({ clipCandidateId: clipId }),
              (job.created_by_id as string) || null
            );
          }
        }
      }

      if (jobType === 'render_clip' && body.renderedFile && job.clip_candidate_id) {
        const rf = body.renderedFile as Record<string, unknown>;
        const clip = queryOne<{ id: string; episode_id: string; deliverable_id: string; suggested_title: string }>(
          `SELECT id, episode_id, deliverable_id, suggested_title FROM clip_candidates WHERE id = ?`,
          job.clip_candidate_id as string
        )!;
        const assetId = `med-clp-${crypto.randomUUID().slice(0, 8)}`;
        runSql(
          `INSERT INTO media_assets (id, episode_id, storage_location_id, asset_role, file_name, relative_path, file_type, mime_type, file_size_bytes, duration_seconds, width, height, fps, codec, transfer_status, verification_status, sha256_checksum)
           VALUES (?, ?, 'stor-nas-primary', 'clip_export', ?, ?, 'mp4', 'video/mp4', ?, ?, ?, ?, ?, ?, 'received', 'verified', ?)`,
          assetId,
          clip.episode_id,
          rf.file_name as string,
          rf.relative_path as string,
          Number(rf.file_size_bytes || 0),
          Number(rf.duration_seconds || 0),
          Number(rf.width || 1080),
          Number(rf.height || 1920),
          Number(rf.fps || 25),
          String(rf.codec || 'h264'),
          String(rf.sha256_checksum || '')
        );

        const maxVer = queryOne<{ m: number | null }>(`SELECT MAX(version_number) as m FROM video_versions WHERE deliverable_id = ?`, clip.deliverable_id);
        const nextVer = (maxVer?.m || 0) + 1;
        const versionId = `ver-${crypto.randomUUID().slice(0, 8)}`;
        runSql(
          `INSERT INTO video_versions (id, deliverable_id, version_number, label, media_asset_id, duration_seconds, fps, width, height, change_notes, approval_status)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'in_review')`,
          versionId,
          clip.deliverable_id,
          nextVer,
          `V${nextVer} — Clip Factory Render`,
          assetId,
          Number(rf.duration_seconds || 0),
          Number(rf.fps || 25),
          Number(rf.width || 1080),
          Number(rf.height || 1920),
          `Rendered via ${String(rf.encoder || 'ffmpeg')} (${String(rf.framing_mode || 'auto')})`
        );

        runSql(
          `UPDATE clip_candidates SET rendered_version_id = ?, status = 'awaiting_review', crop_keyframes_json = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`,
          versionId,
          JSON.stringify(body.cropKeyframes || []),
          clip.id
        );
        runSql(
          `UPDATE deliverables SET status = 'awaiting_review', approved_version_id = NULL, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`,
          clip.deliverable_id
        );
      }

      if (body.aiUsage) {
        const u = body.aiUsage as { provider: string; model: string; operation: string; input_tokens?: number; output_tokens?: number; estimated_cost_usd?: number };
        runSql(
          `INSERT INTO ai_usage_logs (id, job_id, provider, model, operation, input_tokens, output_tokens, estimated_cost_usd)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          crypto.randomUUID(),
          id,
          u.provider,
          u.model,
          u.operation,
          u.input_tokens || 0,
          u.output_tokens || 0,
          u.estimated_cost_usd || 0
        );
      }

      runSql(
        `UPDATE processing_jobs SET status = 'completed', progress_pct = 100, progress_stage = 'completed', result_json = ?, completed_at = strftime('%Y-%m-%dT%H:%M:%fZ','now'), lease_expires_at = NULL WHERE id = ?`,
        JSON.stringify(body),
        id
      );
    });

    broadcastEvent('job_completed', { jobId: id, jobType, episodeId: job.episode_id });
    if (jobType === 'render_clip') {
      notifyRoleUsers(['producer', 'admin'], {
        eventType: 'clip.rendered',
        title: 'Clip Factory render ready for review',
        body: 'A new short-form clip has finished rendering and awaits producer approval.',
        linkPath: `/short-form`,
        entityType: 'processing_job',
        entityId: id,
      });
    }
    return { ok: true };
  });

  app.post('/api/worker/jobs/:id/fail', { preHandler: requireWorkerAuth }, async (req, reply) => {
    const { id } = req.params as { id: string };
    const job = queryOne<{ id: string; episode_id: string | null; clip_candidate_id: string | null; attempt_count: number; max_attempts: number; job_type: string }>(
      `SELECT id, episode_id, clip_candidate_id, attempt_count, max_attempts, job_type FROM processing_jobs WHERE id = ?`,
      id
    );
    if (!job) return reply.code(404).send({ error: 'Job not found' });

    const body = (req.body || {}) as { error_message?: string; retryable?: boolean };
    const msg = body.error_message || 'Worker reported processing failure';
    const shouldRetry = body.retryable !== false && job.attempt_count < job.max_attempts;

    runSql(
      `UPDATE processing_jobs
       SET status = ?, error_message = ?, progress_stage = ?, lease_expires_at = NULL, completed_at = CASE WHEN ? = 'failed' THEN strftime('%Y-%m-%dT%H:%M:%fZ','now') ELSE NULL END
       WHERE id = ?`,
      shouldRetry ? 'queued' : 'failed',
      msg,
      shouldRetry ? 'retrying' : 'failed',
      shouldRetry ? 'queued' : 'failed',
      id
    );

    if (!shouldRetry && job.clip_candidate_id) {
      runSql(`UPDATE clip_candidates SET status = 'failed', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`, job.clip_candidate_id);
    }

    if (!shouldRetry) {
      notifyRoleUsers(['producer', 'admin'], {
        eventType: 'job.failed',
        title: `Processing job failed (${job.job_type})`,
        body: msg,
        linkPath: `/short-form?tab=jobs`,
        entityType: 'processing_job',
        entityId: id,
      });
    }

    broadcastEvent('job_failed', { jobId: id, error: msg, retrying: shouldRetry });
    return { ok: true, retrying: shouldRetry };
  });
}
