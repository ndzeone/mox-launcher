import type { FastifyReply, FastifyRequest } from 'fastify';
import type { AppConfig } from '../config.js';
import type { DbClient } from '../db/pool.js';
import { verifyAccessToken } from './jwt.js';

export interface AuthContext {
  userId: string;
  sessionId: string;
}

declare module 'fastify' {
  interface FastifyRequest {
    auth?: AuthContext;
  }
}

export function createAuthGuard(db: DbClient, config: AppConfig) {
  return async function requireAuth(
    request: FastifyRequest,
    reply: FastifyReply
  ) {
    const header = request.headers.authorization;
    if (!header || !header.startsWith('Bearer ')) {
      return reply.code(401).send({ error: 'Требуется авторизация NDZE ID.' });
    }
    const token = header.slice('Bearer '.length).trim();
    const payload = verifyAccessToken(token, config);
    if (!payload) {
      return reply.code(401).send({ error: 'Сессия недействительна или истекла.' });
    }

    const sessionRes = await db.query<{ id: string; revoked_at: Date | null }>(
      'SELECT id, revoked_at FROM device_sessions WHERE id = $1 AND user_id = $2',
      [payload.sid, payload.sub]
    );
    const session = sessionRes.rows[0];
    if (!session || session.revoked_at) {
      return reply.code(401).send({ error: 'Сессия устройства была завершена.' });
    }

    await db.query(
      'UPDATE device_sessions SET last_active_at = NOW() WHERE id = $1',
      [session.id]
    );

    request.auth = {
      userId: payload.sub,
      sessionId: payload.sid,
    };
  };
}
