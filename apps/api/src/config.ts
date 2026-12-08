import path from 'node:path';

export interface AppConfig {
  port: number;
  host: string;
  databaseUrl: string;
  jwtAccessSecret: string;
  jwtRefreshSecret: string;
  accessTokenTtlSeconds: number;
  refreshTokenTtlDays: number;
  corsOrigin: string;
  avatarStorageDir: string;
  publicApiBaseUrl: string;
}

export function loadConfig(): AppConfig {
  return {
    port: Number(process.env.PORT ?? 4000),
    host: process.env.HOST ?? '0.0.0.0',
    databaseUrl:
      process.env.DATABASE_URL ??
      'postgres://mokh:mokh_dev_password@localhost:5432/mokh',
    jwtAccessSecret:
      process.env.JWT_ACCESS_SECRET ??
      'dev-access-secret-change-in-production-32chars',
    jwtRefreshSecret:
      process.env.JWT_REFRESH_SECRET ??
      'dev-refresh-secret-change-in-production-32chars',
    accessTokenTtlSeconds: Number(process.env.ACCESS_TOKEN_TTL_SECONDS ?? 900),
    refreshTokenTtlDays: Number(process.env.REFRESH_TOKEN_TTL_DAYS ?? 30),
    corsOrigin: process.env.CORS_ORIGIN ?? '*',
    avatarStorageDir: path.resolve(
      process.env.AVATAR_STORAGE_DIR ?? './uploads/avatars'
    ),
    publicApiBaseUrl: (
      process.env.PUBLIC_API_BASE_URL ?? 'http://localhost:4000'
    ).replace(/\/$/, ''),
  };
}
