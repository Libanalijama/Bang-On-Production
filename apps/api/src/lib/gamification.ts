import crypto from 'node:crypto';
import { queryAll, queryOne, runSql } from '../db/connection.js';
import { broadcastEvent } from './events.js';

export interface ProgressionStage {
  key: string;
  label: string;
  state: 'completed' | 'active' | 'pending' | 'blocked';
  detail: string;
  tabTarget: string;
}

export interface EpisodeProgress {
  episodeId: string;
  percent: number;
  requiredDeliverablesTotal: number;
  requiredDeliverablesApproved: number;
  clipsTotal: number;
  clipsApproved: number;
  stages: ProgressionStage[];
}

export function computeEpisodeProgress(episodeId: string): EpisodeProgress {
  const ep = queryOne<{
    id: string;
    status: string;
    assigned_editor_id: string | null;
  }>(`SELECT id, status, assigned_editor_id FROM episodes WHERE id = ?`, episodeId);

  if (!ep) {
    return {
      episodeId,
      percent: 0,
      requiredDeliverablesTotal: 0,
      requiredDeliverablesApproved: 0,
      clipsTotal: 0,
      clipsApproved: 0,
      stages: [],
    };
  }

  const handover = queryOne<{ status: string }>(
    `SELECT status FROM footage_handovers WHERE episode_id = ? ORDER BY created_at DESC LIMIT 1`,
    episodeId
  );
  const mediaCounts = queryOne<{ total: number; verified: number }>(
    `SELECT COUNT(*) as total,
            SUM(CASE WHEN verification_status IN ('verified','backed_up') THEN 1 ELSE 0 END) as verified
     FROM media_assets WHERE episode_id = ? AND asset_role IN ('raw_camera','audio','screen_recording','graphics')`,
    episodeId
  ) || { total: 0, verified: 0 };

  const delStats = queryOne<{ total: number; approved: number; published: number }>(
    `SELECT COUNT(*) as total,
            SUM(CASE WHEN status IN ('approved','ready_to_publish','scheduled','published') THEN 1 ELSE 0 END) as approved,
            SUM(CASE WHEN status = 'published' THEN 1 ELSE 0 END) as published
     FROM deliverables WHERE episode_id = ? AND is_required = 1 AND deliverable_type != 'short_clip'`,
    episodeId
  ) || { total: 0, approved: 0, published: 0 };

  const clipStats = queryOne<{ total: number; rendered: number; approved: number }>(
    `SELECT COUNT(*) as total,
            SUM(CASE WHEN rendered_version_id IS NOT NULL THEN 1 ELSE 0 END) as rendered,
            SUM(CASE WHEN status IN ('approved','scheduled','published') THEN 1 ELSE 0 END) as approved
     FROM clip_candidates WHERE episode_id = ?`,
    episodeId
  ) || { total: 0, rendered: 0, approved: 0 };

  const versionCount =
    queryOne<{ c: number }>(
      `SELECT COUNT(*) as c FROM video_versions vv
       JOIN deliverables d ON d.id = vv.deliverable_id
       WHERE d.episode_id = ? AND d.deliverable_type = 'long_form'`,
      episodeId
    )?.c || 0;

  const publishedCount =
    queryOne<{ c: number }>(
      `SELECT COUNT(*) as c FROM published_posts pp
       JOIN deliverables d ON d.id = pp.deliverable_id
       WHERE d.episode_id = ?`,
      episodeId
    )?.c || 0;

  const handoverDone = Boolean(handover && ['completed', 'verified'].includes(handover.status));
  const verifiedDone = mediaCounts.total > 0 && mediaCounts.verified === mediaCounts.total;
  const assignedDone = Boolean(ep.assigned_editor_id);
  const editingDone = versionCount > 0 || ['awaiting_review', 'revisions_required', 'approved', 'ready_to_publish', 'scheduled', 'published'].includes(ep.status);
  const reviewDone = ['approved', 'ready_to_publish', 'scheduled', 'published'].includes(ep.status);
  const approvedDone = delStats.total > 0 && delStats.approved >= delStats.total;
  const clipsDone = clipStats.total > 0 && clipStats.approved > 0;
  const publishedDone = publishedCount > 0 || ep.status === 'published';

  const isBlocked = ep.status === 'blocked' || ep.status === 'failed';
  const rawStages: Array<{ key: string; label: string; done: boolean; detail: string; tabTarget: string }> = [
    {
      key: 'handover',
      label: 'Footage Handover',
      done: handoverDone,
      detail: handover ? `Handover: ${handover.status}` : 'Awaiting camera crew handover',
      tabTarget: 'handover',
    },
    {
      key: 'verified',
      label: 'NAS Verified',
      done: verifiedDone,
      detail: `${mediaCounts.verified || 0}/${mediaCounts.total || 0} media verified`,
      tabTarget: 'media',
    },
    {
      key: 'assigned',
      label: 'Editor Assigned',
      done: assignedDone,
      detail: assignedDone ? 'Editor assigned' : 'Unassigned',
      tabTarget: 'overview',
    },
    {
      key: 'editing',
      label: 'Editing',
      done: editingDone,
      detail: versionCount > 0 ? `${versionCount} version(s) uploaded` : ep.status === 'editing' ? 'Cut in progress' : 'Not started',
      tabTarget: 'versions',
    },
    {
      key: 'review',
      label: 'Review',
      done: reviewDone,
      detail: ep.status === 'revisions_required' ? 'Revisions requested' : reviewDone ? 'Review complete' : versionCount > 0 ? 'Awaiting producer review' : 'Pending cut',
      tabTarget: 'versions',
    },
    {
      key: 'approved',
      label: 'Approved',
      done: approvedDone,
      detail: `${delStats.approved || 0}/${delStats.total || 0} core deliverables approved`,
      tabTarget: 'packaging',
    },
    {
      key: 'clips',
      label: 'Clip Factory',
      done: clipsDone,
      detail: `${clipStats.approved || 0}/${clipStats.total || 0} clips approved`,
      tabTarget: 'clips',
    },
    {
      key: 'published',
      label: 'Published',
      done: publishedDone,
      detail: publishedCount > 0 ? `${publishedCount} post(s) live` : ep.status === 'scheduled' ? 'Scheduled' : 'Not published',
      tabTarget: 'publishing',
    },
  ];

  let activeAssigned = false;
  const stages: ProgressionStage[] = rawStages.map((s) => {
    if (s.done) return { key: s.key, label: s.label, state: 'completed', detail: s.detail, tabTarget: s.tabTarget };
    if (!activeAssigned) {
      activeAssigned = true;
      return {
        key: s.key,
        label: s.label,
        state: isBlocked ? 'blocked' : 'active',
        detail: s.detail,
        tabTarget: s.tabTarget,
      };
    }
    return { key: s.key, label: s.label, state: 'pending', detail: s.detail, tabTarget: s.tabTarget };
  });

  const completedStages = stages.filter((s) => s.state === 'completed').length;
  const percent = Math.round((completedStages / stages.length) * 100);

  return {
    episodeId,
    percent,
    requiredDeliverablesTotal: delStats.total || 0,
    requiredDeliverablesApproved: delStats.approved || 0,
    clipsTotal: clipStats.total || 0,
    clipsApproved: clipStats.approved || 0,
    stages,
  };
}

export function computeObjectivesProgress(orgId: string, userId?: string) {
  const rows = queryAll<{
    id: string;
    scope: string;
    title: string;
    metric_key: string;
    target_value: number;
    period_start: string;
    period_end: string;
    show_id: string | null;
    assigned_user_id: string | null;
  }>(
    `SELECT * FROM production_objectives
     WHERE organisation_id = ? AND (assigned_user_id IS NULL OR assigned_user_id = ?)
     ORDER BY scope ASC, created_at ASC`,
    orgId,
    userId || ''
  );

  return rows.map((obj) => {
    let current = 0;
    switch (obj.metric_key) {
      case 'episodes_approved':
        current =
          queryOne<{ c: number }>(
            `SELECT COUNT(*) as c FROM episodes
             WHERE status IN ('approved','ready_to_publish','scheduled','published')
               AND updated_at BETWEEN ? AND ?`,
            obj.period_start,
            obj.period_end
          )?.c || 0;
        break;
      case 'clips_approved':
        current =
          queryOne<{ c: number }>(
            `SELECT COUNT(*) as c FROM clip_candidates
             WHERE status IN ('approved','scheduled','published')
               AND updated_at BETWEEN ? AND ?`,
            obj.period_start,
            obj.period_end
          )?.c || 0;
        break;
      case 'handovers_verified':
        current =
          queryOne<{ c: number }>(
            `SELECT COUNT(*) as c FROM footage_handovers
             WHERE status = 'verified' AND verified_at BETWEEN ? AND ?`,
            obj.period_start,
            obj.period_end
          )?.c || 0;
        break;
      case 'posts_published':
        current =
          queryOne<{ c: number }>(
            `SELECT COUNT(*) as c FROM published_posts
             WHERE published_at BETWEEN ? AND ?`,
            obj.period_start,
            obj.period_end
          )?.c || 0;
        break;
      case 'tasks_completed':
        current =
          queryOne<{ c: number }>(
            `SELECT COUNT(*) as c FROM tasks
             WHERE status = 'done' AND completed_at BETWEEN ? AND ?`,
            obj.period_start,
            obj.period_end
          )?.c || 0;
        break;
    }
    const pct = obj.target_value > 0 ? Math.min(100, Math.round((current / obj.target_value) * 100)) : 0;
    return {
      ...obj,
      current_value: current,
      progress_pct: pct,
      completed: current >= obj.target_value,
    };
  });
}

export function computePublishingStreaks() {
  const posts = queryAll<{ published_at: string }>(
    `SELECT published_at FROM published_posts ORDER BY published_at DESC`
  );
  if (posts.length === 0) {
    return { currentWeeklyStreak: 0, longestWeeklyStreak: 0, totalPublishedPosts: 0, lastPublishedAt: null };
  }
  const isoWeekKey = (iso: string) => {
    const d = new Date(iso);
    const jan1 = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
    const week = Math.ceil(((d.getTime() - jan1.getTime()) / 86400000 + jan1.getUTCDay() + 1) / 7);
    return d.getUTCFullYear() * 100 + week;
  };
  const uniqueWeeks = Array.from(new Set(posts.map((p) => isoWeekKey(p.published_at)))).sort((a, b) => b - a);
  let currentStreak = 1;
  let longest = 1;
  let run = 1;
  for (let i = 1; i < uniqueWeeks.length; i++) {
    const diff = uniqueWeeks[i - 1] - uniqueWeeks[i];
    if (diff === 1 || diff === 48 || diff === 49) {
      run++;
      if (i === run - 1) currentStreak = run;
      if (run > longest) longest = run;
    } else {
      run = 1;
    }
  }
  return {
    currentWeeklyStreak: currentStreak,
    longestWeeklyStreak: longest,
    totalPublishedPosts: posts.length,
    lastPublishedAt: posts[0].published_at,
  };
}

export function computePerformanceRecords() {
  const topPost = queryOne<{
    published_post_id: string;
    views: number;
    ctr_pct: number | null;
    platform: string;
    deliverable_title: string;
    show_title: string;
  }>(
    `SELECT a.published_post_id, a.views, a.ctr_pct, pp.platform, d.title as deliverable_title, s.title as show_title
     FROM analytics_snapshots a
     JOIN published_posts pp ON pp.id = a.published_post_id
     JOIN deliverables d ON d.id = pp.deliverable_id
     JOIN episodes e ON e.id = d.episode_id
     JOIN shows s ON s.id = e.show_id
     WHERE a.views IS NOT NULL
     ORDER BY a.views DESC LIMIT 1`
  );

  const bestCtr = queryOne<{
    published_post_id: string;
    ctr_pct: number;
    deliverable_title: string;
  }>(
    `SELECT a.published_post_id, a.ctr_pct, d.title as deliverable_title
     FROM analytics_snapshots a
     JOIN published_posts pp ON pp.id = a.published_post_id
     JOIN deliverables d ON d.id = pp.deliverable_id
     WHERE a.ctr_pct IS NOT NULL
     ORDER BY a.ctr_pct DESC LIMIT 1`
  );

  const topClip = queryOne<{
    id: string;
    suggested_title: string;
    quality_score: number;
    episode_code: string;
  }>(
    `SELECT c.id, c.suggested_title, c.quality_score, e.code as episode_code
     FROM clip_candidates c
     JOIN episodes e ON e.id = c.episode_id
     WHERE c.status IN ('approved','scheduled','published')
     ORDER BY c.quality_score DESC LIMIT 1`
  );

  return {
    topViewedPost: topPost || null,
    highestCtrPost: bestCtr || null,
    highestRatedApprovedClip: topClip || null,
  };
}

interface AchievementRule {
  code: string;
  title: string;
  description: string;
  tier: 'bronze' | 'silver' | 'gold' | 'platinum';
  check: () => { unlocked: boolean; entityType?: string; entityId?: string };
}

export function evaluateAchievements(organisationId = 'org-bangon', userId?: string | null) {
  const rules: AchievementRule[] = [
    {
      code: 'VAULT_LOCKED_FIRST',
      title: 'Vault Locked',
      description: 'Verified your first complete footage handover with SHA-256 media integrity.',
      tier: 'bronze',
      check: () => {
        const row = queryOne<{ id: string }>(`SELECT id FROM footage_handovers WHERE status = 'verified' LIMIT 1`);
        return { unlocked: Boolean(row), entityType: 'footage_handover', entityId: row?.id };
      },
    },
    {
      code: 'FIRST_APPROVED_CUT',
      title: 'Greenlight Approved',
      description: 'Approved your first long-form video version for publication.',
      tier: 'silver',
      check: () => {
        const row = queryOne<{ id: string }>(
          `SELECT a.id FROM approvals a JOIN deliverables d ON d.id = a.deliverable_id
           WHERE a.decision = 'approved' AND d.deliverable_type = 'long_form' LIMIT 1`
        );
        return { unlocked: Boolean(row), entityType: 'approval', entityId: row?.id };
      },
    },
    {
      code: 'CLEAN_CUT_QUALITY',
      title: 'Clean Cut Craft',
      description: 'Approved a video version with zero unresolved critical review notes.',
      tier: 'gold',
      check: () => {
        const row = queryOne<{ video_version_id: string }>(
          `SELECT a.video_version_id FROM approvals a
           WHERE a.decision = 'approved' AND a.video_version_id IS NOT NULL
             AND NOT EXISTS (
               SELECT 1 FROM comments c
               WHERE c.video_version_id = a.video_version_id AND c.priority = 'critical' AND c.status != 'resolved'
             )
           LIMIT 1`
        );
        return { unlocked: Boolean(row), entityType: 'video_version', entityId: row?.video_version_id };
      },
    },
    {
      code: 'CLIP_FACTORY_LIVE',
      title: 'Clip Factory Online',
      description: 'Rendered and approved your first short-form clip from Clip Factory.',
      tier: 'silver',
      check: () => {
        const row = queryOne<{ id: string }>(
          `SELECT id FROM clip_candidates WHERE rendered_version_id IS NOT NULL AND status IN ('approved','scheduled','published') LIMIT 1`
        );
        return { unlocked: Boolean(row), entityType: 'clip_candidate', entityId: row?.id };
      },
    },
    {
      code: 'FIRST_BROADCAST',
      title: 'Network On Air',
      description: 'Published your first approved deliverable with a verified live link.',
      tier: 'gold',
      check: () => {
        const row = queryOne<{ id: string }>(`SELECT id FROM published_posts LIMIT 1`);
        return { unlocked: Boolean(row), entityType: 'published_post', entityId: row?.id };
      },
    },
    {
      code: 'NETWORK_MOMENTUM_5',
      title: 'Network Momentum',
      description: 'Published 5 approved deliverables across Bang On channels.',
      tier: 'platinum',
      check: () => {
        const cnt = queryOne<{ c: number }>(`SELECT COUNT(*) as c FROM published_posts`)?.c || 0;
        return { unlocked: cnt >= 5, entityType: 'organisation', entityId: organisationId };
      },
    },
  ];

  const newlyUnlocked: Array<{ code: string; title: string; description: string; tier: string }> = [];
  for (const r of rules) {
    const existing = queryOne(
      `SELECT id FROM unlocked_achievements WHERE organisation_id = ? AND COALESCE(user_id, '__org__') = '__org__' AND code = ?`,
      organisationId,
      r.code
    );
    if (existing) continue;
    const res = r.check();
    if (res.unlocked) {
      runSql(
        `INSERT OR IGNORE INTO unlocked_achievements (id, organisation_id, user_id, code, title, description, tier, entity_type, entity_id)
         VALUES (?, ?, NULL, ?, ?, ?, ?, ?, ?)`,
        crypto.randomUUID(),
        organisationId,
        r.code,
        r.title,
        r.description,
        r.tier,
        res.entityType || null,
        res.entityId || null
      );
      newlyUnlocked.push({ code: r.code, title: r.title, description: r.description, tier: r.tier });
      broadcastEvent('milestone_unlocked', {
        code: r.code,
        title: r.title,
        description: r.description,
        tier: r.tier,
        triggeredByUserId: userId || null,
      });
    }
  }
  return newlyUnlocked;
}

// =============================================================================
// REAL-DATA PERSONAL & STUDIO LEVELING SYSTEM (Never Fabricated!)
// =============================================================================
const LEVEL_THRESHOLDS = [
  { level: 1, minXp: 0, title: 'Rookie Crew', color: '#94A3B8' },
  { level: 2, minXp: 250, title: 'Studio Operator', color: '#38BDF8' },
  { level: 3, minXp: 600, title: 'Broadcast Specialist', color: '#818CF8' },
  { level: 4, minXp: 1100, title: 'Lead Craftsperson', color: '#34D399' },
  { level: 5, minXp: 1800, title: 'Prime Creator', color: '#FBBF24' },
  { level: 6, minXp: 2700, title: 'Network Director', color: '#F97316' },
  { level: 7, minXp: 3800, title: 'Executive Legend', color: '#EC4899' },
];

function xpToLevelStats(totalXp: number, roleHint?: string) {
  let current = LEVEL_THRESHOLDS[0];
  let nextThreshold = LEVEL_THRESHOLDS[1].minXp;

  for (let i = 0; i < LEVEL_THRESHOLDS.length; i++) {
    if (totalXp >= LEVEL_THRESHOLDS[i].minXp) {
      current = LEVEL_THRESHOLDS[i];
      if (i + 1 < LEVEL_THRESHOLDS.length) {
        nextThreshold = LEVEL_THRESHOLDS[i + 1].minXp;
      } else {
        // Endless scaling past Level 7 (+1200 XP per level)
        const extraLevels = Math.floor((totalXp - current.minXp) / 1200);
        const effLevel = current.level + extraLevels;
        const floorXp = current.minXp + extraLevels * 1200;
        nextThreshold = floorXp + 1200;
        current = { ...current, level: effLevel, minXp: floorXp };
      }
    }
  }

  const roleTitles: Record<string, string[]> = {
    editor: ['Junior Cutter', 'Assembly Editor', 'Senior Editor', 'Lead Story Editor', 'Master Finisher', 'Head of Post', 'Editing Legend'],
    camera_crew: ['Unit Assistant', 'Camera Operator', 'Senior DIT', 'Lead Cinematographer', 'Vault Master', 'Director of Photography', 'Production Legend'],
    publisher: ['Channel Assistant', 'Release Coordinator', 'Growth Strategist', 'Distribution Lead', 'Network Programmer', 'Head of Growth', 'Broadcast Legend'],
    reviewer: ['Notes Assistant', 'Story Reviewer', 'Quality Lead', 'Creative Reviewer', 'Supervising Producer', 'Showrunner', 'Executive Legend'],
  };

  let rankTitle = current.title;
  if (roleHint && roleTitles[roleHint]) {
    const idx = Math.min(roleTitles[roleHint].length - 1, current.level - 1);
    rankTitle = roleTitles[roleHint][idx];
  }

  const span = Math.max(1, nextThreshold - current.minXp);
  const inLevelXp = Math.max(0, totalXp - current.minXp);
  const progressPct = Math.min(100, Math.round((inLevelXp / span) * 100));

  return {
    level: current.level,
    rankTitle,
    accentColor: current.color,
    totalXp,
    currentLevelFloorXp: current.minXp,
    nextLevelXp: nextThreshold,
    inLevelXp,
    xpToNext: Math.max(0, nextThreshold - totalXp),
    progressPct,
  };
}

export function computeUserLevelProfile(userId: string, roles: string[], organisationId = 'org-bangon') {
  const isProducer = roles.includes('admin') || roles.includes('producer');
  const primaryRole = isProducer
    ? 'producer'
    : roles.includes('editor')
      ? 'editor'
      : roles.includes('camera_crew')
        ? 'camera_crew'
        : roles.includes('publisher')
          ? 'publisher'
          : roles.includes('reviewer')
            ? 'reviewer'
            : 'crew';

  const verifiedHandovers =
    queryOne<{ c: number }>(
      `SELECT COUNT(*) as c FROM footage_handovers WHERE status = 'verified' AND (submitted_by_id = ? OR verified_by_id = ?)`,
      userId,
      userId
    )?.c || 0;

  const mediaUploaded =
    queryOne<{ c: number }>(
      `SELECT COUNT(*) as c FROM activity_logs WHERE actor_id = ? AND action IN ('media.uploaded','media.registered')`,
      userId
    )?.c || 0;

  const backupsVerified =
    queryOne<{ c: number }>(
      `SELECT COUNT(*) as c FROM activity_logs WHERE actor_id = ? AND action = 'media.backup_verified'`,
      userId
    )?.c || 0;

  const cutsSubmitted =
    queryOne<{ c: number }>(`SELECT COUNT(*) as c FROM video_versions WHERE uploaded_by_id = ?`, userId)?.c || 0;

  const cutsApproved =
    queryOne<{ c: number }>(
      `SELECT COUNT(*) as c FROM video_versions WHERE approval_status = 'approved' AND uploaded_by_id = ?`,
      userId
    )?.c || 0;

  const approvalsDecided =
    queryOne<{ c: number }>(
      `SELECT COUNT(*) as c FROM approvals WHERE decided_by_id = ? AND decision = 'approved'`,
      userId
    )?.c || 0;

  const notesResolved =
    queryOne<{ c: number }>(
      `SELECT COUNT(*) as c FROM comments WHERE status IN ('addressed','resolved') AND (resolved_by_id = ? OR author_id = ?)`,
      userId,
      userId
    )?.c || 0;

  const tasksDone =
    queryOne<{ c: number }>(`SELECT COUNT(*) as c FROM tasks WHERE assigned_to_id = ? AND status = 'done'`, userId)?.c || 0;

  const postsPublished =
    queryOne<{ c: number }>(
      `SELECT COUNT(*) as c FROM activity_logs WHERE actor_id = ? AND action IN ('publishing.confirmed_manual','publishing.published_api')`,
      userId
    )?.c || 0;

  const breakdown = [
    { label: 'Approved Cuts', count: cutsApproved, xp: cutsApproved * 200 },
    { label: 'Verified Handovers', count: verifiedHandovers, xp: verifiedHandovers * 120 },
    { label: 'Published Releases', count: postsPublished, xp: postsPublished * 150 },
    { label: 'Submitted Versions', count: cutsSubmitted, xp: cutsSubmitted * 60 },
    { label: 'Producer Approvals', count: approvalsDecided, xp: approvalsDecided * 80 },
    { label: 'Completed Tasks', count: tasksDone, xp: tasksDone * 40 },
    { label: 'Media Verified', count: mediaUploaded, xp: mediaUploaded * 25 },
    { label: 'Backups Confirmed', count: backupsVerified, xp: backupsVerified * 35 },
    { label: 'Feedback Resolved', count: notesResolved, xp: notesResolved * 20 },
  ].filter((b) => b.count > 0);

  const totalXp = breakdown.reduce((sum, b) => sum + b.xp, 0);
  const stats = xpToLevelStats(totalXp, primaryRole);

  return {
    ...stats,
    primaryRole,
    breakdown,
    organisationId,
  };
}

export function computeStudioLevel(organisationId = 'org-bangon') {
  const verifiedHandovers = queryOne<{ c: number }>(`SELECT COUNT(*) as c FROM footage_handovers WHERE status = 'verified'`)?.c || 0;
  const approvedEpisodes = queryOne<{ c: number }>(`SELECT COUNT(*) as c FROM episodes WHERE status IN ('approved','ready_to_publish','scheduled','published')`)?.c || 0;
  const approvedClips = queryOne<{ c: number }>(`SELECT COUNT(*) as c FROM clip_candidates WHERE status IN ('approved','scheduled','published')`)?.c || 0;
  const publishedPosts = queryOne<{ c: number }>(`SELECT COUNT(*) as c FROM published_posts`)?.c || 0;
  const unlockedAch = queryOne<{ c: number }>(`SELECT COUNT(*) as c FROM unlocked_achievements WHERE organisation_id = ?`, organisationId)?.c || 0;

  const totalXp =
    verifiedHandovers * 100 +
    approvedEpisodes * 250 +
    approvedClips * 80 +
    publishedPosts * 200 +
    unlockedAch * 120;

  return {
    ...xpToLevelStats(totalXp),
    counts: { verifiedHandovers, approvedEpisodes, approvedClips, publishedPosts, unlockedAch },
  };
}
