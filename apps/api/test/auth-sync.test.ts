import { afterEach, describe, expect, it } from 'vitest';
import { validateAvatarBuffer } from '../src/lib/avatar.js';
import { generateOfflineMinecraftUuid } from '../src/lib/offlineUuid.js';
import { createTestContext, makeValidPngBuffer } from './helpers.js';

describe('NDZE ID multi-device sync, sessions, and avatar validation', () => {
  let ctx: Awaited<ReturnType<typeof createTestContext>> | null = null;

  afterEach(async () => {
    if (ctx) {
      await ctx.cleanup();
      ctx = null;
    }
  });

  it('validates avatar type, size, and binary content', () => {
    const validPng = makeValidPngBuffer(128, 128);
    const ok = validateAvatarBuffer(validPng, 'image/png');
    expect(ok.ok).toBe(true);

    const fakePng = Buffer.from('not a real png image at all');
    const bad = validateAvatarBuffer(fakePng, 'image/png');
    expect(bad.ok).toBe(false);

    const wrongMime = validateAvatarBuffer(validPng, 'image/jpeg');
    expect(wrongMime.ok).toBe(false);

    const tooSmall = makeValidPngBuffer(4, 4);
    expect(validateAvatarBuffer(tooSmall, 'image/png').ok).toBe(false);
  });

  it('syncs profile, game accounts, and instances from PC to a clean Laptop client and revokes sessions', async () => {
    ctx = await createTestContext();

    // PC registers NDZE ID
    const pcReg = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        email: 'friend@example.com',
        password: 'VerySecurePassword!',
        username: 'moss_builder',
        displayName: 'Моховик',
        deviceId: 'pc-win11',
        deviceName: 'Игровой ПК',
        platform: 'windows',
      },
    });
    expect(pcReg.statusCode).toBe(201);
    const pcAuth = pcReg.json();

    // PC adds Microsoft and Offline game accounts
    const msAcc = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/me/game-accounts',
      headers: { authorization: `Bearer ${pcAuth.accessToken}` },
      payload: {
        provider: 'microsoft',
        label: 'Основной лицензионный',
        minecraftUsername: 'MossPro',
        minecraftUuid: '11111111-2222-3333-4444-555555555555',
        ownsJavaEdition: true,
      },
    });
    expect(msAcc.statusCode).toBe(201);

    const offAcc = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/me/game-accounts',
      headers: { authorization: `Bearer ${pcAuth.accessToken}` },
      payload: {
        provider: 'offline',
        label: 'Локальный тест',
        minecraftUsername: 'LocalSteve',
      },
    });
    expect(offAcc.statusCode).toBe(201);
    expect(offAcc.json().minecraftUuid).toBe(
      generateOfflineMinecraftUuid('LocalSteve')
    );

    // PC pushes synced instances & favorite servers (no local paths or tokens)
    const putSync = await ctx.app.inject({
      method: 'PUT',
      url: '/api/v1/me/sync',
      headers: { authorization: `Bearer ${pcAuth.accessToken}` },
      payload: {
        instances: [
          {
            id: 'inst-1',
            name: 'Выживание с другом',
            gameVersion: '1.21.4',
            loader: 'fabric',
            loaderVersion: '0.16.10',
            selectedAccountId: msAcc.json().id,
            ramMb: 4096,
          },
        ],
        favoriteServers: [
          {
            id: 'srv-1',
            name: 'Наш сервер',
            address: 'mc.example.org:25565',
            preferredInstanceId: 'inst-1',
          },
        ],
        preferences: {
          theme: 'moss-dark',
          secretToken: 'should-be-stripped',
        },
      },
    });
    expect(putSync.statusCode).toBe(200);

    // Laptop (CachyOS) signs in from a clean client
    const laptopLogin = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: {
        email: 'friend@example.com',
        password: 'VerySecurePassword!',
        deviceId: 'laptop-cachyos',
        deviceName: 'Ноутбук CachyOS',
        platform: 'linux',
      },
    });
    expect(laptopLogin.statusCode).toBe(200);
    const laptopAuth = laptopLogin.json();

    // Laptop pulls game accounts and sync state
    const laptopAccounts = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/me/game-accounts',
      headers: { authorization: `Bearer ${laptopAuth.accessToken}` },
    });
    expect(laptopAccounts.statusCode).toBe(200);
    expect(laptopAccounts.json().accounts).toHaveLength(2);

    const laptopSync = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/me/sync',
      headers: { authorization: `Bearer ${laptopAuth.accessToken}` },
    });
    expect(laptopSync.statusCode).toBe(200);
    expect(laptopSync.json().instances[0].name).toBe('Выживание с другом');
    expect(laptopSync.json().preferences).toEqual({ theme: 'moss-dark' });

    // Laptop checks active sessions -> sees both PC and Laptop
    const sessionsRes = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/me/sessions',
      headers: { authorization: `Bearer ${laptopAuth.accessToken}` },
    });
    expect(sessionsRes.statusCode).toBe(200);
    const sessions = sessionsRes.json().sessions;
    expect(sessions).toHaveLength(2);

    // Laptop revokes PC session
    const revokeRes = await ctx.app.inject({
      method: 'DELETE',
      url: `/api/v1/me/sessions/${pcAuth.sessionId}`,
      headers: { authorization: `Bearer ${laptopAuth.accessToken}` },
    });
    expect(revokeRes.statusCode).toBe(200);

    // PC token is immediately rejected
    const pcAfterRevoke = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/me',
      headers: { authorization: `Bearer ${pcAuth.accessToken}` },
    });
    expect(pcAfterRevoke.statusCode).toBe(401);
  });
});
