import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { queryAll, queryOne, runSql, withTransaction } from '../db/connection.js';
import { canUserAccessEpisode, hasAnyRole, requireAuth, requireRoles } from '../lib/auth.js';
import { createNotification, logActivity, notifyRoleUsers } from '../lib/events.js';
import {
  computeEpisodeProgress,
  computeObjectivesProgress,
  computePerformanceRecords,
  computePublishingStreaks,
  computeStudioLevel,
  computeUserLevelProfile,
  evaluateAchievements,
} from '../lib/gamification.js';
import { syncEditorTaskForEpisode } from '../lib/tasks.js';

export async function productionRoutes(app: FastifyInstance) {
  // Dashboard — 12 Real KPIs + Action Queue + Real-Data Gamification Engine
  app.get('/api/dashboard', { preHandler: requireAuth }, async (req) => {
    const user = req.authUser!;
    const nowIso = new Date().toISOString();

    const kpis = {
      totalActiveEpisodes:
        queryOne<{ c: number }>(`SELECT COUNT(*) as c FROM episodes WHERE status NOT IN ('published','archived')`)?.c || 0,
      footageAwaitingHandover:
        queryOne<{ c: number }>(`SELECT COUNT(*) as c FROM episodes WHERE status = 'footage_pending'`)?.c || 0,
      awaitingEditorAssignment:
        queryOne<{ c: number }>(
          `SELECT COUNT(*) as c FROM episodes WHERE status IN ('footage_received','awaiting_assignment') OR (assigned_editor_id IS NULL AND status NOT IN ('published','archived'))`
        )?.c || 0,
      currentlyEditing:
        queryOne<{ c: number }>(`SELECT COUNT(*) as c FROM episodes WHERE status IN ('assigned','editing')`)?.c || 0,
      awaitingReview:
        queryOne<{ c: number }>(`SELECT COUNT(*) as c FROM episodes WHERE status = 'awaiting_review'`)?.c || 0,
      requiringRevisions:
        queryOne<{ c: number }>(`SELECT COUNT(*) as c FROM episodes WHERE status = 'revisions_required'`)?.c || 0,
      approvedEpisodes:
        queryOne<{ c: number }>(
          `SELECT COUNT(*) as c FROM episodes WHERE status IN ('approved','ready_to_publish','scheduled','published')`
        )?.c || 0,
      clipsAwaitingReview:
        queryOne<{ c: number }>(`SELECT COUNT(*) as c FROM clip_candidates WHERE status IN ('suggested','awaiting_review')`)?.c || 0,
      upcomingReleases:
        queryOne<{ c: number }>(
          `SELECT COUNT(*) as c FROM scheduled_publications WHERE status = 'scheduled' AND scheduled_for >= ?`,
          nowIso
        )?.c || 0,
      overdueTasks:
        queryOne<{ c: number }>(
          `SELECT COUNT(*) as c FROM tasks WHERE status NOT IN ('done','cancelled') AND due_at IS NOT NULL AND due_at < ?`,
          nowIso
        )?.c || 0,
      failedProcessingJobs:
        queryOne<{ c: number }>(`SELECT COUNT(*) as c FROM processing_jobs WHERE status = 'failed'`)?.c || 0,
      failedPublishingJobs:
        queryOne<{ c: number }>(`SELECT COUNT(*) as c FROM scheduled_publications WHERE status = 'failed'`)?.c || 0,
    };

    // Actionable "Needs Your Attention" items built strictly from real DB records
    const attention: Array<{
      id: string;
      severity: 'info' | 'warning' | 'critical' | 'success';
      category: string;
      title: string;
      subtitle: string;
      link: string;
    }> = [];

    // 1. Submitted video versions awaiting review
    const pendingReviews = queryAll<{
      version_id: string;
      deliverable_id: string;
      version_number: number;
      ep_code: string;
      ep_title: string;
      del_title: string;
    }>(
      `SELECT vv.id as version_id, d.id as deliverable_id, vv.version_number, e.code as ep_code, e.title as ep_title, d.title as del_title
       FROM video_versions vv
       JOIN deliverables d ON d.id = vv.deliverable_id
       JOIN episodes e ON e.id = d.episode_id
       WHERE vv.approval_status IN ('pending','in_review')
       ORDER BY vv.created_at DESC LIMIT 8`
    );
    for (const r of pendingReviews) {
      attention.push({
        id: `rev-${r.version_id}`,
        severity: 'warning',
        category: 'Review',
        title: `${r.ep_code}: Version ${r.version_number} submitted for review`,
        subtitle: r.del_title,
        link: `/reviews?deliverableId=${r.deliverable_id}&versionId=${r.version_id}`,
      });
    }

    // 2. Thumbnails awaiting approval
    const pendingThumbs = queryAll<{ id: string; episode_id: string; ep_code: string; label: string }>(
      `SELECT t.id, d.episode_id, e.code as ep_code, t.label
       FROM thumbnails t
       JOIN deliverables d ON d.id = t.deliverable_id
       JOIN episodes e ON e.id = d.episode_id
       WHERE t.approval_status = 'pending' LIMIT 5`
    );
    for (const t of pendingThumbs) {
      attention.push({
        id: `th-${t.id}`,
        severity: 'info',
        category: 'Packaging',
        title: `${t.ep_code}: Thumbnail "${t.label}" awaiting approval`,
        subtitle: 'Compare and select approved thumbnail',
        link: `/episodes/${t.episode_id}?tab=packaging`,
      });
    }

    // 3. Overdue deadlines
    const overdueEps = queryAll<{ id: string; code: string; title: string; edit_deadline: string }>(
      `SELECT id, code, title, edit_deadline FROM episodes
       WHERE status NOT IN ('approved','ready_to_publish','scheduled','published','archived')
         AND edit_deadline IS NOT NULL AND edit_deadline < ? LIMIT 5`,
      nowIso
    );
    for (const e of overdueEps) {
      attention.push({
        id: `od-${e.id}`,
        severity: 'critical',
        category: 'Deadline',
        title: `${e.code}: Editing deadline missed`,
        subtitle: e.title,
        link: `/episodes/${e.id}`,
      });
    }

    // 4. Generated clips awaiting approval grouped by episode
    const clipBatches = queryAll<{ episode_id: string; ep_code: string; cnt: number }>(
      `SELECT c.episode_id, e.code as ep_code, COUNT(*) as cnt
       FROM clip_candidates c
       JOIN episodes e ON e.id = c.episode_id
       WHERE c.status IN ('suggested','awaiting_review')
       GROUP BY c.episode_id LIMIT 5`
    );
    for (const cb of clipBatches) {
      attention.push({
        id: `cb-${cb.episode_id}`,
        severity: 'info',
        category: 'Clip Factory',
        title: `${cb.ep_code}: ${cb.cnt} short-form clip(s) awaiting approval`,
        subtitle: 'Review in Clip Factory before publishing',
        link: `/short-form?episodeId=${cb.episode_id}`,
      });
    }

    // 5. Failed processing or publishing jobs
    const failedJobs = queryAll<{ id: string; job_type: string; error_message: string | null }>(
      `SELECT id, job_type, error_message FROM processing_jobs WHERE status = 'failed' ORDER BY created_at DESC LIMIT 4`
    );
    for (const fj of failedJobs) {
      attention.push({
        id: `fj-${fj.id}`,
        severity: 'critical',
        category: 'Worker Job',
        title: `Failed ${fj.job_type} job requires retry`,
        subtitle: fj.error_message || 'Inspect job logs in Clip Factory',
        link: `/short-form?tab=jobs`,
      });
    }

    // 6. Episodes awaiting handover (for camera crew/producers)
    const pendingHandover = queryAll<{ id: string; code: string; title: string }>(
      `SELECT id, code, title FROM episodes WHERE status = 'footage_pending' ORDER BY edit_deadline ASC LIMIT 5`
    );
    for (const ep of pendingHandover) {
      attention.push({
        id: `ho-${ep.id}`,
        severity: 'info',
        category: 'Handover',
        title: `${ep.code}: Footage handover pending`,
        subtitle: ep.title,
        link: `/episodes/${ep.id}?tab=handover`,
      });
    }

    // Show & Season Completion Progress (real computed data!)
    const shows = queryAll<{
      id: string;
      parent_show_id: string | null;
      show_type: string;
      title: string;
      short_name: string;
      logo_path: string | null;
      brand_color: string;
    }>(`SELECT id, parent_show_id, show_type, title, short_name, logo_path, brand_color FROM shows WHERE show_type != 'parent_brand' ORDER BY title ASC`);

    const showProgress = shows.map((s) => {
      const eps = queryAll<{ id: string; status: string }>(`SELECT id, status FROM episodes WHERE show_id = ?`, s.id);
      const totalPct = eps.reduce((acc, e) => acc + computeEpisodeProgress(e.id).percent, 0);
      const avgPct = eps.length > 0 ? Math.round(totalPct / eps.length) : 0;
      const published = eps.filter((e) => e.status === 'published').length;
      const approved = eps.filter((e) => ['approved', 'ready_to_publish', 'scheduled', 'published'].includes(e.status)).length;
      return {
        ...s,
        episodeCount: eps.length,
        approvedCount: approved,
        publishedCount: published,
        completionPct: avgPct,
      };
    });

    const isFullStudioRole = hasAnyRole(user, ['admin', 'producer', 'camera_crew', 'publisher', 'reviewer']);
    const isEditorOnly = !isFullStudioRole && user.roles.includes('editor');

    const episodes = queryAll<{
      id: string;
      code: string;
      title: string;
      status: string;
      edit_deadline: string | null;
      show_id: string;
      show_title: string;
      show_short_name: string;
      brand_color: string;
      editor_name: string | null;
      assigned_editor_id: string | null;
    }>(
      `SELECT e.id, e.code, e.title, e.status, e.edit_deadline, e.show_id, e.assigned_editor_id,
              s.title as show_title, s.short_name as show_short_name, s.brand_color,
              u.name as editor_name
       FROM episodes e
       JOIN shows s ON s.id = e.show_id
       LEFT JOIN users u ON u.id = e.assigned_editor_id
       WHERE e.status != 'archived'
         ${isEditorOnly ? 'AND (e.assigned_editor_id = ? OR EXISTS (SELECT 1 FROM deliverables d WHERE d.episode_id = e.id AND d.assigned_editor_id = ?))' : ''}
       ORDER BY e.edit_deadline ASC`,
      ...(isEditorOnly ? [user.id, user.id] : [])
    ).map((ep) => ({
      ...ep,
      progress: computeEpisodeProgress(ep.id),
    }));

    // Lazily ensure every assigned episode for this user has a synced editor task
    for (const ep of episodes) {
      if (ep.assigned_editor_id === user.id) {
        const hasEdTask = queryOne<{ id: string }>(
          `SELECT id FROM tasks WHERE episode_id = ? AND task_type IN ('edit_long_form', 'revisions') LIMIT 1`,
          ep.id
        );
        if (!hasEdTask) syncEditorTaskForEpisode(ep.id);
      }
    }

    const myTasks = queryAll(
      `SELECT t.*, e.code as episode_code, e.title as episode_title, e.status as episode_status, s.brand_color
       FROM tasks t
       JOIN episodes e ON e.id = t.episode_id
       JOIN shows s ON s.id = e.show_id
       WHERE t.assigned_to_id = ? AND t.status NOT IN ('done','cancelled')
       ORDER BY CASE t.priority WHEN 'urgent' THEN 1 WHEN 'high' THEN 2 WHEN 'medium' THEN 3 ELSE 4 END, t.due_at ASC LIMIT 10`,
      user.id
    );

    const recentUploads = queryAll(
      `SELECT m.id, m.file_name, m.asset_role, m.file_size_bytes, m.verification_status, m.created_at,
              e.id as episode_id, e.code as episode_code, s.brand_color
       FROM media_assets m
       JOIN episodes e ON e.id = m.episode_id
       JOIN shows s ON s.id = e.show_id
       WHERE m.asset_role IN ('raw_camera','audio','screen_recording','graphics')
       ORDER BY m.created_at DESC LIMIT 8`
    );

    const readyToSchedule = queryAll(
      `SELECT d.id as deliverable_id, d.title, d.deliverable_type, d.approved_version_id,
              e.id as episode_id, e.code as episode_code, s.brand_color
       FROM deliverables d
       JOIN episodes e ON e.id = d.episode_id
       JOIN shows s ON s.id = e.show_id
       WHERE d.status = 'approved' AND d.approved_version_id IS NOT NULL
         AND NOT EXISTS (SELECT 1 FROM scheduled_publications sp WHERE sp.deliverable_id = d.id AND sp.status IN ('scheduled','published'))
       ORDER BY d.approved_at DESC LIMIT 8`
    );

    const objectives = computeObjectivesProgress(user.organisation_id, user.id);
    const streaks = computePublishingStreaks();
    const records = computePerformanceRecords();
    const leveling = {
      personal: computeUserLevelProfile(user.id, user.roles, user.organisation_id),
      studio: computeStudioLevel(user.organisation_id),
    };
    const achievements = queryAll(
      `SELECT * FROM unlocked_achievements WHERE organisation_id = ? ORDER BY unlocked_at DESC`,
      user.organisation_id
    );
    const recentActivity = queryAll(
      `SELECT a.*, u.name as actor_name, u.avatar_color as actor_color
       FROM activity_logs a
       LEFT JOIN users u ON u.id = a.actor_id
       ORDER BY a.created_at DESC LIMIT 25`
    );

    const activeJobs = queryAll(
      `SELECT j.*, e.code as episode_code FROM processing_jobs j
       LEFT JOIN episodes e ON e.id = j.episode_id
       WHERE j.status IN ('queued','claimed','running')
       ORDER BY j.created_at DESC LIMIT 10`
    );

    return {
      kpis,
      attention,
      showProgress,
      episodes,
      myTasks,
      recentUploads,
      readyToSchedule,
      gamification: {
        objectives,
        streaks,
        records,
        achievements,
        leveling,
      },
      activeJobs,
      recentActivity,
    };
  });

  // Shows & Editions
  app.get('/api/shows', { preHandler: requireAuth }, async () => {
    const shows = queryAll<Record<string, unknown>>(`SELECT * FROM shows ORDER BY show_type ASC, title ASC`);
    const seasons = queryAll<Record<string, unknown>>(`SELECT * FROM seasons ORDER BY season_number ASC`);

    const enriched = shows.map((s) => {
      const showSeasons = seasons
        .filter((sea) => sea.show_id === s.id)
        .map((sea) => {
          const eps = queryAll<{ id: string; status: string }>(`SELECT id, status FROM episodes WHERE season_id = ?`, sea.id as string);
          const avg = eps.length > 0 ? Math.round(eps.reduce((acc, e) => acc + computeEpisodeProgress(e.id).percent, 0) / eps.length) : 0;
          return {
            ...sea,
            episodeCount: eps.length,
            publishedCount: eps.filter((e) => e.status === 'published').length,
            completionPct: avg,
          };
        });
      const eps = queryAll<{ id: string; status: string }>(`SELECT id, status FROM episodes WHERE show_id = ?`, s.id as string);
      const avgPct = eps.length > 0 ? Math.round(eps.reduce((acc, e) => acc + computeEpisodeProgress(e.id).percent, 0) / eps.length) : 0;
      return {
        ...s,
        deliverable_template: JSON.parse((s.deliverable_template_json as string) || '{}'),
        clipping_strategy: JSON.parse((s.clipping_strategy_json as string) || '{}'),
        seasons: showSeasons,
        episodeCount: eps.length,
        completionPct: avgPct,
      };
    });

    return { shows: enriched };
  });

  app.post('/api/shows', { preHandler: requireRoles(['admin', 'producer']) }, async (req, reply) => {
    const parsed = z
      .object({
        title: z.string().min(2),
        short_name: z.string().min(2).max(16),
        show_type: z.enum(['parent_brand', 'edition', 'show']).default('show'),
        parent_show_id: z.string().nullable().optional(),
        format: z.string().optional(),
        description: z.string().optional(),
        brand_color: z.string().default('#38BDF8'),
        target_runtime_mins: z.number().int().positive().default(60),
        deliverable_template: z.record(z.number().int().min(0)).optional(),
        clipping_strategy: z.record(z.unknown()).optional(),
      })
      .safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.flatten() });

    const id = `show-${crypto.randomUUID().slice(0, 8)}`;
    const slug = parsed.data.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') + '-' + id.slice(-4);
    const tpl = parsed.data.deliverable_template || { long_form: 1, trailer: 0, short_clip: 6, thumbnail: 2, promo: 0 };
    const strat = parsed.data.clipping_strategy || { defaultFraming: 'active_speaker', targetCount: 6, minDurationSec: 20, maxDurationSec: 60 };

    withTransaction(() => {
      runSql(
        `INSERT INTO shows (id, organisation_id, parent_show_id, show_type, title, short_name, slug, format, description, brand_color, target_runtime_mins, deliverable_template_json, clipping_strategy_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        id,
        req.authUser!.organisation_id,
        parsed.data.parent_show_id || null,
        parsed.data.show_type,
        parsed.data.title,
        parsed.data.short_name,
        slug,
        parsed.data.format || '',
        parsed.data.description || '',
        parsed.data.brand_color,
        parsed.data.target_runtime_mins,
        JSON.stringify(tpl),
        JSON.stringify(strat)
      );
      if (parsed.data.show_type !== 'parent_brand') {
        runSql(
          `INSERT INTO seasons (id, show_id, season_number, title, target_episode_count) VALUES (?, ?, 1, 'Season 01', 8)`,
          `sea-${id}-s1`,
          id
        );
      }
    });

    logActivity({
      actorId: req.authUser!.id,
      action: 'show.created',
      entityType: 'show',
      entityId: id,
      summary: `Created show "${parsed.data.title}" (${parsed.data.short_name})`,
    });

    return reply.code(201).send({ id, slug });
  });

  app.patch('/api/shows/:id', { preHandler: requireRoles(['admin', 'producer']) }, async (req, reply) => {
    const { id } = req.params as { id: string };
    const parsed = z
      .object({
        title: z.string().min(2).optional(),
        short_name: z.string().min(2).max(16).optional(),
        format: z.string().optional(),
        description: z.string().optional(),
        brand_color: z.string().optional(),
        logo_path: z.string().nullable().optional(),
        target_runtime_mins: z.number().int().positive().optional(),
        deliverable_template: z.record(z.number().int().min(0)).optional(),
        clipping_strategy: z.record(z.unknown()).optional(),
      })
      .safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.flatten() });

    const show = queryOne<Record<string, unknown>>(`SELECT * FROM shows WHERE id = ?`, id);
    if (!show) return reply.code(404).send({ error: 'Show not found' });

    runSql(
      `UPDATE shows
       SET title = ?, short_name = ?, format = ?, description = ?, brand_color = ?, logo_path = ?,
           target_runtime_mins = ?, deliverable_template_json = ?, clipping_strategy_json = ?
       WHERE id = ?`,
      parsed.data.title ?? (show.title as string),
      parsed.data.short_name ?? (show.short_name as string),
      parsed.data.format !== undefined ? parsed.data.format : (show.format as string),
      parsed.data.description !== undefined ? parsed.data.description : (show.description as string),
      parsed.data.brand_color ?? (show.brand_color as string),
      parsed.data.logo_path !== undefined ? parsed.data.logo_path : (show.logo_path as string | null),
      parsed.data.target_runtime_mins ?? (show.target_runtime_mins as number),
      parsed.data.deliverable_template ? JSON.stringify(parsed.data.deliverable_template) : (show.deliverable_template_json as string),
      parsed.data.clipping_strategy ? JSON.stringify(parsed.data.clipping_strategy) : (show.clipping_strategy_json as string),
      id
    );

    logActivity({
      actorId: req.authUser!.id,
      action: 'show.updated',
      entityType: 'show',
      entityId: id,
      summary: `Customized show "${parsed.data.title || show.title}"`,
    });
    return { ok: true };
  });

  // Custom Show Logo Upload & Serve (stored safely in runtime dir so custom shows have full branding!)
  const brandUploadsDir = path.join(os.homedir(), '.bangon-postprod-runtime', 'brand-uploads');

  app.post('/api/shows/:id/logo', { preHandler: requireRoles(['admin', 'producer']) }, async (req, reply) => {
    const { id } = req.params as { id: string };
    const show = queryOne<{ id: string; title: string }>(`SELECT id, title FROM shows WHERE id = ?`, id);
    if (!show) return reply.code(404).send({ error: 'Show not found' });

    const file = await req.file();
    if (!file) return reply.code(400).send({ error: 'Logo image file is required' });
    const ext = path.extname(file.filename || '.png').toLowerCase();
    if (!['.png', '.jpg', '.jpeg', '.webp', '.svg'].includes(ext)) {
      return reply.code(400).send({ error: 'Unsupported logo format. Please upload PNG, JPG, WebP, or SVG.' });
    }

    fs.mkdirSync(brandUploadsDir, { recursive: true });
    const fileName = `${id}_${Date.now()}${ext}`;
    const absPath = path.join(brandUploadsDir, fileName);
    await new Promise<void>((resolve, reject) => {
      const ws = fs.createWriteStream(absPath);
      file.file.pipe(ws);
      ws.on('finish', resolve);
      ws.on('error', reject);
      file.file.on('error', reject);
    });

    const logoUrl = `/api/brand-uploads/${fileName}`;
    runSql(`UPDATE shows SET logo_path = ? WHERE id = ?`, logoUrl, id);
    logActivity({
      actorId: req.authUser!.id,
      action: 'show.logo_updated',
      entityType: 'show',
      entityId: id,
      summary: `Uploaded custom logo for "${show.title}"`,
    });
    return { ok: true, logo_path: logoUrl };
  });

  app.get('/api/brand-uploads/:fileName', async (req, reply) => {
    const { fileName } = req.params as { fileName: string };
    const safeName = path.basename(fileName);
    const absPath = path.join(brandUploadsDir, safeName);
    if (!fs.existsSync(absPath)) return reply.code(404).send({ error: 'Logo not found' });
    const ext = path.extname(safeName).toLowerCase();
    const mimeMap: Record<string, string> = {
      '.png': 'image/png',
      '.jpg': 'image/jpeg',
      '.jpeg': 'image/jpeg',
      '.webp': 'image/webp',
      '.svg': 'image/svg+xml',
    };
    reply.header('Content-Type', mimeMap[ext] || 'application/octet-stream');
    reply.header('Cache-Control', 'public, max-age=86400');
    return fs.createReadStream(absPath);
  });

  app.delete('/api/shows/:id', { preHandler: requireRoles(['admin', 'producer']) }, async (req, reply) => {
    const { id } = req.params as { id: string };
    const show = queryOne<{ id: string; title: string }>(`SELECT id, title FROM shows WHERE id = ?`, id);
    if (!show) return reply.code(404).send({ error: 'Show not found' });
    const epCount = queryOne<{ c: number }>(`SELECT COUNT(*) as c FROM episodes WHERE show_id = ? AND status != 'archived'`, id)?.c || 0;
    if (epCount > 0) {
      return reply.code(409).send({ error: `Archive or remove this show's ${epCount} episode(s) first before deleting the show.` });
    }
    const childCount = queryOne<{ c: number }>(`SELECT COUNT(*) as c FROM shows WHERE parent_show_id = ?`, id)?.c || 0;
    if (childCount > 0) {
      return reply.code(409).send({ error: 'Delete child editions before deleting a parent brand.' });
    }
    withTransaction(() => {
      runSql(`DELETE FROM episodes WHERE show_id = ?`, id);
      runSql(`DELETE FROM shows WHERE id = ?`, id);
    });
    logActivity({
      actorId: req.authUser!.id,
      action: 'show.deleted',
      entityType: 'show',
      entityId: id,
      summary: `Deleted show "${show.title}"`,
    });
    return { ok: true };
  });

  app.post('/api/shows/:id/seasons', { preHandler: requireRoles(['admin', 'producer']) }, async (req, reply) => {
    const { id } = req.params as { id: string };
    const parsed = z
      .object({
        season_number: z.number().int().positive(),
        title: z.string().min(1),
        target_episode_count: z.number().int().positive().default(8),
      })
      .safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.flatten() });

    const seaId = `sea-${id.slice(-6)}-s${parsed.data.season_number}-${crypto.randomUUID().slice(0, 4)}`;
    runSql(
      `INSERT INTO seasons (id, show_id, season_number, title, target_episode_count) VALUES (?, ?, ?, ?, ?)`,
      seaId,
      id,
      parsed.data.season_number,
      parsed.data.title,
      parsed.data.target_episode_count
    );
    return reply.code(201).send({ id: seaId });
  });

  // Episodes List & Creation
  app.get('/api/episodes', { preHandler: requireAuth }, async (req) => {
    const q = req.query as { showId?: string; status?: string; editorId?: string; search?: string };
    const user = req.authUser!;
    const conditions: string[] = [];
    const params: (string | number)[] = [];

    if (q.showId) {
      conditions.push(`(e.show_id = ? OR s.parent_show_id = ?)`);
      params.push(q.showId, q.showId);
    }
    if (q.status) {
      conditions.push(`e.status = ?`);
      params.push(q.status);
    }
    if (q.editorId) {
      conditions.push(`e.assigned_editor_id = ?`);
      params.push(q.editorId);
    }
    if (q.search) {
      conditions.push(`(LOWER(e.title) LIKE LOWER(?) OR LOWER(e.code) LIKE LOWER(?) OR LOWER(s.title) LIKE LOWER(?))`);
      params.push(`%${q.search}%`, `%${q.search}%`, `%${q.search}%`);
    }

    // Backend RBAC scoping for editors and external collaborators
    if (!hasAnyRole(user, ['admin', 'producer', 'camera_crew', 'publisher', 'reviewer'])) {
      if (user.roles.includes('editor')) {
        conditions.push(
          `(e.assigned_editor_id = ? OR EXISTS (SELECT 1 FROM deliverables d WHERE d.episode_id = e.id AND d.assigned_editor_id = ?) OR EXISTS (SELECT 1 FROM tasks t WHERE t.episode_id = e.id AND t.assigned_to_id = ?))`
        );
        params.push(user.id, user.id, user.id);
      } else {
        return { episodes: [] };
      }
    }

    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const rows = queryAll<Record<string, unknown>>(
      `SELECT e.*, s.title as show_title, s.short_name as show_short_name, s.brand_color, s.logo_path as show_logo,
              sea.season_number, sea.title as season_title,
              ed.name as editor_name, ed.avatar_color as editor_color,
              pr.name as producer_name
       FROM episodes e
       JOIN shows s ON s.id = e.show_id
       JOIN seasons sea ON sea.id = e.season_id
       LEFT JOIN users ed ON ed.id = e.assigned_editor_id
       LEFT JOIN users pr ON pr.id = e.assigned_producer_id
       ${where}
       ORDER BY e.created_at DESC`,
      ...params
    );

    const episodes = rows.map((ep) => ({
      ...ep,
      progress: computeEpisodeProgress(ep.id as string),
    }));

    return { episodes };
  });

  app.post('/api/episodes', { preHandler: requireRoles(['admin', 'producer', 'camera_crew']) }, async (req, reply) => {
    const parsed = z
      .object({
        show_id: z.string().min(1),
        season_id: z.string().optional(),
        episode_number: z.number().int().positive(),
        title: z.string().min(2),
        assigned_editor_id: z.string().nullable().optional(),
        assigned_producer_id: z.string().nullable().optional(),
        filmed_at: z.string().nullable().optional(),
        edit_deadline: z.string().nullable().optional(),
        target_publish_at: z.string().nullable().optional(),
        editing_instructions: z.string().optional(),
      })
      .safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.flatten() });

    const show = queryOne<{
      id: string;
      title: string;
      short_name: string;
      show_type: string;
      deliverable_template_json: string;
    }>(`SELECT id, title, short_name, show_type, deliverable_template_json FROM shows WHERE id = ?`, parsed.data.show_id);
    if (!show) return reply.code(404).send({ error: 'Show not found' });
    if (show.show_type === 'parent_brand') {
      return reply.code(400).send({ error: 'Select a specific Edition (e.g. Sports, Internet, Music) rather than the Parent Brand' });
    }

    let seasonId = parsed.data.season_id;
    if (!seasonId) {
      const sea = queryOne<{ id: string }>(`SELECT id FROM seasons WHERE show_id = ? ORDER BY season_number DESC LIMIT 1`, show.id);
      if (!sea) {
        seasonId = `sea-${show.id.slice(-6)}-s1`;
        runSql(`INSERT INTO seasons (id, show_id, season_number, title) VALUES (?, ?, 1, 'Season 01')`, seasonId, show.id);
      } else {
        seasonId = sea.id;
      }
    }
    const season = queryOne<{ season_number: number }>(`SELECT season_number FROM seasons WHERE id = ?`, seasonId)!;
    const epCode = `${show.short_name}-S${String(season.season_number).padStart(2, '0')}E${String(parsed.data.episode_number).padStart(2, '0')}`;
    const existingCode = queryOne(`SELECT id FROM episodes WHERE code = ?`, epCode);
    if (existingCode) return reply.code(409).send({ error: `Episode ${epCode} already exists` });

    const id = `ep-${crypto.randomUUID().slice(0, 8)}`;
    const nasPath = `Bang On/Shows/${show.title}/Season ${String(season.season_number).padStart(2, '0')}/Episode ${String(parsed.data.episode_number).padStart(2, '0')}`;
    const tpl = JSON.parse(show.deliverable_template_json || '{}') as Record<string, number>;

    withTransaction(() => {
      runSql(
        `INSERT INTO episodes (id, show_id, season_id, episode_number, title, code, status, assigned_producer_id, assigned_editor_id, filmed_at, edit_deadline, target_publish_at, editing_instructions, nas_folder_path)
         VALUES (?, ?, ?, ?, ?, ?, 'footage_pending', ?, ?, ?, ?, ?, ?, ?)`,
        id,
        show.id,
        seasonId!,
        parsed.data.episode_number,
        parsed.data.title,
        epCode,
        parsed.data.assigned_producer_id || req.authUser!.id,
        parsed.data.assigned_editor_id || null,
        parsed.data.filmed_at || new Date().toISOString(),
        parsed.data.edit_deadline || null,
        parsed.data.target_publish_at || null,
        parsed.data.editing_instructions || '',
        nasPath
      );

      // Instantiate configurable template deliverables
      if ((tpl.long_form || 1) >= 1) {
        runSql(
          `INSERT INTO deliverables (id, episode_id, deliverable_type, title, status, is_required, assigned_editor_id, deadline, aspect_ratio, target_platforms_json)
           VALUES (?, ?, 'long_form', ?, 'not_started', 1, ?, ?, '16:9', '["youtube"]')`,
          `del-${id}-main`,
          id,
          `${epCode} — Full Episode`,
          parsed.data.assigned_editor_id || null,
          parsed.data.edit_deadline || null
        );
      }
      if ((tpl.trailer || 0) >= 1) {
        runSql(
          `INSERT INTO deliverables (id, episode_id, deliverable_type, title, status, is_required, assigned_editor_id, deadline, aspect_ratio, target_platforms_json)
           VALUES (?, ?, 'trailer', ?, 'not_started', 1, ?, ?, '16:9', '["youtube","tiktok","instagram_reels"]')`,
          `del-${id}-trailer`,
          id,
          `${epCode} — Official Trailer`,
          parsed.data.assigned_editor_id || null,
          parsed.data.edit_deadline || null
        );
      }
      if ((tpl.thumbnail || 1) >= 1) {
        runSql(
          `INSERT INTO deliverables (id, episode_id, deliverable_type, title, status, is_required, deadline, aspect_ratio, target_platforms_json)
           VALUES (?, ?, 'thumbnail', ?, 'not_started', 1, ?, '16:9', '["youtube"]')`,
          `del-${id}-thumb`,
          id,
          `${epCode} — Thumbnail Pack`,
          parsed.data.edit_deadline || null
        );
      }

      if (parsed.data.assigned_editor_id) {
        runSql(
          `INSERT INTO assignment_history (id, episode_id, assignee_id, assigned_by_id, action, notes)
           VALUES (?, ?, ?, ?, 'assigned', 'Initial episode editor assignment')`,
          crypto.randomUUID(),
          id,
          parsed.data.assigned_editor_id,
          req.authUser!.id
        );
      }
    });

    if (parsed.data.assigned_editor_id) {
      syncEditorTaskForEpisode(id, { actorId: req.authUser!.id });
    }

    logActivity({
      actorId: req.authUser!.id,
      action: 'episode.created',
      entityType: 'episode',
      entityId: id,
      episodeId: id,
      summary: `Created episode ${epCode}: ${parsed.data.title}`,
    });

    return reply.code(201).send({ id, code: epCode, nas_folder_path: nasPath });
  });

  // Permanent Episode Workspace
  app.get('/api/episodes/:id', { preHandler: requireAuth }, async (req, reply) => {
    const { id } = req.params as { id: string };
    if (!canUserAccessEpisode(req.authUser!, id)) {
      return reply.code(403).send({ error: 'You do not have permission to access this episode' });
    }

    const episode = queryOne<Record<string, unknown>>(
      `SELECT e.*, s.title as show_title, s.short_name as show_short_name, s.brand_color, s.logo_path as show_logo,
              s.clipping_strategy_json, s.deliverable_template_json,
              sea.season_number, sea.title as season_title,
              ed.name as editor_name, ed.email as editor_email,
              pr.name as producer_name
       FROM episodes e
       JOIN shows s ON s.id = e.show_id
       JOIN seasons sea ON sea.id = e.season_id
       LEFT JOIN users ed ON ed.id = e.assigned_editor_id
       LEFT JOIN users pr ON pr.id = e.assigned_producer_id
       WHERE e.id = ?`,
      id
    );
    if (!episode) return reply.code(404).send({ error: 'Episode not found' });

    const handover = queryOne(`SELECT * FROM footage_handovers WHERE episode_id = ? ORDER BY created_at DESC LIMIT 1`, id);
    const media = queryAll(`SELECT * FROM media_assets WHERE episode_id = ? ORDER BY asset_role ASC, created_at DESC`, id);
    const deliverables = queryAll<Record<string, unknown>>(`SELECT * FROM deliverables WHERE episode_id = ? ORDER BY deliverable_type ASC, created_at ASC`, id);

    const versions = queryAll(
      `SELECT vv.*, d.title as deliverable_title, d.deliverable_type, u.name as uploader_name,
              (SELECT COUNT(*) FROM comments c WHERE c.video_version_id = vv.id) as total_comments,
              (SELECT COUNT(*) FROM comments c WHERE c.video_version_id = vv.id AND c.status IN ('open','reopened')) as open_comments
       FROM video_versions vv
       JOIN deliverables d ON d.id = vv.deliverable_id
       LEFT JOIN users u ON u.id = vv.uploaded_by_id
       WHERE d.episode_id = ?
       ORDER BY d.deliverable_type ASC, vv.version_number DESC`,
      id
    );

    const tasks = queryAll(
      `SELECT t.*, u.name as assignee_name FROM tasks t LEFT JOIN users u ON u.id = t.assigned_to_id WHERE t.episode_id = ? ORDER BY t.due_at ASC`,
      id
    );

    const clips = queryAll(
      `SELECT c.*, d.status as deliverable_status, d.approved_version_id, vv.media_asset_id as rendered_asset_id
       FROM clip_candidates c
       JOIN deliverables d ON d.id = c.deliverable_id
       LEFT JOIN video_versions vv ON vv.id = c.rendered_version_id
       WHERE c.episode_id = ?
       ORDER BY c.quality_score DESC, c.created_at DESC`,
      id
    );

    const packaging = queryAll(
      `SELECT pm.*, d.title as deliverable_title, d.deliverable_type FROM packaging_metadata pm
       JOIN deliverables d ON d.id = pm.deliverable_id WHERE d.episode_id = ?`,
      id
    );

    const thumbnails = queryAll(
      `SELECT th.*, d.title as deliverable_title FROM thumbnails th
       JOIN deliverables d ON d.id = th.deliverable_id WHERE d.episode_id = ? ORDER BY th.version_number DESC`,
      id
    );

    const publications = queryAll(
      `SELECT sp.*, pa.account_name, pp.published_url, pp.published_at, pp.id as published_post_id
       FROM scheduled_publications sp
       JOIN deliverables d ON d.id = sp.deliverable_id
       JOIN publishing_accounts pa ON pa.id = sp.publishing_account_id
       LEFT JOIN published_posts pp ON pp.scheduled_publication_id = sp.id
       WHERE d.episode_id = ?
       ORDER BY sp.scheduled_for DESC`,
      id
    );

    const jobs = queryAll(`SELECT * FROM processing_jobs WHERE episode_id = ? ORDER BY created_at DESC LIMIT 20`, id);
    const activity = queryAll(
      `SELECT a.*, u.name as actor_name FROM activity_logs a LEFT JOIN users u ON u.id = a.actor_id WHERE a.episode_id = ? ORDER BY a.created_at DESC LIMIT 40`,
      id
    );
    const assignmentHistory = queryAll(
      `SELECT ah.*, u1.name as assignee_name, u2.name as assigned_by_name
       FROM assignment_history ah
       LEFT JOIN users u1 ON u1.id = ah.assignee_id
       LEFT JOIN users u2 ON u2.id = ah.assigned_by_id
       WHERE ah.episode_id = ? ORDER BY ah.created_at DESC`,
      id
    );
    const transcripts = queryAll(`SELECT * FROM transcripts WHERE episode_id = ? ORDER BY created_at DESC`, id);

    return {
      episode: {
        ...episode,
        clipping_strategy: JSON.parse((episode.clipping_strategy_json as string) || '{}'),
        deliverable_template: JSON.parse((episode.deliverable_template_json as string) || '{}'),
      },
      progress: computeEpisodeProgress(id),
      handover: handover || null,
      media,
      deliverables,
      versions,
      tasks,
      clips,
      packaging,
      thumbnails,
      publications,
      jobs,
      transcripts,
      assignmentHistory,
      activity,
    };
  });

  app.patch('/api/episodes/:id', { preHandler: requireAuth }, async (req, reply) => {
    const { id } = req.params as { id: string };
    const user = req.authUser!;
    if (!canUserAccessEpisode(user, id)) {
      return reply.code(403).send({ error: 'Access denied' });
    }
    const parsed = z
      .object({
        title: z.string().min(2).optional(),
        status: z
          .enum([
            'footage_pending',
            'footage_received',
            'awaiting_assignment',
            'assigned',
            'editing',
            'awaiting_review',
            'revisions_required',
            'approved',
            'ready_to_publish',
            'scheduled',
            'published',
            'blocked',
            'on_hold',
            'failed',
            'archived',
          ])
          .optional(),
        assigned_editor_id: z.string().nullable().optional(),
        assigned_producer_id: z.string().nullable().optional(),
        edit_deadline: z.string().nullable().optional(),
        target_publish_at: z.string().nullable().optional(),
        editing_instructions: z.string().optional(),
      })
      .safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.flatten() });

    const ep = queryOne<Record<string, unknown>>(`SELECT * FROM episodes WHERE id = ?`, id);
    if (!ep) return reply.code(404).send({ error: 'Episode not found' });

    // RBAC checks: Editors must NOT manually override episode pipeline status, assignments, deadlines, or instructions!
    if (parsed.data.status !== undefined && !hasAnyRole(user, ['admin', 'producer', 'publisher'])) {
      return reply.code(403).send({ error: 'Only Producers or Admins can manually change episode pipeline status' });
    }
    const producerOnlyStatuses = ['approved', 'ready_to_publish', 'scheduled', 'published', 'archived'];
    if (parsed.data.status && producerOnlyStatuses.includes(parsed.data.status) && !hasAnyRole(user, ['admin', 'producer', 'publisher'])) {
      return reply.code(403).send({ error: 'Only Producers, Admins or Publishers can move episode to this status' });
    }
    if (
      (parsed.data.assigned_editor_id !== undefined ||
        parsed.data.assigned_producer_id !== undefined ||
        parsed.data.edit_deadline !== undefined ||
        parsed.data.editing_instructions !== undefined ||
        parsed.data.title !== undefined) &&
      !hasAnyRole(user, ['admin', 'producer'])
    ) {
      return reply.code(403).send({ error: 'Only Producers or Admins can edit episode assignment, deadline, or brief settings' });
    }

    const nextEditor = parsed.data.assigned_editor_id !== undefined ? parsed.data.assigned_editor_id : (ep.assigned_editor_id as string | null);
    let nextStatus = parsed.data.status ?? (ep.status as string);
    if (parsed.data.assigned_editor_id && ep.status === 'awaiting_assignment' && !parsed.data.status) {
      nextStatus = 'assigned';
    }

    withTransaction(() => {
      runSql(
        `UPDATE episodes
         SET title = ?, status = ?, assigned_editor_id = ?, assigned_producer_id = ?, edit_deadline = ?, target_publish_at = ?, editing_instructions = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
         WHERE id = ?`,
        parsed.data.title ?? (ep.title as string),
        nextStatus,
        nextEditor,
        parsed.data.assigned_producer_id !== undefined ? parsed.data.assigned_producer_id : (ep.assigned_producer_id as string | null),
        parsed.data.edit_deadline !== undefined ? parsed.data.edit_deadline : (ep.edit_deadline as string | null),
        parsed.data.target_publish_at !== undefined ? parsed.data.target_publish_at : (ep.target_publish_at as string | null),
        parsed.data.editing_instructions !== undefined ? parsed.data.editing_instructions : (ep.editing_instructions as string),
        id
      );

      if (parsed.data.assigned_editor_id && parsed.data.assigned_editor_id !== ep.assigned_editor_id) {
        runSql(
          `UPDATE deliverables SET assigned_editor_id = ? WHERE episode_id = ? AND deliverable_type = 'long_form' AND assigned_editor_id IS NULL`,
          parsed.data.assigned_editor_id,
          id
        );
        runSql(
          `INSERT INTO assignment_history (id, episode_id, assignee_id, assigned_by_id, action, notes)
           VALUES (?, ?, ?, ?, 'assigned', 'Editor assigned to episode')`,
          crypto.randomUUID(),
          id,
          parsed.data.assigned_editor_id,
          user.id
        );
        createNotification({
          userId: parsed.data.assigned_editor_id,
          eventType: 'editor.assigned',
          title: `Assigned to ${ep.code}`,
          body: `You have been assigned to edit "${ep.title}".`,
          linkPath: `/episodes/${id}`,
          entityType: 'episode',
          entityId: id,
        });
      }
    });

    // Automatically keep assigned editor's task synchronized with episode assignment, status & deadline
    syncEditorTaskForEpisode(id, { actorId: user.id });

    logActivity({
      actorId: user.id,
      action: 'episode.updated',
      entityType: 'episode',
      entityId: id,
      episodeId: id,
      summary: `Updated ${ep.code}: status=${nextStatus}`,
    });

    evaluateAchievements(user.organisation_id, user.id);
    return { ok: true, status: nextStatus, progress: computeEpisodeProgress(id) };
  });

  // Tasks & Editor Workspace
  app.get('/api/tasks', { preHandler: requireAuth }, async (req) => {
    const q = req.query as { mine?: string; episodeId?: string; status?: string };
    const user = req.authUser!;

    // Ensure every active episode assigned to an editor automatically has a live synced editor task
    const assignedEps = hasAnyRole(user, ['admin', 'producer'])
      ? queryAll<{ id: string }>(
          `SELECT id FROM episodes WHERE assigned_editor_id IS NOT NULL AND status != 'archived'`
        )
      : queryAll<{ id: string }>(
          `SELECT id FROM episodes WHERE assigned_editor_id = ? AND status != 'archived'`,
          user.id
        );
    for (const aep of assignedEps) {
      const hasEdTask = queryOne<{ id: string }>(
        `SELECT id FROM tasks WHERE episode_id = ? AND task_type IN ('edit_long_form', 'revisions') LIMIT 1`,
        aep.id
      );
      if (!hasEdTask) {
        syncEditorTaskForEpisode(aep.id);
      }
    }

    const conds: string[] = [];
    const params: string[] = [];

    if (q.mine === 'true' || (!hasAnyRole(user, ['admin', 'producer']) && user.roles.includes('editor'))) {
      conds.push(`t.assigned_to_id = ?`);
      params.push(user.id);
    }
    if (q.episodeId) {
      conds.push(`t.episode_id = ?`);
      params.push(q.episodeId);
    }
    if (q.status) {
      conds.push(`t.status = ?`);
      params.push(q.status);
    }

    const where = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
    const rows = queryAll<Record<string, unknown>>(
      `SELECT t.*, e.code as episode_code, e.title as episode_title, e.status as episode_status,
              e.nas_folder_path, s.title as show_title, s.brand_color,
              u.name as assignee_name, d.title as deliverable_title,
              (SELECT COUNT(*) FROM media_assets m WHERE m.episode_id = e.id AND m.asset_role IN ('raw_camera','audio','screen_recording','graphics')) as raw_footage_count,
              (SELECT fh.status FROM footage_handovers fh WHERE fh.episode_id = e.id ORDER BY fh.created_at DESC LIMIT 1) as handover_status,
              (SELECT COUNT(*) FROM video_versions vv JOIN deliverables dd ON dd.id = vv.deliverable_id WHERE dd.episode_id = e.id) as version_count,
              (SELECT COUNT(*) FROM comments c JOIN deliverables dd ON dd.id = c.deliverable_id WHERE dd.episode_id = e.id AND c.status IN ('open','reopened')) as open_comments_count
       FROM tasks t
       JOIN episodes e ON e.id = t.episode_id
       JOIN shows s ON s.id = e.show_id
       LEFT JOIN users u ON u.id = t.assigned_to_id
       LEFT JOIN deliverables d ON d.id = t.deliverable_id
       ${where}
       ORDER BY CASE WHEN t.status = 'done' THEN 1 ELSE 0 END ASC,
                CASE t.priority WHEN 'urgent' THEN 1 WHEN 'high' THEN 2 WHEN 'medium' THEN 3 ELSE 4 END,
                t.due_at ASC`,
      ...params
    );
    const tasks = rows.map((t) => ({
      ...t,
      episode_progress_pct: computeEpisodeProgress(t.episode_id as string).percent,
    }));
    return { tasks };
  });

  app.post('/api/tasks', { preHandler: requireRoles(['admin', 'producer', 'editor']) }, async (req, reply) => {
    const parsed = z
      .object({
        episode_id: z.string().min(1),
        deliverable_id: z.string().nullable().optional(),
        title: z.string().min(2),
        description: z.string().optional(),
        task_type: z.enum(['ingest', 'edit_long_form', 'edit_clip', 'revisions', 'thumbnail', 'packaging', 'publish', 'ai_agent']).default('edit_long_form'),
        priority: z.enum(['low', 'medium', 'high', 'urgent']).default('medium'),
        assigned_to_id: z.string().nullable().optional(),
        is_ai_agent_task: z.boolean().default(false),
        due_at: z.string().nullable().optional(),
      })
      .safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.flatten() });

    const id = `tsk-${crypto.randomUUID().slice(0, 8)}`;
    runSql(
      `INSERT INTO tasks (id, episode_id, deliverable_id, title, description, task_type, priority, assigned_to_id, assigned_by_id, is_ai_agent_task, due_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      id,
      parsed.data.episode_id,
      parsed.data.deliverable_id || null,
      parsed.data.title,
      parsed.data.description || '',
      parsed.data.task_type,
      parsed.data.priority,
      parsed.data.assigned_to_id || null,
      req.authUser!.id,
      parsed.data.is_ai_agent_task ? 1 : 0,
      parsed.data.due_at || null
    );

    if (parsed.data.assigned_to_id) {
      createNotification({
        userId: parsed.data.assigned_to_id,
        eventType: 'task.assigned',
        title: `New task: ${parsed.data.title}`,
        body: parsed.data.description || 'Check My Tasks for details and media paths.',
        linkPath: `/episodes/${parsed.data.episode_id}`,
        entityType: 'task',
        entityId: id,
      });
    }

    logActivity({
      actorId: req.authUser!.id,
      action: 'task.created',
      entityType: 'task',
      entityId: id,
      episodeId: parsed.data.episode_id,
      summary: `Created task "${parsed.data.title}"`,
    });

    return reply.code(201).send({ id });
  });

  app.patch('/api/tasks/:id', { preHandler: requireAuth }, async (req, reply) => {
    const { id } = req.params as { id: string };
    const task = queryOne<Record<string, unknown>>(`SELECT * FROM tasks WHERE id = ?`, id);
    if (!task) return reply.code(404).send({ error: 'Task not found' });

    const user = req.authUser!;
    if (!hasAnyRole(user, ['admin', 'producer']) && task.assigned_to_id !== user.id) {
      return reply.code(403).send({ error: 'You can only update your own assigned tasks' });
    }

    const parsed = z
      .object({
        status: z.enum(['todo', 'in_progress', 'blocked', 'in_review', 'done', 'cancelled']).optional(),
        priority: z.enum(['low', 'medium', 'high', 'urgent']).optional(),
        assigned_to_id: z.string().nullable().optional(),
        blocker_reason: z.string().nullable().optional(),
        description: z.string().optional(),
      })
      .safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.flatten() });

    const nextStatus = parsed.data.status ?? (task.status as string);
    const completedAt = nextStatus === 'done' ? new Date().toISOString() : (task.completed_at as string | null);

    runSql(
      `UPDATE tasks SET status = ?, priority = ?, assigned_to_id = ?, blocker_reason = ?, description = ?, completed_at = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`,
      nextStatus,
      parsed.data.priority ?? (task.priority as string),
      parsed.data.assigned_to_id !== undefined ? parsed.data.assigned_to_id : (task.assigned_to_id as string | null),
      parsed.data.blocker_reason !== undefined ? parsed.data.blocker_reason : (task.blocker_reason as string | null),
      parsed.data.description ?? (task.description as string),
      completedAt,
      id
    );

    if (nextStatus === 'blocked') {
      notifyRoleUsers(['producer', 'admin'], {
        eventType: 'task.blocked',
        title: `Blocker flagged on "${task.title}"`,
        body: parsed.data.blocker_reason || 'Editor flagged a production blocker.',
        linkPath: `/episodes/${task.episode_id}`,
        entityType: 'task',
        entityId: id,
        excludeUserId: user.id,
      });
    }

    logActivity({
      actorId: user.id,
      action: 'task.updated',
      entityType: 'task',
      entityId: id,
      episodeId: task.episode_id as string,
      summary: `Task "${task.title}" → ${nextStatus}`,
    });

    return { ok: true, status: nextStatus };
  });

  // Structured AI Editing Agent Brief (Claude Code / Codex / Gemini)
  app.get('/api/episodes/:id/ai-brief', { preHandler: requireAuth }, async (req, reply) => {
    const { id } = req.params as { id: string };
    if (!canUserAccessEpisode(req.authUser!, id)) return reply.code(403).send({ error: 'Access denied' });

    const ep = queryOne<Record<string, unknown>>(
      `SELECT e.*, s.title as show_title, s.short_name, s.format, s.clipping_strategy_json
       FROM episodes e JOIN shows s ON s.id = e.show_id WHERE e.id = ?`,
      id
    );
    if (!ep) return reply.code(404).send({ error: 'Episode not found' });

    const media = queryAll(
      `SELECT id, asset_role, file_name, relative_path, camera_source, duration_seconds, width, height, fps, verification_status, sha256_checksum
       FROM media_assets WHERE episode_id = ?`,
      id
    );

    const openComments = queryAll(
      `SELECT c.id, c.comment_type, c.timestamp_seconds, c.end_timestamp_seconds, c.category, c.priority, c.body, vv.version_number
       FROM comments c
       JOIN video_versions vv ON vv.id = c.video_version_id
       JOIN deliverables d ON d.id = c.deliverable_id
       WHERE d.episode_id = ? AND c.status IN ('open','reopened')
       ORDER BY vv.version_number DESC, c.timestamp_seconds ASC`,
      id
    );

    const brief = {
      schemaVersion: '1.0',
      generatedAt: new Date().toISOString(),
      verificationWarning:
        'AI editing agents MUST NOT be assumed to have completed edits upon receiving this brief. All rendered outputs must be uploaded as a new video version and reviewed by a human Producer.',
      episode: {
        id: ep.id,
        code: ep.code,
        title: ep.title,
        show: ep.show_title,
        format: ep.format,
        status: ep.status,
        deadline: ep.edit_deadline,
        nasFolderPath: ep.nas_folder_path,
        editingInstructions: ep.editing_instructions,
        clippingStrategy: JSON.parse((ep.clipping_strategy_json as string) || '{}'),
      },
      mediaFiles: media,
      unresolvedRevisionNotes: openComments,
    };

    const markdown = [
      `# Bang On AI Editing Brief — ${ep.code}`,
      `**Show:** ${ep.show_title} (${ep.format})`,
      `**Episode:** ${ep.title}`,
      `**NAS Path:** \`${ep.nas_folder_path}\``,
      `**Deadline:** ${ep.edit_deadline || 'Not set'}`,
      ``,
      `## Editing Instructions`,
      `${ep.editing_instructions || 'None specified.'}`,
      ``,
      `## Media Files (${media.length})`,
      ...media.map(
        (m: Record<string, unknown>) =>
          `- [${m.asset_role}] \`${m.relative_path}\` (${m.verification_status}, ${m.width || '?'}x${m.height || '?'} @ ${m.fps || '?'}fps)`
      ),
      ``,
      `## Unresolved Revision Comments (${openComments.length})`,
      ...(openComments.length
        ? openComments.map(
            (c: Record<string, unknown>) =>
              `- **V${c.version_number}** [${c.timestamp_seconds != null ? `${Number(c.timestamp_seconds).toFixed(1)}s` : 'General'}] (${c.priority}/${c.category}): ${c.body}`
          )
        : ['- No open comments.']),
      ``,
      `> **Verification Policy:** Upload output as a new version via \`POST /api/deliverables/:id/versions\`. Output requires human Producer verification before approval.`,
    ].join('\n');

    return { brief, markdown };
  });
}
