import crypto from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { queryAll, queryOne, runSql, withTransaction } from '../db/connection.js';
import {
  canUserAccessEpisode,
  hasAnyRole,
  requireAuth,
  requireRoles,
  resolveShareSession,
} from '../lib/auth.js';
import { broadcastEvent, createNotification, logActivity, notifyRoleUsers } from '../lib/events.js';
import { evaluateAchievements } from '../lib/gamification.js';
import { syncEditorTaskForEpisode } from '../lib/tasks.js';

export async function reviewRoutes(app: FastifyInstance) {
  // List all reviewable deliverables & their version stacks
  app.get('/api/reviews', { preHandler: requireAuth }, async (req) => {
    const user = req.authUser!;
    const rows = queryAll<Record<string, unknown>>(
      `SELECT d.*, e.code as episode_code, e.title as episode_title, e.id as ep_id,
              s.title as show_title, s.short_name as show_short_name, s.brand_color,
              u.name as editor_name
       FROM deliverables d
       JOIN episodes e ON e.id = d.episode_id
       JOIN shows s ON s.id = e.show_id
       LEFT JOIN users u ON u.id = d.assigned_editor_id
       WHERE d.deliverable_type IN ('long_form','trailer','short_clip','promo')
       ORDER BY d.updated_at DESC`
    );

    const visible = rows.filter((r) => canUserAccessEpisode(user, r.episode_id as string));

    const items = visible.map((d) => {
      const versions = queryAll(
        `SELECT vv.*, u.name as uploader_name,
                (SELECT COUNT(*) FROM comments c WHERE c.video_version_id = vv.id) as total_comments,
                (SELECT COUNT(*) FROM comments c WHERE c.video_version_id = vv.id AND c.status IN ('open','reopened')) as open_comments
         FROM video_versions vv
         LEFT JOIN users u ON u.id = vv.uploaded_by_id
         WHERE vv.deliverable_id = ?
         ORDER BY vv.version_number DESC`,
        d.id as string
      );
      return { ...d, versions };
    });

    return { deliverables: items };
  });

  // Get version stack + approval history for one deliverable
  app.get('/api/deliverables/:id/versions', { preHandler: requireAuth }, async (req, reply) => {
    const { id } = req.params as { id: string };
    const del = queryOne<{ id: string; episode_id: string; title: string; deliverable_type: string; status: string; approved_version_id: string | null }>(
      `SELECT id, episode_id, title, deliverable_type, status, approved_version_id FROM deliverables WHERE id = ?`,
      id
    );
    if (!del) return reply.code(404).send({ error: 'Deliverable not found' });
    if (!canUserAccessEpisode(req.authUser!, del.episode_id)) return reply.code(403).send({ error: 'Access denied' });

    const versions = queryAll(
      `SELECT vv.*, u.name as uploader_name, m.file_name, m.mime_type, m.proxy_asset_id as asset_proxy_id,
              (SELECT COUNT(*) FROM comments c WHERE c.video_version_id = vv.id) as total_comments,
              (SELECT COUNT(*) FROM comments c WHERE c.video_version_id = vv.id AND c.status IN ('open','reopened')) as open_comments
       FROM video_versions vv
       LEFT JOIN users u ON u.id = vv.uploaded_by_id
       LEFT JOIN media_assets m ON m.id = vv.media_asset_id
       WHERE vv.deliverable_id = ?
       ORDER BY vv.version_number DESC`,
      id
    );
    const approvals = queryAll(
      `SELECT a.*, u.name as decided_by_name, vv.version_number
       FROM approvals a
       LEFT JOIN users u ON u.id = a.decided_by_id
       LEFT JOIN video_versions vv ON vv.id = a.video_version_id
       WHERE a.deliverable_id = ?
       ORDER BY a.created_at DESC`,
      id
    );
    const shareLinks = queryAll(
      `SELECT * FROM review_sessions WHERE deliverable_id = ? AND revoked_at IS NULL ORDER BY created_at DESC`,
      id
    );
    return { deliverable: del, versions, approvals, shareLinks };
  });

  // Submit a new immutable Video Version (V1, V2, V3...)
  // Rule: Never overwrites older versions; if deliverable was previously approved, resets approval eligibility!
  app.post('/api/deliverables/:id/versions', { preHandler: requireRoles(['admin', 'producer', 'editor']) }, async (req, reply) => {
    const { id } = req.params as { id: string };
    const del = queryOne<{
      id: string;
      episode_id: string;
      title: string;
      deliverable_type: string;
      approved_version_id: string | null;
    }>(`SELECT id, episode_id, title, deliverable_type, approved_version_id FROM deliverables WHERE id = ?`, id);
    if (!del) return reply.code(404).send({ error: 'Deliverable not found' });
    if (!canUserAccessEpisode(req.authUser!, del.episode_id)) return reply.code(403).send({ error: 'Access denied' });

    const parsed = z
      .object({
        media_asset_id: z.string().min(1),
        label: z.string().optional(),
        change_notes: z.string().default(''),
      })
      .safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.flatten() });

    const asset = queryOne<{
      id: string;
      proxy_asset_id: string | null;
      duration_seconds: number | null;
      fps: number | null;
      width: number | null;
      height: number | null;
    }>(`SELECT id, proxy_asset_id, duration_seconds, fps, width, height FROM media_assets WHERE id = ?`, parsed.data.media_asset_id);
    if (!asset) return reply.code(404).send({ error: 'Media asset not found' });

    const maxRow = queryOne<{ m: number | null }>(`SELECT MAX(version_number) as m FROM video_versions WHERE deliverable_id = ?`, id);
    const nextNum = (maxRow?.m || 0) + 1;
    const versionId = `ver-${crypto.randomUUID().slice(0, 8)}`;
    const label = parsed.data.label || (nextNum === 1 ? 'V1 — First Cut' : `V${nextNum} — Revised Cut`);

    withTransaction(() => {
      // Mark any prior pending/approved version as superseded (preserving historical comments & approvals!)
      runSql(
        `UPDATE video_versions SET approval_status = 'superseded' WHERE deliverable_id = ? AND approval_status IN ('pending','in_review','approved')`,
        id
      );

      runSql(
        `INSERT INTO video_versions (id, deliverable_id, version_number, label, media_asset_id, proxy_asset_id, duration_seconds, fps, width, height, uploaded_by_id, change_notes, approval_status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'in_review')`,
        versionId,
        id,
        nextNum,
        label,
        asset.id,
        asset.proxy_asset_id || null,
        asset.duration_seconds || 0,
        asset.fps || 25,
        asset.width || 1920,
        asset.height || 1080,
        req.authUser!.id,
        parsed.data.change_notes
      );

      // CRITICAL RULE: Uploading a new version after approval clears approved_version_id so the new cut MUST be approved before publishing!
      runSql(
        `UPDATE deliverables SET status = 'awaiting_review', approved_version_id = NULL, approved_at = NULL, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`,
        id
      );

      if (del.deliverable_type === 'long_form') {
        runSql(
          `UPDATE episodes SET status = 'awaiting_review', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`,
          del.episode_id
        );
      } else if (del.deliverable_type === 'short_clip') {
        runSql(
          `UPDATE clip_candidates SET status = 'awaiting_review', rendered_version_id = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE deliverable_id = ?`,
          versionId,
          id
        );
      }
    });

    if (del.deliverable_type === 'long_form') {
      syncEditorTaskForEpisode(del.episode_id, { actorId: req.authUser!.id });
    }

    notifyRoleUsers(['producer', 'admin'], {
      eventType: 'version.submitted',
      title: `${del.title}: V${nextNum} submitted for review`,
      body: parsed.data.change_notes || `${req.authUser!.name} uploaded ${label}.`,
      linkPath: `/reviews?deliverableId=${id}&versionId=${versionId}`,
      entityType: 'video_version',
      entityId: versionId,
      excludeUserId: req.authUser!.id,
    });

    logActivity({
      actorId: req.authUser!.id,
      action: 'version.uploaded',
      entityType: 'video_version',
      entityId: versionId,
      episodeId: del.episode_id,
      summary: `Uploaded ${label} for ${del.title}`,
    });

    return reply.code(201).send({ version: queryOne(`SELECT * FROM video_versions WHERE id = ?`, versionId) });
  });

  // Comments & Annotations — strictly locked to exact video_version_id!
  app.get('/api/versions/:versionId/comments', { preHandler: requireAuth }, async (req, reply) => {
    const { versionId } = req.params as { versionId: string };
    const vv = queryOne<{ id: string; deliverable_id: string }>(`SELECT id, deliverable_id FROM video_versions WHERE id = ?`, versionId);
    if (!vv) return reply.code(404).send({ error: 'Version not found' });
    const del = queryOne<{ episode_id: string }>(`SELECT episode_id FROM deliverables WHERE id = ?`, vv.deliverable_id)!;
    if (!canUserAccessEpisode(req.authUser!, del.episode_id)) return reply.code(403).send({ error: 'Access denied' });

    const comments = queryAll<Record<string, unknown>>(
      `SELECT c.*, u.name as author_name, u.avatar_color as author_color,
              au.name as assigned_to_name, ad.name as addressed_by_name, ru.name as resolved_by_name
       FROM comments c
       LEFT JOIN users u ON u.id = c.author_id
       LEFT JOIN users au ON au.id = c.assigned_to_id
       LEFT JOIN users ad ON ad.id = c.addressed_by_id
       LEFT JOIN users ru ON ru.id = c.resolved_by_id
       WHERE c.video_version_id = ?
       ORDER BY COALESCE(c.timestamp_seconds, -1) ASC, c.created_at ASC`,
      versionId
    );

    const enriched = comments.map((c) => {
      const replies = queryAll(
        `SELECT r.*, u.name as author_name, u.avatar_color as author_color
         FROM comment_replies r LEFT JOIN users u ON u.id = r.author_id
         WHERE r.comment_id = ? ORDER BY r.created_at ASC`,
        c.id as string
      );
      const annotations = queryAll<Record<string, unknown>>(
        `SELECT * FROM annotations WHERE comment_id = ?`,
        c.id as string
      ).map((a) => ({
        ...a,
        shapes: JSON.parse((a.shapes_json as string) || '[]'),
      }));
      return { ...c, replies, annotations };
    });

    return { comments: enriched };
  });

  app.post('/api/versions/:versionId/comments', { preHandler: requireRoles(['admin', 'producer', 'editor', 'reviewer']) }, async (req, reply) => {
    const { versionId } = req.params as { versionId: string };
    const vv = queryOne<{ id: string; deliverable_id: string; fps: number }>(`SELECT id, deliverable_id, fps FROM video_versions WHERE id = ?`, versionId);
    if (!vv) return reply.code(404).send({ error: 'Version not found' });
    const del = queryOne<{ episode_id: string; title: string; assigned_editor_id: string | null }>(
      `SELECT episode_id, title, assigned_editor_id FROM deliverables WHERE id = ?`,
      vv.deliverable_id
    )!;
    if (!canUserAccessEpisode(req.authUser!, del.episode_id)) return reply.code(403).send({ error: 'Access denied' });

    const parsed = z
      .object({
        comment_type: z.enum(['timestamp', 'range', 'general']).default('timestamp'),
        timestamp_seconds: z.number().min(0).nullable().optional(),
        end_timestamp_seconds: z.number().min(0).nullable().optional(),
        body: z.string().min(1),
        category: z.enum(['pacing', 'audio', 'graphics', 'camera', 'clip_idea', 'color', 'caption', 'general']).default('general'),
        priority: z.enum(['low', 'normal', 'high', 'critical']).default('normal'),
        assigned_to_id: z.string().nullable().optional(),
        shapes: z.array(z.record(z.unknown())).optional(),
      })
      .safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.flatten() });

    const commentId = `cmt-${crypto.randomUUID().slice(0, 8)}`;
    const ts = parsed.data.comment_type === 'general' ? null : (parsed.data.timestamp_seconds ?? 0);
    const frameNumber = ts != null ? Math.round(ts * (vv.fps || 25)) : null;

    withTransaction(() => {
      runSql(
        `INSERT INTO comments (id, video_version_id, deliverable_id, author_id, comment_type, timestamp_seconds, end_timestamp_seconds, frame_number, body, category, priority, assigned_to_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        commentId,
        versionId,
        vv.deliverable_id,
        req.authUser!.id,
        parsed.data.comment_type,
        ts,
        parsed.data.comment_type === 'range' ? (parsed.data.end_timestamp_seconds ?? ts) : null,
        frameNumber,
        parsed.data.body,
        parsed.data.category,
        parsed.data.priority,
        parsed.data.assigned_to_id || del.assigned_editor_id || null
      );

      if (parsed.data.shapes && parsed.data.shapes.length > 0 && ts != null) {
        runSql(
          `INSERT INTO annotations (id, comment_id, video_version_id, timestamp_seconds, frame_number, shapes_json, created_by_id)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          `ann-${crypto.randomUUID().slice(0, 8)}`,
          commentId,
          versionId,
          ts,
          frameNumber,
          JSON.stringify(parsed.data.shapes),
          req.authUser!.id
        );
      }
    });

    if (del.assigned_editor_id && del.assigned_editor_id !== req.authUser!.id) {
      createNotification({
        userId: del.assigned_editor_id,
        eventType: 'review.comment_added',
        title: `New review note on ${del.title}`,
        body: `${ts != null ? `[${ts.toFixed(1)}s] ` : ''}${parsed.data.body.slice(0, 100)}`,
        linkPath: `/reviews?deliverableId=${vv.deliverable_id}&versionId=${versionId}`,
        entityType: 'comment',
        entityId: commentId,
      });
    }

    broadcastEvent('comment_created', { versionId, deliverableId: vv.deliverable_id, commentId });
    logActivity({
      actorId: req.authUser!.id,
      action: 'comment.created',
      entityType: 'comment',
      entityId: commentId,
      episodeId: del.episode_id,
      summary: `Left ${parsed.data.comment_type} comment on ${del.title}`,
    });

    return reply.code(201).send({ id: commentId, frame_number: frameNumber });
  });

  app.post('/api/comments/:id/replies', { preHandler: requireRoles(['admin', 'producer', 'editor', 'reviewer']) }, async (req, reply) => {
    const { id } = req.params as { id: string };
    const comment = queryOne<{ id: string; deliverable_id: string }>(`SELECT id, deliverable_id FROM comments WHERE id = ?`, id);
    if (!comment) return reply.code(404).send({ error: 'Comment not found' });
    const parsed = z.object({ body: z.string().min(1) }).safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: 'Reply body required' });

    const replyId = `rep-${crypto.randomUUID().slice(0, 8)}`;
    runSql(
      `INSERT INTO comment_replies (id, comment_id, author_id, body) VALUES (?, ?, ?, ?)`,
      replyId,
      id,
      req.authUser!.id,
      parsed.data.body
    );
    broadcastEvent('comment_replied', { commentId: id, replyId });
    return reply.code(201).send({ id: replyId });
  });

  // Mark addressed (editor) vs resolve / reopen (producer/admin)
  app.patch('/api/comments/:id', { preHandler: requireAuth }, async (req, reply) => {
    const { id } = req.params as { id: string };
    const comment = queryOne<{ id: string; status: string; deliverable_id: string; video_version_id: string }>(
      `SELECT id, status, deliverable_id, video_version_id FROM comments WHERE id = ?`,
      id
    );
    if (!comment) return reply.code(404).send({ error: 'Comment not found' });

    const parsed = z.object({ status: z.enum(['open', 'addressed', 'resolved', 'reopened']) }).safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: 'Invalid comment status' });

    const user = req.authUser!;
    if ((parsed.data.status === 'resolved' || parsed.data.status === 'reopened') && !hasAnyRole(user, ['admin', 'producer'])) {
      return reply.code(403).send({ error: 'Only Producers or Admins can resolve or reopen comments' });
    }
    if (parsed.data.status === 'addressed' && !hasAnyRole(user, ['admin', 'producer', 'editor'])) {
      return reply.code(403).send({ error: 'Insufficient role to mark comment addressed' });
    }

    if (parsed.data.status === 'addressed') {
      runSql(
        `UPDATE comments SET status = 'addressed', addressed_by_id = ?, addressed_at = strftime('%Y-%m-%dT%H:%M:%fZ','now'), updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`,
        user.id,
        id
      );
    } else if (parsed.data.status === 'resolved') {
      runSql(
        `UPDATE comments SET status = 'resolved', resolved_by_id = ?, resolved_at = strftime('%Y-%m-%dT%H:%M:%fZ','now'), updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`,
        user.id,
        id
      );
    } else {
      runSql(`UPDATE comments SET status = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`, parsed.data.status, id);
    }

    broadcastEvent('comment_updated', { commentId: id, status: parsed.data.status });
    return { ok: true, status: parsed.data.status };
  });

  // Version-Bound Approval & Request Revisions (Producer/Admin ONLY!)
  app.post('/api/versions/:versionId/decision', { preHandler: requireRoles(['admin', 'producer']) }, async (req, reply) => {
    const { versionId } = req.params as { versionId: string };
    const vv = queryOne<{ id: string; deliverable_id: string; version_number: number }>(
      `SELECT id, deliverable_id, version_number FROM video_versions WHERE id = ?`,
      versionId
    );
    if (!vv) return reply.code(404).send({ error: 'Version not found' });

    const del = queryOne<{ id: string; episode_id: string; title: string; deliverable_type: string; assigned_editor_id: string | null }>(
      `SELECT id, episode_id, title, deliverable_type, assigned_editor_id FROM deliverables WHERE id = ?`,
      vv.deliverable_id
    )!;

    const parsed = z
      .object({
        decision: z.enum(['approved', 'changes_requested', 'rejected']),
        notes: z.string().default(''),
      })
      .safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.flatten() });

    const approvalId = `app-${crypto.randomUUID().slice(0, 8)}`;

    withTransaction(() => {
      runSql(
        `INSERT INTO approvals (id, deliverable_id, video_version_id, decision, decided_by_id, notes)
         VALUES (?, ?, ?, ?, ?, ?)`,
        approvalId,
        del.id,
        vv.id,
        parsed.data.decision,
        req.authUser!.id,
        parsed.data.notes
      );

      if (parsed.data.decision === 'approved') {
        runSql(`UPDATE video_versions SET approval_status = 'approved' WHERE id = ?`, vv.id);
        runSql(
          `UPDATE deliverables SET status = 'approved', approved_version_id = ?, approved_at = strftime('%Y-%m-%dT%H:%M:%fZ','now'), updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`,
          vv.id,
          del.id
        );
        // NOTE: Approving long_form approves the episode's long-form status, NEVER auto-approving clips or thumbnails!
        if (del.deliverable_type === 'long_form') {
          runSql(
            `UPDATE episodes SET status = 'approved', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`,
            del.episode_id
          );
        } else if (del.deliverable_type === 'short_clip') {
          runSql(
            `UPDATE clip_candidates SET status = 'approved', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE deliverable_id = ?`,
            del.id
          );
        }
      } else {
        const nextStatus = parsed.data.decision === 'changes_requested' ? 'revisions_required' : 'rejected';
        runSql(`UPDATE video_versions SET approval_status = 'changes_requested' WHERE id = ?`, vv.id);
        runSql(
          `UPDATE deliverables SET status = ?, approved_version_id = NULL, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`,
          nextStatus,
          del.id
        );
        if (del.deliverable_type === 'long_form') {
          runSql(
            `UPDATE episodes SET status = 'revisions_required', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`,
            del.episode_id
          );
        } else if (del.deliverable_type === 'short_clip') {
          runSql(
            `UPDATE clip_candidates SET status = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE deliverable_id = ?`,
            nextStatus,
            del.id
          );
        }
      }
    });

    if (del.deliverable_type === 'long_form') {
      syncEditorTaskForEpisode(del.episode_id, { actorId: req.authUser!.id });
    }

    if (del.assigned_editor_id) {
      createNotification({
        userId: del.assigned_editor_id,
        eventType: parsed.data.decision === 'approved' ? 'version.approved' : 'version.revisions_requested',
        title: `${del.title} V${vv.version_number}: ${parsed.data.decision.replace('_', ' ')}`,
        body: parsed.data.notes || `Reviewed by ${req.authUser!.name}.`,
        linkPath: `/reviews?deliverableId=${del.id}&versionId=${vv.id}`,
        entityType: 'video_version',
        entityId: vv.id,
      });
    }

    const unlocked = evaluateAchievements(req.authUser!.organisation_id, req.authUser!.id);
    logActivity({
      actorId: req.authUser!.id,
      action: `version.${parsed.data.decision}`,
      entityType: 'video_version',
      entityId: vv.id,
      episodeId: del.episode_id,
      summary: `${req.authUser!.name} marked ${del.title} V${vv.version_number} as ${parsed.data.decision}`,
    });

    return { ok: true, approvalId, decision: parsed.data.decision, newlyUnlockedAchievements: unlocked };
  });

  // Expiring External Review Links
  app.post('/api/versions/:versionId/share-link', { preHandler: requireRoles(['admin', 'producer']) }, async (req, reply) => {
    const { versionId } = req.params as { versionId: string };
    const vv = queryOne<{ id: string; deliverable_id: string }>(`SELECT id, deliverable_id FROM video_versions WHERE id = ?`, versionId);
    if (!vv) return reply.code(404).send({ error: 'Version not found' });

    const parsed = z
      .object({
        label: z.string().default('External Review Link'),
        expires_in_hours: z.number().min(1).max(720).default(72),
        allow_comments: z.boolean().default(true),
        allow_download: z.boolean().default(false),
      })
      .safeParse(req.body || {});
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.flatten() });

    const shareToken = crypto.randomBytes(24).toString('base64url');
    const expiresAt = new Date(Date.now() + parsed.data.expires_in_hours * 3600_000).toISOString();
    const id = `shr-${crypto.randomUUID().slice(0, 8)}`;

    runSql(
      `INSERT INTO review_sessions (id, deliverable_id, video_version_id, created_by_id, share_token, label, allow_comments, allow_download, expires_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      id,
      vv.deliverable_id,
      vv.id,
      req.authUser!.id,
      shareToken,
      parsed.data.label,
      parsed.data.allow_comments ? 1 : 0,
      parsed.data.allow_download ? 1 : 0,
      expiresAt
    );

    return reply.code(201).send({ id, shareToken, expiresAt, urlPath: `/share/${shareToken}` });
  });

  // Public Guest Review Endpoint (gated strictly by unexpired non-revoked shareToken!)
  app.get('/api/share/:token', async (req, reply) => {
    const { token } = req.params as { token: string };
    const session = resolveShareSession(token);
    if (!session) return reply.code(401).send({ error: 'Review link is invalid, expired, or revoked' });

    const version = queryOne(
      `SELECT vv.*, d.title as deliverable_title, e.code as episode_code, e.title as episode_title
       FROM video_versions vv
       JOIN deliverables d ON d.id = vv.deliverable_id
       JOIN episodes e ON e.id = d.episode_id
       WHERE vv.id = ?`,
      session.video_version_id
    );
    const comments = queryAll(
      `SELECT c.id, c.comment_type, c.timestamp_seconds, c.end_timestamp_seconds, c.body, c.category, c.status,
              COALESCE(u.name, c.external_author_name, 'Guest') as author_name, c.created_at
       FROM comments c LEFT JOIN users u ON u.id = c.author_id
       WHERE c.video_version_id = ? ORDER BY COALESCE(c.timestamp_seconds, -1) ASC`,
      session.video_version_id
    );
    return { session, version, comments };
  });

  app.post('/api/share/:token/comments', async (req, reply) => {
    const { token } = req.params as { token: string };
    const session = resolveShareSession(token);
    if (!session) return reply.code(401).send({ error: 'Review link expired or invalid' });
    if (!session.allow_comments) return reply.code(403).send({ error: 'Comments are disabled on this share link' });

    const parsed = z
      .object({
        author_name: z.string().min(2),
        timestamp_seconds: z.number().min(0).nullable().optional(),
        body: z.string().min(1),
      })
      .safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.flatten() });

    const id = `cmt-${crypto.randomUUID().slice(0, 8)}`;
    runSql(
      `INSERT INTO comments (id, video_version_id, deliverable_id, external_author_name, comment_type, timestamp_seconds, body, category, priority)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'general', 'normal')`,
      id,
      session.video_version_id,
      session.deliverable_id,
      parsed.data.author_name,
      parsed.data.timestamp_seconds != null ? 'timestamp' : 'general',
      parsed.data.timestamp_seconds ?? null,
      parsed.data.body
    );
    return reply.code(201).send({ id });
  });

  // Official Adobe Premiere Pro UXP Marker Export (JSON + CSV)
  app.get('/api/versions/:versionId/premiere-markers', { preHandler: requireAuth }, async (req, reply) => {
    const { versionId } = req.params as { versionId: string };
    const vv = queryOne<{ id: string; deliverable_id: string; version_number: number; fps: number }>(
      `SELECT id, deliverable_id, version_number, fps FROM video_versions WHERE id = ?`,
      versionId
    );
    if (!vv) return reply.code(404).send({ error: 'Version not found' });

    const comments = queryAll<{
      id: string;
      timestamp_seconds: number | null;
      end_timestamp_seconds: number | null;
      body: string;
      category: string;
      priority: string;
      status: string;
      author_name: string | null;
    }>(
      `SELECT c.id, c.timestamp_seconds, c.end_timestamp_seconds, c.body, c.category, c.priority, c.status, u.name as author_name
       FROM comments c LEFT JOIN users u ON u.id = c.author_id
       WHERE c.video_version_id = ? AND c.timestamp_seconds IS NOT NULL
       ORDER BY c.timestamp_seconds ASC`,
      versionId
    );

    const colorByPriority: Record<string, number> = {
      critical: 1, // Red
      high: 4,     // Orange
      normal: 0,   // Green
      low: 6,      // Blue
    };

    const markers = comments.map((c) => ({
      commentId: c.id,
      name: `[${c.category.toUpperCase()}] ${c.author_name || 'Reviewer'}`,
      comment: c.body,
      startSeconds: c.timestamp_seconds || 0,
      durationSeconds: c.end_timestamp_seconds && c.timestamp_seconds ? Math.max(0, c.end_timestamp_seconds - c.timestamp_seconds) : 0,
      colorIndex: colorByPriority[c.priority] ?? 0,
      status: c.status,
    }));

    return { versionId, versionNumber: vv.version_number, fps: vv.fps || 25, markers };
  });
}
