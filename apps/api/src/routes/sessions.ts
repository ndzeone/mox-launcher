import type { FastifyInstance } from 'fastify';
import type { AppConfig } from '../config.js';
import type { DbClient } from '../db/pool.js';
import { createAuthGuard } from '../lib/authGuard.js';

export function registerSessionRoutes(
  app: FastifyInstance,
  db: DbClient,
  config: AppConfig
) {
  const requireAuth = createAuthGuard(db, config);

  app.get(
    '/api/v1/me/sessions',
    { preHandler: requireAuth },
    async (request, reply) => {
      const res = await db.query<{
        id: string;
        device_id: string;
        device_name: string;
        platform: string;
        ip_address: string | null;
        last_active_at: Date;
        created_at: Date;
      }>(
        `SELECT id, device_id, device_name, platform, ip_address, last_active_at, created_at
         FROM device_sessions
         WHERE user_id = $1 AND revoked_at IS NULL
         ORDER BY last_active_at DESC`,
        [request.auth!.userId]
      );

      return reply.send({
        sessions: res.rows.map((s) => ({
          id: s.id,
          deviceId: s.device_id,
          deviceName: s.device_name,
          platform: s.platform,
          ipAddress: s.ip_address,
          lastActiveAt: s.last_active_at,
          createdAt: s.created_at,
          isCurrent: s.id === request.auth!.sessionId,
        })),
      });
    }
  );

  app.delete<{ Params: { id: string } }>(
    '/api/v1/me/sessions/:id',
    { preHandler: requireAuth },
    async (request, reply) => {
      const targetId = request.params.id;
      const res = await db.query(
        `UPDATE device_sessions
         SET revoked_at = NOW()
         WHERE id = $1 AND user_id = $2 AND revoked_at IS NULL`,
        [targetId, request.auth!.userId]
      );

      if ((res.rowCount ?? 0) === 0) {
        return reply.code(404).send({ error: 'Сессия не найдена.' });
      }

      return reply.send({ ok: true, revokedSessionId: targetId });
    }
  );
}
