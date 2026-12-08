import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppConfig } from '../config.js';
import type { DbClient } from '../db/pool.js';
import { createAuthGuard } from '../lib/authGuard.js';

const syncedInstanceSchema = z.object({
  id: z.string().min(1).max(80),
  name: z.string().min(1).max(80),
  gameVersion: z.string().min(1).max(40),
  loader: z.enum(['vanilla', 'fabric', 'forge', 'neoforge']),
  loaderVersion: z.string().max(64).nullable().optional(),
  selectedAccountId: z.string().max(80).nullable().optional(),
  ramMb: z.number().int().min(512).max(65536).optional(),
  windowWidth: z.number().int().min(320).max(7680).optional(),
  windowHeight: z.number().int().min(240).max(4320).optional(),
  lastPlayedAt: z.string().nullable().optional(),
});

const syncedServerSchema = z.object({
  id: z.string().min(1).max(80),
  name: z.string().min(1).max(80),
  address: z.string().min(1).max(200),
  preferredInstanceId: z.string().max(80).nullable().optional(),
});

const syncPayloadSchema = z.object({
  instances: z.array(syncedInstanceSchema).max(200),
  favoriteServers: z.array(syncedServerSchema).max(200),
  preferences: z.record(z.unknown()).default({}),
});

export function registerSyncRoutes(
  app: FastifyInstance,
  db: DbClient,
  config: AppConfig
) {
  const requireAuth = createAuthGuard(db, config);

  app.get(
    '/api/v1/me/sync',
    { preHandler: requireAuth },
    async (request, reply) => {
      const res = await db.query<{
        instances_json: unknown;
        favorite_servers_json: unknown;
        preferences_json: unknown;
        updated_at: Date;
      }>(
        'SELECT instances_json, favorite_servers_json, preferences_json, updated_at FROM sync_state WHERE user_id = $1',
        [request.auth!.userId]
      );

      const row = res.rows[0];
      if (!row) {
        return reply.send({
          instances: [],
          favoriteServers: [],
          preferences: {},
          updatedAt: null,
        });
      }

      return reply.send({
        instances: row.instances_json ?? [],
        favoriteServers: row.favorite_servers_json ?? [],
        preferences: row.preferences_json ?? {},
        updatedAt: row.updated_at,
      });
    }
  );

  app.put(
    '/api/v1/me/sync',
    { preHandler: requireAuth },
    async (request, reply) => {
      const parsed = syncPayloadSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply
          .code(400)
          .send({ error: parsed.error.issues[0]?.message ?? 'Некорректные данные синхронизации.' });
      }

      const { instances, favoriteServers, preferences } = parsed.data;
      // Never allow local paths, tokens, or secrets inside synced metadata
      const sanitizedPreferences: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(preferences)) {
        const lower = k.toLowerCase();
        if (
          lower.includes('token') ||
          lower.includes('secret') ||
          lower.includes('password') ||
          lower.includes('path')
        ) {
          continue;
        }
        sanitizedPreferences[k] = v;
      }

      const res = await db.query<{ updated_at: Date }>(
        `INSERT INTO sync_state (user_id, instances_json, favorite_servers_json, preferences_json, updated_at)
         VALUES ($1, $2::jsonb, $3::jsonb, $4::jsonb, NOW())
         ON CONFLICT (user_id)
         DO UPDATE SET
           instances_json = EXCLUDED.instances_json,
           favorite_servers_json = EXCLUDED.favorite_servers_json,
           preferences_json = EXCLUDED.preferences_json,
           updated_at = NOW()
         RETURNING updated_at`,
        [
          request.auth!.userId,
          JSON.stringify(instances),
          JSON.stringify(favoriteServers),
          JSON.stringify(sanitizedPreferences),
        ]
      );

      return reply.send({
        ok: true,
        updatedAt: res.rows[0]?.updated_at ?? new Date(),
      });
    }
  );
}
