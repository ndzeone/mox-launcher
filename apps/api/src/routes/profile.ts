import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppConfig } from '../config.js';
import type { DbClient } from '../db/pool.js';
import { createAuthGuard } from '../lib/authGuard.js';
import { validateAvatarBuffer } from '../lib/avatar.js';

const updateProfileSchema = z.object({
  username: z
    .string()
    .trim()
    .regex(
      /^[a-zA-Z0-9_]{3,24}$/,
      'Username: 3–24 символа (латиница, цифры и _).'
    )
    .optional(),
  displayName: z.string().trim().min(1).max(40).optional(),
  bio: z.string().trim().max(240).optional(),
  favoriteAnime: z.string().trim().max(120).optional(),
  isPublic: z.boolean().optional(),
});

export function registerProfileRoutes(
  app: FastifyInstance,
  db: DbClient,
  config: AppConfig
) {
  const requireAuth = createAuthGuard(db, config);

  app.get(
    '/api/v1/me',
    { preHandler: requireAuth },
    async (request, reply) => {
      const res = await db.query<{
        id: string;
        email: string;
        username: string;
        display_name: string;
        bio: string;
        favorite_anime: string;
        avatar_filename: string | null;
        is_public: boolean;
        created_at: Date;
      }>(
        `SELECT id, email, username, display_name, bio, favorite_anime, avatar_filename, is_public, created_at
         FROM users WHERE id = $1`,
        [request.auth!.userId]
      );

      const user = res.rows[0];
      if (!user) {
        return reply.code(404).send({ error: 'Пользователь не найден.' });
      }

      return reply.send({
        id: user.id,
        email: user.email,
        username: user.username,
        displayName: user.display_name,
        bio: user.bio,
        favoriteAnime: user.favorite_anime,
        avatarUrl: user.avatar_filename
          ? `${config.publicApiBaseUrl}/avatars/${user.avatar_filename}`
          : null,
        isPublic: user.is_public,
        createdAt: user.created_at,
      });
    }
  );

  app.patch(
    '/api/v1/me',
    { preHandler: requireAuth },
    async (request, reply) => {
      const parsed = updateProfileSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply
          .code(400)
          .send({ error: parsed.error.issues[0]?.message ?? 'Некорректные данные.' });
      }

      const { username, displayName, bio, favoriteAnime, isPublic } = parsed.data;
      if (username) {
        const dup = await db.query<{ id: string }>(
          'SELECT id FROM users WHERE LOWER(username) = $1 AND id <> $2 LIMIT 1',
          [username.toLowerCase(), request.auth!.userId]
        );
        if (dup.rows.length > 0) {
          return reply.code(409).send({ error: 'Этот username уже занят.' });
        }
      }

      const res = await db.query<{
        id: string;
        email: string;
        username: string;
        display_name: string;
        bio: string;
        favorite_anime: string;
        avatar_filename: string | null;
        is_public: boolean;
        created_at: Date;
      }>(
        `UPDATE users
         SET username = COALESCE($1, username),
             display_name = COALESCE($2, display_name),
             bio = COALESCE($3, bio),
             favorite_anime = COALESCE($4, favorite_anime),
             is_public = COALESCE($5, is_public),
             updated_at = NOW()
         WHERE id = $6
         RETURNING id, email, username, display_name, bio, favorite_anime, avatar_filename, is_public, created_at`,
        [
          username ? username.toLowerCase() : null,
          displayName ?? null,
          bio ?? null,
          favoriteAnime ?? null,
          typeof isPublic === 'boolean' ? isPublic : null,
          request.auth!.userId,
        ]
      );

      const user = res.rows[0];
      return reply.send({
        id: user.id,
        email: user.email,
        username: user.username,
        displayName: user.display_name,
        bio: user.bio,
        favoriteAnime: user.favorite_anime,
        avatarUrl: user.avatar_filename
          ? `${config.publicApiBaseUrl}/avatars/${user.avatar_filename}`
          : null,
        isPublic: user.is_public,
        createdAt: user.created_at,
      });
    }
  );

  app.post(
    '/api/v1/me/avatar',
    { preHandler: requireAuth },
    async (request, reply) => {
      const file = await request.file();
      if (!file) {
        return reply.code(400).send({ error: 'Файл изображения не передан.' });
      }

      const buffer = await file.toBuffer();
      const validation = validateAvatarBuffer(buffer, file.mimetype);
      if (!validation.ok) {
        return reply.code(400).send({ error: validation.error });
      }

      await fs.mkdir(config.avatarStorageDir, { recursive: true });

      const prevRes = await db.query<{ avatar_filename: string | null }>(
        'SELECT avatar_filename FROM users WHERE id = $1',
        [request.auth!.userId]
      );
      const prevFilename = prevRes.rows[0]?.avatar_filename;

      const filename = `${request.auth!.userId}-${crypto.randomUUID()}.${validation.data.ext}`;
      const targetPath = path.join(config.avatarStorageDir, filename);
      await fs.writeFile(targetPath, buffer);

      await db.query(
        'UPDATE users SET avatar_filename = $1, updated_at = NOW() WHERE id = $2',
        [filename, request.auth!.userId]
      );

      if (prevFilename) {
        await fs
          .unlink(path.join(config.avatarStorageDir, prevFilename))
          .catch(() => {});
      }

      return reply.send({
        avatarUrl: `${config.publicApiBaseUrl}/avatars/${filename}`,
        width: validation.data.width,
        height: validation.data.height,
        mime: validation.data.mime,
      });
    }
  );
}
