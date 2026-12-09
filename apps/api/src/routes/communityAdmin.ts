import crypto from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppConfig } from '../config.js';
import type { DbClient } from '../db/pool.js';
import { createAuthGuard } from '../lib/authGuard.js';
import { verifyAccessToken } from '../lib/jwt.js';
import { createAdminGuard, createRateLimit } from '../lib/security.js';

const jobSchema = z.object({
  roleWanted: z.string().trim().min(2).max(60),
  minecraftUsername: z.string().trim().regex(/^[a-zA-Z0-9_]{3,16}$/),
  discordTag: z.string().trim().min(2).max(64),
  age: z.number().int().min(12).max(99).optional(),
  experienceText: z.string().trim().min(15, 'Опишите опыт (минимум 15 символов).').max(800),
  portfolioUrl: z.string().trim().max(240).optional(),
});

export function registerCommunityAdminRoutes(
  app: FastifyInstance,
  db: DbClient,
  config: AppConfig
) {
  const requireAuth = createAuthGuard(db, config);
  const requireAdmin = createAdminGuard(db);
  const limit = createRateLimit(10, 60_000);

  // Public roster of approved players on the server (synced with applications & users)
  app.get('/api/v1/roster', async (_request, reply) => {
    const playersRes = await db.query<{
      minecraft_username: string;
      pass_type: string;
      created_at: Date;
    }>(
      `SELECT DISTINCT ON (LOWER(minecraft_username))
         minecraft_username, pass_type, created_at
       FROM server_applications
       WHERE status = 'approved'
       ORDER BY LOWER(minecraft_username), created_at DESC
       LIMIT 100`
    );

    return reply.send({
      team: [
        { name: 'ndze', role: 'OWNER · DEV', badge: 'px-owner', mc: 'ndze', desc: 'Основатель Мох SMP, разработчик плагинов, лаунчера и сайта.' },
        { name: 'Cobra2402', role: 'CO-FOUNDER · SUBPROJECT', badge: 'px-admin', mc: 'Cobra2402', desc: 'Соавтор подпроекта, ивенты и развитие комьюнити.' },
        { name: 'EZZZLOV', role: 'CREATOR · MEDIA', badge: 'px-creator', mc: 'EZZZLOV', desc: 'Партнёр проекта, контент на YouTube и совместные ивенты.' },
      ],
      players: playersRes.rows.map((p) => ({
        minecraftUsername: p.minecraft_username,
        passType: p.pass_type,
        joinedAt: p.created_at,
      })),
    });
  });

  // Submit job application (/jobs)
  app.post('/api/v1/jobs', { preHandler: limit }, async (request, reply) => {
    const parsed = jobSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply
        .code(400)
        .send({ error: parsed.error.issues[0]?.message ?? 'Проверьте поля анкеты.' });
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
      `INSERT INTO job_applications (id, user_id, role_wanted, minecraft_username, discord_tag, age, experience_text, portfolio_url)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [id, userId, d.roleWanted, d.minecraftUsername, d.discordTag, d.age ?? null, d.experienceText, d.portfolioUrl ?? '']
    );

    return reply.code(201).send({
      ok: true,
      id,
      message: 'Анкета на работу в команду принята! Мы напишем тебе в Discord.',
    });
  });

  // Admin overview (/admin)
  app.get(
    '/api/v1/admin/overview',
    { preHandler: [requireAuth, requireAdmin] },
    async (_request, reply) => {
      const [usersCnt, appsRes, jobsRes, ordersRes] = await Promise.all([
        db.query<{ count: string }>('SELECT COUNT(*) AS count FROM users'),
        db.query(
          `SELECT id, minecraft_username, discord_tag, pass_type, status, about_text, plans_text, created_at
           FROM server_applications ORDER BY created_at DESC LIMIT 30`
        ),
        db.query(
          `SELECT id, role_wanted, minecraft_username, discord_tag, age, experience_text, portfolio_url, status, created_at
           FROM job_applications ORDER BY created_at DESC LIMIT 20`
        ),
        db.query(
          `SELECT id, order_code, minecraft_username, discord_tag, item_title, amount_rub, status, created_at
           FROM payment_orders ORDER BY created_at DESC LIMIT 20`
        ),
      ]);

      return reply.send({
        stats: {
          users: Number(usersCnt.rows[0]?.count ?? 0),
          pendingApps: appsRes.rows.filter((a) => a.status === 'pending').length,
          pendingJobs: jobsRes.rows.filter((j) => j.status === 'pending').length,
          ordersCount: ordersRes.rows.length,
        },
        applications: appsRes.rows,
        jobs: jobsRes.rows,
        orders: ordersRes.rows,
      });
    }
  );

  app.patch<{ Params: { id: string }; Body: { status: 'approved' | 'rejected' } }>(
    '/api/v1/admin/applications/:id',
    { preHandler: [requireAuth, requireAdmin] },
    async (request, reply) => {
      const status = request.body?.status;
      if (status !== 'approved' && status !== 'rejected') {
        return reply.code(400).send({ error: 'Недопустимый статус.' });
      }
      await db.query(
        'UPDATE server_applications SET status = $1, reviewed_by = $2, reviewed_at = NOW() WHERE id = $3',
        [status, 'admin-panel', request.params.id]
      );
      return reply.send({ ok: true });
    }
  );

  app.patch<{ Params: { id: string }; Body: { status: 'approved' | 'rejected' } }>(
    '/api/v1/admin/jobs/:id',
    { preHandler: [requireAuth, requireAdmin] },
    async (request, reply) => {
      const status = request.body?.status;
      if (status !== 'approved' && status !== 'rejected') {
        return reply.code(400).send({ error: 'Недопустимый статус.' });
      }
      await db.query('UPDATE job_applications SET status = $1 WHERE id = $2', [
        status,
        request.params.id,
      ]);
      return reply.send({ ok: true });
    }
  );
}
