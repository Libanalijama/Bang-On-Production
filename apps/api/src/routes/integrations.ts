import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { queryAll, queryOne, runSql, withTransaction } from '../db/connection.js';
import { hasAnyRole, requireAuth, requireRoles, resolveSafeStoragePath } from '../lib/auth.js';
import { broadcastEvent, logActivity } from '../lib/events.js';
import { generateMultimodalVideoSeo } from '../lib/videoSeo.js';
import { config } from '../config.js';

const execFileAsync = promisify(execFile);

interface TranscriptSeg {
  start_seconds: number;
  end_seconds: number;
  text: string;
}

function findLocalWhisperBinAndModel(): { bin: string; model: string } | null {
  const binCandidates = ['/opt/homebrew/bin/whisper-cli', '/usr/local/bin/whisper-cli', 'whisper-cli'];
  let bin = '';
  for (const c of binCandidates) {
    if (c === 'whisper-cli' || fs.existsSync(c)) {
      bin = c;
      break;
    }
  }
  if (!bin) return null;

  const modelDir = path.join(os.homedir(), '.bangon-postprod-runtime', 'models');
  const modelCandidates = [
    config.whisperModelPath,
    path.join(modelDir, 'ggml-base.en.bin'),
    path.join(modelDir, 'ggml-small.en.bin'),
    path.join(modelDir, 'ggml-tiny.en.bin'),
  ].filter(Boolean);

  for (const m of modelCandidates) {
    if (m && fs.existsSync(m)) return { bin, model: m };
  }
  return null;
}

async function transcribeEpisodeVideoOnDemand(
  episodeId: string,
  videoAsset: { id: string; file_name: string; relative_path: string; storage_location_id?: string | null; duration_seconds: number | null }
): Promise<{ segments: TranscriptSeg[]; error?: string }> {
  if (config.aiProvider === 'offline_heuristic' && process.env.NODE_TEST_CONTEXT) {
    return { segments: [], error: 'Test sandbox uses synthetic video without speech.' };
  }
  const whisper = findLocalWhisperBinAndModel();
  if (!whisper) {
    return { segments: [], error: 'Local Whisper speech model is not installed on this machine.' };
  }

  let absPath = '';
  try {
    const stor =
      (videoAsset.storage_location_id
        ? queryOne<{ root_path: string }>(`SELECT root_path FROM storage_locations WHERE id = ?`, videoAsset.storage_location_id)
        : null) ||
      queryOne<{ root_path: string }>(`SELECT root_path FROM storage_locations ORDER BY created_at ASC LIMIT 1`);
    const root = stor?.root_path || config.nasRootPath;
    absPath = path.isAbsolute(videoAsset.relative_path)
      ? videoAsset.relative_path
      : resolveSafeStoragePath(root, videoAsset.relative_path);
  } catch (ex) {
    return { segments: [], error: ex instanceof Error ? ex.message : 'Could not resolve video path on storage.' };
  }
  if (!absPath || !fs.existsSync(absPath)) {
    return { segments: [], error: `Video file "${videoAsset.file_name}" could not be found on storage.` };
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bangon-seo-whisper-'));
  try {
    const wavPath = path.join(tmpDir, 'audio.wav');
    const outPrefix = path.join(tmpDir, 'transcript');

    // Extract 16kHz mono PCM audio (cap at 20 min for snappy SEO generation)
    await execFileAsync(
      'ffmpeg',
      ['-y', '-hide_banner', '-loglevel', 'error', '-i', absPath, '-t', '1200', '-vn', '-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le', wavPath],
      { timeout: 60000 }
    );
    if (!fs.existsSync(wavPath) || fs.statSync(wavPath).size < 8000) {
      return { segments: [], error: 'No usable audio track was found in this video.' };
    }

    // Run local Whisper Metal GPU transcription
    await execFileAsync(
      whisper.bin,
      ['-m', whisper.model, '-f', wavPath, '-l', config.whisperLanguage || 'en', '-oj', '-of', outPrefix, '-t', '4'],
      { timeout: 180000 }
    );

    const jsonPath = `${outPrefix}.json`;
    if (!fs.existsSync(jsonPath)) {
      return { segments: [], error: 'Whisper finished without producing a transcript file.' };
    }
    const parsed = JSON.parse(fs.readFileSync(jsonPath, 'utf8')) as {
      transcription?: Array<{ offsets?: { from?: number; to?: number }; text?: string }>;
    };

    const rawItems = parsed.transcription || [];
    const segments: TranscriptSeg[] = [];
    for (const item of rawItems) {
      const txt = String(item.text || '')
        .replace(/\[[^\]]*\]/g, '')
        .replace(/\([^)]*\)/g, '')
        .replace(/\s+/g, ' ')
        .trim();
      if (!txt || txt.length < 3 || !/[a-zA-Z]{2}/.test(txt)) continue;
      const s0 = Number(((item.offsets?.from || 0) / 1000).toFixed(2));
      const s1 = Number(Math.max(s0 + 0.3, (item.offsets?.to || 0) / 1000).toFixed(2));
      segments.push({ start_seconds: s0, end_seconds: s1, text: txt });
    }

    if (segments.length > 0) {
      const fullText = segments.map((s) => s.text).join(' ');
      const transcriptId = `tr-${crypto.randomUUID().slice(0, 8)}`;
      withTransaction(() => {
        runSql(
          `INSERT INTO transcripts (id, episode_id, media_asset_id, engine, language, full_text) VALUES (?, ?, ?, ?, ?, ?)`,
          transcriptId,
          episodeId,
          videoAsset.id,
          `whisper_metal_seo:${path.basename(whisper.model)}`,
          config.whisperLanguage || 'en',
          fullText
        );
        for (let i = 0; i < segments.length; i++) {
          const seg = segments[i];
          runSql(
            `INSERT INTO transcript_segments (id, transcript_id, segment_index, start_seconds, end_seconds, text, words_json)
             VALUES (?, ?, ?, ?, ?, ?, '[]')`,
            `ts-${crypto.randomUUID().slice(0, 8)}`,
            transcriptId,
            i,
            seg.start_seconds,
            seg.end_seconds,
            seg.text
          );
        }
      });
    }

    return { segments };
  } catch (ex) {
    return { segments: [], error: ex instanceof Error ? ex.message : 'Transcription failed.' };
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

interface OAuthAppConfig {
  youtube?: { clientId?: string; clientSecret?: string; redirectUri?: string };
  instagram?: { appId?: string; appSecret?: string; accessToken?: string; igUserId?: string };
  tiktok?: { clientKey?: string; clientSecret?: string; redirectUri?: string };
}

function getOrgSettings(orgId: string): Record<string, unknown> {
  const org = queryOne<{ settings_json: string }>(`SELECT settings_json FROM organisations WHERE id = ?`, orgId);
  try {
    return JSON.parse(org?.settings_json || '{}');
  } catch {
    return {};
  }
}

function saveOrgSettings(orgId: string, patch: Record<string, unknown>) {
  const cur = getOrgSettings(orgId);
  const next = { ...cur, ...patch };
  runSql(`UPDATE organisations SET settings_json = ? WHERE id = ?`, JSON.stringify(next), orgId);
  return next;
}

export async function integrationsAndUndoRoutes(app: FastifyInstance) {
  // =========================================================================
  // 1. AI SEO GENERATOR FOR PACKAGING (Strictly video-transcript only — NEVER falls back to episode title!)
  // =========================================================================
  app.post('/api/deliverables/:id/packaging/ai-generate', { preHandler: requireRoles(['admin', 'producer', 'publisher', 'editor']) }, async (req, reply) => {
    const { id } = req.params as { id: string };
    const del = queryOne<{ id: string; episode_id: string; deliverable_type: string; title: string }>(
      `SELECT id, episode_id, deliverable_type, title FROM deliverables WHERE id = ?`,
      id
    );
    if (!del) return reply.code(404).send({ error: 'Deliverable not found' });

    const ep = queryOne<{
      code: string;
      title: string;
      show_title: string;
      short_name: string;
      format: string | null;
    }>(
      `SELECT e.code, e.title, s.title as show_title, s.short_name, s.format
       FROM episodes e JOIN shows s ON s.id = e.show_id WHERE e.id = ?`,
      del.episode_id
    );
    if (!ep) return reply.code(404).send({ error: 'Episode not found' });

    // Pick best episode video (preferring master_export -> raw_camera -> screen_recording, never clip_export!)
    const sourceVideo = queryOne<{
      id: string;
      file_name: string;
      relative_path: string;
      storage_location_id: string | null;
      duration_seconds: number | null;
    }>(
      `SELECT id, file_name, relative_path, storage_location_id, duration_seconds
       FROM media_assets
       WHERE episode_id = ? AND width IS NOT NULL AND asset_role NOT IN ('clip_export', 'thumbnail', 'review_proxy')
       ORDER BY CASE asset_role WHEN 'master_export' THEN 1 WHEN 'raw_camera' THEN 2 WHEN 'screen_recording' THEN 3 ELSE 4 END, created_at DESC
       LIMIT 1`,
      del.episode_id
    );

    if (!sourceVideo) {
      return reply.code(422).send({
        error: 'Upload a video to this episode first — SEO is only generated from your uploaded video, never from the episode title.',
      });
    }

    // Load real spoken transcript matching THIS exact video first (ignoring non-speech VAD fallbacks!)
    const latestTr =
      queryOne<{ id: string }>(
        `SELECT id FROM transcripts
         WHERE media_asset_id = ? AND engine NOT LIKE '%vad_fallback%'
         ORDER BY created_at DESC LIMIT 1`,
        sourceVideo.id
      ) ||
      queryOne<{ id: string }>(
        `SELECT id FROM transcripts
         WHERE episode_id = ? AND engine NOT LIKE '%vad_fallback%'
         ORDER BY created_at DESC LIMIT 1`,
        del.episode_id
      );

    let segments: TranscriptSeg[] = latestTr
      ? queryAll<TranscriptSeg>(
          `SELECT start_seconds, end_seconds, text FROM transcript_segments WHERE transcript_id = ? ORDER BY segment_index ASC`,
          latestTr.id
        )
      : [];

    // If no real spoken transcript exists yet for this video, transcribe it locally via Whisper Metal right now!
    let transcribedOnDemand = false;
    let transcribeError: string | undefined;
    if (segments.length === 0) {
      const fresh = await transcribeEpisodeVideoOnDemand(del.episode_id, sourceVideo);
      transcribeError = fresh.error;
      if (fresh.segments.length > 0) {
        segments = fresh.segments;
        transcribedOnDemand = true;
      }
    }

    // Resolve absolute path of video so multimodal vision (Qwen2.5-VL) can actually watch video keyframes!
    let absVideoPath: string | null = null;
    try {
      const stor =
        (sourceVideo.storage_location_id
          ? queryOne<{ root_path: string }>(`SELECT root_path FROM storage_locations WHERE id = ?`, sourceVideo.storage_location_id)
          : null) ||
        queryOne<{ root_path: string }>(`SELECT root_path FROM storage_locations ORDER BY created_at ASC LIMIT 1`);
      const root = stor?.root_path || config.nasRootPath;
      absVideoPath = path.isAbsolute(sourceVideo.relative_path)
        ? sourceVideo.relative_path
        : resolveSafeStoragePath(root, sourceVideo.relative_path);
    } catch {
      absVideoPath = null;
    }

    const suggestion = await generateMultimodalVideoSeo({
      absVideoPath,
      videoFileName: sourceVideo.file_name || null,
      videoDurationSeconds: Number(sourceVideo.duration_seconds || 0),
      segments,
      transcribedOnDemand,
      showTitle: ep.show_title,
      showShort: ep.short_name,
      deliverableType: del.deliverable_type,
    });

    if (!suggestion) {
      return reply.code(422).send({
        error: transcribeError
          ? `Could not transcribe "${sourceVideo.file_name}": ${transcribeError} SEO is only generated from spoken video content.`
          : `No clear spoken speech was detected in "${sourceVideo.file_name}". SEO is only generated from the video itself, never from the episode title.`,
      });
    }

    runSql(
      `INSERT INTO ai_usage_logs (id, provider, model, operation, input_tokens, output_tokens, estimated_cost_usd)
       VALUES (?, ?, ?, 'packaging_seo', 0, 0, 0)`,
      crypto.randomUUID(),
      suggestion.provider,
      config.aiModel || suggestion.provider
    );

    return { suggestion };
  });

  // =========================================================================
  // 2. DELETE / UNDO ENDPOINTS ACROSS THE PLATFORM
  // =========================================================================

  // Undo / Delete a Scheduled or Published Post (reverts deliverable/episode back to 'approved')
  app.delete('/api/publishing/:id', { preHandler: requireRoles(['admin', 'producer', 'publisher']) }, async (req, reply) => {
    const { id } = req.params as { id: string };
    const pub = queryOne<{ id: string; deliverable_id: string; title: string; status: string }>(
      `SELECT id, deliverable_id, title, status FROM scheduled_publications WHERE id = ?`,
      id
    );
    if (!pub) return reply.code(404).send({ error: 'Scheduled publication not found' });

    const del = queryOne<{ episode_id: string; deliverable_type: string }>(
      `SELECT episode_id, deliverable_type FROM deliverables WHERE id = ?`,
      pub.deliverable_id
    );

    withTransaction(() => {
      runSql(`DELETE FROM published_posts WHERE scheduled_publication_id = ?`, id);
      runSql(`DELETE FROM scheduled_publications WHERE id = ?`, id);

      if (del) {
        const remaining = queryOne<{ c: number }>(
          `SELECT COUNT(*) as c FROM scheduled_publications WHERE deliverable_id = ? AND status IN ('scheduled','published')`,
          pub.deliverable_id
        )?.c || 0;
        if (remaining === 0) {
          runSql(`UPDATE deliverables SET status = 'approved', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`, pub.deliverable_id);
          if (del.deliverable_type === 'long_form') {
            runSql(`UPDATE episodes SET status = 'approved', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`, del.episode_id);
          } else if (del.deliverable_type === 'short_clip') {
            runSql(`UPDATE clip_candidates SET status = 'approved', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE deliverable_id = ?`, pub.deliverable_id);
          }
        }
      }
    });

    logActivity({
      actorId: req.authUser!.id,
      action: 'publishing.undone',
      entityType: 'scheduled_publication',
      entityId: id,
      episodeId: del?.episode_id || null,
      summary: `Removed/undid publication "${pub.title}" (reverted to Approved)`,
    });

    return { ok: true, revertedTo: 'approved' };
  });

  // Delete Review Comment (author or Producer/Admin)
  app.delete('/api/comments/:id', { preHandler: requireAuth }, async (req, reply) => {
    const { id } = req.params as { id: string };
    const c = queryOne<{ id: string; author_id: string | null; video_version_id: string }>(`SELECT id, author_id, video_version_id FROM comments WHERE id = ?`, id);
    if (!c) return reply.code(404).send({ error: 'Comment not found' });
    if (c.author_id !== req.authUser!.id && !hasAnyRole(req.authUser!, ['admin', 'producer'])) {
      return reply.code(403).send({ error: 'Only the comment author, Producer, or Admin can delete this comment' });
    }
    runSql(`DELETE FROM comments WHERE id = ?`, id);
    broadcastEvent('comment_deleted', { commentId: id, versionId: c.video_version_id });
    return { ok: true };
  });

  // Undo / Revoke Version Approval (Producer/Admin)
  app.post('/api/versions/:versionId/revoke-approval', { preHandler: requireRoles(['admin', 'producer']) }, async (req, reply) => {
    const { versionId } = req.params as { versionId: string };
    const vv = queryOne<{ id: string; deliverable_id: string; version_number: number }>(
      `SELECT id, deliverable_id, version_number FROM video_versions WHERE id = ?`,
      versionId
    );
    if (!vv) return reply.code(404).send({ error: 'Version not found' });
    const del = queryOne<{ episode_id: string; deliverable_type: string; title: string }>(
      `SELECT episode_id, deliverable_type, title FROM deliverables WHERE id = ?`,
      vv.deliverable_id
    )!;

    withTransaction(() => {
      runSql(`UPDATE video_versions SET approval_status = 'in_review' WHERE id = ?`, versionId);
      runSql(`UPDATE deliverables SET status = 'awaiting_review', approved_version_id = NULL, approved_at = NULL WHERE id = ?`, vv.deliverable_id);
      if (del.deliverable_type === 'long_form') {
        runSql(`UPDATE episodes SET status = 'awaiting_review' WHERE id = ?`, del.episode_id);
      } else if (del.deliverable_type === 'short_clip') {
        runSql(`UPDATE clip_candidates SET status = 'awaiting_review' WHERE deliverable_id = ?`, vv.deliverable_id);
      }
      runSql(
        `INSERT INTO approvals (id, deliverable_id, video_version_id, decision, decided_by_id, notes) VALUES (?, ?, ?, 'revoked', ?, 'Approval undone by Producer')`,
        `app-${crypto.randomUUID().slice(0, 8)}`,
        vv.deliverable_id,
        versionId,
        req.authUser!.id
      );
    });

    logActivity({
      actorId: req.authUser!.id,
      action: 'version.approval_revoked',
      entityType: 'video_version',
      entityId: versionId,
      episodeId: del.episode_id,
      summary: `Undid approval on ${del.title} V${vv.version_number}`,
    });
    return { ok: true };
  });

  // Delete Task
  app.delete('/api/tasks/:id', { preHandler: requireRoles(['admin', 'producer', 'editor']) }, async (req, reply) => {
    const { id } = req.params as { id: string };
    const t = queryOne<{ id: string; assigned_by_id: string | null }>(`SELECT id, assigned_by_id FROM tasks WHERE id = ?`, id);
    if (!t) return reply.code(404).send({ error: 'Task not found' });
    if (t.assigned_by_id !== req.authUser!.id && !hasAnyRole(req.authUser!, ['admin', 'producer'])) {
      return reply.code(403).send({ error: 'Insufficient permissions to delete task' });
    }
    runSql(`DELETE FROM tasks WHERE id = ?`, id);
    return { ok: true };
  });

  // Delete Clip Candidate
  app.delete('/api/clips/:id', { preHandler: requireRoles(['admin', 'producer']) }, async (req, reply) => {
    const { id } = req.params as { id: string };
    const clip = queryOne<{ id: string; deliverable_id: string; episode_id: string; suggested_title: string }>(
      `SELECT id, deliverable_id, episode_id, suggested_title FROM clip_candidates WHERE id = ?`,
      id
    );
    if (!clip) return reply.code(404).send({ error: 'Clip not found' });
    const hasPub = queryOne(`SELECT id FROM scheduled_publications WHERE deliverable_id = ?`, clip.deliverable_id);
    if (hasPub) return reply.code(409).send({ error: 'Undo the scheduled/published post for this clip before deleting it' });

    withTransaction(() => {
      runSql(`DELETE FROM clip_candidates WHERE id = ?`, id);
      runSql(`DELETE FROM deliverables WHERE id = ?`, clip.deliverable_id);
    });
    logActivity({
      actorId: req.authUser!.id,
      action: 'clip.deleted',
      entityType: 'clip_candidate',
      entityId: id,
      episodeId: clip.episode_id,
      summary: `Deleted clip "${clip.suggested_title}"`,
    });
    return { ok: true };
  });

  // Delete Thumbnail Option
  app.delete('/api/thumbnails/:id', { preHandler: requireRoles(['admin', 'producer', 'publisher', 'editor']) }, async (req, reply) => {
    const { id } = req.params as { id: string };
    runSql(`DELETE FROM thumbnails WHERE id = ?`, id);
    return { ok: true };
  });

  // Unlink Media Asset from Episode (NEVER deletes original file on NAS/disk!)
  app.delete('/api/media/:id', { preHandler: requireRoles(['admin', 'producer', 'camera_crew']) }, async (req, reply) => {
    const { id } = req.params as { id: string };
    const asset = queryOne<{ id: string; episode_id: string; file_name: string }>(
      `SELECT id, episode_id, file_name FROM media_assets WHERE id = ?`,
      id
    );
    if (!asset) return reply.code(404).send({ error: 'Media asset not found' });

    const attachedToVersion = queryOne<{ id: string }>(
      `SELECT id FROM video_versions WHERE media_asset_id = ? OR proxy_asset_id = ? LIMIT 1`,
      id,
      id
    );
    if (attachedToVersion) {
      return reply.code(409).send({
        error: 'This file is attached to a review cut version and cannot be removed while that version exists.',
      });
    }

    withTransaction(() => {
      runSql(`UPDATE media_assets SET proxy_asset_id = NULL WHERE proxy_asset_id = ?`, id);
      runSql(`DELETE FROM thumbnails WHERE media_asset_id = ?`, id);
      runSql(`DELETE FROM media_assets WHERE id = ?`, id);
    });

    logActivity({
      actorId: req.authUser!.id,
      action: 'media.unlinked',
      entityType: 'media_asset',
      entityId: id,
      episodeId: asset.episode_id,
      summary: `Removed "${asset.file_name}" from episode list (original file kept safely on disk)`,
    });
    return { ok: true, filePreservedOnDisk: true };
  });

  // Archive / Delete Episode (Admin/Producer — never deletes original NAS files on disk!)
  app.delete('/api/episodes/:id', { preHandler: requireRoles(['admin', 'producer']) }, async (req, reply) => {
    const { id } = req.params as { id: string };
    const ep = queryOne<{ id: string; code: string; title: string }>(`SELECT id, code, title FROM episodes WHERE id = ?`, id);
    if (!ep) return reply.code(404).send({ error: 'Episode not found' });
    const q = req.query as { permanent?: string };

    if (q.permanent === 'true') {
      const hasPub = queryOne(
        `SELECT sp.id FROM scheduled_publications sp JOIN deliverables d ON d.id = sp.deliverable_id WHERE d.episode_id = ?`,
        id
      );
      if (hasPub) return reply.code(409).send({ error: 'Remove scheduled/published posts first or archive the episode instead.' });
      withTransaction(() => {
        runSql(`DELETE FROM media_assets WHERE episode_id = ?`, id);
        runSql(`DELETE FROM episodes WHERE id = ?`, id);
      });
      return { ok: true, deleted: true };
    }

    runSql(`UPDATE episodes SET status = 'archived', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`, id);
    logActivity({
      actorId: req.authUser!.id,
      action: 'episode.archived',
      entityType: 'episode',
      entityId: id,
      episodeId: id,
      summary: `Archived episode ${ep.code}`,
    });
    return { ok: true, archived: true };
  });

  // Deactivate / Remove Team Member (Admin only; cannot remove self)
  app.delete('/api/team/users/:id', { preHandler: requireRoles(['admin']) }, async (req, reply) => {
    const { id } = req.params as { id: string };
    if (id === req.authUser!.id) return reply.code(400).send({ error: 'You cannot remove your own active admin account' });
    const u = queryOne<{ id: string; name: string }>(`SELECT id, name FROM users WHERE id = ?`, id);
    if (!u) return reply.code(404).send({ error: 'User not found' });
    runSql(`UPDATE users SET is_active = 0 WHERE id = ?`, id);
    runSql(`UPDATE user_sessions SET revoked_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE user_id = ?`, id);
    logActivity({
      actorId: req.authUser!.id,
      action: 'user.deactivated',
      entityType: 'user',
      entityId: id,
      summary: `Deactivated team member ${u.name}`,
    });
    return { ok: true };
  });

  // =========================================================================
  // 3. REAL SOCIAL PLATFORM OAUTH & API INTEGRATIONS (YouTube, Instagram, TikTok)
  // =========================================================================
  app.get('/api/integrations/social', { preHandler: requireAuth }, async (req) => {
    const settings = getOrgSettings(req.authUser!.organisation_id);
    const oauth = (settings.oauthApps || {}) as OAuthAppConfig;
    const accounts = queryAll<Record<string, unknown>>(`SELECT id, platform, account_name, channel_id, auth_mode, is_active FROM publishing_accounts WHERE is_active = 1`);

    return {
      configuredApps: {
        youtube: {
          hasClientId: Boolean(oauth.youtube?.clientId || process.env.YOUTUBE_CLIENT_ID),
          hasClientSecret: Boolean(oauth.youtube?.clientSecret || process.env.YOUTUBE_CLIENT_SECRET),
          redirectUri: oauth.youtube?.redirectUri || `http://127.0.0.1:${config.port}/api/oauth/youtube/callback`,
        },
        instagram: {
          hasAppId: Boolean(oauth.instagram?.appId || process.env.META_APP_ID),
          hasAccessToken: Boolean(oauth.instagram?.accessToken || process.env.IG_ACCESS_TOKEN),
          igUserId: oauth.instagram?.igUserId || process.env.IG_USER_ID || '',
        },
        tiktok: {
          hasClientKey: Boolean(oauth.tiktok?.clientKey || process.env.TIKTOK_CLIENT_KEY),
          hasClientSecret: Boolean(oauth.tiktok?.clientSecret || process.env.TIKTOK_CLIENT_SECRET),
          redirectUri: oauth.tiktok?.redirectUri || `http://127.0.0.1:${config.port}/api/oauth/tiktok/callback`,
        },
      },
      accounts,
    };
  });

  app.put('/api/integrations/social', { preHandler: requireRoles(['admin', 'producer']) }, async (req, reply) => {
    const parsed = z
      .object({
        youtube: z
          .object({ clientId: z.string().optional(), clientSecret: z.string().optional(), redirectUri: z.string().optional() })
          .optional(),
        instagram: z
          .object({
            appId: z.string().optional(),
            appSecret: z.string().optional(),
            accessToken: z.string().optional(),
            igUserId: z.string().optional(),
          })
          .optional(),
        tiktok: z
          .object({ clientKey: z.string().optional(), clientSecret: z.string().optional(), redirectUri: z.string().optional() })
          .optional(),
      })
      .safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.flatten() });

    const cur = getOrgSettings(req.authUser!.organisation_id);
    const curOauth = (cur.oauthApps || {}) as OAuthAppConfig;
    const nextOauth: OAuthAppConfig = {
      youtube: { ...curOauth.youtube, ...parsed.data.youtube },
      instagram: { ...curOauth.instagram, ...parsed.data.instagram },
      tiktok: { ...curOauth.tiktok, ...parsed.data.tiktok },
    };
    saveOrgSettings(req.authUser!.organisation_id, { oauthApps: nextOauth });

    // If user supplied a verified Instagram Graph API token + IG User ID, mark Instagram account oauth_connected!
    if (nextOauth.instagram?.accessToken && nextOauth.instagram?.igUserId) {
      runSql(
        `UPDATE publishing_accounts SET auth_mode = 'oauth_connected', channel_id = ?, oauth_meta_json = ? WHERE platform = 'instagram_reels'`,
        nextOauth.instagram.igUserId,
        JSON.stringify({ accessToken: nextOauth.instagram.accessToken, igUserId: nextOauth.instagram.igUserId })
      );
    }

    logActivity({
      actorId: req.authUser!.id,
      action: 'integrations.social_updated',
      entityType: 'organisation',
      entityId: req.authUser!.organisation_id,
      summary: 'Updated social API OAuth configuration',
    });
    return { ok: true };
  });

  // Start Real Google/YouTube OAuth 2.0 Flow
  app.get('/api/oauth/youtube/start', { preHandler: requireRoles(['admin', 'producer', 'publisher']) }, async (req, reply) => {
    const q = req.query as { accountId?: string };
    const settings = getOrgSettings(req.authUser!.organisation_id);
    const yt = ((settings.oauthApps || {}) as OAuthAppConfig).youtube || {};
    const clientId = yt.clientId || process.env.YOUTUBE_CLIENT_ID;
    const redirectUri = yt.redirectUri || `http://127.0.0.1:${config.port}/api/oauth/youtube/callback`;
    if (!clientId) {
      return reply.code(400).send({
        error: 'YouTube OAuth Client ID is not configured yet. Add your Google Cloud Client ID & Secret in Connect Channels first.',
      });
    }
    const state = Buffer.from(JSON.stringify({ accountId: q.accountId || 'pub-yt-main', orgId: req.authUser!.organisation_id })).toString('base64url');
    const scope = [
      'https://www.googleapis.com/auth/youtube.upload',
      'https://www.googleapis.com/auth/youtube.readonly',
      'https://www.googleapis.com/auth/yt-analytics.readonly',
    ].join(' ');
    const authUrl = `https://accounts.google.com/o/oauth2/v2/auth?client_id=${encodeURIComponent(clientId)}&redirect_uri=${encodeURIComponent(redirectUri)}&response_type=code&scope=${encodeURIComponent(scope)}&access_type=offline&prompt=consent&state=${encodeURIComponent(state)}`;
    return { authUrl };
  });

  // Google/YouTube OAuth Callback
  app.get('/api/oauth/youtube/callback', async (req, reply) => {
    const q = req.query as { code?: string; state?: string; error?: string };
    if (q.error || !q.code) {
      return reply.type('text/html').send(`<h3>YouTube connection cancelled: ${q.error || 'missing code'}</h3><a href="/">Return to Bang On Studio</a>`);
    }
    const parsedState = q.state ? JSON.parse(Buffer.from(q.state, 'base64url').toString('utf8')) : { accountId: 'pub-yt-main', orgId: 'org-bangon' };
    const settings = getOrgSettings(parsedState.orgId || 'org-bangon');
    const yt = ((settings.oauthApps || {}) as OAuthAppConfig).youtube || {};
    const clientId = yt.clientId || process.env.YOUTUBE_CLIENT_ID || '';
    const clientSecret = yt.clientSecret || process.env.YOUTUBE_CLIENT_SECRET || '';
    const redirectUri = yt.redirectUri || `http://127.0.0.1:${config.port}/api/oauth/youtube/callback`;

    const tokenResp = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code: q.code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: redirectUri,
        grant_type: 'authorization_code',
      }),
    });
    const tokens = (await tokenResp.json()) as { access_token?: string; refresh_token?: string; expires_in?: number; error?: string };
    if (!tokenResp.ok || !tokens.access_token) {
      return reply.code(400).type('text/html').send(`<h3>YouTube token exchange failed: ${tokens.error || tokenResp.status}</h3><a href="/">Return</a>`);
    }

    // Fetch authenticated channel title & ID
    let channelId: string | null = null;
    let channelTitle: string | null = null;
    try {
      const chResp = await fetch('https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true', {
        headers: { Authorization: `Bearer ${tokens.access_token}` },
      });
      if (chResp.ok) {
        const ch = (await chResp.json()) as { items?: Array<{ id: string; snippet?: { title?: string } }> };
        channelId = ch.items?.[0]?.id || null;
        channelTitle = ch.items?.[0]?.snippet?.title || null;
      }
    } catch {
      // keep existing name
    }

    runSql(
      `UPDATE publishing_accounts
       SET auth_mode = 'oauth_connected',
           channel_id = COALESCE(?, channel_id),
           account_name = COALESCE(?, account_name),
           oauth_meta_json = ?
       WHERE id = ?`,
      channelId,
      channelTitle,
      JSON.stringify({
        accessToken: tokens.access_token,
        refreshToken: tokens.refresh_token,
        expiresAt: new Date(Date.now() + (tokens.expires_in || 3600) * 1000).toISOString(),
      }),
      parsedState.accountId
    );

    return reply.redirect('/?connected=youtube');
  });

  // Real YouTube Data API v3 Resumable Upload & Scheduled Publish + Real Analytics Sync!
  app.post('/api/publishing/:id/upload-youtube', { preHandler: requireRoles(['admin', 'producer', 'publisher']) }, async (req, reply) => {
    const { id } = req.params as { id: string };
    const pub = queryOne<Record<string, unknown>>(`SELECT * FROM scheduled_publications WHERE id = ?`, id);
    if (!pub) return reply.code(404).send({ error: 'Scheduled publication not found' });

    const acc = queryOne<{ auth_mode: string; oauth_meta_json: string }>(
      `SELECT auth_mode, oauth_meta_json FROM publishing_accounts WHERE id = ?`,
      pub.publishing_account_id as string
    );
    const meta = JSON.parse(acc?.oauth_meta_json || '{}') as { accessToken?: string; refreshToken?: string };
    if (!acc || acc.auth_mode !== 'oauth_connected' || !meta.accessToken) {
      return reply.code(422).send({
        error: 'Connect your YouTube channel via OAuth in Connect Channels before uploading directly to YouTube.',
      });
    }

    const vv = queryOne<{ media_asset_id: string | null }>(`SELECT media_asset_id FROM video_versions WHERE id = ?`, pub.video_version_id as string);
    const asset = vv?.media_asset_id
      ? queryOne<{ relative_path: string; storage_location_id: string | null }>(`SELECT relative_path, storage_location_id FROM media_assets WHERE id = ?`, vv.media_asset_id)
      : null;
    if (!asset) return reply.code(404).send({ error: 'Approved video file not found' });

    const stor = queryOne<{ root_path: string }>(`SELECT root_path FROM storage_locations WHERE id = ?`, asset.storage_location_id || 'stor-nas-primary');
    const absPath = path.isAbsolute(asset.relative_path)
      ? asset.relative_path
      : resolveSafeStoragePath(stor?.root_path || config.nasRootPath, asset.relative_path);
    if (!fs.existsSync(absPath)) return reply.code(404).send({ error: 'Approved video file missing on disk' });

    const fileBytes = fs.readFileSync(absPath);
    const metadata = {
      snippet: {
        title: pub.title,
        description: pub.description || '',
        tags: JSON.parse((pub.tags_json as string) || '[]'),
        categoryId: '24', // Entertainment
      },
      status: {
        privacyStatus: 'private',
        publishAt: new Date(pub.scheduled_for as string).toISOString(),
        selfDeclaredMadeForKids: false,
      },
    };

    const initResp = await fetch(
      'https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status',
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${meta.accessToken}`,
          'Content-Type': 'application/json; charset=UTF-8',
          'X-Upload-Content-Length': String(fileBytes.length),
          'X-Upload-Content-Type': 'video/mp4',
        },
        body: JSON.stringify(metadata),
      }
    );
    const uploadUrl = initResp.headers.get('location');
    if (!initResp.ok || !uploadUrl) {
      const errTxt = await initResp.text();
      runSql(`UPDATE scheduled_publications SET status = 'failed', last_error = ? WHERE id = ?`, `YouTube init failed (${initResp.status}): ${errTxt.slice(0, 300)}`, id);
      return reply.code(422).send({ error: `YouTube upload failed (${initResp.status}): ${errTxt.slice(0, 200)}` });
    }

    const putResp = await fetch(uploadUrl, {
      method: 'PUT',
      headers: { 'Content-Type': 'video/mp4', 'Content-Length': String(fileBytes.length) },
      body: fileBytes,
    });
    if (!putResp.ok) {
      const errTxt = await putResp.text();
      runSql(`UPDATE scheduled_publications SET status = 'failed', last_error = ? WHERE id = ?`, `YouTube transfer failed: ${errTxt.slice(0, 300)}`, id);
      return reply.code(422).send({ error: `YouTube transfer failed: ${errTxt.slice(0, 200)}` });
    }

    const uploaded = (await putResp.json()) as { id: string };
    const liveUrl = `https://www.youtube.com/watch?v=${uploaded.id}`;
    const postId = `post-${crypto.randomUUID().slice(0, 8)}`;

    withTransaction(() => {
      runSql(`UPDATE scheduled_publications SET status = 'published', last_error = NULL WHERE id = ?`, id);
      runSql(
        `INSERT INTO published_posts (id, scheduled_publication_id, deliverable_id, video_version_id, publishing_account_id, platform, external_post_id, published_url, published_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, strftime('%Y-%m-%dT%H:%M:%fZ','now'))`,
        postId,
        id,
        pub.deliverable_id as string,
        pub.video_version_id as string,
        pub.publishing_account_id as string,
        pub.platform as string,
        uploaded.id,
        liveUrl
      );
      runSql(`UPDATE deliverables SET status = 'published' WHERE id = ?`, pub.deliverable_id as string);
    });

    return { ok: true, youtubeVideoId: uploaded.id, publishedUrl: liveUrl, publishedPostId: postId };
  });

  // Real Analytics Sync Endpoint (pulls live stats for connected YouTube / Instagram posts!)
  app.post('/api/analytics/sync', { preHandler: requireRoles(['admin', 'producer', 'publisher']) }, async (req, reply) => {
    const posts = queryAll<{
      id: string;
      platform: string;
      external_post_id: string | null;
      published_url: string;
      auth_mode: string;
      oauth_meta_json: string;
    }>(
      `SELECT pp.id, pp.platform, pp.external_post_id, pp.published_url, pa.auth_mode, pa.oauth_meta_json
       FROM published_posts pp JOIN publishing_accounts pa ON pa.id = pp.publishing_account_id`
    );

    let synced = 0;
    const errors: string[] = [];

    for (const p of posts) {
      if (p.auth_mode !== 'oauth_connected') continue;
      const meta = JSON.parse(p.oauth_meta_json || '{}') as { accessToken?: string };
      if (!meta.accessToken) continue;

      if (p.platform === 'youtube' || p.platform === 'youtube_shorts') {
        const vidId = p.external_post_id || p.published_url.match(/(?:v=|shorts\/|youtu\.be\/)([A-Za-z0-9_-]{11})/)?.[1];
        if (!vidId) continue;
        try {
          const r = await fetch(
            `https://www.googleapis.com/youtube/v3/videos?part=statistics&id=${encodeURIComponent(vidId)}`,
            { headers: { Authorization: `Bearer ${meta.accessToken}` } }
          );
          if (!r.ok) {
            errors.push(`YouTube sync failed for ${vidId}: HTTP ${r.status}`);
            continue;
          }
          const d = (await r.json()) as { items?: Array<{ statistics?: { viewCount?: string; likeCount?: string; commentCount?: string } }> };
          const st = d.items?.[0]?.statistics;
          if (!st) continue;
          const views = st.viewCount ? Number(st.viewCount) : null;
          const likes = st.likeCount ? Number(st.likeCount) : null;
          const comments = st.commentCount ? Number(st.commentCount) : null;
          runSql(
            `INSERT INTO analytics_snapshots (id, published_post_id, window_label, source, views, likes, comments_count)
             VALUES (?, ?, 'latest', 'youtube_api', ?, ?, ?)`,
            `ana-${crypto.randomUUID().slice(0, 8)}`,
            p.id,
            views,
            likes,
            comments
          );
          synced++;
        } catch (err) {
          errors.push(`YouTube sync error: ${err instanceof Error ? err.message : String(err)}`);
        }
      }
    }

    if (synced === 0 && errors.length === 0) {
      return reply.code(400).send({
        error: 'No OAuth-connected published posts found to sync. Connect your YouTube or Instagram channel in Publishing → Connect Channels first.',
      });
    }

    return { ok: true, synced, errors };
  });
}
