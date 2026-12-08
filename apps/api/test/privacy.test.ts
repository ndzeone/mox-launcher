import { afterEach, describe, expect, it } from 'vitest';
import { runMigrations } from '../src/db/migrate.js';
import { createTestContext } from './helpers.js';

describe('NDZE ID public profile privacy & migrations', () => {
  let ctx: Awaited<ReturnType<typeof createTestContext>> | null = null;

  afterEach(async () => {
    if (ctx) {
      await ctx.cleanup();
      ctx = null;
    }
  });

  it('applies PostgreSQL migrations idempotently', async () => {
    ctx = await createTestContext();
    expect(ctx.appliedMigrations).toContain('001_init.sql');

    const secondRun = await runMigrations(ctx.db);
    expect(secondRun).toEqual([]);
  });

  it('keeps profiles private by default and exposes ONLY allowed public fields when enabled', async () => {
    ctx = await createTestContext();

    // 1. Register user
    const reg = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        email: 'ndze@example.com',
        password: 'StrongPassword123!',
        username: 'ndze_player',
        displayName: 'NDZE',
        deviceName: 'Desktop Windows',
        platform: 'windows',
      },
    });
    expect(reg.statusCode).toBe(201);
    const { accessToken } = reg.json();

    // 2. Add a linked game account (must NEVER appear in public profile)
    const acc = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/me/game-accounts',
      headers: { authorization: `Bearer ${accessToken}` },
      payload: {
        provider: 'offline',
        label: 'Локальный друг',
        minecraftUsername: 'NdzeCraft',
      },
    });
    expect(acc.statusCode).toBe(201);

    // 3. Default profile is PRIVATE -> public endpoint must return 404
    const privateRes = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/public/u/ndze_player',
    });
    expect(privateRes.statusCode).toBe(404);

    // 4. Owner enables public profile and sets bio
    const patchRes = await ctx.app.inject({
      method: 'PATCH',
      url: '/api/v1/me',
      headers: { authorization: `Bearer ${accessToken}` },
      payload: {
        bio: 'Строю базу с другом в 1.21',
        isPublic: true,
      },
    });
    expect(patchRes.statusCode).toBe(200);
    expect(patchRes.json().isPublic).toBe(true);

    // 5. Public endpoint now returns ONLY public fields
    const publicRes = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/public/u/ndze_player',
    });
    expect(publicRes.statusCode).toBe(200);
    const body = publicRes.json();

    expect(Object.keys(body).sort()).toEqual([
      'avatarUrl',
      'bio',
      'createdAt',
      'displayName',
      'donateTier',
      'favoriteAnime',
      'minecraftNick',
      'playStyle',
      'socials',
      'statusMood',
      'username',
    ]);
    expect(body.username).toBe('ndze_player');
    expect(body.displayName).toBe('NDZE');
    expect(body.bio).toBe('Строю базу с другом в 1.21');
    expect(body).not.toHaveProperty('email');
    expect(body).not.toHaveProperty('id');
    expect(body).not.toHaveProperty('sessions');
    expect(body).not.toHaveProperty('accounts');
    expect(body).not.toHaveProperty('gameAccounts');

    // 6. Owner endpoints reject unauthenticated access
    for (const url of [
      '/api/v1/me',
      '/api/v1/me/sessions',
      '/api/v1/me/game-accounts',
      '/api/v1/me/sync',
    ]) {
      const unauth = await ctx.app.inject({ method: 'GET', url });
      expect(unauth.statusCode).toBe(401);
    }
  });
});
