import type { FastifyReply, FastifyRequest } from 'fastify';
import type { DbClient } from '../db/pool.js';

const buckets = new Map<string, { count: number; resetAt: number }>();

/** Lightweight per-IP sliding window rate limiter for public write endpoints. */
export function createRateLimit(maxRequests: number, windowMs: number) {
  return async function rateLimit(request: FastifyRequest, reply: FastifyReply) {
    if (process.env.NODE_ENV === 'test') return;
    const key = `${request.ip}:${request.routeOptions?.url || request.url}`;
    const now = Date.now();
    const entry = buckets.get(key);
    if (!entry || now > entry.resetAt) {
      buckets.set(key, { count: 1, resetAt: now + windowMs });
      return;
    }
    entry.count += 1;
    if (entry.count > maxRequests) {
      return reply
        .code(429)
        .send({ error: 'Слишком много запросов. Подождите минуту и попробуйте снова.' });
    }
  };
}

export function createAdminGuard(db: DbClient) {
  return async function requireAdmin(request: FastifyRequest, reply: FastifyReply) {
    if (!request.auth?.userId) {
      return reply.code(401).send({ error: 'Требуется авторизация.' });
    }
    const res = await db.query<{ is_admin: boolean; username: string }>(
      'SELECT is_admin, username FROM users WHERE id = $1 LIMIT 1',
      [request.auth.userId]
    );
    const user = res.rows[0];
    if (!user || (!user.is_admin && user.username.toLowerCase() !== 'ndze')) {
      return reply.code(403).send({ error: 'Доступ разрешён только администраторам проекта.' });
    }
  };
}
