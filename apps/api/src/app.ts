import fs from 'node:fs';
import path from 'node:path';
import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import cors from '@fastify/cors';
import multipart from '@fastify/multipart';
import fastifyStatic from '@fastify/static';
import { config, ensureRuntimeDirs } from './config.js';
import { applyMigrations } from './db/connection.js';
import { authRoutes } from './routes/auth.js';
import { productionRoutes } from './routes/production.js';
import { mediaRoutes } from './routes/media.js';
import { reviewRoutes } from './routes/review.js';
import { clipsAndJobsRoutes } from './routes/clips.js';
import { publishingAndAnalyticsRoutes } from './routes/publishing.js';
import { integrationsAndUndoRoutes } from './routes/integrations.js';

export async function buildApp(opts?: { dbPath?: string; logger?: boolean }) {
  ensureRuntimeDirs();
  applyMigrations(opts?.dbPath);

  const app = Fastify({
    logger: opts?.logger ?? false,
    bodyLimit: 10 * 1024 * 1024,
  });

  await app.register(cors, {
    origin: true,
    credentials: true,
  });
  await app.register(cookie, {
    secret: config.sessionSecret,
  });
  await app.register(multipart, {
    limits: {
      fileSize: 2 * 1024 * 1024 * 1024, // 2 GB direct upload ceiling (larger raw cards indexed via NAS!)
      files: 5,
    },
  });

  app.get('/api/health', async () => ({
    status: 'ok',
    service: 'bang-on-post-production-api',
    databaseEngine: config.databaseEngine,
    timestamp: new Date().toISOString(),
  }));

  await app.register(authRoutes);
  await app.register(productionRoutes);
  await app.register(mediaRoutes);
  await app.register(reviewRoutes);
  await app.register(clipsAndJobsRoutes);
  await app.register(publishingAndAnalyticsRoutes);
  await app.register(integrationsAndUndoRoutes);

  // Serve built web app if present
  const webDist = path.resolve(config.repoRoot, 'apps/web/dist');
  if (fs.existsSync(webDist)) {
    await app.register(fastifyStatic, {
      root: webDist,
      prefix: '/',
      wildcard: false,
    });
    app.setNotFoundHandler((req, reply) => {
      if (req.url.startsWith('/api/')) {
        return reply.code(404).send({ error: 'API route not found' });
      }
      return reply.sendFile('index.html');
    });
  }

  return app;
}
