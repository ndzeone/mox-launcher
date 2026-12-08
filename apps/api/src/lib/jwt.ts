import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import type { AppConfig } from '../config.js';

export interface AccessTokenPayload {
  sub: string;
  sid: string;
  type: 'access';
}

export interface RefreshTokenPayload {
  sub: string;
  sid: string;
  jti: string;
  type: 'refresh';
}

export function signAccessToken(
  userId: string,
  sessionId: string,
  config: AppConfig
): string {
  const payload: AccessTokenPayload = {
    sub: userId,
    sid: sessionId,
    type: 'access',
  };
  return jwt.sign(payload, config.jwtAccessSecret, {
    expiresIn: config.accessTokenTtlSeconds,
  });
}

export function signRefreshToken(
  userId: string,
  sessionId: string,
  config: AppConfig
): string {
  const payload: RefreshTokenPayload = {
    sub: userId,
    sid: sessionId,
    jti: crypto.randomUUID(),
    type: 'refresh',
  };
  return jwt.sign(payload, config.jwtRefreshSecret, {
    expiresIn: `${config.refreshTokenTtlDays}d`,
  });
}

export function verifyAccessToken(
  token: string,
  config: AppConfig
): AccessTokenPayload | null {
  try {
    const decoded = jwt.verify(
      token,
      config.jwtAccessSecret
    ) as AccessTokenPayload;
    if (decoded.type !== 'access' || !decoded.sub || !decoded.sid) return null;
    return decoded;
  } catch {
    return null;
  }
}

export function verifyRefreshToken(
  token: string,
  config: AppConfig
): RefreshTokenPayload | null {
  try {
    const decoded = jwt.verify(
      token,
      config.jwtRefreshSecret
    ) as RefreshTokenPayload;
    if (decoded.type !== 'refresh' || !decoded.sub || !decoded.sid) return null;
    return decoded;
  } catch {
    return null;
  }
}

export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}
