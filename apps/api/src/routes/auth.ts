import crypto from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { queryAll, queryOne, runSql, withTransaction } from '../db/connection.js';
import { hashPassword } from '../db/seed.js';
import {
  createSession,
  extractToken,
  getUserById,
  requireAuth,
  requireRoles,
  revokeSession,
  verifyPassword,
} from '../lib/auth.js';
import { logActivity, registerSseClient } from '../lib/events.js';
import { config } from '../config.js';

export async function authRoutes(app: FastifyInstance) {
  app.post('/api/auth/login', async (req, reply) => {
    const body = z
      .object({
        email: z.string().email(),
        password: z.string().min(1),
      })
      .safeParse(req.body);
    if (!body.success) {
      return reply.code(400).send({ error: 'Valid email and password required' });
    }

    const row = queryOne<{ id: string; password_hash: string; is_active: number }>(
      `SELECT id, password_hash, is_active FROM users WHERE LOWER(email) = LOWER(?)`,
      body.data.email
    );
    if (!row || !row.is_active || !verifyPassword(body.data.password, row.password_hash)) {
      return reply.code(401).send({ error: 'Invalid email or password' });
    }

    const { token, expiresAt } = createSession(row.id);
    const user = getUserById(row.id)!;

    reply.setCookie('bangon_session', token, {
      httpOnly: true,
      sameSite: 'lax',
      path: '/',
      expires: new Date(expiresAt),
    });

    logActivity({
      actorId: user.id,
      action: 'user.login',
      entityType: 'user',
      entityId: user.id,
      summary: `${user.name} signed into Bang On Studio`,
    });

    return { user, token, expiresAt };
  });

  app.post('/api/auth/logout', { preHandler: requireAuth }, async (req, reply) => {
    const token = extractToken(req);
    if (token) revokeSession(token);
    reply.clearCookie('bangon_session', { path: '/' });
    return { ok: true };
  });

  app.get('/api/auth/me', { preHandler: requireAuth }, async (req) => {
    return { user: req.authUser };
  });

  app.patch('/api/auth/preferences', { preHandler: requireAuth }, async (req, reply) => {
    const parsed = z
      .object({
        animationsEnabled: z.boolean().optional(),
        soundEnabled: z.boolean().optional(),
        onboardingCompleted: z.boolean().optional(),
        emailDigest: z.boolean().optional(),
        events: z.record(z.boolean()).optional(),
      })
      .safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: 'Invalid preferences payload' });

    const merged = { ...req.authUser!.notification_prefs, ...parsed.data };
    runSql(`UPDATE users SET notification_prefs_json = ? WHERE id = ?`, JSON.stringify(merged), req.authUser!.id);
    return { user: getUserById(req.authUser!.id) };
  });

  // Real-time Server-Sent Events feed
  app.get('/api/events', { preHandler: requireAuth }, async (req, reply) => {
    reply.raw.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
    });
    reply.raw.write(`event: connected\ndata: ${JSON.stringify({ userId: req.authUser!.id, at: new Date().toISOString() })}\n\n`);
    registerSseClient(reply);
    return reply;
  });

  // Team & RBAC
  app.get('/api/team', { preHandler: requireAuth }, async () => {
    const users = queryAll<{
      id: string;
      email: string;
      name: string;
      title: string | null;
      avatar_color: string;
      is_active: number;
      created_at: string;
    }>(`SELECT id, email, name, title, avatar_color, is_active, created_at FROM users ORDER BY name ASC`);

    const allRoles = queryAll<{ id: string; code: string; name: string; description: string }>(
      `SELECT id, code, name, description FROM roles ORDER BY name ASC`
    );

    const enriched = users.map((u) => {
      const roles = queryAll<{ code: string; name: string }>(
        `SELECT r.code, r.name FROM roles r JOIN user_roles ur ON ur.role_id = r.id WHERE ur.user_id = ?`,
        u.id
      );
      const activeEpisodes =
        queryOne<{ c: number }>(
          `SELECT COUNT(*) as c FROM episodes WHERE assigned_editor_id = ? AND status NOT IN ('published','archived')`,
          u.id
        )?.c || 0;
      const openTasks =
        queryOne<{ c: number }>(
          `SELECT COUNT(*) as c FROM tasks WHERE assigned_to_id = ? AND status NOT IN ('done','cancelled')`,
          u.id
        )?.c || 0;
      return {
        ...u,
        is_active: Boolean(u.is_active),
        roles: roles.map((r) => r.code),
        roleDetails: roles,
        workload: { activeEpisodes, openTasks },
      };
    });

    return { users: enriched, roles: allRoles };
  });

  app.post('/api/team/users', { preHandler: requireRoles(['admin']) }, async (req, reply) => {
    const parsed = z
      .object({
        email: z.string().email(),
        name: z.string().min(2),
        password: z.string().min(8),
        title: z.string().optional(),
        avatar_color: z.string().optional(),
        roles: z.array(z.enum(['admin', 'producer', 'camera_crew', 'editor', 'reviewer', 'publisher', 'external_collaborator'])).min(1),
      })
      .safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.flatten() });

    const exists = queryOne(`SELECT id FROM users WHERE LOWER(email) = LOWER(?)`, parsed.data.email);
    if (exists) return reply.code(409).send({ error: 'Email already registered' });

    const id = `usr-${crypto.randomUUID().slice(0, 8)}`;
    withTransaction(() => {
      runSql(
        `INSERT INTO users (id, organisation_id, email, name, password_hash, avatar_color, title)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        id,
        req.authUser!.organisation_id,
        parsed.data.email,
        parsed.data.name,
        hashPassword(parsed.data.password),
        parsed.data.avatar_color || '#38BDF8',
        parsed.data.title || null
      );
      for (const code of parsed.data.roles) {
        const r = queryOne<{ id: string }>(`SELECT id FROM roles WHERE code = ?`, code);
        if (r) runSql(`INSERT OR IGNORE INTO user_roles (user_id, role_id) VALUES (?, ?)`, id, r.id);
      }
    });

    logActivity({
      actorId: req.authUser!.id,
      action: 'user.created',
      entityType: 'user',
      entityId: id,
      summary: `Added team member ${parsed.data.name} (${parsed.data.roles.join(', ')})`,
    });

    return reply.code(201).send({ user: getUserById(id) });
  });

  app.patch('/api/team/users/:id/roles', { preHandler: requireRoles(['admin']) }, async (req, reply) => {
    const { id } = req.params as { id: string };
    const parsed = z
      .object({
        roles: z.array(z.enum(['admin', 'producer', 'camera_crew', 'editor', 'reviewer', 'publisher', 'external_collaborator'])).min(1),
        is_active: z.boolean().optional(),
      })
      .safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.flatten() });

    const target = queryOne(`SELECT id, name FROM users WHERE id = ?`, id) as { id: string; name: string } | undefined;
    if (!target) return reply.code(404).send({ error: 'User not found' });

    withTransaction(() => {
      runSql(`DELETE FROM user_roles WHERE user_id = ?`, id);
      for (const code of parsed.data.roles) {
        const r = queryOne<{ id: string }>(`SELECT id FROM roles WHERE code = ?`, code);
        if (r) runSql(`INSERT INTO user_roles (user_id, role_id) VALUES (?, ?)`, id, r.id);
      }
      if (parsed.data.is_active !== undefined) {
        runSql(`UPDATE users SET is_active = ? WHERE id = ?`, parsed.data.is_active ? 1 : 0, id);
      }
    });

    logActivity({
      actorId: req.authUser!.id,
      action: 'user.roles_updated',
      entityType: 'user',
      entityId: id,
      summary: `Updated roles for ${target.name}: ${parsed.data.roles.join(', ')}`,
    });

    return { user: getUserById(id) };
  });

  // Notifications
  app.get('/api/notifications', { preHandler: requireAuth }, async (req) => {
    const rows = queryAll(
      `SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 60`,
      req.authUser!.id
    );
    const unread = queryOne<{ c: number }>(
      `SELECT COUNT(*) as c FROM notifications WHERE user_id = ? AND is_read = 0`,
      req.authUser!.id
    )?.c || 0;
    return { notifications: rows, unreadCount: unread };
  });

  app.post('/api/notifications/:id/read', { preHandler: requireAuth }, async (req) => {
    const { id } = req.params as { id: string };
    runSql(`UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?`, id, req.authUser!.id);
    return { ok: true };
  });

  app.post('/api/notifications/read-all', { preHandler: requireAuth }, async (req) => {
    runSql(`UPDATE notifications SET is_read = 1 WHERE user_id = ?`, req.authUser!.id);
    return { ok: true };
  });

  // Settings & Audit Logs
  app.get('/api/settings', { preHandler: requireAuth }, async (req) => {
    const org = queryOne<{ id: string; name: string; nas_folder_template_json: string; settings_json: string }>(
      `SELECT id, name, nas_folder_template_json, settings_json FROM organisations WHERE id = ?`,
      req.authUser!.organisation_id
    );
    const storageLocations = queryAll(`SELECT * FROM storage_locations ORDER BY created_at ASC`);
    const captionPresets = queryAll(`SELECT * FROM caption_presets ORDER BY name ASC`);
    const brandingPresets = queryAll(`SELECT * FROM branding_presets ORDER BY name ASC`);
    const aiUsage = queryOne<{ total_calls: number; total_cost_usd: number }>(
      `SELECT COUNT(*) as total_calls, COALESCE(SUM(estimated_cost_usd), 0) as total_cost_usd FROM ai_usage_logs`
    );
    const recentAudit = req.authUser!.roles.includes('admin') || req.authUser!.roles.includes('producer')
      ? queryAll(
          `SELECT a.*, u.name as actor_name FROM activity_logs a
           LEFT JOIN users u ON u.id = a.actor_id
           ORDER BY a.created_at DESC LIMIT 50`
        )
      : [];

    return {
      organisation: org
        ? {
            id: org.id,
            name: org.name,
            nasFolderTemplate: JSON.parse(org.nas_folder_template_json || '[]'),
            settings: JSON.parse(org.settings_json || '{}'),
          }
        : null,
      runtime: {
        databaseEngine: config.databaseEngine,
        nasRootPath: config.nasRootPath,
        aiProvider: config.aiProvider,
        whisperEngine: config.whisperEngine,
      },
      storageLocations,
      captionPresets,
      brandingPresets,
      aiUsage,
      recentAudit,
    };
  });

  app.patch('/api/settings', { preHandler: requireRoles(['admin']) }, async (req, reply) => {
    const parsed = z
      .object({
        nasFolderTemplate: z.array(z.string().min(1)).optional(),
        settings: z.record(z.unknown()).optional(),
      })
      .safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.flatten() });

    const org = queryOne<{ nas_folder_template_json: string; settings_json: string }>(
      `SELECT nas_folder_template_json, settings_json FROM organisations WHERE id = ?`,
      req.authUser!.organisation_id
    )!;
    const nextTemplate = parsed.data.nasFolderTemplate
      ? JSON.stringify(parsed.data.nasFolderTemplate)
      : org.nas_folder_template_json;
    const nextSettings = parsed.data.settings
      ? JSON.stringify({ ...JSON.parse(org.settings_json || '{}'), ...parsed.data.settings })
      : org.settings_json;

    runSql(
      `UPDATE organisations SET nas_folder_template_json = ?, settings_json = ? WHERE id = ?`,
      nextTemplate,
      nextSettings,
      req.authUser!.organisation_id
    );

    logActivity({
      actorId: req.authUser!.id,
      action: 'settings.updated',
      entityType: 'organisation',
      entityId: req.authUser!.organisation_id,
      summary: 'Updated studio settings / NAS template configuration',
    });

    return { ok: true };
  });
}
