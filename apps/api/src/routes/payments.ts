import crypto from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppConfig } from '../config.js';
import type { DbClient } from '../db/pool.js';
import { verifyAccessToken } from '../lib/jwt.js';
import { createRateLimit } from '../lib/security.js';

export const SHOP_CATALOG: Record<
  string,
  { title: string; amountRub: number; donateTier?: string }
> = {
  tier1: { title: 'Проходка Tier 1 (сезон)', amountRub: 149, donateTier: 'tier1' },
  tier2: { title: 'Резидент Tier 2 (сезон)', amountRub: 299, donateTier: 'tier2' },
  tier3: { title: 'Патрон Tier 3 (сезон)', amountRub: 599, donateTier: 'tier3' },
  cosmetic_gradient: { title: 'Кастомный градиент ника и префикс', amountRub: 490 },
  cosmetic_particles: { title: 'Набор частиц и эффектов ходьбы', amountRub: 390 },
  cosmetic_artpack: { title: 'Пак авторских картин и декора', amountRub: 350 },
  vip_event_sponsor: { title: 'Спонсор серверного ивента', amountRub: 1490 },
  vip_patron_statue: {
    title: 'Титул «Меценат сезона» + статуя на спавне',
    amountRub: 2490,
    donateTier: 'tier3',
  },
};

const initPaymentSchema = z.object({
  itemId: z.string().min(2).max(64),
  minecraftUsername: z.string().trim().regex(/^[a-zA-Z0-9_]{3,16}$/),
  discordTag: z.string().trim().min(2).max(64),
});

function buildTbankToken(params: Record<string, string | number | boolean>, password: string): string {
  const flat: Record<string, string> = { Password: password };
  for (const [k, v] of Object.entries(params)) {
    if (k === 'Token' || k === 'DATA' || k === 'Receipt') continue;
    flat[k] = String(v);
  }
  const sorted = Object.keys(flat)
    .sort()
    .map((k) => flat[k])
    .join('');
  return crypto.createHash('sha256').update(sorted).digest('hex');
}

export function registerPaymentRoutes(
  app: FastifyInstance,
  db: DbClient,
  config: AppConfig
) {
  const limit = createRateLimit(15, 60_000);

  app.post('/api/v1/payments/tbank/init', { preHandler: limit }, async (request, reply) => {
    const parsed = initPaymentSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Проверьте ник Minecraft, Discord и выбранный товар.' });
    }

    const item = SHOP_CATALOG[parsed.data.itemId];
    if (!item) {
      return reply.code(404).send({ error: 'Товар не найден в каталоге.' });
    }

    let userId: string | null = null;
    const authHeader = request.headers.authorization;
    if (authHeader?.startsWith('Bearer ')) {
      const payload = verifyAccessToken(authHeader.slice(7).trim(), config);
      if (payload?.sub) userId = payload.sub;
    }

    const id = crypto.randomUUID();
    const orderCode = `MOX-${Date.now().toString(36).toUpperCase()}`;

    await db.query(
      `INSERT INTO payment_orders (id, order_code, user_id, minecraft_username, discord_tag, item_id, item_title, amount_rub, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'pending')`,
      [
        id,
        orderCode,
        userId,
        parsed.data.minecraftUsername,
        parsed.data.discordTag,
        parsed.data.itemId,
        item.title,
        item.amountRub,
      ]
    );

    const terminalKey = process.env.TBANK_TERMINAL_KEY?.trim();
    const terminalPassword = process.env.TBANK_PASSWORD?.trim();

    if (!terminalKey || !terminalPassword) {
      return reply.code(201).send({
        ok: true,
        mode: 'manual_fallback',
        orderCode,
        amountRub: item.amountRub,
        message:
          'Заказ создан! Ключи T-Bank T-Pay ещё не добавлены в .env — оплату можно подтвердить в тикете Discord или подключить TerminalKey.',
      });
    }

    const initParams: Record<string, string | number | boolean> = {
      TerminalKey: terminalKey,
      Amount: item.amountRub * 100, // копейки
      OrderId: orderCode,
      Description: `${item.title} (${parsed.data.minecraftUsername})`,
      SuccessURL: `${config.publicApiBaseUrl}/account?paid=${orderCode}`,
      FailURL: `${config.publicApiBaseUrl}/shop?failed=${orderCode}`,
      NotificationURL: `${config.publicApiBaseUrl}/api/v1/payments/tbank/webhook`,
      PayType: 'O',
    };
    const token = buildTbankToken(initParams, terminalPassword);

    const resp = await fetch('https://securepay.tinkoff.ru/v2/Init', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...initParams, Token: token }),
    });
    const tbankData = (await resp.json().catch(() => ({}))) as {
      Success?: boolean;
      PaymentId?: string;
      PaymentURL?: string;
      Message?: string;
    };

    if (!tbankData.Success || !tbankData.PaymentURL) {
      return reply.code(502).send({
        error: tbankData.Message || 'Т-Банк не смог создать платёж. Проверьте TerminalKey и пароль.',
      });
    }

    await db.query(
      'UPDATE payment_orders SET tbank_payment_id = $1, payment_url = $2, updated_at = NOW() WHERE id = $3',
      [String(tbankData.PaymentId ?? ''), tbankData.PaymentURL, id]
    );

    return reply.code(201).send({
      ok: true,
      mode: 'tbank_tpay',
      orderCode,
      paymentUrl: tbankData.PaymentURL,
    });
  });

  // Official T-Bank webhook with SHA-256 Token verification
  app.post('/api/v1/payments/tbank/webhook', async (request, reply) => {
    const terminalPassword = process.env.TBANK_PASSWORD?.trim();
    const body = (request.body ?? {}) as Record<string, string | number | boolean>;
    if (!terminalPassword || !body.Token || !body.OrderId) {
      return reply.code(400).send('INVALID');
    }

    const expected = buildTbankToken(body, terminalPassword);
    if (String(body.Token) !== expected) {
      return reply.code(403).send('BAD_TOKEN');
    }

    const status = String(body.Status ?? '');
    if (status === 'CONFIRMED') {
      const orderRes = await db.query<{
        user_id: string | null;
        item_id: string;
      }>(
        `UPDATE payment_orders
         SET status = 'paid', updated_at = NOW()
         WHERE order_code = $1
         RETURNING user_id, item_id`,
        [String(body.OrderId)]
      );
      const ord = orderRes.rows[0];
      const item = ord ? SHOP_CATALOG[ord.item_id] : null;
      if (ord?.user_id && item?.donateTier) {
        await db.query('UPDATE users SET donate_tier = $1 WHERE id = $2', [
          item.donateTier,
          ord.user_id,
        ]);
      }
    }

    return reply.code(200).send('OK');
  });
}
