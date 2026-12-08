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
  minecraftNick: z
    .string()
    .trim()
    .regex(/^$|^[a-zA-Z0-9_]{3,16}$/, 'Игровой ник: 3–16 символов (латиница, цифры, _).')
    .optional(),
  playStyle: z.string().trim().max(48).optional(),
  statusMood: z.string().trim().max(80).optional(),
  socialDiscord: z.string().trim().max(64).optional(),
  socialTwitch: z.string().trim().max(120).optional(),
  socialYoutube: z.string().trim().max(120).optional(),
  socialTelegram: z.string().trim().max(120).optional(),
  isPublic: z.boolean().optional(),
});

interface FullUserRow {
  id: string;
  email: string;
  username: string;
  display_name: string;
  bio: string;
  favorite_anime: string;
  donate_tier: string;
  minecraft_nick: string;
  play_style: string;
  status_mood: string;
  social_discord: string;
  social_twitch: string;
  social_youtube: string;
  social_telegram: string;
  avatar_filename: string | null;
  is_public: boolean;
  created_at: Date;
}

function serializeMe(user: FullUserRow, config: AppConfig) {
  return {
    id: user.id,
    email: user.email,
    username: user.username,
    displayName: user.display_name,
    bio: user.bio,
    favoriteAnime: user.favorite_anime,
    donateTier: user.donate_tier,
    minecraftNick: user.minecraft_nick,
    playStyle: user.play_style,
    statusMood: user.status_mood,
    socials: {
      discord: user.social_discord,
      twitch: user.social_twitch,
      youtube: user.social_youtube,
      telegram: user.social_telegram,
    },
    avatarUrl: user.avatar_filename
      ? `${config.publicApiBaseUrl}/avatars/${user.avatar_filename}`
      : null,
    isPublic: user.is_public,
    createdAt: user.created_at,
  };
}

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
      const res = await db.query<FullUserRow>(
        `SELECT id, email, username, display_name, bio, favorite_anime, donate_tier,
                minecraft_nick, play_style, status_mood,
                social_discord, social_twitch, social_youtube, social_telegram,
                avatar_filename, is_public, created_at
         FROM users WHERE id = $1`,
        [request.auth!.userId]
      );

      const user = res.rows[0];
      if (!user) {
        return reply.code(404).send({ error: 'Пользователь не найден.' });
      }

      return reply.send(serializeMe(user, config));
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

      const d = parsed.data;
      if (d.username) {
        const dup = await db.query<{ id: string }>(
          'SELECT id FROM users WHERE LOWER(username) = $1 AND id <> $2 LIMIT 1',
          [d.username.toLowerCase(), request.auth!.userId]
        );
        if (dup.rows.length > 0) {
          return reply.code(409).send({ error: 'Этот username уже занят.' });
        }
      }

      const res = await db.query<FullUserRow>(
        `UPDATE users
         SET username = COALESCE($1, username),
             display_name = COALESCE($2, display_name),
             bio = COALESCE($3, bio),
             favorite_anime = COALESCE($4, favorite_anime),
             minecraft_nick = COALESCE($5, minecraft_nick),
             play_style = COALESCE($6, play_style),
             status_mood = COALESCE($7, status_mood),
             social_discord = COALESCE($8, social_discord),
             social_twitch = COALESCE($9, social_twitch),
             social_youtube = COALESCE($10, social_youtube),
             social_telegram = COALESCE($11, social_telegram),
             is_public = COALESCE($12, is_public),
             updated_at = NOW()
         WHERE id = $13
         RETURNING id, email, username, display_name, bio, favorite_anime, donate_tier,
                   minecraft_nick, play_style, status_mood,
                   social_discord, social_twitch, social_youtube, social_telegram,
                   avatar_filename, is_public, created_at`,
        [
          d.username ? d.username.toLowerCase() : null,
          d.displayName ?? null,
          d.bio ?? null,
          d.favoriteAnime ?? null,
          d.minecraftNick ?? null,
          d.playStyle ?? null,
          d.statusMood ?? null,
          d.socialDiscord ?? null,
          d.socialTwitch ?? null,
          d.socialYoutube ?? null,
          d.socialTelegram ?? null,
          typeof d.isPublic === 'boolean' ? d.isPublic : null,
          request.auth!.userId,
        ]
      );

      return reply.send(serializeMe(res.rows[0], config));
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
