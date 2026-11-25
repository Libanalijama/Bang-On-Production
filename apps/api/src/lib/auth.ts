import crypto from 'node:crypto';
import path from 'node:path';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { queryAll, queryOne, runSql } from '../db/connection.js';
import { config } from '../config.js';

export type RoleCode =
  | 'admin'
  | 'producer'
  | 'camera_crew'
  | 'editor'
  | 'reviewer'
  | 'publisher'
  | 'external_collaborator';

export interface AuthUser {
  id: string;
  organisation_id: string;
  email: string;
  name: string;
  title: string | null;
  avatar_color: string;
  roles: RoleCode[];
  notification_prefs: Record<string, unknown>;
}

declare module 'fastify' {
  interface FastifyRequest {
    authUser?: AuthUser;
    shareSession?: {
      id: string;
      deliverable_id: string;
      video_version_id: string;
      allow_comments: boolean;
      allow_download: boolean;
    };
  }
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const [salt, keyHex] = storedHash.split(':');
  if (!salt || !keyHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const stored = Buffer.from(keyHex, 'hex');
  if (derived.length !== stored.length) return false;
  return crypto.timingSafeEqual(derived, stored);
}

export function hashToken(token: string): string {
  return crypto.createHmac('sha256', config.sessionSecret).update(token).digest('hex');
}

export function createSession(userId: string): { token: string; expiresAt: string } {
  const token = crypto.randomBytes(32).toString('base64url');
  const tokenHash = hashToken(token);
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
  runSql(
    `INSERT INTO user_sessions (id, user_id, token_hash, expires_at) VALUES (?, ?, ?, ?)`,
    crypto.randomUUID(),
    userId,
    tokenHash,
    expiresAt
  );
  return { token, expiresAt };
}

export function revokeSession(token: string) {
  runSql(
    `UPDATE user_sessions SET revoked_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE token_hash = ?`,
    hashToken(token)
  );
}

export function getUserById(userId: string): AuthUser | undefined {
  const row = queryOne<{
    id: string;
    organisation_id: string;
    email: string;
    name: string;
    title: string | null;
    avatar_color: string;
    is_active: number;
    notification_prefs_json: string;
  }>(
    `SELECT id, organisation_id, email, name, title, avatar_color, is_active, notification_prefs_json FROM users WHERE id = ?`,
    userId
  );
  if (!row || !row.is_active) return undefined;
  const roleRows = queryAll<{ code: RoleCode }>(
    `SELECT r.code FROM roles r JOIN user_roles ur ON ur.role_id = r.id WHERE ur.user_id = ?`,
    row.id
  );
  let prefs: Record<string, unknown> = {};
  try {
    prefs = JSON.parse(row.notification_prefs_json || '{}');
  } catch {
    prefs = {};
  }
  return {
    id: row.id,
    organisation_id: row.organisation_id,
    email: row.email,
    name: row.name,
    title: row.title,
    avatar_color: row.avatar_color,
    roles: roleRows.map((r) => r.code),
    notification_prefs: prefs,
  };
}

export function extractToken(req: FastifyRequest): string | undefined {
  const authHeader = req.headers.authorization;
  if (authHeader?.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }
  const cookieToken = req.cookies?.bangon_session;
  if (cookieToken) return cookieToken;
  const q = req.query as Record<string, string | undefined>;
  if (q?.token) return q.token;
  return undefined;
}

export function resolveAuthUser(req: FastifyRequest): AuthUser | undefined {
  const token = extractToken(req);
  if (!token) return undefined;
  const session = queryOne<{ user_id: string; expires_at: string; revoked_at: string | null }>(
    `SELECT user_id, expires_at, revoked_at FROM user_sessions WHERE token_hash = ?`,
    hashToken(token)
  );
  if (!session || session.revoked_at) return undefined;
  if (new Date(session.expires_at).getTime() <= Date.now()) return undefined;
  return getUserById(session.user_id);
}

export async function requireAuth(req: FastifyRequest, reply: FastifyReply) {
  const user = resolveAuthUser(req);
  if (!user) {
    return reply.code(401).send({ error: 'Authentication required' });
  }
  req.authUser = user;
}

export function hasAnyRole(user: AuthUser | undefined, allowed: RoleCode[]): boolean {
  if (!user) return false;
  if (user.roles.includes('admin')) return true;
  return user.roles.some((r) => allowed.includes(r));
}

export function requireRoles(allowed: RoleCode[]) {
  return async (req: FastifyRequest, reply: FastifyReply) => {
    const user = req.authUser || resolveAuthUser(req);
    if (!user) {
      return reply.code(401).send({ error: 'Authentication required' });
    }
    req.authUser = user;
    if (!hasAnyRole(user, allowed)) {
      return reply.code(403).send({
        error: 'Insufficient permissions',
        requiredRoles: allowed,
        yourRoles: user.roles,
      });
    }
  };
}

export async function requireWorkerAuth(req: FastifyRequest, reply: FastifyReply) {
  const header = req.headers['x-worker-token'] || req.headers.authorization?.replace(/^Bearer\s+/i, '');
  if (!header || header !== config.workerToken) {
    return reply.code(401).send({ error: 'Invalid worker authentication token' });
  }
}

export function canUserAccessEpisode(user: AuthUser, episodeId: string): boolean {
  if (hasAnyRole(user, ['admin', 'producer', 'camera_crew', 'publisher', 'reviewer'])) {
    return true;
  }
  if (user.roles.includes('editor')) {
    const ep = queryOne<{ assigned_editor_id: string | null }>(
      `SELECT assigned_editor_id FROM episodes WHERE id = ?`,
      episodeId
    );
    if (ep?.assigned_editor_id === user.id) return true;
    const assignedDel = queryOne(
      `SELECT id FROM deliverables WHERE episode_id = ? AND assigned_editor_id = ? LIMIT 1`,
      episodeId,
      user.id
    );
    if (assignedDel) return true;
    const assignedTask = queryOne(
      `SELECT id FROM tasks WHERE episode_id = ? AND assigned_to_id = ? LIMIT 1`,
      episodeId,
      user.id
    );
    return Boolean(assignedTask);
  }
  // external_collaborator cannot access internal episodes directly (only via valid share_token)
  return false;
}

export function resolveShareSession(shareToken: string | undefined) {
  if (!shareToken) return undefined;
  const row = queryOne<{
    id: string;
    deliverable_id: string;
    video_version_id: string;
    allow_comments: number;
    allow_download: number;
    expires_at: string;
    revoked_at: string | null;
  }>(
    `SELECT id, deliverable_id, video_version_id, allow_comments, allow_download, expires_at, revoked_at
     FROM review_sessions WHERE share_token = ?`,
    shareToken
  );
  if (!row || row.revoked_at) return undefined;
  if (new Date(row.expires_at).getTime() <= Date.now()) return undefined;
  return {
    id: row.id,
    deliverable_id: row.deliverable_id,
    video_version_id: row.video_version_id,
    allow_comments: Boolean(row.allow_comments),
    allow_download: Boolean(row.allow_download),
  };
}

export function resolveSafeStoragePath(rootPath: string, relativePath: string): string {
  const absRoot = path.resolve(rootPath);
  const candidate = path.resolve(absRoot, relativePath);
  if (candidate !== absRoot && !candidate.startsWith(absRoot + path.sep)) {
    throw new Error('Path traversal blocked');
  }
  return candidate;
}
