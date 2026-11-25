import crypto from 'node:crypto';
import type { FastifyReply } from 'fastify';
import { queryAll, runSql } from '../db/connection.js';

export interface RealtimeEvent {
  type: string;
  timestamp: string;
  payload: Record<string, unknown>;
}

const sseClients = new Set<FastifyReply>();

export function registerSseClient(reply: FastifyReply) {
  sseClients.add(reply);
  reply.raw.on('close', () => {
    sseClients.delete(reply);
  });
}

export function broadcastEvent(type: string, payload: Record<string, unknown>) {
  const evt: RealtimeEvent = {
    type,
    timestamp: new Date().toISOString(),
    payload,
  };
  const data = `event: ${type}\ndata: ${JSON.stringify(evt)}\n\n`;
  for (const client of sseClients) {
    try {
      client.raw.write(data);
    } catch {
      sseClients.delete(client);
    }
  }
}

export function logActivity(opts: {
  organisationId?: string;
  actorId?: string | null;
  action: string;
  entityType: string;
  entityId: string;
  episodeId?: string | null;
  summary: string;
  details?: Record<string, unknown>;
}) {
  const id = crypto.randomUUID();
  runSql(
    `INSERT INTO activity_logs (id, organisation_id, actor_id, action, entity_type, entity_id, episode_id, summary, details_json)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    id,
    opts.organisationId || 'org-bangon',
    opts.actorId ?? null,
    opts.action,
    opts.entityType,
    opts.entityId,
    opts.episodeId ?? null,
    opts.summary,
    JSON.stringify(opts.details || {})
  );
  broadcastEvent('activity', {
    id,
    action: opts.action,
    entityType: opts.entityType,
    entityId: opts.entityId,
    episodeId: opts.episodeId ?? null,
    summary: opts.summary,
  });
  return id;
}

export function createNotification(opts: {
  userId: string;
  eventType: string;
  title: string;
  body: string;
  linkPath?: string;
  entityType?: string;
  entityId?: string;
}) {
  const id = crypto.randomUUID();
  runSql(
    `INSERT INTO notifications (id, user_id, event_type, title, body, link_path, entity_type, entity_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    id,
    opts.userId,
    opts.eventType,
    opts.title,
    opts.body,
    opts.linkPath ?? null,
    opts.entityType ?? null,
    opts.entityId ?? null
  );
  broadcastEvent('notification', {
    id,
    userId: opts.userId,
    eventType: opts.eventType,
    title: opts.title,
    body: opts.body,
    linkPath: opts.linkPath ?? null,
  });
  return id;
}

export function notifyRoleUsers(roleCodes: string[], opts: {
  eventType: string;
  title: string;
  body: string;
  linkPath?: string;
  entityType?: string;
  entityId?: string;
  excludeUserId?: string;
}) {
  const placeholders = roleCodes.map(() => '?').join(',');
  const users = queryAll<{ id: string }>(
    `SELECT DISTINCT u.id FROM users u
     JOIN user_roles ur ON ur.user_id = u.id
     JOIN roles r ON r.id = ur.role_id
     WHERE u.is_active = 1 AND r.code IN (${placeholders})`,
    ...roleCodes
  );
  for (const u of users) {
    if (opts.excludeUserId && u.id === opts.excludeUserId) continue;
    createNotification({ ...opts, userId: u.id });
  }
}
