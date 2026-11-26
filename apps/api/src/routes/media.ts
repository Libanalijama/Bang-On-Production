import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { queryAll, queryOne, runSql, withTransaction } from '../db/connection.js';
import {
  canUserAccessEpisode,
  hasAnyRole,
  requireAuth,
  requireRoles,
  resolveAuthUser,
  resolveSafeStoragePath,
  resolveShareSession,
} from '../lib/auth.js';
import { logActivity, notifyRoleUsers } from '../lib/events.js';
import { evaluateAchievements } from '../lib/gamification.js';
import { syncEditorTaskForEpisode } from '../lib/tasks.js';
import { config } from '../config.js';

function probeMediaFile(absPath: string) {
  const stat = fs.statSync(absPath);
  const hash = crypto.createHash('sha256');
  const fd = fs.openSync(absPath, 'r');
  try {
    const buf = Buffer.alloc(1024 * 1024);
    let read = 0;
    while ((read = fs.readSync(fd, buf, 0, buf.length, null)) > 0) {
      hash.update(buf.subarray(0, read));
    }
  } finally {
    fs.closeSync(fd);
  }
  const sha256 = hash.digest('hex');

  let duration: number | null = null;
  let width: number | null = null;
  let height: number | null = null;
  let fps: number | null = null;
  let codec: string | null = null;

  try {
    const out = execFileSync(
      'ffprobe',
      ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', absPath],
      { encoding: 'utf8', timeout: 15000 }
    );
    const data = JSON.parse(out) as {
      format?: { duration?: string };
      streams?: Array<{
        codec_type?: string;
        codec_name?: string;
        width?: number;
        height?: number;
        r_frame_rate?: string;
      }>;
    };
    if (data.format?.duration) duration = Number(data.format.duration);
    const vStream = data.streams?.find((s) => s.codec_type === 'video');
    const aStream = data.streams?.find((s) => s.codec_type === 'audio');
    if (vStream) {
      width = vStream.width ?? null;
      height = vStream.height ?? null;
      codec = vStream.codec_name ?? null;
      if (vStream.r_frame_rate && vStream.r_frame_rate.includes('/')) {
        const [n, d] = vStream.r_frame_rate.split('/').map(Number);
        if (d > 0) fps = Number((n / d).toFixed(3));
      }
    } else if (aStream) {
      codec = aStream.codec_name ?? null;
    }
  } catch {
    // Non-video/audio file (graphics, project file, thumbnail) — probe metadata remains null
  }

  return { fileSizeBytes: stat.size, sha256, duration, width, height, fps, codec };
}

function guessMime(fileName: string): string {
  const ext = path.extname(fileName).toLowerCase();
  const map: Record<string, string> = {
    '.mp4': 'video/mp4',
    '.mov': 'video/quicktime',
    '.m4v': 'video/mp4',
    '.webm': 'video/webm',
    '.mkv': 'video/x-matroska',
    '.wav': 'audio/wav',
    '.mp3': 'audio/mpeg',
    '.aac': 'audio/aac',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.webp': 'image/webp',
    '.srt': 'text/plain',
    '.vtt': 'text/vtt',
    '.prproj': 'application/octet-stream',
  };
  return map[ext] || 'application/octet-stream';
}

export async function mediaRoutes(app: FastifyInstance) {
  // Storage Locations
  app.get('/api/storage-locations', { preHandler: requireAuth }, async () => {
    const locations = queryAll(`SELECT * FROM storage_locations ORDER BY created_at ASC`);
    return { storageLocations: locations };
  });

  app.post('/api/storage-locations', { preHandler: requireRoles(['admin']) }, async (req, reply) => {
    const parsed = z
      .object({
        name: z.string().min(2),
        kind: z.enum(['nas_smb', 'local_disk', 's3_proxy']),
        root_path: z.string().min(1),
      })
      .safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.flatten() });

    const id = `stor-${crypto.randomUUID().slice(0, 8)}`;
    runSql(
      `INSERT INTO storage_locations (id, organisation_id, name, kind, root_path, is_online, last_seen_at)
       VALUES (?, ?, ?, ?, ?, 1, strftime('%Y-%m-%dT%H:%M:%fZ','now'))`,
      id,
      req.authUser!.organisation_id,
      parsed.data.name,
      parsed.data.kind,
      parsed.data.root_path
    );
    return reply.code(201).send({ id });
  });

  // Create/ensure NAS episode folder tree on disk (safe, never deletes anything!)
  app.post('/api/episodes/:id/nas-folders', { preHandler: requireRoles(['admin', 'producer', 'camera_crew']) }, async (req, reply) => {
    const { id } = req.params as { id: string };
    const ep = queryOne<{ id: string; code: string; nas_folder_path: string | null }>(
      `SELECT id, code, nas_folder_path FROM episodes WHERE id = ?`,
      id
    );
    if (!ep) return reply.code(404).send({ error: 'Episode not found' });

    const org = queryOne<{ nas_folder_template_json: string }>(
      `SELECT nas_folder_template_json FROM organisations WHERE id = ?`,
      req.authUser!.organisation_id
    );
    const folders: string[] = JSON.parse(org?.nas_folder_template_json || '[]');
    const storage = queryOne<{ id: string; root_path: string }>(`SELECT id, root_path FROM storage_locations ORDER BY created_at ASC LIMIT 1`);
    const rootPath = storage?.root_path || config.nasRootPath;
    const relEpRoot = ep.nas_folder_path || `Bang On/Episodes/${ep.code}`;
    const absEpRoot = resolveSafeStoragePath(rootPath, relEpRoot);

    const created: string[] = [];
    fs.mkdirSync(absEpRoot, { recursive: true });
    for (const sub of folders) {
      const subPath = resolveSafeStoragePath(absEpRoot, sub);
      fs.mkdirSync(subPath, { recursive: true });
      created.push(path.join(relEpRoot, sub));
    }

    logActivity({
      actorId: req.authUser!.id,
      action: 'nas.folders_created',
      entityType: 'episode',
      entityId: id,
      episodeId: id,
      summary: `Created ${created.length} NAS folders for ${ep.code}`,
    });

    return { ok: true, rootPath, episodeFolder: relEpRoot, folders: created };
  });

  // Footage Handover workflow
  app.post('/api/episodes/:id/handover', { preHandler: requireRoles(['admin', 'producer', 'camera_crew']) }, async (req, reply) => {
    const { id } = req.params as { id: string };
    const ep = queryOne<{ id: string; code: string; title: string; nas_folder_path: string | null }>(
      `SELECT id, code, title, nas_folder_path FROM episodes WHERE id = ?`,
      id
    );
    if (!ep) return reply.code(404).send({ error: 'Episode not found' });

    const parsed = z
      .object({
        storage_location_id: z.string().default('stor-nas-primary'),
        nas_folder_path: z.string().optional(),
        camera_count: z.number().int().min(0).default(1),
        audio_track_count: z.number().int().min(0).default(1),
        production_notes: z.string().default(''),
        missing_items_notes: z.string().default(''),
        has_missing_items: z.boolean().default(false),
        confirm_handover: z.boolean().default(false),
      })
      .safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.flatten() });

    // IMPORTANT RULE: Do not mark a handover complete simply because a folder path has been entered!
    const existingMediaCount =
      queryOne<{ c: number }>(
        `SELECT COUNT(*) as c FROM media_assets WHERE episode_id = ? AND asset_role IN ('raw_camera','audio','screen_recording','graphics')`,
        id
      )?.c || 0;

    if (parsed.data.confirm_handover && existingMediaCount === 0) {
      return reply.code(400).send({
        error: 'Cannot confirm handover completion without at least one indexed or uploaded media asset. Register or upload files first.',
      });
    }

    const status = parsed.data.has_missing_items
      ? 'missing_items'
      : parsed.data.confirm_handover
        ? 'completed'
        : 'in_progress';

    const existing = queryOne<{ id: string }>(`SELECT id FROM footage_handovers WHERE episode_id = ? ORDER BY created_at DESC LIMIT 1`, id);
    const handoverId = existing?.id || `ho-${crypto.randomUUID().slice(0, 8)}`;
    const folderPath = parsed.data.nas_folder_path || ep.nas_folder_path || `Bang On/Episodes/${ep.code}`;

    withTransaction(() => {
      if (existing) {
        runSql(
          `UPDATE footage_handovers
           SET status = ?, storage_location_id = ?, nas_folder_path = ?, camera_count = ?, audio_track_count = ?,
               production_notes = ?, missing_items_notes = ?, confirmed_at = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
           WHERE id = ?`,
          status,
          parsed.data.storage_location_id,
          folderPath,
          parsed.data.camera_count,
          parsed.data.audio_track_count,
          parsed.data.production_notes,
          parsed.data.missing_items_notes,
          parsed.data.confirm_handover ? new Date().toISOString() : null,
          handoverId
        );
      } else {
        runSql(
          `INSERT INTO footage_handovers (id, episode_id, submitted_by_id, status, storage_location_id, nas_folder_path, camera_count, audio_track_count, production_notes, missing_items_notes, confirmed_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          handoverId,
          id,
          req.authUser!.id,
          status,
          parsed.data.storage_location_id,
          folderPath,
          parsed.data.camera_count,
          parsed.data.audio_track_count,
          parsed.data.production_notes,
          parsed.data.missing_items_notes,
          parsed.data.confirm_handover ? new Date().toISOString() : null
        );
      }
      runSql(`UPDATE episodes SET nas_folder_path = ? WHERE id = ?`, folderPath, id);
      if (status === 'completed') {
        runSql(
          `UPDATE episodes SET status = CASE WHEN assigned_editor_id IS NOT NULL THEN 'assigned' ELSE 'footage_received' END, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
           WHERE id = ? AND status = 'footage_pending'`,
          id
        );
      }
    });

    if (status === 'completed') {
      syncEditorTaskForEpisode(id, { actorId: req.authUser!.id, notifyIfNewFootage: true });
      notifyRoleUsers(['producer', 'admin'], {
        eventType: 'footage.handover_completed',
        title: `Footage handover submitted for ${ep.code}`,
        body: `${existingMediaCount} media asset(s) handed over by ${req.authUser!.name}. Ready for SHA-256 verification.`,
        linkPath: `/episodes/${id}?tab=handover`,
        entityType: 'footage_handover',
        entityId: handoverId,
        excludeUserId: req.authUser!.id,
      });
    } else if (status === 'missing_items') {
      notifyRoleUsers(['producer', 'admin'], {
        eventType: 'footage.missing_items',
        title: `Missing footage reported on ${ep.code}`,
        body: parsed.data.missing_items_notes || 'Camera crew flagged missing assets during handover.',
        linkPath: `/episodes/${id}?tab=handover`,
        entityType: 'footage_handover',
        entityId: handoverId,
      });
    }

    logActivity({
      actorId: req.authUser!.id,
      action: 'handover.saved',
      entityType: 'footage_handover',
      entityId: handoverId,
      episodeId: id,
      summary: `Footage handover for ${ep.code} updated (${status}, ${existingMediaCount} files)`,
    });

    return { id: handoverId, status, mediaCount: existingMediaCount };
  });

  // Verify handover checksums on disk (real SHA-256 + existence check!)
  app.post('/api/episodes/:id/handover/verify', { preHandler: requireRoles(['admin', 'producer', 'camera_crew']) }, async (req, reply) => {
    const { id } = req.params as { id: string };
    const handover = queryOne<{ id: string; status: string }>(
      `SELECT id, status FROM footage_handovers WHERE episode_id = ? ORDER BY created_at DESC LIMIT 1`,
      id
    );
    if (!handover) return reply.code(404).send({ error: 'No footage handover found for this episode' });

    const assets = queryAll<{
      id: string;
      file_name: string;
      relative_path: string;
      storage_location_id: string | null;
    }>(
      `SELECT id, file_name, relative_path, storage_location_id FROM media_assets
       WHERE episode_id = ? AND asset_role IN ('raw_camera','audio','screen_recording','graphics')`,
      id
    );
    if (assets.length === 0) {
      return reply.code(400).send({ error: 'No raw media assets registered to verify' });
    }

    const missing: string[] = [];
    const verifiedIds: string[] = [];
    for (const a of assets) {
      const stor = queryOne<{ root_path: string }>(`SELECT root_path FROM storage_locations WHERE id = ?`, a.storage_location_id || 'stor-nas-primary');
      const root = stor?.root_path || config.nasRootPath;
      const abs = resolveSafeStoragePath(root, a.relative_path);
      if (!fs.existsSync(abs)) {
        missing.push(a.file_name);
        runSql(`UPDATE media_assets SET transfer_status = 'failed', verification_status = 'unverified' WHERE id = ?`, a.id);
        continue;
      }
      const meta = probeMediaFile(abs);
      runSql(
        `UPDATE media_assets
         SET file_size_bytes = ?, sha256_checksum = ?, duration_seconds = ?, width = ?, height = ?, fps = ?, codec = ?,
             transfer_status = 'received', verification_status = CASE WHEN backup_verified_at IS NOT NULL THEN 'backed_up' ELSE 'verified' END
         WHERE id = ?`,
        meta.fileSizeBytes,
        meta.sha256,
        meta.duration,
        meta.width,
        meta.height,
        meta.fps,
        meta.codec,
        a.id
      );
      verifiedIds.push(a.id);
    }

    if (missing.length > 0) {
      runSql(
        `UPDATE footage_handovers SET status = 'missing_items', missing_items_notes = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`,
        `Missing files on storage: ${missing.join(', ')}`,
        handover.id
      );
      return reply.code(422).send({
        error: 'Verification failed: missing files on storage',
        missingFiles: missing,
        verifiedCount: verifiedIds.length,
      });
    }

    runSql(
      `UPDATE footage_handovers SET status = 'verified', verified_by_id = ?, verified_at = strftime('%Y-%m-%dT%H:%M:%fZ','now'), updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`,
      req.authUser!.id,
      handover.id
    );
    runSql(
      `UPDATE episodes SET status = CASE WHEN assigned_editor_id IS NOT NULL THEN 'assigned' ELSE 'awaiting_assignment' END, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
       WHERE id = ? AND status IN ('footage_pending','footage_received')`,
      id
    );
    runSql(
      `UPDATE tasks SET status = 'done', completed_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
       WHERE episode_id = ? AND task_type = 'ingest' AND status != 'done'`,
      id
    );
    syncEditorTaskForEpisode(id, { actorId: req.authUser!.id, notifyIfNewFootage: true });

    const unlocked = evaluateAchievements(req.authUser!.organisation_id, req.authUser!.id);
    logActivity({
      actorId: req.authUser!.id,
      action: 'handover.verified',
      entityType: 'footage_handover',
      entityId: handover.id,
      episodeId: id,
      summary: `SHA-256 verified ${verifiedIds.length} footage asset(s) for handover`,
    });

    return { ok: true, status: 'verified', verifiedCount: verifiedIds.length, newlyUnlockedAchievements: unlocked };
  });

  // Media Library search & list
  app.get('/api/media', { preHandler: requireAuth }, async (req) => {
    const q = req.query as { episodeId?: string; showId?: string; role?: string; verification?: string; search?: string };
    const user = req.authUser!;
    const conds: string[] = [];
    const params: string[] = [];

    if (q.episodeId) {
      conds.push(`m.episode_id = ?`);
      params.push(q.episodeId);
    }
    if (q.showId) {
      conds.push(`e.show_id = ?`);
      params.push(q.showId);
    }
    if (q.role) {
      conds.push(`m.asset_role = ?`);
      params.push(q.role);
    }
    if (q.verification) {
      conds.push(`m.verification_status = ?`);
      params.push(q.verification);
    }
    if (q.search) {
      conds.push(`(LOWER(m.file_name) LIKE LOWER(?) OR LOWER(m.relative_path) LIKE LOWER(?) OR LOWER(e.code) LIKE LOWER(?))`);
      params.push(`%${q.search}%`, `%${q.search}%`, `%${q.search}%`);
    }

    if (!hasAnyRole(user, ['admin', 'producer', 'camera_crew', 'publisher', 'reviewer'])) {
      if (user.roles.includes('editor')) {
        conds.push(`(e.assigned_editor_id = ? OR EXISTS (SELECT 1 FROM deliverables d WHERE d.episode_id = e.id AND d.assigned_editor_id = ?))`);
        params.push(user.id, user.id);
      } else {
        return { media: [] };
      }
    }

    const where = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
    const media = queryAll(
      `SELECT m.*, e.code as episode_code, e.title as episode_title, s.title as show_title, s.brand_color,
              sl.name as storage_name
       FROM media_assets m
       JOIN episodes e ON e.id = m.episode_id
       JOIN shows s ON s.id = e.show_id
       LEFT JOIN storage_locations sl ON sl.id = m.storage_location_id
       ${where}
       ORDER BY m.created_at DESC LIMIT 200`,
      ...params
    );
    return { media };
  });

  // Register an existing file on the NAS / local storage (probes via ffprobe + computes SHA-256!)
  app.post('/api/media/register', { preHandler: requireRoles(['admin', 'producer', 'camera_crew', 'editor']) }, async (req, reply) => {
    const parsed = z
      .object({
        episode_id: z.string().min(1),
        storage_location_id: z.string().default('stor-nas-primary'),
        relative_path: z.string().min(1),
        asset_role: z.enum([
          'raw_camera',
          'audio',
          'screen_recording',
          'graphics',
          'project_file',
          'review_proxy',
          'master_export',
          'clip_export',
          'thumbnail',
          'transcript',
          'attachment',
        ]),
        camera_source: z.string().optional(),
        queue_proxy: z.boolean().default(false),
      })
      .safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.flatten() });
    if (!canUserAccessEpisode(req.authUser!, parsed.data.episode_id)) {
      return reply.code(403).send({ error: 'Access denied to this episode' });
    }

    const stor = queryOne<{ root_path: string }>(`SELECT root_path FROM storage_locations WHERE id = ?`, parsed.data.storage_location_id);
    const rootPath = stor?.root_path || config.nasRootPath;
    let absPath: string;
    try {
      absPath = resolveSafeStoragePath(rootPath, parsed.data.relative_path);
    } catch {
      return reply.code(400).send({ error: 'Invalid storage path (path traversal rejected)' });
    }

    if (!fs.existsSync(absPath)) {
      return reply.code(404).send({ error: `Media file not found on storage at ${parsed.data.relative_path}` });
    }

    const fileName = path.basename(absPath);
    const meta = probeMediaFile(absPath);
    const handover = queryOne<{ id: string }>(`SELECT id FROM footage_handovers WHERE episode_id = ? ORDER BY created_at DESC LIMIT 1`, parsed.data.episode_id);
    const id = `med-${crypto.randomUUID().slice(0, 8)}`;

    runSql(
      `INSERT INTO media_assets (id, episode_id, handover_id, storage_location_id, asset_role, file_name, relative_path, file_type, mime_type, file_size_bytes, duration_seconds, width, height, fps, codec, camera_source, transfer_status, verification_status, sha256_checksum)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'received', 'verified', ?)`,
      id,
      parsed.data.episode_id,
      handover?.id || null,
      parsed.data.storage_location_id,
      parsed.data.asset_role,
      fileName,
      parsed.data.relative_path,
      path.extname(fileName).replace('.', '').toLowerCase() || 'bin',
      guessMime(fileName),
      meta.fileSizeBytes,
      meta.duration,
      meta.width,
      meta.height,
      meta.fps,
      meta.codec,
      parsed.data.camera_source || null,
      meta.sha256
    );

    let proxyJobId: string | null = null;
    if (parsed.data.queue_proxy && meta.width) {
      proxyJobId = `job-${crypto.randomUUID().slice(0, 8)}`;
      runSql(
        `INSERT INTO processing_jobs (id, episode_id, job_type, status, priority, payload_json, created_by_id)
         VALUES (?, ?, 'proxy_transcode', 'queued', 40, ?, ?)`,
        proxyJobId,
        parsed.data.episode_id,
        JSON.stringify({ mediaAssetId: id, sourceAbsPath: absPath, episodeId: parsed.data.episode_id }),
        req.authUser!.id
      );
    }

    if (['raw_camera', 'audio', 'screen_recording', 'graphics'].includes(parsed.data.asset_role)) {
      syncEditorTaskForEpisode(parsed.data.episode_id, { actorId: req.authUser!.id, notifyIfNewFootage: true });
    }

    logActivity({
      actorId: req.authUser!.id,
      action: 'media.registered',
      entityType: 'media_asset',
      entityId: id,
      episodeId: parsed.data.episode_id,
      summary: `Indexed & verified ${fileName} (${parsed.data.asset_role}, ${(meta.fileSizeBytes / 1024 / 1024).toFixed(2)} MB)`,
    });

    const asset = queryOne(`SELECT * FROM media_assets WHERE id = ?`, id);
    return reply.code(201).send({ asset, proxyJobId });
  });

  // Direct multipart upload into episode NAS folder (for smaller cuts, thumbnails, graphics, or dev media)
  app.post('/api/media/upload', { preHandler: requireRoles(['admin', 'producer', 'camera_crew', 'editor']) }, async (req, reply) => {
    const data = await req.file();
    if (!data) return reply.code(400).send({ error: 'No file provided' });

    const fields = data.fields as Record<string, { value?: string } | undefined>;
    const episodeId = fields.episode_id?.value;
    const assetRole = (fields.asset_role?.value || 'raw_camera') as string;
    const cameraSource = fields.camera_source?.value || null;
    if (!episodeId) return reply.code(400).send({ error: 'episode_id field is required' });
    if (!canUserAccessEpisode(req.authUser!, episodeId)) return reply.code(403).send({ error: 'Access denied' });

    const ep = queryOne<{ id: string; code: string; nas_folder_path: string | null }>(
      `SELECT id, code, nas_folder_path FROM episodes WHERE id = ?`,
      episodeId
    );
    if (!ep) return reply.code(404).send({ error: 'Episode not found' });

    const roleFolderMap: Record<string, string> = {
      raw_camera: '01 Raw Footage',
      audio: '02 Audio',
      screen_recording: '01 Raw Footage',
      graphics: '03 Graphics',
      project_file: '04 Editing Projects',
      review_proxy: '05 Review Versions',
      master_export: '06 Final Exports',
      clip_export: '07 Short Form',
      thumbnail: '08 Thumbnails',
      transcript: '09 Transcripts',
      attachment: '03 Graphics',
    };

    const safeName = path.basename(data.filename).replace(/[^a-zA-Z0-9._-]/g, '_');
    const relEpRoot = ep.nas_folder_path || `Bang On/Episodes/${ep.code}`;
    const relFolder = path.join(relEpRoot, roleFolderMap[assetRole] || '01 Raw Footage');
    const relPath = path.join(relFolder, `${Date.now()}_${safeName}`);
    const stor = queryOne<{ id: string; root_path: string }>(`SELECT id, root_path FROM storage_locations ORDER BY created_at ASC LIMIT 1`);
    const rootPath = stor?.root_path || config.nasRootPath;
    const absPath = resolveSafeStoragePath(rootPath, relPath);

    // Automatically ensure the episode NAS folder tree exists on first upload
    const absEpRoot = resolveSafeStoragePath(rootPath, relEpRoot);
    if (!fs.existsSync(absEpRoot)) {
      const org = queryOne<{ nas_folder_template_json: string }>(
        `SELECT nas_folder_template_json FROM organisations WHERE id = ?`,
        req.authUser!.organisation_id
      );
      const templateFolders: string[] = JSON.parse(org?.nas_folder_template_json || '[]');
      fs.mkdirSync(absEpRoot, { recursive: true });
      for (const sub of templateFolders) {
        fs.mkdirSync(resolveSafeStoragePath(absEpRoot, sub), { recursive: true });
      }
    }
    fs.mkdirSync(path.dirname(absPath), { recursive: true });

    await new Promise<void>((resolve, reject) => {
      const ws = fs.createWriteStream(absPath);
      data.file.pipe(ws);
      ws.on('finish', resolve);
      ws.on('error', reject);
      data.file.on('error', reject);
    });

    const meta = probeMediaFile(absPath);
    const handover = queryOne<{ id: string }>(`SELECT id FROM footage_handovers WHERE episode_id = ? ORDER BY created_at DESC LIMIT 1`, episodeId);
    const id = `med-${crypto.randomUUID().slice(0, 8)}`;

    runSql(
      `INSERT INTO media_assets (id, episode_id, handover_id, storage_location_id, asset_role, file_name, relative_path, file_type, mime_type, file_size_bytes, duration_seconds, width, height, fps, codec, camera_source, transfer_status, verification_status, sha256_checksum)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'received', 'verified', ?)`,
      id,
      episodeId,
      handover?.id || null,
      stor?.id || 'stor-nas-primary',
      assetRole,
      safeName,
      relPath,
      path.extname(safeName).replace('.', '').toLowerCase() || 'bin',
      guessMime(safeName),
      meta.fileSizeBytes,
      meta.duration,
      meta.width,
      meta.height,
      meta.fps,
      meta.codec,
      cameraSource,
      meta.sha256
    );

    if (['raw_camera', 'audio', 'screen_recording', 'graphics'].includes(assetRole)) {
      syncEditorTaskForEpisode(episodeId, { actorId: req.authUser!.id, notifyIfNewFootage: true });
    }

    logActivity({
      actorId: req.authUser!.id,
      action: 'media.uploaded',
      entityType: 'media_asset',
      entityId: id,
      episodeId,
      summary: `Uploaded ${safeName} (${assetRole}) to ${ep.code}`,
    });

    return reply.code(201).send({ asset: queryOne(`SELECT * FROM media_assets WHERE id = ?`, id) });
  });

  // Queue proxy generation for a media asset
  app.post('/api/media/:id/proxy', { preHandler: requireRoles(['admin', 'producer', 'camera_crew', 'editor']) }, async (req, reply) => {
    const { id } = req.params as { id: string };
    const asset = queryOne<{ id: string; episode_id: string; relative_path: string; storage_location_id: string | null }>(
      `SELECT id, episode_id, relative_path, storage_location_id FROM media_assets WHERE id = ?`,
      id
    );
    if (!asset) return reply.code(404).send({ error: 'Media asset not found' });
    if (!canUserAccessEpisode(req.authUser!, asset.episode_id)) return reply.code(403).send({ error: 'Access denied' });

    const stor = queryOne<{ root_path: string }>(`SELECT root_path FROM storage_locations WHERE id = ?`, asset.storage_location_id || 'stor-nas-primary');
    const absPath = resolveSafeStoragePath(stor?.root_path || config.nasRootPath, asset.relative_path);
    if (!fs.existsSync(absPath)) {
      return reply.code(404).send({ error: 'Source file is missing on storage; cannot queue proxy' });
    }

    const jobId = `job-${crypto.randomUUID().slice(0, 8)}`;
    runSql(
      `INSERT INTO processing_jobs (id, episode_id, job_type, status, priority, payload_json, created_by_id)
       VALUES (?, ?, 'proxy_transcode', 'queued', 30, ?, ?)`,
      jobId,
      asset.episode_id,
      JSON.stringify({ mediaAssetId: asset.id, sourceAbsPath: absPath, episodeId: asset.episode_id }),
      req.authUser!.id
    );
    return reply.code(202).send({ jobId, status: 'queued' });
  });

  // Mark independent off-NAS backup verified (RAID is NOT a backup!)
  app.patch('/api/media/:id/backup', { preHandler: requireRoles(['admin', 'producer', 'camera_crew']) }, async (req, reply) => {
    const { id } = req.params as { id: string };
    const asset = queryOne<{ id: string; episode_id: string; file_name: string }>(
      `SELECT id, episode_id, file_name FROM media_assets WHERE id = ?`,
      id
    );
    if (!asset) return reply.code(404).send({ error: 'Media asset not found' });

    runSql(
      `UPDATE media_assets SET verification_status = 'backed_up', backup_verified_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`,
      id
    );
    logActivity({
      actorId: req.authUser!.id,
      action: 'media.backup_verified',
      entityType: 'media_asset',
      entityId: id,
      episodeId: asset.episode_id,
      summary: `Verified independent backup for ${asset.file_name}`,
    });
    return { ok: true, verification_status: 'backed_up' };
  });

  // Secure Authenticated HTTP 206 Byte-Range Media Streamer & Download (NEVER public!)
  app.get('/api/media/:id/stream', async (req, reply) => {
    const { id } = req.params as { id: string };
    const q = req.query as { shareToken?: string; preferProxy?: string; download?: string };

    const asset = queryOne<{
      id: string;
      episode_id: string;
      file_name: string;
      relative_path: string;
      mime_type: string | null;
      storage_location_id: string | null;
      proxy_asset_id: string | null;
    }>(`SELECT id, episode_id, file_name, relative_path, mime_type, storage_location_id, proxy_asset_id FROM media_assets WHERE id = ?`, id);
    if (!asset) return reply.code(404).send({ error: 'Media asset not found' });

    const user = resolveAuthUser(req);
    const share = resolveShareSession(q.shareToken);

    if (user) {
      if (!canUserAccessEpisode(user, asset.episode_id)) {
        return reply.code(403).send({ error: 'Forbidden: you do not have access to this episode media' });
      }
    } else if (share) {
      const allowedVersion = queryOne<{ media_asset_id: string | null; proxy_asset_id: string | null }>(
        `SELECT media_asset_id, proxy_asset_id FROM video_versions WHERE id = ?`,
        share.video_version_id
      );
      if (!allowedVersion || (allowedVersion.media_asset_id !== asset.id && allowedVersion.proxy_asset_id !== asset.id)) {
        return reply.code(403).send({ error: 'Share link does not authorise this media asset' });
      }
    } else {
      return reply.code(401).send({ error: 'Authentication or valid expiring share link required' });
    }

    let targetAsset = asset;
    if (q.preferProxy === 'true' && asset.proxy_asset_id) {
      const p = queryOne<typeof asset>(
        `SELECT id, episode_id, file_name, relative_path, mime_type, storage_location_id, proxy_asset_id FROM media_assets WHERE id = ?`,
        asset.proxy_asset_id
      );
      if (p) targetAsset = p;
    }

    const stor = queryOne<{ root_path: string }>(`SELECT root_path FROM storage_locations WHERE id = ?`, targetAsset.storage_location_id || 'stor-nas-primary');
    const rootPath = stor?.root_path || config.nasRootPath;

    let absPath: string;
    try {
      if (path.isAbsolute(targetAsset.relative_path)) {
        // Only permit absolute paths inside known proxy/render/nas directories
        const allowedRoots = [path.resolve(rootPath), path.resolve(config.proxyCacheDir), path.resolve(config.renderOutputDir)];
        const resolved = path.resolve(targetAsset.relative_path);
        if (!allowedRoots.some((r) => resolved.startsWith(r + path.sep))) {
          return reply.code(403).send({ error: 'Media path outside authorised storage roots' });
        }
        absPath = resolved;
      } else {
        absPath = resolveSafeStoragePath(rootPath, targetAsset.relative_path);
      }
    } catch {
      return reply.code(400).send({ error: 'Invalid media path' });
    }

    if (!fs.existsSync(absPath)) {
      return reply.code(404).send({ error: 'Media file missing on storage' });
    }

    const stat = fs.statSync(absPath);
    const fileSize = stat.size;
    const mime = targetAsset.mime_type || guessMime(absPath);
    const range = req.headers.range;

    if (range) {
      const parts = range.replace(/bytes=/, '').split('-');
      const start = parseInt(parts[0], 10);
      const end = parts[1] ? parseInt(parts[1], 10) : Math.min(start + 2 * 1024 * 1024 - 1, fileSize - 1);
      if (isNaN(start) || start >= fileSize || end >= fileSize || start > end) {
        reply.header('Content-Range', `bytes */${fileSize}`);
        return reply.code(416).send();
      }
      const chunkSize = end - start + 1;
      reply.raw.writeHead(206, {
        'Content-Range': `bytes ${start}-${end}/${fileSize}`,
        'Accept-Ranges': 'bytes',
        'Content-Length': chunkSize,
        'Content-Type': mime,
        'Cache-Control': 'private, max-age=60',
      });
      fs.createReadStream(absPath, { start, end }).pipe(reply.raw);
      return reply;
    }

    const safeDownloadName = path.basename(targetAsset.file_name || absPath).replace(/["\r\n]/g, '_');
    const headers: Record<string, string | number> = {
      'Content-Length': fileSize,
      'Content-Type': mime,
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'private, max-age=60',
    };
    if (q.download === '1' || q.download === 'true') {
      headers['Content-Disposition'] = `attachment; filename="${safeDownloadName}"`;
    }
    reply.raw.writeHead(200, headers);
    fs.createReadStream(absPath).pipe(reply.raw);
    return reply;
  });
}
