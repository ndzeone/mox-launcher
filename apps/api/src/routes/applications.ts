import crypto from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { DbClient } from '../db/pool.js';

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

export function registerApplicationRoutes(app: FastifyInstance, db: DbClient) {
  app.post('/api/v1/applications', async (request, reply) => {
    const parsed = applicationSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply
        .code(400)
        .send({ error: parsed.error.issues[0]?.message ?? 'Проверьте поля заявки.' });
    }

    const id = crypto.randomUUID();
    const d = parsed.data;

    await db.query(
      `INSERT INTO server_applications (id, minecraft_username, discord_tag, age, about_text, plans_text, pass_type)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [id, d.minecraftUsername, d.discordTag, d.age ?? null, d.aboutText, d.plansText, d.passType]
    );

    return reply.code(201).send({
      ok: true,
      id,
      status: 'pending',
      message: 'Заявка принята! Мы свяжемся с тобой в Discord.',
    });
  });
}
