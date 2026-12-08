import crypto from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppConfig } from '../config.js';
import type { DbClient } from '../db/pool.js';
import { createAuthGuard } from '../lib/authGuard.js';
import {
  hashToken,
  signAccessToken,
  signRefreshToken,
  verifyRefreshToken,
} from '../lib/jwt.js';
import { hashPassword, verifyPassword } from '../lib/password.js';

const registerSchema = z.object({
  email: z.string().trim().email('Укажите корректный адрес почты.').max(200),
  password: z
    .string()
    .min(8, 'Пароль должен содержать минимум 8 символов.')
    .max(128),
  username: z
    .string()
    .trim()
    .regex(
      /^[a-zA-Z0-9_]{3,24}$/,
      'Username: 3–24 символа (латиница, цифры и _).'
    ),
  displayName: z.string().trim().min(1).max(40).optional(),
  deviceId: z.string().trim().min(3).max(120).optional(),
  deviceName: z.string().trim().min(1).max(120).optional(),
  platform: z.string().trim().min(1).max(60).optional(),
});

const loginSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(1).max(128),
  deviceId: z.string().trim().min(3).max(120).optional(),
  deviceName: z.string().trim().min(1).max(120).optional(),
  platform: z.string().trim().min(1).max(60).optional(),
});

const refreshSchema = z.object({
  refreshToken: z.string().min(10),
});

export function registerAuthRoutes(
  app: FastifyInstance,
  db: DbClient,
  config: AppConfig
) {
  const requireAuth = createAuthGuard(db, config);

  app.post('/api/v1/auth/register', async (request, reply) => {
    const parsed = registerSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply
        .code(400)
        .send({ error: parsed.error.issues[0]?.message ?? 'Некорректные данные.' });
    }

    const {
      email,
      password,
      username,
      displayName,
      deviceId,
      deviceName,
      platform,
    } = parsed.data;

    const normalizedEmail = email.toLowerCase();
    const normalizedUsername = username.toLowerCase();

    const dup = await db.query<{ email: string; username: string }>(
      'SELECT email, username FROM users WHERE LOWER(email) = $1 OR LOWER(username) = $2 LIMIT 1',
      [normalizedEmail, normalizedUsername]
    );
    if (dup.rows.length > 0) {
      const existing = dup.rows[0];
      if (existing.email.toLowerCase() === normalizedEmail) {
        return reply
          .code(409)
          .send({ error: 'Пользователь с такой почтой уже зарегистрирован.' });
      }
      return reply
        .code(409)
        .send({ error: 'Этот username уже занят.' });
    }

    const userId = crypto.randomUUID();
    const sessionId = crypto.randomUUID();
    const passwordHash = await hashPassword(password);
    const accessToken = signAccessToken(userId, sessionId, config);
    const refreshToken = signRefreshToken(userId, sessionId, config);

    await db.query(
      `INSERT INTO users (id, email, password_hash, username, display_name, bio, is_public)
       VALUES ($1, $2, $3, $4, $5, '', FALSE)`,
      [userId, normalizedEmail, passwordHash, normalizedUsername, displayName ?? username]
    );

    await db.query(
      `INSERT INTO sync_state (user_id, instances_json, favorite_servers_json, preferences_json)
       VALUES ($1, '[]'::jsonb, '[]'::jsonb, '{}'::jsonb)`,
      [userId]
    );

    await db.query(
      `INSERT INTO device_sessions (id, user_id, device_id, device_name, platform, refresh_token_hash, ip_address)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [
        sessionId,
        userId,
        deviceId ?? crypto.randomUUID(),
        deviceName ?? 'Неизвестное устройство',
        platform ?? 'unknown',
        hashToken(refreshToken),
        request.ip ?? null,
      ]
    );

    return reply.code(201).send({
      accessToken,
      refreshToken,
      sessionId,
      user: {
        id: userId,
        email: normalizedEmail,
        username: normalizedUsername,
        displayName: displayName ?? username,
        bio: '',
        avatarUrl: null,
        isPublic: false,
      },
    });
  });

  app.post('/api/v1/auth/login', async (request, reply) => {
    const parsed = loginSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Укажите почту и пароль.' });
    }

    const { email, password, deviceId, deviceName, platform } = parsed.data;
    const userRes = await db.query<{
      id: string;
      email: string;
      password_hash: string;
      username: string;
      display_name: string;
      bio: string;
      avatar_filename: string | null;
      is_public: boolean;
    }>(
      `SELECT id, email, password_hash, username, display_name, bio, avatar_filename, is_public
       FROM users WHERE LOWER(email) = $1 LIMIT 1`,
      [email.toLowerCase()]
    );

    const user = userRes.rows[0];
    if (!user) {
      return reply.code(401).send({ error: 'Неверная почта или пароль.' });
    }

    const valid = await verifyPassword(user.password_hash, password);
    if (!valid) {
      return reply.code(401).send({ error: 'Неверная почта или пароль.' });
    }

    const sessionId = crypto.randomUUID();
    const accessToken = signAccessToken(user.id, sessionId, config);
    const refreshToken = signRefreshToken(user.id, sessionId, config);

    await db.query(
      `INSERT INTO device_sessions (id, user_id, device_id, device_name, platform, refresh_token_hash, ip_address)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [
        sessionId,
        user.id,
        deviceId ?? crypto.randomUUID(),
        deviceName ?? 'Неизвестное устройство',
        platform ?? 'unknown',
        hashToken(refreshToken),
        request.ip ?? null,
      ]
    );

    return reply.send({
      accessToken,
      refreshToken,
      sessionId,
      user: {
        id: user.id,
        email: user.email,
        username: user.username,
        displayName: user.display_name,
        bio: user.bio,
        avatarUrl: user.avatar_filename
          ? `${config.publicApiBaseUrl}/avatars/${user.avatar_filename}`
          : null,
        isPublic: user.is_public,
      },
    });
  });

  app.post('/api/v1/auth/refresh', async (request, reply) => {
    const parsed = refreshSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Отсутствует refreshToken.' });
    }

    const payload = verifyRefreshToken(parsed.data.refreshToken, config);
    if (!payload) {
      return reply.code(401).send({ error: 'Недействительный токен обновления.' });
    }

    const incomingHash = hashToken(parsed.data.refreshToken);
    const sessionRes = await db.query<{
      id: string;
      user_id: string;
      refresh_token_hash: string;
      revoked_at: Date | null;
    }>(
      'SELECT id, user_id, refresh_token_hash, revoked_at FROM device_sessions WHERE id = $1 AND user_id = $2',
      [payload.sid, payload.sub]
    );

    const session = sessionRes.rows[0];
    if (
      !session ||
      session.revoked_at ||
      session.refresh_token_hash !== incomingHash
    ) {
      return reply.code(401).send({ error: 'Сессия устройства недействительна.' });
    }

    const newAccessToken = signAccessToken(session.user_id, session.id, config);
    const newRefreshToken = signRefreshToken(session.user_id, session.id, config);

    await db.query(
      'UPDATE device_sessions SET refresh_token_hash = $1, last_active_at = NOW() WHERE id = $2',
      [hashToken(newRefreshToken), session.id]
    );

    return reply.send({
      accessToken: newAccessToken,
      refreshToken: newRefreshToken,
      sessionId: session.id,
    });
  });

  app.post(
    '/api/v1/auth/logout',
    { preHandler: requireAuth },
    async (request, reply) => {
      await db.query(
        'UPDATE device_sessions SET revoked_at = NOW() WHERE id = $1 AND user_id = $2',
        [request.auth!.sessionId, request.auth!.userId]
      );
      return reply.send({ ok: true });
    }
  );
}
