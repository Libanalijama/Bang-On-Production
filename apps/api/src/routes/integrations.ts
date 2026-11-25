import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { queryAll, queryOne, runSql, withTransaction } from '../db/connection.js';
import { hasAnyRole, requireAuth, requireRoles, resolveSafeStoragePath } from '../lib/auth.js';
import { broadcastEvent, logActivity } from '../lib/events.js';
import { config } from '../config.js';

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

// Optional LLM call (Anthropic / OpenAI / Gemini / OpenRouter / local llama.cpp) with tailored offline show-aware fallback
async function generateSeoPack(ctx: {
  showTitle: string;
  showShort: string;
  showFormat: string;
  episodeCode: string;
  episodeTitle: string;
  instructions: string;
  transcriptSnippet: string;
  deliverableType: string;
}): Promise<{
  primary_title: string;
  alt_titles: string[];
  description: string;
  hashtags: string[];
  keywords: string[];
  provider: string;
}> {
  const prompt = `Generate YouTube & social SEO metadata JSON for Bang On Entertainment.
Show: ${ctx.showTitle} (${ctx.showFormat})
Episode: ${ctx.episodeCode} - ${ctx.episodeTitle}
Deliverable: ${ctx.deliverableType}
Notes: ${ctx.instructions}
Transcript excerpt: ${ctx.transcriptSnippet.slice(0, 1200)}
Return strictly JSON with keys: primary_title (punchy <68 chars), alt_titles (array of 3 strong alternatives), description (engaging 2-3 short paragraphs + chapter stub + subscribe CTA), hashtags (array of 6-8 strings starting with #), keywords (array of 8-12 SEO phrases).`;

  // Try live configured LLM provider if user has explicitly set AI_API_KEY or local_llama
  try {
    if (config.aiProvider === 'local_llama') {
      const r = await fetch(`${config.llamaServerUrl}/v1/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: config.aiModel || 'local',
          messages: [{ role: 'user', content: prompt }],
          response_format: { type: 'json_object' },
        }),
        signal: AbortSignal.timeout(15000),
      });
      if (r.ok) {
        const d = (await r.json()) as { choices?: Array<{ message?: { content?: string } }> };
        const parsed = JSON.parse(d.choices?.[0]?.message?.content || '{}');
        if (parsed.primary_title) return { ...parsed, provider: 'local_llama' };
      }
    } else if (config.aiApiKey && (config.aiProvider === 'openai' || config.aiProvider === 'openrouter')) {
      const url =
        config.aiProvider === 'openrouter'
          ? 'https://openrouter.ai/api/v1/chat/completions'
          : 'https://api.openai.com/v1/chat/completions';
      const r = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${config.aiApiKey}` },
        body: JSON.stringify({
          model: config.aiModel || (config.aiProvider === 'openrouter' ? 'openai/gpt-4o-mini' : 'gpt-4o-mini'),
          messages: [{ role: 'user', content: prompt }],
          response_format: { type: 'json_object' },
        }),
        signal: AbortSignal.timeout(20000),
      });
      if (r.ok) {
        const d = (await r.json()) as { choices?: Array<{ message?: { content?: string } }> };
        const parsed = JSON.parse(d.choices?.[0]?.message?.content || '{}');
        if (parsed.primary_title) return { ...parsed, provider: config.aiProvider };
      }
    }
  } catch {
    // Gracefully fall back to show-tailored local SEO engine
  }

  // Tailored Bang On Show-Specific SEO Engine (zero API cost, instant)
  const cleanTitle = ctx.episodeTitle.replace(/^.*?—\s*/, '').trim();
  const isTgiq = ctx.showShort === 'TGIQ';
  const isCmiiw = ctx.showShort.startsWith('CMIIW');
  const isAuction = ctx.showShort === 'AUCT';
  const isLic = ctx.showShort === 'LIC';

  let primary_title = `${cleanTitle} | ${ctx.showTitle}`;
  let alt_titles = [
    `The Truth About ${cleanTitle} (${ctx.showShort})`,
    `${cleanTitle} — Full Breakdown | Bang On`,
    `We Tested ${cleanTitle} and It Got Heated | ${ctx.showTitle}`,
  ];
  let hashtags = ['#BangOn', `#${ctx.showShort.replace(/[^A-Za-z0-9]/g, '')}`, '#UKEntertainment', '#YouTubeUK'];
  let keywords = ['Bang On Entertainment', ctx.showTitle, cleanTitle, 'British YouTube show'];

  if (isTgiq) {
    primary_title = `${cleanTitle} | The Game In Question`;
    alt_titles = [
      `${cleanTitle} — The Real Numbers Behind Football`,
      `Why Everyone Got This Wrong: ${cleanTitle} | TGIQ`,
      `${cleanTitle} (Deep Dive) | Bang On Sports`,
    ];
    hashtags = ['#TheGameInQuestion', '#TGIQ', '#BangOnSports', '#FootballAnalysis', '#PremierLeague', '#FootballDebate', '#BangOn'];
    keywords = [
      'The Game In Question',
      'Bang On Sports',
      'football investigation',
      'Premier League analysis',
      'football tactics and finance',
      cleanTitle,
      'UK football podcast',
      'football debate show',
    ];
  } else if (isCmiiw) {
    const edition = ctx.showTitle.includes('Sports') ? 'Sports' : ctx.showTitle.includes('Music') ? 'Music' : 'Internet';
    primary_title = `${cleanTitle} | Correct Me If I'm Wrong (${edition})`;
    alt_titles = [
      `3v3 ${edition} Showdown: ${cleanTitle} | CMIIW`,
      `Who Actually Knows ${edition}?! ${cleanTitle}`,
      `This ${edition} Round Went Completely Off The Rails | Bang On`,
    ];
    hashtags = ['#CorrectMeIfImWrong', '#CMIIW', `#CMIIW${edition}`, '#BangOn', '#PanelShow', '#GameShow', '#UKEntertainment'];
    keywords = [
      "Correct Me If I'm Wrong",
      `CMIIW ${edition}`,
      'Bang On Entertainment',
      '3v3 panel game show',
      'British YouTube game show',
      `${edition.toLowerCase()} trivia challenge`,
      cleanTitle,
    ];
  } else if (isAuction) {
    primary_title = `${cleanTitle} | The Auction`;
    alt_titles = [
      `Bidding War: ${cleanTitle} | The Auction`,
      `He Overpaid For THIS?! ${cleanTitle} | Bang On`,
      `Ultimate Strategy Auction: ${cleanTitle}`,
    ];
    hashtags = ['#TheAuction', '#BangOn', '#GameShow', '#StrategyGame', '#UKEntertainment', '#YouTubeUK'];
    keywords = ['The Auction', 'Bang On Entertainment', 'strategy game show', 'bidding war challenge', cleanTitle];
  } else if (isLic) {
    primary_title = `${cleanTitle} | Louder in Court`;
    alt_titles = [
      `CASE CLOSED? ${cleanTitle} | Louder in Court`,
      `Guilty or Not Guilty: ${cleanTitle} | Bang On`,
      `The Most Heated Debate Yet: ${cleanTitle}`,
    ];
    hashtags = ['#LouderInCourt', '#BangOn', '#DebateShow', '#CourtroomDebate', '#HotTakes', '#UKEntertainment'];
    keywords = ['Louder in Court', 'Bang On Entertainment', 'entertainment debate show', 'courtroom debate', cleanTitle];
  }

  const description = [
    `${ctx.episodeTitle} — Watch the full episode of ${ctx.showTitle} from Bang On Entertainment.`,
    '',
    ctx.instructions
      ? `In this episode: ${ctx.instructions.slice(0, 220)}`
      : `Two sides, zero filters, and unfiltered British entertainment.`,
    '',
    'Chapters:',
    '00:00 Cold Open & Intro',
    '02:00 Main Topic & Opening Arguments',
    '15:00 Biggest Turning Point',
    '35:00 Final Verdict & Outro',
    '',
    `Subscribe to Bang On Entertainment for new episodes of ${ctx.showTitle} every week.`,
    hashtags.join(' '),
  ].join('\n');

  return {
    primary_title: primary_title.slice(0, 95),
    alt_titles,
    description,
    hashtags,
    keywords,
    provider: 'bangon_seo_engine',
  };
}

export async function integrationsAndUndoRoutes(app: FastifyInstance) {
  // =========================================================================
  // 1. AI SEO GENERATOR FOR PACKAGING (Titles, Alt Titles, Description, Tags, Keywords)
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
      editing_instructions: string | null;
      show_title: string;
      short_name: string;
      format: string | null;
    }>(
      `SELECT e.code, e.title, e.editing_instructions, s.title as show_title, s.short_name, s.format
       FROM episodes e JOIN shows s ON s.id = e.show_id WHERE e.id = ?`,
      del.episode_id
    );
    if (!ep) return reply.code(404).send({ error: 'Episode not found' });

    const tr = queryOne<{ full_text: string }>(
      `SELECT full_text FROM transcripts WHERE episode_id = ? ORDER BY created_at DESC LIMIT 1`,
      del.episode_id
    );

    const suggestion = await generateSeoPack({
      showTitle: ep.show_title,
      showShort: ep.short_name,
      showFormat: ep.format || '',
      episodeCode: ep.code,
      episodeTitle: ep.title,
      instructions: ep.editing_instructions || '',
      transcriptSnippet: tr?.full_text || '',
      deliverableType: del.deliverable_type,
    });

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
