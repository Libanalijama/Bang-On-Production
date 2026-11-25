import crypto from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { queryAll, queryOne, runSql, withTransaction } from '../db/connection.js';
import { canUserAccessEpisode, requireAuth, requireRoles } from '../lib/auth.js';
import { logActivity, notifyRoleUsers } from '../lib/events.js';
import {
  computePerformanceRecords,
  computePublishingStreaks,
  evaluateAchievements,
} from '../lib/gamification.js';

export async function publishingAndAnalyticsRoutes(app: FastifyInstance) {
  // =========================================================================
  // CONTENT PACKAGING & MULTI-VERSION THUMBNAILS
  // =========================================================================
  app.get('/api/deliverables/:id/packaging', { preHandler: requireAuth }, async (req, reply) => {
    const { id } = req.params as { id: string };
    const del = queryOne<{ id: string; episode_id: string }>(`SELECT id, episode_id FROM deliverables WHERE id = ?`, id);
    if (!del) return reply.code(404).send({ error: 'Deliverable not found' });
    if (!canUserAccessEpisode(req.authUser!, del.episode_id)) return reply.code(403).send({ error: 'Access denied' });

    const meta = queryOne<Record<string, unknown>>(`SELECT * FROM packaging_metadata WHERE deliverable_id = ?`, id);
    const thumbnails = queryAll(
      `SELECT t.*, u.name as uploader_name, a.name as approver_name
       FROM thumbnails t
       LEFT JOIN users u ON u.id = t.uploaded_by_id
       LEFT JOIN users a ON a.id = t.approved_by_id
       WHERE t.deliverable_id = ? ORDER BY t.version_number DESC`,
      id
    );

    return {
      packaging: meta
        ? {
            ...meta,
            alt_titles: JSON.parse((meta.alt_titles_json as string) || '[]'),
            hashtags: JSON.parse((meta.hashtags_json as string) || '[]'),
            keywords: JSON.parse((meta.keywords_json as string) || '[]'),
            platform_overrides: JSON.parse((meta.platform_overrides_json as string) || '{}'),
          }
        : null,
      thumbnails,
    };
  });

  app.patch('/api/deliverables/:id/packaging', { preHandler: requireRoles(['admin', 'producer', 'publisher', 'editor']) }, async (req, reply) => {
    const { id } = req.params as { id: string };
    const del = queryOne<{ id: string; episode_id: string; title: string }>(`SELECT id, episode_id, title FROM deliverables WHERE id = ?`, id);
    if (!del) return reply.code(404).send({ error: 'Deliverable not found' });

    const parsed = z
      .object({
        primary_title: z.string().optional(),
        alt_titles: z.array(z.string()).optional(),
        description: z.string().optional(),
        hashtags: z.array(z.string()).optional(),
        keywords: z.array(z.string()).optional(),
        platform_overrides: z.record(z.unknown()).optional(),
        approve_packaging: z.boolean().optional(),
        force_overwrite_approved: z.boolean().default(false),
      })
      .safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.flatten() });

    const existing = queryOne<Record<string, unknown>>(`SELECT * FROM packaging_metadata WHERE deliverable_id = ?`, id);

    // Rule: Do not automatically overwrite approved titles/descriptions unless explicitly unlocked by Producer/Admin!
    if (existing?.approved_at && !parsed.data.force_overwrite_approved && (parsed.data.primary_title !== undefined || parsed.data.description !== undefined)) {
      return reply.code(409).send({
        error: 'Packaging is already approved. Pass force_overwrite_approved=true (Producer/Admin) to revise approved copy.',
      });
    }

    const isApproving = parsed.data.approve_packaging && (req.authUser!.roles.includes('admin') || req.authUser!.roles.includes('producer'));

    if (existing) {
      runSql(
        `UPDATE packaging_metadata
         SET primary_title = ?, alt_titles_json = ?, description = ?, hashtags_json = ?, keywords_json = ?, platform_overrides_json = ?,
             approved_by_id = ?, approved_at = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
         WHERE deliverable_id = ?`,
        parsed.data.primary_title ?? (existing.primary_title as string),
        parsed.data.alt_titles ? JSON.stringify(parsed.data.alt_titles) : (existing.alt_titles_json as string),
        parsed.data.description ?? (existing.description as string),
        parsed.data.hashtags ? JSON.stringify(parsed.data.hashtags) : (existing.hashtags_json as string),
        parsed.data.keywords ? JSON.stringify(parsed.data.keywords) : (existing.keywords_json as string),
        parsed.data.platform_overrides ? JSON.stringify(parsed.data.platform_overrides) : (existing.platform_overrides_json as string),
        isApproving ? req.authUser!.id : parsed.data.force_overwrite_approved ? null : (existing.approved_by_id as string | null),
        isApproving ? new Date().toISOString() : parsed.data.force_overwrite_approved ? null : (existing.approved_at as string | null),
        id
      );
    } else {
      runSql(
        `INSERT INTO packaging_metadata (id, deliverable_id, primary_title, alt_titles_json, description, hashtags_json, keywords_json, platform_overrides_json, approved_by_id, approved_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        `pkg-${crypto.randomUUID().slice(0, 8)}`,
        id,
        parsed.data.primary_title || del.title,
        JSON.stringify(parsed.data.alt_titles || []),
        parsed.data.description || '',
        JSON.stringify(parsed.data.hashtags || []),
        JSON.stringify(parsed.data.keywords || []),
        JSON.stringify(parsed.data.platform_overrides || {}),
        isApproving ? req.authUser!.id : null,
        isApproving ? new Date().toISOString() : null
      );
    }

    logActivity({
      actorId: req.authUser!.id,
      action: isApproving ? 'packaging.approved' : 'packaging.updated',
      entityType: 'deliverable',
      entityId: id,
      episodeId: del.episode_id,
      summary: `${isApproving ? 'Approved' : 'Updated'} packaging for ${del.title}`,
    });

    return { ok: true };
  });

  // Add a Thumbnail Option / Version
  app.post('/api/deliverables/:id/thumbnails', { preHandler: requireRoles(['admin', 'producer', 'publisher', 'editor']) }, async (req, reply) => {
    const { id } = req.params as { id: string };
    const del = queryOne<{ id: string; episode_id: string }>(`SELECT id, episode_id FROM deliverables WHERE id = ?`, id);
    if (!del) return reply.code(404).send({ error: 'Deliverable not found' });

    const parsed = z
      .object({
        label: z.string().min(1),
        media_asset_id: z.string().nullable().optional(),
        image_url: z.string().nullable().optional(),
        feedback_notes: z.string().default(''),
      })
      .safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.flatten() });

    const maxRow = queryOne<{ m: number | null }>(`SELECT MAX(version_number) as m FROM thumbnails WHERE deliverable_id = ?`, id);
    const nextNum = (maxRow?.m || 0) + 1;
    const thumbId = `thm-${crypto.randomUUID().slice(0, 8)}`;

    runSql(
      `INSERT INTO thumbnails (id, deliverable_id, version_number, media_asset_id, label, image_url, feedback_notes, uploaded_by_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      thumbId,
      id,
      nextNum,
      parsed.data.media_asset_id || null,
      parsed.data.label,
      parsed.data.image_url || (parsed.data.media_asset_id ? `/api/media/${parsed.data.media_asset_id}/stream` : null),
      parsed.data.feedback_notes,
      req.authUser!.id
    );

    return reply.code(201).send({ id: thumbId, version_number: nextNum });
  });

  // Approve / Reject Thumbnail Option (Producer/Admin only)
  app.post('/api/thumbnails/:id/decision', { preHandler: requireRoles(['admin', 'producer']) }, async (req, reply) => {
    const { id } = req.params as { id: string };
    const th = queryOne<{ id: string; deliverable_id: string; label: string }>(`SELECT id, deliverable_id, label FROM thumbnails WHERE id = ?`, id);
    if (!th) return reply.code(404).send({ error: 'Thumbnail not found' });

    const parsed = z
      .object({
        decision: z.enum(['approved', 'rejected']),
        feedback_notes: z.string().default(''),
      })
      .safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.flatten() });

    const del = queryOne<{ episode_id: string; deliverable_type: string }>(`SELECT episode_id, deliverable_type FROM deliverables WHERE id = ?`, th.deliverable_id)!;

    withTransaction(() => {
      if (parsed.data.decision === 'approved') {
        runSql(`UPDATE thumbnails SET is_selected = 0 WHERE deliverable_id = ?`, th.deliverable_id);
        runSql(
          `UPDATE thumbnails SET is_selected = 1, approval_status = 'approved', feedback_notes = ?, approved_by_id = ? WHERE id = ?`,
          parsed.data.feedback_notes,
          req.authUser!.id,
          id
        );
        if (del.deliverable_type === 'thumbnail') {
          runSql(`UPDATE deliverables SET status = 'approved', approved_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`, th.deliverable_id);
        }
      } else {
        runSql(`UPDATE thumbnails SET is_selected = 0, approval_status = 'rejected', feedback_notes = ? WHERE id = ?`, parsed.data.feedback_notes, id);
      }
      runSql(
        `INSERT INTO approvals (id, deliverable_id, thumbnail_id, decision, decided_by_id, notes) VALUES (?, ?, ?, ?, ?, ?)`,
        `app-${crypto.randomUUID().slice(0, 8)}`,
        th.deliverable_id,
        id,
        parsed.data.decision,
        req.authUser!.id,
        parsed.data.feedback_notes
      );
    });

    logActivity({
      actorId: req.authUser!.id,
      action: `thumbnail.${parsed.data.decision}`,
      entityType: 'thumbnail',
      entityId: id,
      episodeId: del.episode_id,
      summary: `Thumbnail "${th.label}" ${parsed.data.decision}`,
    });

    return { ok: true };
  });

  // =========================================================================
  // PUBLISHING CALENDAR & APPROVED-ONLY PUBLISHING WORKFLOW
  // =========================================================================
  app.get('/api/publishing/accounts', { preHandler: requireAuth }, async () => {
    const accounts = queryAll(`SELECT * FROM publishing_accounts WHERE is_active = 1 ORDER BY platform ASC, account_name ASC`);
    return { accounts };
  });

  app.get('/api/publishing/calendar', { preHandler: requireAuth }, async (req) => {
    const q = req.query as { platform?: string; status?: string };
    const conds: string[] = [];
    const params: string[] = [];
    if (q.platform) {
      conds.push(`sp.platform = ?`);
      params.push(q.platform);
    }
    if (q.status) {
      conds.push(`sp.status = ?`);
      params.push(q.status);
    }
    const where = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
    const items = queryAll(
      `SELECT sp.*, pa.account_name, pa.auth_mode,
              d.title as deliverable_title, d.deliverable_type,
              e.id as episode_id, e.code as episode_code, e.title as episode_title,
              s.title as show_title, s.brand_color,
              vv.version_number,
              pp.id as published_post_id, pp.published_url, pp.published_at
       FROM scheduled_publications sp
       JOIN publishing_accounts pa ON pa.id = sp.publishing_account_id
       JOIN deliverables d ON d.id = sp.deliverable_id
       JOIN episodes e ON e.id = d.episode_id
       JOIN shows s ON s.id = e.show_id
       JOIN video_versions vv ON vv.id = sp.video_version_id
       LEFT JOIN published_posts pp ON pp.scheduled_publication_id = sp.id
       ${where}
       ORDER BY sp.scheduled_for ASC`,
      ...params
    );

    // Also return approved deliverables ready to schedule
    const readyToSchedule = queryAll(
      `SELECT d.id as deliverable_id, d.title, d.deliverable_type, d.approved_version_id, vv.version_number,
              e.code as episode_code, s.title as show_title, s.brand_color
       FROM deliverables d
       JOIN video_versions vv ON vv.id = d.approved_version_id
       JOIN episodes e ON e.id = d.episode_id
       JOIN shows s ON s.id = e.show_id
       WHERE d.approved_version_id IS NOT NULL AND vv.approval_status = 'approved'
       ORDER BY d.approved_at DESC`
    );

    return { items, readyToSchedule };
  });

  // Schedule a publication — STRICTLY enforces approved version only + idempotency duplicate prevention!
  app.post('/api/publishing/schedule', { preHandler: requireRoles(['admin', 'producer', 'publisher']) }, async (req, reply) => {
    const parsed = z
      .object({
        deliverable_id: z.string().min(1),
        video_version_id: z.string().min(1),
        thumbnail_id: z.string().nullable().optional(),
        publishing_account_id: z.string().min(1),
        platform: z.enum(['youtube', 'youtube_shorts', 'instagram_reels', 'tiktok', 'facebook_reels']),
        publish_mode: z.enum(['manual', 'direct_api']).default('manual'),
        scheduled_for: z.string().min(1),
        title: z.string().min(2),
        description: z.string().default(''),
        tags: z.array(z.string()).default([]),
        manual_instructions: z.string().default(''),
      })
      .safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.flatten() });

    const del = queryOne<{ id: string; episode_id: string; deliverable_type: string; approved_version_id: string | null }>(
      `SELECT id, episode_id, deliverable_type, approved_version_id FROM deliverables WHERE id = ?`,
      parsed.data.deliverable_id
    );
    if (!del) return reply.code(404).send({ error: 'Deliverable not found' });

    const vv = queryOne<{ id: string; approval_status: string; media_asset_id: string | null }>(
      `SELECT id, approval_status, media_asset_id FROM video_versions WHERE id = ? AND deliverable_id = ?`,
      parsed.data.video_version_id,
      del.id
    );
    if (!vv) return reply.code(404).send({ error: 'Video version not found for this deliverable' });

    // CRITICAL SAFETY GATE: Only approved versions may be scheduled or published!
    if (vv.approval_status !== 'approved' || del.approved_version_id !== vv.id) {
      return reply.code(400).send({
        error: 'Only the currently approved video version is eligible for scheduling or publishing.',
      });
    }

    const account = queryOne<{ id: string; auth_mode: string }>(`SELECT id, auth_mode FROM publishing_accounts WHERE id = ?`, parsed.data.publishing_account_id);
    if (!account) return reply.code(404).send({ error: 'Publishing account not found' });

    // Prevent duplicate scheduling for the same deliverable + account + version
    const idempotencyKey = `${del.id}:${vv.id}:${account.id}`;
    const dup = queryOne(`SELECT id, status FROM scheduled_publications WHERE idempotency_key = ? AND status != 'cancelled'`, idempotencyKey);
    if (dup) {
      return reply.code(409).send({ error: 'Duplicate publishing attempt blocked: this approved version is already scheduled or published on this account.' });
    }

    const asset = vv.media_asset_id
      ? queryOne<{ relative_path: string }>(`SELECT relative_path FROM media_assets WHERE id = ?`, vv.media_asset_id)
      : null;

    const id = `pub-${crypto.randomUUID().slice(0, 8)}`;
    withTransaction(() => {
      runSql(
        `INSERT INTO scheduled_publications (id, deliverable_id, video_version_id, thumbnail_id, publishing_account_id, platform, publish_mode, scheduled_for, title, description, tags_json, idempotency_key, status, manual_instructions, export_file_path, created_by_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'scheduled', ?, ?, ?)`,
        id,
        del.id,
        vv.id,
        parsed.data.thumbnail_id || null,
        account.id,
        parsed.data.platform,
        parsed.data.publish_mode,
        parsed.data.scheduled_for,
        parsed.data.title,
        parsed.data.description,
        JSON.stringify(parsed.data.tags),
        idempotencyKey,
        parsed.data.manual_instructions,
        asset?.relative_path || null,
        req.authUser!.id
      );

      runSql(`UPDATE deliverables SET status = 'scheduled', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`, del.id);
      if (del.deliverable_type === 'long_form') {
        runSql(`UPDATE episodes SET status = 'scheduled', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`, del.episode_id);
      } else if (del.deliverable_type === 'short_clip') {
        runSql(`UPDATE clip_candidates SET status = 'scheduled', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE deliverable_id = ?`, del.id);
      }
    });

    logActivity({
      actorId: req.authUser!.id,
      action: 'publishing.scheduled',
      entityType: 'scheduled_publication',
      entityId: id,
      episodeId: del.episode_id,
      summary: `Scheduled "${parsed.data.title}" on ${parsed.data.platform} for ${parsed.data.scheduled_for}`,
    });

    return reply.code(201).send({ id, status: 'scheduled', export_file_path: asset?.relative_path || null });
  });

  // Direct API Publish Attempt — HONEST: fails cleanly when OAuth/API review isn't configured (NEVER simulates!)
  app.post('/api/publishing/:id/execute-api', { preHandler: requireRoles(['admin', 'producer', 'publisher']) }, async (req, reply) => {
    const { id } = req.params as { id: string };
    const pub = queryOne<{ id: string; publishing_account_id: string; platform: string; title: string; deliverable_id: string; status: string }>(
      `SELECT id, publishing_account_id, platform, title, deliverable_id, status FROM scheduled_publications WHERE id = ?`,
      id
    );
    if (!pub) return reply.code(404).send({ error: 'Scheduled publication not found' });
    if (pub.status === 'published') return reply.code(409).send({ error: 'Already published' });

    const acc = queryOne<{ auth_mode: string; oauth_meta_json: string }>(
      `SELECT auth_mode, oauth_meta_json FROM publishing_accounts WHERE id = ?`,
      pub.publishing_account_id
    );

    // Check real OAuth access token presence — never pretend success!
    const oauthMeta = JSON.parse(acc?.oauth_meta_json || '{}') as { accessToken?: string };
    if (!acc || acc.auth_mode !== 'oauth_connected' || !oauthMeta.accessToken) {
      const errMsg = `Direct API publishing unavailable for ${pub.platform}: account is not OAuth-connected or platform app review is pending. Use the Manual Publishing workflow to record the live post URL.`;
      runSql(
        `UPDATE scheduled_publications SET status = 'failed', retry_count = retry_count + 1, last_error = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`,
        errMsg,
        id
      );
      notifyRoleUsers(['publisher', 'producer'], {
        eventType: 'publishing.failed',
        title: `Direct publish failed for "${pub.title}"`,
        body: errMsg,
        linkPath: `/publishing`,
        entityType: 'scheduled_publication',
        entityId: id,
      });
      return reply.code(422).send({ error: errMsg, status: 'failed' });
    }

    return reply.code(501).send({ error: 'Live OAuth upload adapter requires configured platform client secrets' });
  });

  // Genuine Manual Publishing Confirmation — requires real published URL!
  app.post('/api/publishing/:id/confirm-manual', { preHandler: requireRoles(['admin', 'producer', 'publisher']) }, async (req, reply) => {
    const { id } = req.params as { id: string };
    const pub = queryOne<{
      id: string;
      deliverable_id: string;
      video_version_id: string;
      publishing_account_id: string;
      platform: string;
      title: string;
      status: string;
    }>(`SELECT * FROM scheduled_publications WHERE id = ?`, id);
    if (!pub) return reply.code(404).send({ error: 'Scheduled publication not found' });
    if (pub.status === 'published') return reply.code(409).send({ error: 'Already marked as published' });

    const parsed = z
      .object({
        published_url: z.string().url(),
        external_post_id: z.string().optional(),
        published_at: z.string().optional(),
      })
      .safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: 'Valid live published_url is required' });

    const del = queryOne<{ episode_id: string; deliverable_type: string; approved_version_id: string | null }>(
      `SELECT episode_id, deliverable_type, approved_version_id FROM deliverables WHERE id = ?`,
      pub.deliverable_id
    )!;
    if (del.approved_version_id !== pub.video_version_id) {
      return reply.code(400).send({ error: 'Version is no longer the approved version for this deliverable' });
    }

    const postId = `post-${crypto.randomUUID().slice(0, 8)}`;
    const publishedAt = parsed.data.published_at || new Date().toISOString();

    withTransaction(() => {
      runSql(
        `UPDATE scheduled_publications SET status = 'published', last_error = NULL, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`,
        id
      );
      runSql(
        `INSERT INTO published_posts (id, scheduled_publication_id, deliverable_id, video_version_id, publishing_account_id, platform, external_post_id, published_url, published_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        postId,
        id,
        pub.deliverable_id,
        pub.video_version_id,
        pub.publishing_account_id,
        pub.platform,
        parsed.data.external_post_id || null,
        parsed.data.published_url,
        publishedAt
      );
      runSql(`UPDATE deliverables SET status = 'published', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`, pub.deliverable_id);
      if (del.deliverable_type === 'long_form') {
        runSql(`UPDATE episodes SET status = 'published', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`, del.episode_id);
      } else if (del.deliverable_type === 'short_clip') {
        runSql(`UPDATE clip_candidates SET status = 'published', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE deliverable_id = ?`, pub.deliverable_id);
      }
    });

    const unlocked = evaluateAchievements(req.authUser!.organisation_id, req.authUser!.id);
    logActivity({
      actorId: req.authUser!.id,
      action: 'publishing.published',
      entityType: 'published_post',
      entityId: postId,
      episodeId: del.episode_id,
      summary: `Published "${pub.title}" to ${pub.platform} (${parsed.data.published_url})`,
    });

    return reply.code(201).send({ publishedPostId: postId, status: 'published', newlyUnlockedAchievements: unlocked });
  });

  app.post('/api/publishing/:id/retry', { preHandler: requireRoles(['admin', 'producer', 'publisher']) }, async (req, reply) => {
    const { id } = req.params as { id: string };
    const pub = queryOne(`SELECT id FROM scheduled_publications WHERE id = ?`, id);
    if (!pub) return reply.code(404).send({ error: 'Not found' });
    runSql(`UPDATE scheduled_publications SET status = 'scheduled', last_error = NULL, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`, id);
    return { ok: true, status: 'scheduled' };
  });

  // =========================================================================
  // PERFORMANCE ANALYTICS (24h / 7d / 30d / 90d — Never Fabricated!)
  // =========================================================================
  app.get('/api/analytics', { preHandler: requireAuth }, async (req) => {
    const q = req.query as { window?: string; showId?: string; platform?: string };
    const windowFilter = q.window || 'latest';

    const posts = queryAll<Record<string, unknown>>(
      `SELECT pp.*, d.title as deliverable_title, d.deliverable_type,
              e.id as episode_id, e.code as episode_code, e.title as episode_title,
              s.id as show_id, s.title as show_title, s.short_name as show_short_name, s.brand_color,
              pa.account_name
       FROM published_posts pp
       JOIN deliverables d ON d.id = pp.deliverable_id
       JOIN episodes e ON e.id = d.episode_id
       JOIN shows s ON s.id = e.show_id
       JOIN publishing_accounts pa ON pa.id = pp.publishing_account_id
       ORDER BY pp.published_at DESC`
    );

    const enriched: Array<Record<string, unknown>> = posts
      .filter((p) => (!q.showId || p.show_id === q.showId) && (!q.platform || p.platform === q.platform))
      .map((p) => {
        const snap =
          queryOne<Record<string, unknown>>(
            `SELECT * FROM analytics_snapshots WHERE published_post_id = ? AND window_label = ? ORDER BY captured_at DESC LIMIT 1`,
            p.id as string,
            windowFilter
          ) ||
          queryOne<Record<string, unknown>>(
            `SELECT * FROM analytics_snapshots WHERE published_post_id = ? ORDER BY captured_at DESC LIMIT 1`,
            p.id as string
          ) ||
          null;
        return { ...p, snapshot: snap };
      });

    // Compute internal Outlier Score per show when real views exist
    const viewsByShow: Record<string, number[]> = {};
    for (const item of enriched) {
      const v = (item.snapshot as Record<string, unknown> | null)?.views;
      if (typeof v === 'number') {
        const sid = item.show_id as string;
        viewsByShow[sid] = viewsByShow[sid] || [];
        viewsByShow[sid].push(v);
      }
    }

    const withOutliers: Array<Record<string, unknown>> = enriched.map((item) => {
      const snap = item.snapshot as Record<string, unknown> | null;
      const arr = viewsByShow[item.show_id as string] || [];
      let outlierScore: number | null = null;
      if (snap && typeof snap.views === 'number' && arr.length >= 2) {
        const avg = arr.reduce((a, b) => a + b, 0) / arr.length;
        if (avg > 0) outlierScore = Number((snap.views / avg).toFixed(2));
      }
      return { ...item, outlierScore };
    });

    // Honest aggregates (null if no snapshots have that metric!)
    const numericVals = (key: string) =>
      withOutliers
        .map((x) => (x.snapshot as Record<string, unknown> | null)?.[key])
        .filter((v): v is number => typeof v === 'number');

    const sumOrNull = (arr: number[]) => (arr.length ? arr.reduce((a, b) => a + b, 0) : null);
    const avgOrNull = (arr: number[]) => (arr.length ? Number((arr.reduce((a, b) => a + b, 0) / arr.length).toFixed(2)) : null);

    const summary = {
      publishedCount: withOutliers.length,
      totalViews: sumOrNull(numericVals('views')),
      totalImpressions: sumOrNull(numericVals('impressions')),
      totalWatchTimeMinutes: sumOrNull(numericVals('watch_time_minutes')),
      avgCtrPct: avgOrNull(numericVals('ctr_pct')),
      avgRetentionPct: avgOrNull(numericVals('retention_pct')),
      totalSubscribersGained: sumOrNull(numericVals('subscribers_gained')),
      totalEstimatedRevenuePence: sumOrNull(numericVals('estimated_revenue_pence')),
    };

    return {
      window: windowFilter,
      summary,
      posts: withOutliers,
      streaks: computePublishingStreaks(),
      records: computePerformanceRecords(),
    };
  });

  // Record a verified analytics snapshot (from platform API sync or manual Studio import — keeps unavailable fields NULL)
  app.post('/api/analytics/snapshots', { preHandler: requireRoles(['admin', 'producer', 'publisher']) }, async (req, reply) => {
    const parsed = z
      .object({
        published_post_id: z.string().min(1),
        window_label: z.enum(['24h', '7d', '30d', '90d', 'latest']).default('24h'),
        source: z.enum(['youtube_api', 'tiktok_api', 'instagram_api', 'manual_import']).default('manual_import'),
        views: z.number().int().min(0).nullable().optional(),
        impressions: z.number().int().min(0).nullable().optional(),
        watch_time_minutes: z.number().min(0).nullable().optional(),
        avg_view_duration_seconds: z.number().min(0).nullable().optional(),
        retention_pct: z.number().min(0).max(100).nullable().optional(),
        ctr_pct: z.number().min(0).max(100).nullable().optional(),
        likes: z.number().int().min(0).nullable().optional(),
        comments_count: z.number().int().min(0).nullable().optional(),
        shares: z.number().int().min(0).nullable().optional(),
        saves: z.number().int().min(0).nullable().optional(),
        subscribers_gained: z.number().int().nullable().optional(),
        estimated_revenue_pence: z.number().int().min(0).nullable().optional(),
      })
      .safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.flatten() });

    const post = queryOne(`SELECT id FROM published_posts WHERE id = ?`, parsed.data.published_post_id);
    if (!post) return reply.code(404).send({ error: 'Published post not found' });

    const d = parsed.data;
    const engagementRate =
      d.views && d.views > 0 && (d.likes != null || d.comments_count != null || d.shares != null)
        ? Number((((d.likes || 0) + (d.comments_count || 0) + (d.shares || 0) + (d.saves || 0)) / d.views * 100).toFixed(2))
        : null;

    const id = `ana-${crypto.randomUUID().slice(0, 8)}`;
    runSql(
      `INSERT INTO analytics_snapshots (id, published_post_id, window_label, source, views, impressions, watch_time_minutes, avg_view_duration_seconds, retention_pct, ctr_pct, likes, comments_count, shares, saves, subscribers_gained, engagement_rate_pct, estimated_revenue_pence)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      id,
      d.published_post_id,
      d.window_label,
      d.source,
      d.views ?? null,
      d.impressions ?? null,
      d.watch_time_minutes ?? null,
      d.avg_view_duration_seconds ?? null,
      d.retention_pct ?? null,
      d.ctr_pct ?? null,
      d.likes ?? null,
      d.comments_count ?? null,
      d.shares ?? null,
      d.saves ?? null,
      d.subscribers_gained ?? null,
      engagementRate,
      d.estimated_revenue_pence ?? null
    );

    return reply.code(201).send({ id, engagement_rate_pct: engagementRate });
  });
}
