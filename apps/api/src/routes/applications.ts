import crypto from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppConfig } from '../config.js';
import type { DbClient } from '../db/pool.js';
import { createAuthGuard } from '../lib/authGuard.js';
import { verifyAccessToken } from '../lib/jwt.js';

const applicationSchema = z.object({
  minecraftUsername: z
    .string()
    .trim()
    .regex(/^[a-zA-Z0-9_]{3,16}$/, 'Игровой ник: 3–16 символов (латиница, цифры, _).'),
  discordTag: z.string().trim().min(2, 'Укажите ваш Discord.').max(64),
  age: z.number().int().min(10).max(99).optional(),
  aboutText: z.string().trim().min(10, 'Расскажите о себе (минимум 10 символов).').max(600),
  plansText: z.string().trim().min(10, 'Опишите планы на сезон (минимум 10 символов).').max(600),
  passType: z.enum(['free_application', 'tier1', 'tier2', 'tier3']).default('free_application'),
});

export function registerApplicationRoutes(
  app: FastifyInstance,
  db: DbClient,
  config: AppConfig
) {
  const requireAuth = createAuthGuard(db, config);

  app.post('/api/v1/applications', async (request, reply) => {
    const parsed = applicationSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply
        .code(400)
        .send({ error: parsed.error.issues[0]?.message ?? 'Проверьте поля заявки.' });
    }

    let userId: string | null = null;
    const authHeader = request.headers.authorization;
    if (authHeader?.startsWith('Bearer ')) {
      const payload = verifyAccessToken(authHeader.slice(7).trim(), config);
      if (payload?.sub) userId = payload.sub;
    }

    const id = crypto.randomUUID();
    const d = parsed.data;

    await db.query(
      `INSERT INTO server_applications
        (id, user_id, minecraft_username, discord_tag, age, about_text, plans_text, pass_type)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [id, userId, d.minecraftUsername, d.discordTag, d.age ?? null, d.aboutText, d.plansText, d.passType]
    );

    return reply.code(201).send({
      ok: true,
      id,
      status: 'pending',
      passType: d.passType,
      message: 'Заявка принята! Статус доступен в личном кабинете, ответ придёт в Discord.',
    });
  });

  app.get(
    '/api/v1/applications/mine',
    { preHandler: requireAuth },
    async (request, reply) => {
      const res = await db.query<{
        id: string;
        minecraft_username: string;
        discord_tag: string;
        pass_type: string;
        status: string;
        created_at: Date;
      }>(
        `SELECT id, minecraft_username, discord_tag, pass_type, status, created_at
         FROM server_applications
         WHERE user_id = $1
         ORDER BY created_at DESC
         LIMIT 5`,
        [request.auth!.userId]
      );

      return reply.send({
        applications: res.rows.map((r) => ({
          id: r.id,
          minecraftUsername: r.minecraft_username,
          discordTag: r.discord_tag,
          passType: r.pass_type,
          status: r.status,
          createdAt: r.created_at,
        })),
      });
    }
  );
}
