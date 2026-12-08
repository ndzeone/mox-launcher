import type { FastifyInstance } from 'fastify';
import type { AppConfig } from '../config.js';
import type { DbClient } from '../db/pool.js';

/**
 * Public profile endpoint for `/u/:username`.
 * Strictly returns ONLY allowed public fields when `is_public = TRUE`.
 * Email, device sessions, and linked game accounts are NEVER exposed here.
 */
export function registerPublicRoutes(
  app: FastifyInstance,
  db: DbClient,
  config: AppConfig
) {
  app.get<{ Params: { username: string } }>(
    '/api/v1/public/u/:username',
    async (request, reply) => {
      const username = request.params.username.trim().toLowerCase();
      if (!/^[a-z0-9_]{3,24}$/.test(username)) {
        return reply.code(404).send({ error: 'Профиль не найден.' });
      }

      const res = await db.query<{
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
      }>(
        `SELECT username, display_name, bio, favorite_anime, donate_tier,
                minecraft_nick, play_style, status_mood,
                social_discord, social_twitch, social_youtube, social_telegram,
                avatar_filename, is_public, created_at
         FROM users
         WHERE LOWER(username) = $1 AND is_public = TRUE
         LIMIT 1`,
        [username]
      );

      const user = res.rows[0];
      if (!user) {
        return reply.code(404).send({ error: 'Профиль скрыт или не существует.' });
      }

      return reply.send({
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
        createdAt: user.created_at,
      });
    }
  );
}
