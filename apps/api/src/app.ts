import fs from 'node:fs/promises';
import cors from '@fastify/cors';
import multipart from '@fastify/multipart';
import fastifyStatic from '@fastify/static';
import Fastify from 'fastify';
import type { AppConfig } from './config.js';
import type { DbClient } from './db/pool.js';
import { MAX_AVATAR_BYTES } from './lib/avatar.js';
import { registerAccountRoutes } from './routes/accounts.js';
import { registerApplicationRoutes } from './routes/applications.js';
import { registerAuthRoutes } from './routes/auth.js';
import { registerCommunityAdminRoutes } from './routes/communityAdmin.js';
import { registerPaymentRoutes } from './routes/payments.js';
import { registerProfileRoutes } from './routes/profile.js';
import { registerPublicRoutes } from './routes/public.js';
import { registerSessionRoutes } from './routes/sessions.js';
import { registerSyncRoutes } from './routes/sync.js';

export async function buildApp(db: DbClient, config: AppConfig) {
  await fs.mkdir(config.avatarStorageDir, { recursive: true });

  const app = Fastify({
    logger: process.env.NODE_ENV !== 'test',
  });

  await app.register(cors, {
    origin: config.corsOrigin === '*' ? true : config.corsOrigin.split(','),
    credentials: true,
  });

  await app.register(multipart, {
    limits: {
      files: 1,
      fileSize: MAX_AVATAR_BYTES + 1024 * 64,
    },
  });

  await app.register(fastifyStatic, {
    root: config.avatarStorageDir,
    prefix: '/avatars/',
    decorateReply: false,
  });

  app.get('/health', async () => ({ status: 'ok', service: 'ndze-id-api' }));

  registerAuthRoutes(app, db, config);
  registerProfileRoutes(app, db, config);
  registerSessionRoutes(app, db, config);
  registerAccountRoutes(app, db, config);
  registerSyncRoutes(app, db, config);
  registerPublicRoutes(app, db, config);
  registerApplicationRoutes(app, db, config);
  registerPaymentRoutes(app, db, config);
  registerCommunityAdminRoutes(app, db, config);

  return app;
}
