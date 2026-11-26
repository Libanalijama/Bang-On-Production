import crypto from 'node:crypto';
import { queryOne, runSql } from '../db/connection.js';
import { createNotification } from './events.js';

/**
 * Automatically creates or synchronizes the assigned editor's production task
 * for an episode whenever:
 *  - An episode is created with an editor assigned
 *  - An editor is assigned / reassigned
 *  - Raw footage is uploaded, linked, handed over, or verified
 *  - A cut is submitted for review
 *  - A producer requests revisions or approves the cut
 */
export function syncEditorTaskForEpisode(
  episodeId: string,
  opts?: { actorId?: string | null; notifyIfNewFootage?: boolean }
) {
  const ep = queryOne<{
    id: string;
    code: string;
    title: string;
    status: string;
    assigned_editor_id: string | null;
    edit_deadline: string | null;
  }>(
    `SELECT id, code, title, status, assigned_editor_id, edit_deadline FROM episodes WHERE id = ?`,
    episodeId
  );

  if (!ep || !ep.assigned_editor_id || ep.status === 'archived') {
    return null;
  }

  const editorId = ep.assigned_editor_id;
  const mainDel = queryOne<{ id: string }>(
    `SELECT id FROM deliverables WHERE episode_id = ? AND deliverable_type = 'long_form' LIMIT 1`,
    episodeId
  );
  const rawCount =
    queryOne<{ c: number }>(
      `SELECT COUNT(*) as c FROM media_assets WHERE episode_id = ? AND asset_role IN ('raw_camera','audio','screen_recording','graphics')`,
      episodeId
    )?.c || 0;
  const handover = queryOne<{ status: string }>(
    `SELECT status FROM footage_handovers WHERE episode_id = ? ORDER BY created_at DESC LIMIT 1`,
    episodeId
  );
  const openComments =
    queryOne<{ c: number }>(
      `SELECT COUNT(*) as c
       FROM comments c
       JOIN deliverables d ON d.id = c.deliverable_id
       WHERE d.episode_id = ? AND c.status IN ('open','reopened')`,
      episodeId
    )?.c || 0;

  // Locate existing editor task for this episode
  const existing = queryOne<{
    id: string;
    status: string;
    task_type: string;
    assigned_to_id: string | null;
    title: string;
  }>(
    `SELECT id, status, task_type, assigned_to_id, title
     FROM tasks
     WHERE episode_id = ? AND task_type IN ('edit_long_form', 'revisions')
     ORDER BY created_at DESC LIMIT 1`,
    episodeId
  );

  const isDoneEp = ['approved', 'ready_to_publish', 'scheduled', 'published'].includes(ep.status);
  const isRevisions = ep.status === 'revisions_required';
  const isInReview = ep.status === 'awaiting_review';
  const footageReady = rawCount > 0 || handover?.status === 'completed' || handover?.status === 'verified';

  let taskType: 'edit_long_form' | 'revisions' = isRevisions ? 'revisions' : 'edit_long_form';
  let title = isRevisions ? `Revisions — ${ep.title}` : `Edit — ${ep.title}`;
  let priority: 'medium' | 'high' = isRevisions ? 'high' : 'medium';

  let description = '';
  if (isDoneEp) {
    description = `Cut approved (${ep.status.replace(/_/g, ' ')})`;
  } else if (isInReview) {
    description = 'Cut submitted — awaiting producer review';
  } else if (isRevisions) {
    description =
      openComments > 0
        ? `Revisions requested — ${openComments} open review note${openComments === 1 ? '' : 's'} to address`
        : 'Revisions requested by producer — check Reviews for notes';
  } else if (handover?.status === 'verified') {
    description = `${rawCount} verified raw footage file${rawCount === 1 ? '' : 's'} ready to edit`;
  } else if (rawCount > 0) {
    description = `${rawCount} raw footage file${rawCount === 1 ? '' : 's'} uploaded — ready to edit`;
  } else {
    description = 'Assigned to you — waiting for raw footage handover';
  }

  let nextStatus: 'todo' | 'in_progress' | 'blocked' | 'in_review' | 'done' = 'todo';
  if (isDoneEp) {
    nextStatus = 'done';
  } else if (isInReview) {
    nextStatus = 'in_review';
  } else if (isRevisions) {
    nextStatus = 'todo';
  } else if (existing) {
    // Preserve editor's active working state (in_progress / blocked), reopen if previously done/in_review
    if (existing.status === 'in_progress' || existing.status === 'blocked') {
      nextStatus = existing.status;
    } else {
      nextStatus = ep.status === 'editing' ? 'in_progress' : 'todo';
    }
  } else if (ep.status === 'editing') {
    nextStatus = 'in_progress';
  }

  if (existing) {
    const completedAt = nextStatus === 'done' ? new Date().toISOString() : null;
    runSql(
      `UPDATE tasks
       SET assigned_to_id = ?, deliverable_id = ?, title = ?, description = ?, task_type = ?,
           priority = ?, status = ?, due_at = ?, completed_at = ?,
           updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
       WHERE id = ?`,
      editorId,
      mainDel?.id || null,
      title,
      description,
      taskType,
      priority,
      nextStatus,
      ep.edit_deadline || null,
      completedAt,
      existing.id
    );

    if (opts?.notifyIfNewFootage && footageReady && opts.actorId && opts.actorId !== editorId) {
      createNotification({
        userId: editorId,
        eventType: 'footage.ready_for_editor',
        title: `Raw footage ready — ${ep.code}`,
        body: `${rawCount} raw file${rawCount === 1 ? '' : 's'} ready on "${ep.title}". Added to your tasks.`,
        linkPath: `/episodes/${ep.id}`,
        entityType: 'task',
        entityId: existing.id,
      });
    }
    return existing.id;
  }

  const newId = `tsk-${crypto.randomUUID().slice(0, 8)}`;
  const completedAt = nextStatus === 'done' ? new Date().toISOString() : null;
  runSql(
    `INSERT INTO tasks (id, episode_id, deliverable_id, title, description, task_type, priority, status, assigned_to_id, assigned_by_id, is_ai_agent_task, due_at, completed_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`,
    newId,
    episodeId,
    mainDel?.id || null,
    title,
    description,
    taskType,
    priority,
    nextStatus,
    editorId,
    opts?.actorId || null,
    ep.edit_deadline || null,
    completedAt
  );

  if (opts?.notifyIfNewFootage && footageReady && opts.actorId && opts.actorId !== editorId) {
    createNotification({
      userId: editorId,
      eventType: 'footage.ready_for_editor',
      title: `New edit task — ${ep.code}`,
      body: `${rawCount} raw file${rawCount === 1 ? '' : 's'} uploaded for "${ep.title}". Check My tasks.`,
      linkPath: `/episodes/${ep.id}`,
      entityType: 'task',
      entityId: newId,
    });
  }

  return newId;
}
