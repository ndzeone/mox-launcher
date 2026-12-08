import crypto from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppConfig } from '../config.js';
import type { DbClient } from '../db/pool.js';
import { createAuthGuard } from '../lib/authGuard.js';
import { generateOfflineMinecraftUuid } from '../lib/offlineUuid.js';

const createAccountSchema = z.object({
  provider: z.enum(['microsoft', 'offline']),
  label: z.string().trim().min(1, 'Укажите название аккаунта.').max(48),
  minecraftUsername: z
    .string()
    .trim()
    .regex(
      /^[a-zA-Z0-9_]{3,16}$/,
      'Игровой ник Minecraft: 3–16 символов (латиница, цифры и _).'
    ),
  minecraftUuid: z.string().trim().min(32).max(36).optional(),
  externalSubject: z.string().trim().max(128).optional(),
  ownsJavaEdition: z.boolean().optional(),
});

const updateAccountSchema = z.object({
  label: z.string().trim().min(1).max(48).optional(),
  minecraftUsername: z
    .string()
    .trim()
    .regex(/^[a-zA-Z0-9_]{3,16}$/)
    .optional(),
  ownsJavaEdition: z.boolean().optional(),
});

export function registerAccountRoutes(
  app: FastifyInstance,
  db: DbClient,
  config: AppConfig
) {
  const requireAuth = createAuthGuard(db, config);

  app.get(
    '/api/v1/me/game-accounts',
    { preHandler: requireAuth },
    async (request, reply) => {
      const res = await db.query<{
        id: string;
        provider: 'microsoft' | 'offline';
        label: string;
        minecraft_username: string;
        minecraft_uuid: string;
        external_subject: string | null;
        owns_java_edition: boolean;
        created_at: Date;
      }>(
        `SELECT id, provider, label, minecraft_username, minecraft_uuid, external_subject, owns_java_edition, created_at
         FROM game_accounts
         WHERE user_id = $1
         ORDER BY created_at ASC`,
        [request.auth!.userId]
      );

      return reply.send({
        accounts: res.rows.map((a) => ({
          id: a.id,
          provider: a.provider,
          label: a.label,
          minecraftUsername: a.minecraft_username,
          minecraftUuid: a.minecraft_uuid,
          externalSubject: a.external_subject,
          ownsJavaEdition: a.owns_java_edition,
          createdAt: a.created_at,
        })),
      });
    }
  );

  app.post(
    '/api/v1/me/game-accounts',
    { preHandler: requireAuth },
    async (request, reply) => {
      const parsed = createAccountSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply
          .code(400)
          .send({ error: parsed.error.issues[0]?.message ?? 'Некорректные данные.' });
      }

      const data = parsed.data;
      const id = crypto.randomUUID();
      // For offline accounts, always compute deterministic Minecraft OfflinePlayer UUID
      // so the identifier stays stable across launches and devices.
      const uuid =
        data.provider === 'offline'
          ? generateOfflineMinecraftUuid(data.minecraftUsername)
          : data.minecraftUuid ?? crypto.randomUUID();

      const ownsJava =
        data.provider === 'microsoft' ? Boolean(data.ownsJavaEdition) : false;

      await db.query(
        `INSERT INTO game_accounts
          (id, user_id, provider, label, minecraft_username, minecraft_uuid, external_subject, owns_java_edition)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [
          id,
          request.auth!.userId,
          data.provider,
          data.label,
          data.minecraftUsername,
          uuid,
          data.externalSubject ?? null,
          ownsJava,
        ]
      );

      return reply.code(201).send({
        id,
        provider: data.provider,
        label: data.label,
        minecraftUsername: data.minecraftUsername,
        minecraftUuid: uuid,
        externalSubject: data.externalSubject ?? null,
        ownsJavaEdition: ownsJava,
      });
    }
  );

  app.patch<{ Params: { id: string } }>(
    '/api/v1/me/game-accounts/:id',
    { preHandler: requireAuth },
    async (request, reply) => {
      const parsed = updateAccountSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: 'Некорректные данные.' });
      }

      const existingRes = await db.query<{
        id: string;
        provider: 'microsoft' | 'offline';
        minecraft_username: string;
        minecraft_uuid: string;
      }>(
        'SELECT id, provider, minecraft_username, minecraft_uuid FROM game_accounts WHERE id = $1 AND user_id = $2',
        [request.params.id, request.auth!.userId]
      );
      const existing = existingRes.rows[0];
      if (!existing) {
        return reply.code(404).send({ error: 'Игровой аккаунт не найден.' });
      }

      const nextName = parsed.data.minecraftUsername ?? existing.minecraft_username;
      const nextUuid =
        existing.provider === 'offline' && parsed.data.minecraftUsername
          ? generateOfflineMinecraftUuid(nextName)
          : existing.minecraft_uuid;

      const updated = await db.query<{
        id: string;
        provider: 'microsoft' | 'offline';
        label: string;
        minecraft_username: string;
        minecraft_uuid: string;
        external_subject: string | null;
        owns_java_edition: boolean;
      }>(
        `UPDATE game_accounts
         SET label = COALESCE($1, label),
             minecraft_username = $2,
             minecraft_uuid = $3,
             owns_java_edition = COALESCE($4, owns_java_edition),
             updated_at = NOW()
         WHERE id = $5 AND user_id = $6
         RETURNING id, provider, label, minecraft_username, minecraft_uuid, external_subject, owns_java_edition`,
        [
          parsed.data.label ?? null,
          nextName,
          nextUuid,
          typeof parsed.data.ownsJavaEdition === 'boolean'
            ? parsed.data.ownsJavaEdition
            : null,
          request.params.id,
          request.auth!.userId,
        ]
      );

      const row = updated.rows[0];
      return reply.send({
        id: row.id,
        provider: row.provider,
        label: row.label,
        minecraftUsername: row.minecraft_username,
        minecraftUuid: row.minecraft_uuid,
        externalSubject: row.external_subject,
        ownsJavaEdition: row.owns_java_edition,
      });
    }
  );

  app.delete<{ Params: { id: string } }>(
    '/api/v1/me/game-accounts/:id',
    { preHandler: requireAuth },
    async (request, reply) => {
      const res = await db.query(
        'DELETE FROM game_accounts WHERE id = $1 AND user_id = $2',
        [request.params.id, request.auth!.userId]
      );
      if ((res.rowCount ?? 0) === 0) {
        return reply.code(404).send({ error: 'Игровой аккаунт не найден.' });
      }
      return reply.send({ ok: true });
    }
  );
}
