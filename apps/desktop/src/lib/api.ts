import type { DeviceSession, FavoriteServer, GameAccount, NdzeUser } from '../types';

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
  sessionId: string;
}

export interface SyncedInstanceMeta {
  id: string;
  name: string;
  gameVersion: string;
  loader: 'vanilla' | 'fabric' | 'forge' | 'neoforge';
  loaderVersion: string | null;
  selectedAccountId: string | null;
  ramMb: number;
  windowWidth: number;
  windowHeight: number;
  lastPlayedAt: string | null;
}

export interface SyncPayload {
  instances: SyncedInstanceMeta[];
  favoriteServers: FavoriteServer[];
  preferences: Record<string, unknown>;
}

const DEFAULT_API_URL =
  (import.meta.env.VITE_NDZE_API_URL as string | undefined) ||
  'http://48.102.207.125';

export class NdzeApiClient {
  baseUrl: string;
  tokens: AuthTokens | null = null;
  onTokensUpdated?: (tokens: AuthTokens | null) => void;

  constructor(baseUrl = DEFAULT_API_URL) {
    this.baseUrl = baseUrl.replace(/\/$/, '');
  }

  private async request<T>(
    path: string,
    init: RequestInit = {},
    allowRefresh = true
  ): Promise<T> {
    const headers = new Headers(init.headers);
    if (!(init.body instanceof FormData) && init.body && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }
    if (this.tokens?.accessToken) {
      headers.set('Authorization', `Bearer ${this.tokens.accessToken}`);
    }

    const res = await fetch(`${this.baseUrl}${path}`, {
      ...init,
      headers,
    });

    if (res.status === 401 && allowRefresh && this.tokens?.refreshToken) {
      const refreshed = await this.tryRefresh();
      if (refreshed) {
        return this.request<T>(path, init, false);
      }
    }

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || `Ошибка сервера (${res.status})`);
    }
    return data as T;
  }

  private async tryRefresh(): Promise<boolean> {
    if (!this.tokens?.refreshToken) return false;
    try {
      const res = await fetch(`${this.baseUrl}/api/v1/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken: this.tokens.refreshToken }),
      });
      if (!res.ok) {
        this.tokens = null;
        this.onTokensUpdated?.(null);
        return false;
      }
      const next = (await res.json()) as AuthTokens;
      this.tokens = next;
      this.onTokensUpdated?.(next);
      return true;
    } catch {
      return false;
    }
  }

  async register(payload: {
    email: string;
    password: string;
    username: string;
    displayName: string;
    deviceId: string;
    deviceName: string;
    platform: string;
  }): Promise<{ user: NdzeUser } & AuthTokens> {
    const res = await this.request<{ user: NdzeUser } & AuthTokens>(
      '/api/v1/auth/register',
      { method: 'POST', body: JSON.stringify(payload) },
      false
    );
    this.tokens = {
      accessToken: res.accessToken,
      refreshToken: res.refreshToken,
      sessionId: res.sessionId,
    };
    this.onTokensUpdated?.(this.tokens);
    return res;
  }

  async login(payload: {
    email: string;
    password: string;
    deviceId: string;
    deviceName: string;
    platform: string;
  }): Promise<{ user: NdzeUser } & AuthTokens> {
    const res = await this.request<{ user: NdzeUser } & AuthTokens>(
      '/api/v1/auth/login',
      { method: 'POST', body: JSON.stringify(payload) },
      false
    );
    this.tokens = {
      accessToken: res.accessToken,
      refreshToken: res.refreshToken,
      sessionId: res.sessionId,
    };
    this.onTokensUpdated?.(this.tokens);
    return res;
  }

  async logout(): Promise<void> {
    try {
      await this.request('/api/v1/auth/logout', { method: 'POST' }, false);
    } finally {
      this.tokens = null;
      this.onTokensUpdated?.(null);
    }
  }

  getMe(): Promise<NdzeUser> {
    return this.request<NdzeUser>('/api/v1/me');
  }

  updateProfile(patch: {
    username?: string;
    displayName?: string;
    bio?: string;
    isPublic?: boolean;
  }): Promise<NdzeUser> {
    return this.request<NdzeUser>('/api/v1/me', {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
  }

  async uploadAvatar(blob: Blob, filename = 'avatar.png'): Promise<{ avatarUrl: string }> {
    const form = new FormData();
    form.append('file', blob, filename);
    return this.request<{ avatarUrl: string }>('/api/v1/me/avatar', {
      method: 'POST',
      body: form,
    });
  }

  async getSessions(): Promise<DeviceSession[]> {
    const res = await this.request<{ sessions: DeviceSession[] }>('/api/v1/me/sessions');
    return res.sessions;
  }

  revokeSession(id: string): Promise<{ ok: boolean }> {
    return this.request<{ ok: boolean }>(`/api/v1/me/sessions/${id}`, {
      method: 'DELETE',
    });
  }

  async getGameAccounts(): Promise<GameAccount[]> {
    const res = await this.request<{ accounts: GameAccount[] }>('/api/v1/me/game-accounts');
    return res.accounts;
  }

  createGameAccount(payload: {
    provider: 'microsoft' | 'offline';
    label: string;
    minecraftUsername: string;
    minecraftUuid?: string;
    externalSubject?: string;
    ownsJavaEdition?: boolean;
  }): Promise<GameAccount> {
    return this.request<GameAccount>('/api/v1/me/game-accounts', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  deleteGameAccount(id: string): Promise<{ ok: boolean }> {
    return this.request<{ ok: boolean }>(`/api/v1/me/game-accounts/${id}`, {
      method: 'DELETE',
    });
  }

  getSync(): Promise<SyncPayload & { updatedAt: string | null }> {
    return this.request<SyncPayload & { updatedAt: string | null }>('/api/v1/me/sync');
  }

  putSync(payload: SyncPayload): Promise<{ ok: boolean; updatedAt: string }> {
    return this.request<{ ok: boolean; updatedAt: string }>('/api/v1/me/sync', {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  }
}
